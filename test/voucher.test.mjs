import { test } from "node:test";
import assert from "node:assert/strict";
import { Account, Keypair } from "@stellar/stellar-sdk";
import {
  buildClaimTx,
  buildCreateVoucherTx,
  claimWindow,
  validateVoucherParams,
  voucherClaimants,
  voucherMemo,
} from "../src/voucher.mjs";

const sender = Keypair.random().publicKey();
const recipient = Keypair.random().publicKey();
const base = { sender, recipient, amount: "5", unlockAt: 1_000, expiresAt: 2_000, code: "TET-2027" };

test("valid voucher params pass", () => {
  assert.equal(validateVoucherParams(base), true);
});

test("rejects bad keys, same sender/recipient, bad amounts and bad windows", () => {
  assert.throws(() => validateVoucherParams({ ...base, sender: "not-a-key" }), /sender/);
  assert.throws(() => validateVoucherParams({ ...base, recipient: sender }), /different/);
  assert.throws(() => validateVoucherParams({ ...base, amount: "0" }), /positive/);
  assert.throws(() => validateVoucherParams({ ...base, amount: "-3" }), /positive/);
  assert.throws(() => validateVoucherParams({ ...base, amount: "1.12345678" }), /7 decimal/);
  assert.throws(() => validateVoucherParams({ ...base, expiresAt: 1_000 }), /after unlockAt/);
  assert.throws(() => validateVoucherParams({ ...base, unlockAt: 1.5 }), /unix seconds/);
});

test("memo is prefixed, uppercased and within the 28-byte limit", () => {
  assert.equal(voucherMemo("tet-2027"), "RV-TET-2027");
  assert.throws(() => voucherMemo("has spaces"), /voucher code/);
  assert.throws(() => voucherMemo("x".repeat(25)), /voucher code/);
  assert.throws(() => voucherMemo(""), /voucher code/);
});

test("claim window: locked, then recipient, then sender reclaim", () => {
  const w = { unlockAt: 1_000, expiresAt: 2_000 };
  assert.equal(claimWindow(w, 999), "locked");
  assert.equal(claimWindow(w, 1_000), "recipient");
  assert.equal(claimWindow(w, 1_999), "recipient");
  assert.equal(claimWindow(w, 2_000), "sender");
  assert.equal(claimWindow(w, 99_999), "sender");
});

test("claimants encode recipient window and sender reclaim", () => {
  const [r, s] = voucherClaimants(base);
  assert.equal(r.destination, recipient);
  assert.equal(s.destination, sender);
  // Recipient predicate is an AND of two conditions; sender is a single NOT.
  assert.equal(r.predicate.type, "claimPredicateAnd");
  assert.equal(s.predicate.type, "claimPredicateNot");
});

test("create voucher tx builds offline with memo and balance id", () => {
  const account = new Account(sender, "12345");
  const tx = buildCreateVoucherTx({ senderAccount: account, ...base });
  assert.equal(Buffer.from(tx.memo.value).toString("utf8"), "RV-TET-2027");
  assert.equal(tx.operations[0].type, "createClaimableBalance");
  assert.match(tx.getClaimableBalanceId(0), /^[0-9a-f]{72}$/);
});

test("claim tx builds offline and validates the balance id", () => {
  const account = new Account(recipient, "999");
  const tx = buildClaimTx({
    claimerAccount: account,
    balanceId: "00000000" + "a".repeat(64),
    code: "TET-2027",
  });
  assert.equal(tx.operations[0].type, "claimClaimableBalance");
  assert.throws(
    () => buildClaimTx({ claimerAccount: account, balanceId: "xyz", code: "A" }),
    /balanceId/,
  );
});

// RemitVoucher core library.
// A voucher is a native Stellar Claimable Balance (CAP-0023) in XLM with two
// claimants whose predicates encode a simple family-remittance rule:
//
//   recipient : may claim at/after `unlockAt` and before `expiresAt`
//   sender    : may reclaim at/after `expiresAt` if the voucher is unclaimed
//
// No custom contract is involved; the ledger itself enforces the time window.
// Secret keys are never handled here beyond signing a transaction object the
// caller passes in, and nothing in this module writes keys to disk.

import {
  Asset,
  Claimant,
  Memo,
  Networks,
  Operation,
  TransactionBuilder,
  BASE_FEE,
  StrKey,
} from "@stellar/stellar-sdk";

export const TESTNET_PASSPHRASE = Networks.TESTNET;
export const HORIZON_TESTNET = "https://horizon-testnet.stellar.org";

/** Validate voucher parameters. Throws Error with a human-readable reason. */
export function validateVoucherParams({ sender, recipient, amount, unlockAt, expiresAt, code }) {
  if (!StrKey.isValidEd25519PublicKey(sender ?? "")) {
    throw new Error("sender must be a valid Stellar public key (G...)");
  }
  if (!StrKey.isValidEd25519PublicKey(recipient ?? "")) {
    throw new Error("recipient must be a valid Stellar public key (G...)");
  }
  if (sender === recipient) {
    throw new Error("sender and recipient must be different accounts");
  }
  const amt = Number(amount);
  if (!Number.isFinite(amt) || amt <= 0) {
    throw new Error("amount must be a positive number of XLM");
  }
  // Stellar amounts carry at most 7 decimal places.
  if (Math.round(amt * 1e7) / 1e7 !== amt) {
    throw new Error("amount may have at most 7 decimal places");
  }
  if (!Number.isInteger(unlockAt) || !Number.isInteger(expiresAt)) {
    throw new Error("unlockAt and expiresAt must be unix seconds (integers)");
  }
  if (expiresAt <= unlockAt) {
    throw new Error("expiresAt must be after unlockAt");
  }
  if (code !== undefined) voucherMemo(code); // validates the code
  return true;
}

/**
 * Memo text for a voucher, e.g. "RV-TET2027". Stellar text memos are capped
 * at 28 bytes, so codes are short alphanumeric/dash strings.
 */
export function voucherMemo(code) {
  if (typeof code !== "string" || !/^[A-Za-z0-9-]{1,24}$/.test(code)) {
    throw new Error("voucher code must be 1-24 chars of letters, digits or dashes");
  }
  const memo = `RV-${code.toUpperCase()}`;
  if (Buffer.byteLength(memo, "utf8") > 28) throw new Error("memo exceeds 28 bytes");
  return memo;
}

/** Predicate: true at/after the given unix time. */
export function atOrAfter(unixSeconds) {
  return Claimant.predicateNot(
    Claimant.predicateBeforeAbsoluteTime(String(unixSeconds)),
  );
}

/** Predicate: true before the given unix time. */
export function before(unixSeconds) {
  return Claimant.predicateBeforeAbsoluteTime(String(unixSeconds));
}

/**
 * The two claimants for a voucher. The recipient window is
 * [unlockAt, expiresAt); the sender reclaim window is [expiresAt, infinity).
 * The windows never overlap, so at any ledger time at most one side can claim.
 */
export function voucherClaimants({ sender, recipient, unlockAt, expiresAt }) {
  return [
    new Claimant(
      recipient,
      Claimant.predicateAnd(atOrAfter(unlockAt), before(expiresAt)),
    ),
    new Claimant(sender, atOrAfter(expiresAt)),
  ];
}

/** Which side may claim at a given unix time: "recipient" | "sender" | "locked". */
export function claimWindow({ unlockAt, expiresAt }, nowSeconds) {
  if (nowSeconds < unlockAt) return "locked";
  if (nowSeconds < expiresAt) return "recipient";
  return "sender";
}

/**
 * Build (but do not sign/submit) the createClaimableBalance transaction.
 * `senderAccount` is a Horizon account response for the sender.
 */
export function buildCreateVoucherTx({
  senderAccount,
  sender,
  recipient,
  amount,
  unlockAt,
  expiresAt,
  code,
  networkPassphrase = TESTNET_PASSPHRASE,
}) {
  validateVoucherParams({ sender, recipient, amount, unlockAt, expiresAt, code });
  return new TransactionBuilder(senderAccount, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(
      Operation.createClaimableBalance({
        asset: Asset.native(),
        amount: String(amount),
        claimants: voucherClaimants({ sender, recipient, unlockAt, expiresAt }),
      }),
    )
    .addMemo(Memo.text(voucherMemo(code ?? "VOUCHER")))
    .setTimeout(180)
    .build();
}

/** Build the claim transaction for whoever is entitled at claim time. */
export function buildClaimTx({
  claimerAccount,
  balanceId,
  code,
  networkPassphrase = TESTNET_PASSPHRASE,
}) {
  if (typeof balanceId !== "string" || !/^00000000[0-9a-f]{64}$/i.test(balanceId)) {
    throw new Error("balanceId must be the 72-hex-char claimable balance id (00000000 prefix + 32-byte hash)");
  }
  return new TransactionBuilder(claimerAccount, {
    fee: BASE_FEE,
    networkPassphrase,
  })
    .addOperation(Operation.claimClaimableBalance({ balanceId }))
    .addMemo(Memo.text(voucherMemo(code ?? "CLAIM")))
    .setTimeout(180)
    .build();
}

export function horizonTxLink(hash) {
  return `${HORIZON_TESTNET}/transactions/${hash}`;
}
export function expertTxLink(hash) {
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
export function expertAccountLink(publicKey) {
  return `https://stellar.expert/explorer/testnet/account/${publicKey}`;
}

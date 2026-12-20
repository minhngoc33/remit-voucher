#!/usr/bin/env node
// RemitVoucher end-to-end demo on Stellar TESTNET.
//
//   npm run demo
//
// What it does, with two throwaway testnet keypairs funded by Friendbot:
//   1. Sender creates voucher A (5 XLM), unlocking ~10s later; recipient claims it.
//   2. Sender creates voucher B (3 XLM) that expires unclaimed; sender reclaims it.
// Every step prints its transaction hash plus Horizon / stellar.expert links.
// Public evidence (public keys, balance IDs, tx hashes, times) is written to
// deployment.json and frontend/deployment.json. Secret keys exist only in
// memory for the length of this process and are never written anywhere.

import { writeFileSync } from "node:fs";
import { Horizon, Keypair } from "@stellar/stellar-sdk";
import {
  HORIZON_TESTNET,
  buildClaimTx,
  buildCreateVoucherTx,
  expertTxLink,
  horizonTxLink,
} from "../src/voucher.mjs";

const server = new Horizon.Server(HORIZON_TESTNET);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const nowSec = () => Math.floor(Date.now() / 1000);

async function fundWithFriendbot(publicKey) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(
        `https://friendbot.stellar.org/?addr=${encodeURIComponent(publicKey)}`,
        { signal: AbortSignal.timeout(20000) },
      );
      if (res.ok) return res.json();
      const body = await res.text();
      if (body.includes("already funded")) return { alreadyFunded: true };
      throw new Error(`Friendbot failed for ${publicKey}: HTTP ${res.status} ${body.slice(0, 200)}`);
    } catch (err) {
      // Friendbot sometimes funds the account but the response times out.
      try {
        await server.loadAccount(publicKey);
        return { fundedDespiteTimeout: true };
      } catch {}
      if (attempt === 3) throw err;
      console.log(`friendbot attempt ${attempt} failed (${err.message}), retrying...`);
      await sleep(3000);
    }
  }
}

async function submit(tx, signer, label) {
  tx.sign(signer);
  const result = await server.submitTransaction(tx);
  console.log(`${label}: ${result.hash}`);
  console.log(`  horizon: ${horizonTxLink(result.hash)}`);
  console.log(`  expert : ${expertTxLink(result.hash)}`);
  return result;
}

async function createVoucher({ senderKp, recipient, amount, unlockAt, expiresAt, code }) {
  const senderAccount = await server.loadAccount(senderKp.publicKey());
  const tx = buildCreateVoucherTx({
    senderAccount,
    sender: senderKp.publicKey(),
    recipient,
    amount,
    unlockAt,
    expiresAt,
    code,
  });
  const balanceId = tx.getClaimableBalanceId(0);
  const result = await submit(tx, senderKp, `create voucher ${code} (${amount} XLM)`);
  console.log(`  balanceId: ${balanceId}`);
  return { balanceId, createTxHash: result.hash };
}

async function claimVoucher({ claimerKp, balanceId, code, label }) {
  const account = await server.loadAccount(claimerKp.publicKey());
  const tx = buildClaimTx({ claimerAccount: account, balanceId, code });
  const result = await submit(tx, claimerKp, label);
  return result.hash;
}

async function main() {
  const senderKp = Keypair.random();
  const recipientKp = Keypair.random();
  console.log("sender   :", senderKp.publicKey());
  console.log("recipient:", recipientKp.publicKey());
  console.log("funding both accounts via Friendbot (testnet)...");
  await fundWithFriendbot(senderKp.publicKey());
  await fundWithFriendbot(recipientKp.publicKey());

  const t0 = nowSec();

  // Voucher A: unlocks in ~10 seconds, claimable by recipient for an hour.
  const a = await createVoucher({
    senderKp,
    recipient: recipientKp.publicKey(),
    amount: "5",
    unlockAt: t0 + 10,
    expiresAt: t0 + 3600,
    code: "DEMO-A",
  });

  // Voucher B: unlocks in ~10 seconds but expires ~25 seconds after creation,
  // so the demo can show the sender reclaim path instead of a recipient claim.
  const b = await createVoucher({
    senderKp,
    recipient: recipientKp.publicKey(),
    amount: "3",
    unlockAt: t0 + 10,
    expiresAt: t0 + 25,
    code: "DEMO-B",
  });

  const waitA = Math.max(0, (t0 + 12 - nowSec()) * 1000);
  console.log(`waiting ${Math.round(waitA / 1000)}s for voucher A to unlock...`);
  await sleep(waitA);
  const claimTxHash = await claimVoucher({
    claimerKp: recipientKp,
    balanceId: a.balanceId,
    code: "DEMO-A",
    label: "recipient claims voucher A",
  });

  const waitB = Math.max(0, (t0 + 27 - nowSec()) * 1000);
  console.log(`waiting ${Math.round(waitB / 1000)}s for voucher B to expire...`);
  await sleep(waitB);
  const reclaimTxHash = await claimVoucher({
    claimerKp: senderKp,
    balanceId: b.balanceId,
    code: "DEMO-B",
    label: "sender reclaims expired voucher B",
  });

  const deployment = {
    network: "testnet",
    horizon: HORIZON_TESTNET,
    generatedAt: new Date().toISOString(),
    sender: senderKp.publicKey(),
    recipient: recipientKp.publicKey(),
    vouchers: [
      {
        code: "DEMO-A",
        amountXlm: "5",
        balanceId: a.balanceId,
        unlockAt: t0 + 10,
        expiresAt: t0 + 3600,
        createTxHash: a.createTxHash,
        createTxLink: expertTxLink(a.createTxHash),
        outcome: "claimed-by-recipient",
        outcomeTxHash: claimTxHash,
        outcomeTxLink: expertTxLink(claimTxHash),
      },
      {
        code: "DEMO-B",
        amountXlm: "3",
        balanceId: b.balanceId,
        unlockAt: t0 + 10,
        expiresAt: t0 + 25,
        createTxHash: b.createTxHash,
        createTxLink: expertTxLink(b.createTxHash),
        outcome: "reclaimed-by-sender-after-expiry",
        outcomeTxHash: reclaimTxHash,
        outcomeTxLink: expertTxLink(reclaimTxHash),
      },
    ],
    note: "Throwaway testnet accounts. No secret keys are stored in this file.",
  };

  writeFileSync(new URL("../deployment.json", import.meta.url), JSON.stringify(deployment, null, 2) + "\n");
  writeFileSync(new URL("../frontend/deployment.json", import.meta.url), JSON.stringify(deployment, null, 2) + "\n");
  console.log("\nwrote deployment.json and frontend/deployment.json");
}

main().catch((err) => {
  const detail = err?.response?.data ?? err?.message ?? String(err);
  console.error("DEMO FAILED:", typeof detail === "string" ? detail : JSON.stringify(detail, null, 2));
  process.exit(1);
});

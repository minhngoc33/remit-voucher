# AGENTS.md — running RemitVoucher

- Install: `npm install` (Node 20+; only dependency is `@stellar/stellar-sdk`).
- Unit tests (offline, no network): `npm test`
- Live testnet demo (needs internet to Friendbot + Horizon testnet): `npm run demo`
  - Creates two throwaway testnet keypairs, funds them via Friendbot, creates
    two Claimable Balance vouchers, claims one as the recipient and reclaims
    the expired one as the sender. Takes under a minute including time waits.
  - Writes public evidence to `deployment.json` and `frontend/deployment.json`.
    Secret keys are never written to disk.
- Demo page: `npm run serve`, then open http://localhost:8080
- Do not commit `node_modules/`. `deployment.json` contains only public keys,
  balance IDs, tx hashes and timestamps, and is safe to commit.

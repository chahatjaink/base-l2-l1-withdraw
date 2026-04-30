# Base Azul withdrawal POC (web3.js, no viem)

Hand-rolled L2 → L1 ETH withdrawal flow on **Base Sepolia → Sepolia**, written in plain `web3.js` v4. No `viem`, no `@eth-optimism/sdk`. Tracks the Base **Azul** upgrade (mainnet target 2026-05-13) which adds TEE+ZK multiproofs and a ~1-day fast-finality path.

> Testnet only. Do not point this at mainnet without re-verifying contract addresses and gas params.

## Why hand-roll the proof?

This POC exists to prove we can integrate the OP Stack withdrawal flow without depending on a higher-level SDK. We do all four pieces ourselves:

1. parse `MessagePassed` event from the L2 receipt
2. compute `sentMessages[withdrawalHash]` storage slot and call `eth_getProof` on `L2ToL1MessagePasser`
3. find a `DisputeGameFactory` game whose `rootClaim()` matches our recomputed `OutputRootProof` for its committed L2 block
4. submit `proveWithdrawalTransaction` and later `finalizeWithdrawalTransaction` on `OptimismPortal2`

## Azul caveats baked into the code

- `findGameForWithdrawal` reads `respectedGameType()` from the portal so it picks up Azul's new game type post-upgrade automatically.
- `getStatus` reads `proofMaturityDelaySeconds()` and `disputeGameFinalityDelaySeconds()` live — when Base activates Azul fast finality (TEE+ZK both posted), the on-chain values move from ~7 days → ~1 day with no client code change.
- The 3.5-day proof-maturity delay that lived in `OptimismPortal2` pre-Azul is removed; that timing moves into `AggregateVerifier`. We don't model the multiproof internals — we just trust the on-chain timing.

[UNVERIFIED] until tested on live Sepolia: whether `IDisputeGame.l2BlockNumber()` and `rootClaim()` keep their current return shape on Azul's `AggregateVerifier`. Spec says yes; code defensively skips games whose interface calls revert.

## Setup

```bash
cp .env.example .env
# fill PRIVATE_KEY (test wallet only), L1_RPC, L2_RPC
npm install
```

## Run (three resumable phases)

```bash
node bin/cli.js initiate    # L2 tx — submits to L2ToL1MessagePasser
node bin/cli.js status      # poll until 'ready-to-prove'
node bin/cli.js prove       # L1 tx — OptimismPortal2.proveWithdrawalTransaction
node bin/cli.js status      # poll until 'ready-to-finalize'
node bin/cli.js finalize    # L1 tx — OptimismPortal2.finalizeWithdrawalTransaction
```

State (tx hashes, withdrawal hash, dispute game proxy) is persisted in `.state.json` so each command can be run minutes/hours/days apart.

## Test

```bash
npm test
```

Unit tests cover slot derivation, output-root hashing, and event decoding. They are fully offline (mock `Web3` instance, no RPC calls). Integration testing is manual (run the CLI against Sepolia).

## Files

| Path | Purpose |
|---|---|
| `src/constants.js` | addresses + minimal ABIs (verified Base Sepolia) |
| `src/clients.js` | builds two `Web3` clients + signer |
| `src/proof.js` | slot, output root, event decode, dispute-game finder |
| `src/withdraw.js` | three-phase flow + `getStatus` |
| `bin/cli.js` | CLI dispatcher |
| `test/proof.test.js` | offline unit tests |

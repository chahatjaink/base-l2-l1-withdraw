import { readFile, writeFile } from 'node:fs/promises';
import { ADDR, GAME_STATUS, L2_TO_L1_MESSAGE_PASSER_ABI, OPTIMISM_PORTAL_2_ABI } from './constants.js';
import { buildProofAtL2Block, decodeMessagePassed, findGameForWithdrawal, readGameStatus } from './proof.js';

const STATE_FILE = '.state.json';

async function loadState() {
  try {
    return JSON.parse(await readFile(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
}

async function saveState(state) {
  await writeFile(STATE_FILE, JSON.stringify(state, null, 2));
}

// PHASE 1
export async function initiate({ l2, account, amountWei }) {
  const passer = new l2.eth.Contract(L2_TO_L1_MESSAGE_PASSER_ABI, ADDR.L2_TO_L1_MESSAGE_PASSER);

  const tx = await passer.methods
    .initiateWithdrawal(account.address, '0', '0x')
    .send({ from: account.address, value: amountWei.toString(), gas: '200000' });

  const state = await loadState();
  state.initiateTxHash = tx.transactionHash;
  state.amountWei = amountWei.toString();
  await saveState(state);

  console.log(`[initiate] L2 tx: ${tx.transactionHash}`);
  console.log(`[initiate] L2 block: ${tx.blockNumber}`);
  return tx.transactionHash;
}

// PHASE 2
export async function prove({ l1, l2, account }) {
  const state = await loadState();
  if (!state.initiateTxHash) throw new Error('No initiate tx in .state.json — run `initiate` first');

  const receipt = await l2.eth.getTransactionReceipt(state.initiateTxHash);
  if (!receipt) throw new Error('L2 receipt not found yet');

  const { withdrawalTx, withdrawalHash } = decodeMessagePassed(l2, receipt);

  const portal = new l1.eth.Contract(OPTIMISM_PORTAL_2_ABI, ADDR.OPTIMISM_PORTAL_2);
  const already = await portal.methods.provenWithdrawals(withdrawalHash, account.address).call();
  if (Number(already.timestamp) > 0) {
    console.log(`[prove] already proven at ts=${already.timestamp}, game=${already.disputeGameProxy}`);
    state.withdrawalHash = withdrawalHash;
    state.withdrawalTx = withdrawalTx;
    state.gameProxy = already.disputeGameProxy;
    state.proveTimestamp = Number(already.timestamp);
    await saveState(state);
    return null;
  }

  const found = await findGameForWithdrawal(l1, l2, receipt.blockNumber, withdrawalHash);
  console.log(`[prove] using game index=${found.gameIndex} proxy=${found.gameProxy} block=${found.gameL2Block}`);

  const tuple = [
    withdrawalTx.nonce,
    withdrawalTx.sender,
    withdrawalTx.target,
    withdrawalTx.value,
    withdrawalTx.gasLimit,
    withdrawalTx.data,
  ];
  const orpTuple = [
    found.outputRootProof.version,
    found.outputRootProof.stateRoot,
    found.outputRootProof.messagePasserStorageRoot,
    found.outputRootProof.latestBlockhash,
  ];

  const tx = await portal.methods
    .proveWithdrawalTransaction(tuple, found.gameIndex, orpTuple, found.withdrawalProof)
    .send({ from: account.address, gas: '500000' });

  state.withdrawalHash = withdrawalHash;
  state.withdrawalTx = withdrawalTx;
  state.gameProxy = found.gameProxy;
  state.proveTxHash = tx.transactionHash;
  await saveState(state);

  console.log(`[prove] L1 tx: ${tx.transactionHash}`);
  return tx.transactionHash;
}

// PHASE 3
export async function finalize({ l1, account }) {
  const state = await loadState();
  if (!state.withdrawalHash || !state.withdrawalTx) {
    throw new Error('No proven withdrawal in .state.json — run `prove` first');
  }

  const portal = new l1.eth.Contract(OPTIMISM_PORTAL_2_ABI, ADDR.OPTIMISM_PORTAL_2);

  const isFinalized = await portal.methods.finalizedWithdrawals(state.withdrawalHash).call();
  if (isFinalized) {
    console.log('[finalize] already finalized');
    return null;
  }

  const status = await getStatus({ l1, account });
  if (status.state !== 'ready-to-finalize') {
    console.log(`[finalize] not ready: ${status.state} — ${status.detail}`);
    return null;
  }

  const tuple = [
    state.withdrawalTx.nonce,
    state.withdrawalTx.sender,
    state.withdrawalTx.target,
    state.withdrawalTx.value,
    state.withdrawalTx.gasLimit,
    state.withdrawalTx.data,
  ];
  const tx = await portal.methods
    .finalizeWithdrawalTransaction(tuple)
    .send({ from: account.address, gas: '500000' });

  state.finalizeTxHash = tx.transactionHash;
  await saveState(state);

  console.log(`[finalize] L1 tx: ${tx.transactionHash}`);
  return tx.transactionHash;
}

// Status mirrors the behavior of viem's getWithdrawalStatus, hand-rolled
// because we don't depend on viem op-stack.
//
// AZUL NOTE: in Azul the dispute-game finality delay (proofMaturityDelaySeconds)
// drops to ~1 day when both TEE and ZK proofs back the same proposal, otherwise
// remains 7 days. The portal still exposes proofMaturityDelaySeconds() — we
// just read whatever value is configured on chain.
export async function getStatus({ l1, account }) {
  const state = await loadState();
  if (!state.initiateTxHash) return { state: 'not-initiated' };

  const portal = new l1.eth.Contract(OPTIMISM_PORTAL_2_ABI, ADDR.OPTIMISM_PORTAL_2);

  if (!state.withdrawalHash) return { state: 'waiting-to-prove', detail: 'no proof submitted yet' };

  if (await portal.methods.finalizedWithdrawals(state.withdrawalHash).call()) {
    return { state: 'finalized' };
  }

  const proven = await portal.methods
    .provenWithdrawals(state.withdrawalHash, account.address)
    .call();
  const provenTs = Number(proven.timestamp);
  if (provenTs === 0) return { state: 'waiting-to-prove' };

  const game = await readGameStatus(l1, proven.disputeGameProxy);
  if (game.status === GAME_STATUS.CHALLENGER_WINS) {
    return { state: 'invalid', detail: 'dispute game went to challenger — must re-prove' };
  }
  if (game.status === GAME_STATUS.IN_PROGRESS) {
    return { state: 'waiting-to-finalize', detail: 'dispute game still in progress' };
  }

  const proofMaturity = Number(await portal.methods.proofMaturityDelaySeconds().call());
  const finalityDelay = Number(await portal.methods.disputeGameFinalityDelaySeconds().call());
  const now = Math.floor(Date.now() / 1000);

  const proofReadyAt = provenTs + proofMaturity;
  const gameReadyAt = game.resolvedAt + finalityDelay;
  const readyAt = Math.max(proofReadyAt, gameReadyAt);

  if (now < readyAt) {
    return {
      state: 'waiting-to-finalize',
      detail: `ready in ${readyAt - now}s (proofMaturity=${proofMaturity}, gameFinality=${finalityDelay})`,
    };
  }

  return { state: 'ready-to-finalize' };
}

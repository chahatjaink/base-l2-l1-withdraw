import {
  ADDR,
  DISPUTE_GAME_ABI,
  DISPUTE_GAME_FACTORY_ABI,
  GAME_STATUS,
  L2_TO_L1_MESSAGE_PASSER_ABI,
  OPTIMISM_PORTAL_2_ABI,
  SENT_MESSAGES_SLOT,
} from './constants.js';

// Storage slot for sentMessages[withdrawalHash] in L2ToL1MessagePasser.
// solidity: keccak256(abi.encode(key, slotIndex)) for mapping(bytes32 => bool) at slot 0
export function sentMessagesSlot(web3, withdrawalHash) {
  const encoded = web3.eth.abi.encodeParameters(
    ['bytes32', 'uint256'],
    [withdrawalHash, SENT_MESSAGES_SLOT.toString()],
  );
  return web3.utils.keccak256(encoded);
}

// keccak256(abi.encodePacked(version, stateRoot, messagePasserStorageRoot, latestBlockhash))
export function computeOutputRoot(web3, { version, stateRoot, messagePasserStorageRoot, latestBlockhash }) {
  const packed =
    '0x' +
    version.slice(2) +
    stateRoot.slice(2) +
    messagePasserStorageRoot.slice(2) +
    latestBlockhash.slice(2);
  return web3.utils.keccak256(packed);
}

// Pulls MessagePassed log from the L2 receipt and decodes it.
export function decodeMessagePassed(web3, receipt) {
  const messagePassedTopic = web3.eth.abi.encodeEventSignature(
    'MessagePassed(uint256,address,address,uint256,uint256,bytes,bytes32)',
  );

  const log = receipt.logs.find(
    (l) =>
      l.address.toLowerCase() === ADDR.L2_TO_L1_MESSAGE_PASSER.toLowerCase() &&
      l.topics[0] === messagePassedTopic,
  );
  if (!log) throw new Error('No MessagePassed event in L2 receipt');

  const decoded = web3.eth.abi.decodeLog(
    L2_TO_L1_MESSAGE_PASSER_ABI.find((x) => x.type === 'event' && x.name === 'MessagePassed').inputs,
    log.data,
    log.topics.slice(1),
  );

  return {
    withdrawalTx: {
      nonce: decoded.nonce.toString(),
      sender: decoded.sender,
      target: decoded.target,
      value: decoded.value.toString(),
      gasLimit: decoded.gasLimit.toString(),
      data: decoded.data,
    },
    withdrawalHash: decoded.withdrawalHash,
  };
}

// Builds the OutputRootProof + storage proof needed for proveWithdrawalTransaction
// against a specific L2 block (the dispute game's committed block, NOT the
// receipt's block — the game commits to a checkpoint at or after the receipt).
export async function buildProofAtL2Block(l2, l2BlockNumber, withdrawalHash) {
  const block = await l2.eth.getBlock(l2BlockNumber);
  if (!block) throw new Error(`L2 block ${l2BlockNumber} not found`);

  const slot = sentMessagesSlot(l2, withdrawalHash);
  const proof = await l2.eth.getProof(
    ADDR.L2_TO_L1_MESSAGE_PASSER,
    [slot],
    l2BlockNumber,
  );

  const outputRootProof = {
    version: '0x' + '00'.repeat(32),
    stateRoot: block.stateRoot,
    messagePasserStorageRoot: proof.storageHash,
    latestBlockhash: block.hash,
  };

  // sanity: storage value must be 1 (sentMessages[withdrawalHash] = true)
  // web3 returns the value as bigint
  if (BigInt(proof.storageProof[0].value) !== 1n) {
    throw new Error(
      `Withdrawal hash ${withdrawalHash} not yet committed at L2 block ${l2BlockNumber} (slot value=${proof.storageProof[0].value}). Wait for a later proposal.`,
    );
  }

  return {
    outputRootProof,
    withdrawalProof: proof.storageProof[0].proof,
  };
}

// Walks games from latest backward looking for one that:
//   - commits to an L2 block >= receipt block (so our withdrawal is in scope)
//   - has the respected game type
//   - is not blacklisted by the portal
//   - rootClaim matches what we recompute for that block
//
// AZUL NOTE: Azul replaces the FaultDisputeGame implementation with
// AggregateVerifier, but DisputeGameFactory and the IDisputeGame interface
// stay. respectedGameType() will return Azul's new game type post-upgrade.
export async function findGameForWithdrawal(l1, l2, receiptBlockNumber, withdrawalHash, opts = {}) {
  const { maxScan = 200 } = opts;

  const factory = new l1.eth.Contract(DISPUTE_GAME_FACTORY_ABI, ADDR.DISPUTE_GAME_FACTORY);
  const portal = new l1.eth.Contract(OPTIMISM_PORTAL_2_ABI, ADDR.OPTIMISM_PORTAL_2);

  const respectedType = Number(await portal.methods.respectedGameType().call());
  const total = BigInt(await factory.methods.gameCount().call());
  if (total === 0n) throw new Error('No dispute games created yet');

  const stop = total > BigInt(maxScan) ? total - BigInt(maxScan) : 0n;

  for (let i = total - 1n; i >= stop; i--) {
    const [gameType, , proxy] = Object.values(await factory.methods.gameAtIndex(i.toString()).call());
    if (Number(gameType) !== respectedType) continue;

    const blacklisted = await portal.methods.disputeGameBlacklist(proxy).call();
    if (blacklisted) continue;

    const game = new l1.eth.Contract(DISPUTE_GAME_ABI, proxy);
    let l2BlockNumber, rootClaim;
    try {
      l2BlockNumber = BigInt(await game.methods.l2BlockNumber().call());
      rootClaim = await game.methods.rootClaim().call();
    } catch {
      continue;
    }
    if (l2BlockNumber < BigInt(receiptBlockNumber)) break; // older games are even older

    const built = await buildProofAtL2Block(l2, l2BlockNumber.toString(), withdrawalHash).catch(() => null);
    if (!built) continue;

    const computed = computeOutputRoot(l1, built.outputRootProof);
    if (computed.toLowerCase() !== rootClaim.toLowerCase()) continue;

    return {
      gameIndex: i.toString(),
      gameProxy: proxy,
      gameL2Block: l2BlockNumber.toString(),
      ...built,
    };
  }

  throw new Error(
    `No matching dispute game found in last ${maxScan} games for withdrawal at L2 block ${receiptBlockNumber}. Wait for the next proposal.`,
  );
}

export async function readGameStatus(l1, gameProxy) {
  const game = new l1.eth.Contract(DISPUTE_GAME_ABI, gameProxy);
  const [status, resolvedAt] = await Promise.all([
    game.methods.status().call().then(Number),
    game.methods.resolvedAt().call().then((x) => Number(x)),
  ]);
  return {
    status,
    resolvedAt,
    isFinalized: status === GAME_STATUS.DEFENDER_WINS,
  };
}

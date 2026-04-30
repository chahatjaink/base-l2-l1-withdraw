// Base Sepolia <-> Sepolia. Mainnet is intentionally not wired up.
// Source: docs.base.org/base-chain/network-information/base-contracts (verified 2026-04-30)
export const ADDR = {
  L2_TO_L1_MESSAGE_PASSER: '0x4200000000000000000000000000000000000016',
  OPTIMISM_PORTAL_2: '0x49f53e41452C74589E85cA1677426Ba426459e85',
  DISPUTE_GAME_FACTORY: '0xd6E6dBf4F7EA0ac412fD8b65ED297e64BB7a06E1',
};

export const CHAIN_ID = {
  L1: 11155111n,
  L2: 84532n,
};

// sentMessages is the only state slot in L2ToL1MessagePasser (slot 0).
export const SENT_MESSAGES_SLOT = 0n;

export const L2_TO_L1_MESSAGE_PASSER_ABI = [
  {
    type: 'function',
    name: 'initiateWithdrawal',
    stateMutability: 'payable',
    inputs: [
      { name: '_target', type: 'address' },
      { name: '_gasLimit', type: 'uint256' },
      { name: '_data', type: 'bytes' },
    ],
    outputs: [],
  },
  {
    type: 'event',
    name: 'MessagePassed',
    inputs: [
      { name: 'nonce', type: 'uint256', indexed: true },
      { name: 'sender', type: 'address', indexed: true },
      { name: 'target', type: 'address', indexed: true },
      { name: 'value', type: 'uint256', indexed: false },
      { name: 'gasLimit', type: 'uint256', indexed: false },
      { name: 'data', type: 'bytes', indexed: false },
      { name: 'withdrawalHash', type: 'bytes32', indexed: false },
    ],
    anonymous: false,
  },
];

export const OPTIMISM_PORTAL_2_ABI = [
  {
    type: 'function',
    name: 'proveWithdrawalTransaction',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: '_tx',
        type: 'tuple',
        components: [
          { name: 'nonce', type: 'uint256' },
          { name: 'sender', type: 'address' },
          { name: 'target', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'gasLimit', type: 'uint256' },
          { name: 'data', type: 'bytes' },
        ],
      },
      { name: '_disputeGameIndex', type: 'uint256' },
      {
        name: '_outputRootProof',
        type: 'tuple',
        components: [
          { name: 'version', type: 'bytes32' },
          { name: 'stateRoot', type: 'bytes32' },
          { name: 'messagePasserStorageRoot', type: 'bytes32' },
          { name: 'latestBlockhash', type: 'bytes32' },
        ],
      },
      { name: '_withdrawalProof', type: 'bytes[]' },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'finalizeWithdrawalTransaction',
    stateMutability: 'nonpayable',
    inputs: [
      {
        name: '_tx',
        type: 'tuple',
        components: [
          { name: 'nonce', type: 'uint256' },
          { name: 'sender', type: 'address' },
          { name: 'target', type: 'address' },
          { name: 'value', type: 'uint256' },
          { name: 'gasLimit', type: 'uint256' },
          { name: 'data', type: 'bytes' },
        ],
      },
    ],
    outputs: [],
  },
  {
    type: 'function',
    name: 'provenWithdrawals',
    stateMutability: 'view',
    inputs: [
      { name: '', type: 'bytes32' },
      { name: '', type: 'address' },
    ],
    outputs: [
      { name: 'disputeGameProxy', type: 'address' },
      { name: 'timestamp', type: 'uint64' },
    ],
  },
  {
    type: 'function',
    name: 'finalizedWithdrawals',
    stateMutability: 'view',
    inputs: [{ name: '', type: 'bytes32' }],
    outputs: [{ name: '', type: 'bool' }],
  },
  {
    type: 'function',
    name: 'proofMaturityDelaySeconds',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'disputeGameFinalityDelaySeconds',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'respectedGameType',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint32' }],
  },
  {
    type: 'function',
    name: 'disputeGameBlacklist',
    stateMutability: 'view',
    inputs: [{ name: '', type: 'address' }],
    outputs: [{ name: '', type: 'bool' }],
  },
];

export const DISPUTE_GAME_FACTORY_ABI = [
  {
    type: 'function',
    name: 'gameCount',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'gameAtIndex',
    stateMutability: 'view',
    inputs: [{ name: '_index', type: 'uint256' }],
    outputs: [
      { name: 'gameType_', type: 'uint32' },
      { name: 'timestamp_', type: 'uint64' },
      { name: 'proxy_', type: 'address' },
    ],
  },
];

// Minimal IDisputeGame surface used for read-only checks.
// Azul's AggregateVerifier preserves these per spec; if a call reverts on a
// future game type, treat that game as "not yet eligible" and skip.
export const DISPUTE_GAME_ABI = [
  {
    type: 'function',
    name: 'l2BlockNumber',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint256' }],
  },
  {
    type: 'function',
    name: 'rootClaim',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'bytes32' }],
  },
  {
    type: 'function',
    name: 'status',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint8' }],
  },
  {
    type: 'function',
    name: 'resolvedAt',
    stateMutability: 'view',
    inputs: [],
    outputs: [{ name: '', type: 'uint64' }],
  },
];

// IDisputeGame.status enum: 0 = IN_PROGRESS, 1 = CHALLENGER_WINS, 2 = DEFENDER_WINS
export const GAME_STATUS = {
  IN_PROGRESS: 0,
  CHALLENGER_WINS: 1,
  DEFENDER_WINS: 2,
};

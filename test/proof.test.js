import { describe, expect, it } from 'vitest';
import { Web3 } from 'web3';
import { computeOutputRoot, decodeMessagePassed, sentMessagesSlot } from '../src/proof.js';

const web3 = new Web3();

describe('sentMessagesSlot', () => {
  it('should match the canonical mapping slot for sentMessages[withdrawalHash]', () => {
    const withdrawalHash = '0x' + '11'.repeat(32);
    const expected = web3.utils.keccak256(
      web3.eth.abi.encodeParameters(['bytes32', 'uint256'], [withdrawalHash, '0']),
    );
    expect(sentMessagesSlot(web3, withdrawalHash)).toBe(expected);
  });

  it('should produce different slots for different withdrawal hashes', () => {
    const a = sentMessagesSlot(web3, '0x' + 'aa'.repeat(32));
    const b = sentMessagesSlot(web3, '0x' + 'bb'.repeat(32));
    expect(a).not.toBe(b);
  });
});

describe('computeOutputRoot', () => {
  it('should equal keccak256(version || stateRoot || messagePasserStorageRoot || latestBlockhash)', () => {
    const proof = {
      version: '0x' + '00'.repeat(32),
      stateRoot: '0x' + '01'.repeat(32),
      messagePasserStorageRoot: '0x' + '02'.repeat(32),
      latestBlockhash: '0x' + '03'.repeat(32),
    };
    const expected = web3.utils.keccak256(
      '0x' + '00'.repeat(32) + '01'.repeat(32) + '02'.repeat(32) + '03'.repeat(32),
    );
    expect(computeOutputRoot(web3, proof)).toBe(expected);
  });

  it('should produce a different root when any field changes', () => {
    const base = {
      version: '0x' + '00'.repeat(32),
      stateRoot: '0x' + '01'.repeat(32),
      messagePasserStorageRoot: '0x' + '02'.repeat(32),
      latestBlockhash: '0x' + '03'.repeat(32),
    };
    const a = computeOutputRoot(web3, base);
    const b = computeOutputRoot(web3, { ...base, stateRoot: '0x' + 'ff'.repeat(32) });
    expect(a).not.toBe(b);
  });
});

describe('decodeMessagePassed', () => {
  it('should decode a real-shape MessagePassed log into the WithdrawalTransaction tuple + hash', () => {
    const sender = '0x' + '11'.repeat(20);
    const target = '0x' + '22'.repeat(20);
    const nonce = '7';
    const value = '1000000000000000';
    const gasLimit = '0';
    const data = '0x';
    const withdrawalHash = '0x' + 'ab'.repeat(32);

    const sig = web3.eth.abi.encodeEventSignature(
      'MessagePassed(uint256,address,address,uint256,uint256,bytes,bytes32)',
    );

    const log = {
      address: '0x4200000000000000000000000000000000000016',
      topics: [
        sig,
        web3.eth.abi.encodeParameter('uint256', nonce),
        web3.eth.abi.encodeParameter('address', sender),
        web3.eth.abi.encodeParameter('address', target),
      ],
      data: web3.eth.abi.encodeParameters(
        ['uint256', 'uint256', 'bytes', 'bytes32'],
        [value, gasLimit, data, withdrawalHash],
      ),
    };

    const result = decodeMessagePassed(web3, { logs: [log] });
    expect(result.withdrawalHash.toLowerCase()).toBe(withdrawalHash);
    expect(result.withdrawalTx.nonce).toBe(nonce);
    expect(result.withdrawalTx.sender.toLowerCase()).toBe(sender);
    expect(result.withdrawalTx.target.toLowerCase()).toBe(target);
    expect(result.withdrawalTx.value).toBe(value);
    expect(result.withdrawalTx.gasLimit).toBe(gasLimit);
    expect(result.withdrawalTx.data).toBe('0x');
  });

  it('should throw when no MessagePassed event is in the receipt', () => {
    expect(() => decodeMessagePassed(web3, { logs: [] })).toThrow(/No MessagePassed/);
  });

  it('should ignore logs from unrelated addresses', () => {
    const sig = web3.eth.abi.encodeEventSignature(
      'MessagePassed(uint256,address,address,uint256,uint256,bytes,bytes32)',
    );
    const unrelated = {
      address: '0xdeaddeaddeaddeaddeaddeaddeaddeaddead0001',
      topics: [sig, '0x' + '00'.repeat(32), '0x' + '00'.repeat(32), '0x' + '00'.repeat(32)],
      data: '0x',
    };
    expect(() => decodeMessagePassed(web3, { logs: [unrelated] })).toThrow(/No MessagePassed/);
  });
});

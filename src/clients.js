import 'dotenv/config';
import { Web3 } from 'web3';

function required(name) {
  const v = process.env[name];
  if (!v) throw new Error(`Missing env var: ${name}`);
  return v;
}

export function buildClients() {
  const pk = required('PRIVATE_KEY');
  const l1 = new Web3(required('L1_RPC'));
  const l2 = new Web3(required('L2_RPC'));

  const account = l1.eth.accounts.privateKeyToAccount(pk);
  l1.eth.accounts.wallet.add(account);
  l2.eth.accounts.wallet.add(account);

  return { l1, l2, account };
}

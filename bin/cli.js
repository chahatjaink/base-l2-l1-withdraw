#!/usr/bin/env node
import { buildClients } from '../src/clients.js';
import { finalize, getStatus, initiate, prove } from '../src/withdraw.js';

const cmd = process.argv[2];
const amountWei = BigInt(process.env.WITHDRAW_AMOUNT_WEI ?? '1000000000000000');

const { l1, l2, account } = buildClients();
console.log(`account: ${account.address}`);

try {
  switch (cmd) {
    case 'initiate':
      await initiate({ l2, account, amountWei });
      break;
    case 'prove':
      await prove({ l1, l2, account });
      break;
    case 'finalize':
      await finalize({ l1, account });
      break;
    case 'status': {
      const s = await getStatus({ l1, account });
      console.log(JSON.stringify(s, null, 2));
      break;
    }
    default:
      console.error('usage: node bin/cli.js <initiate|prove|finalize|status>');
      process.exit(1);
  }
} catch (err) {
  console.error(`error in ${cmd}:`, err.message);
  process.exitCode = 1;
}

import { plan } from '../plan.mjs';
import { answer } from '../execute.mjs';
import { openStores } from '../../src/stores.mjs';
import { rows, lines } from '../../src/io.mjs';
const s = await openStores(),
  all = [];
try {
  for (const [i, { message }] of rows('customer-lab/blind.jsonl').entries()) {
    const p = plan(message);
    const output = p.status ? p : (await answer(s, p)).output;
    if (output.status !== 'COMPLETE' && i < 220) console.log(i + 1, output);
    all.push({ message, output, id: 'U' + String(i + 1).padStart(3, '0'), stage: 'unit' });
  }
  lines('next/.unit.jsonl', all);
} finally {
  await s.close();
}

// Same system header and card descriptions as the shortlist experiment. Keep the candidate list constant.
import fs from 'node:fs';
import { propose } from '../runtime/model.mjs';
import { sha, context, ids } from '../runtime/cards.mjs';
const data = JSON.parse(fs.readFileSync('offline/inputs.json'));
const fd = fs.openSync(process.argv[2] || 'results/control.jsonl', 'wx');
for (const { id, question } of data) {
  let row = { id, signature: sha([context, question, ids]) };
  try {
    Object.assign(row, await propose(question, ids));
  } catch (e) {
    row.error = e.name === 'TimeoutError' ? 'TIMEOUT' : e.name;
  }
  fs.writeSync(fd, JSON.stringify(row) + '\n');
  console.log(id, row.plan || row.error, row.modelMs);
}
fs.closeSync(fd);

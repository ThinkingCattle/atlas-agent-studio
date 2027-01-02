// Produce a planning trace from a sealed, answer-free shortlist. No business data is read.
import fs from 'node:fs';
import { propose } from '../runtime/model.mjs';
import { sha, context } from '../runtime/cards.mjs';
const data = JSON.parse(fs.readFileSync('results/audit.recall.json'));
const path = process.argv[2] || 'results/proposals.jsonl';
const fd = fs.openSync(path, 'wx');
for (const { id, question, shortlist } of data) {
  let row = { id, signature: sha([context, question, shortlist]) };
  try {
    Object.assign(row, await propose(question, shortlist));
  } catch (e) {
    row.error = e.name === 'TimeoutError' ? 'TIMEOUT' : e.name;
  }
  fs.writeSync(fd, JSON.stringify(row) + '\n');
  console.log(id, row.plan || row.error, row.modelMs);
}
fs.closeSync(fd);

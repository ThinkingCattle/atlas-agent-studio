import fs from 'node:fs';
import { expand, weak } from '../runtime/expand.mjs';
import { openRecall } from '../runtime/retrieve.mjs';
import { propose } from '../runtime/model.mjs';
import { sha, context } from '../runtime/cards.mjs';
const data = JSON.parse(fs.readFileSync('results/audit.recall.json'));
const pool = await openRecall();
const fd = fs.openSync(process.argv[2] || 'results/supplement.jsonl', 'wx');
try {
  for (const r of data.filter(weak)) {
    const row = { id: r.id };
    try {
      const x = await expand(r.question, r, pool);
      Object.assign(row, x);
      row.signature = sha([context, r.question, x.shortlist]);
      Object.assign(row, await propose(r.question, x.shortlist));
    } catch (e) {
      row.error = e.message;
    }
    fs.writeSync(fd, JSON.stringify(row) + '\n');
    console.log(row.id, row.rewrite?.hint, row.plan || row.error);
  }
} finally {
  fs.closeSync(fd);
  await pool.close();
}

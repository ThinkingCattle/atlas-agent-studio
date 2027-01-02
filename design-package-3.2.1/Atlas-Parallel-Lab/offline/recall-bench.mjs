import fs from 'node:fs';
import { openRecall } from '../runtime/retrieve.mjs';
import { context } from '../runtime/cards.mjs';
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const src = 'offline/';
const groups = Object.fromEntries(
  ['dev', 'holdout', 'probe'].map((k) => [
    k,
    read(src + k + '.json').map(({ id, question }) => ({ id, question })),
  ]),
);
groups.audit = read('../Atlas-Model-Trial/inputs.json');
const r = await openRecall();
try {
  await r.lookup('Show company spend');
  for (const set of ['audit', 'dev', 'holdout', 'probe']) {
    const rows = [];
    for (const item of groups[set]) rows.push({ ...item, ...(await r.lookup(item.question)) });
    fs.writeFileSync('results/' + set + '.recall.json', JSON.stringify(rows));
    console.log(set, rows.length, rows.filter((x) => x.degraded.length).length);
  }
  const timings = [];
  for (const [i, v] of groups.audit.entries()) {
    const results = {};
    for (const serial of i % 2 ? [true, false] : [false, true]) {
      const x = await r.lookup(v.question, context, { serial });
      results[serial ? 'serial' : 'parallel'] = { ms: x.ms, top: x.shortlist, degraded: x.degraded };
    }
    timings.push(results);
  }
  fs.writeFileSync('results/timing.json', JSON.stringify(timings, null, 2));
} finally {
  await r.close();
}

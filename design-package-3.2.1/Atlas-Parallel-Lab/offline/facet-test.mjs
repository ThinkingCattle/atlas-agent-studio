// Post-hoc analysis. No tuning, no changes to the frozen benchmark.
import fs from 'node:fs';
import { facets } from '../runtime/facets.mjs';
import { openRecall } from '../runtime/retrieve.mjs';
const pool = await openRecall({ budget: 5000 });
const read = (p) => JSON.parse(fs.readFileSync(p, 'utf8'));
const output = [];
try {
  for (const group of ['dev', 'holdout', 'probe']) {
    const original = read('results/' + group + '.recall.json');
    for (const r of original) {
      const { topic, devices } = facets(r.question);
      if (!devices.length || !topic) continue;
      const trial = await pool.lookup(topic);
      if (trial.degraded.length) throw Error('DEGRADED');
      output.push({ group, id: r.id, devices, topic, original: r.shortlist, trial: trial.shortlist });
    }
  }
} finally {
  await pool.close();
}
for (const r of output) {
  const ref = read('offline/oracle/' + r.group + '.json').find((x) => x.id === r.id);
  if (ref.expected.status !== 'COMPLETE') continue;
  const gold = ref.spec.split(' ')[0].split(/[, @]/);
  r.before = gold.every((k) => r.original.includes(k));
  r.after = gold.every((k) => r.trial.includes(k));
}
fs.writeFileSync('results/facets.json', JSON.stringify(output, null, 2));
console.log(
  output.filter((r) => r.before !== undefined).length,
  output.filter((r) => r.before).length,
  output.filter((r) => r.after).length,
  output.filter((r) => r.before !== r.after).map((x) => x.id),
);

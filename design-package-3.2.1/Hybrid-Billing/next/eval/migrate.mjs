// Exercise the production compiler with a different physical vocabulary, then remove the temporary copy.
import { strict as assert } from 'node:assert';
import path from 'node:path';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import { file, save, rows, json, read } from '../../src/io.mjs';
import { fields } from '../metrics.mjs';
const location = [file('../Atlas-Optimizer-2.1'), file('../../atlas-optimizer')].find((x) =>
  fs.existsSync(path.join(x, 'evolution/transfer.mjs')),
);
const { migrate } = await import(pathToFileURL(path.join(location, 'evolution/transfer.mjs')));
const jsonTenant = json('assets/identity.json').tenant;
const base = json('assets/ontology.json');
const next = structuredClone(base);
const metricMap = JSON.parse(JSON.stringify(fields));
save('next/artifacts/metrics.json', metricMap);
const remap = Object.fromEntries(base.entities.map((x) => [x.name, 'B2B_' + x.concept]));
for (const x of next.entities) x.name = remap[x.name];
for (const x of next.relations) {
  x.source = remap[x.source];
  x.target = remap[x.target];
}
for (const d of next.domains) if (d.entities) d.entities = d.entities.map((x) => remap[x] || x);
next.snapshot = '20261218-remap';
const ok = migrate(base, next, metricMap);
assert.equal(ok.renamed.length, 120);
assert.equal(ok.edges, 250);
assert.equal(ok.decision, 'REPLAY_REQUIRED');
save('next/artifacts/remap-proposal.json', ok);
const damaged = structuredClone(next);
damaged.entities.find((x) => x.concept === 'Payment').storage = 'graph';
damaged.relations = damaged.relations.filter((x) => x.type !== 'SUBSCRIBED_OFFER');
const bad = migrate(base, damaged, metricMap);
assert.equal(bad.decision, 'BLOCK');
assert(bad.issues.some((x) => x.reason === 'STORAGE'));
assert(bad.impacts.some((x) => x.metric === 'paid' && x.action === 'BLOCK'));
save('next/artifacts/blocked-proposal.json', bad);
const temp = fs.mkdtempSync(file('.migration-'));
const copy = (name, content) => {
  const f = path.join(temp, name);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, content);
};
try {
  for (const name of [
    'src/io.mjs',
    'src/org.mjs',
    'src/stores.mjs',
    'assets/identity.json',
    'data/directory.json',
    ...fs
      .readdirSync(file('next'))
      .filter((f) => /\.(txt|json|mjs)$/.test(f))
      .map((f) => 'next/' + f),
  ])
    copy(name, read(name));
  copy('assets/ontology.json', JSON.stringify(next));
  copy('data/edges.jsonl', read('data/edges.jsonl'));
  let changed = 0;
  copy(
    'data/facts.jsonl',
    rows('data/facts.jsonl')
      .map((r) => {
        // Isolated counterfactual: one valid usage observation gains 321 MB.
        if (
          !changed &&
          r.kind === 'UsageSummary' &&
          r.tenant === jsonTenant &&
          r.period === '2026-11' &&
          r.state === 'OK'
        ) {
          r.units += 321;
          changed++;
        }
        r.kind = remap[r.kind];
        return JSON.stringify(r);
      })
      .join('\n'),
  );
  assert.equal(changed, 1);
  const mod = (p) => import(pathToFileURL(path.join(temp, p)));
  const { openStores } = await mod('src/stores.mjs'),
    { answer } = await mod('next/execute.mjs'),
    { plan } = await mod('next/plan.mjs');
  const store = await openStores();
  const outcomes = [];
  try {
    for (const q of [
      '上月账单',
      '十一月流量',
      '11月话费和流量分别是多少',
      '小周现在这个包能不能把基础语音拿掉，另加独立流量包？老流量包还在卖吗？',
    ]) {
      const p = plan(q),
        { output, audit } = await answer(store, p);
      assert.equal(output.status, 'COMPLETE');
      const expected = rows('cases/ledger.jsonl').filter(
        (r) => r.period === '2026-11' && r.tenant === jsonTenant,
      );
      const f = output.rows[0].values[0];
      if (p.metrics.includes('bill'))
        assert.equal(f.bill, (expected.reduce((n, r) => n + r.gross, 0) / 100).toFixed(2) + '元');
      if (p.metrics.includes('usage'))
        assert.equal(f.usage, expected.reduce((n, r) => n + r.qty, 321) + 'MB');
      if (p.metrics.includes('dependency')) assert.match(f.dependency, /存在依附/);
      outcomes.push({ q, mode: output.mode, value: f, records: audit.recordCount });
    }
  } finally {
    await store.close();
  }
  save('next/artifacts/migration-test.json', {
    renameCount: ok.renamed.length,
    checkedRelations: ok.edges,
    driftBlocked: bad.issues,
    outcomes,
  });
  console.log(outcomes);
} finally {
  fs.rmSync(temp, { recursive: true, force: true });
}

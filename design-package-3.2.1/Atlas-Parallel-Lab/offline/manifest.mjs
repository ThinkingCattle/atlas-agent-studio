// Offline fixture inventory. Observations can disprove a declaration, not authorize new joins.
import fs from 'node:fs';
import { rows, json } from '../../Hybrid-Billing/src/io.mjs';
import { context, ontology, sha, pathTo, contracts } from '../runtime/cards.mjs';
const all = rows('data/facts.jsonl'),
  edges = rows('data/edges.jsonl');
const facts = new Map(),
  fields = {},
  sizes = {},
  stats = new Map();
for (const r of all) {
  if (r.tenant !== context.tenant) continue;
  if (facts.has(r.id)) throw Error('DUPLICATE');
  facts.set(r.id, r);
  const f = (fields[r.kind] ??= { attrs: Object.keys(r), state: new Set(), category: new Set() });
  f.attrs = f.attrs.filter(
    (k) =>
      Object.hasOwn(r, k) &&
      (['amount', 'tax', 'units'].includes(k) ? Number.isSafeInteger(r[k]) : typeof r[k] === 'string'),
  );
  for (const k of ['state', 'category']) f[k].add(r[k]);
  const key = r.kind + '/' + r.period;
  sizes[key] = (sizes[key] || 0) + 1;
}
for (const f of Object.values(fields)) for (const k of ['state', 'category']) f[k] = [...f[k]].sort();
for (const e of edges) {
  if (e.tenant !== context.tenant) continue;
  const a = facts.get(e.src),
    b = facts.get(e.dst);
  if (!a || !b) throw Error('DANGLING');
  const key = [a.kind, e.kind, b.kind, e.engine].join('/');
  const stat = stats.get(key) || { n: 0, from: new Map(), to: new Map() };
  stat.n++;
  stat.from.set(a.id, (stat.from.get(a.id) || 0) + 1);
  stat.to.set(b.id, (stat.to.get(b.id) || 0) + 1);
  stats.set(key, stat);
}
const rel = [];
for (const r of ontology.relations) {
  const obs = stats.get([r.source, r.type, r.target, r.engine].join('/'));
  if (!obs) continue;
  const fanOut = Math.max(...obs.from.values()),
    fanIn = Math.max(...obs.to.values());
  const observed = (fanIn > 1 ? 'N' : '1') + ':' + (fanOut > 1 ? 'N' : '1');
  const inconsistent =
    (r.cardinality?.startsWith('1:') && fanIn > 1) || (r.cardinality?.endsWith(':1') && fanOut > 1);
  if (inconsistent || !r.businessEdges) continue;
  rel.push({ ...r, cardinality: r.cardinality || 'sample ' + observed, fanOut, fanIn, observations: obs.n });
}
const missing = Object.entries(contracts)
  .filter(([k, v]) => v.types.some((t) => !pathTo(t, rel)))
  .map(([k]) => k);
const snapshot = sha([
  all,
  edges,
  json('data/directory.json'),
  json('en/identity.json'),
  json('en/catalog.json'),
  ontology,
]);
const result = { context, snapshot, fields, sizes, rel };
fs.writeFileSync('runtime/manifest.json', JSON.stringify(result));
console.log({
  snapshot,
  activeTypes: Object.keys(fields).length,
  relations: rel.length,
  observed: rel.filter((r) => r.cardinality.startsWith('sample')).length,
  missing,
});

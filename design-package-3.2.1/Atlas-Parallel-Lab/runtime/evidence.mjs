import fs from 'node:fs';
import { rows, json } from '../../Hybrid-Billing/src/io.mjs';
import { resolveBindings } from '../../Hybrid-Billing/en/binding.mjs';
import { identity } from '../../Hybrid-Billing/en/org.mjs';
import { contracts, context, pathTo, ontology, allowed, sha } from './cards.mjs';
const m = JSON.parse(fs.readFileSync(new URL('manifest.json', import.meta.url)));
const { physical } = resolveBindings(json('en/binding.json'), ontology);
export const snapshot = m.snapshot;
export function verifySnapshot() {
  if (
    !allowed(m.context) ||
    sha([
      rows('data/facts.jsonl'),
      rows('data/edges.jsonl'),
      json('data/directory.json'),
      identity,
      json('en/catalog.json'),
      ontology,
    ]) !== snapshot
  )
    throw Error('SNAPSHOT_CHANGED');
}
export function inspectKeys(keys, { strict = true, inventory = m } = {}) {
  if (!allowed(inventory.context) || inventory.snapshot !== snapshot) throw Error('SCOPE');
  const evidence = [],
    recovered = [],
    observed = [];
  for (const id of new Set(keys)) {
    const c = contracts[id];
    if (!c?.types?.length || !['account-month', 'authorized group-month'].includes(c.grain) || !c.unit)
      throw Error('MEASURE');
    for (const [i, t] of c.types.entries()) {
      const f = inventory.fields[t];
      if (!f || !(c.field || 'id').split(' ').every((k) => f.attrs.includes(k))) throw Error('ATTRIBUTE');
      if (
        (c.state && !f.state.includes(c.state)) ||
        (c.category && c.category !== '*' && !c.category.split(',').every((v) => f.category.includes(v)))
      )
        throw Error('ENUM');
      const valid = (p) =>
        p?.every((e) =>
          inventory.rel.some(
            (r) =>
              r.source === e.from &&
              r.target === e.to &&
              r.type === e.edge &&
              r.cardinality === e.cardinality &&
              r.observations > 0,
          ),
        );
      let chain = c.paths[i];
      if (!valid(chain)) {
        const pool = inventory.rel.filter(
          (r) => r.observations > 0 && (!strict || !r.cardinality.startsWith('sample')),
        );
        chain = pathTo(t, pool);
        recovered.push({ id, t });
      }
      if (!valid(chain)) throw Error('INCOMPLETE_PATH');
      if (chain.some((e) => e.cardinality.startsWith('sample'))) {
        if (strict) throw Error('UNREVIEWED_CARDINALITY');
        observed.push(t);
      }
      evidence.push({
        id,
        entity: t,
        grain: c.grain,
        field: c.field,
        state: c.state,
        category: c.category,
        chain,
      });
    }
  }
  return { evidence, recovered, observed: [...new Set(observed)] };
}
export function cost({ needed, params }, periods) {
  const sizes = periods.flatMap((p) => needed.map((k) => m.sizes[physical(k) + '/' + p] || 0));
  return { rowBound: sizes.reduce((a, b) => a + b, 0), parameters: Object.keys(params).length };
}

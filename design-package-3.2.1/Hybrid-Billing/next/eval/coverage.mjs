import { read, json, rows, save } from '../../src/io.mjs';
const root = 'next/release/';
const input = rows('customer-lab/reference.jsonl').filter((x) => x.status === 'COMPLETE');
const old = rows(root + 'old.jsonl'),
  previous = rows('next/history/r2/old.jsonl');
const normalize = (k) => k.replace(/^B\d+$/, 'budget').replace('save10', 'saving');
const detail = input.map((c) => {
  const keys = c.metrics.map(normalize);
  const r = old.find((x) => x.id === c.id).output,
    b = previous.find((x) => x.id === c.id).output;
  const extra = (r.metrics || []).filter((x) => !keys.includes(x));
  const absent = keys.filter((x) => !r.metrics?.includes(x));
  return {
    id: c.id,
    extra,
    absent,
    route: r.mode,
    previousRoute: b.mode,
    removed: (b.metrics || []).filter((x) => !r.metrics?.includes(x)),
  };
});
const audits = rows(root + 'old-audit.jsonl'),
  touched = new Set(audits.flatMap((x) => Object.keys(x.reads?.hit || {})));
const all = json('assets/ontology.json').entities;
const out = {
  oldDirect: input.length,
  withExtra: detail.filter((x) => x.extra.length).length,
  missing: detail.filter((x) => x.absent.length),
  routeChanges: detail.filter((x) => x.route !== x.previousRoute),
  hitTypes: touched.size,
  unseen: all.filter((e) => !touched.has(e.name)).map((e) => e.name),
  detail,
};
save(root + 'projection-audit.json', out);
console.log(
  out.withExtra,
  out.hitTypes,
  out.routeChanges.map((x) => x.id),
);

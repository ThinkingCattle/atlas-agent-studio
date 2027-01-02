import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { file, save, json, rows, lines } from '../../src/io.mjs';
const root = [file('../Atlas-Optimizer-2.1'), file('../../atlas-optimizer')].find((x) =>
  fs.existsSync(path.join(x, 'evolve.mjs')),
);
const { learn } = await import(pathToFileURL(path.join(root, 'evolution/transfer.mjs')));
const { loadCases } = await import(pathToFileURL(path.join(root, 'src/cases.mjs')));
const before = [
  ...rows('next/history/r1/challenge-graded.jsonl'),
  ...rows('next/history/r2/acceptance-graded.jsonl'),
  ...rows('next/history/r3/fresh-graded.jsonl'),
];
const after = rows('next/release/grades.jsonl').filter((x) =>
  ['challenge', 'acceptance', 'fresh'].includes(x.set),
);
const pairset = new Set(before.map((x) => x.id));
if (after.length !== pairset.size) throw Error('incomplete');
const tag = (family, method, issue, task = 'read') => ({ family, method, issue, task });
const manifest = {
  source: 'frozen-per-slice',
  revision: '3.2.1-release',
  at: new Date(fs.statSync(file('next/release/grades.jsonl')).mtimeMs).toISOString(),
  context: 'enterprise-recheck-20261218',
  approved: false,
  tags: {
    X020: tag('coordinate-tax', 'metric_terms', 'INTENT'),
    X027: tag('single-superlative', 'typed_reduce', 'ROUTE'),
    X039: tag('read-before-write-block', 'scope', 'GUARD', 'guard'),
    H007: tag('comparison-quantifier', 'date_boundary', 'PERIOD'),
    H020: tag('previous-anchor', 'date_boundary', 'PERIOD', 'delta'),
    H025: tag('discount-verb', 'metric_terms', 'INTENT'),
    H026: tag('tax-verb', 'metric_terms', 'INTENT'),
    H036: tag('day-cutoff', 'date_boundary', 'GUARD', 'guard'),
    F016: tag('grain-total', 'typed_reduce', 'ROUTE'),
  },
  defaults: tag('unchanged-controls', 'semantic_slots', 'INTENT', 'other'),
};
const local = file('next/release/experience');
fs.mkdirSync(local, { recursive: true });
const previous = path.join(local, 'manifest.json');
if (fs.existsSync(previous) && json(previous).revision === manifest.revision) manifest.at = json(previous).at;
save(previous, manifest);
lines('next/release/experience/before.jsonl', before);
lines('next/release/experience/after.jsonl', after);
const result = learn(before, after, manifest, local);
console.log({ inserted: result.inserted, skipped: result.skipped, pack: result.methods });
console.log('optimizer import', loadCases(file('next/release/optimizer-178.jsonl')).length);

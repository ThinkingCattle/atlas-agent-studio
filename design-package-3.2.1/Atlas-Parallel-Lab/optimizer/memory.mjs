// Builds an aggregate, question-free notebook for review. It is not a live alias registry.
import fs from 'node:fs';
import { sha, context } from '../runtime/cards.mjs';
const read = (f) => JSON.parse(fs.readFileSync('results/' + f + '.json', 'utf8'));
const d = read('diagnostics'),
  facets = read('facets').filter((x) => x.before !== undefined);
const r = read('replay');
const evidence = sha([d, facets, r]);
const lessons = [];
function add(key, cohort, objective, n, wins, losses, guard) {
  lessons.push({
    key,
    cohort,
    objective,
    n,
    wins,
    losses,
    unchanged: n - wins - losses,
    direction:
      wins > losses ? 'PROMISING' : wins < losses ? 'REGRESSION' : wins ? 'TRADEOFF' : 'NO_OBSERVED_GAIN',
    guard,
    evidence,
    release: 'REQUIRES_FRESH_TEST',
    canExecute: false,
  });
}
for (const k of ['dev', 'holdout', 'probe', 'audit']) {
  for (const [lane, v] of Object.entries(d[k].byLane)) {
    add(
      'include_' + lane,
      k,
      'complete_metric_recall_at_8',
      d[k].questions,
      v.lost,
      v.recovered,
      lane === 'history' ? 'EMPTY_SHARD' : 'CHECK_COHORT_SHIFT',
    );
  }
}
add(
  'isolate_device_facet',
  'posthoc-device',
  'complete_metric_recall_at_8',
  facets.length,
  facets.filter((x) => !x.before && x.after).length,
  facets.filter((x) => x.before && !x.after).length,
  'PRESERVE_SCOPED_PREDICATE',
);
for (const [left, right] of [
  ['full', 'short'],
  ['short', 'adaptive'],
]) {
  const base = r[left],
    trial = r[right];
  if (!base || !trial) throw Error('INCOMPLETE_PAIR');
  const pairs = trial.data.map((x, i) => {
    const b = base.data[i];
    if (x.id !== b.id || x.question !== b.question) throw Error('MISALIGNED');
    return [b.strict, x.strict];
  });
  add(
    left + '_to_' + right,
    'seen-rephrasings',
    'plan_and_answer',
    pairs.length,
    pairs.filter(([a, b]) => !a && b).length,
    pairs.filter(([a, b]) => a && !b).length,
    'AUDIT_TOKENS_AND_TAIL_LATENCY',
  );
  Object.assign(lessons.at(-1), {
    deltaTokens: trial.stats.tokens - base.stats.tokens,
    deltaModelP50ms: trial.stats.p50model - base.stats.p50model,
    deltaModelP95ms: trial.stats.p95model - base.stats.p95model,
  });
}
const out = {
  format: 'atlas.strategy-memory/1',
  scope: { schema: context.schema, capabilities: context.version },
  lessons,
};
fs.writeFileSync('results/lessons.json', JSON.stringify(out, null, 2) + '\n');
fs.writeFileSync(
  'results/lessons.jsonl',
  lessons.map((x) => JSON.stringify({ ...x, scope: out.scope, format: out.format })).join('\n') + '\n',
);
console.log('Review-only lessons:', lessons.length);

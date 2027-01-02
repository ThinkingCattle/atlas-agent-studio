import fs from 'node:fs';
import { lanes, fuse } from '../runtime/retrieve.mjs';
import { binOf, estimate, calibrated } from '../runtime/confidence.mjs';
import { context } from '../runtime/cards.mjs';
const read = (f) => JSON.parse(fs.readFileSync(f, 'utf8'));
const write = (p, x) => fs.writeFileSync(p, JSON.stringify(x, null, 2));
const groups = ['dev', 'holdout', 'probe', 'audit'];
const ref = read('../Atlas-Model-Trial/results.json').reports[0].rows;
const sets = Object.fromEntries(
  groups.map((k) => {
    const expected =
      k === 'audit'
        ? ref.map((x) => ({
            id: x.id,
            question: x.question,
            spec: x.expectedPlan.measure,
            expected: x.reference,
          }))
        : read('offline/oracle/' + k + '.json');
    return [
      k,
      read('results/' + k + '.recall.json').flatMap((r, i) => {
        const y = expected[i];
        if (r.id !== y.id || (y.question && r.question !== y.question)) throw Error('ALIGN');
        if (y.expected.status !== 'COMPLETE') return [];
        const gold = [...new Set(y.spec.split(' ')[0].split(/[, @]/))];
        return [{ ...r, gold }];
      }),
    ];
  }),
);
function histogram(rows) {
  const singles = rows.filter((x) => x.gold.length === 1);
  return Array.from({ length: 5 }, (_, i) => {
    const b = singles.filter((r) => binOf(r.gap) === i);
    return estimate(b.length, b.filter((x) => x.shortlist[0] === x.gold[0]).length);
  });
}
const calibration = histogram(sets.dev);
write('runtime/calibration.json', {
  context,
  bins: calibration,
  unit: 'single metric top1',
  source: 'development',
});
function coverage(rows) {
  const hit = (a, keys) => keys.every((k) => a.includes(k));
  const n = (f) => rows.filter(f).length;
  const byLane = {};
  for (const lane of lanes) {
    const without = (x) => fuse(x.evidence, [lane]).shortlist;
    byLane[lane] = {
      only: n((x) =>
        hit(
          x.evidence[lane].list.slice(0, 8).map((v) => v.id),
          x.gold,
        ),
      ),
      without: n((x) => hit(without(x), x.gold)),
      lost: n((x) => hit(x.shortlist, x.gold) && !hit(without(x), x.gold)),
      recovered: n((x) => !hit(x.shortlist, x.gold) && hit(without(x), x.gold)),
    };
  }
  const singles = rows.filter((x) => x.gold.length === 1);
  return {
    questions: rows.length,
    single: singles.length,
    first: singles.filter((x) => x.gold[0] === x.shortlist[0]).length,
    allRaw: n((x) => hit(x.raw, x.gold)),
    all8: n((x) => hit(x.shortlist, x.gold)),
    all4: n((x) => hit(x.shortlist.slice(0, 4), x.gold)),
    allMulti8: n((x) => x.gold.length > 1 && hit(x.shortlist, x.gold)),
    bins: histogram(rows),
    degraded: n((x) => x.degraded.length > 0),
    byLane,
    miss: rows
      .filter((x) => !hit(x.shortlist, x.gold))
      .map((x) => ({ id: x.id, stage: hit(x.raw, x.gold) ? 'RANK' : 'RECALL' })),
  };
}
const timing = read('results/timing.json');
const latency = (k) => timing.map((x) => x[k].ms).sort((a, b) => a - b);
const result = Object.fromEntries(groups.map((k) => [k, coverage(sets[k])]));
result.timing = Object.fromEntries(
  ['parallel', 'serial'].map((k) => [
    k,
    {
      median: (latency(k)[5] + latency(k)[6]) / 2,
      max: latency(k)[11],
      equivalent: timing.every((x) => JSON.stringify(x.parallel.top) === JSON.stringify(x.serial.top)),
    },
  ]),
);
const evalset = [...sets.holdout, ...sets.probe].filter((x) => x.gold.length === 1);
const brier =
  evalset.reduce(
    (s, x) => s + (Number(x.shortlist[0] === x.gold[0]) - calibrated(x, calibration).smoothed) ** 2,
    0,
  ) / evalset.length;
result.calibration = {
  n: evalset.length,
  brier,
  lowSupport: evalset.filter((x) => calibrated(x, calibration).lowSupport).length,
};
write('results/diagnostics.json', result);
for (const k of groups) {
  let { questions, first, single, all8, allRaw, allMulti8, degraded } = result[k];
  console.log(k, { questions, first, single, all8, allRaw, allMulti8, degraded });
}
console.log(result.audit.byLane, result.timing, result.calibration, calibration);

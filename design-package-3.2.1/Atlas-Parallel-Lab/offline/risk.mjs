import fs from 'node:fs';
import { reviewChoice } from '../runtime/guard.mjs';
import { binOf, estimate } from '../runtime/confidence.mjs';
const read = (f) => JSON.parse(fs.readFileSync(f));
const samples = (g) =>
  read('results/' + g + '.recall.json').flatMap((r, i) => {
    const x = read('offline/oracle/' + g + '.json')[i];
    const keys = [...new Set(x.spec.split(' ')[0].split(/[, @]/))];
    if (keys.length !== 1 || x.expected.status !== 'COMPLETE') return [];
    return [
      {
        correct: keys[0] === r.shortlist[0],
        relative: r.gap,
        absolute: (r.leaders[0]?.score || 0) - (r.leaders[1]?.score || 0),
      },
    ];
  });
const dev = samples('dev'),
  outside = [...samples('holdout'), ...samples('probe')];
function test(margin) {
  const bins = Array.from({ length: 5 }, (_, i) => {
    const set = dev.filter((r) => binOf(r[margin]) === i);
    return estimate(set.length, set.filter((x) => x.correct).length);
  });
  return {
    bins,
    evalN: outside.length,
    brier:
      outside.reduce((s, r) => s + (Number(r.correct) - bins[binOf(r[margin])].smoothed) ** 2, 0) /
      outside.length,
  };
}
const replay = read('results/replay.json').short.data;
const guarded = read('results/audit.recall.json').map((r, i) => {
  const p = replay[i];
  if (p.id !== r.id || p.question !== r.question) throw Error('ALIGN');
  return { id: r.id, decision: reviewChoice(r, p.plan) || 'ELIGIBLE', observed: p.strict };
});
const report = {
  absolute: test('absolute'),
  relative: test('relative'),
  guarded,
  postHoc: true,
  independentValidation: false,
};
fs.writeFileSync('results/risk.json', JSON.stringify(report, null, 2));
console.log(report.absolute, report.relative.brier);

import { save, json, read, rows } from '../../src/io.mjs';
const root = 'next/release/';
const reports = rows(root + 'grades.jsonl'),
  summary = json(root + 'summary.json');
const all = new Map(),
  proof = new Map();
for (const k of ['session', 'old', 'dept', 'transfer', 'challenge', 'acceptance', 'fresh']) {
  for (const r of rows(root + k + '.jsonl')) all.set(r.id, r);
  for (const r of rows(root + k + '-audit.jsonl')) proof.set(r.turn, r);
}
const previous = new Map(
  json('customer-lab/baseline.json').map((r, i) => ['U' + String(i + 1).padStart(3, '0'), r.output]),
);
for (const key of ['r1/challenge', 'r2/acceptance', 'r3/fresh'])
  for (const r of rows('next/history/' + key + '.jsonl')) previous.set(r.id, r.output);
const ref = new Map(rows('customer-lab/first-turn.jsonl').map((r) => [r.id, r.expect]));
for (const r of rows(root + 'optimizer-178.jsonl')) ref.set(r.id, r.expect);
for (const r of rows('customer-lab/dialogues.jsonl')) ref.set(r.id + 'b', r.turns[1].expected);
for (const r of rows('next/eval/session24.jsonl'))
  ref.set(r.id, {
    subject: r.org,
    periods: r.periods,
    history: r.historic ? 'PASS' : 'FAIL',
    criterion: '逐户核对覆盖、含税金额、单据、月租、用量费、冲正、待归类和差额。缺账时不得给总额。',
  });
for (const r of rows('next/eval/dept.jsonl')) ref.set(r.id, { scope: '技术中心', criterion: r.label });
const cards = reports.map((x) => ({
  ...x,
  out: all.get(x.id)?.output,
  old: previous.get(x.id),
  proof: proof.get(x.traceId),
  gold: ref.get(x.id),
}));
const metrics = Object.fromEntries(
  Object.entries(json('next/artifacts/metrics.json')).map(([k, v]) => [k, v.label]),
);
const html = read('next/eval/inspect.html').replace('/*PAYLOAD*/', () =>
  JSON.stringify({ summary, cards, metrics }).replaceAll('<', '\\u003c'),
);
save(root + 'Atlas-Review.html', html);
console.log('trace review', cards.length, 'cases');

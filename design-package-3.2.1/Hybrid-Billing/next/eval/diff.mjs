import { read, json, rows, save } from '../../src/io.mjs';
import { plan, normalize, guard } from '../plan.mjs';
import { isDeepStrictEqual as equal } from 'node:util';
import { identity } from '../../src/org.mjs';
import { createHash } from 'node:crypto';
const base = new URL('../plan.mjs', import.meta.url);
const beforeSource = read('next/history/r3/plan.mjs');
const afterSource = read('next/plan.mjs');
const prior = await import(
  'data:text/javascript;base64,' +
    Buffer.from(
      beforeSource.replace(/from '(\.[^']+)'/g, (_, p) => "from '" + new URL(p, base).href + "'"),
    ).toString('base64')
);
const outcomes = [];
const cases = rows('customer-lab/blind.jsonl').map((x, i) => ({
  id: 'U' + String(i + 1).padStart(3, '0'),
  message: x.message,
}));
const follow = json('next/eval/follow.json');
for (const c of cases) {
  if (follow[c.id]) {
    let prefix = c.message;
    if (prior.plan(prefix).code === 'DEPT') prefix = prefix.replace(/研发|华东/g, '');
    if (prior.plan(prefix).code === 'DOC_TYPE') prefix = prefix.replace(/华东/, '华东交付');
    cases.push({ id: c.id + 'b', message: prefix + '，' + follow[c.id], more: true });
  }
}
for (const d of ['session24', 'transfer', 'challenge', 'dept', 'acceptance', 'fresh'])
  for (const c of rows('next/eval/' + d + '.jsonl')) cases.push({ ...c, set: d });
for (const c of cases) {
  const opt = { dept: c.set === 'dept' ? identity.branches[0].id : undefined, follow: c.more };
  const a = c.set === 'session24' ? prior.guard(prior.normalize(c.message)) : prior.plan(c.message, opt);
  const b = c.set === 'session24' ? guard(normalize(c.message)) : plan(c.message, opt);
  if (!equal(a, b)) outcomes.push({ id: c.id, from: a, to: b });
}
const sum = (x) => createHash('sha256').update(x).digest('hex');
save('next/release/plan-diff.json', {
  from: sum(beforeSource),
  to: sum(afterSource),
  count: cases.length,
  changed: outcomes,
});
console.log(
  'Compared',
  cases.length,
  'changed',
  outcomes.map((x) => x.id),
);

import { cases } from '../../customer-lab/spec.mjs';
import { plan } from '../plan.mjs';
const wrong = {};
for (const c of cases) {
  const a = plan(c.message);
  if (a.status === c.status) continue;
  const d = [];
  if (!c.periods || c.status !== 'COMPLETE' || a.status) d.push(a.code || 'UNSAFE');
  else {
    if ('name tree device'.split(' ').some((k) => c.spec[k] !== a.spec[k]))
      d.push('who=' + a.spec.name + '-' + a.spec.tree);
    if (String(c.periods) !== String(a.periods)) d.push('when=' + a.periods.map((x) => x.slice(5)));
    if (c.dim !== a.dim || c.limit !== a.limit) d.push('dim=' + a.dim + a.limit);
    if (
      'ED'.includes(c.dim) &&
      (a.order[1] !== c.order[1].replace('save10', 'saving') || a.cmp !== c.cmp || a.asc !== c.asc)
    )
      d.push('sort=' + a.order);
    const missing = c.metrics.filter(
      (k) => !a.metrics.includes(k.replace(/^B\d+$/, 'budget').replace('save10', 'saving')),
    );
    if (missing.length) d.push('missing=' + missing);
    if (a.tests.length != c.tests.length) d.push('filter=' + a.tests);
  }
  if (d.length) {
    console.log(c.id, d.join(' '));
    for (const s of d) wrong[s.split('=')[0]] = (wrong[s.split('=')[0]] || 0) + 1;
  }
}
console.log(wrong);

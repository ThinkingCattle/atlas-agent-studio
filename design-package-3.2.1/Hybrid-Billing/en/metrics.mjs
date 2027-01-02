import { json } from '../src/io.mjs';
import assert from 'node:assert/strict';
export const contract = json('en/catalog.json'),
  metrics = contract.metrics;
export const fields = Object.create(null);
export const publicIds = Object.keys(metrics).filter((k) => metrics[k].exposure === 'public');
const distinct = (a, k) => new Set(a.map((x) => x[k])).size;
const derived = {
  distinctStaff: (a) => distinct(a, 'staff'),
  distinctAccounts: (a) => distinct(a, 'acct'),
  subtract: (_a, _c, x, y) => x - y,
  divide: (_a, _c, x, y) => (y ? x / y : null),
  perGiB: (_a, _c, x, y) => (y ? (x * contract.binaryMBperGB) / y : null),
  percent: (_a, _c, x, y) => (y ? (100 * x) / y : null),
  companyPercent: (_a, c, x) => (c.total ? (100 * x) / c.total : null),
};
function link(k, seen = []) {
  if (fields[k]) return fields[k];
  assert(Object.hasOwn(metrics, k) && !seen.includes(k), 'Invalid measure dependency');
  const m = metrics[k],
    op = m.operation,
    deps = (m.dependsOn || []).map((v) => link(v, [...seen, k]));
  if (!m.source) {
    assert(Object.hasOwn(derived, op));
    const kinds =
      op === 'distinctStaff'
        ? ['Employee', 'Subscriber']
        : op === 'distinctAccounts'
          ? ['BillingAccount']
          : deps.flatMap((d) => d.kinds);
    return (fields[k] = { ...m, kinds, fn: (a, c) => derived[op](a, c, ...deps.map((d) => d.fn(a, c))) });
  }
  assert(['u', 'n', 'a', 'g', 't', '-a'].includes(op));
  return (fields[k] = {
    ...m,
    kinds: [m.source],
    fn: (a) => {
      const records = a
        .flatMap((x) => x[m.source])
        .filter(
          (x) => x.state === m.state && (m.category === '*' || m.category.split(',').includes(x.category)),
        );
      if (op === 'n') return records.length;
      return records.reduce(
        (s, x) =>
          s +
          (op === 'u'
            ? x.units
            : op === 'g'
              ? x.amount + x.tax
              : op === 't'
                ? x.tax
                : op === '-a'
                  ? -x.amount
                  : x.amount),
        0,
      );
    },
  });
}
for (const k in metrics) link(k);
export function closure(keys) {
  const set = new Set();
  function add(k) {
    if (set.has(k)) return;
    assert(fields[k]);
    set.add(k);
    for (const d of [...(fields[k].dependsOn || []), ...fields[k].verify]) add(d);
  }
  keys.forEach(add);
  return [...set];
}
export function format(k, v, change = false) {
  if (v == null) return 'unavailable';
  const unit = fields[k].unit;
  const n = unit.startsWith('CNY') ? v / contract.moneyScale : v;
  const digits = ['count', 'MB'].includes(unit) ? 0 : 2;
  const rounded = Math.round((Math.abs(n) + 1e-9) * 100) / 100;
  return (
    (n < 0 ? '-' : change && n > 0 ? '+' : '') +
    rounded.toFixed(digits) +
    (unit === 'count' ? '' : unit === '%' ? (change ? ' pp' : '%') : ' ' + unit)
  );
}

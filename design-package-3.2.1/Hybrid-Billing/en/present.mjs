import { fields, format, publicIds } from './metrics.mjs';
import { monthLabel } from './time.mjs';
import assert from 'node:assert/strict';
export function render(c, data) {
  const { spec, periods, metrics, operation: op } = c;
  assert(metrics.every((k) => publicIds.includes(k)));
  assert(data.raw.length <= (c.limit || 1));
  const head = [
    spec.name,
    spec.device,
    spec.tree === 'ACCOUNT' ? '' : spec.tree,
    periods.map(monthLabel).join(' vs '),
  ]
    .filter(Boolean)
    .join(' · ');
  const diff = op === 'change' || op === 'explain';
  const rows = data.raw.map((r) => {
    if (c.namesOnly) return r.name;
    const parts = [];
    for (const k of metrics) {
      let label = fields[k].label;
      if (diff) {
        let v = r.diff[k];
        assert(Number.isFinite(v));
        if (op === 'explain' && k !== 'bill') {
          if (v === 0) continue;
          if (k === 'disc') {
            v = -v;
            label = 'Discount impact';
          }
        }
        parts.push(label + (op === 'change' || k === 'bill' ? ' change' : '') + ' ' + format(k, v, true));
      } else parts.push(label + ' ' + r.v.map((x) => format(k, x[k])).join(' vs '));
    }
    return (c.dim === '-' ? '' : r.name + ' — ') + parts.join(', ');
  });
  const message = head + ' | ' + (rows.join('\n') || 'No matching results.');
  assert(Buffer.byteLength(message) < 3400);
  return { status: 'COMPLETE', message };
}

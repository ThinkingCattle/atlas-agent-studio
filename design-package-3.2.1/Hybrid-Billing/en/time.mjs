import { identity } from './org.mjs';
import { stop } from './scope.mjs';
const anchor = identity.asOf.slice(0, 7);
const monthNames =
  'january february march april may june july august september october november december'.split(' ');
function previous(p) {
  const d = new Date(p + '-01T00:00:00Z');
  d.setUTCMonth(d.getUTCMonth() - 1);
  return d.toISOString().slice(0, 7);
}
export const monthLabel = (p) => (p === anchor ? p + ' MTD through ' + identity.asOf.slice(8, 10) : p);
export function calendar(q, compare) {
  if (
    /\b(yesterday|today|daily|week|quarter|ytd|annually|year to date|same day|last year|next month|days?|rolling|year over year|last \d+ months|same period)\b/.test(
      q,
    )
  )
    return stop('TIME', 'Please specify one or two available billing months.');
  const periods = new Set();
  for (const match of q.matchAll(/\b(20\d\d) (0[1-9]|1[012])\b/g)) periods.add(match[1] + '-' + match[2]);
  if (/\b(this|current|latest) (month|period|cycle|bill)|\bmtd\b|month to date|so far/.test(q))
    periods.add(anchor);
  if (/\b(last|past|previous|prior) (month|period|cycle|bill|statement)|last closed/.test(q))
    periods.add(previous(anchor));
  for (const [i, name] of monthNames.entries()) {
    const m = q.match(new RegExp('\\b(?:' + name + '|' + name.slice(0, 3) + ')(?: (20\\d\\d))?\\b'));
    if (m) periods.add((m[1] || anchor.slice(0, 4)) + '-' + String(i + 1).padStart(2, '0'));
  }
  if (/\b20\d\d\b/.test(q) && ![...periods].some((p) => q.includes(p.slice(0, 4))))
    return stop('TIME', 'Please specify one or two available billing months.');
  const implicit = !periods.size;
  if (implicit) periods.add(anchor);
  if (compare && periods.size === 1) periods.add(previous([...periods][0]));
  if (periods.size > 2 || [...periods].some((p) => !identity.months.includes(p)))
    return stop('TIME', 'Please specify one or two available billing months.');
  if (
    periods.has(anchor) &&
    /\b(closed|final|finalized|settled statement)\b/.test(q) &&
    !q.includes('last closed')
  )
    return stop('OPEN_PERIOD', 'This month is still open. Would you like the provisional total?');
  return { periods: [...periods].sort().reverse(), implicit };
}

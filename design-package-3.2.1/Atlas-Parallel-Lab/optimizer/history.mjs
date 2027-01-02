import { ids, context } from '../runtime/cards.mjs';
// Only curator-reviewed, non-evaluation spans. No raw utterances or answers allowed.
export function aggregate(events, scope = context) {
  const entries = {},
    seen = new Map();
  for (const e of events) {
    if (
      !e ||
      Object.keys(e).sort().join() !== 'approved,id,outcome,role,schema,source,span,tenant,trace,version' ||
      e.approved !== true ||
      e.source !== 'reviewed-service' ||
      e.tenant !== scope.tenant ||
      e.schema !== scope.schema ||
      e.role !== scope.role ||
      e.version !== scope.version ||
      !ids.includes(e.id) ||
      !['positive', 'negative'].includes(e.outcome) ||
      !/^[a-z]{2,20}( [a-z]{2,20}){0,3}$/.test(e.span) ||
      !/^[a-z0-9-]{8,80}$/i.test(e.trace)
    )
      throw Error('UNAPPROVED_HISTORY');
    const key = JSON.stringify(['metric', e.span]),
      sc = JSON.stringify([scope.role, '']);
    const unique = JSON.stringify([e.trace, key, e.id]);
    if (seen.has(unique)) {
      if (seen.get(unique) !== e.outcome) throw Error('HISTORY_CONFLICT');
      continue;
    }
    seen.set(unique, e.outcome);
    const table = (entries[key] ??= []);
    let x = table.find((v) => v.id === e.id);
    if (!x) {
      x = { id: e.id, pos: 0, neg: 0, scopes: { [sc]: { pos: 0, neg: 0 } } };
      table.push(x);
    }
    const f = e.outcome === 'positive' ? 'pos' : 'neg';
    x[f]++;
    x.scopes[sc][f]++;
  }
  return { ...scope, entries };
}

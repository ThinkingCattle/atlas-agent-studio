import { facets } from './facets.mjs';
// Trusted, offline lab API. No caller-provided SQL, arbitrary scope or tenant grants.
import fs from 'node:fs';
import { identity } from '../../Hybrid-Billing/en/org.mjs';
import { closure } from '../../Hybrid-Billing/en/metrics.mjs';
import { compile, answer } from '../../Hybrid-Billing/en/execute.mjs';
import { allowed, context, cards, sha } from './cards.mjs';
import { verifyPlan } from './model.mjs';
import { calibrated } from './confidence.mjs';
import { inspectKeys, snapshot, verifySnapshot, cost } from './evidence.mjs';
const calibration = JSON.parse(fs.readFileSync(new URL('calibration.json', import.meta.url)));
export function atlas_catalog(recall, ctx = context) {
  if (!allowed(ctx) || !allowed(calibration.context)) throw Error('SCOPE');
  return {
    candidates: recall.shortlist.map((k) => {
      const c = cards.find((x) => x.id === k);
      if (!c) throw Error('UNKNOWN');
      return { id: k, meaning: c.meaning, unit: c.unit };
    }),
    rankConfidence: calibrated(recall, calibration.bins),
  };
}
export function prepare(g, strict = true) {
  const { measure: k, operation: op, month } = verifyPlan(g.plan, g.list);
  if (k === 'unknown' || month === 'unknown' || op === 'clarify') throw Error('CLARIFY');
  if ((op === 'explain' && k !== 'bill') || k === 'pct') throw Error('GRAIN');
  const periods = [month];
  if (op === 'difference' || op === 'explain') {
    const d = new Date(month + '-01T00:00:00Z');
    d.setUTCMonth(d.getUTCMonth() - 1);
    const prev = d.toISOString().slice(0, 7);
    if (!identity.months.includes(prev)) throw Error('MISSING_PERIOD');
    periods.push(prev);
  }
  const show = op === 'explain' ? ['bill', 'base', 'out', 'disc', 'tax'] : [k];
  const dim = op === 'top_person' ? 'E' : op === 'top_team' ? 'D' : '-';
  const ir = {
    spec: { scope: 'tenant', subject: identity.tenant, name: identity.org, tree: 'ACCOUNT' },
    periods,
    operation: op === 'difference' ? 'change' : op,
    metrics: show,
    allKeys: closure(show),
    dim,
    limit: dim === '-' ? 0 : 1,
    asc: false,
    namesOnly: dim !== '-',
    order: ['desc', k],
    cmp: false,
    tests: [],
  };
  const { devices } = facets(g.quote || '');
  if (devices.length > 1) throw Error('MULTIPLE_SCOPES');
  if (devices.length) ir.spec.device = devices[0];
  const checks = inspectKeys([...ir.allKeys, ...(dim === 'E' ? ['people'] : [])], { strict });
  const sql = compile(ir);
  if (
    sql.params.tenant !== context.tenant ||
    sql.extra ||
    sql.allowed.some((a) => a.size > 64) ||
    sql.needed.length > 32
  )
    throw Error('SCOPE_OR_COST');
  const estimate = cost(sql, periods);
  if (!estimate.rowBound || estimate.parameters > 150 || estimate.rowBound > 6000) throw Error('BUDGET');
  const digest = sha([snapshot, context, sql.mode, sql.text, sql.params]);
  return { ir, checks, sql, estimate, digest };
}
export function createHost(store, { allowFixtureObservations = false, maxRows = 12000 } = {}) {
  verifySnapshot();
  if (!Number.isSafeInteger(maxRows) || maxRows < 1 || maxRows > 12000) throw Error('BUDGET');
  async function atlas_plan({ question, goals }, ctx = context) {
    if (!allowed(ctx)) throw Error('SCOPE');
    if (
      typeof question !== 'string' ||
      question.length > 1500 ||
      !Array.isArray(goals) ||
      !goals.length ||
      goals.length > 3 ||
      goals.some(
        (g) =>
          typeof g.quote !== 'string' ||
          !g.quote.trim() ||
          g.quote.includes(';') ||
          Object.keys(g).sort().join() !== 'list,plan,quote',
      ) ||
      goals.map((x) => x.quote).join('; ') !== question
    )
      throw Error('GOAL_COVERAGE');
    // Only independent, explicitly segmented requests are supported. Preflight the whole batch.
    const tasks = goals.map((g) => prepare(g, !allowFixtureObservations));
    const unique = new Map(tasks.map((t) => [t.digest, t]));
    if ([...unique.values()].reduce((s, t) => s + t.estimate.rowBound, 0) > maxRows) throw Error('BUDGET');
    const cache = new Map(),
      receipts = [],
      out = [];
    for (const [i, t] of tasks.entries()) {
      const { sql, ir, checks, digest, estimate } = t;
      const reused = cache.has(digest);
      async function read(method, text, params) {
        if (
          sha([snapshot, context, sql.mode, text, params]) !== digest ||
          method !== (sql.mode === 'GRAPH' ? 'cypher' : 'query')
        )
          throw Error('PLAN_DRIFT');
        if (!cache.has(digest)) cache.set(digest, await store[method](text, params));
        const records = cache.get(digest);
        if (
          !records.length ||
          records.length > estimate.rowBound ||
          (!ir.spec.device && records.length !== estimate.rowBound)
        )
          throw Error('ROW_COUNT');
        return structuredClone(records);
      }
      const r = await answer({ cypher: read.bind(null, 'cypher'), query: read.bind(null, 'query') }, ir);
      if (
        r.output.status !== 'COMPLETE' ||
        !r.output.message ||
        r.audit.text !== sql.text ||
        r.audit.recordCount !== cache.get(digest)?.length
      )
        throw Error('RECEIPT');
      const message = r.output.message;
      out.push(message);
      receipts.push({
        ordinal: i,
        route: sql.mode,
        query: digest,
        periods: ir.periods,
        measure: ir.metrics[0],
        rows: r.audit.recordCount,
        reused,
        proof: sha([snapshot, digest, ir, checks, r.audit.hit, message]),
        recovered: checks.recovered.length,
        sampleOnly: checks.observed,
      });
    }
    return {
      output: { status: 'COMPLETE', message: out.join('\n') },
      trace: { snapshot, reads: cache.size, receipts },
    };
  }
  return {
    atlas_catalog,
    atlas_plan,
    atlas_query: (question, goal, ctx) => atlas_plan({ question, goals: [goal] }, ctx),
  };
}

// Offline driver for pre-approved, independent finance questions only.
// Request text cannot supply a principal, permissions, endpoints, or an execution plan.
import { authorize } from '../../Hybrid-Billing/en/org.mjs';
import { context } from './cards.mjs';
import { facets } from './facets.mjs';
import { reviewChoice } from './guard.mjs';
import { propose } from './model.mjs';
export async function runApproved(
  { question, segments, principal },
  pool,
  host,
  { planner = propose, supplement = async (q, r) => ({ shortlist: r.shortlist }) } = {},
) {
  authorize(context.tenant, principal);
  if (
    !Array.isArray(segments) ||
    !segments.length ||
    segments.length > 3 ||
    segments.join('; ') !== question ||
    question.length > 1500 ||
    segments.some((s) => typeof s !== 'string' || s.includes(';') || !s.trim())
  )
    throw Error('GOAL_COVERAGE');
  const prepared = segments.map((quote) => {
    const { topic, devices } = facets(quote);
    if (devices.length > 1 || !topic) throw Error('MULTIPLE_SCOPES');
    return { quote, topic: devices.length ? topic : quote };
  });
  const infos = await Promise.all(
    prepared.map(async ({ quote, topic }) => {
      const r = await pool.lookup(topic);
      if (r.degraded.length || !r.shortlist.length) throw Error('INCOMPLETE_RECALL');
      const details = host.atlas_catalog(r);
      const expanded = await supplement(quote, r, pool);
      const list = expanded.shortlist;
      const p = await planner(quote, list);
      const reason = reviewChoice(r, p.plan);
      if (reason) throw Error(reason);
      return {
        goal: { quote, list, plan: p.plan },
        rank: details.rankConfidence,
        rewrite: !!expanded.rewrite,
        modelMs: p.modelMs,
        tokens: p.usage.total_tokens + (expanded.rewrite?.usage.total_tokens || 0),
      };
    }),
  );
  const goals = infos.map((x) => x.goal);
  const result =
    goals.length === 1
      ? await host.atlas_query(question, goals[0])
      : await host.atlas_plan({ question, goals });
  return {
    output: result.output,
    trace: { ...result.trace, analysis: infos.map(({ goal, ...info }) => ({ ...info, plan: goal.plan })) },
  };
}

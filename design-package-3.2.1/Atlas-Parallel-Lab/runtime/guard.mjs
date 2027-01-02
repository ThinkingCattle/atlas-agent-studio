// Exploratory risk policy. A numeric margin is never enough to bypass business checks.
import { weak } from './expand.mjs';
export function reviewChoice(recall, plan) {
  if (recall.degraded.length) return 'INCOMPLETE_RECALL';
  if (plan.operation === 'clarify' || plan.measure === 'unknown' || plan.month === 'unknown')
    return 'CLARIFY';
  const primary = (name) => recall.evidence[name].list[0]?.id;
  if (weak(recall) && ![primary('bm25'), primary('vector')].includes(plan.measure)) return 'GROUNDING_REVIEW';
  return null;
}

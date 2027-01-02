import { cards, ids, sha } from './cards.mjs';
import { identity } from '../../Hybrid-Billing/en/org.mjs';
export const ops = ['value', 'difference', 'explain', 'top_person', 'top_team', 'clarify'];
export const instructions = [
  'You are the semantic planner for a read-only enterprise telecom account. Interpret the English request. Return a structured plan only. No examples, figures or SQL.',
  'The snapshot is ' +
    identity.asOf.slice(0, 10) +
    '. Resolve calendar references to YYYY-MM. For changes select the later month. Default to the current month if no date is given.',
  'Use value for one amount, difference for a change since the previous month, explain for a request for causes of a bill change, top_person or top_team for the name of the leader. Use clarify for unsupported or ambiguous requests. No new scope is permitted.',
  'Available measures in the authorized catalog:',
].join('\n');
export function definition(list) {
  const ordered = [...new Set(list)].sort();
  if (!ordered.length || ordered.some((k) => !ids.includes(k))) throw Error('UNAPPROVED');
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['measure', 'operation', 'month'],
    properties: {
      measure: { type: 'string', enum: [...ordered, 'unknown'] },
      operation: { type: 'string', enum: ops },
      month: { type: 'string', enum: [...identity.months, 'unknown'] },
    },
  };
  const prompt =
    instructions +
    '\n' +
    ordered
      .map((k) => {
        const c = cards.find((x) => x.id === k);
        return k + ' = ' + c.meaning + ' [' + c.unit + ']';
      })
      .join('\n') +
    '\n/no_think';
  return { schema, prompt };
}
export function verifyPlan(plan, list) {
  const s = definition(list).schema;
  if (
    !plan ||
    Array.isArray(plan) ||
    typeof plan !== 'object' ||
    Object.keys(plan).length !== 3 ||
    s.required.some((k) => !Object.hasOwn(plan, k) || !s.properties[k].enum.includes(plan[k]))
  )
    throw Error('MODEL_CONTRACT');
  return plan;
}
export async function propose(question, list) {
  const url = new URL(process.env.ATLAS_PLANNER_URL || 'http://127.0.0.1:18544/v1/chat/completions');
  if (
    url.search ||
    url.hash ||
    url.username ||
    url.password ||
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && ['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname))
    )
  )
    throw Error('ENDPOINT');
  const model = process.env.ATLAS_PLANNER_MODEL || 'qwen3-4b-instruct-2507';
  const { schema, prompt } = definition(list);
  const start = performance.now();
  const response = await fetch(url, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(240000),
    headers: {
      'Content-Type': 'application/json',
      ...(process.env.ATLAS_PLANNER_KEY ? { Authorization: 'Bearer ' + process.env.ATLAS_PLANNER_KEY } : {}),
    },
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: prompt },
        { role: 'user', content: question + ' /no_think' },
      ],
      temperature: 0,
      max_tokens: 96,
      response_format: { type: 'json_schema', json_schema: { name: 'plan', strict: true, schema } },
    }),
  });
  if (!response.ok) throw Error('HTTP_' + response.status);
  const data = await response.json(),
    c = data.choices?.[0];
  if (c?.finish_reason !== 'stop' || c.message?.tool_calls || c.message?.refusal) throw Error('INCOMPLETE');
  const plan = verifyPlan(JSON.parse(c.message.content), list);
  return {
    plan,
    requestDigest: sha([prompt, question, schema]),
    returnedModel: data.model,
    usage: data.usage,
    modelMs: Math.round(performance.now() - start),
  };
}

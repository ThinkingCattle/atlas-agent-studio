// Optional model-assisted interpretation for unknown metric expressions. The host owns scope/time.
import { plan, normalize } from './plan.mjs';
import { fields } from './metrics.mjs';
import { identity, units } from '../src/org.mjs';
const phrases = {
  bill: '含税账单',
  usage: '总用量',
  tax: '税额',
  paid: '成功缴款',
  refund: '到账退款',
  out: '超套费',
  balance: '余额',
  open: '未清金额',
  disc: '账单优惠',
  base: '固定月租',
};
export async function propose(raw, original, dept, env = process.env) {
  if (original.code !== 'METRIC' || !env.ATLAS_SEMANTIC_MODEL || !env.ATLAS_SEMANTIC_URL) return original;
  try {
    const url = new URL(env.ATLAS_SEMANTIC_URL);
    if (
      !['127.0.0.1', '[::1]', 'localhost'].includes(url.hostname) ||
      url.protocol !== 'http:' ||
      url.username ||
      url.password
    )
      return original;
    let text = normalize(raw);
    for (const x of [...units, ...identity.employees])
      for (const label of x.labels) text = text.replaceAll(label.toLowerCase(), '对象');
    if (
      text.length > 120 ||
      /\d{5}|排|最|为什么|对比|多了|少了|低于|高于|超过|按|每|分别|以及|还有|不要|别算/.test(text)
    )
      return original;
    const res = await fetch(url, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(1600),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: env.ATLAS_SEMANTIC_MODEL,
        temperature: 0,
        max_tokens: 80,
        messages: [
          {
            role: 'system',
            content:
              '只做单指标分类。返回 JSON {"key":"已登记键","span":"用户原文片段"}，不确定、复合或带未知限制时返回 {}。禁止 SQL、身份、金额、账期。目录 ' +
              JSON.stringify(phrases),
          },
          { role: 'user', content: text },
        ],
      }),
    });
    if (!res.ok) return original;
    const obj = JSON.parse((await res.json()).choices[0].message.content);
    if (
      !obj ||
      Object.keys(obj).sort().join() !== 'key,span' ||
      typeof obj.key !== 'string' ||
      !Object.hasOwn(phrases, obj.key) ||
      typeof obj.span !== 'string' ||
      obj.span.length < 2 ||
      obj.span.includes('对象') ||
      !text.includes(obj.span) ||
      !normalize(raw).includes(obj.span)
    )
      return original;
    const candidate = plan(raw + '，' + phrases[obj.key], { dept });
    if (
      candidate.status ||
      candidate.dim !== '-' ||
      candidate.metrics[0] !== obj.key ||
      candidate.periods.length !== 1
    )
      return original;
    // A novel phrase is a suggestion. Do not authorize facts from an unverified mapping.
    return {
      status: 'CLARIFY',
      code: 'SEMANTIC',
      message: '这里的“' + obj.span + '”指' + fields[obj.key].label + '吗？确认后请补充这个指标名称。',
    };
  } catch {
    return original;
  }
}

// Scope tokens are retained for planning. Only the text sent to a second metric retriever changes.
import { deviceTitle } from '../../Hybrid-Billing/en/scope.mjs';
export function facets(question) {
  const tokens = new Set();
  const topic = question
    .replace(/\b[A-Za-z]+\b/g, (t) => {
      const code = t.toUpperCase();
      if (!Object.hasOwn(deviceTitle, code)) return t;
      tokens.add(code);
      return ' ';
    })
    .replace(/\s+/g, ' ')
    .trim();
  return { topic, devices: [...tokens] };
}

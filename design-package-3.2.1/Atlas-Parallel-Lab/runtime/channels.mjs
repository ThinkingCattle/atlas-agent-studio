import { parentPort, workerData } from 'node:worker_threads';
import { readFileSync } from 'node:fs';
import { vectors, model } from './vector.mjs';
import history from './dict42.cjs';
const { name, cards, ctx, shard } = workerData;
const words = (s) => s.toLowerCase().match(/[a-z0-9]+/g) || [];
const stop = new Set(
  'an a the is are were was by for in at with on do of our did this we and i us from you how much what who month last november december october which please'.split(
    ' ',
  ),
);
const tokens = (s) =>
  words(s)
    .filter((w) => !stop.has(w))
    .map((w) => (w.length > 4 ? w.replace(/s$/, '') : w));
const pack = (m) =>
  [...m]
    .map(([id, score]) => ({ id, score }))
    .filter((r) => r.score > 0)
    .sort((a, b) => b.score - a.score || a.id.localeCompare(b.id))
    .slice(0, 12);
function automate() {
  const node = () => ({ children: new Map(), fail: null, out: [] }),
    root = node();
  for (const c of cards)
    for (const term of c.terms) {
      const w = words(term);
      if (!w.length) continue;
      let p = root;
      for (const k of w) {
        if (!p.children.has(k)) p.children.set(k, node());
        p = p.children.get(k);
      }
      p.out.push({ id: c.id, n: w.length });
    }
  const queue = [...root.children.values()];
  queue.forEach((x) => (x.fail = root));
  for (const p of queue)
    for (const [k, b] of p.children) {
      let t = p.fail;
      while (t !== root && !t.children.has(k)) t = t.fail;
      b.fail = t.children.get(k) || root;
      b.out.push(...b.fail.out);
      queue.push(b);
    }
  return (s) => {
    let p = root;
    const hits = new Map();
    for (const k of words(s)) {
      while (p !== root && !p.children.has(k)) p = p.fail;
      p = p.children.get(k) || root;
      for (const r of p.out) hits.set(r.id, Math.max(hits.get(r.id) || 0, r.n));
    }
    return pack(hits);
  };
}
function bm25(field) {
  const df = new Map();
  const docs = cards.map((c) => {
    const doc = tokens(c[field]),
      counts = new Map();
    for (const w of doc) counts.set(w, (counts.get(w) || 0) + 1);
    for (const w of counts.keys()) df.set(w, (df.get(w) || 0) + 1);
    return { id: c.id, counts, n: doc.length };
  });
  const avg = docs.reduce((s, d) => s + d.n, 0) / docs.length;
  return (s) => {
    const hits = new Map();
    for (const w of new Set(tokens(s))) {
      if (!df.has(w)) continue;
      const idf = Math.log(1 + (cards.length - df.get(w) + 0.5) / (df.get(w) + 0.5));
      for (const d of docs) {
        const tf = d.counts.get(w) || 0;
        if (tf)
          hits.set(d.id, (hits.get(d.id) || 0) + (idf * tf * 2.2) / (tf + 1.2 * (0.25 + (0.75 * d.n) / avg)));
      }
    }
    return pack(hits);
  };
}
function dense() {
  const index = JSON.parse(readFileSync(new URL('index.json', import.meta.url), 'utf8'));
  if (
    index.model !== model ||
    index.context.version !== ctx.version ||
    index.context.tenant !== ctx.tenant ||
    index.context.schema !== ctx.schema ||
    index.docs.length !== cards.length
  )
    throw Error('STALE_INDEX');
  return async (q, ms) => {
    const [v] = await vectors([q], ms);
    const hits = new Map();
    index.docs.forEach((d, i) => {
      const sim = d.reduce((sum, x, j) => sum + x * v[j], 0);
      if (sim >= 0.3) hits.set(cards[i].id, sim);
    });
    return pack(hits);
  };
}
function prior(s) {
  const toks = words(s),
    hits = new Map();
  for (let i = 0; i < toks.length; i++)
    for (let n = 1; n <= Math.min(toks.length - i, 4); n++) {
      const term = toks.slice(i, i + n).join(' ');
      const r = history.rank(shard, ctx, {
        kind: 'metric',
        term,
        scene: 'finance',
        parent: '',
        base: [],
        allowed: cards.map((x) => x.id),
      });
      if (r.suggested) hits.set(r.suggested, Math.max(hits.get(r.suggested) || 0, r.margin));
    }
  return pack(hits);
}
const run =
  name === 'aliases'
    ? automate()
    : name === 'vector'
      ? dense()
      : name === 'history'
        ? prior
        : bm25(name === 'ontology' ? 'graph' : 'text');
parentPort.on('message', async ({ q, id, timeout }) => {
  const start = performance.now();
  try {
    const list = await run(q, timeout);
    parentPort.postMessage({ id, list, ms: performance.now() - start });
  } catch (e) {
    parentPort.postMessage({
      id,
      error: e.name === 'TimeoutError' ? 'TIMEOUT' : 'UNAVAILABLE',
      ms: performance.now() - start,
    });
  }
});
parentPort.postMessage({ ready: true });

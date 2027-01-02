import { Worker } from 'node:worker_threads';
import { once } from 'node:events';
import { allowed, cards, context, ids } from './cards.mjs';
export const weights = { aliases: 1, bm25: 1, vector: 1.25, ontology: 0.5, history: 0.45 };
export const lanes = Object.keys(weights);
const round = (x) => Math.round(1e5 * x) / 1e5;
export function fuse(evidence, omit = [], k = 8) {
  const sum = new Map(),
    ranks = {};
  for (const [name, output] of Object.entries(evidence)) {
    if (!lanes.includes(name) || omit.includes(name) || output.error) continue;
    const list = output.list;
    for (const [index, v] of list.entries()) {
      const rank = 1 + list.findIndex((x) => x.score === v.score);
      const score = weights[name] / (10 + rank);
      sum.set(v.id, (sum.get(v.id) || 0) + score);
      (ranks[v.id] ??= {})[name] = rank;
    }
  }
  const sorted = [...sum]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([id, score]) => ({ id, score: round(score), ranks: ranks[id] }));
  const selected = sorted.slice(0, k);
  // Reserve at most two slots for independent dense evidence, to limit lexical collapse.
  const dense = omit.includes('vector') ? [] : (evidence.vector?.list || []).slice(0, 2).map((x) => x.id);
  for (const id of dense)
    if (!selected.some((r) => r.id === id)) {
      const pos = selected.findLastIndex((r) => !dense.includes(r.id));
      if (pos > 0) selected[pos] = sorted.find((r) => r.id === id);
    }
  const one = sorted[0],
    two = sorted[1];
  const gap = one ? (one.score - (two?.score || 0)) / one.score : 0;
  const lexical = Number(one?.ranks.aliases === 1 || one?.ranks.bm25 === 1);
  const semantic = Number(one?.ranks.vector === 1);
  const structural = Number(one?.ranks.ontology === 1);
  const support = 0.4 * lexical + 0.45 * semantic + 0.15 * structural;
  const score = round(0.6 * support + 0.4 * Math.min(1, gap / 0.25));
  const band = one && semantic && lexical && score >= 0.78 ? 'high' : one && score >= 0.43 ? 'middle' : 'low';
  return {
    shortlist: selected.map((x) => x.id),
    raw: sorted.map((x) => x.id),
    leaders: sorted.slice(0, 3),
    gap: round(gap),
    support: round(support),
    score,
    band,
  };
}
export async function openRecall({ shard = { ...context, entries: {} }, budget = 1800 } = {}) {
  if (!allowed(shard)) throw Error('SHARD_MISMATCH');
  if (!Number.isFinite(budget) || budget < 10 || budget > 10000) throw Error('BUDGET');
  const pool = new Map();
  let seq = 0,
    closed = false;
  await Promise.all(
    lanes.map(async (name) => {
      const w = new Worker(new URL('./channels.mjs', import.meta.url), {
        workerData: { name, cards, ctx: context, shard },
        execArgv: [],
      });
      const pending = new Map();
      const status = { w, pending, valid: true };
      pool.set(name, status);
      const fail = () => {
        status.valid = false;
        for (const resolve of [...pending.values()]) resolve({ error: 'UNAVAILABLE', list: [] });
      };
      w.on('error', fail);
      w.on('exit', fail);
      w.on('message', (data) => {
        if (!data.ready) pending.get(data.id)?.(data);
      });
      const [ok] = await once(w, 'message');
      if (!ok.ready) throw Error('LANE_INIT');
    }),
  ).catch(async (e) => {
    await Promise.all([...pool.values()].map(({ w }) => w.terminate()));
    throw e;
  });
  function dispatch(name, q) {
    const { w, pending, valid } = pool.get(name);
    if (!valid || pending.size >= 32) return Promise.resolve({ error: 'BUSY', list: [] });
    return new Promise((resolve) => {
      const id = ++seq;
      const finish = (out) => {
        pending.delete(id);
        clearTimeout(timer);
        const { id: unused, ...rest } = out;
        resolve({ list: [], ...rest });
      };
      const timer = setTimeout(() => finish({ error: 'TIMEOUT', ms: budget }), budget);
      pending.set(id, finish);
      w.postMessage({ id, q, timeout: budget });
    });
  }
  return {
    async lookup(q, ctx = context, { serial = false } = {}) {
      if (closed || !allowed(ctx) || typeof q !== 'string' || q.length > 1500 || !q.trim())
        throw Error('SCOPE_OR_INPUT');
      const start = performance.now(),
        evidence = {};
      if (serial) {
        for (const name of lanes) evidence[name] = await dispatch(name, q);
      } else {
        const all = await Promise.all(lanes.map((name) => dispatch(name, q)));
        lanes.forEach((n, i) => (evidence[n] = all[i]));
      }
      const fused = fuse(evidence);
      return {
        evidence,
        ...fused,
        degraded: lanes.filter((n) => evidence[n].error),
        ms: round(performance.now() - start),
      };
    },
    close() {
      closed = true;
      return Promise.all([...pool.values()].map((x) => x.w.terminate()));
    },
  };
}

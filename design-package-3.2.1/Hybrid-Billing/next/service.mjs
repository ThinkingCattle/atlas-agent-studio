import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { isDeepStrictEqual as same } from 'node:util';
import fs from 'node:fs';
import { read } from '../src/io.mjs';
import { ontology, openStores } from '../src/stores.mjs';
import { plan } from './plan.mjs';
import { compile, answer } from './execute.mjs';
import { openStatement, parseStatement } from './statement.mjs';
import { custId, dept, target, small } from './config.mjs';
import { propose } from './semantic.mjs';
const hash = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex');
const stop = (status, code, message) => ({ status, code, message });
function interpret(raw) {
  if (small) return parseStatement(raw, dept);
  const [q, next] = raw.split('␞');
  const a = plan(q, { dept });
  if (!next || a.status !== 'CLARIFY') return a;
  // Inherit the original constraints, not any offline reference. Only approved continuations.
  const join = {
    DEPT: q.replace(/研发|华东/g, ''),
    DOC_TYPE: q.replace(
      /华东/,
      next.includes('交付') ? '华东交付' : next.includes('销售') ? '华东销售' : '华东',
    ),
    OUTPUT: q,
    DEVICE_SCOPE: q,
    SEMANTIC: q,
    PERSON: q,
    TIME: q,
    DENOM: q,
    DUE: q,
    PROVISIONAL: q,
    RANK: q,
    COMPARE: q,
    RESOURCE: q,
    REFUND: q,
    RATE_TYPE: q,
    DISPUTE: q,
    METRIC: q,
  };
  if (!Object.hasOwn(join, a.code)) return a;
  const previous = join[a.code];
  return plan(previous + '，' + next, { dept, follow: true });
}
function choose(p) {
  if (p.status) return p;
  try {
    const capability = small ? 'STATEMENT_SQL' : compile(p).mode;
    return {
      capability,
      concept: hash(p).slice(0, 32),
      period: p.periods.join('_'),
      periodSource: p.implicit ? 'policy' : 'text',
      subjectSource: dept ? 'principal' : 'directory',
    };
  } catch {
    return stop('REVIEW', 'BIND', '无法安全绑定范围和存储路径。');
  }
}
export async function startRead(token, port, dir) {
  if (!token) throw Error('token missing');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const h = createHash('sha256');
  for (const f of [
    'assets/ontology.json',
    'assets/identity.json',
    'data/directory.json',
    'data/edges.jsonl',
    'data/facts.jsonl',
    'src/org.mjs',
    'src/stores.mjs',
    ...[
      'plan.mjs',
      'profile.json',
      'lexicon.txt',
      'language.json',
      'binding.json',
      'binding.mjs',
      'scope.mjs',
      'time.mjs',
      'statement.mjs',
      'S01.json',
      'metrics.mjs',
      'present.mjs',
      'execute.mjs',
      'service.mjs',
      'semantic.mjs',
      'config.mjs',
    ].map((x) => 'next/' + x),
  ])
    h.update(read(f));
  const cfg = {
    target,
    role: 'finance',
    subject: 'finance-team',
    tenant: custId,
    snapshot: small ? 'S01' : ontology.snapshot,
    policy: h.update(JSON.stringify([dept, small, process.env.ATLAS_SEMANTIC_MODEL])).digest('hex'),
    resolve: true,
    allow: small ? ['STATEMENT_SQL'] : ['GRAPH', 'COLUMN_SQL', 'MIXED_SQL'],
  };
  const pending = new Map(),
    large = new Map();
  const audit = (o) => fs.appendFileSync(dir + '/audit.jsonl', JSON.stringify(o) + '\n', { mode: 0o600 });
  const open = small ? openStatement : openStores;
  let store = await open(),
    queue = Promise.resolve(),
    n = 0;
  function expand(v, id) {
    if (!v.attachment) return v;
    const item = large.get(id);
    large.delete(id);
    if (!item || hash(item) !== v.attachment) throw Error('missing receipt');
    return item;
  }
  const server = createServer(async (req, res) => {
    const send = (code, body = {}) => {
      res.writeHead(code, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    if (req.method !== 'POST' || req.url !== '/billing' || req.headers.authorization !== 'Bearer ' + token)
      return send(403);
    try {
      let size = 0;
      const buf = [];
      for await (const x of req) {
        if ((size += x.length) > 16384) return send(413);
        buf.push(x);
      }
      const b = JSON.parse(Buffer.concat(buf).toString());
      if (
        !['role', 'subject', 'tenant', 'policy', 'snapshot'].every((k) => b[k] === cfg[k]) ||
        b.key !== target ||
        !b.turn ||
        !b.revision ||
        typeof b.message !== 'string' ||
        b.message.length > 1500
      )
        return send(403);
      const fingerprint = hash([b.message, b.turn, b.revision, b.tenant, b.policy, b.role]);
      for (const cache of [pending, large]) if (cache.size > 200) cache.delete(cache.keys().next().value);
      if (b.schema === 'atlas.resolve.v1') {
        let p = interpret(b.message);
        if (!small && !b.message.includes('␞') && p.code === 'METRIC') p = await propose(b.message, p, dept);
        const decision = choose(p);
        if (decision.status)
          audit({ turn: b.turn, stage: 'resolve', status: decision.status, code: decision.code, reads: [] });
        else pending.set(b.turn, { p, decision, fingerprint, expires: Date.now() + 100000 });
        return send(200, { receipt: b, decision });
      }
      const cached = pending.get(b.turn);
      pending.delete(b.turn);
      if (
        !cached ||
        cached.expires < Date.now() ||
        cached.fingerprint !== fingerprint ||
        b.schema !== 'atlas.read.v1' ||
        !same(b.goals, []) ||
        !cfg.allow.includes(b.capability) ||
        cached.decision.capability !== b.capability ||
        !same(cached.decision, b.resolution)
      )
        return send(409);
      const { at, message, goals, ...receipt } = b;
      const task = queue.then(async () => {
        if (++n > 250) {
          await store.close();
          store = await open();
          n = 1;
        }
        const r = small ? await store.query(cached.p) : await answer(store, cached.p);
        const out = r.output;
        audit({
          turn: b.turn,
          stage: 'read',
          policy: cfg.policy,
          plan: cached.p,
          reads: r.audit,
          status: out.status,
          digest: hash(out),
        });
        if (Buffer.byteLength(JSON.stringify(out)) < 3900) return out;
        // Studio strict mode caps a turn at 4 KiB. The authenticated gateway rehydrates by digest.
        large.set(b.turn, out);
        const { rows, ...short } = out;
        return {
          ...short,
          attachment: hash(out),
          returned: rows.length,
          message: out.message.slice(0, 680) + '（完整结构化明细随授权网关回执返回）',
        };
      });
      queue = task.catch(() => {});
      return send(200, { receipt, result: await task });
    } catch (e) {
      console.error('reader', e.name, e.message.slice(0, 120));
      return send(500);
    }
  });
  server.on('close', () => queue.then(() => store.close()));
  server.listen(port, '127.0.0.1');
  await once(server, 'listening');
  cfg.url = 'http://127.0.0.1:' + server.address().port + '/billing';
  return { cfg, server, expand };
}

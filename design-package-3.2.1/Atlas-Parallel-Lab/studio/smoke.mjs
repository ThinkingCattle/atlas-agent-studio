// One ephemeral, local Studio turn. Read credentials never reach the sandbox.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { randomBytes } from 'node:crypto';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { isDeepStrictEqual as same } from 'node:util';
import { context, sha } from '../runtime/cards.mjs';
import { openRecall } from '../runtime/retrieve.mjs';
import { propose } from '../runtime/model.mjs';
import { prepare, createHost } from '../runtime/host.mjs';
import { reviewChoice } from '../runtime/guard.mjs';
import { openStores } from '../../Hybrid-Billing/src/stores.mjs';
const question = JSON.parse(fs.readFileSync('offline/inputs.json')).find(
  (q) => String(q.id) === (process.argv[2] || '11'),
)?.question;
if (!question) throw Error('Use one test number, 1-12');
const target = 'AtlasParallel/EnterpriseRecall',
  key = () => randomBytes(32).toString('hex'),
  reader = key(),
  admin = key();
const cfg = {
  target,
  tenant: context.tenant,
  role: context.role,
  subject: 'finance-team',
  snapshot: context.schema,
  policy: context.version,
  resolve: true,
  allow: ['GRAPH', 'COLUMN_SQL', 'MIXED_SQL'],
};
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'atlas-qa-'));
const pool = await openRecall();
let store,
  host,
  session,
  studio,
  trace = {},
  started = false;
const server = createServer(async (req, res) => {
  const send = (code, json = {}) => {
    res.writeHead(code, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(json));
  };
  try {
    if (req.method !== 'POST' || req.url !== '/billing' || req.headers.authorization !== 'Bearer ' + reader)
      return send(403);
    let raw = '';
    for await (const b of req) {
      raw += b;
      if (raw.length > 16384) return send(413);
    }
    const body = JSON.parse(raw);
    if (
      body.key !== target ||
      body.message !== question ||
      !body.turn ||
      !body.revision ||
      !['role', 'tenant', 'policy', 'subject', 'snapshot'].every((k) => body[k] === cfg[k])
    )
      return send(403);
    const fingerprint = sha([body.message, body.turn, body.revision, body.at]);
    if (body.schema === 'atlas.resolve.v1' && !started) {
      started = true;
      const r = await pool.lookup(body.message);
      if (r.degraded.length || !r.shortlist.length) throw Error('INCOMPLETE_RECALL');
      const { plan, usage, returnedModel, modelMs, requestDigest } = await propose(body.message, r.shortlist);
      const stop = reviewChoice(r, plan);
      trace = {
        lanes: Object.keys(r.evidence),
        shortlist: r.shortlist,
        rank: host.atlas_catalog(r).rankConfidence,
        plan,
        usage,
        returnedModel,
        modelMs,
        requestDigest,
      };
      if (stop)
        return send(200, {
          receipt: body,
          decision: {
            status: stop === 'CLARIFY' ? 'CLARIFY' : 'REVIEW',
            code: stop,
            message: 'The requested measure needs verification.',
          },
        });
      const goal = { quote: body.message, list: r.shortlist, plan };
      const task = prepare(goal, false);
      const decision = {
        capability: task.sql.mode,
        concept: sha(task.ir).slice(0, 32),
        period: task.ir.periods.join('_'),
        subjectSource: 'principal',
        periodSource: 'planner',
      };
      session = { fingerprint, goal, decision, expires: Date.now() + 30000 };
      return send(200, { receipt: body, decision });
    }
    const cached = session;
    session = null;
    if (
      !cached ||
      body.schema !== 'atlas.read.v1' ||
      cached.expires < Date.now() ||
      cached.fingerprint !== fingerprint ||
      !same(body.goals, []) ||
      !same(body.resolution, cached.decision) ||
      body.capability !== cached.decision.capability
    )
      return send(409);
    const { message, goals, at, ...receipt } = body;
    const r = await host.atlas_query(question, cached.goal);
    trace.execution = r.trace;
    return send(200, { receipt, result: r.output });
  } catch (e) {
    console.error('Reader stopped', e.message);
    return send(500);
  }
});
try {
  store = await openStores();
  host = createHost(store, { allowFixtureObservations: true });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cfg.url = 'http://127.0.0.1:' + server.address().port + '/billing';
  const filename = path.join(dir, 'policy.json');
  fs.writeFileSync(filename, JSON.stringify(cfg), { mode: 0o600 });
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([k]) =>
      /^(path|home|systemroot|userprofile|tmp|temp|tmpdir|windir|comspec|pathext|localappdata)$/i.test(k),
    ),
  );
  studio = spawn(process.execPath, ['src/local.js'], {
    cwd: path.resolve('../Atlas-Studio-2.3'),
    env: {
      ...env,
      ATLAS_DATA: dir,
      PORT: '0',
      ATLAS_RESOLVE_MS: '150000',
      ATLAS_READ_TOKEN: reader,
      ATLAS_READ_CONFIG: filename,
      ATLAS_TOKEN: admin,
      ATLAS_ROLE: cfg.role,
      ATLAS_RUN_TARGET: target,
      ATLAS_RUN_ROLE: cfg.role,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const ready = await Promise.race([
    once(studio.stdout, 'data').then(([buf]) => String(buf)),
    once(studio, 'exit').then(() => {
      throw Error('STUDIO_EXIT');
    }),
  ]);
  const url = ready.match(/http:\/\/127\.0\.0\.1:\d+/)[0];
  async function api(p, body) {
    const raw = Buffer.isBuffer(body);
    const res = await fetch(url + '/api/' + p, {
      method: body ? 'POST' : 'GET',
      headers: {
        'Content-Type': raw ? 'application/zip' : 'application/json',
        Authorization: 'Bearer ' + admin,
        'X-Atlas': '1',
      },
      body: raw ? body : JSON.stringify(body),
      redirect: 'error',
      signal: AbortSignal.timeout(180000),
    });
    if (!res.ok) throw Error(p + ' ' + res.status + ' ' + (await res.text()).slice(0, 200));
    return res.json();
  }
  const project = await api('import', fs.readFileSync('studio/AtlasParallel.zip'));
  await api('projects', project);
  const { revision } = await api('targets/' + target);
  const start = performance.now();
  const result = await api('run/' + target, { message: question, revision });
  if (result.error || !result.output || (result.output.status === 'COMPLETE' && !trace.execution))
    throw Error(result.error || 'No receipt');
  const log = {
    target,
    revision,
    question,
    output: result.output,
    trace,
    studioMs: Math.round(performance.now() - start),
    events: result.trace?.map((e) => ({ type: e.type, name: e.name })),
  };
  console.log(log.output, log.studioMs);
  fs.writeFileSync('results/studio-' + (process.argv[2] || '11') + '.json', JSON.stringify(log, null, 2));
} finally {
  if (studio && studio.exitCode === null) {
    const done = once(studio, 'exit');
    studio.kill();
    await done;
  }
  server.close();
  await pool.close();
  await store?.close();
  fs.rmSync(dir, { recursive: true, force: true });
}

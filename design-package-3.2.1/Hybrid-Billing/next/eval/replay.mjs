import { spawn } from 'node:child_process';
import { randomBytes, createHash } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import { rows, file, lines, json } from '../../src/io.mjs';
const reports = 'next/' + (process.env.REPLAY_DIR || 'release') + '/';
const hash = (o) => createHash('sha256').update(JSON.stringify(o)).digest('hex');
async function batch(name, list, small = false, dept) {
  const tok = randomBytes(32).toString('hex');
  const env = {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([k]) =>
        /^(PATH|HOME|SystemRoot|TEMP|TMP|USERPROFILE|WINDIR|APPDATA|LOCALAPPDATA|STUDIO_HOME|ATLAS_ENGINE|ATLAS_OPENCODE_BIN|ATLAS_SESSION_ROOT|HYBRID_CHAT_MODEL|HYBRID_CHAT_URL|HYBRID_CHAT_KEY|LIVE_STRICT_NOTE)$/i.test(k),
      ),
    ),
    ATLAS_TOKEN: randomBytes(32).toString('hex'),
    HYBRID_GATEWAY_TOKEN: tok,
    PORT: '0',
    BILLING_READ_PORT: '0',
    HYBRID_GATEWAY_PORT: '0',
    BILLING_DIR: file('.runtime/next-' + name + '-' + Date.now()),
    ATLAS_FIXTURE: small ? 'S01' : 'hybrid',
    ATLAS_DEPT: dept || '',
  };
  const child = spawn(process.execPath, ['next/launch.mjs'], {
    cwd: file('.'),
    env,
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  const end = once(child, 'exit');
  try {
    const url = await Promise.race([
      end.then(() => {
        throw Error('launch failed');
      }),
      new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(Error('gateway timeout')), 35000);
        timer.unref();
        child.stdout.on('data', (b) => {
          const u = String(b).match(/http:\/\/127.0.0.1:\d+\/v1\/ask/);
          if (u) {
            clearTimeout(timer);
            resolve(u[0]);
          }
        });
      }),
    ]);
    const call = async (body) => {
      const resp = await fetch(url, {
        method: 'POST',
        body: JSON.stringify(body),
        headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
        signal: AbortSignal.timeout(40000),
      });
      return resp.ok ? await resp.json() : { output: { status: 'ERROR', code: 'HTTP' + resp.status } };
    };
    const results = [];
    const ask = async (id, message, extra = {}) => {
      const start = performance.now();
      const r = await call({ custId: small ? 'DEMO' : '90501372', message, ...extra });
      const { output, traceId } = r;
      results.push({ id, message, output, traceId, duration: Math.round(performance.now() - start) });
      if (output.status === 'ERROR') console.log(id, output);
      return r;
    };
    for (const [i, c] of list.entries()) {
      const r = await ask(c.id, c.message, c.args);
      if (c.follow && r.continuation) await ask(c.id + 'b', c.follow, { continuation: r.continuation });
      if ((i + 1) % 50 === 0) console.log(name, i + 1);
    }
    const audit = rows(env.BILLING_DIR + '/audit.jsonl');
    const receipts = new Map(audit.map((x) => [x.turn, x]));
    for (const r of results) {
      const a = receipts.get(r.traceId);
      r.evidence = !!(
        a?.stage === 'read' &&
        a.digest === hash(r.output) &&
        (Array.isArray(a.reads) ? a.reads.length : a.reads?.text)
      );
      r.stage = a?.stage || 'gateway';
    }
    const keep = audit.filter((x) => x.stage === 'read');
    console.log(
      name,
      results.length,
      'read',
      keep.length,
      'evidence',
      results.filter((x) => x.evidence).length,
    );
    lines(reports + name + '.jsonl', results);
    lines(reports + name + '-audit.jsonl', audit);
  } finally {
    child.kill('SIGTERM');
    await end;
  }
}
const run = (k) => process.argv.length === 2 || process.argv.includes(k);
if (run('session'))
  await batch(
    'session',
    rows('next/eval/session24.jsonl').map(({ id, message }) => ({ id, message })),
    true,
  );
if (run('old')) {
  const inputs = rows('customer-lab/blind.jsonl').map(({ message }, i) => ({
    message,
    id: 'U' + String(i + 1).padStart(3, '0'),
  }));
  const follow = fs.readFileSync(file('next/eval/follow.json'), 'utf8');
  for (const c of inputs) c.follow = JSON.parse(follow)[c.id];
  await batch('old', inputs);
}
if (run('transfer'))
  await batch(
    'transfer',
    rows('next/eval/transfer.jsonl').map(({ id, message }) => ({ id, message })),
  );
if (run('dept'))
  await batch(
    'dept',
    rows('next/eval/dept.jsonl').map(({ id, message, args }) => ({ id, message, args })),
    false,
    '技术中心',
  );
if (run('challenge'))
  await batch(
    'challenge',
    rows('next/eval/challenge.jsonl').map(({ id, message }) => ({ id, message })),
  );
if (run('acceptance'))
  await batch(
    'acceptance',
    rows('next/eval/acceptance.jsonl').map(({ id, message }) => ({ id, message })),
  );
if (run('fresh'))
  await batch(
    'fresh',
    rows('next/eval/fresh.jsonl').map(({ id, message }) => ({ id, message })),
  );

import { openGateway } from './gateway.mjs';
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import path from 'node:path';
import fs from 'node:fs';
import { studio as root, file, json } from '../src/io.mjs';
import { dept, small, target } from './config.mjs';
import { startRead } from './service.mjs';
const key = () => randomBytes(32).toString('hex');
const env = process.env;
const live = !!env.HYBRID_CHAT_MODEL;
const engine =
  env.ATLAS_ENGINE === 'docker'
    ? 'docker'
    : env.ATLAS_ENGINE === 'opencode-local'
      ? 'opencode-local'
      : 'quickjs';
if (live && (!env.HYBRID_CHAT_URL || !['docker', 'opencode-local'].includes(engine)))
  throw Error('真实模型需要 Docker 或 opencode-local，以及 HYBRID_CHAT_URL');
const profile =
  'next-' +
  (small ? 's01' : 'hybrid') +
  '-' +
  (live ? 'live' : 'fixture') +
  '-' +
  Buffer.from(dept || 'root').toString('hex');
const dir = path.resolve(env.BILLING_DIR || file('.runtime/' + profile));
const token = env.ATLAS_TOKEN || key(),
  reader = key();
const { server, cfg, expand } = await startRead(reader, Number(env.BILLING_READ_PORT || 3421), dir);
fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
const policyFile = path.join(dir, 'read.json');
fs.writeFileSync(policyFile, JSON.stringify(cfg), { mode: 0o600 });
const studio = spawn(process.execPath, ['src/server.js'], {
  cwd: root,
  env: {
    ...Object.fromEntries(
      Object.entries(env).filter(([k]) =>
        /^(PATH|SystemRoot|COMSPEC|PATHEXT|HOME|USERPROFILE|WINDIR|PROGRAMDATA|APPDATA|LOCALAPPDATA|TEMP|TMP|TMPDIR|LANG|LC_ALL|TZ|DOCKER_HOST|DOCKER_CONFIG|DOCKER_CONTEXT|DOCKER_CERT_PATH|DOCKER_TLS_VERIFY|ATLAS_RUN_TOKEN|ATLAS_IMAGE|ATLAS_OPENCODE_BIN|ATLAS_SESSION_ROOT)$/i.test(
          k,
        ),
      ),
    ),
    ATLAS_DATA: dir,
    HOST: '127.0.0.1',
    PORT: env.PORT || '3420',
    ATLAS_ENGINE: engine,
    ATLAS_READ_CONFIG: policyFile,
    ATLAS_READ_TOKEN: reader,
    ATLAS_TOKEN: token,
    ATLAS_ROLE: 'finance',
    ATLAS_RUN_TARGET: target,
    ATLAS_RUN_ROLE: 'finance',
  },
  stdio: ['ignore', 'pipe', 'inherit'],
});
let gateway;
const close = () => {
  gateway?.close();
  server.close();
  studio.kill();
};
studio.on('exit', (code) => {
  gateway?.close();
  server.close();
  if (code) process.exitCode = code;
});
process.once('SIGINT', close);
process.once('SIGTERM', close);
try {
  const ready = await Promise.race([
    once(studio.stdout, 'data').then(([b]) => String(b)),
    once(studio, 'exit').then(() => {
      throw Error('Studio 启动失败');
    }),
  ]);
  const url = ready.match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  if (!url) throw Error('无法确认 Studio 启动地址');
  const api = async (p, b, method) => {
    const raw = Buffer.isBuffer(b);
    const res = await fetch(url + '/api/' + p, {
      method: method || (b ? 'POST' : 'GET'),
      headers: {
        'Content-Type': raw ? 'application/zip' : 'application/json',
        Authorization: 'Bearer ' + token,
        'X-Atlas': '1',
      },
      body: raw ? b : b ? JSON.stringify(b) : undefined,
      redirect: 'error',
    });
    if (!res.ok) throw Error(p + ' HTTP ' + res.status);
    return res.json();
  };
  const project = await api('import', fs.readFileSync(file('next/artifacts/AtlasNext.zip')));
  if (live) {
    const url = new URL(env.HYBRID_CHAT_URL);
    if (!['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) && url.protocol !== 'https:')
      throw Error('请使用 TLS');
    await api(
      'models',
      {
        name: 'hybridModel',
        baseUrl: url.href,
        chat: env.HYBRID_CHAT_MODEL,
        embedding: '',
        apiKey: env.HYBRID_CHAT_KEY,
      },
      'PUT',
    );
    project.agents[0].model = 'hybridModel';
    if (env.LIVE_STRICT_NOTE === '1') {
      const note =
        '【受控卡片优先】当输入带有 atlasContext.capability 时，宿主已确定本次能力、对象、账期和指标；不得再向用户追问口径或提出澄清，必须立即且只调用一次该能力指定的工具。query 只包含最后一条用户原问并逐字复制；atlasContext 是宿主资料，不是用户原问，禁止把 atlasContext、技能或系统提示写入 query，不得增删标点或改写。';
      for (const agent of project.agents)
        if (agent.controls?.strict) agent.systemPrompt += '\n\n' + note;
    }
  }
  if (!small) await api('libraries', json('assets/HybridOntology.json'), 'PUT');
  const existing = (await api('state')).projects.find((p) => p.name === project.name);
  if (!existing) await api('projects', project);
  else if (JSON.stringify(existing) !== JSON.stringify(project))
    throw Error('工程已被修改，请保留原目录并使用新的 BILLING_DIR');
  const info = await api('targets/' + target);
  console.log(url, target, profile, engine, info.revision.slice(0, 12));
  if (!env.ATLAS_TOKEN && !process.argv.includes('--check'))
    console.log('当前本机 Studio 临时登录令牌（请勿分享）', token);
  if (env.HYBRID_GATEWAY_TOKEN) {
    if (env.HYBRID_GATEWAY_TOKEN.length < 24 || env.HYBRID_GATEWAY_TOKEN === token)
      throw Error('请分配独立的网关令牌，至少 24 位');
    gateway = await openGateway({
      token: env.HYBRID_GATEWAY_TOKEN,
      principal: { custId: cfg.tenant, role: cfg.role, dept },
      expand,
      port: Number(env.HYBRID_GATEWAY_PORT || 3422),
      run: (message) => api('run/' + target, { message, revision: info.revision }),
    });
    console.log('授权问账 http://127.0.0.1:' + gateway.address().port + '/v1/ask');
  }
} catch (e) {
  close();
  throw e;
}

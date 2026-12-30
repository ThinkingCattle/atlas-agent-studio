// One-time provisioning by an operator. No Atlas credential is stored in the binding.
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
function origin(s) {
  const u = new URL(s);
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    !(
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]", "host.docker.internal"].includes(
          u.hostname,
        ))
    )
  )
    throw Error("需要无凭据的 HTTPS 服务根地址或本机地址");
  return u.origin;
}
async function api(url, headers, data) {
  const r = await fetch(url, {
    method: data ? "POST" : "GET",
    redirect: "error",
    headers: { "Content-Type": "application/json", ...headers },
    signal: AbortSignal.timeout(30000),
    body: data ? JSON.stringify(data) : undefined,
  });
  if (!r.ok)
    throw Error(
      "注册阶段 HTTP " +
        r.status +
        " " +
        new URL(url).pathname +
        "，请核对项目、地址与权限。",
    );
  return r.json();
}
export async function register(o, env = process.env) {
  const url = origin(o.url || env.AGENT_EVAL_URL || "http://127.0.0.1:8080");
  const studio = origin(o.studio || "http://127.0.0.1:3000");
  const worker = origin(o.worker || studio);
  const project = o.project || env.AGENT_EVAL_PROJECT,
    key = o.target || env.ATLAS_RUN_TARGET;
  if (
    !project ||
    !/^[-\w.]{1,96}$/.test(project) ||
    !key ||
    !/^[A-Za-z][\w-]{0,47}\/[A-Za-z][\w-]{0,47}$/.test(key)
  )
    throw Error("需要 --project 项目编码及 --target 工程/智能体");
  if (
    !env.AGENT_EVAL_SETUP_TOKEN ||
    !env.ATLAS_RUN_TOKEN ||
    env.AGENT_EVAL_SETUP_TOKEN === env.ATLAS_RUN_TOKEN ||
    env.ATLAS_RUN_TOKEN === env.ATLAS_TOKEN
  )
    throw Error(
      "请配置不同的 AGENT_EVAL_SETUP_TOKEN 与 ATLAS_RUN_TOKEN，禁止使用平台管理令牌代替运行令牌",
    );
  const out = o.out || "atlas.binding.json";
  if (fs.existsSync(out)) throw Error("绑定文件已存在，请指定另一个 --out");
  const t = await api(studio + "/api/targets/" + key, {
    "X-Atlas": "1",
    Authorization: "Bearer " + env.ATLAS_RUN_TOKEN,
  });
  if (
    t.schema !== "atlas.turn.v2" ||
    t.key !== key ||
    !/^[a-f0-9]{64}$/.test(t.revision) ||
    !t.role ||
    !t.engine
  )
    throw Error("Atlas 目标信息不匹配");
  const id = randomBytes(8).toString("hex");
  const config = {
    code: "ATLAS_" + id,
    name: "Atlas " + key + " " + t.revision.slice(0, 10) + " " + id.slice(0, 4),
    visibility: o.shared ? "SHARED" : "PERSONAL",
    base_url: worker,
    api_method: "POST",
    api_path: "/api/eval/" + key,
    health_path: "/api/targets/" + key,
    session_mode: "CLIENT_GENERATED",
    timeout_seconds: 180,
    max_concurrency: 20,
    verify_ssl: true,
    is_stream: false,
    variables: [
      { key: "atlas_run_token", value: env.ATLAS_RUN_TOKEN, is_secret: true },
    ],
    headers_template: {
      "X-Atlas": "1",
      "Content-Type": "application/json",
      Authorization: "Bearer {{atlas_run_token}}",
      "Idempotency-Key": "ae-" + id + "-{{idempotency_key}}",
    },
    body_template: {
      message: "{{query}}",
      paramsJson: "{{atlas_args}}",
      revision: t.revision,
    },
    extractors: {
      final_answer: "$.output",
      session_id: "$.sessionId",
      intent: "$.capability",
    },
  };
  const e = await api(
    url + "/api/v1/environments",
    {
      Authorization: "Bearer " + env.AGENT_EVAL_SETUP_TOKEN,
      "X-Project-Code": project,
    },
    config,
  );
  if (!Number.isSafeInteger(e.id) || e.code !== config.code)
    throw Error("环境创建回执不完整，请在批跑平台核对");
  const binding = {
    schema: "atlas.agent-eval.v1",
    url,
    project,
    environment: e.id,
    code: e.code,
    worker,
    key,
    revision: t.revision,
    engine: t.engine,
    role: t.role,
  };
  fs.writeFileSync(out, JSON.stringify(binding, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });
  return binding;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  try {
    const { values } = parseArgs({
      options: {
        ...Object.fromEntries(
          "url project studio worker target out"
            .split(" ")
            .map((x) => [x, { type: "string" }]),
        ),
        shared: { type: "boolean" },
      },
    });
    console.log(JSON.stringify(await register(values)));
  } catch (e) {
    console.error(e.message);
    process.exitCode = 2;
  }

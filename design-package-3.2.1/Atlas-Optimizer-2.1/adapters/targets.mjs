import { createHash, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
export const digest = (x) =>
  createHash("sha256").update(JSON.stringify(x)).digest("hex");
export function offline() {
  const path = "../examples/billing/";
  const engine = require(path + "engine.es5.js"),
    replay = require(path + "replay.es5.js"),
    db = require(path + "ledger.json"),
    scenes = require(path + "scenarios.json");
  const revision = digest([
    db,
    scenes,
    ...["engine", "replay"].map((k) =>
      readFileSync(new URL(path + k + ".es5.js", import.meta.url), "utf8"),
    ),
  ]);
  return {
    info: {
      key: "offline/Atlas43",
      revision,
      engine: "synthetic",
      role: "finance",
    },
    async run(c) {
      if (Object.keys(c.params || {}).length)
        throw Error("离线示例不接受外部参数");
      const scene = scenes.find((s) => s.query === c.message);
      if (!scene) throw Error("本地样例未登记该问法，需改用平台模式");
      const out = replay(scene, "normal", scenes, db, engine);
      return {
        output: out.result,
        route: scene.route,
        tools: scene.tool === "none" ? [] : [scene.tool],
        tokens: 0,
        reads: out.readCount,
        traceId: randomUUID(),
      };
    },
  };
}
export async function remote({
  url,
  project = "Atlas43Lab",
  agent = "EnterpriseCare43",
  timeout = 90000,
  token = process.env.ATLAS_RUN_TOKEN,
}) {
  const origin = new URL(url);
  if (
    !["http:", "https:"].includes(origin.protocol) ||
    origin.username ||
    origin.password ||
    origin.pathname !== "/" ||
    origin.search ||
    origin.hash
  )
    throw Error("请输入不带路径和凭据的服务地址");
  if (
    origin.protocol !== "https:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(origin.hostname)
  )
    throw Error("非本机连接需 HTTPS");
  if (![project, agent].every((s) => /^[a-zA-Z][\w-]{0,47}$/.test(s)))
    throw Error("目标标识非法");
  const key = project + "/" + agent;
  async function api(action, payload, rid) {
    const abort = AbortSignal.timeout(timeout);
    let r;
    try {
      r = await fetch(origin.origin + "/api/" + action + "/" + key, {
        method: payload ? "POST" : "GET",
        signal: abort,
        redirect: "error",
        headers: {
          "Content-Type": "application/json",
          "X-Atlas": "1",
          ...(rid ? { "Idempotency-Key": rid } : {}),
          ...(token ? { Authorization: "Bearer " + token } : {}),
        },
        body: payload ? JSON.stringify(payload) : undefined,
      });
    } catch {
      throw Object.assign(Error(abort.aborted ? "TIMEOUT" : "NETWORK"), {
        retry: true,
      });
    }
    if (!r.ok)
      throw Object.assign(Error("HTTP_" + r.status), {
        retry: [429, 502, 503, 504].includes(r.status),
        fatal: [401, 403, 404, 409].includes(r.status),
      });
    return r.json();
  }
  const info = await api("targets");
  if (
    info.schema !== "atlas.turn.v2" ||
    info.key !== key ||
    !/^[a-f0-9]{64}$/.test(info.revision)
  )
    throw Error("平台协议或版本不匹配");
  return {
    info: { ...info, origin: origin.origin },
    async run(c, rid) {
      const record = await api(
        "run",
        { message: c.message, params: c.params || {}, revision: info.revision },
        rid,
      );
      if (
        record.schema !== info.schema ||
        record.revision !== info.revision ||
        record.key !== key ||
        record.message !== c.message ||
        !record.id
      )
        throw Object.assign(Error("RECEIPT_MISMATCH"), { fatal: true });
      if (record.error)
        throw Object.assign(Error("RUNTIME_FAILED"), { traceId: record.id });
      const output =
        typeof record.output === "string"
          ? { status: "RETURNED", text: record.output }
          : record.output;
      if (!output || record.status !== output.status)
        throw Error("INVALID_OUTPUT");
      return {
        output,
        route: record.route,
        tools: record.trace.filter((t) => t.type === "tool").map((t) => t.name),
        traceId: record.id,
        tokens: record.tokens,
        serverMs: record.duration,
        queueMs: record.queueMs,
      };
    },
  };
}

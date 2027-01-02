// One host-configured read service. No dynamic URLs, SQL or graph credentials in an asset.
import { readFileSync } from "node:fs";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9_.-]{1,96}$/);
const definition = z.strictObject({
  target: z.string().regex(/^[a-zA-Z][\w-]{0,47}\/[a-zA-Z][\w-]{0,47}$/),
  url: z.url(),
  tenant: id,
  subject: id,
  role: id,
  snapshot: id,
  policy: id,
  allow: z.array(id).min(1),
  resolve: z.boolean().optional(),
});
export function readConfig(file = process.env.ATLAS_READ_CONFIG) {
  if (!file) return null;
  const config = definition.parse(JSON.parse(readFileSync(file, "utf8")));
  const url = new URL(config.url);
  if (
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !(
      url.protocol === "https:" ||
      (url.protocol === "http:" &&
        ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
    )
  )
    throw Error("只读服务地址必须为 HTTPS 或回环 HTTP");
  if (!process.env.ATLAS_READ_TOKEN) throw Error("需设置 ATLAS_READ_TOKEN");
  return config;
}
async function request(config, body, deadline, limit) {
  const res = await fetch(config.url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + process.env.ATLAS_READ_TOKEN,
    },
    redirect: "error",
    signal: AbortSignal.timeout(
      Math.max(1, Math.min(deadline - Date.now(), limit)),
    ),
    body: JSON.stringify(body),
  });
  if (!res.ok) throw Error("只读服务 HTTP " + res.status);
  const chunks = [];
  let size = 0;
  for await (const bytes of res.body) {
    size += bytes.length;
    if (size > 16384) throw Error("只读回执超限");
    chunks.push(bytes);
  }
  let data;
  try {
    data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw Error("只读回执格式错误");
  }

  return data;
}

const decision = z.union([
  z.strictObject({
    capability: id,
    period: id.optional(),
    subjectSource: id.optional(),
    periodSource: id.optional(),
    concept: id.optional(),
  }),
  z.strictObject({
    status: z.enum(["CLARIFY", "REVIEW", "DENY"]),
    code: id,
    message: z.string().trim().min(1).max(300),
  }),
]);
// Read-only routing is a separate operation. No user-controlled URL, identity,
// query rewrite, free-form tool argument or result can be supplied by an asset.
export async function resolveTurn(config, turn, deadline) {
  if (!config?.resolve || config.target !== turn.key)
    throw Error("当前目标未配置受信语义解析服务");
  if (config.role !== turn.role)
    return {
      status: "DENY",
      code: "ROLE",
      message: "当前角色无权访问该服务。",
    };
  const { key, id: turnId, role, revision, start, message } = turn;
  const { tenant, subject, policy, snapshot } = config;
  const receipt = {
    schema: "atlas.resolve.v1",
    turn: turnId,
    key,
    role,
    revision,
    tenant,
    subject,
    policy,
    snapshot,
    at: new Date(start).toISOString(),
    message,
  };
  const limit = Number(process.env.ATLAS_RESOLVE_MS || 3000);
  const reply = await request(
    config,
    receipt,
    deadline,
    Number.isInteger(limit) && limit >= 3000 && limit <= 150000 ? limit : 3000,
  );
  if (!isDeepStrictEqual(reply?.receipt, receipt))
    throw Error("解析回执与原问、授权或快照不符");
  const parsed = decision.safeParse(reply.decision);
  if (!parsed.success) throw Error("语义解析结果格式错误");
  if (parsed.data.capability && !config.allow.includes(parsed.data.capability))
    throw Error("所选能力未在服务授权清单内");
  return parsed.data;
}
export function reader(
  config,
  {
    key,
    role,
    revision,
    id,
    start,
    message,
    card,
    deadline,
    trace,
    resolution,
  },
) {
  let called = false,
    value;
  const active = config?.target === key;
  if (
    active &&
    (!card || role !== config.role || !config.allow.includes(card.id))
  )
    throw Error("未授权只读能力");
  return {
    async read() {
      if (!active || called) throw Error("不允许本次数据读取");
      called = true;
      const { tenant, subject, snapshot, policy } = config;
      const envelope = {
        schema: "atlas.read.v1",
        turn: id,
        key,
        role,
        tenant,
        subject,
        revision,
        snapshot,
        policy,
        capability: card.id,
        ...(config.resolve ? { resolution } : {}),
      };
      trace({ type: "read", name: card.id });
      const data = await request(
        config,
        {
          ...envelope,
          at: new Date(start).toISOString(),
          message,
          goals: card.goals,
        },
        deadline,
        30000,
      );
      if (!isDeepStrictEqual(data?.receipt, envelope) || !data.result?.status)
        throw Error("只读回执与授权或快照不符");
      trace({ type: "receipt", name: card.id });
      value = data.result;
      return value;
    },
    verify(output) {
      if (active && (!value || !isDeepStrictEqual(value, output)))
        throw Error("缺少原始只读回执或结果已变化");
    },
  };
}

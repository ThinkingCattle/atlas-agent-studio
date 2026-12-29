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
export function reader(
  config,
  { key, role, revision, id, start, message, card, deadline, trace },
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
      };
      trace({ type: "read", name: card.id });
      const res = await fetch(config.url, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + process.env.ATLAS_READ_TOKEN,
        },
        redirect: "error",
        signal: AbortSignal.timeout(
          Math.max(1, Math.min(deadline - Date.now(), 30000)),
        ),
        body: JSON.stringify({
          ...envelope,
          at: new Date(start).toISOString(),
          message,
          goals: card.goals,
        }),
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

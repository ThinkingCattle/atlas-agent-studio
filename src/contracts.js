import { z } from "zod";
import { parse } from "acorn";
import { createHash } from "node:crypto";
const name = z.string().regex(/^[a-zA-Z][\w-]{0,47}$/);
const text = z.string().trim().min(1).max(1500);
const cap = z.string().regex(/^[A-Za-z][\w.-]{0,95}$/);
const goal = z.strictObject({ cap, quote: text });
const card = z.strictObject({
  id: cap,
  title: text,
  route: z.enum(["L0", "L1", "L2", "L3", "L4", "L5"]),
  phrases: z.array(text).min(1).max(100),
  roles: z.array(name).min(1).max(30),
  skills: z.array(name).max(2),
  tool: z.union([name, z.literal("")]),
  required: z.array(name).max(32).default([]),
  goals: z.array(goal).max(3).default([]),
  status: z.enum(["EXPLAIN", "CLARIFY", "REVIEW", "DENY"]).optional(),
  reply: text.optional(),
  enabled: z.boolean(),
  grain: z.string().max(96).default(""),
  unit: z.string().max(48).default(""),
  bindings: z.array(z.string().trim().min(1).max(180)).max(32).default([]),
  exclude: z.string().max(300).default(""),
});
export const controls = z.strictObject({
  strict: z.boolean(),
  resolve: z.boolean().optional(),
  es5: z.boolean(),
  maxSkills: z.int().min(0).max(10),
  modelCalls: z.int().min(1).max(32),
  maxSteps: z.int().min(1).max(500),
  timeoutMs: z.int().min(1000).max(180000),
  maxTokens: z.int().min(256).max(2000000),
  cards: z.array(card).max(200),
});
export function checkPolicy(a) {
  const p = a.controls;
  if (!p) return;
  if (
    p.resolve &&
    (!p.strict || p.cards.some((c) => !c.tool || c.goals.length))
  )
    throw Error("受信语义解析仅支持严格模式下的单项工具能力");
  const ids = new Set(),
    phrases = new Set();
  for (const c of p.cards) {
    if (ids.has(c.id)) throw Error("重复能力 " + c.id);
    ids.add(c.id);
    if (
      !c.tool &&
      Buffer.byteLength(
        JSON.stringify({ status: c.status, message: c.reply }),
      ) > 4096
    )
      throw Error("静态答复超过 4096 字节");
    if (c.tool && !a.useTools.includes(c.tool))
      throw Error("能力需引用已挂载的工具 " + c.tool);
    if (!c.tool && (!c.status || !c.reply))
      throw Error("无需取数的能力应填写状态和答复");
    if (c.tool && (c.status || c.reply || c.tool === "atlas_catalog"))
      throw Error("目录或静态答复不能作为业务执行器");
    if (
      c.skills.some((s) => !a.useSkills.includes(s)) ||
      new Set(c.skills).size !== c.skills.length
    )
      throw Error("能力需引用已挂载且不重复的 Skill");
    if (
      (c.tool === "atlas_plan") !== !!c.goals.length ||
      new Set(c.goals.map((g) => g.cap)).size !== c.goals.length
    )
      throw Error("计划目标必须唯一且只适用于 atlas_plan");
    for (const q of c.phrases) {
      if (c.goals.length && q !== c.goals.map((g) => g.quote).join("，同时"))
        throw Error("目标引用必须完整覆盖原问，演示连接词为“，同时”");
      if (c.enabled && phrases.has(q)) throw Error("能力触发冲突 " + c.id);
      if (c.enabled) phrases.add(q);
    }
  }
  if (p.strict && p.maxSkills > 2)
    throw Error("严格模式每轮最多加载两份 Skill");
  if (p.strict && (a.bindings.length || a.subagents.length))
    throw Error("严格模式不接受外部透传或子智能体委派");
  if (p.es5) {
    function verify(code) {
      try {
        parse("function step(input){\n" + code + "\n}", { ecmaVersion: 5 });
      } catch (e) {
        throw Error("ES5 语法不兼容 " + e.message);
      }
    }
    function walk(nodes) {
      for (const n of nodes) {
        if (n.code) verify(n.code);
        if (n.condition) verify(n.condition);
        for (const k of ["body", "then", "else"]) if (n[k]) walk(n[k]);
      }
    }
    verify(a.compress);
    walk(a.tools);
    for (const f of a.workflows) walk(f.steps);
  }
}
export const digest = (data) =>
  createHash("sha256").update(JSON.stringify(data)).digest("hex");
export function choose(agent, message, role, resolution) {
  const a = structuredClone(agent),
    p = a.controls;
  if (!p) return { agent: a };
  // Only the host-configured resolver can nominate a card. Unrecognized or
  // disabled IDs cannot fall through to exact matching or generic tools.
  if (p.resolve && !resolution) throw Error("缺少受信解析结果");
  if (p.resolve && resolution.status) return { stop: resolution };
  const match = p.cards.find(
    (c) =>
      c.enabled &&
      (p.resolve
        ? c.id === resolution.capability
        : c.phrases.includes(message)),
  );
  if (p.resolve && !match) throw Error("所选能力已停用或不存在");
  const allowed = (c) =>
    c.roles.includes(role) &&
    (!c.tool ||
      (a.permissions.tools &&
        !a.permissions.deniedTools.includes(c.tool) &&
        a.useTools.includes(c.tool)));
  // Only the matching card may enter a sandbox or a model context.
  p.cards = [];
  if (match && !allowed(match))
    return { stop: { status: "DENY", message: "当前角色或工具未获授权。" } };
  if (!match && p.strict)
    return {
      stop: { status: "REVIEW", message: "当前目录无法完整覆盖该问法。" },
    };
  const skills = match
    ? match.skills
    : a.skills.filter((s) => a.useSkills.includes(s.name)).map((s) => s.name);
  a.useSkills = a.permissions.skills ? skills.slice(0, p.maxSkills) : [];
  if (match) {
    if (!match.tool)
      return {
        stop: { status: match.status, message: match.reply },
        card: match,
      };
    a.useTools = [
      match.tool,
      ...(a.useTools.includes("atlas_catalog") &&
      !a.permissions.deniedTools.includes("atlas_catalog")
        ? ["atlas_catalog"]
        : []),
    ];
    a.permissions.subagents = false;
  }
  return {
    agent: a,
    card: match ? { ...match, phrases: [message] } : undefined,
  };
}
export class Governor {
  constructor(limit = 6, maxWaiting = 100) {
    this.limit = limit;
    this.maxWaiting = maxWaiting;
    this.busy = 0;
    this.waiting = [];
    this.active = new Map();
  }
  stats() {
    return {
      busy: this.busy,
      limit: this.limit,
      waiting: this.waiting.length,
      maxWaiting: this.maxWaiting,
    };
  }
  run(key, slots, deadline, fn) {
    if (this.waiting.length >= this.maxWaiting)
      throw Object.assign(Error("平台队列已满"), { http: 429 });
    return new Promise((resolve, reject) => {
      const row = { key, slots, fn, deadline, resolve, reject };
      row.timer = setTimeout(
        () => {
          this.waiting = this.waiting.filter((r) => r !== row);
          reject(Error("排队超时"));
        },
        Math.max(1, deadline - Date.now()),
      );
      this.waiting.push(row);
      this.pump();
    });
  }
  pump() {
    while (this.busy < this.limit) {
      const i = this.waiting.findIndex(
        (r) => (this.active.get(r.key) || 0) < r.slots(),
      );
      if (i < 0) return;
      const [r] = this.waiting.splice(i, 1),
        k = r.key;
      clearTimeout(r.timer);
      if (Date.now() >= r.deadline) {
        r.reject(Error("排队超时"));
        continue;
      }
      this.active.set(k, (this.active.get(k) || 0) + 1);
      this.busy++;
      Promise.resolve()
        .then(r.fn)
        .then(r.resolve, r.reject)
        .finally(() => {
          this.busy--;
          this.active.set(k, this.active.get(k) - 1);
          if (!this.active.get(k)) this.active.delete(k);
          this.pump();
        });
    }
  }
}

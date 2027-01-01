import { checkPaths } from "../sandbox/paths.js";
import { controls, checkPolicy } from "./contracts.js";
import { compileFunction } from "node:vm";
import { stripTypeScriptTypes } from "node:module";
import { z } from "zod";
export const id = z
  .string()
  .regex(
    /^[a-zA-Z][a-zA-Z0-9_-]{0,47}$/,
    "标识符以英文字母开头，限 48 位字母、数字、下划线和短横线",
  )
  .refine(
    (s) =>
      ![
        "constructor",
        "prototype",
        "toString",
        "valueOf",
        "hasOwnProperty",
      ].includes(s),
  );
const code = z.string().max(65536);
// Parse function bodies without invoking any imported code in the control plane.
function syntax(typescript) {
  return code.refine(
    (source) => {
      try {
        const body = typescript
          ? stripTypeScriptTypes("function hook(){" + source + "\n}")
          : source;
        compileFunction('"use strict";\n' + body);
        return true;
      } catch {
        return false;
      }
    },
    typescript
      ? "Hook 需要可擦除类型的 TypeScript 函数体"
      : "只接受有效的 JavaScript 函数体",
  );
}
const js = syntax(false);
const ids = z
  .array(id)
  .max(100)
  .refine((a) => new Set(a).size === a.length, "清单有重复项");
const named = { name: id, description: z.string().max(1000) };
const pathRef = z.string().min(2).max(192);
const wiring = {
  nodeId: id.optional(),
  inputPath: pathRef.optional(),
  inputs: z
    .record(id, pathRef)
    .refine((m) => Object.keys(m).length > 0 && Object.keys(m).length <= 16)
    .optional(),
};
const script = { type: z.literal("script"), code: js };
const reference = (type) => z.strictObject({ type: z.literal(type), ref: id });
export const step = z.discriminatedUnion(
  "type",
  [
    z.strictObject(script),
    z.strictObject({ type: z.literal("business") }),
    z.strictObject({
      type: z.literal("assert"),
      condition: js,
      reason: z.string().trim().min(1).max(100),
    }),
    z.strictObject({
      type: z.literal("parallel"),
      refs: ids.refine(
        (v) => v.length >= 2 && v.length <= 4,
        "并行节点需要 2 至 4 个工具",
      ),
    }),
    ...["save", "load", "checkpoint"].map((type) =>
      z.strictObject({ type: z.literal(type), key: id }),
    ),
    reference("tool"),
    reference("workflow"),
    reference("knowledge"),
    z.strictObject({ type: z.literal("llm"), prompt: code }),
    z.strictObject({
      type: z.literal("branch"),
      condition: js,
      get then() {
        return z.array(step);
      },
      get else() {
        return z.array(step);
      },
    }),
    z.strictObject({
      type: z.literal("loop"),
      times: z.int().min(1).max(100),
      get body() {
        return z.array(step);
      },
    }),
  ].map((s) => s.extend(wiring)),
);
const tool = z.strictObject({
  ...named,
  kind: z.enum(["script", "tool", "workflow"]),
  ref: id.optional(),
  code: js.optional(),
  locale: z.partialRecord(z.enum(["zh-CN", "en-US"]), z.string()).optional(),
});
const workflow = z.strictObject({
  ...named,
  outputPath: pathRef.optional(),
  steps: z.array(step).min(1, "请至少添加一个工作流节点"),
  layout: z
    .record(
      z
        .string()
        .regex(
          /^(start|end|steps\.\d+(?:\.(?:body|then|else)\.\d+)*(?:\.join)?)$/,
        ),
      z.strictObject({
        x: z.number().min(-1000000).max(1000000),
        y: z.number().min(-1000000).max(1000000),
      }),
    )
    .optional(),
});
const skill = z.strictObject({
  ...named,
  version: z.string().max(64),
  markdown: code,
});
const list = (s) =>
  z
    .array(s)
    .max(100)
    .refine(
      (a) => new Set(a.map((v) => v.name)).size === a.length,
      "名称不能重复",
    );
// v1 assets, saved projects and release snapshots used mainPrompt for the
// first text. Do not concatenate both aliases or discard conflicting edits.
function upgradePrompt(value) {
  if (
    !value ||
    typeof value !== "object" ||
    !Object.hasOwn(value, "mainPrompt")
  )
    return value;
  const { mainPrompt, ...rest } = value;
  if (Object.hasOwn(rest, "coreRules") && rest.coreRules !== mainPrompt)
    return value;
  return { ...rest, coreRules: mainPrompt };
}
export const agent = z.preprocess(
  upgradePrompt,
  z.strictObject({
    controls: controls.optional(),
    name: id,
    coreRules: code,
    systemPrompt: code,
    hook: syntax(true),
    model: id,
    contextLimit: z.int().min(1024).max(2000000),
    compactAt: z.int().min(256),
    compress: js,
    sandbox: z.strictObject({
      min: z.int().min(0).max(8),
      max: z.int().min(1).max(20),
    }),
    tools: list(tool),
    workflows: list(workflow),
    skills: list(skill),
    useTools: ids,
    useSkills: ids,
    knowledge: ids,
    subagents: ids,
    permissions: z.strictObject({
      tools: z.boolean(),
      skills: z.boolean(),
      knowledge: z.boolean(),
      subagents: z.boolean(),
      llm: z.boolean(),
      deniedTools: ids,
    }),
    bindings: z
      .array(z.strictObject({ input: id, tool: id, param: id }))
      .max(100),
  }),
);
export const project = z
  .strictObject({
    name: id,
    agents: list(agent).refine((a) => a.length > 0, "工程至少需要一个智能体"),
  })
  .superRefine((p, ctx) => {
    if (Buffer.byteLength(JSON.stringify(p)) > 3 * 1024 * 1024)
      ctx.addIssue({ code: "custom", message: "工程超过 3 MiB" });
    const fail = (message) => ctx.addIssue({ code: "custom", message });
    const edges = new Map();
    for (const a of p.agents) {
      try {
        checkPolicy(a);
      } catch (e) {
        fail(e.message);
      }
      if (a.sandbox.min > a.sandbox.max || a.compactAt > a.contextLimit)
        fail("沙箱下限或压缩阈值越界");
      function check(items, key) {
        if (!items.some((x) => x.name === key))
          fail(`${a.name} 缺少引用 ${key}`);
      }
      a.useTools
        .concat(
          a.permissions.deniedTools,
          a.bindings.map((b) => b.tool),
        )
        .forEach((n) => check(a.tools, n));
      a.useSkills.forEach((n) => check(a.skills, n));
      a.subagents.forEach((n) => check(p.agents, n));
      edges.set(a.name, a.subagents);
      for (const t of a.tools) {
        if (t.kind === "script") {
          if (!t.code?.trim() || t.ref) fail("脚本工具只能设置 JS 脚本");
        } else {
          if (t.code !== undefined) fail("引用工具不能同时设置脚本");
          check(t.kind === "tool" ? a.tools : a.workflows, t.ref);
        }
      }
      function inspect(nodes, depth = 0) {
        if (depth > 12) return fail("工作流嵌套超过 12 层");
        for (const n of nodes) {
          if (n.type === "workflow") check(a.workflows, n.ref);
          if (n.type === "tool") check(a.tools, n.ref);
          if (n.type === "parallel")
            n.refs.forEach((name) => check(a.tools, name));
          if (n.type === "knowledge" && !a.knowledge.includes(n.ref))
            fail("工作流需要先关联知识库 " + n.ref);
          for (const k of ["body", "then", "else"])
            if (n[k]) inspect(n[k], depth + 1);
        }
      }
      a.workflows.forEach((f) => {
        inspect(f.steps);
        try {
          checkPaths(f);
        } catch (e) {
          fail(f.name + " " + e.message);
        }
      });
    }
    const seen = new Set();
    function walk(key, path) {
      if (path.includes(key)) return fail("子智能体循环引用 " + key);
      if (seen.has(key)) return;
      for (const child of edges.get(key) || []) walk(child, [...path, key]);
      seen.add(key);
    }
    for (const k of edges.keys()) walk(k, []);
  });
export const model = z.strictObject({
  name: id,
  baseUrl: z.url({ protocol: /^https?$/ }).refine((value) => {
    const url = URL.parse(value);
    return url && !url.username && !url.password && !url.search && !url.hash;
  }, "请填写不含凭据、查询参数和片段的模型地址"),
  chat: z.string().trim().min(1).max(150),
  embedding: z.string().max(150),
  apiKey: z.string().max(4096).optional(),
});
export const library = z.strictObject({
  name: id,
  model: id,
  items: z
    .array(
      z.strictObject({
        question: z.string().trim().min(1).max(8000),
        answer: z.string().trim().min(1).max(32000),
      }),
    )
    .min(1)
    .max(5000),
});
export const query = z.strictObject({
  query: z.string().min(1).max(16000),
  k: z.int().min(1).max(20).default(3),
});
export const job = z.strictObject({
  sessionId: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,80}$/)
    .optional(),
  revision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  message: z.string().trim().min(1).max(64000),
  params: z.record(id, z.unknown()).default({}),
});

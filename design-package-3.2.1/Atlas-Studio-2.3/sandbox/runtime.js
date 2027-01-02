import { lookupPath } from "./paths.js";
import { isDeepStrictEqual } from "node:util";
import { newQuickJSAsyncWASMModule } from "quickjs-emscripten";
import { stripTypeScriptTypes } from "node:module";

// Each invocation owns a fresh WASM VM. No Node globals, filesystem or network.
export async function execute(code, vars, lookup) {
  const module = await newQuickJSAsyncWASMModule();
  const vm = module.newContext();
  const deadline = Date.now() + 5000;
  vm.runtime.setMemoryLimit(16 * 1024 * 1024);
  vm.runtime.setInterruptHandler(() => Date.now() > deadline);
  try {
    const bridge = vm.newAsyncifiedFunction(
      "search",
      async (name, query, k) => {
        try {
          const value = await lookup(
            vm.getString(name),
            vm.getString(query),
            vm.getNumber(k),
          );
          return vm.newString(JSON.stringify(value));
        } catch (error) {
          return { error: vm.newError(error.message) };
        }
      },
    );
    vm.setProp(vm.global, "_search", bridge);
    bridge.dispose();
    const source = `"use strict";(function(){
 const {input,event,index,tool}=JSON.parse(${JSON.stringify(JSON.stringify(vars))})
 const knowledge=(name,query,k=3)=>JSON.parse(_search(String(name),String(query),Number(k)))
 const result=(function(){${code}
 })()
 if(result instanceof Promise)throw Error('使用同步脚本调用 knowledge()')
 return JSON.stringify(result ?? null)
 })()`;
    const result = vm.unwrapResult(await vm.evalCodeAsync(source));
    try {
      return JSON.parse(vm.getString(result));
    } finally {
      result.dispose();
    }
  } finally {
    vm.dispose();
  }
}
export function runtime(agent, params, rpc, trace) {
  const perm = agent.permissions;
  let budget = agent.controls?.maxSteps ?? 200;
  const tick = () => {
    if (--budget < 0) throw Error("超过工作流步数上限");
  };
  const lookup = (name, query, k = 3) => {
    tick();
    if (!perm.knowledge || !agent.knowledge.includes(name))
      throw Error("未授权知识库 " + name);
    trace("knowledge", name);
    return rpc("knowledge", { name, query, k });
  };
  const script = (code, input, extra = {}) =>
    execute(code, { input, ...extra }, lookup);
  const hookCode = agent.hook.trim()
    ? stripTypeScriptTypes("function hook(){" + agent.hook + "\n}")
        .replace(/^function hook\(\)\s*\{/, "")
        .slice(0, -1)
    : "";
  async function hook(event, input, tool) {
    if (!hookCode) return input;
    trace("hook", event);
    return script(hookCode, input, { event, tool });
  }
  function enter(path, key) {
    tick();
    if (path.includes(key) || path.length >= 16)
      throw Error("循环调用或嵌套过深 " + [...path, key].join(" → "));
    trace(...key.split(":"));
    return [...path, key];
  }
  async function tool(name, input, path = [], frozen) {
    if (
      !perm.tools ||
      perm.deniedTools.includes(name) ||
      (!path.length && !agent.useTools.includes(name))
    )
      throw Error("未授权工具 " + name);
    const def = agent.tools.find((t) => t.name === name);
    const next = enter(path, "tool:" + name);
    for (const b of agent.bindings)
      if (b.tool === name && Object.hasOwn(params, b.input)) {
        input = {
          ...(typeof input === "object" ? input : { query: input }),
          [b.param]: params[b.input],
        };
      }
    input = await hook("beforeTool", input, name);
    if (frozen && !isDeepStrictEqual(input, frozen))
      throw Error("Hook 不可替换原问或计划");
    const output = await (def.kind === "script"
      ? script(def.code, input)
      : def.kind === "tool"
        ? tool(def.ref, input, next)
        : flow(def.ref, input, next));
    const final = await hook("afterTool", output, name);
    if (frozen && !isDeepStrictEqual(final, output))
      throw Error("Hook 不可替换已核验终态");
    return final;
  }
  async function flow(name, input, path) {
    const def = agent.workflows.find((f) => f.name === name);
    const outputs = new Map([["start", structuredClone(input)]]);
    const result = await steps(
      def.steps,
      input,
      enter(path, "workflow:" + name),
      0,
      new Map(),
      outputs,
    );
    return def.outputPath ? lookupPath(outputs, def.outputPath) : result;
  }
  async function steps(nodes, input, path, index, scratch, outputs) {
    for (const node of nodes) {
      tick();
      trace("node", node.type);
      if (node.inputPath) input = lookupPath(outputs, node.inputPath);
      if (node.inputs)
        input = Object.fromEntries(
          Object.entries(node.inputs).map(([k, p]) => [
            k,
            lookupPath(outputs, p),
          ]),
        );
      if (node.nodeId) trace("nodeId", node.nodeId);
      switch (node.type) {
        case "business":
          input = await rpc("read", {});
          break;
        case "checkpoint":
          trace("checkpoint", node.key);
          break;
        case "save":
          if (!scratch.has(node.key) && scratch.size >= 16)
            throw Error("临时变量超限");
          if (Buffer.byteLength(JSON.stringify(input)) > 65536)
            throw Error("临时变量过大");
          scratch.set(node.key, structuredClone(input));
          break;
        case "load":
          if (!scratch.has(node.key)) throw Error("临时变量未设置 " + node.key);
          input = structuredClone(scratch.get(node.key));
          break;
        case "assert":
          if ((await script(node.condition, input, { index })) !== true)
            throw Error("断言失败 " + node.reason);
          break;
        case "parallel": {
          if (path.includes("parallel")) throw Error("不支持嵌套并行");
          const values = await Promise.all(
            node.refs.map((name) =>
              tool(name, structuredClone(input), [...path, "parallel"]),
            ),
          );
          input = Object.fromEntries(
            node.refs.map((name, i) => [name, values[i]]),
          );
          break;
        }
        case "script":
          input = await script(node.code, input, { index });
          break;
        case "tool":
          input = await tool(node.ref, input, path);
          break;
        case "workflow":
          input = await flow(node.ref, input, path);
          break;
        case "knowledge":
          input = await lookup(node.ref, String(input?.query ?? input));
          break;
        case "llm":
          if (!perm.llm) throw Error("工作流 LLM 已禁用");
          input = (
            await rpc("chat", {
              messages: [
                { role: "system", content: node.prompt },
                { role: "user", content: JSON.stringify(input) },
              ],
            })
          ).content;
          break;
        case "branch":
          input = await steps(
            (await script(node.condition, input, { index }))
              ? node.then
              : node.else,
            input,
            path,
            index,
            scratch,
            new Map(outputs),
          );
          break;
        case "loop":
          for (let i = 0; i < node.times; i++)
            input = await steps(
              node.body,
              input,
              path,
              i,
              scratch,
              new Map(outputs),
            );
          break;
        default:
          throw Error("未知节点");
      }
      if (node.nodeId) {
        if (
          outputs.size > 128 ||
          Buffer.byteLength(JSON.stringify(input)) > 131072
        )
          throw Error("节点结果超限");
        outputs.set(node.nodeId, structuredClone(input));
      }
    }
    return input;
  }
  async function compact(input, force = false) {
    if (force || input.length >= agent.compactAt) {
      trace("compact", String(input.length));
      input = String(await script(agent.compress, input));
    }
    if (input.length > agent.contextLimit)
      throw Error("压缩后仍超过上下文上限");
    return input;
  }
  return { tool, hook, compact, lookup };
}

import { compileFunction, runInNewContext } from "node:vm";
import { stripTypeScriptTypes } from "node:module";

export function createRunner(agent) {
  const toolMap = new Map(agent.tools.map((tool) => [tool.name, tool]));
  const workflowMap = new Map(
    agent.workflows.map((flow) => [flow.name, flow]),
  );
  const compiled = new Map();

  function compile(body, params = ["input"]) {
    if (typeof body !== "string") throw Error("脚本代码必须是字符串");
    const key = params.join(",") + "\u0000" + body;
    if (!compiled.has(key)) compiled.set(key, compileFunction(body, params));
    return compiled.get(key);
  }

  function compileHook() {
    if (!hookCache) {
      const ts = agent.hook || "return input";
      const js =
        stripTypeScriptTypes(
          "function __atlas_hook(event, input, tool) {\n" + ts + "\n}",
        ) + "\n__atlas_hook;";
      hookCache = runInNewContext(js, {});
    }
    return hookCache;
  }
  let hookCache = null;

  function isPublic(name) {
    return (agent.useTools || []).includes(name);
  }

  function callTool(name, input, internal = false) {
    const tool = toolMap.get(name);
    if (!tool) throw Error("未知工具 " + name);
    if (!internal && !isPublic(name))
      throw Error("工具未对主 Agent 开放: " + name);
    if (tool.kind === "script") return compile(tool.code)(input);
    if (tool.kind === "workflow") return runWorkflow(tool.ref, input);
    if (tool.kind === "tool") return callTool(tool.ref, input, true);
    throw Error("不支持的工具体 " + tool.kind);
  }

  function runWorkflow(name, input) {
    const flow = workflowMap.get(name);
    if (!flow) throw Error("未知工作流 " + name);
    return runSteps(flow.steps, input);
  }

  function runSteps(steps, input) {
    let current = input;
    for (const step of steps || []) current = runStep(step, current);
    return current;
  }

  function runStep(step, input) {
    if (!step || typeof step !== "object") throw Error("步骤无效");
    switch (step.type) {
      case "script":
        return compile(step.code)(input);
      case "tool":
        return callTool(step.ref, input, true);
      case "workflow":
        return runWorkflow(step.ref, input);
      case "branch": {
        const ok = !!compile(step.condition)(input);
        return runSteps(ok ? step.then : step.else, input);
      }
      case "loop": {
        let current = input;
        const times = Math.max(0, Math.floor(step.times || 0));
        for (let i = 0; i < times; i++) current = runSteps(step.body, current);
        return current;
      }
      default:
        throw Error("当前本地运行器不支持的步骤类型 " + step.type);
    }
  }

  function hook(event, input, tool) {
    return compileHook()(event, input, tool);
  }

  return {
    agent,
    toolNames: [...toolMap.keys()],
    publicTools: [...(agent.useTools || [])],
    callTool,
    runWorkflow,
    runSteps,
    hook,
    compile,
  };
}

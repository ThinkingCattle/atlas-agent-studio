import { createGuard, proposal, argumentsFor } from "./guard.js";
import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdir, writeFile } from "node:fs/promises";
import { runtime } from "./runtime.js";
const send = (obj) => process.stdout.write(JSON.stringify(obj) + "\n");
const pending = new Map();
let seq = 0;
const trace = (type, name) => send({ trace: { type, name } });
function request(agent, op, args) {
  return new Promise((resolve, reject) => {
    const id = ++seq;
    pending.set(id, { resolve, reject });
    send({ id, agent, op, args });
  });
}

function stream(res, message) {
  const { content, tool_calls } = message;
  const calls = tool_calls?.map((c, index) => ({ ...c, index }));
  res.writeHead(200, { "Content-Type": "text/event-stream" });
  const chunk = (delta, finish_reason = null) =>
    res.write(
      "data: " +
        JSON.stringify({
          id: "chatcmpl-atlas",
          object: "chat.completion.chunk",
          created: Math.floor(Date.now() / 1000),
          model: "business",
          choices: [{ index: 0, delta, finish_reason }],
        }) +
        "\n\n",
    );
  chunk({
    role: "assistant",
    ...(calls?.length ? { tool_calls: calls } : { content: content || "" }),
  });
  chunk({}, calls?.length ? "tool_calls" : "stop");
  res.end("data: [DONE]\n\n");
}
let sessions = 0;
async function run(job, name, message, depth = 0) {
  if (depth > 4 || ++sessions > 8) throw Error("超过子智能体调用上限");
  const cwd = "/tmp/session-" + sessions;
  const agent = job.agents.find((a) => a.name === name);
  const rpc = (op, args) => request(name, op, args);
  const rt = runtime(agent, job.params, rpc, trace);
  const enabled = agent.permissions;
  const card = depth === 0 ? job.card : null;
  const guard = card ? createGuard(card, message, rt, trace) : null;
  if (process.env.ATLAS_QUICKJS === "1") {
    if (agent.model !== "demo" || !job.local)
      throw Error("本地轻量模式仅允许 demo 模型");
    const q = await rt.compact(String(await rt.hook("beforeRun", message)));
    if (card && q !== message) throw Error("原问已改变");
    let v;
    if (guard) v = await guard.call(card.tool, proposal(card, message));
    else {
      const t = agent.tools.find(
        (t) =>
          enabled.tools &&
          agent.useTools.includes(t.name) &&
          !enabled.deniedTools.includes(t.name),
      );
      if (!t) throw Error("本地模式需要启用至少一个直接工具");
      v = await rt.tool(t.name, { query: q });
    }
    const done = await rt.hook("afterRun", v);
    return guard ? guard.result() : done;
  }
  const tools = [],
    actions = new Map();
  function add(name, description, action) {
    tools.push({
      name,
      description,
      inputSchema: card
        ? argumentsFor(card, name.slice(5))
        : {
            type: "object",
            required: ["query"],
            properties: {
              query: { type: "string", description: "用户问题或任务" },
              data: { type: "string", description: "可选的 JSON 对象参数" },
            },
          },
    });
    actions.set(name, action);
  }
  if (enabled.tools)
    for (const t of agent.tools)
      if (
        agent.useTools.includes(t.name) &&
        !enabled.deniedTools.includes(t.name)
      )
        add("tool_" + t.name, t.description, (args) =>
          guard ? guard.call(t.name, args) : rt.tool(t.name, args),
        );
  if (enabled.knowledge && !card)
    for (const key of agent.knowledge)
      add("kb_" + key, "检索知识库 " + key, (args) =>
        rt.lookup(key, args.query),
      );
  if (enabled.subagents)
    for (const child of agent.subagents)
      add(
        "agent_" + child,
        job.agents.find((a) => a.name === child).mainPrompt,
        (args) => run(job, child, args.query, depth + 1),
      );
  const allowed = new Set(tools.map((t) => "atlas_" + t.name));
  let fatal;
  const server = createServer(async (req, res) => {
    const json = (data) => {
      res.setHeader("Content-Type", "application/json");
      res.end(JSON.stringify(data));
    };
    try {
      let raw = "";
      for await (const part of req) {
        raw += part;
        if (raw.length > 4000000) throw Error("模型请求过大");
      }
      const body = JSON.parse(raw || "{}");
      if (req.url === "/tools/list") return json({ tools });
      if (req.url === "/tools/call") {
        const action = actions.get(body.name);
        if (!action) throw Error("未授权操作");
        const { query, data } = body.arguments;
        const value = await action(
          card
            ? body.arguments
            : {
                ...(data ? JSON.parse(data) : {}),
                query,
              },
        );
        return json({
          content: [
            {
              type: "text",
              text:
                card && value?.status !== "CATALOG"
                  ? JSON.stringify({ status: value.status })
                  : typeof value === "string"
                    ? value
                    : JSON.stringify(value),
            },
          ],
        });
      }
      if (req.url !== "/v1/chat/completions")
        throw Error("未知请求 " + req.url);
      const { messages } = body;
      const filtered = (body.tools || []).filter((t) =>
        allowed.has(t.function.name),
      );
      const turn = messages.findLast((m) => m.role === "user");
      const auxiliary = messages.some(
        (m) =>
          m.role === "system" &&
          /title generator|generating a title/i.test(JSON.stringify(m.content)),
      );
      if (fatal) throw fatal;
      let answer;
      if (auxiliary) answer = { content: "Atlas" };
      else {
        trace("opencode", name);
        const size = () =>
          messages.reduce((total, m) => total + JSON.stringify(m).length, 0);
        if (!card && size() >= agent.compactAt) {
          for (const m of messages)
            if (
              (m.role === "tool" || m === turn) &&
              typeof m.content === "string"
            )
              m.content = await rt.compact(m.content, true);
        }
        if (size() > agent.contextLimit)
          throw Error("消息总长度超过上下文上限");
        answer = await rpc("chat", { messages, tools: filtered });
      }
      if (body.stream) return stream(res, answer);
      return json({
        id: "chatcmpl-atlas",
        model: "business",
        created: 1,
        choices: [
          {
            index: 0,
            message: { role: "assistant", ...answer },
            finish_reason: "stop",
          },
        ],
      });
    } catch (e) {
      fatal = e;
      res.statusCode = 400;
      json({ error: { message: e.message } });
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const url = "http://127.0.0.1:" + server.address().port;
    const skills = agent.skills
      .filter((s) => enabled.skills && agent.useSkills.includes(s.name))
      .map((s) => "## " + s.name + "\n" + s.markdown);
    const system = [agent.systemPrompt, agent.mainPrompt, ...skills].join(
      "\n\n",
    );
    const config = {
      model: "atlas/business",
      small_model: "atlas/business",
      share: "disabled",
      snapshot: false,
      autoupdate: false,
      provider: {
        atlas: {
          npm: "@ai-sdk/openai-compatible",
          name: "Atlas",
          options: { baseURL: url + "/v1", apiKey: "local" },
          models: {
            business: {
              name: "Business",
              tool_call: true,
              limit: { context: agent.contextLimit, output: 4096 },
            },
          },
        },
      },
      permission: { "*": "deny", "atlas_*": "allow" },
      compaction: { auto: false, prune: false },
      mcp: tools.length
        ? {
            atlas: {
              type: "local",
              command: ["node", "/opt/atlas/mcp.js", url],
            },
          }
        : {},
    };
    await mkdir(cwd);
    await writeFile(cwd + "/AGENTS.md", system);
    await writeFile(cwd + "/opencode.json", JSON.stringify(config));
    const input = await rt.compact(String(await rt.hook("beforeRun", message)));
    if (card && input !== message) throw Error("原问已改变");
    const pendingRun = promisify(execFile)(
      "/opt/atlas/node_modules/opencode-linux-x64/bin/opencode",
      ["run", "--format", "json", "--model", "atlas/business", "--", input],
      {
        cwd,
        timeout: 90000,
        maxBuffer: 4000000,
        env: { ...process.env, HOME: cwd + "/home" },
      },
    );
    pendingRun.child.stdin.end();
    const { stdout, stderr } = await pendingRun;
    if (fatal) throw fatal;
    const events = stdout
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((s) => JSON.parse(s));
    const error = events.find((e) => e.type === "error");
    if (error) throw Error(JSON.stringify(error.error));
    const result = events
      .filter((e) => e.type === "text")
      .map((e) => e.part.text)
      .join("\n");
    if (!result) throw Error(stderr.slice(-800) || "OpenCode 没有返回文本");
    const final = await rt.hook("afterRun", result);
    return guard ? guard.result() : final;
  } catch (e) {
    throw fatal || e;
  } finally {
    server.close();
  }
}

const lines = createInterface({ input: process.stdin });
let started = false;
lines.on("line", (line) => {
  const msg = JSON.parse(line);
  if (msg.job && !started) {
    started = true;
    run(msg.job, msg.job.agent, msg.job.message)
      .then(
        (value) => send({ done: true, value }),
        (error) => send({ done: true, error: error.message.slice(0, 1500) }),
      )
      .finally(() => lines.close());
  } else if (pending.has(msg.id)) {
    const { resolve, reject } = pending.get(msg.id);
    pending.delete(msg.id);
    if (msg.error) reject(Error(msg.error));
    else resolve(msg.value);
  }
});
send({ ready: true });

import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { zipSync, unzipSync, strToU8 } from "fflate";
import { project } from "../src/schema.js";
import { pack, unpack } from "../src/archive.js";
import { sample, newAgent, policy } from "../src/example.js";
import { chat, demo, search, indexLibrary, bridge } from "../src/providers.js";
import { runtime, execute } from "../sandbox/runtime.js";

const fixture = () => structuredClone(sample);
const rt = (a, rpc = () => {}, params = {}) =>
  runtime(a, params, rpc, () => {});
test("multi-agent archive round trip preserves manifest, indirect assets, SVG and JS", () => {
  const p = fixture();
  p.agents.push(newAgent("assistant"));
  p.agents[0].subagents.push("assistant");
  const zip = pack(p);
  const files = unzipSync(zip);
  assert.ok(files["Atlas/resource/Atlas-Agent.svg"]);
  assert.ok(files["Atlas/agents/Atlas-Agent/TOOL/RunScript/format.js"]);
  assert.ok(
    files["Atlas/agents/Atlas-Agent/WORKFLOW/RunScript/support-flow-1.js"],
  );
  assert.deepEqual(unpack(zip), p);
});
test("malicious archive paths and Python files rejected", () => {
  for (const extra of [
    "../escape",
    "/absolute",
    "Atlas/tool.py",
    "Atlas/payload.ts",
    "a\\b",
  ]) {
    const files = unzipSync(pack(sample));
    files[extra] = strToU8("data");
    assert.throws(() => unpack(zipSync(files)));
  }
});
test("rejects direct workflows, unknown references, Python syntax and invalid pools", () => {
  for (const modify of [
    (a) => (a.useWorkflows = ["support-flow"]),
    (a) => (a.useTools = ["absent"]),
    (a) => (a.tools[1].code = "def f(x):\n return x"),
    (a) => (a.sandbox.min = 3),
    (a) => (a.subagents = [a.name]),
    (a) => (a.workflows[0].steps = [{ type: "python" }]),
  ]) {
    const p = fixture();
    modify(p.agents[0]);
    assert.equal(project.safeParse(p).success, false);
  }
});
test("permissions apply to both direct and indirect invocations", async () => {
  const a = fixture().agents[0];
  a.hook = "";
  await assert.rejects(rt(a).tool("format", []), /未授权/);
  a.permissions.deniedTools = ["format"];
  await assert.rejects(
    rt(a, () => []).tool("support", { query: "x" }),
    /未授权工具/,
  );
  a.permissions.knowledge = false;
  await assert.rejects(rt(a).tool("support", { query: "x" }), /未授权知识库/);
  const rpc = bridge([a], { models: [], libraries: [] });
  await assert.rejects(
    rpc({ agent: a.name, op: "knowledge", args: { name: "policy" } }),
    /未获授权/,
  );
});
test("nested loop, branch, subflow, LLM and tool chain with input bindings", async () => {
  const p = fixture(),
    a = p.agents[0];
  a.hook = "";
  a.bindings = [{ input: "n", tool: "support", param: "x" }];
  a.workflows[0].steps = [
    { type: "script", code: "return input.x;" },
    {
      type: "loop",
      times: 3,
      body: [{ type: "script", code: "return input+index" }],
    },
    {
      type: "branch",
      condition: "return input===5",
      then: [{ type: "workflow", ref: "child" }],
      else: [],
    },
  ];
  a.workflows.push({
    name: "child",
    description: "",
    steps: [
      { type: "llm", prompt: "translate" },
      { type: "tool", ref: "alias" },
    ],
  });
  a.tools.push({ name: "alias", description: "", kind: "tool", ref: "format" });
  a.tools[1].code = "return input.toUpperCase()";
  assert.deepEqual(unpack(pack(p)), p);
  const rpc = (op, args) => ({ content: op + args.messages[1].content });
  assert.equal(await rt(a, rpc, { n: 2 }).tool("support", {}), "CHAT5");
  a.permissions.llm = false;
  await assert.rejects(rt(a, rpc, { n: 2 }).tool("support", {}), /LLM 已禁用/);
});
test("script VM hides host globals, provides knowledge API and handles thrown errors", async () => {
  assert.deepEqual(
    await execute(
      'return [typeof process,typeof fetch,typeof require,knowledge("kb","q",1)]',
      {},
      async (...args) => args,
    ),
    ["undefined", "undefined", "undefined", ["kb", "q", 1]],
  );
  await assert.rejects(
    execute('return knowledge("no","q")', {}, () => {
      throw Error("denied");
    }),
    /denied/,
  );
});
test("TS hook, JS compaction and recursive call guard", async () => {
  const a = fixture().agents[0];
  a.hook = 'const suffix: string = "!";return input + suffix;';
  assert.equal(await rt(a).hook("afterRun", "ok"), "ok!");
  a.hook = "";
  assert.equal((await rt(a).compact("a".repeat(25000))).length, 12000);
  a.workflows[0].steps = [{ type: "tool", ref: "support" }];
  await assert.rejects(rt(a).tool("support", {}), /循环/);
});
test("cosine retrieval, source isolation and changed embedding model", async () => {
  const kb = await indexLibrary(policy, demo);
  const [best] = await search(kb, demo, { query: "如何申请退货？", k: 1 });
  assert.equal(best.answer, policy.items[0].answer);
  assert.ok(best.score > 0.999);
  await assert.rejects(
    search(kb, { ...demo, embedding: "other" }, { query: "test" }),
    /重新保存/,
  );
});
test("OpenAI compatible chat + embeddings, auth and indexed order", async (t) => {
  const calls = [];
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    const body = JSON.parse(raw);
    calls.push([req.url, req.headers.authorization, body.model]);
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify(
        body.input
          ? {
              data: body.input
                .map((q, index) => ({
                  index,
                  embedding: q.includes("退货") ? [1, 0] : [0, 1],
                }))
                .reverse(),
            }
          : {
              choices: [
                { message: { role: "assistant", content: "response" } },
              ],
            },
      ),
    );
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const m = {
    name: "stub",
    baseUrl: "http://127.0.0.1:" + server.address().port + "/v1",
    apiKey: "test-placeholder",
    chat: "chat",
    embedding: "embed",
  };
  const kb = await indexLibrary(policy, m);
  assert.equal(
    (await search(kb, m, { query: "退货" }))[0].question,
    policy.items[0].question,
  );
  assert.equal((await chat(m, { messages: [] })).content, "response");
  assert.deepEqual(
    calls.map((c) => c[0]),
    ["/v1/embeddings", "/v1/embeddings", "/v1/chat/completions"],
  );
  assert.ok(calls.every((c) => c[1] === "Bearer test-placeholder"));
});

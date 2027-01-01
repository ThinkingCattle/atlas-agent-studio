import test from "node:test";
import assert from "node:assert/strict";
import { Pool } from "../src/pool.js";
import { sample, policy, newAgent } from "../src/example.js";
import { bridge, demo, indexLibrary } from "../src/providers.js";
import { unpack, pack } from "../src/archive.js";

test("OpenCode → MCP → JS → vector search → indirect tool in clean Docker", async (t) => {
  const p = unpack(pack(sample));
  const pool = new Pool();
  t.after(() => pool.close());
  pool.configure({ min: 1, max: 1 });
  const events = [];
  const rpc = bridge(p.agents, {
    models: [demo],
    libraries: [await indexLibrary(policy, demo)],
  });
  const job = {
    ...p,
    agent: p.agents[0].name,
    params: {},
    message: "如何申请退货？",
  };
  const requests = [];
  const run = pool.run(
    job,
    (m) => {
      requests.push(m);
      return rpc(m);
    },
    (e) => events.push(e),
  );
  await assert.rejects(
    pool.run(job, rpc, () => {}),
    /满载/,
  );
  pool.configure({ min: 0, max: 1 });
  const value = await run;
  assert.match(value, /7 天/);
  const request = requests.find((m) => m.op === "chat");
  for (const { args } of requests.filter((m) => m.op === "chat")) {
    const systems = args.messages.filter((m) => m.role === "system");
    assert.deepEqual(systems, [
      {
        role: "system",
        content: job.agents[0].coreRules + "\n\n" + job.agents[0].systemPrompt,
      },
    ]);
    assert.match(
      JSON.parse(args.messages[1].content).atlasContext.skills[0].markdown,
      /服务规范/,
    );
  }
  assert.deepEqual(request.args.tools.map((t) => t.function.name).sort(), [
    "atlas_kb_policy",
    "atlas_tool_support",
  ]);
  assert.deepEqual(
    events.filter((e) => e.type === "tool").map((e) => e.name),
    ["support", "format"],
  );
  assert.equal(events.at(-1).name, "afterRun");
});
test("delegation runs a separate OpenCode session with child hook", async (t) => {
  const pool = new Pool();
  t.after(() => pool.close());
  const parent = newAgent("parent"),
    child = newAgent("child");
  parent.subagents = ["child"];
  parent.coreRules = "parent only";
  child.coreRules = "child only";
  child.systemPrompt = "child system";
  child.hook = 'return event==="afterRun" ? "child-output" : input;';
  const agents = [parent, child],
    trace = [];
  const requests = [];
  const delegate = bridge(agents, { models: [demo], libraries: [] });
  const value = await pool.run(
    { agents, agent: "parent", params: {}, message: "delegate me" },
    (m) => {
      requests.push(m);
      return delegate(m);
    },
    (e) => trace.push(e),
  );
  assert.match(value, /child-output/);
  const childMessages = requests.find(
    (m) => m.agent === "child" && m.op === "chat",
  ).args.messages;
  assert.deepEqual(childMessages[0], {
    role: "system",
    content: "child only\n\nchild system",
  });
  assert.ok(
    !JSON.stringify(requests.filter((m) => m.agent === "parent")).includes(
      "child only",
    ),
  );
  assert.ok(trace.some((e) => e.type === "opencode" && e.name === "child"));
});
import { lab } from "../src/demos.js";
import { choose } from "../src/contracts.js";
test("v2 Docker OpenCode guards exact two-goal proposal and returns the actual receipt", async (t) => {
  const p = new Pool();
  t.after(() => p.close());
  const message = lab.agents[0].controls.cards.find((c) => c.goals.length)
    .phrases[0];
  const { agent, card } = choose(lab.agents[0], message, "finance");
  agent.hook =
    'if(event==="afterRun"&&input.status!=="COMPLETE")throw Error("missing structured receipt"); return input;';
  const agents = [agent],
    events = [];
  const rpc = bridge(agents, { models: [demo], libraries: [] }, { card });
  const messages = [];
  const result = await p.run(
    { agents, card, message, params: {}, agent: agent.name },
    (m) => {
      if (m.op === "chat") messages.push(m.args.messages);
      return rpc(m);
    },
    (e) => events.push(e),
  );
  assert.ok(messages.length > 0);
  for (const history of messages) {
    assert.deepEqual(
      history.filter((m) => m.role === "system"),
      [
        {
          role: "system",
          content:
            lab.agents[0].coreRules + "\n\n" + lab.agents[0].systemPrompt,
        },
      ],
    );
    assert.equal(
      JSON.parse(history[1].content).atlasContext.capability.id,
      card.id,
    );
  }
  assert.equal(result.status, "COMPLETE");
  assert.equal(result.items[0].amount, "215.77");
  assert.equal(result.items[1].count, 2);
  assert.equal(events.filter((e) => e.name === "readPeriod").length, 1);
});

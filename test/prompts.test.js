import test from "node:test";
import assert from "node:assert/strict";
import { unzipSync, zipSync, strToU8, strFromU8 } from "fflate";
import { agentMessages, buildSystemPrompt } from "../sandbox/prompt.js";
import { pack, unpack } from "../src/archive.js";
import { bridge, demo } from "../src/providers.js";
import { sample } from "../src/example.js";
import { project } from "../src/schema.js";

test("core rules precede system instructions, empty sections add no separator", () => {
  assert.equal(
    buildSystemPrompt({
      coreRules: "第一行\n  第二行",
      systemPrompt: "身份与风格",
    }),
    "第一行\n  第二行\n\n身份与风格",
  );
  for (const [coreRules, systemPrompt, result] of [
    ["", "A", "A"],
    ["B", "  ", "B"],
    ["", "", ""],
  ])
    assert.equal(buildSystemPrompt({ coreRules, systemPrompt }), result);
});
test("legacy archives and snapshots load into two editable fields, exported archives keep them separate", () => {
  const file = "Atlas/agents/Atlas-Agent/AGENT/pesesionzation.json";
  const files = unzipSync(pack(sample));
  const { coreRules, ...config } = JSON.parse(strFromU8(files[file]));
  files[file] = strToU8(
    JSON.stringify({
      ...config,
      mainPrompt: coreRules,
      systemPrompt: "old display copy",
    }),
  );
  const data = unpack(zipSync(files));
  assert.deepEqual(data, sample);
  const migrated = JSON.parse(strFromU8(unzipSync(pack(data))[file]));
  assert.equal(migrated.coreRules, coreRules);
  assert.equal(migrated.systemPrompt, sample.agents[0].systemPrompt);
  assert.ok(!Object.hasOwn(migrated, "mainPrompt"));
  const old = structuredClone(sample);
  old.agents[0].mainPrompt = coreRules;
  delete old.agents[0].coreRules;
  assert.deepEqual(project.parse(old), sample);
  old.agents[0].coreRules = "divergent";
  assert.equal(project.safeParse(old).success, false);
});
test("one system role per inference, no duplicated wrapper, extra resources or changed user question", () => {
  const a = structuredClone(sample.agents[0]);
  const question = { role: "user", content: "原问" };
  const tool = { role: "tool", content: "答案" };
  const prior = [
    { role: "system", content: "OpenCode " + a.systemPrompt },
    { role: "developer", content: "wrapper" },
    question,
    tool,
  ];
  a.permissions.skills = false;
  assert.deepEqual(agentMessages(a, null, prior), [
    { role: "system", content: a.coreRules + "\n\n" + a.systemPrompt },
    question,
    tool,
  ]);
  assert.equal(prior.length, 4);
});

test("provider rejects stale or duplicated system text before sending an Agent request", async () => {
  const [a] = sample.agents;
  const rpc = bridge([a], { models: [demo], libraries: [] });
  const system = { role: "system", content: buildSystemPrompt(a) };
  const question = { role: "user", content: "原问" };
  const send = (messages) =>
    rpc({ agent: a.name, op: "chat", args: { messages, tools: [] } });
  await assert.rejects(
    send([{ role: "system", content: a.systemPrompt }, question]),
    /SystemPrompt/,
  );
  await assert.rejects(send([system, system, question]), /SystemPrompt/);
  assert.match((await send([system, question])).content, /原问/);
  const node = await rpc({
    agent: a.name,
    op: "chat",
    args: { messages: [{ role: "system", content: "工作流节点" }, question] },
  });
  assert.match(node.content, /原问/);
});

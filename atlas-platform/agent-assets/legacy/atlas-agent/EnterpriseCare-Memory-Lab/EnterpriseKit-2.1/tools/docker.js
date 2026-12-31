import { Tokenizer } from "@huggingface/tokenizers";
import { createHash } from "node:crypto";
import { reference } from "../src/execute.js";
import { fixture } from "../data/demo.js";
import { render } from "../src/ledger.js";
import { Pool } from "../studio/pool.js";
import { bridge, demo } from "../studio/providers.js";
import { readFileSync, writeFileSync } from "node:fs";
import { unpack } from "../studio/archive.js";
import assert from "node:assert/strict";
const path = process.env.QWEN_TOKENIZER;
const tokenizer = path
  ? new Tokenizer(
      JSON.parse(readFileSync(path)),
      JSON.parse(readFileSync(process.env.QWEN_CONFIG)),
    )
  : null;
const tokens = (s) =>
  tokenizer?.encode(s, { add_special_tokens: false }).ids.length;
const tokenizerSha256 = path
  ? createHash("sha256").update(readFileSync(path)).digest("hex")
  : null;
const project = unpack(
  readFileSync(process.argv[2] || "output/AtlasEnterprise.zip"),
);
const pool = new Pool();
pool.configure({ min: 0, max: 1 });
const rows = [];
try {
  for (const [message, match] of [
    ["集团2026-11账单", "215.77"],
    ["集团2026-10与2026-11对账", "后期减前期 25.77"],
    ["集团2026-09账单", "PARTIAL"],
    ["付款是否核销", "UNAVAILABLE"],
  ]) {
    const rpc = bridge(project.agents, { models: [demo], libraries: [] });
    const traces = [],
      turns = [];
    const start = performance.now();
    const reply = await pool.run(
      { ...project, agent: "EnterpriseCare", message, params: {} },
      (req) => {
        if (req.op === "chat")
          turns.push({
            characters: JSON.stringify(req.args).length,
            request: JSON.stringify(req.args),
          });
        return rpc(req).then((r) => {
          turns.at(-1).response = JSON.stringify(r);
          return r;
        });
      },
      (e) => traces.push(e),
    );
    console.log(reply);
    assert.ok(reply.includes(match));
    assert.equal(reply, render(reference(message, fixture())));
    assert.ok(
      traces.some((e) => e.type === "tool" && e.name === "enterpriseCare"),
    );
    const elapsedMs = Math.round(performance.now() - start);
    for (const t of turns) {
      t.inputProxy = tokens(t.request);
      t.outputProxy = tokens(t.response);
      delete t.request;
      delete t.response;
    }
    rows.push({
      message,
      elapsedMs,
      turns,
      reply,
      workflows: traces.filter((e) => e.type === "workflow").map((e) => e.name),
    });
  }
  writeFileSync(
    "output/docker.json",
    JSON.stringify(
      { model: "demo", paidTokens: 0, tokenizerSha256, rows },
      null,
      2,
    ),
  );
} finally {
  pool.close();
}

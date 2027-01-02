#!/usr/bin/env node
// 将 ontology-test-suite 的 581 条可执行用例暴露为 HTTP 被测服务，供 agent-eval 批量接入。
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { renderSentence } from "./sentence.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8005;
const HOST = process.env.HOST || "127.0.0.1";
// 默认使用仓库内 581 条本体用例套件、本体 zip 与中文实体名表；均可用环境变量覆盖。
const SUITE_ROOT =
  process.env.ONTOLOGY_SUITE_ROOT ||
  resolve(HERE, "../../test-suite/ontology-test-suite");
const ONTOLOGY_ZIP =
  process.env.ONTOLOGY_ZIP ||
  resolve(HERE, "../../agent-assets/source-zips/telecom_billing_ontology_neo4j.zip");
const ZH_PATH =
  process.env.ZH_PATH ||
  resolve(HERE, "../../optimizer/atlas-optimizer-1.0/source/zh.txt");
// 引擎实际位置与套件 util.mjs 中按旧目录布局推导的 ENGINE_PATH 不同；
// 这里直接加载仓库内真实 engine.mjs，避免修改 test-suite，并保持与 runner.engineAnswer 完全相同的四步调用。
const ENGINE_ROOT =
  process.env.ONTOLOGY_ENGINE_ROOT ||
  resolve(HERE, "../../optimizer/atlas-optimizer-1.0");
const suiteModule = (name) =>
  import(pathToFileURL(join(SUITE_ROOT, "src", name)).href);
const { loadOntology } = await suiteModule("ontology.mjs");
const { buildAllFixtures } = await suiteModule("fixtures.mjs");
const { normalizeResult } = await suiteModule("reference.mjs");
const engine = await import(
  pathToFileURL(join(ENGINE_ROOT, "engine.mjs")).href
);
function engineAnswer(onto, snapshot, query, mode, learned = {}) {
  const guarded = engine.guard({ query }, mode);
  const prepared = engine.plan(guarded, onto.schema, learned, engine.defaults);
  return engine.verify(engine.lookup(prepared, snapshot));
}

const onto = loadOntology({ zipPath: ONTOLOGY_ZIP, zhPath: ZH_PATH });
const { fixtures } = buildAllFixtures(onto);
const fixtureNames = Object.keys(fixtures).sort();
const modes = ["query", "catalog", "verify"];

function send(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}
async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 100000) throw Error("body too large");
  }
  return JSON.parse(raw || "{}");
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
    if (req.method === "GET" && url.pathname === "/health") {
      return send(res, 200, { status: "ok", service: "ontology-eval-adapter", entities: onto.entities.size, relations: onto.relations.size, fixtures: fixtureNames });
    }
    if (req.method === "GET" && url.pathname === "/meta") {
      return send(res, 200, { service: "ontology-eval-adapter", fixtures: fixtureNames, modes, source: onto.zipPath, sha256: onto.zipSha256 });
    }
    if (req.method === "POST" && url.pathname === "/execute") {
      let body;
      try { body = await readJson(req); } catch (e) { return send(res, 422, { code: "INVALID_REQUEST", message: e.message }); }
      const query = String(body.query ?? "");
      const mode = String(body.mode || "query");
      const fixture = String(body.fixture || "clean");
      if (!modes.includes(mode)) return send(res, 422, { code: "INVALID_REQUEST", message: "未知 mode: " + mode });
      if (!fixtures[fixture]) return send(res, 422, { code: "INVALID_REQUEST", message: "未知 fixture: " + fixture });
      let result;
      try {
        const raw = engineAnswer(onto, fixtures[fixture].snapshot, query, mode, {});
        result = normalizeResult(raw);
      } catch (e) {
        return send(res, 500, { code: "INTERNAL_ERROR", message: String(e.message || e) });
      }
      const output = renderSentence(result);
      return send(res, 200, {
        code: "OK",
        message: "success",
        id: "onto-" + randomUUID().slice(0, 8),
        output,
        data: result,
        meta: { mode, fixture },
      });
    }
    return send(res, 404, { code: "NOT_FOUND", message: "未知接口" });
  } catch (e) {
    return send(res, 500, { code: "INTERNAL_ERROR", message: String(e.message || e) });
  }
});
server.listen(PORT, HOST, () => {
  console.log(`ontology-eval-adapter http://${HOST}:${PORT} fixtures=${fixtureNames.join(",")} entities=${onto.entities.size} relations=${onto.relations.size}`);
});

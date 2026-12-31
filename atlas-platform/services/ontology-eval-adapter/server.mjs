#!/usr/bin/env node
// 将 ontology-test-suite 的 581 条可执行用例暴露为 HTTP 被测服务，供 agent-eval 批量接入。
import { createServer } from "node:http";
import { randomUUID } from "node:crypto";
import { loadOntology } from "file:///D:/Atlas/Atlas-4.3/ontology-test-suite/src/ontology.mjs";
import { buildAllFixtures } from "file:///D:/Atlas/Atlas-4.3/ontology-test-suite/src/fixtures.mjs";
import { engineAnswer } from "file:///D:/Atlas/Atlas-4.3/ontology-test-suite/src/runner.mjs";
import { normalizeResult } from "file:///D:/Atlas/Atlas-4.3/ontology-test-suite/src/reference.mjs";
import { renderSentence } from "./sentence.mjs";

const PORT = Number(process.env.PORT) || 8005;
const HOST = process.env.HOST || "127.0.0.1";
const onto = loadOntology({});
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

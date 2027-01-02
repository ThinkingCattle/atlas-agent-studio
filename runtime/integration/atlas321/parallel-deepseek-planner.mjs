// Loopback planner adapter for the Atlas Parallel Lab validation.
// It accepts the Qwen/llama-server style chat-completions request emitted by
// runtime/model.mjs and runtime/expand.mjs, converts JSON-schema constrained
// output to DeepSeek JSON-object mode, and forwards to DeepSeek. The API key is
// read from runtime/secrets inside this process only; it is never logged or
// returned. The planner output is still validated by runtime/model.mjs.
import { createServer } from "node:http";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const keyFile = process.env.DEEPSEEK_KEY_FILE || join(ROOT, "runtime", "secrets", "deepseek.key");
const key = readFileSync(keyFile, "utf8").trim();
if (!key.startsWith("sk-")) throw Error("DeepSeek key file did not contain a key");
const PORT = Number(process.env.PARALLEL_PLANNER_PORT || 18544);
const UPSTREAM = (process.env.DEEPSEEK_UPSTREAM_URL || "https://api.deepseek.com/v1").replace(/\/+$/, "");
const MODEL = process.env.DEEPSEEK_MODEL || "deepseek-flash";
const LOGDIR = join(ROOT, "runtime", "integration", "atlas321", "parallel-lab", "logs");
mkdirSync(LOGDIR, { recursive: true });
const LOG = process.env.PARALLEL_PLANNER_LOG || join(LOGDIR, "planner-calls.jsonl");
const log = (row) => {
  try {
    appendFileSync(LOG, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n", "utf8");
  } catch {}
};
const send = (res, status, body) => {
  const data = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(data);
};
const stripNoThink = (s) => String(s || "").replace(/\s*\/no_think\s*$/g, "");

const server = createServer(async (req, res) => {
  const t0 = performance.now();
  try {
    if (req.method === "GET" && (req.url === "/health" || req.url === "/v1/health")) {
      const r = await fetch(UPSTREAM + "/models", {
        headers: { Authorization: "Bearer " + key },
        signal: AbortSignal.timeout(15000),
      });
      const models = r.ok ? ((await r.json()).data || []).map((x) => x.id) : [];
      return send(res, r.ok ? 200 : 502, { ok: r.ok, service: "parallel-deepseek-planner", upstream: UPSTREAM, keySource: "file", models });
    }
    if (req.method !== "POST" || !["/v1/chat/completions", "/chat/completions"].includes(req.url)) {
      return send(res, 404, { error: { message: "only /v1/chat/completions is proxied" } });
    }
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 2 * 1024 * 1024) return send(res, 413, { error: { message: "request too large" } });
    }
    let incoming;
    try {
      incoming = JSON.parse(raw);
    } catch {
      return send(res, 400, { error: { message: "invalid JSON" } });
    }
    if (!Array.isArray(incoming.messages) || !incoming.messages.length || incoming.tools || incoming.tool_choice) {
      return send(res, 400, { error: { message: "planner adapter accepts messages only" } });
    }
    const format = incoming.response_format?.json_schema;
    let messages = incoming.messages.map((m) => ({ role: m.role, content: stripNoThink(m.content) }));
    if (format?.schema) {
      const instruction =
        "\nReturn only one valid JSON object that conforms to this JSON Schema, with no markdown, code fence, commentary or extra keys:\n" +
        JSON.stringify(format.schema);
      messages[0] = { ...messages[0], content: messages[0].content + instruction };
    } else {
      messages[0] = { ...messages[0], content: messages[0].content + "\nReturn only one valid JSON object, with no markdown or commentary." };
    }
    const payload = {
      model: MODEL,
      messages,
      temperature: 0,
      // DeepSeek Flash is a reasoning model: completion tokens include hidden
      // reasoning. A 256-token cap can end with finish_reason=length and no
      // JSON content, so give the planner enough room to finish its plan.
      max_tokens: Math.max(2048, Number(incoming.max_tokens) || 0),
      response_format: { type: "json_object" },
      stream: false,
    };
    const r = await fetch(UPSTREAM + "/chat/completions", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: "Bearer " + key },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(120000),
    });
    const text = await r.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    if (json) {
      const c = json.choices?.[0];
      if (c?.message && typeof c.message.content === "string") {
        const fenced = c.message.content.match(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/);
        if (fenced) c.message.content = fenced[1];
      }
    }
    const u = json?.usage || {};
    const first = json?.choices?.[0];
    log({
      schema: format?.name || null,
      requestModel: incoming.model || null,
      upstreamModel: json?.model || null,
      prompt_tokens: u.prompt_tokens ?? null,
      completion_tokens: u.completion_tokens ?? null,
      total_tokens: u.total_tokens ?? null,
      status: r.status,
      finish_reason: first?.finish_reason ?? null,
      ms: Math.round(performance.now() - t0),
      upstream_request_id: r.headers.get("x-request-id") || r.headers.get("request-id") || null,
      plan: first?.message?.content ? first.message.content.slice(0, 500) : null,
      error: json?.error?.message ? String(json.error.message).slice(0, 300) : null,
    });
    return send(res, r.status, json ?? { error: { message: text.slice(0, 500) } });
  } catch (e) {
    log({ error: String(e.message || e).slice(0, 300), ms: Math.round(performance.now() - t0) });
    if (!res.headersSent) return send(res, 502, { error: { message: String(e.message || e).slice(0, 300) } });
    res.end();
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`parallel-deepseek-planner listening on http://127.0.0.1:${PORT}/v1 (${UPSTREAM}, model=${MODEL})`));
process.once("SIGTERM", () => server.close(() => process.exit(0)));
process.once("SIGINT", () => server.close(() => process.exit(0)));

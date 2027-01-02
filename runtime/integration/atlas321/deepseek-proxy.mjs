// Loopback OpenAI-compatible relay for the Atlas 3.2.1 live-model run.
// The real DeepSeek key is read from disk inside this process and never
// written to the Studio data directory, logs, argv, or responses.
import { createServer } from "node:http";
import { readFileSync, appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const keyFile = process.env.DEEPSEEK_KEY_FILE || join(ROOT, "runtime", "secrets", "deepseek.key");
const key = readFileSync(keyFile, "utf8").trim();
if (!key.startsWith("sk-")) throw Error("DeepSeek key file did not contain a key");
const host = "127.0.0.1";
const port = Number(process.env.DEEPSEEK_PROXY_PORT || 3439);
const upstream = (process.env.DEEPSEEK_UPSTREAM_URL || "https://api.deepseek.com/v1").replace(/\/+$/, "");
const logFile = process.env.DEEPSEEK_PROXY_LOG || join(HERE, "deepseek-proxy-log.jsonl");
mkdirSync(dirname(logFile), { recursive: true });

function log(row) {
  try {
    appendFileSync(logFile, JSON.stringify({ at: new Date().toISOString(), ...row }) + "\n", "utf8");
  } catch {}
}
function send(res, status, body, type = "application/json") {
  const data = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, { "Content-Type": type, "Cache-Control": "no-store" });
  res.end(data);
}
const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && (req.url === "/health" || req.url === "/v1/health")) {
      const r = await fetch(upstream + "/models", {
        headers: { Authorization: "Bearer " + key },
        signal: AbortSignal.timeout(20000),
      });
      const models = r.ok ? ((await r.json()).data || []).map((x) => x.id) : [];
      return send(res, r.ok ? 200 : 502, { ok: r.ok, upstream, models });
    }
    if (req.method !== "POST" || !["/v1/chat/completions", "/chat/completions"].includes(req.url)) {
      return send(res, 404, { error: { message: "only /v1/chat/completions is proxied" } });
    }
    let size = 0;
    const chunks = [];
    for await (const chunk of req) {
      size += chunk.length;
      if (size > 8 * 1024 * 1024) return send(res, 413, { error: { message: "request too large" } });
      chunks.push(chunk);
    }
    let body;
    try {
      body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    } catch {
      return send(res, 400, { error: { message: "invalid JSON" } });
    }
    if (body.stream) return send(res, 400, { error: { message: "streaming is not supported by this relay" } });
    const started = performance.now();
    const r = await fetch(upstream + "/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + key,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });
    const text = await r.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      json = null;
    }
    const u = json?.usage || {};
    const first = json?.choices?.[0];
    const message = first?.message || {};
    log({
      model: body.model,
      messages: Array.isArray(body.messages) ? body.messages.length : null,
      tools: Array.isArray(body.tools) ? body.tools.length : 0,
      tool_choice: body.tool_choice ?? null,
      tool_names: Array.isArray(body.tools)
        ? body.tools.map((t) => t.function?.name).filter(Boolean)
        : [],
      prompt_tokens: u.prompt_tokens ?? null,
      completion_tokens: u.completion_tokens ?? null,
      total_tokens: u.total_tokens ?? null,
      status: r.status,
      ms: Math.round(performance.now() - started),
      upstream_request_id: r.headers.get("x-request-id") || r.headers.get("request-id") || null,
      finish_reason: first?.finish_reason ?? null,
      response_text: typeof message.content === "string" ? message.content.slice(0, 600) : null,
      response_tool_calls: Array.isArray(message.tool_calls)
        ? message.tool_calls.map((c) => ({
            name: c.function?.name,
            arguments: typeof c.function?.arguments === "string" ? c.function.arguments.slice(0, 800) : null,
          }))
        : [],
    });
    return send(res, r.status, json ?? text, json ? "application/json" : "text/plain");
  } catch (e) {
    log({ error: String(e.message || e).slice(0, 300) });
    if (!res.headersSent) return send(res, 502, { error: { message: String(e.message || e).slice(0, 300) } });
    res.end();
  }
});
server.listen(port, host, () => {
  console.log(`DeepSeek loopback relay listening on http://${host}:${port}/v1 (${upstream})`);
});
process.once("SIGINT", () => server.close(() => process.exit(0)));
process.once("SIGTERM", () => server.close(() => process.exit(0)));

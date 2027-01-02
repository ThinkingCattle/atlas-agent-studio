// Loopback BGE-small-en-v1.5 embedding service for the Parallel Lab validation.
// The vendor package omitted model weights; this uses the official ONNX export of
// the same BGE-small-en-v1.5 model through transformers.js. It is not the GGUF
// build used by the vendor, so embeddings are real BGE but implementation differs.
import { createServer } from "node:http";
import { appendFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { env, pipeline } from "@huggingface/transformers";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..", "..");
const CACHE = join(ROOT, "runtime", "integration", "atlas321", "parallel-lab", "models");
const LOGDIR = join(ROOT, "runtime", "integration", "atlas321", "parallel-lab", "logs");
mkdirSync(CACHE, { recursive: true });
mkdirSync(LOGDIR, { recursive: true });
env.cacheDir = CACHE;
env.allowRemoteModels = true;

const MODEL_ID = "Xenova/bge-small-en-v1.5";
const PUBLIC_MODEL = "bge-small-en-v1.5";
const PORT = Number(process.env.PARALLEL_EMBED_PORT || 18548);
const LOG = process.env.PARALLEL_EMBED_LOG || join(LOGDIR, "embed-calls.jsonl");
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

const started = performance.now();
const extract = await pipeline("feature-extraction", MODEL_ID, { dtype: "fp32" });
console.log(
  JSON.stringify({ ready: true, service: "parallel-bge-embed", model: MODEL_ID, publicModel: PUBLIC_MODEL, loadMs: Math.round(performance.now() - started) }),
);

const server = createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") {
      return send(res, 200, { ok: true, service: "parallel-bge-embed", model: PUBLIC_MODEL, source: MODEL_ID, dtype: "fp32" });
    }
    if (req.method !== "POST" || req.url !== "/v1/embeddings") {
      return send(res, 404, { error: { message: "only /v1/embeddings is supported" } });
    }
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 1024 * 1024) return send(res, 413, { error: { message: "request too large" } });
    }
    const body = JSON.parse(raw);
    const input = typeof body.input === "string" ? [body.input] : body.input;
    if (body.model !== PUBLIC_MODEL || !Array.isArray(input) || !input.length || input.length > 64 || input.some((x) => typeof x !== "string" || !x || x.length > 4000)) {
      return send(res, 400, { error: { message: "invalid embedding request" } });
    }
    const t0 = performance.now();
    const tensor = await extract(input, { pooling: "cls", normalize: true });
    const vectors = tensor.tolist();
    if (vectors.length !== input.length || vectors.some((v) => v.length !== 384 || v.some((x) => !Number.isFinite(x)))) {
      throw Error("EMBED_CONTRACT");
    }
    log({ inputs: input.length, dims: 384, ms: Math.round(performance.now() - t0) });
    return send(res, 200, {
      object: "list",
      model: PUBLIC_MODEL,
      data: vectors.map((embedding, index) => ({ object: "embedding", index, embedding })),
      usage: { prompt_tokens: input.reduce((s, x) => s + x.length, 0), total_tokens: input.reduce((s, x) => s + x.length, 0) },
    });
  } catch (e) {
    log({ error: String(e.message || e).slice(0, 300) });
    return send(res, 500, { error: { message: String(e.message || e).slice(0, 300) } });
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`parallel-bge-embed listening on http://127.0.0.1:${PORT}`));
process.once("SIGTERM", () => server.close(() => process.exit(0)));
process.once("SIGINT", () => server.close(() => process.exit(0)));

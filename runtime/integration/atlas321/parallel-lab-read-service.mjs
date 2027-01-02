// Trusted read/resolve host for the AtlasParallel asset running in Atlas-Studio-2.3.
// The agent-eval worker calls Studio, Studio calls this loopback service with the
// read token, and this service runs the real Parallel Lab retrieval, DeepSeek
// planner and DuckDB/LadybugDB accounting. No model answer reaches the sandbox.
import { createServer } from "node:http";
import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual as same } from "node:util";
import { context, sha } from "../../../design-package-3.2.1/Atlas-Parallel-Lab/runtime/cards.mjs";
import { facets } from "../../../design-package-3.2.1/Atlas-Parallel-Lab/runtime/facets.mjs";
import { openRecall } from "../../../design-package-3.2.1/Atlas-Parallel-Lab/runtime/retrieve.mjs";
import { propose } from "../../../design-package-3.2.1/Atlas-Parallel-Lab/runtime/model.mjs";
import { prepare, createHost } from "../../../design-package-3.2.1/Atlas-Parallel-Lab/runtime/host.mjs";
import { reviewChoice } from "../../../design-package-3.2.1/Atlas-Parallel-Lab/runtime/guard.mjs";
import { openStores } from "../../../design-package-3.2.1/Hybrid-Billing/src/stores.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const LAB = join(HERE, "parallel-lab");
const tokenFile = join(ROOT, "runtime", "secrets", "parallel-lab-read.token");
const token = process.env.PARALLEL_READ_TOKEN || readFileSync(tokenFile, "utf8").trim();
const policyFile = process.env.PARALLEL_READ_POLICY || join(LAB, "read-policy.json");
const cfg = JSON.parse(readFileSync(policyFile, "utf8"));
const PORT = Number(process.env.PARALLEL_READ_PORT || 3440);
const LOGDIR = join(LAB, "logs");
mkdirSync(LOGDIR, { recursive: true });
const LOG = join(LOGDIR, "read-service.jsonl");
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
const REVIEW_MSG = "The requested measure needs verification.";
const CLARIFY_MSG = "Please clarify the requested measure or scope.";
const makeStop = (code) =>
  code === "CLARIFY"
    ? { status: "CLARIFY", code: "CLARIFY", message: CLARIFY_MSG }
    : { status: "REVIEW", code, message: REVIEW_MSG };

// Same error surface as the vendor replay's host call: semantic plan failures
// become controlled receipts, while transport/model compliance failures are 5xx.
const PLAN_ERRORS = new Set(["CLARIFY", "GRAIN", "MISSING_PERIOD", "MULTIPLE_SCOPES", "SCOPE_OR_COST", "BUDGET", "UNKNOWN"]);
const session = new Map(); // fingerprint -> { goal, decision, expires, question, recall }

const pool = await openRecall();
let store, host;
try {
  store = await openStores();
  host = createHost(store, { allowFixtureObservations: true });
} catch (e) {
  await pool.close();
  throw e;
}

let chain = Promise.resolve();
const serial = (fn) => {
  const run = chain.then(fn, fn);
  chain = run.catch(() => {});
  return run;
};

const server = createServer(async (req, res) => {
  const started = performance.now();
  try {
    if (req.method === "GET" && req.url === "/health") {
      return send(res, 200, { ok: true, service: "parallel-lab-read", target: cfg.target, planner: process.env.ATLAS_PLANNER_MODEL || "qwen3-4b-instruct-2507", embed: "127.0.0.1:18548" });
    }
    if (req.method !== "POST" || req.url !== "/billing") return send(res, 404, { error: "not found" });
    if (req.headers.authorization !== "Bearer " + token) return send(res, 403, { error: "forbidden" });
    let raw = "";
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 16384) return send(res, 413, { error: "too large" });
    }
    const body = JSON.parse(raw);
    if (
      body.key !== cfg.target ||
      typeof body.message !== "string" ||
      !body.message.trim() ||
      body.message.length > 1500 ||
      !body.turn ||
      !body.revision ||
      !["role", "tenant", "policy", "subject", "snapshot"].every((k) => body[k] === cfg[k])
    )
      return send(res, 403, { error: "scope" });
    const fingerprint = sha([body.message, body.turn, body.revision, body.at]);

    return await serial(async () => {
      if (body.schema === "atlas.resolve.v1") {
        const cached = session.get(fingerprint);
        if (cached && cached.expires > Date.now()) return send(res, 200, { receipt: body, decision: cached.decision });
        const { topic, devices } = facets(body.message);
        if (devices.length > 1 || !topic) {
          const decision = makeStop("MULTIPLE_SCOPES");
          log({ phase: "resolve", turn: body.turn, question: body.message, decision, ms: Math.round(performance.now() - started) });
          return send(res, 200, { receipt: body, decision });
        }
        const query = devices.length ? topic : body.message;
        const r = await pool.lookup(query);
        if (r.degraded.length || !r.shortlist.length) {
          const decision = makeStop("INCOMPLETE_RECALL");
          log({ phase: "resolve", turn: body.turn, question: body.message, decision, degraded: r.degraded, ms: Math.round(performance.now() - started) });
          return send(res, 200, { receipt: body, decision });
        }
        const p = await propose(body.message, r.shortlist);
        const rank = host.atlas_catalog(r).rankConfidence;
        const stop = reviewChoice(r, p.plan);
        if (stop) {
          const decision = makeStop(stop);
          log({ phase: "resolve", turn: body.turn, question: body.message, shortlist: r.shortlist, band: r.band, plan: p.plan, planModel: p.returnedModel, usage: p.usage, decision, ms: Math.round(performance.now() - started) });
          return send(res, 200, { receipt: body, decision });
        }
        const goal = { quote: body.message, list: r.shortlist, plan: p.plan };
        let task;
        try {
          task = prepare(goal, false);
        } catch (e) {
          if (!PLAN_ERRORS.has(e.message)) throw e;
          const decision = makeStop(e.message);
          log({ phase: "resolve", turn: body.turn, question: body.message, shortlist: r.shortlist, band: r.band, plan: p.plan, planModel: p.returnedModel, usage: p.usage, decision, ms: Math.round(performance.now() - started) });
          return send(res, 200, { receipt: body, decision });
        }
        const decision = {
          capability: task.sql.mode,
          concept: sha(task.ir).slice(0, 32),
          period: task.ir.periods.join("_"),
          subjectSource: "principal",
          periodSource: "planner",
        };
        session.set(fingerprint, { goal, decision, expires: Date.now() + 150000, question: body.message, recall: r, plan: p });
        log({
          phase: "resolve",
          turn: body.turn,
          question: body.message,
          shortlist: r.shortlist,
          band: r.band,
          rank,
          plan: p.plan,
          planModel: p.returnedModel,
          usage: p.usage,
          modelMs: p.modelMs,
          decision,
          ms: Math.round(performance.now() - started),
        });
        return send(res, 200, { receipt: body, decision });
      }

      if (body.schema === "atlas.read.v1") {
        const cached = session.get(fingerprint);
        session.delete(fingerprint);
        if (
          !cached ||
          cached.expires < Date.now() ||
          !same(body.goals, []) ||
          !same(body.resolution, cached.decision) ||
          body.capability !== cached.decision.capability
        ) {
          log({ phase: "read", turn: body.turn, question: body.message, error: "SESSION_MISMATCH", ms: Math.round(performance.now() - started) });
          return send(res, 409, { error: "resolution or session mismatch" });
        }
        const { message, goals, at, ...receipt } = body;
        let result;
        try {
          const r = await host.atlas_query(cached.question, cached.goal);
          result = r.output;
          log({ phase: "read", turn: body.turn, question: cached.question, plan: cached.plan.plan, planModel: cached.plan.returnedModel, output: result, execution: r.trace, ms: Math.round(performance.now() - started) });
        } catch (e) {
          if (!PLAN_ERRORS.has(e.message)) throw e;
          result = makeStop(e.message);
          log({ phase: "read", turn: body.turn, question: cached.question, plan: cached.plan.plan, planModel: cached.plan.returnedModel, output: result, error: e.message, ms: Math.round(performance.now() - started) });
        }
        return send(res, 200, { receipt, result });
      }
      return send(res, 400, { error: "unknown schema" });
    });
  } catch (e) {
    log({ error: String(e.message || e).slice(0, 300), ms: Math.round(performance.now() - started) });
    if (!res.headersSent) return send(res, 500, { error: String(e.message || e).slice(0, 300) });
    res.end();
  }
});
server.listen(PORT, "127.0.0.1", () => console.log(`parallel-lab-read listening on http://127.0.0.1:${PORT} target=${cfg.target}`));
const shutdown = async () => {
  server.close();
  await pool.close();
  await store?.close();
  process.exit(0);
};
process.once("SIGTERM", shutdown);
process.once("SIGINT", shutdown);

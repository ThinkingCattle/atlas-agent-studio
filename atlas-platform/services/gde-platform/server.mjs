#!/usr/bin/env node
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { randomBytes } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const GDE = resolve(dirname(fileURLToPath(import.meta.url)));
const PUBLIC_DIR = join(GDE, "public");
const STATE_DIR = join(GDE, ".gde");
const LOG_DIR = join(STATE_DIR, "logs");
const STATE_FILE = join(STATE_DIR, "state.json");
const JOBS_FILE = join(STATE_DIR, "jobs.json");
const SERVER_FILE = join(STATE_DIR, "server.json");
const RUN_DIR = join(GDE, "runtime");
const PORT = Number(process.env.GDE_PORT) || 4310;
const HOST = "127.0.0.1";
const MAX_BODY = 64 * 1024;

mkdirSync(STATE_DIR, { recursive: true });
mkdirSync(LOG_DIR, { recursive: true });
mkdirSync(RUN_DIR, { recursive: true });

const registry = JSON.parse(
  readFileSync(join(GDE, "registry.json"), "utf8").replace(/^\uFEFF/, ""),
);
const NODE =
  registry.node && existsSync(registry.node) ? registry.node : process.execPath;
const assetById = new Map(registry.assets.map((asset) => [asset.id, asset]));
const lastRuns = {};
const jobs = [];
const jobMap = new Map();
const liveLogs = new Map();
const runningAssets = new Map();
const queuedIds = new Set();
const queue = [];
let queueBusy = false;

function nowIso() {
  return new Date().toISOString();
}

function saveState() {
  writeFileSync(
    STATE_FILE,
    JSON.stringify({ updatedAt: nowIso(), lastRuns }, null, 2),
  );
}

function stripJob(job) {
  const { _buf, ...rest } = job;
  return rest;
}

function persistJob(job) {
  writeFileSync(
    join(LOG_DIR, "..", "jobs", job.id + ".json"),
    JSON.stringify(stripJob(job), null, 2),
  );
}
mkdirSync(join(STATE_DIR, "jobs"), { recursive: true });

function saveJobsMeta() {
  writeFileSync(
    JOBS_FILE,
    JSON.stringify(jobs.slice(0, 80).map(stripJob), null, 2),
  );
}

function loadPersisted() {
  if (existsSync(STATE_FILE)) {
    try {
      const saved = JSON.parse(readFileSync(STATE_FILE, "utf8"));
      Object.assign(lastRuns, saved.lastRuns || {});
    } catch {}
  }
  if (existsSync(JOBS_FILE)) {
    try {
      const list = JSON.parse(readFileSync(JOBS_FILE, "utf8"));
      if (Array.isArray(list))
        for (const job of list) {
          if (job.status === "running" || job.status === "queued") {
            job.status = "failed";
            job.finishedAt = nowIso();
            job.error = "服务重启中断";
            job.summary = {
              status: "failed",
              metrics: [{ label: "状态", value: "服务重启中断" }],
              details: {},
            };
          }
          jobs.push(job);
          jobMap.set(job.id, job);
        }
    } catch {}
  }
}

function resolveCommand(command) {
  return command.map((part) =>
    part.replaceAll("{NODE}", NODE).replaceAll("{GDE}", GDE),
  );
}

function suiteAvailable(asset) {
  const suite = asset.suite;
  if (!suite || !suite.command) return false;
  if (!existsSync(suite.cwd)) return false;
  const cmd = resolveCommand(suite.command);
  if (cmd[0] === NODE) {
    if (cmd[1] && !cmd[1].startsWith("-")) {
      const target = resolve(suite.cwd, cmd[1]);
      if (!existsSync(target)) return false;
    }
  }
  return true;
}

function summarizeAutoopt(report) {
  const audit = report.audit || {};
  const opt = report.optimization || {};
  const pair = opt.paired || {};
  const card = pair.card || {};
  const paths = opt.paths || {};
  const proposals = (opt.mining && opt.mining.proposals) || [];
  return {
    status: audit.allPass ? "passed" : "failed",
    passed: audit.passed ?? 0,
    total: audit.total ?? 0,
    metrics: [
      { label: "审计", value: `${audit.passed ?? "?"}/${audit.total ?? "?"}` },
      {
        label: "配对回放",
        value: `${pair.before ?? "?"}/${pair.total ?? "?"} → ${pair.after ?? "?"}/${pair.total ?? "?"}`,
      },
      { label: "经验判定", value: card.verdict || "-" },
      { label: "路径结论", value: paths.decision || "-" },
      { label: "路径候选", value: paths.primary || "-" },
      { label: "建议", value: proposals.map((p) => p.id).join(", ") || "无" },
    ],
    details: {
      audit: {
        total: audit.total,
        passed: audit.passed,
        allPass: audit.allPass,
        scenarios: audit.scenarios && {
          passed: audit.scenarios.passed,
          total: audit.scenarios.total,
        },
        guards: audit.guards && {
          passed: audit.guards.passed,
          total: audit.guards.total,
        },
        faults: audit.faults && {
          passed: audit.faults.passed,
          total: audit.faults.total,
        },
        mutations: audit.mutations && {
          passed: audit.mutations.passed,
          total: audit.mutations.total,
        },
        syntax: audit.syntax && audit.syntax.count,
      },
      optimize: {
        before: pair.before,
        after: pair.after,
        total: pair.total,
        verdict: card.verdict,
        advice: pair.advice && pair.advice.action,
        pathDecision: paths.decision,
        pathPrimary: paths.primary,
      },
    },
  };
}

function summarizeOntology(summary) {
  const batch = summary.batch || {};
  const opt = summary.optimization || {};
  const advice = opt.adviceWithPolicy || [];
  return {
    status:
      batch.failed === 0 && opt.pass === true && batch.passed > 0
        ? "passed"
        : "failed",
    passed: batch.passed ?? 0,
    total: batch.caseCount ?? 0,
    metrics: [
      { label: "通过", value: `${batch.passed ?? "?"}/${batch.caseCount ?? "?"}` },
      { label: "失败", value: String(batch.failed ?? "?") },
      { label: "耗时", value: `${batch.durationMs ?? "?"} ms` },
      { label: "自优化", value: opt.pass ? "PASS" : "BLOCKED" },
      {
        label: "候选别名",
        value: String(Object.keys(opt.aliases || {}).length),
      },
      { label: "经验判定", value: opt.verdict || "-" },
      {
        label: "策略建议",
        value:
          advice.length && advice.every((x) => x.action === "TRY_LOCAL_ROUTE")
            ? "TRY_LOCAL_ROUTE"
            : opt.adviceWithoutPolicy || "-",
      },
    ],
    details: {
      batch: {
        caseCount: batch.caseCount,
        passed: batch.passed,
        failed: batch.failed,
        passRate: batch.passRate,
        durationMs: batch.durationMs,
        groups: Object.keys(batch.byGroup || {}).length,
      },
      optimize: {
        pass: opt.pass,
        aliases: opt.aliases,
        training: opt.training,
        holdout: opt.holdout,
        guards: opt.guards,
        verdict: opt.verdict,
        adviceWithoutPolicy: opt.adviceWithoutPolicy,
        adviceWithPolicy: advice,
      },
      generated: summary.generated,
    },
  };
}

function parseGenericSummary(lines) {
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i].trim();
    if (line.startsWith("GDE_SUMMARY ")) {
      return JSON.parse(line.slice("GDE_SUMMARY ".length));
    }
  }
  throw Error("日志中未找到 GDE_SUMMARY");
}

function seedAsset(asset) {
  if (lastRuns[asset.id] || !asset.seed) return;
  const file = asset.seed.report;
  if (!existsSync(file)) return;
  try {
    let summary = null;
    if (asset.seed.adapter === "autoopt-report")
      summary = summarizeAutoopt(JSON.parse(readFileSync(file, "utf8")));
    else if (asset.seed.adapter === "ontology-summary")
      summary = summarizeOntology(JSON.parse(readFileSync(file, "utf8")));
    if (!summary) return;
    lastRuns[asset.id] = {
      jobId: "seed-" + asset.id,
      assetId: asset.id,
      status: summary.status,
      passed: summary.passed ?? null,
      total: summary.total ?? null,
      metrics: summary.metrics || [],
      details: summary.details || {},
      finishedAt: statSync(file).mtime.toISOString(),
      seeded: true,
    };
    saveState();
  } catch (error) {
    console.warn("seed failed:", asset.id, error.message);
  }
}

function appendLog(job, chunk) {
  const clean = String(chunk).replace(/\u001b\[[0-9;]*m/g, "");
  job._buf = (job._buf || "") + clean;
  let lines = liveLogs.get(job.id);
  if (!lines) {
    lines = [];
    liveLogs.set(job.id, lines);
  }
  let index;
  while ((index = job._buf.indexOf("\n")) >= 0) {
    const line = job._buf.slice(0, index).replace(/\r$/, "");
    job._buf = job._buf.slice(index + 1);
    lines.push(line);
    if (lines.length > 3000) lines.splice(0, lines.length - 3000);
    try {
      appendFileSync(job.logFile, line + "\n");
    } catch {}
  }
}

function flushLog(job) {
  if (job._buf) {
    const rest = job._buf;
    job._buf = "";
    let lines = liveLogs.get(job.id);
    if (!lines) {
      lines = [];
      liveLogs.set(job.id, lines);
    }
    lines.push(rest);
    try {
      appendFileSync(job.logFile, rest + "\n");
    } catch {}
  }
}

function runJob(job) {
  return new Promise((resolvePromise) => {
    const asset = assetById.get(job.assetId);
    const suite = asset.suite;
    job.status = "running";
    job.startedAt = nowIso();
    queuedIds.delete(job.id);
    job.logFile = join(LOG_DIR, job.id + ".log");
    writeFileSync(job.logFile, "");
    liveLogs.set(job.id, []);
    persistJob(job);
    saveJobsMeta();
    const cmd = resolveCommand(suite.command);
    appendLog(
      job,
      `[gde] ${nowIso()} 开始批跑 ${asset.name} · ${suite.name}\n[gde] ${cmd[0]} ${cmd.slice(1).join(" ")} (cwd=${suite.cwd})\n`,
    );
    let child;
    try {
      child = spawn(cmd[0], cmd.slice(1), {
        cwd: suite.cwd,
        env: { ...process.env, NO_COLOR: "1", GDE: "1" },
        windowsHide: true,
      });
    } catch (error) {
      job.error = String(error.message || error);
      finishJob(job, null, null);
      resolvePromise(job);
      return;
    }
    job.pid = child.pid;
    const timer = setTimeout(() => {
      job.error = "运行超时";
      appendLog(job, `\n[gde] 运行超过 ${suite.timeoutMs || 180000} ms，终止进程\n`);
      try {
        child.kill();
      } catch {}
    }, suite.timeoutMs || 180000);
    child.stdout?.setEncoding("utf8");
    child.stderr?.setEncoding("utf8");
    child.stdout?.on("data", (data) => appendLog(job, data));
    child.stderr?.on("data", (data) => appendLog(job, data));
    child.on("error", (error) => {
      job.error = String(error.message || error);
      appendLog(job, `[gde] spawn error: ${job.error}\n`);
    });
    child.on("close", (code, signal) => {
      clearTimeout(timer);
      finishJob(job, code, signal);
      resolvePromise(job);
    });
  });
}

function finishJob(job, code, signal) {
  flushLog(job);
  const asset = assetById.get(job.assetId);
  const suite = asset.suite;
  job.exitCode = code;
  job.finishedAt = nowIso();
  appendLog(
    job,
    `[gde] 进程结束 exit=${code ?? "-"} signal=${signal || "-"} at ${job.finishedAt}\n`,
  );
  let summary = null;
  try {
    if (suite.adapter === "autoopt") {
      const file = "D:/Atlas/Atlas-4.3/workspace/reports/atlas43-run-report.json";
      if (!existsSync(file)) throw Error("未找到 Atlas43 运行报告");
      summary = summarizeAutoopt(JSON.parse(readFileSync(file, "utf8")));
    } else if (suite.adapter === "ontology") {
      const file =
        "D:/Atlas/Atlas-4.3/ontology-test-suite/workspace/reports/summary.json";
      if (!existsSync(file)) throw Error("未找到本体测试 summary.json");
      summary = summarizeOntology(JSON.parse(readFileSync(file, "utf8")));
    } else {
      summary = parseGenericSummary(liveLogs.get(job.id) || []);
    }
  } catch (error) {
    appendLog(job, `[gde] 结果解析失败: ${error.message}\n`);
  }
  if (summary) job.summary = summary;
  const summaryFailed = summary && summary.status === "failed";
  const countFailed =
    summary &&
    typeof summary.passed === "number" &&
    typeof summary.total === "number" &&
    summary.passed < summary.total;
  job.status =
    code === 0 && !job.error && !summaryFailed && !countFailed
      ? "passed"
      : "failed";
  if (!job.summary)
    job.summary = {
      status: "failed",
      metrics: job.error
        ? [{ label: "错误", value: job.error }]
        : [{ label: "退出码", value: String(code ?? "-") }],
      details: { exitCode: code },
    };
  if (runningAssets.get(job.assetId) === job.id)
    runningAssets.delete(job.assetId);
  lastRuns[job.assetId] = {
    jobId: job.id,
    assetId: job.assetId,
    status: job.status,
    passed: job.summary.passed ?? null,
    total: job.summary.total ?? null,
    metrics: job.summary.metrics || [],
    details: job.summary.details || {},
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    seeded: false,
  };
  saveState();
  persistJob(job);
  saveJobsMeta();
}

function createJob(assetId, queued) {
  const asset = assetById.get(assetId);
  if (!asset) throw Object.assign(Error("未知资产包 " + assetId), { status: 404 });
  if (!asset.suite || !suiteAvailable(asset))
    throw Object.assign(Error("该资产包暂无可批跑套件"), { status: 400 });
  if (runningAssets.has(assetId))
    throw Object.assign(Error("该资产包正在批跑或排队中"), { status: 409 });
  const id =
    "job-" + Date.now().toString(36) + "-" + randomBytes(2).toString("hex");
  const job = {
    id,
    assetId,
    assetName: asset.name,
    suiteId: asset.suite.id,
    suiteName: asset.suite.name,
    status: queued ? "queued" : "running",
    queuedAt: nowIso(),
    startedAt: null,
    finishedAt: null,
    exitCode: null,
    error: null,
    summary: null,
    logFile: null,
  };
  jobs.unshift(job);
  jobMap.set(id, job);
  liveLogs.set(id, []);
  runningAssets.set(assetId, id);
  if (queued) {
    queuedIds.add(id);
    queue.push(id);
  }
  persistJob(job);
  saveJobsMeta();
  return job;
}

function startJob(assetId, queued) {
  const job = createJob(assetId, queued);
  if (!queued) runJob(job);
  return job;
}

function pumpQueue() {
  if (queueBusy) return;
  const id = queue.shift();
  if (!id) return;
  const job = jobMap.get(id);
  if (!job) return pumpQueue();
  queueBusy = true;
  runJob(job).then(() => {
    queueBusy = false;
    pumpQueue();
  });
}

function startAll() {
  const started = [];
  for (const asset of registry.assets) {
    if (!suiteAvailable(asset)) continue;
    if (runningAssets.has(asset.id)) continue;
    const job = createJob(asset.id, true);
    started.push({
      id: job.id,
      assetId: job.assetId,
      status: job.status,
    });
  }
  setImmediate(pumpQueue);
  return started;
}

function readJobLog(job) {
  if (liveLogs.has(job.id) && (job.status === "running" || job.status === "queued"))
    return liveLogs.get(job.id).join("\n");
  if (job.logFile && existsSync(job.logFile)) return readFileSync(job.logFile, "utf8");
  return "";
}

const runtimeConfig = registry.runtime || null;
const batchConfig = registry.batchPlatform || null;
let runtimeCache = { at: 0, data: null };
let batchCache = { at: 0, data: null };

async function batchStatus() {
  if (!batchConfig) return null;
  const now = Date.now();
  if (batchCache.data && now - batchCache.at < 4000) return batchCache.data;
  const out = {
    name: batchConfig.name,
    url: batchConfig.url,
    api: batchConfig.api,
    docs: batchConfig.docs,
    description: batchConfig.description,
    available: false,
    error: null,
  };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const response = await fetch(batchConfig.health, { signal: controller.signal });
      out.available = response.ok;
      if (!response.ok) out.error = "HTTP " + response.status;
    } finally {
      clearTimeout(timer);
    }
  } catch (error) {
    out.error = String(error.message || error);
  }
  batchCache = { at: now, data: out };
  return out;
}

async function runtimeStatus() {
  if (!runtimeConfig) return null;
  const now = Date.now();
  if (runtimeCache.data && now - runtimeCache.at < 4000) return runtimeCache.data;
  const out = {
    name: runtimeConfig.name,
    url: runtimeConfig.url,
    home: runtimeConfig.home,
    description: runtimeConfig.description,
    available: false,
    version: null,
    assets: null,
    assetIds: [],
    runs: null,
    opencode: null,
    error: null,
  };
  const base = runtimeConfig.url.replace(/\/$/, "");
  const getJson = async (path, headers = {}) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const response = await fetch(base + path, {
        signal: controller.signal,
        headers,
      });
      if (!response.ok) throw Error("HTTP " + response.status);
      return await response.json();
    } finally {
      clearTimeout(timer);
    }
  };
  try {
    // Atlas Agent Studio（atlas-agent-studio）使用 /api/state + X-Atlas 头
    try {
      const studio = await getJson("/api/state", { "X-Atlas": "1" });
      if (studio && Array.isArray(studio.projects)) {
        const poolList = Object.values(studio.pools || {});
        out.available = true;
        out.kind = "studio";
        out.version = "atlas-agent-studio 0.1.0";
        out.assets = studio.projects.length;
        out.assetIds = studio.projects.map((p) => p.name);
        out.runs = Array.isArray(studio.runs) ? studio.runs.length : 0;
        out.models = Array.isArray(studio.models) ? studio.models.length : 0;
        out.libraries = Array.isArray(studio.libraries) ? studio.libraries.length : 0;
        out.sandbox = {
          pools: poolList.length,
          ready: poolList.reduce((n, p) => n + (p.ready || 0), 0),
          busy: poolList.reduce((n, p) => n + (p.busy || 0), 0),
        };
        out.opencode = null;
        out.error = null;
        runtimeCache = { at: now, data: out };
        return out;
      }
    } catch {}
    const health = await getJson("/api/health");
    out.available = !!health.ok;
    out.version = health.version || null;
    out.home = health.home || out.home;
    out.opencode = health.opencode
      ? {
          found: !!health.opencode.found,
          bin: health.opencode.bin || null,
          version: health.opencode.version || null,
        }
      : null;
    try {
      const assets = await getJson("/api/assets");
      const list = Array.isArray(assets) ? assets : assets.assets || assets.items || [];
      out.assets = list.length;
      out.assetIds = list.map((item) => item.id || item.name).filter(Boolean);
    } catch {}
    try {
      const runs = await getJson("/api/runs");
      const list = Array.isArray(runs) ? runs : runs.runs || runs.items || [];
      out.runs = list.length;
    } catch {}
  } catch (error) {
    out.error = String(error.message || error);
  }
  runtimeCache = { at: now, data: out };
  return out;
}

function assetPublic(asset) {
  const suite = asset.suite
    ? {
        id: asset.suite.id,
        name: asset.suite.name,
        description: asset.suite.description,
        available: suiteAvailable(asset),
      }
    : null;
  return {
    runtimeAsset: asset.runtimeAsset || null,
    id: asset.id,
    name: asset.name,
    subtitle: asset.subtitle,
    type: asset.type,
    format: asset.format,
    version: asset.version,
    location: asset.location,
    imported: asset.imported || null,
    sha256: asset.sha256 || null,
    tags: asset.tags || [],
    summary: asset.summary || "",
    metrics: asset.metrics || [],
    files: asset.files || [],
    exists: existsSync(asset.location),
    suite,
    reportFiles: (asset.suite && asset.suite.reportFiles
      ? asset.suite.reportFiles
      : []
    ).map((file, index) => ({
      index,
      label: file.label,
      exists: existsSync(file.path),
    })),
    lastRun: lastRuns[asset.id] || null,
    runningJobId: runningAssets.get(asset.id) || null,
  };
}

async function statePayload() {
  const assets = registry.assets.map(assetPublic);
  const recentJobs = jobs.slice(0, 30).map(stripJob);
  const runs = assets.map((a) => a.lastRun).filter(Boolean);
  return {
    platform: {
      name: registry.platform.name,
      version: registry.platform.version,
      description: registry.platform.description,
      time: nowIso(),
      port: PORT,
      node: NODE,
    },
    runtime: await runtimeStatus(),
    batchPlatform: await batchStatus(),
    stats: {
      assets: assets.length,
      runnable: assets.filter((a) => a.suite && a.suite.available).length,
      passed: runs.filter((r) => r.status === "passed").length,
      failed: runs.filter((r) => r.status === "failed").length,
      running: runningAssets.size,
      queued: queuedIds.size,
      cases: runs.reduce((sum, r) => sum + (Number(r.total) || 0), 0),
    },
    assets,
    jobs: recentJobs,
    queue: [...queue],
  };
}

function readBody(req) {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(Object.assign(Error("请求体过大"), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => {
      try {
        const text = Buffer.concat(chunks).toString("utf8").trim();
        resolveBody(text ? JSON.parse(text) : {});
      } catch (error) {
        reject(Object.assign(Error("JSON 请求体无效"), { status: 400 }));
      }
    });
    req.on("error", reject);
  });
}

function send(res, status, payload, type = "application/json; charset=utf-8") {
  const body =
    type.startsWith("application/json") ? JSON.stringify(payload) : payload;
  res.writeHead(status, {
    "Content-Type": type,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  res.end(body);
}

function readStatic(name, type) {
  const file = join(PUBLIC_DIR, name);
  if (!existsSync(file)) return null;
  return [readFileSync(file, "utf8"), type];
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
    if (req.method === "GET" && url.pathname === "/") {
      const file = readStatic("index.html", "text/html; charset=utf-8");
      return file ? send(res, 200, file[0], file[1]) : send(res, 404, { error: "UI 未找到" });
    }
    if (req.method === "GET" && url.pathname === "/app.js") {
      const file = readStatic("app.js", "text/javascript; charset=utf-8");
      return file ? send(res, 200, file[0], file[1]) : send(res, 404, { error: "not found" });
    }
    if (req.method === "GET" && url.pathname === "/style.css") {
      const file = readStatic("style.css", "text/css; charset=utf-8");
      return file ? send(res, 200, file[0], file[1]) : send(res, 404, { error: "not found" });
    }
    if (req.method === "GET" && url.pathname === "/health") {
      return send(res, 200, { ok: true, time: nowIso(), running: runningAssets.size });
    }
    if (req.method === "GET" && url.pathname === "/api/state") {
      return send(res, 200, await statePayload());
    }
    if (req.method === "GET" && url.pathname === "/api/runtime") {
      return send(res, 200, await runtimeStatus());
    }
    if (req.method === "GET" && url.pathname === "/api/jobs") {
      return send(res, 200, { jobs: jobs.slice(0, 30).map(stripJob) });
    }
    if (req.method === "GET" && url.pathname.startsWith("/api/jobs/")) {
      const id = decodeURIComponent(url.pathname.slice("/api/jobs/".length));
      const job = jobMap.get(id);
      if (!job) return send(res, 404, { error: "任务不存在" });
      const lines = Number(url.searchParams.get("lines")) || 300;
      const log = readJobLog(job);
      const tail = log.split(/\r?\n/).slice(-lines).join("\n");
      return send(res, 200, { job: stripJob(job), log: tail });
    }
    if (req.method === "GET" && url.pathname === "/api/report") {
      const assetId = url.searchParams.get("asset");
      const index = Number(url.searchParams.get("index")) || 0;
      const asset = assetById.get(assetId);
      const file = asset?.suite?.reportFiles?.[index];
      if (!asset || !file)
        return send(res, 404, { error: "报告不存在" });
      if (!existsSync(file.path))
        return send(res, 404, { error: "报告文件尚未生成：" + file.path });
      const stat = statSync(file.path);
      if (stat.size > 2 * 1024 * 1024)
        return send(res, 413, { error: "报告文件过大" });
      let text = readFileSync(file.path, "utf8");
      if (/\.json$/i.test(file.path)) {
        try {
          text = JSON.stringify(JSON.parse(text), null, 2);
        } catch {}
      }
      return send(res, 200, {
        label: file.label,
        path: file.path,
        size: stat.size,
        updatedAt: stat.mtime.toISOString(),
        text,
      });
    }
    if (req.method === "POST" && url.pathname === "/api/run") {
      const body = await readBody(req);
      const job = startJob(body.assetId, false);
      return send(res, 200, { job: stripJob(job) });
    }
    if (req.method === "POST" && url.pathname === "/api/run-all") {
      const started = startAll();
      return send(res, 200, { jobs: started });
    }
    return send(res, 404, { error: "未知接口" });
  } catch (error) {
    const status = error.status || 500;
    return send(res, status, { error: String(error.message || error) });
  }
});

loadPersisted();
for (const asset of registry.assets) seedAsset(asset);
saveState();

server.listen(PORT, HOST, () => {
  const url = `http://${HOST}:${PORT}/`;
  mkdirSync(STATE_DIR, { recursive: true });
  writeFileSync(
    SERVER_FILE,
    JSON.stringify(
      { pid: process.pid, host: HOST, port: PORT, url, startedAt: nowIso() },
      null,
      2,
    ),
  );
  console.log(`GDE 批跑平台已启动: ${url}`);
  console.log(`资产包 ${registry.assets.length} 个 · 数据目录 ${STATE_DIR}`);
  console.log("仅监听本机 127.0.0.1；按 Ctrl+C 停止。");
});

process.on("SIGINT", () => server.close(() => process.exit(0)));
process.on("SIGTERM", () => server.close(() => process.exit(0)));

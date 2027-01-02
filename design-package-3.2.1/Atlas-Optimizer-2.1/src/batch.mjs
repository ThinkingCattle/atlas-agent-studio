import { diagnose } from "./diagnostics.mjs";
import fs from "node:fs";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import { grade, loadCases } from "./cases.mjs";
import { digest, offline, remote } from "../adapters/targets.mjs";
const json = (x) => JSON.stringify(x, null, 2);
const escape = (x) =>
  String(x)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const rate = (n, d) => (d ? Math.round((n / d) * 10000) / 10000 : null);
function stats(rows) {
  const times = rows
      .map((x) => x.ms)
      .filter(Number.isFinite)
      .sort((a, b) => a - b),
    n = rows.length;
  const q = (p) => times[Math.ceil(p * times.length) - 1] ?? null,
    count = (k) => rows.filter((x) => x[k]).length;
  const completed = rows.filter((x) =>
    ["COMPLETE", "RETURNED"].includes(x.status),
  ).length;
  const tokens = rows.filter((x) => Number.isFinite(x.tokens));
  return {
    n,
    passed: count("pass"),
    failed: n - count("pass"),
    errorCount: count("error"),
    critical: count("critical"),
    passRate: rate(count("pass"), n),
    completed,
    wrongComplete: count("wrongComplete"),
    wrongCompleteRate: rate(count("wrongComplete"), completed),
    p50Ms: q(0.5),
    p95Ms: q(0.95),
    tokenSamples: tokens.length,
    knownTokens: tokens.length
      ? tokens.reduce((s, x) => s + x.tokens, 0)
      : null,
  };
}
function report(manifest, rows) {
  const bySlice = Object.fromEntries(
    [...new Set(rows.map((r) => r.slice))].map((k) => [
      k,
      stats(rows.filter((r) => r.slice === k)),
    ]),
  );
  return {
    schema: "atlas.batch.v1",
    ...manifest,
    ...stats(rows),
    remaining: manifest.total - rows.length,
    bySlice,
    gate:
      rows.length !== manifest.total
        ? "INCOMPLETE"
        : rows.every((r) => r.pass)
          ? "SUITE_PASS"
          : "BLOCKED",
    deploy: false,
  };
}
function html(s, rows) {
  const tr = (arr) =>
    "<tr>" + arr.map((t) => "<td>" + escape(t) + "</td>").join("") + "</tr>";
  return `<!doctype html><html lang=zh-CN><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Atlas · 批跑报告</title><style>body{font:15px/1.6 system-ui;color:#182c41;margin:auto;max-width:1160px;padding:4vw;background:#f4f7fa}b{color:#006954}table{width:100%;font-size:14px;border-collapse:collapse;background:white}td,th{text-align:left;border-bottom:1px solid #e0e8ed;padding:10px}tr:first-child{background:#143854;color:white}section{overflow:auto;border-radius:8px}p{overflow-wrap:anywhere}</style><b>ATLAS　/　OPTIMIZER 2.1</b><h1>用例回放报告 · ${s.gate}</h1><p>${escape(s.target.key)}　/　${escape(s.target.engine)}　/　${escape(s.target.revision.slice(0, 12))}</p>
 ${s.platform ? `<p>agent-eval · 任务 #${escape(s.platform.taskId)}　${escape(s.platform.status)}　平台通过 ${escape(s.platform.passed)}　金标通过 ${s.businessPassed}　判定分歧 ${s.disagreements}　技术异常 ${s.errorCount}　裁判 Token ${s.judgeTokens ?? "未测"}</p>` : ""}
 <h2>通过 ${s.passed} / ${s.total}　·　失败 ${s.failed}　·　未完成 ${s.remaining}</h2>
 <p>${s.platform ? "Agent 请求" : "端到端"} P50 为 ${s.p50Ms ?? "—"} ms，P95 为 ${s.p95Ms ?? "—"} ms。错答完成 ${s.wrongComplete} / ${s.completed}。Token 已记录 ${s.tokenSamples} 条，合计 ${s.knownTokens ?? "未测"}。仅判断本用例集，未执行发布。</p>
 <section><table>${tr(["分组", "用例", "通过", "错误完成", "关键风险", "P95 ms"])}${Object.entries(
   s.bySlice,
 )
   .map(([k, v]) =>
     tr([k, v.n, v.passed, v.wrongComplete, v.critical, v.p95Ms]),
   )
   .join("")}</table></section>
 <h2>按用例检查</h2><section><table>${tr(["编号", "分组", "结果", "终态", "差异 / 错误", "耗时 ms", "尝试", ...(s.platform ? ["执行 ID", "平台", "金标"] : []), "Atlas Trace"])}${rows.map((r) => tr([r.id, r.slice, r.pass ? "通过" : "失败", r.status, r.error || r.errors.join(", "), r.ms ?? "—", r.attempts, ...(s.platform ? [r.executionId ?? "—", r.platformStatus ?? "—", r.businessPass == null ? "—" : r.businessPass ? "通过" : "失败"] : []), r.traceId || "—"])).join("")}</table></section></html>`;
}
function bound(value, min, max) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw Error("参数超出 " + min + ".." + max);
  return value;
}
export function readRows(file, repair = false) {
  if (!fs.existsSync(file)) return [];
  const bytes = fs.readFileSync(file),
    end = bytes.lastIndexOf(10) + 1;
  if (end !== bytes.length) {
    if (!repair) throw Error("结果文件尾行不完整，请续跑");
    fs.truncateSync(file, end);
  }
  return bytes
    .subarray(0, end)
    .toString("utf8")
    .split("\n")
    .filter(Boolean)
    .map((s) => JSON.parse(s));
}
export async function runBatch(options) {
  const { cases, url, resume = false, progress = () => {}, signal } = options;
  const all = loadCases(cases),
    rows = options.slice ? all.filter((c) => c.slice === options.slice) : all;
  if (!rows.length) throw Error("选中分组为空");
  const concurrency = bound(options.concurrency ?? 4, 1, 20),
    retries = bound(options.retries ?? 2, 0, 5);
  const timeout = bound(options.timeout ?? 90000, 100, 300000);
  const target =
    options.adapter ||
    (url ? await remote({ ...options, timeout }) : offline());
  const out = path.resolve(
    options.out || "runs/" + new Date().toISOString().replace(/[:.]/g, "-"),
  );
  fs.mkdirSync(out, { recursive: true, mode: 0o700 });
  const f = (k) => path.join(out, k);
  const lock = f("running.lock");
  const lockFd = fs.openSync(lock, "wx", 0o600);
  fs.writeFileSync(lockFd, String(process.pid));
  fs.closeSync(lockFd);
  try {
    const store = (name, data) => {
      const file = f(name);
      fs.writeFileSync(file + ".part", data, { mode: 0o600 });
      fs.renameSync(file + ".part", file);
    };
    const suite = digest(rows),
      fingerprint = digest([
        suite,
        target.info,
        concurrency,
        retries,
        timeout,
        2,
      ]),
      log = f("results.jsonl");
    let m;
    if (resume) {
      m = JSON.parse(fs.readFileSync(f("manifest.json"), "utf8"));
      if (m.fingerprint !== fingerprint)
        throw Error("用例、执行参数、目标或版本改变，拒绝混合续跑");
    } else {
      if (fs.readdirSync(out).some((n) => n !== "running.lock"))
        throw Error("输出目录已有数据，请使用 --resume 或新目录");
      m = {
        scorer: 2,
        batch: randomUUID(),
        suite,
        fingerprint,
        target: target.info,
        total: rows.length,
        concurrency,
        retries,
        timeout,
        started: new Date().toISOString(),
      };
      store("manifest.json", json(m));
    }
    const complete = new Map(),
      known = new Set(rows.map((c) => c.id));
    for (const r of readRows(log, true)) {
      if (
        !known.has(r.id) ||
        complete.has(r.id) ||
        r.batch !== m.batch ||
        typeof r.pass !== "boolean" ||
        !Array.isArray(r.errors)
      )
        throw Error("已完成用例冲突");
      complete.set(r.id, r);
    }
    const remaining = rows.filter((c) => !complete.has(c.id));
    let cursor = 0,
      interrupted;
    async function worker() {
      while (!interrupted && !signal?.aborted && cursor < remaining.length) {
        const c = remaining[cursor++],
          started = performance.now(),
          rid = digest([m.batch, c.id]);
        let attempts = 0,
          result,
          evaluation,
          error,
          traceId;
        while (true) {
          attempts++;
          try {
            result = await target.run(
              { message: c.message, params: structuredClone(c.params || {}) },
              rid,
            );
            evaluation = grade(c, result);
            break;
          } catch (e) {
            if (e.fatal) {
              interrupted = e.message;
              return;
            }
            if (e.retry && attempts <= retries && !signal?.aborted) {
              await sleep(200 * 2 ** (attempts - 1));
              continue;
            }
            error = e.message;
            traceId = e.traceId;
            break;
          }
        }
        const record = {
          batch: m.batch,
          id: c.id,
          slice: c.slice || "未分组",
          attempts,
          ms: Math.round(performance.now() - started),
          tokens: result?.tokens ?? null,
          queueMs: result?.queueMs,
          serverMs: result?.serverMs,
          traceId: result?.traceId || traceId,
          status: result?.output?.status || "ERROR",
          route: result?.route,
          tools: result?.tools,
          error,
          ...(evaluation || {
            pass: false,
            critical: c.critical === true,
            wrongComplete: false,
            errors: [],
          }),
        };
        fs.appendFileSync(log, JSON.stringify(record) + "\n", {
          mode: 0o600,
          flush: true,
        });
        complete.set(c.id, record);
        progress({
          done: complete.size,
          total: rows.length,
          id: c.id,
          pass: record.pass,
        });
      }
    }
    await Promise.all(
      Array.from({ length: Math.min(concurrency, remaining.length) }, worker),
    );
    return finishBatch({ rows, complete, m, store, interrupted, out });
  } finally {
    fs.unlinkSync(lock);
  }
}

export function finishBatch({ rows, complete, m, store, interrupted, out }) {
  const sorted = rows.map((c) => complete.get(c.id)).filter(Boolean),
    summary = report(m, sorted);
  if (interrupted) {
    summary.stopped = interrupted;
    summary.gate = "INCOMPLETE";
  }
  if (m.target.via === "agent-eval") {
    summary.businessPassed = sorted.filter((r) => r.businessPass).length;
    summary.judgeTokens =
      sorted.every((r) => Number.isFinite(r.judgeTokens)) && sorted.length
        ? sorted.reduce((n, r) => n + r.judgeTokens, 0)
        : null;
    summary.disagreements = sorted.filter(
      (r) => !r.error && r.businessPass !== r.platformPass,
    ).length;
  }
  const issues = rows
    .filter((c) => complete.has(c.id))
    .map((c) => diagnose(c, complete.get(c.id)))
    .filter(Boolean);
  summary.byStage = Object.fromEntries(
    [...new Set(issues.map((i) => i.stage))].map((stage) => [
      stage,
      issues.filter((i) => i.stage === stage).length,
    ]),
  );
  summary.resultsHash = digest(sorted);
  store("diagnosis.json", json({ deploy: false, issues }));
  store("summary.json", json(summary));
  store("report.html", html(summary, sorted));
  store(
    "failures.jsonl",
    sorted
      .filter((r) => !r.pass)
      .map((r) => JSON.stringify(r) + "\n")
      .join(""),
  );
  return { summary, out };
}

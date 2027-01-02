// runtime/query/_smoke.mjs — 三个 smoke 脚本共用的最小测试辅助（Node 24 内置 fetch，无第三方依赖）。
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export { assert };
const HERE = dirname(fileURLToPath(import.meta.url));

export async function requestJson(base, path, options = {}) {
  const { method = "GET", body, timeoutMs = 30000 } = options;
  const url = base.replace(/\/+$/, "") + path;
  const res = await fetch(url, {
    method,
    headers: body === undefined ? undefined : { "content-type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text };
}

export function createSuite(name) {
  const startedAt = new Date().toISOString();
  const results = [];
  let failures = 0;
  async function test(testName, fn) {
    const t0 = Date.now();
    try {
      const detail = await fn();
      results.push({ name: testName, ok: true, ms: Date.now() - t0, detail: detail || "" });
      console.log(`  PASS  ${testName}${detail ? " — " + detail : ""}`);
    } catch (e) {
      failures++;
      results.push({ name: testName, ok: false, ms: Date.now() - t0, error: String(e?.message || e) });
      console.log(`  FAIL  ${testName} — ${e?.message || e}`);
    }
  }
  function finish(extra = {}) {
    const summary = {
      suite: name,
      started_at: startedAt,
      finished_at: new Date().toISOString(),
      passed: results.length - failures,
      failed: failures,
      results,
      ...extra,
    };
    mkdirSync(join(HERE, "results"), { recursive: true });
    const file = join(
      HERE,
      "results",
      name + "-" + new Date().toISOString().replace(/[:.]/g, "-") + ".json",
    );
    writeFileSync(file, JSON.stringify(summary, null, 2) + "\n", "utf8");
    console.log(`\n${name}: ${summary.passed} passed, ${summary.failed} failed`);
    console.log(`result -> ${file}`);
    if (failures) process.exitCode = 1;
    return summary;
  }
  return { test, finish };
}

export function rowsText(rows) {
  return JSON.stringify(rows ?? []);
}

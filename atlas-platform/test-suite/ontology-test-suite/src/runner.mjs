import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as equal } from "node:util";
import { ENGINE_PATH } from "./util.mjs";
import { normalizeResult } from "./reference.mjs";

const engine = await import(pathToFileURL(ENGINE_PATH).href);

export function engineAnswer(onto, snapshot, query, mode, learned = {}) {
  const guarded = engine.guard({ query }, mode);
  const prepared = engine.plan(guarded, onto.schema, learned, engine.defaults);
  return engine.verify(engine.lookup(prepared, snapshot));
}

export function runCase(onto, fixtures, testCase, learned = {}) {
  const snapshot = fixtures[testCase.fixture].snapshot;
  let actualRaw;
  let error = null;
  try {
    actualRaw = engineAnswer(
      onto,
      snapshot,
      testCase.query,
      testCase.mode,
      learned,
    );
  } catch (caught) {
    error = String(caught && caught.stack ? caught.stack : caught);
    actualRaw = { status: "ERROR", note: error };
  }
  const actual = normalizeResult(actualRaw);
  const ok = !error && equal(actual, testCase.expect);
  return {
    id: testCase.id,
    group: testCase.group,
    fixture: testCase.fixture,
    domain: testCase.domain || null,
    query: testCase.query,
    mode: testCase.mode,
    ok,
    expectedStatus: testCase.expect.status,
    actualStatus: actual.status,
    ...(error ? { error } : {}),
    ...(ok ? {} : { expected: testCase.expect, actual }),
  };
}

export async function runBatch(onto, fixtures, cases, options = {}) {
  const learned = options.learned || {};
  const concurrency = Math.max(1, Number(options.concurrency) || 8);
  const results = new Array(cases.length);
  let cursor = 0;
  let completed = 0;
  const started = Date.now();
  async function worker() {
    while (true) {
      const index = cursor++;
      if (index >= cases.length) return;
      const testCase = cases[index];
      const snapshot = fixtures[testCase.fixture].snapshot;
      let actualRaw;
      let error = null;
      const caseStarted = Date.now();
      try {
        actualRaw = engineAnswer(
          onto,
          snapshot,
          testCase.query,
          testCase.mode,
          learned,
        );
      } catch (caught) {
        error = String(caught && caught.message ? caught.message : caught);
        actualRaw = { status: "ERROR", note: error };
      }
      const actual = normalizeResult(actualRaw);
      const ok = !error && equal(actual, testCase.expect);
      results[index] = {
        id: testCase.id,
        group: testCase.group,
        fixture: testCase.fixture,
        domain: testCase.domain || null,
        query: testCase.query,
        mode: testCase.mode,
        ok,
        expectedStatus: testCase.expect.status,
        actualStatus: actual.status,
        ms: Date.now() - caseStarted,
        ...(error ? { error } : {}),
        ...(ok ? {} : { expected: testCase.expect, actual }),
      };
      completed++;
      if (completed % 25 === 0) await new Promise((r) => setImmediate(r));
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(concurrency, Math.max(1, cases.length)) }, worker),
  );
  const durationMs = Date.now() - started;
  const byGroup = {};
  const byDomain = {};
  const byStatus = {};
  for (const row of results) {
    byGroup[row.group] ||= { total: 0, passed: 0 };
    byGroup[row.group].total++;
    if (row.ok) byGroup[row.group].passed++;
    const domain = row.domain || "N/A";
    byDomain[domain] ||= { total: 0, passed: 0 };
    byDomain[domain].total++;
    if (row.ok) byDomain[domain].passed++;
    byStatus[row.expectedStatus] ||= { total: 0, passed: 0 };
    byStatus[row.expectedStatus].total++;
    if (row.ok) byStatus[row.expectedStatus].passed++;
  }
  const failures = results.filter((row) => !row.ok);
  return {
    generatedAt: new Date().toISOString(),
    fixtureCount: Object.keys(fixtures).length,
    caseCount: cases.length,
    concurrency,
    durationMs,
    passed: cases.length - failures.length,
    failed: failures.length,
    passRate:
      cases.length === 0
        ? 0
        : Math.round(((cases.length - failures.length) / cases.length) * 10000) / 100,
    byGroup,
    byDomain,
    byStatus,
    failures,
    results,
  };
}

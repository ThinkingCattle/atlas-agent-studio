import { issues, tasks, validKey } from "../core/portable/catalog.mjs";
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
export const object = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const valid = (s) => typeof s === "string" && s.trim().length > 0;
export function loadCases(path) {
  const text = readFileSync(path, "utf8")
    .replace(/^\uFEFF/, "")
    .trim();
  const rows = text.startsWith("[")
    ? JSON.parse(text)
    : text
        .split(/\r?\n/)
        .filter((x) => x.trim())
        .map((line, i) => {
          try {
            return JSON.parse(line);
          } catch {
            throw Error("JSONL 无法解析第 " + (i + 1) + " 条");
          }
        });
  assert(rows.length, "用例集为空");
  const ids = new Set();
  for (const [i, c] of rows.entries()) {
    const fail = (why) => {
      throw Error("第 " + (i + 1) + " 条 " + why);
    };
    if (
      !object(c) ||
      !valid(c.id) ||
      !/^[a-zA-Z0-9_.-]{1,96}$/.test(c.id) ||
      ids.has(c.id)
    )
      fail("用例 ID 缺失、重复或格式错误");
    ids.add(c.id);
    if (
      !valid(c.message) ||
      c.message !== c.message.trim() ||
      c.message.length > 64000
    )
      fail("问题为空、过长或有首尾空格");
    if (!object(c.expect) || !valid(c.expect.status))
      fail("缺少 expect.status");
    if (c.params !== undefined && !object(c.params)) fail("params 需为对象");
    if (c.slice !== undefined && !valid(c.slice)) fail("slice 不能为空");
    for (const key of ["includes", "absent", "tools"])
      if (
        c[key] !== undefined &&
        (!Array.isArray(c[key]) || !c[key].every(valid))
      )
        fail(key + " 需为字符串数组");
    if (
      ["COMPLETE", "RETURNED"].includes(c.expect.status) &&
      Object.keys(c.expect).length === 1 &&
      !c.includes?.length
    )
      fail("业务成功用例必须提供业务金标，不能只检查状态");
    if (
      Object.keys(c).some(
        (k) =>
          ![
            "id",
            "message",
            "params",
            "slice",
            "expect",
            "includes",
            "absent",
            "tools",
            "route",
            "family",
            "split",
            "task",
            "issue",
            "critical",
          ].includes(k),
      )
    )
      fail("出现未识别字段");
    if (
      ![
        "COMPLETE",
        "RETURNED",
        "CLARIFY",
        "EXPLAIN",
        "REVIEW",
        "DENY",
        "FAILED",
      ].includes(c.expect.status)
    )
      fail("不支持的终态");
    if (c.split !== undefined && !["check", "regression"].includes(c.split))
      fail("split 无效");
    if (
      c.family !== undefined &&
      (typeof c.family !== "string" || !/^[a-zA-Z0-9_.-]{1,96}$/.test(c.family))
    )
      fail("family 无效");
    if (c.issue !== undefined && !validKey(issues, c.issue)) fail("issue 无效");
    if (c.task !== undefined && !validKey(tasks, c.task)) fail("task 无效");
    if (c.route !== undefined && !valid(c.route)) fail("route 无效");
    if (c.critical !== undefined && typeof c.critical !== "boolean")
      fail("critical 无效");
  }
  return rows;
}
// Objects are projections. Arrays are ordered and exhaustive.
export function grade(c, result) {
  const errors = [];
  function compare(expected, actual, p) {
    if (Array.isArray(expected)) {
      if (!Array.isArray(actual) || actual.length !== expected.length) {
        errors.push(p + ".length");
        return;
      }
      expected.forEach((item, i) =>
        compare(item, actual[i], p + "[" + i + "]"),
      );
    } else if (object(expected)) {
      if (!object(actual)) {
        errors.push(p);
        return;
      }
      for (const [k, v] of Object.entries(expected))
        if (!Object.hasOwn(actual, k)) errors.push(p + "." + k);
        else compare(v, actual[k], p + "." + k);
    } else if (!Object.is(expected, actual)) errors.push(p);
  }
  compare(c.expect, result.output, "output");
  for (const k of c.absent || [])
    if (object(result.output) && Object.hasOwn(result.output, k))
      errors.push("forbidden." + k);
  for (const [i, s] of (c.includes || []).entries())
    if (
      !String(result.output?.message ?? result.output?.text ?? "").includes(s)
    )
      errors.push("text." + i);
  if (c.route && result.route !== c.route) errors.push("route");
  if (c.tools) compare(c.tools, result.tools, "tools");
  const pass = errors.length === 0;
  const wrongComplete =
    !pass && ["COMPLETE", "RETURNED"].includes(result.output?.status);
  return {
    pass,
    wrongComplete,
    critical:
      !pass &&
      (wrongComplete || c.critical === true || c.expect.status === "DENY"),
    errors,
  };
}

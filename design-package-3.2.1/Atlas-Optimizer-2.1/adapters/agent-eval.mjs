import fs from "node:fs";
import { isDeepStrictEqual as same } from "node:util";
import { setTimeout as delay } from "node:timers/promises";
import { digest } from "./targets.mjs";

export const positive = (n) => Number.isSafeInteger(n) && n > 0;
export const argsOf = (c) => JSON.stringify(c.params ?? {});
function origin(value, worker = false) {
  const u = new URL(value);
  if (
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.pathname !== "/" ||
    !(
      u.protocol === "https:" ||
      (u.protocol === "http:" &&
        [
          "127.0.0.1",
          "[::1]",
          "localhost",
          ...(worker ? ["host.docker.internal"] : []),
        ].includes(u.hostname))
    )
  )
    throw Error("请使用没有凭据或路径的 HTTPS 地址或本机地址");
  return u.origin;
}
export function connectEval(opts) {
  if (!opts.binding) throw Error("请指定 --binding 注册文件");
  const b = JSON.parse(
    fs.readFileSync(opts.binding, "utf8").replace(/^\uFEFF/, ""),
  );
  const url = origin(
    opts.url || process.env.AGENT_EVAL_URL || "http://127.0.0.1:8080",
  );
  const token = opts.token || process.env.AGENT_EVAL_TOKEN;
  if (!token) throw Error("请配置 AGENT_EVAL_TOKEN");
  if (
    b.schema !== "atlas.agent-eval.v1" ||
    url !== b.url ||
    !positive(b.environment) ||
    !/^[\w.-]{1,96}$/.test(b.project || "") ||
    !/^ATLAS_[a-f0-9]{16}$/.test(b.code || "") ||
    !/^[a-zA-Z][\w-]{0,47}\/[a-zA-Z][\w-]{0,47}$/.test(b.key || "") ||
    !/^[a-f0-9]{64}$/.test(b.revision || "") ||
    !["quickjs", "docker"].includes(b.engine) ||
    !/^[a-zA-Z][\w-]{0,47}$/.test(b.role || "") ||
    origin(b.worker, true) !== b.worker
  )
    throw Error("注册文件或 AGENT_EVAL_URL 与批跑平台不匹配");
  // No redirect and no automatic retry of mutations, including a lost POST response.
  async function api(route, data) {
    for (let i = 0; ; i++) {
      opts.signal?.throwIfAborted();
      let response;
      const timeout = AbortSignal.timeout(30000);
      try {
        response = await fetch(url + "/api/v1/" + route, {
          redirect: "error",
          method: data ? "POST" : "GET",
          signal: opts.signal
            ? AbortSignal.any([timeout, opts.signal])
            : timeout,
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer " + token,
            "X-Project-Code": b.project,
          },
          body: data ? JSON.stringify(data) : undefined,
        });
        if (response.ok) return await response.json();
        await response.body?.cancel();
      } catch {
        /* never log response bodies, headers or upstream diagnostics */
      }
      opts.signal?.throwIfAborted();
      const status = response?.status;
      if (data || i >= 2 || (status && status !== 429 && status < 500))
        throw Error(
          "agent-eval " +
            (data ? "POST " : "GET ") +
            route.split("?")[0] +
            " " +
            (status ? "HTTP_" + status : "NETWORK"),
        );
      await delay(300 * 2 ** i, undefined, { signal: opts.signal });
    }
  }
  async function list(route, query) {
    const items = [],
      seen = new Set();
    let total;
    for (let page = 1; ; page++) {
      const r = await api(
        route + "?" + new URLSearchParams({ ...query, page, page_size: 200 }),
      );
      if (
        !Array.isArray(r.items) ||
        !Number.isSafeInteger(r.total) ||
        r.total < 0 ||
        r.page !== page ||
        (total !== undefined && r.total !== total)
      )
        throw Error("批跑分页发生变化，请续查");
      total = r.total;
      for (const v of r.items) {
        if (!positive(v.id) || seen.has(v.id))
          throw Error("重复或非法分页记录");
        seen.add(v.id);
        items.push(v);
      }
      if (items.length === total) return items;
      if (!r.items.length || items.length > total)
        throw Error("批跑分页不完整");
    }
  }
  const prefix = "ae-" + b.code.slice(6) + "-";
  async function verify() {
    // Owner/admin may receive unmasked variables. Never persist the environment.
    const e = await api("environments/" + b.environment);
    if (
      e.id !== b.environment ||
      e.code !== b.code ||
      !e.is_active ||
      e.is_archived ||
      e.api_method !== "POST" ||
      e.base_url !== b.worker ||
      e.api_path !== "/api/eval/" + b.key ||
      e.is_stream ||
      e.verify_ssl !== true ||
      e.pre_hook ||
      e.pre_hooks?.length ||
      e.headers_template?.["Idempotency-Key"] !==
        prefix + "{{idempotency_key}}" ||
      !["***", "Bearer {{atlas_run_token}}"].includes(
        e.headers_template?.Authorization,
      ) ||
      e.headers_template?.["X-Atlas"] !== "1" ||
      !same(e.body_template, {
        message: "{{query}}",
        paramsJson: "{{atlas_args}}",
        revision: b.revision,
      }) ||
      e.extractors?.final_answer !== "$.output" ||
      !positive(e.timeout_seconds) ||
      !positive(e.max_concurrency)
    )
      throw Error("批跑环境或模板已变更，请核对并重新注册");
    return { timeout: e.timeout_seconds * 1000, max: e.max_concurrency };
  }
  async function ensureCase(c, judge, reuseOnly, remoteId) {
    const args = argsOf(c);
    if (args.length > 16384) throw Error("参数超长 " + c.id);
    const code = "ATL_" + digest([c.id, c.message, args, judge]).slice(0, 24);
    const found = remoteId
      ? [{ id: remoteId }]
      : (await list("cases", { keyword: code })).filter((x) => x.code === code);
    if (found.length > 1 || (!found.length && reuseOnly))
      throw Error("未唯一匹配用例 " + c.id);
    const payload = {
      code,
      name: "Atlas · " + c.id,
      case_type: "SINGLE",
      query: c.message,
      request_variables: { atlas_args: args },
      judge_model_ids: [judge],
    };
    const row = found.length
      ? await api("cases/" + found[0].id)
      : await api("cases", payload);
    if (
      !positive(row.id) ||
      (remoteId ? row.id !== remoteId : row.code !== code) ||
      row.case_type !== "SINGLE" ||
      row.status !== "ACTIVE" ||
      !["APPROVED", "NOT_REQUIRED"].includes(row.review_status) ||
      !positive(row.current_version) ||
      row.environment_id != null ||
      row.query !== c.message ||
      !same(row.request_variables, payload.request_variables) ||
      !same(row.judge_model_ids, [judge])
    )
      throw Error("批跑用例内容、审批或裁判不匹配 " + c.id);
    return { id: c.id, caseId: row.id, version: row.current_version };
  }
  return { api, list, verify, ensureCase, b, prefix };
}

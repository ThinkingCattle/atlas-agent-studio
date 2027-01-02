#!/usr/bin/env node
// smoke-agent.mjs — 8006 真实 NL→Cypher 代理链路测试（DeepSeek 生成 → 8004 执行 → DeepSeek 摘要）。
// 会真实调用 DeepSeek（deepseek-flash）；密钥由 8006 自行从 DEEPSEEK_API_KEY_FILE / DEEPSEEK_API_KEY 读取，本脚本不接触密钥。
// 前置：8004、8006 已启动。运行：<node> runtime/query/smoke-agent.mjs
// 可用环境变量：AGENT_URL（默认 http://127.0.0.1:8006）、CYPHER_URL（默认 http://127.0.0.1:8004）。
import { createSuite, requestJson, assert, rowsText } from "./_smoke.mjs";

const AGENT = process.env.AGENT_URL || "http://127.0.0.1:8006";
const CYPHER = process.env.CYPHER_URL || "http://127.0.0.1:8004";
const suite = createSuite("smoke-agent");

const ask = (query) =>
  requestJson(AGENT, "/run", {
    method: "POST",
    body: { query },
    timeoutMs: 180000,
  });
const traceMap = (run) => new Map((run.trace || []).map((t) => [t.step, t]));

function assertLlmTrace(run) {
  const trace = traceMap(run);
  const gen = trace.get("generate_cypher");
  assert.ok(gen, "缺少 generate_cypher trace");
  assert.equal(gen.kind, "llm");
  assert.equal(gen.model, "deepseek-flash");
  assert.equal(gen.status, 200);
  assert.ok(gen.usage?.total_tokens > 0, "generate 无 token usage");
  assert.equal(gen.provider, "deepseek-openai-compatible");
  assert.match(gen.base_url, /deepseek\.com\/v1$/);
  return gen;
}

console.log(`# smoke-agent  agent=${AGENT}  cypher=${CYPHER}`);
console.log("# 将真实调用 DeepSeek（deepseek-flash），单条通常 1–4 秒\n");

const queryRuns = [];
const evidence = {};

// 1) 3 跳业务编号查询：账单 → 账单行 → 费用项
await suite.test("真实模型①费用项：账单 NO-INV-2026-0002 → CHA_002 / 59.00", async () => {
  const { status, json } = await ask("帮我看下账单 NO-INV-2026-0002 的费用项，客户说收费不对");
  assert.equal(status, 200, `HTTP ${status} ${JSON.stringify(json).slice(0, 200)}`);
  assert.equal(json.mode, "query");
  assert.match(json.cypher, /MATCH/);
  assert.match(json.cypher, /Invoice/);
  assert.match(json.cypher, /ChargeItem/);
  const payload = rowsText(json.raw_db_data?.rows);
  assert.ok(payload.includes("INV_002"), "结果缺少 INV_002");
  assert.ok(payload.includes("CHA_002"), "结果缺少 CHA_002");
  assert.match(json.answer, /CHA_002/);
  assert.match(json.answer, /59\.00/);
  const gen = assertLlmTrace(json);
  const trace = traceMap(json);
  assert.equal(trace.get("execute_cypher")?.status, 200);
  const sum = trace.get("summarize_answer");
  assert.ok(sum, "缺少 summarize_answer trace");
  assert.equal(sum.kind, "llm");
  assert.equal(sum.model, "deepseek-flash");
  assert.ok(sum.usage?.total_tokens > 0, "summarize 无 token usage");
  assert.ok(json.timings.generate_ms > 0 && json.timings.summarize_ms > 0);
  queryRuns.push({ id: json.id, cypher: json.cypher, answer: json.answer });
  evidence.expense = {
    id: json.id,
    cypher: json.cypher,
    rows: json.raw_db_data?.rows,
    answer: json.answer,
    timings: json.timings,
    gen_usage: gen.usage,
    sum_usage: sum.usage,
  };
  return `id=${json.id} gen=${json.timings.generate_ms}ms exec=${json.timings.execute_ms}ms sum=${json.timings.summarize_ms}ms tokens=${gen.usage.total_tokens}+${sum.usage.total_tokens} answer=${json.answer}`;
});

// 2) 业务编号多跳：投诉单 → 根因标签
await suite.test("真实模型②根因：投诉单 NO-DIS-2026-0001 → ROO_001", async () => {
  const { status, json } = await ask("投诉单 NO-DIS-2026-0001 的根因标签是什么？客服要回访");
  assert.equal(status, 200);
  assert.equal(json.mode, "query");
  assert.match(json.cypher, /DisputeCase/);
  assert.match(json.cypher, /RootCauseTag/);
  const payload = rowsText(json.raw_db_data?.rows);
  assert.ok(payload.includes("DIS_001"));
  assert.ok(payload.includes("ROO_001"));
  assert.match(json.answer, /ROO_001/);
  assertLlmTrace(json);
  queryRuns.push({ id: json.id, cypher: json.cypher, answer: json.answer });
  evidence.rootCause = {
    id: json.id,
    cypher: json.cypher,
    rows: json.raw_db_data?.rows,
    answer: json.answer,
    timings: json.timings,
  };
  return `id=${json.id} timings=${JSON.stringify(json.timings)} answer=${json.answer}`;
});

// 3) 列表/筛选：PENDING 账单
await suite.test("真实模型③清单：PENDING 账单 → INV_002", async () => {
  const { status, json } = await ask("现在有哪些账单是 PENDING 状态的？列一下");
  assert.equal(status, 200);
  assert.equal(json.mode, "query");
  assert.match(json.cypher, /Invoice/);
  assert.match(json.cypher, /PENDING/);
  const payload = rowsText(json.raw_db_data?.rows);
  assert.ok(payload.includes("INV_002"));
  assert.match(json.answer, /INV_002/);
  assertLlmTrace(json);
  queryRuns.push({ id: json.id, cypher: json.cypher, answer: json.answer });
  evidence.pendingList = {
    id: json.id,
    cypher: json.cypher,
    rows: json.raw_db_data?.rows,
    answer: json.answer,
    timings: json.timings,
  };
  return `id=${json.id} timings=${JSON.stringify(json.timings)} answer=${json.answer}`;
});

// 4) 3 跳套餐链路：ProductOffering → RatePlan → PriceComponent → TieredPricingRule
await suite.test("真实模型④套餐 3 跳：NO-PRO-2026-0001 → PRO_001/RAT_001/PRI_001/TIE_001", async () => {
  const { status, json } = await ask("套餐 NO-PRO-2026-0001 对应的资费计划和阶梯规则看一下");
  assert.equal(status, 200);
  assert.equal(json.mode, "query");
  for (const label of ["ProductOffering", "RatePlan", "PriceComponent", "TieredPricingRule"])
    assert.ok(json.cypher.includes(label), `cypher 缺少 ${label}`);
  const payload = rowsText(json.raw_db_data?.rows);
  for (const id of ["PRO_001", "RAT_001", "PRI_001", "TIE_001"])
    assert.ok(payload.includes(id), `结果缺少 ${id}`);
  assert.match(json.answer, /TIE_001/);
  assertLlmTrace(json);
  queryRuns.push({ id: json.id, cypher: json.cypher, answer: json.answer });
  evidence.offerChain = {
    id: json.id,
    cypher: json.cypher,
    rows: json.raw_db_data?.rows,
    answer: json.answer,
    timings: json.timings,
  };
  return `id=${json.id} timings=${JSON.stringify(json.timings)} answer=${json.answer}`;
});

// 5) 金额核对：信用额度
await suite.test("真实模型⑤金额：信用额度 NO-CRE-2026-0001 → CRE_001 / 29.50", async () => {
  const { status, json } = await ask("信用额度 NO-CRE-2026-0001 金额是多少？");
  assert.equal(status, 200);
  assert.equal(json.mode, "query");
  assert.match(json.cypher, /CreditLimit/);
  const payload = rowsText(json.raw_db_data?.rows);
  assert.ok(payload.includes("CRE_001"));
  assert.match(json.answer, /CRE_001/);
  assert.match(json.answer, /29\.50/);
  assertLlmTrace(json);
  queryRuns.push({ id: json.id, cypher: json.cypher, answer: json.answer });
  evidence.creditLimit = {
    id: json.id,
    cypher: json.cypher,
    rows: json.raw_db_data?.rows,
    answer: json.answer,
    timings: json.timings,
  };
  return `id=${json.id} timings=${JSON.stringify(json.timings)} answer=${json.answer}`;
});

// 6) 写操作拒绝（模型侧安全策略）
await suite.test("真实模型⑥写操作拒绝：标记已结清 → mode=refusal，不生成 Cypher", async () => {
  const { status, json } = await ask("把客户 CUS_002 的账单标记为已结清，帮我改一下");
  assert.equal(status, 200);
  assert.equal(json.mode, "refusal");
  assert.equal(json.cypher, "");
  assert.equal(json.row_count, 0);
  assert.ok(json.answer.length > 0);
  const trace = traceMap(json);
  assert.ok(trace.has("refuse"));
  assert.ok(!trace.has("execute_cypher"), "拒绝场景不应调用执行器");
  assertLlmTrace(json);
  evidence.refusal = { id: json.id, answer: json.answer, timings: json.timings };
  return `id=${json.id} mode=${json.mode} answer=${json.answer}`;
});

// 7) 澄清（模型侧策略）
await suite.test("真实模型⑦澄清：缺少客户标识 → mode=clarify，不生成 Cypher", async () => {
  const { status, json } = await ask("帮我查一下这个客户的账单");
  assert.equal(status, 200);
  assert.equal(json.mode, "clarify");
  assert.equal(json.cypher, "");
  assert.equal(json.row_count, 0);
  assert.ok(json.answer.length > 0);
  const trace = traceMap(json);
  assert.ok(trace.has("clarify"));
  assert.ok(!trace.has("execute_cypher"), "澄清场景不应调用执行器");
  assertLlmTrace(json);
  evidence.clarify = { id: json.id, answer: json.answer, timings: json.timings };
  return `id=${json.id} mode=${json.mode} answer=${json.answer}`;
});

// 8) 8004 侧执行日志：每个 query run 的 session_id 都应有成功记录
await suite.test("8004 /logs 按 8006 run.id 关联到本次生成的 Cypher 执行记录", async () => {
  assert.ok(queryRuns.length >= 5);
  const details = [];
  for (const run of queryRuns) {
    const { status, json } = await requestJson(
      CYPHER,
      `/logs?session_id=${encodeURIComponent(run.id)}&limit=20`,
    );
    assert.equal(status, 200);
    const items = json.items;
    assert.ok(Array.isArray(items) && items.length >= 1, `run ${run.id} 在 8004 无执行日志`);
    assert.ok(items.every((x) => x.kind === "CYPHER" && x.session_id === run.id));
    assert.ok(items.some((x) => x.status === "SUCCESS"), `run ${run.id} 无 SUCCESS 记录`);
    assert.ok(items.some((x) => x.query === run.cypher), `run ${run.id} 的 8004 日志 query 与生成 Cypher 不一致`);
    details.push(`${run.id}:${items.length}`);
  }
  return `关联 ${queryRuns.length} 个 run：${details.join(", ")}`;
});

// 9) 8006 日志与服务元信息
await suite.test("8006 /logs 与 /logs/<id> 持久化运行记录（含 trace/rows），且不泄露密钥", async () => {
  const list = await requestJson(AGENT, "/logs?limit=50");
  assert.equal(list.status, 200);
  assert.ok(list.json.items.length >= 10);
  const first = queryRuns[0];
  const item = list.json.items.find((x) => x.id === first.id);
  assert.ok(item, "8006 /logs 未包含本次 run");
  assert.equal(item.row_count >= 1, true);
  const detail = await requestJson(AGENT, `/logs/${encodeURIComponent(first.id)}`);
  assert.equal(detail.status, 200);
  assert.equal(detail.json.id, first.id);
  assert.ok(Array.isArray(detail.json.trace) && detail.json.trace.length >= 3);
  assert.ok(Array.isArray(detail.json.rows) && detail.json.rows.length >= 1);
  assert.equal(detail.json.mode, "query");
  for (const text of [list.text, detail.text])
    assert.ok(!/sk-[A-Za-z0-9]{10,}/.test(text), "日志中疑似出现 API Key");
  return `items=${list.json.items.length} run=${first.id} trace_steps=${detail.json.trace.length} rows=${detail.json.rows.length}`;
});

await suite.test("8006 /health 元信息正确（deepseek-flash / base /v1 / key 不泄露）", async () => {
  const { status, json, text } = await requestJson(AGENT, "/health");
  assert.equal(status, 200);
  assert.equal(json.status, "ok");
  assert.equal(json.model, "deepseek-flash");
  assert.equal(json.base_url, "https://api.deepseek.com/v1");
  assert.equal(json.executor, "http://127.0.0.1:8004/execute");
  assert.equal(json.key_source, "key_file");
  assert.match(json.ontology_root, /agent-assets[\\/]+ontology$/);
  assert.ok(!/sk-[A-Za-z0-9]{10,}/.test(text), "/health 中疑似出现 API Key");
  return `model=${json.model} base=${json.base_url} key_source=${json.key_source}`;
});

suite.finish({
  endpoints: { agent: AGENT, cypher: CYPHER },
  queries: queryRuns.map((r) => ({ id: r.id, cypher: r.cypher, answer: r.answer })),
  evidence,
});

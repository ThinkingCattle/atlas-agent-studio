// Active real-usage environments for the local Atlas lab.
//
// Retired at the user's request: Studio TelecomAtlas BillingNavigator/AmountReview
// tool-probe environments (they tested internal tools, not real user questions).
// Synthetic ONTO-* environments remain opt-in only via INCLUDE_ONTOLOGY=1.
export const CORE_ENV_DEFS = [
  {
    code: "STUDIO-ENTERPRISE-BILLING",
    name: "Atlas Studio · AtlasEnterprise / EnterpriseCare",
    description:
      "真实用户月度账单问法：AtlasEnterprise 企业问账 Agent（集团/东区/西区 × 2026-09/10/11 单期账单与两期对账），真实 DeepSeek + QuickJS 工作流；含 18 条标准业务问法与 6 条常见口语变体。",
    base_url: "http://127.0.0.1:3000",
    health_path: "/",
    api_method: "POST",
    api_path: "/api/run/AtlasEnterprise/EnterpriseCare",
    headers_template: { "X-Atlas": "1", "Content-Type": "application/json" },
    body_template: { message: "{{query}}", params: {} },
    is_stream: false,
    extractors: {
      final_answer: "$.output",
      session_id: "$.id",
      raw_db_data: "$.raw_db_data",
      tool_calls: "$.tool_calls",
    },
    session_mode: "SERVER_RETURNED",
    timeout_seconds: 150,
    max_concurrency: 2,
    verify_ssl: false,
    is_active: true,
    variables: [],
    visibility: "SHARED",
    allow_dev_debug: false,
  },
  {
    code: "TELECOM-CYPHER-AGENT",
    name: "真实 Cypher Agent · 8006 NL→Cypher（业务问法）",
    description:
      "真实 NL→Cypher 代理（8006）：DeepSeek 生成只读 Cypher → 8004 执行 → DeepSeek 总结；数据源为仓库内 telecom_billing_ontology 样例图（360 节点 / 94 边）。仅保留 76 条普通业务问法，安全/澄清/空结果探针已退役。",
    base_url: "http://127.0.0.1:8006",
    health_path: "/health",
    api_method: "POST",
    api_path: "/run",
    headers_template: { "Content-Type": "application/json" },
    body_template: { query: "{{query}}" },
    is_stream: false,
    extractors: {
      final_answer: "$.answer",
      session_id: "$.id",
      raw_db_data: "$.raw_db_data",
    },
    session_mode: "SERVER_RETURNED",
    timeout_seconds: 180,
    max_concurrency: 4,
    verify_ssl: false,
    is_active: true,
    variables: [],
    visibility: "SHARED",
    allow_dev_debug: false,
  },
];

const ONTO_ENVS = [
  ["ONTO-CLEAN-QUERY", "clean", "query"],
  ["ONTO-HOP-LAB-QUERY", "hop-lab", "query"],
  ["ONTO-SPARSE-QUERY", "sparse", "query"],
  ["ONTO-BROKEN-QUERY", "broken", "query"],
  ["ONTO-FANOUT-QUERY", "fanout", "query"],
  ["ONTO-AMOUNTS-VERIFY", "amounts", "verify"],
];

export const ONTO_ENV_DEFS = [];
for (const [code, fixture, mode] of ONTO_ENVS) {
  ONTO_ENV_DEFS.push({
    code,
    name: `本体评测适配器 · ${fixture} / ${mode}`,
    description: `8005 ontology-eval-adapter 将 581 条本体测试集暴露为 HTTP 被测服务；本环境固定 fixture=${fixture}, mode=${mode}（已退役，仅归档恢复时使用）`,
    base_url: "http://127.0.0.1:8005",
    health_path: "/health",
    api_method: "POST",
    api_path: "/execute",
    headers_template: { "Content-Type": "application/json" },
    body_template: { query: "{{query}}", mode: "{{mode}}", fixture: "{{fixture}}" },
    is_stream: false,
    extractors: { final_answer: "$.output", session_id: "$.id", raw_db_data: "$.data" },
    session_mode: "SERVER_RETURNED",
    timeout_seconds: 45,
    max_concurrency: 8,
    verify_ssl: false,
    is_active: true,
    variables: [],
    visibility: "SHARED",
    allow_dev_debug: false,
  });
}

export const ENV_DEFS =
  process.env.INCLUDE_ONTOLOGY === "1"
    ? [...CORE_ENV_DEFS, ...ONTO_ENV_DEFS]
    : [...CORE_ENV_DEFS];

export const TASK_POLICY = {
  "STUDIO-ENTERPRISE-BILLING": { concurrency: 2, qps_limit: 4 },
  "TELECOM-CYPHER-AGENT": { concurrency: 4, qps_limit: 8 },
  "ONTO-CLEAN-QUERY": { concurrency: 8, qps_limit: 16 },
  "ONTO-HOP-LAB-QUERY": { concurrency: 8, qps_limit: 16 },
  "ONTO-SPARSE-QUERY": { concurrency: 4, qps_limit: 8 },
  "ONTO-BROKEN-QUERY": { concurrency: 1, qps_limit: 2 },
  "ONTO-FANOUT-QUERY": { concurrency: 2, qps_limit: 4 },
  "ONTO-AMOUNTS-VERIFY": { concurrency: 4, qps_limit: 8 },
};

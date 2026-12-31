# 电信计费本体测试用例生成、批跑与自优化

把最新测试用例规范和样例应用到 `../telecom_billing_ontology_neo4j.zip`（12 域、120 实体、47 关系，SHA-256 `bc34f5f8…`，冻结不改原包）：生成可执行用例与合成数据 → 批跑实际引擎 → 运行训练/留出隔离的别名自优化实验 → 输出经验记忆与候选建议。全程离线、只读、`deploy: false`。

## 依据的最新规范与样例

| 来源 | 采纳的做法 |
| --- | --- |
| `D:\Atlas-Agent\docs\telecom-billing.md` §5 与 `src/core/telecom/cases.ts` | 390 条用例写法：`id/group/description/original/context/steps[{tool,input,expect}]`；期望值由独立参考实现现算；守卫使用固定原因码；分组覆盖直达、上下文、前提、澄清、拒绝、计划守卫；按 8 并发批跑并逐字段比对。 |
| `D:\Atlas\Atlas-4.3\Atlas-4.3.md` §08 | L0–L5 分层与分母意识；区分“结构/执行/最终回答”；没有真实流量分布时不宣称 95%。 |
| `Atlas-Optimizer-1.0/AtlasOptimizer/docs/Testing-Strategy.md` | 480 逻辑预算 A–G 主族、R/C/B/M/Q 数据层、原样快照缺陷基线、独立期望来源、先权限后结构再证据的判定顺序；禁止以结构查询成功替代业务查证。 |

与最新样例的对应：

- 被测对象 = 真实 `Atlas-Optimizer-1.0/AtlasOptimizer/engine.mjs`（只读导入，不修改）。
- 期望对象 = 本套件 `src/reference.mjs` 独立重写（两套代码路径互相校验；`engine` 不参与期望生成）。
- 用例分组 = `catalog-*`（结构/字典/方向/路径）、`instance-self`（同类回读）、`direct-onehop`/`reverse-onehop`（正向/反向一跳）、`multi-hop`（2~6 跳）、`path-negative`（断边/缺源/坏端点/超限/不可达）、`amount-verify`（按分核对）、`guard-*`（隐私/写/时间/能力/澄清）。
- 数据层：`layer-R` 原样缺陷审计；`layer-C` 合规模板（120 完整对象 + 120 最小必填对象 + 47 关系边）；`layer-B` 场景子图（`clean`、`hop-lab`、`amounts`、`alias-lab`）；`layer-M` 故障子图（`broken`、`sparse`、`fanout`）。

## 用例示例

```json
{
  "id": "direct-onehop-HAS_INVOICE",
  "group": "direct-onehop",
  "description": "正向一跳：BillingAccount -[HAS_INVOICE]-> Invoice",
  "original": "计费账户 BIL_112 的账单",
  "mode": "query",
  "fixture": "hop-lab",
  "context": { "tenant": "T_CN_01", "fixture": "hop-lab" },
  "tags": ["B", "one-hop", "L1"],
  "steps": [{ "tool": "traceBilling", "input": { "query": "计费账户 BIL_112 的账单" },
    "expect": { "status": "FOUND", "target": "Invoice", "keys": ["INV_116"], "hop": 1,
      "relations": ["HAS_INVOICE"], "proofs": [["REL_007"]],
      "values": [["INV_116", "PENDING", 100, "CNY"]] } }],
  "expect": { "status": "FOUND", "target": "Invoice", "keys": ["INV_116"], "hop": 1,
    "relations": ["HAS_INVOICE"], "proofs": [["REL_007"]],
    "values": [["INV_116", "PENDING", 100, "CNY"]] }
}
```

## 快速运行

Node.js 24（系统 `node` 或随剪裁包 `..\..\Atlas-Optimizer-1.0\AtlasOptimizer\runtime\node.exe`）。

```powershell
node run-suite.mjs all --concurrency 8   # 生成 + 批跑 + 自优化 + 报告
node run-suite.mjs batch --concurrency 8
node run-suite.mjs optimize
node run-suite.mjs selftest
```

产物全部在 `workspace/`：

```text
workspace/
├─ data/layer-R/audit.json                 # 原始 360 节点/94 边缺陷审计
├─ data/layer-C/{entities.full,entities.minimal,relations}.jsonl
├─ data/fixtures/{clean,hop-lab,amounts,alias-lab,sparse,broken,fanout}.json
├─ cases/cases.jsonl + cases.summary.json  # 581 条用例与期望
├─ reports/batch-report.{json,md}          # 批跑汇总；batch-results.jsonl 逐条结果
├─ reports/coverage.json                   # 本体/数据/分组覆盖
├─ reports/optimization-report.{json,md}   # 自优化实验
├─ reports/experience.json                 # atlas.experience.v1 经验包（含校验和）
└─ experience/DEMO/experience.sqlite       # 本地经验库
```

## 当前运行结果

- 批跑：**581/581 通过**（分组 15 个；并发 8；本机约 0.1 s），0 失败。
  - 结构层：实体字典 120/120、关系定义 47/47、方向 94 条（86 条 PATH + 8 条被入口 guard 拦截）、类型路径 20 条（含 6/7/8/9 跳与不可达）。
  - 实例层：同类回读 120、正向一跳 47、反向一跳 47、多跳 30（2~6 跳各 6 条）、负向/边界 10、金额核对 16、守卫 29。
  - 预期状态：SCHEMA 120、RELATION 47、PATH 98、FOUND 231、MATCH 9、MISMATCH 2、DENY 34、CLARIFY 12、UNSUPPORTED 7、TIME_UNVERIFIED 3、NO_PATH 13、NO_EVIDENCE/NOT_FOUND/INVALID/LIMIT 各 1 等。
- 原始快照质量基线 R：360 节点 / 94 边；有效期为空区间 360；`version_no` 类型不符 360；裸编号重复 54；48 类入图、72 类孤立；类型对可达 2256（≤6 跳 2164，>6 跳 92）、不可达 12024。
- 自优化实验（合成样例，`deploy: false`）：
  - 候选别名 5 个：`月费单→Invoice`、`包外消耗→OverageEvent`、`滞缴工单→DunningCase`、`优惠拆分→DiscountAllocation`、`授信上限→CreditLimit`。
  - train `0/5 → 5/5`；holdout `0/5 → 5/5`（每个词都有起点编号与目标主键均不同的独立留出改善）；guard 保护 `4/4 → 4/4`，证据与路径不变；`PASS`。
  - SQLite 经验库写入 2 个独立批次（10 条事件、5 个留出核查）；经验卡判定 `TRIAL`（pairs=10、families=10、fixes=10、batches=2、checks=5）；经验包校验和通过。
  - 无本地策略时建议 `KEEP`；已批准本地策略（摘要匹配 + 本地词表）时 5 个词返回 `TRY_LOCAL_ROUTE`，由主 Agent 自行完成路由。
- 发现项（未自动改动）：8 条涉及敏感类型（CustomerContact / CustomerAddress / CustomerIdentity / PaymentMethod）的结构方向查询被 `guard` 以 DENY 拦截，结构未公开；标签 `guard-blocked-structure`，可作为后续引擎与权限分层优化的候选。

## 边界

- 581 条为**可执行参数化用例**，不是把 480 条逻辑预算全部补齐；D/E/F/G 族为代表性抽样，未覆盖所有枚举/字段/组合，不能据此宣称 95% 真实业务覆盖。
- 数据和期望均为合成样例；被测引擎原始快照含已知缺陷，本套件不改原包、不写业务库。
- 自优化证据来自同一合成回归批次；`TRIAL` 只表示值得再次验证，不构成上线验收。候选词表与经验包需独立复验、授权与人工审批。

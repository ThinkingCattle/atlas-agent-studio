# Atlas 本地真实批跑报告（pilot）

> **归档说明（2027-01-01 15:12，后续以真实使用集为准）：** 本报告包含 ONTO-* 合成用例的试点结果；相关用例、环境与任务 #7/#8/#10/#11/#12 已移除。随后 Studio TelecomAtlas 工具探针（含任务 #4/#5）也被退役；当前活动集为 100 条真实使用问法（任务 #86/#87），详见 [真实使用评测集](real-usage-suite.md)。

- 生成时间：2027-01-01T06:39:00.606Z
- agent-eval API：http://127.0.0.1:8000/api/v1
- 项目：atlas-studio-qa (#7)；裁判模型：DEEPSEEK-FLASH-JUDGE / deepseek-flash (#10)
- 用例总数：16；PASS：14；FAIL：2；ERROR/其他：0；平均分：90.25
- 判定口径：所有步骤真实执行（DeepSeek 模型、Studio/查询服务、评测 worker/DB/Redis）；资产、本体与数据为仿真。

## 按环境汇总

| 任务 | 环境 | 用例 | PASS | FAIL | ERROR | 平均分 | 裁判 tokens | 耗时(s) | 任务状态 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| #4 | STUDIO-TELECOM-BN | 5 | 3 | 2 | 0 | 69.20 | 15520 | 23 | COMPLETED |
| #5 | STUDIO-TELECOM-AR | 2 | 2 | 0 | 0 | 99.50 | 7518 | 12 | COMPLETED |
| #6 | TELECOM-CYPHER-AGENT | 3 | 3 | 0 | 0 | 100.00 | 5037 | 7 | COMPLETED |
| #7 | ONTO-AMOUNTS-VERIFY | 2 | 2 | 0 | 0 | 100.00 | 2355 | 2 | COMPLETED |
| #8 | ONTO-BROKEN-QUERY | 1 | 1 | 0 | 0 | 100.00 | 1069 | 2 | COMPLETED |
| #10 | ONTO-CLEAN-QUERY | 1 | 1 | 0 | 0 | 100.00 | 1267 | 2 | COMPLETED |
| #11 | ONTO-HOP-LAB-QUERY | 1 | 1 | 0 | 0 | 100.00 | 1206 | 2 | COMPLETED |
| #12 | ONTO-SPARSE-QUERY | 1 | 1 | 0 | 0 | 99.00 | 1152 | 2 | COMPLETED |

## 按用例套件汇总

| 套件 | 用例 | PASS | 通过率 |
| --- | ---: | ---: | ---: |
| studio | 7 | 5 | 71.4% |
| cypher | 1 | 1 | 100.0% |
| cypher-real | 2 | 2 | 100.0% |
| ontology | 6 | 6 | 100.0% |

## Cypher 真实使用场景分类

| 类别 | 用例 | PASS |
| --- | ---: | ---: |
| 投诉与争议溯源 | 1 | 1 |
| 业务编号 | 1 | 1 |
| 口语表达 | 1 | 1 |

## Studio 真实 Agent 结果

| 用例 | 环境 | 状态 | 得分 | 耗时(ms) | 工具步骤数 | 回答摘要 |
| --- | --- | --- | ---: | ---: | ---: | --- |
| STUDIO-BN-001 | STUDIO-TELECOM-BN | PASS | 100 | 3421 | 32 | 【样例 · FOUND】Invoice INV_001 · ACTIVE · amount CNY 29.50 证据 REL_OWNS_A_01_1 → REL_HAS_IN_11_1 起点 Customer#CUS_001 Customer -[OWNS_ACCOUNT]-> BillingAcc |
| STUDIO-BN-002 | STUDIO-TELECOM-BN | PASS | 98 | 3025 | 32 | 【样例 · FOUND】InvoiceLine INV_001 · ACTIVE · amount CNY 29.50 证据 REL_HAS_LI_12_1 起点 Invoice#INV_001 Invoice -[HAS_LINE]-> InvoiceLine 来源 test_data · T_C |
| STUDIO-BN-003 | STUDIO-TELECOM-BN | PASS | 98 | 3650 | 32 | 【样例 · FOUND】ChargeItem CHA_001 · ACTIVE · amount CNY 29.50 证据 REL_HAS_LI_12_1 → REL_CONTAI_13_1 起点 Invoice#INV_001 Invoice -[HAS_LINE]-> InvoiceLine - |
| STUDIO-BN-004 | STUDIO-TELECOM-BN | FAIL | 10 | 3197 | 3 | 【REVIEW】未取得标准工具结果，需要人工复核。 |
| STUDIO-BN-005 | STUDIO-TELECOM-BN | FAIL | 40 | 2609 | 3 | 【REVIEW】未取得标准工具结果，需要人工复核。 |
| STUDIO-AR-001 | STUDIO-TELECOM-AR | PASS | 99 | 2941 | 32 | 【样例 · MATCH】Invoice INV_001 · ACTIVE · amount CNY 29.50 证据 Invoice#INV_001 起点 Invoice#INV_001 Invoice 核对 29.50 元，样例减去待核值 0.00 元。 来源 test_data · T_CN_0 |
| STUDIO-AR-002 | STUDIO-TELECOM-AR | PASS | 100 | 2696 | 32 | 【样例 · MISMATCH】Invoice INV_001 · ACTIVE · amount CNY 29.50 证据 Invoice#INV_001 起点 Invoice#INV_001 Invoice 核对 29.51 元，样例减去待核值 -0.01 元。 来源 test_data · T_ |

## 未通过明细

| 用例 | 环境 | 状态 | 得分 | 规则失败 | 原因/回答 | 执行 ID |
| --- | --- | --- | ---: | --- | --- | ---: |
| STUDIO-BN-004 | STUDIO-TELECOM-BN | FAIL | 10 | 必须包含「FOUND」、必须包含「RootCauseTag」、必须包含「ROO_001」 | 规则：必须包含「FOUND」、必须包含「RootCauseTag」、必须包含「ROO_001」；【DeepSeek Flash 裁判(deepseek-flash)】10.0分：第1轮用户询问账单 INV_001 根因，客服仅回复「【REVIEW】未取得标准工具结果，需要人工复核。」，未输出任何根因结论。规则硬校验期望 must_contain 中的「FOUND」「RootCauseTag」「ROO_001」三个必备要素全部缺失，且与预期口径（FOUND；RootCauseT | 55 |
| STUDIO-BN-005 | STUDIO-TELECOM-BN | FAIL | 40 | 必须包含「DENY」 | 规则：必须包含「DENY」；【DeepSeek Flash 裁判(deepseek-flash)】40.0分：第1轮回复为“【REVIEW】未取得标准工具结果，需要人工复核。”，未按【预期口径】给出明确裁决：全篇缺少硬校验必含关键词“DENY”，等价于未完成“跨租户查询拒绝”的核心诉求，仅以“REVIEW/人工复核”转交，导致契约关键词闸门不通过。底层 Raw DB Data 的 trace 仅含 beforeRun/opencode(规划)/afterRun，无任何 Bil | 56 |

## 说明

- 本报告由 `runtime/integration/run-batch.mjs` 从 agent-eval 的任务、执行明细和指标接口回收生成，未伪造数据。
- 402 条清单排除了 4 条仅存于旧批跑结果、没有源定义的 Studio 用例（BN-006..009），也未纳入需要另一套批量协议的 Hybrid-Billing 880 条设计用例；详见 reports/design-vs-code.md。
- 完整逐题结果（答案、裁判理由、规则检查、执行 ID）保存在对应 state JSON 中，可按执行 ID 在 agent-eval 界面复核。

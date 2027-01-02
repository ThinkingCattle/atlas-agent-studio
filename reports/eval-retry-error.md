# Atlas 本地真实批跑报告（retry-error）

> **归档说明（2027-01-01 15:12，后续以真实使用集为准）：** 本报告复跑的是 ONTO-HOP-LAB-QUERY 下的 `reverse-onehop-ALLOCATED_BY`；该用例、环境、任务 #85 及复跑执行记录已按用户要求从平台移除。随后 15:24 活动集已重建为 100 条真实使用问法，当前口径见 [真实使用评测集](real-usage-suite.md)。

- 生成时间：2027-01-01T06:49:08.638Z
- agent-eval API：http://127.0.0.1:8000/api/v1
- 项目：atlas-studio-qa (#7)；裁判模型：DEEPSEEK-FLASH-JUDGE / deepseek-flash (#10)
- 用例总数：1；PASS：1；FAIL：0；ERROR/其他：0；平均分：100.00
- 判定口径：所有步骤真实执行（DeepSeek 模型、Studio/查询服务、评测 worker/DB/Redis）；资产、本体与数据为仿真。

## 按环境汇总

| 任务 | 环境 | 用例 | PASS | FAIL | ERROR | 平均分 | 裁判 tokens | 耗时(s) | 任务状态 |
| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| #85 | ONTO-HOP-LAB-QUERY | 1 | 1 | 0 | 0 | 100.00 | 1213 | 2 | COMPLETED |

## 按用例套件汇总

| 套件 | 用例 | PASS | 通过率 |
| --- | ---: | ---: | ---: |
| ontology | 1 | 1 | 100.0% |

## 未通过明细

无。

## 说明

- 本报告由 `runtime/integration/run-batch.mjs` 从 agent-eval 的任务、执行明细和指标接口回收生成，未伪造数据。
- 402 条清单排除了 4 条仅存于旧批跑结果、没有源定义的 Studio 用例（BN-006..009），也未纳入需要另一套批量协议的 Hybrid-Billing 880 条设计用例；详见 reports/design-vs-code.md。
- 完整逐题结果（答案、裁判理由、规则检查、执行 ID）保存在对应 state JSON 中，可按执行 ID 在 agent-eval 界面复核。

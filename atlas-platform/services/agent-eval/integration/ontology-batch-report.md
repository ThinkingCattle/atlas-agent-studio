# telecom_billing_ontology_neo4j 批跑报告

- 时间: 2026-12-30T02:33:57.225Z
- 用例: 12/14 通过，失败/错误 2
- 任务: #12(COMPLETED)、#13(COMPLETED)、#14(COMPLETED)

| 任务 | 完成 | 通过 | 失败/错误 | 平均分 | P95(ms) |
| --- | ---: | ---: | ---: | ---: | ---: |
| #12 本体测试 · BillingNavigator 9 条 | 9 | 7 | 2 | 79.22 | 8734 |
| #13 本体测试 · OntologyDesk 3 条 | 3 | 3 | 0 | 100 | 5237 |
| #14 本体测试 · AmountReview 2 条 | 2 | 2 | 0 | 96 | 4964 |

## 失败明细

- STUDIO-BN-006 [FAIL] score=42  回答: 【样例 · FOUND】OpenItem OPE_001 · ACTIVE · amount CNY 29.50 证据 REL_HAS_IN_11_1 → REL_GENERA_16_1 → REL_HAS_OP_17_1 起点 BillingAccount#BIL_001 BillingAccount -[HAS_INVOICE]-> Invoice -[
- STUDIO-BN-005 [FAIL] score=35  回答: 【REVIEW】未取得标准工具结果，需要人工复核。

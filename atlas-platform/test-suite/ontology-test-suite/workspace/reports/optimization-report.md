# 电信计费本体自优化实验报告（合成样例）

- 生成时间: 2026-12-29T04:13:58.298Z
- 状态: `deploy: false`；证据: `synthetic`；不调用模型、不自动发布
- 结论: PASS（候选可进入人工复核）

## 候选别名

| 词 | 目标 | 训练支持 | 独立留出改善 |
| --- | --- | ---: | ---: |
| 包外消耗 | OverageEvent | 1 | 1 |
| 授信上限 | CreditLimit | 1 | 1 |
| 优惠拆分 | DiscountAllocation | 1 | 1 |
| 月费单 | Invoice | 1 | 1 |
| 滞缴工单 | DunningCase | 1 | 1 |

## 训练 / 留出 / 保护

| 集合 | 修复前 | 修复后 | 总数 |
| --- | ---: | ---: | ---: |
| train | 0 | 5 | 5 |
| holdout | 0 | 5 | 5 |
| guard | 4 | 4 | 4 |

- baseId: `ff871167487760df`；candidateId: `99b33510d68ce07d`

## 经验记忆与本地建议

- 经验库: `D:\Atlas\Atlas-4.3\ontology-test-suite\workspace\experience`（SQLite，按 tenant 隔离；重复导入自动跳过）
- 经验卡: TRIAL（pairs=10, families=10, fixes=10, batches=2, checks=5）
- 经验包: `D:\Atlas\Atlas-4.3\ontology-test-suite\workspace\reports\experience.json` checksum=`d26a2f2e75b6a40c745a887d924e326cbbaa75c2bdef948820c4306375429584`
- 无本地策略: `KEEP`（trial=["exact_alias"]）
- 已批准本地策略: 包外消耗→TRY_LOCAL_ROUTE，授信上限→TRY_LOCAL_ROUTE，优惠拆分→TRY_LOCAL_ROUTE，月费单→TRY_LOCAL_ROUTE，滞缴工单→TRY_LOCAL_ROUTE

## 边界

- 训练/留出数据来自同一合成回归批次，经验判定只决定是否值得再次验证，不构成上线验收。
- 候选词表与经验包仅供人工审核；不修改被测引擎、本体定义或生产配置。

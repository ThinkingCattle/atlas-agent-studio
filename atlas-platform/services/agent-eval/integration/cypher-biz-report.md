# 复杂业务场景批跑报告（真实 NL→Cypher 代理 8006）

- 时间: 2026-12-31T07:55:43.787Z
- 环境: TELECOM-CYPHER-AGENT（id=15）· 用例 25 条
- 结果: 25/25 通过，平均分 99.32，裁判 tokens 37925，耗时 31s
- 任务: #35

| 用例 | 主题 | 状态 | 得分 | 回答摘要 |
| --- | --- | --- | ---: | --- |
| CYPHER-BIZ-001 | 投诉与争议溯源 | PASS | 100 | 从投诉工单 DIS_001 追溯：关联账单 INV_001（NO-INV-2026-0001，金额29.50）；账单行 INV_001（NO-INV-2026-0001）；费用项 CHA_001（NO-CHA-2026- |
| CYPHER-BIZ-002 | 投诉与争议溯源 | PASS | 100 | 投诉工单 DIS_002 的根因标签为 ROO_002（编号 NO-ROO-2026-0002），名称 RootCauseTag_示例_2。 |
| CYPHER-BIZ-003 | 投诉与争议溯源 | PASS | 100 | 针对账单 INV_001 反查，查询到 1 条投诉工单：DIS_001（NO-DIS-2026-0001，状态 ACTIVE），其根因标签为 ROO_001（RootCauseTag_示例_1）。 |
| CYPHER-BIZ-004 | 投诉与争议溯源 | PASS | 98 | 查询投诉工单DIS_002关联链路：账单INV_002（NO-INV-2026-0002）生成应收项REC_002（NO-REC-2026-0002，状态PENDING），对应催收案件DUN_002（NO-DUN-202 |
| CYPHER-BIZ-005 | 投诉与争议溯源 | PASS | 100 | 在客户CUS_001关联账户的账单投诉查询范围内，查得投诉工单DIS_001（NO-DIS-2026-0001）对应账单INV_001（NO-INV-2026-0001），根因标签ROO_001（RootCauseTag |
| CYPHER-BIZ-006 | 欠费与催收链路 | PASS | 100 | 核查 CUS_001 关联账单触发的催收案件：案件 DUN_001（编号 NO-DUN-2026-0001，状态 ACTIVE），当前催收步骤 DUN_001（DunningStep_示例_1，状态 ACTIVE）。 |
| CYPHER-BIZ-007 | 欠费与催收链路 | PASS | 99 | 查询应收项 REC_002 触发的催收案件及步骤，共1条结果：催收案件 DUN_002（编号 NO-DUN-2026-0002，状态 PENDING），催收步骤 DUN_002（编号 NO-DUN-2026-0002，状 |
| CYPHER-BIZ-008 | 欠费与催收链路 | PASS | 100 | 查询客户CUS_002：账单INV_002（NO-INV-2026-0002）的应收项REC_002（NO-REC-2026-0002）由核销分摊记录PAY_002（NO-PAY-2026-0002）核销，金额59.00 |
| CYPHER-BIZ-009 | 欠费与催收链路 | PASS | 100 | 根据催收案件 DUN_002 反查，该案件对应客户主键为 CUS_002、客户编号为 NO-CUS-2026-0002（Customer_示例_2）。 |
| CYPHER-BIZ-010 | 欠费与催收链路 | PASS | 100 | 已查询客户 CUS_001 应收项关联的呆账核销记录：应收项 REC_001（NO-REC-2026-0001）关联核销记录 WRI_001（NO-WRI-2026-0001），状态 ACTIVE，金额 29.50 元。 |
| CYPHER-BIZ-011 | 超套与资费核查 | PASS | 100 | 核查用户SUB_001（NO-SUB-2026-0001）用量汇总USA_001，产生1条超套事件OVE_001（NO-OVE-2026-0001），超套金额29.50元，状态ACTIVE。 |
| CYPHER-BIZ-012 | 超套与资费核查 | PASS | 100 | 查询用户 SUB_001 的套餐计费规则，共查到1条：产品 PRO_001、资费计划 RAT_001、价格组件 PRI_001、阶梯规则 TIE_001。 |
| CYPHER-BIZ-013 | 超套与资费核查 | PASS | 100 | 用户 SUB_002 所订套餐 PRO_002 授予的套内额度共 1 项：ALL_002（编号 NO-ALL-2026-0002），状态为 PENDING。 |
| CYPHER-BIZ-014 | 超套与资费核查 | PASS | 100 | 已查询用户 SUB_002 的用量汇总关联详单批次：用量汇总 USA_002 对应详单批次 CDR_002（编号 NO-CDR-2026-0002），共 1 条。 |
| CYPHER-BIZ-015 | 超套与资费核查 | PASS | 100 | 在 SUB_001 的付费关系查询范围内，付费计费账户为 BIL_001（NO-BIL-2026-0001，BillingAccount_示例_1），所属客户为 CUS_001（NO-CUS-2026-0001，Cust |
| CYPHER-BIZ-016 | 账单明细与金额对账 | PASS | 100 | 查询账单 INV_002（NO-INV-2026-0002）的费用项，共1条：费用项 CHA_002（NO-CHA-2026-0002，ChargeItem_示例_2），金额59.00元。 |
| CYPHER-BIZ-017 | 账单明细与金额对账 | PASS | 100 | 针对账单 INV_001 的税费查询，共查到 1 条税费行：主键 TAX_001（编号 NO-TAX-2026-0001，名称 TaxLine_示例_1），金额 29.50，状态 ACTIVE。 |
| CYPHER-BIZ-018 | 账单明细与金额对账 | PASS | 100 | 账单 INV_002 的折扣分摊记录为 DIS_002（编号 NO-DIS-2026-0002），折扣金额 59.00 元，状态为 PENDING（待处理）。 |
| CYPHER-BIZ-019 | 账单明细与金额对账 | PASS | 100 | 根据查询结果，账单 INV_001 生成应收项 REC_001（NO-REC-2026-0001），该应收项对应核销分摊记录 PAY_001（NO-PAY-2026-0001），分摊金额 29.50。 |
| CYPHER-BIZ-020 | 账单明细与金额对账 | PASS | 100 | 核查账单 INV_002 的应收项 REC_002，触发催收案件 DUN_002（编号 NO-DUN-2026-0002，状态 PENDING）及催收步骤 DUN_002（编号 NO-DUN-2026-0002，状态 P |
| CYPHER-BIZ-021 | 余额/信用/合同 | PASS | 99 | 已查询客户 CUS_001 信用档案下的信用额度，共 1 条：信用额度 CRE_001（编号 NO-CRE-2026-0001），金额 29.50。 |
| CYPHER-BIZ-022 | 余额/信用/合同 | PASS | 99 | 客户 CUS_002 的信用档案 CRE_002 下信用敞口 CRE_002（NO-CRE-2026-0002）金额 59.00，状态 PENDING。 |
| CYPHER-BIZ-023 | 余额/信用/合同 | PASS | 88 | 查询账户 BIL_001 的余额账本抵扣优先级规则：余额账本 BAL_001 对应规则 CON_001（ConsumptionPriorityRule_示例_1），状态为 ACTIVE。 |
| CYPHER-BIZ-024 | 余额/信用/合同 | PASS | 100 | 经核查，账户 BIL_002（NO-BIL-2026-0002）的余额账本 BAL_002（NO-BAL-2026-0002，状态 PENDING）关联到共享池 SHA_002（NO-SHA-2026-0002，Shar |
| CYPHER-BIZ-025 | 余额/信用/合同 | PASS | 100 | 核查约束账户 BIL_001 的合同，合同 CON_001（NO-CON-2026-0001）下有 1 个里程碑：MIL_001（NO-MIL-2026-0001），状态为 ACTIVE。 |

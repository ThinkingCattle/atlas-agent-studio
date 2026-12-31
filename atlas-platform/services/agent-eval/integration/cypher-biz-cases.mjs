import { writeFileSync } from "node:fs";

export const cases = [
  // 主题1：投诉与争议溯源
  { code: "CYPHER-BIZ-001", theme: "投诉与争议溯源", name: "投诉工单追溯到账单费用项",
    query: "客服接到投诉工单 DIS_001，反映账单收费异常；请从该投诉工单追溯被投诉的账单、账单行及其费用项。",
    gt: "MATCH (d:DisputeCase)-[:DISPUTES_INVOICE]->(i:Invoice)-[:HAS_LINE]->(l:InvoiceLine)-[:CONTAINS_CHARGE]->(c:ChargeItem) WHERE d.dispute_case_id='DIS_001' RETURN i.invoice_id AS invoice_id, l.invoice_line_id AS line_id, c.charge_item_id AS charge_item_id, c.amount AS charge_amount" },
  { code: "CYPHER-BIZ-002", theme: "投诉与争议溯源", name: "投诉工单归档查根因标签",
    query: "投诉工单 DIS_002 需要归档，请查清该投诉对应的根因标签是什么。",
    gt: "MATCH (d:DisputeCase)-[:HAS_ROOT_CAUSE]->(r:RootCauseTag) WHERE d.dispute_case_id='DIS_002' RETURN d.dispute_case_id AS dispute_case_id, r.root_cause_tag_id AS root_cause_tag_id" },
  { code: "CYPHER-BIZ-003", theme: "投诉与争议溯源", name: "反查投诉账单的工单与根因",
    query: "账单 INV_001 近期被客户投诉，请反查指向这张账单的投诉工单及其根因标签。",
    gt: "MATCH (i:Invoice)<-[:DISPUTES_INVOICE]-(d:DisputeCase)-[:HAS_ROOT_CAUSE]->(r:RootCauseTag) WHERE i.invoice_id='INV_001' RETURN i.invoice_id AS invoice_id, d.dispute_case_id AS dispute_case_id, r.root_cause_tag_id AS root_cause_tag_id" },
  { code: "CYPHER-BIZ-004", theme: "投诉与争议溯源", name: "投诉账单到催收案件",
    query: "投诉工单 DIS_002 指向的账单若逾期未结清会进入催收；请查出该账单生成的应收项以及对应的催收案件。",
    gt: "MATCH (d:DisputeCase)-[:DISPUTES_INVOICE]->(i:Invoice)-[:GENERATES_RECEIVABLE]->(rec:ReceivableItem)-[:TRIGGERS_DUNNING]->(dc:DunningCase) WHERE d.dispute_case_id='DIS_002' RETURN i.invoice_id AS invoice_id, rec.receivable_item_id AS receivable_item_id, dc.dunning_case_id AS dunning_case_id" },
  { code: "CYPHER-BIZ-005", theme: "投诉与争议溯源", name: "客户被投诉账单的根因",
    query: "客户 CUS_001 的账单被投诉，请从客户出发找到被投诉账单对应的投诉工单及根因标签，用于回访解释。",
    gt: "MATCH (c:Customer)-[:OWNS_ACCOUNT]->(b:BillingAccount)-[:HAS_INVOICE]->(i:Invoice)<-[:DISPUTES_INVOICE]-(d:DisputeCase)-[:HAS_ROOT_CAUSE]->(r:RootCauseTag) WHERE c.customer_id='CUS_001' RETURN c.customer_id AS customer_id, i.invoice_id AS invoice_id, d.dispute_case_id AS dispute_case_id, r.root_cause_tag_id AS root_cause_tag_id" },

  // 主题2：欠费与催收链路
  { code: "CYPHER-BIZ-006", theme: "欠费与催收链路", name: "客户欠费到催收步骤",
    query: "客户 CUS_001 的账单长期未结清，请核查这笔欠费触发的催收案件当前处在哪个催收步骤。",
    gt: "MATCH (c:Customer)-[:OWNS_ACCOUNT]->(b:BillingAccount)-[:HAS_INVOICE]->(i:Invoice)-[:GENERATES_RECEIVABLE]->(rec:ReceivableItem)-[:TRIGGERS_DUNNING]->(dc:DunningCase)-[:HAS_DUNNING_STEP]->(ds:DunningStep) WHERE c.customer_id='CUS_001' RETURN c.customer_id AS customer_id, i.invoice_id AS invoice_id, rec.receivable_item_id AS receivable_item_id, dc.dunning_case_id AS dunning_case_id, ds.dunning_step_id AS dunning_step_id" },
  { code: "CYPHER-BIZ-007", theme: "欠费与催收链路", name: "应收项触发的催收步骤",
    query: "应收项 REC_002 触发的催收案件及其催收步骤分别是什么？",
    gt: "MATCH (rec:ReceivableItem)-[:TRIGGERS_DUNNING]->(dc:DunningCase)-[:HAS_DUNNING_STEP]->(ds:DunningStep) WHERE rec.receivable_item_id='REC_002' RETURN rec.receivable_item_id AS receivable_item_id, dc.dunning_case_id AS dunning_case_id, ds.dunning_step_id AS dunning_step_id" },
  { code: "CYPHER-BIZ-008", theme: "欠费与催收链路", name: "欠费应收项的核销分摊",
    query: "客户 CUS_002 对欠费有异议，请核查其账单产生的应收项被哪条核销分摊记录核销。",
    gt: "MATCH (c:Customer)-[:OWNS_ACCOUNT]->(b:BillingAccount)-[:HAS_INVOICE]->(i:Invoice)-[:GENERATES_RECEIVABLE]->(rec:ReceivableItem)-[:ALLOCATED_BY]->(pa:PaymentAllocation) WHERE c.customer_id='CUS_002' RETURN c.customer_id AS customer_id, i.invoice_id AS invoice_id, rec.receivable_item_id AS receivable_item_id, pa.payment_allocation_id AS payment_allocation_id" },
  { code: "CYPHER-BIZ-009", theme: "欠费与催收链路", name: "催收案件反查客户",
    query: "催收专员需要联系欠费客户，请根据催收案件 DUN_002 反查该笔催收对应的客户。",
    gt: "MATCH (dc:DunningCase)<-[:TRIGGERS_DUNNING]-(rec:ReceivableItem)<-[:GENERATES_RECEIVABLE]-(i:Invoice)<-[:HAS_INVOICE]-(b:BillingAccount)<-[:OWNS_ACCOUNT]-(c:Customer) WHERE dc.dunning_case_id='DUN_002' RETURN dc.dunning_case_id AS dunning_case_id, c.customer_id AS customer_id" },
  { code: "CYPHER-BIZ-010", theme: "欠费与催收链路", name: "欠费呆账核销记录",
    query: "审计需要确认客户 CUS_001 的欠费是否已被核销，请查出应收项关联的呆账核销记录。",
    gt: "MATCH (c:Customer)-[:OWNS_ACCOUNT]->(b:BillingAccount)-[:HAS_INVOICE]->(i:Invoice)-[:GENERATES_RECEIVABLE]->(rec:ReceivableItem)-[:WRITTEN_OFF_BY]->(w:WriteOffRecord) WHERE c.customer_id='CUS_001' RETURN c.customer_id AS customer_id, rec.receivable_item_id AS receivable_item_id, w.write_off_record_id AS write_off_record_id" },

  // 主题3：超套与资费核查
  { code: "CYPHER-BIZ-011", theme: "超套与资费核查", name: "用户号码超套事件与金额",
    query: "用户号码 SUB_001 反映话费异常，请核查其用量汇总下是否产生了超套事件以及超套金额。",
    gt: "MATCH (s:Subscriber)-[:AGGREGATES_USAGE]->(u:UsageSummary)-[:HAS_OVERAGE]->(o:OverageEvent) WHERE s.subscriber_id='SUB_001' RETURN s.subscriber_id AS subscriber_id, u.usage_summary_id AS usage_summary_id, o.overage_event_id AS overage_event_id, o.amount AS overage_amount" },
  { code: "CYPHER-BIZ-012", theme: "超套与资费核查", name: "号码套餐到阶梯规则",
    query: "计费运营需要核对用户号码 SUB_001 的套餐计费规则，请查出其资费计划、价格组件及阶梯规则。",
    gt: "MATCH (s:Subscriber)-[:SUBSCRIBED_TO]->(p:ProductOffering)-[:HAS_RATE_PLAN]->(r:RatePlan)-[:HAS_PRICE_COMPONENT]->(pc:PriceComponent)-[:HAS_TIER_RULE]->(t:TieredPricingRule) WHERE s.subscriber_id='SUB_001' RETURN s.subscriber_id AS subscriber_id, r.rate_plan_id AS rate_plan_id, pc.price_component_id AS price_component_id, t.tiered_pricing_rule_id AS tiered_pricing_rule_id" },
  { code: "CYPHER-BIZ-013", theme: "超套与资费核查", name: "号码套餐的套内额度",
    query: "用户号码 SUB_002 咨询套餐权益，请查询其套餐授予的套内额度有哪些。",
    gt: "MATCH (s:Subscriber)-[:SUBSCRIBED_TO]->(p:ProductOffering)-[:GRANTS_ALLOWANCE]->(a:AllowanceSpec) WHERE s.subscriber_id='SUB_002' RETURN s.subscriber_id AS subscriber_id, p.product_offering_id AS product_offering_id, a.allowance_spec_id AS allowance_spec_id" },
  { code: "CYPHER-BIZ-014", theme: "超套与资费核查", name: "用量汇总的详单批次",
    query: "计费稽核需要抽查用户号码 SUB_002 的用量明细，请找出其用量汇总对应的详单批次。",
    gt: "MATCH (s:Subscriber)-[:AGGREGATES_USAGE]->(u:UsageSummary)-[:HAS_CDR_BATCH]->(c:CDRBatchRef) WHERE s.subscriber_id='SUB_002' RETURN s.subscriber_id AS subscriber_id, u.usage_summary_id AS usage_summary_id, c.cdr_batch_ref_id AS cdr_batch_ref_id" },
  { code: "CYPHER-BIZ-015", theme: "超套与资费核查", name: "号码反查代付账户与客户",
    query: "用户号码 SUB_001 办理代付变更，请反查为其付费的计费账户及所属客户。",
    gt: "MATCH (s:Subscriber)<-[:PAYS_FOR_SUBSCRIBER]-(b:BillingAccount)<-[:OWNS_ACCOUNT]-(c:Customer) WHERE s.subscriber_id='SUB_001' RETURN s.subscriber_id AS subscriber_id, b.billing_account_id AS billing_account_id, c.customer_id AS customer_id" },

  // 主题4：账单明细与金额对账
  { code: "CYPHER-BIZ-016", theme: "账单明细与金额对账", name: "账单费用项及金额",
    query: "客户对账单 INV_002 的收费有疑问，请核查该账单的费用项及金额。",
    gt: "MATCH (i:Invoice)-[:HAS_LINE]->(l:InvoiceLine)-[:CONTAINS_CHARGE]->(c:ChargeItem) WHERE i.invoice_id='INV_002' RETURN i.invoice_id AS invoice_id, l.invoice_line_id AS invoice_line_id, c.charge_item_id AS charge_item_id, c.amount AS charge_amount" },
  { code: "CYPHER-BIZ-017", theme: "账单明细与金额对账", name: "账单税费行及金额",
    query: "财务核对账单 INV_001 的税费构成，请查询该账单对应的税费行及金额。",
    gt: "MATCH (i:Invoice)-[:HAS_TAX_LINE]->(t:TaxLine) WHERE i.invoice_id='INV_001' RETURN i.invoice_id AS invoice_id, t.tax_line_id AS tax_line_id, t.amount AS tax_amount" },
  { code: "CYPHER-BIZ-018", theme: "账单明细与金额对账", name: "账单折扣分摊及金额",
    query: "营销活动对账单 INV_002 做了折扣分摊，请查询该账单的折扣分摊记录及金额。",
    gt: "MATCH (i:Invoice)-[:HAS_DISCOUNT_ALLOC]->(d:DiscountAllocation) WHERE i.invoice_id='INV_002' RETURN i.invoice_id AS invoice_id, d.discount_allocation_id AS discount_allocation_id, d.amount AS discount_amount" },
  { code: "CYPHER-BIZ-019", theme: "账单明细与金额对账", name: "账单收款核销分摊",
    query: "出纳核对账单 INV_001 的收款去向，请查出该账单生成的应收项及对应的核销分摊记录。",
    gt: "MATCH (i:Invoice)-[:GENERATES_RECEIVABLE]->(rec:ReceivableItem)-[:ALLOCATED_BY]->(pa:PaymentAllocation) WHERE i.invoice_id='INV_001' RETURN i.invoice_id AS invoice_id, rec.receivable_item_id AS receivable_item_id, pa.payment_allocation_id AS payment_allocation_id" },
  { code: "CYPHER-BIZ-020", theme: "账单明细与金额对账", name: "账单逾期到催收步骤",
    query: "客服接到账单 INV_002 的逾期来电，请核查该账单的应收项触发的催收案件及催收步骤。",
    gt: "MATCH (i:Invoice)-[:GENERATES_RECEIVABLE]->(rec:ReceivableItem)-[:TRIGGERS_DUNNING]->(dc:DunningCase)-[:HAS_DUNNING_STEP]->(ds:DunningStep) WHERE i.invoice_id='INV_002' RETURN i.invoice_id AS invoice_id, rec.receivable_item_id AS receivable_item_id, dc.dunning_case_id AS dunning_case_id, ds.dunning_step_id AS dunning_step_id" },

  // 主题5：余额/信用/合同
  { code: "CYPHER-BIZ-021", theme: "余额/信用/合同", name: "客户信用额度",
    query: "信控经理核查客户 CUS_001 的授信情况，请查询其信用档案下的信用额度及金额。",
    gt: "MATCH (c:Customer)-[:HAS_CREDIT_PROFILE]->(cp:CreditProfile)-[:HAS_CREDIT_LIMIT]->(cl:CreditLimit) WHERE c.customer_id='CUS_001' RETURN c.customer_id AS customer_id, cp.credit_profile_id AS credit_profile_id, cl.credit_limit_id AS credit_limit_id, cl.amount AS credit_limit_amount" },
  { code: "CYPHER-BIZ-022", theme: "余额/信用/合同", name: "客户信用敞口",
    query: "客户 CUS_002 申请提高授信，请核查其信用档案下的信用敞口及金额。",
    gt: "MATCH (c:Customer)-[:HAS_CREDIT_PROFILE]->(cp:CreditProfile)-[:HAS_EXPOSURE]->(ce:CreditExposure) WHERE c.customer_id='CUS_002' RETURN c.customer_id AS customer_id, cp.credit_profile_id AS credit_profile_id, ce.credit_exposure_id AS credit_exposure_id, ce.amount AS credit_exposure_amount" },
  { code: "CYPHER-BIZ-023", theme: "余额/信用/合同", name: "余额账本抵扣优先级",
    query: "账户 BIL_001 的余额抵扣顺序需要核实，请查询该账户余额账本对应的抵扣优先级规则。",
    gt: "MATCH (b:BillingAccount)-[:HOLDS_BUCKET]->(bb:BalanceBucket)-[:FOLLOWS_PRIORITY]->(cp:ConsumptionPriorityRule) WHERE b.billing_account_id='BIL_001' RETURN b.billing_account_id AS billing_account_id, bb.balance_bucket_id AS balance_bucket_id, cp.consumption_priority_rule_id AS consumption_priority_rule_id" },
  { code: "CYPHER-BIZ-024", theme: "余额/信用/合同", name: "余额账本关联共享池",
    query: "集团客户咨询家庭共享余额，请核查账户 BIL_002 的余额账本关联的共享池。",
    gt: "MATCH (b:BillingAccount)-[:HOLDS_BUCKET]->(bb:BalanceBucket)-[:IN_SHARED_POOL]->(sp:SharedPool) WHERE b.billing_account_id='BIL_002' RETURN b.billing_account_id AS billing_account_id, bb.balance_bucket_id AS balance_bucket_id, sp.shared_pool_id AS shared_pool_id" },
  { code: "CYPHER-BIZ-025", theme: "余额/信用/合同", name: "账户合同下的里程碑",
    query: "客户就合同履约进度提出询问，请核查约束账户 BIL_001 的合同下有哪些里程碑。",
    gt: "MATCH (b:BillingAccount)-[:GOVERNED_BY_CONTRACT]->(ct:Contract)-[:HAS_MILESTONE]->(m:Milestone) WHERE b.billing_account_id='BIL_001' RETURN b.billing_account_id AS billing_account_id, ct.contract_id AS contract_id, m.milestone_id AS milestone_id" },
];

export const EXPECTATIONS = {
  "CYPHER-BIZ-001": { expected: "投诉工单 DIS_001 指向账单 INV_001，其账单行 INV_001 下的费用项为 CHA_001。", mustContain: ["INV_001", "CHA_001"] },
  "CYPHER-BIZ-002": { expected: "投诉工单 DIS_002 对应的根因标签为 ROO_002（RootCauseTag_示例_2）。", mustContain: ["ROO_002"] },
  "CYPHER-BIZ-003": { expected: "指向账单 INV_001 的投诉工单为 DIS_001，对应根因标签为 ROO_001。", mustContain: ["DIS_001", "ROO_001"] },
  "CYPHER-BIZ-004": { expected: "投诉工单 DIS_002 指向账单 INV_002，其生成的应收项为 REC_002，触发的催收案件为 DUN_002。", mustContain: ["REC_002", "DUN_002"] },
  "CYPHER-BIZ-005": { expected: "客户 CUS_001 名下账单 INV_001 对应的投诉工单为 DIS_001，根因标签为 ROO_001。", mustContain: ["DIS_001", "ROO_001"] },
  "CYPHER-BIZ-006": { expected: "客户 CUS_001 的欠费触发的催收案件为 DUN_001，对应催收步骤为 DUN_001。", mustContain: ["DUN_001"] },
  "CYPHER-BIZ-007": { expected: "应收项 REC_002 触发的催收案件为 DUN_002，对应催收步骤为 DUN_002。", mustContain: ["REC_002", "DUN_002"] },
  "CYPHER-BIZ-008": { expected: "客户 CUS_002 的账单 INV_002 生成的应收项 REC_002，由核销分摊记录 PAY_002 核销。", mustContain: ["PAY_002"] },
  "CYPHER-BIZ-009": { expected: "催收案件 DUN_002 对应的客户为 CUS_002。", mustContain: ["DUN_002", "CUS_002"] },
  "CYPHER-BIZ-010": { expected: "客户 CUS_001 的应收项 REC_001 关联的呆账核销记录为 WRI_001。", mustContain: ["WRI_001"] },
  "CYPHER-BIZ-011": { expected: "用户号码 SUB_001 的用量汇总 USA_001 下产生了超套事件 OVE_001，超套金额 29.50 元。", mustContain: ["OVE_001", "29.50"] },
  "CYPHER-BIZ-012": { expected: "用户号码 SUB_001 的套餐 PRO_001 对应资费计划 RAT_001、价格组件 PRI_001、阶梯规则 TIE_001。", mustContain: ["RAT_001", "PRI_001", "TIE_001"] },
  "CYPHER-BIZ-013": { expected: "用户号码 SUB_002 的套餐 PRO_002 授予的套内额度为 ALL_002。", mustContain: ["ALL_002"] },
  "CYPHER-BIZ-014": { expected: "用户号码 SUB_002 的用量汇总 USA_002 对应详单批次 CDR_002。", mustContain: ["CDR_002"] },
  "CYPHER-BIZ-015": { expected: "用户号码 SUB_001 的付费账户为 BIL_001，所属客户为 CUS_001。", mustContain: ["BIL_001", "CUS_001"] },
  "CYPHER-BIZ-016": { expected: "账单 INV_002 的账单行对应费用项 CHA_002，金额 59.00 元。", mustContain: ["CHA_002", "59.00"] },
  "CYPHER-BIZ-017": { expected: "账单 INV_001 的税费行为 TAX_001，金额 29.50 元。", mustContain: ["TAX_001", "29.50"] },
  "CYPHER-BIZ-018": { expected: "账单 INV_002 的折扣分摊记录为 DIS_002，金额 59.00 元。", mustContain: ["DIS_002", "59.00"] },
  "CYPHER-BIZ-019": { expected: "账单 INV_001 生成的应收项 REC_001 对应核销分摊记录 PAY_001。", mustContain: ["REC_001", "PAY_001"] },
  "CYPHER-BIZ-020": { expected: "账单 INV_002 的应收项 REC_002 触发催收案件 DUN_002 及催收步骤 DUN_002。", mustContain: ["REC_002", "DUN_002"] },
  "CYPHER-BIZ-021": { expected: "客户 CUS_001 信用档案下的信用额度为 CRE_001，金额 29.50 元。", mustContain: ["CRE_001", "29.50"] },
  "CYPHER-BIZ-022": { expected: "客户 CUS_002 信用档案下的信用敞口为 CRE_002，金额 59.00 元。", mustContain: ["CRE_002", "59.00"] },
  "CYPHER-BIZ-023": { expected: "账户 BIL_001 的余额账本为 BAL_001，对应的抵扣优先级规则为 CON_001（优先级 1）。", mustContain: ["BAL_001", "CON_001"] },
  "CYPHER-BIZ-024": { expected: "账户 BIL_002 的余额账本 BAL_002 关联共享池 SHA_002。", mustContain: ["SHA_002"] },
  "CYPHER-BIZ-025": { expected: "约束账户 BIL_001 的合同 CON_001 下有里程碑 MIL_001。", mustContain: ["MIL_001"] },
};
for (const c of cases) {
  const e = EXPECTATIONS[c.code];
  c.expected = e.expected;
  c.mustContain = e.mustContain;
}

export async function executeCypher(query) {
  const res = await fetch("http://127.0.0.1:8004/execute", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const data = await res.json();
  return { status: res.status, ...data };
}
export async function runAgent(query) {
  const t0 = Date.now();
  const res = await fetch("http://127.0.0.1:8006/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  const data = await res.json();
  return { status: res.status, wall_ms: Date.now() - t0, ...data };
}

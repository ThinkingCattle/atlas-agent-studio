// Metadata maps account-level observations to a unit and a reduction, never to a question string.
export const fields = {};
export const put = (key, label, unit, kinds, fn, formula) => {
  fields[key] = { label, unit, kinds: kinds.split(' '), fn, formula };
};
const asRows = (a, k) => a.flatMap((x) => x[k] || []);
const num = (rows, field) => rows.reduce((s, r) => s + r[field], 0);
const distinct = (rows, f) => new Set(rows.map((x) => x[f])).size;
const defs = `
bill 含税账单 Invoice
base 固定月租 InvoiceLine a BASE
out 套餐外费 InvoiceLine a EXTRA
disc 账单优惠 DiscountAllocation
tax 税额 TaxBill
summary 汇总金额 StatementSummary
void 作废单 Invoice n * VOID
taxlines 税明细 TaxLine
taxfield 明细行税 InvoiceLine t
taxsum 汇总税额 BillTaxSummary
taxbase 月租税 InvoiceLine t BASE
taxextra 超套税 InvoiceLine t EXTRA
taxdisc 优惠抵税 InvoiceLine -t REBATE
detail 明细含税 InvoiceLine g
fees 计费项含税 ChargeItem g
discfee 负向优惠额 ChargeItem -a REBATE
disctotal 汇总优惠 BillDiscountSummary
issued 已开票额 TaxInvoice a ISSUED
issuedn 开票张数 TaxInvoice n ISSUED
issuedtax 票载税额 TaxInvoice t ISSUED
paid 成功缴款 PaymentTransaction
pays 成功笔数 PaymentTransaction n
failed 失败次数 PaymentTransaction n * FAILED
failedamt 失败尝试额 PaymentTransaction a * FAILED
paydetail 支付明细 PaymentDetail
payevent 支付流水 FinancialTransaction a PAYMENT
refund 到账退款 RefundRecord
refn 到账笔数 RefundRecord n
refundrow 退款明细 RefundDetail
wait 退款处理中 RefundRecord a * PENDING
fulfilled 履约到账 RefundFulfillment
allocated 已分配 PaymentAllocation
write 交易核销 WriteOffRecord
writerow 核销明细 WriteOffDetail
adjust 调账净额 Adjustment
adjustrow 调账明细 AdjustmentDetail
transfer 转出额 TransferRecord
transferrow 转出明细 TransferDetail
depapply 押金申请 DepositApplication
deppaid 押金实收 DepositPayment
deprelease 押金释放 DepositRelease
depdue 押金挂账 DepositApplicationArrear
open 未清金额 OpenItem
receivable 未结应收 ReceivableItem
wrAR 应收侧核销 WrittenOffArrearDetail
ardetail 应收未清明细 ReceivableFeeDetail
disputed 异议总额 DisputeCase
caseN 异议笔数 DisputeCase n
pendingN 待处理笔数 DisputeCase n OPEN
pendingAmt 待处理异议款 DisputeCase a OPEN
disputeline 异议明细 DisputeLineItem
freeze 争议冻结额 DisputeArrear
duns 催缴单数 DunningCase n
dun 催缴额 DunningCase
targets 催缴户数 DunningTarget h
todo 待执行 PendingDunningOrderView n * PENDING
notified 已发通知 DunningActionLog n NOTICE_SENT
usage 总用量 UsageSummary u
quota 免费配额 ResourceQuota u
used 免费抵扣 ResourcePaymentDetail u
debit 资源扣减 ResourceDeduction u
free 剩余免费量 FreeResourceInstance u
gift 发放量 ResourceGift u
plangift 套餐赠量 PlanGift u
giftprice 规则赠量 GiftPricePlan u
monthly 方案月租 MonthlyPricePlan
rent 计费月租 MonthlyRentalCharge
plan 在用套餐原价 ProductOffering a PRO,STD
pro 尊享份数 ProductOffering n PRO
planoff 规则优惠 FeeDiscountPlan
rebate 返利记录 RebateInstance
rebatedetail 返利明细 RebateDetail
stages 计费节点 Milestone n
late 延期节点 Milestone n LATE
latefee 延期节点款 Milestone a LATE
stageamt 节点款 Milestone
deliver 交付项 MilestoneDeliverable n
delLate 延期交付项 MilestoneDeliverable n LATE
balance 结余 BalanceSnapshot
bucket 账本合计 BalanceBucket
main 本金 MainMoneyLedger
bonus 赠款结余 BonusMoneyLedger
mainadj 本金调整 MainLedgerAdjustment
bonusadj 赠款调整 BonusLedgerAdjustment
mtransfer 本金转出 MainLedgerTransfer
btransfer 赠款转出 BonusLedgerTransfer
moneygift 赠款发放 MoneyGift
initial 基础授信 InitialCredit
temp 临时额度 TemporaryCredit
limit 当前额度 CreditLimit
creditadj 额度变更 CreditAdjustment
capused 限额累计 PaymentLimitAccumulator
amountded 资金扣减 AmountDeduction
`;
const counts = {
  void: '张',
  issuedn: '张',
  failed: '次',
  targets: '户',
  pro: '份',
  stages: '个',
  late: '个',
  deliver: '项',
  delLate: '项',
  duns: '单',
  todo: '单',
  notified: '条',
};
for (const line of defs.trim().split('\n')) {
  const [key, label, kind, op = 'a', cat = '*', state = 'OK'] = line.split(' ');
  const unit = op === 'u' ? 'MB' : op === 'h' || op === 'n' ? counts[key] || '笔' : '元';
  const desc = {
    a: '金额求和',
    '-a': '负向金额取反后求和',
    t: '行税额求和',
    '-t': '税额冲减取反后求和',
    g: '逐行金额与行税额之和',
    n: '有效记录计数',
    h: '账户去重计数',
    u: '用量求和',
  }[op];
  put(
    key,
    label,
    unit,
    kind,
    (a) => {
      const r = asRows(a, kind).filter(
        (x) => x.state === state && (cat === '*' || cat.split(',').includes(x.category)),
      );
      if (op === 'n') return r.length;
      if (op === 'h') return distinct(r, 'acct');
      if (op === 'g') return num(r, 'amount') + num(r, 'tax');
      return (
        (op.startsWith('-') ? -1 : 1) * num(r, op === 'u' ? 'units' : op.endsWith('t') ? 'tax' : 'amount')
      );
    },
    desc + ' · ' + state + (cat === '*' ? '' : ' / ' + cat),
  );
}
put(
  'people',
  '用号人数',
  '人',
  'Employee Subscriber',
  (a) =>
    distinct(
      a.filter((r) => r.Subscriber.length),
      'staff',
    ),
  '企业有效用号员工按工号去重',
);
put(
  'lines',
  '结算户数',
  '户',
  'BillingAccount',
  (a) => distinct(asRows(a, 'BillingAccount'), 'acct'),
  '企业当期结算户去重',
);
const textMetric = (key, label, kinds, fn, formula) => put(key, label, '', kinds, fn, formula);
const uniq = (l) => [...new Set(l)].sort().join('、') || '未查到记录';
for (const [key, label, kinds, fn] of [
  ['home', '结算归属', 'BillingAccount', (x) => x.deptName],
  ['groups', '协作群', 'SubscriberGroup SubscriberGroupMembership', (x) => x.groups],
  ['views', '管理视图', 'OrganizationPerspectiveView', (x) => x.views],
  ['device', '设备登记', 'DeviceEnrollment', (x) => x.deviceName],
])
  textMetric(key, label, kinds, (a) => uniq(a.flatMap(fn)), '按本期企业目录关联，展示同一员工全部匹配记录');
const textDefs = [
  ['channel', '支付方式', 'PaymentMethod', { WIRE: '转账', CARD: '刷卡' }],
  ['aging', '账龄标记', 'AgingBucket', { DUE: '已到期', CURRENT: '本期' }],
  ['step', '催缴步骤', 'DunningStep', { REMINDER: '提醒', CHECK: '核查' }],
  ['arrange', '开票方式', 'InvoiceArrangement', { COMBINED: '合并开票' }],
  ['taxkind', '税务登记', 'TaxProfile', { VAT: '增值税' }],
  ['tariff', '资费规则', 'TariffDiscountPlan', { VOLUME_TIER: '按量分档' }],
  ['shared', '共享登记', 'ResourceRelation SharedPool', { SHARED: '共享', ORG: '组织池' }],
  ['rule', '用量规则', 'FreeResourceUsageRule FreeResourceType', { NORMAL: '已登记，细则未给出' }],
  ['eligible', '适用范围', 'EligibilityRule', { CORPORATE: '企业' }],
  [
    'priceunit',
    '计价方式',
    'UsagePricePlan RatePlan PriceComponent',
    { PER_MB: '按 MB', VOLUME: '按量', DATA: '数据业务' },
  ],
  [
    'tier',
    '套餐档位',
    'OfferingPropertyDefinition OfferingPropertyValue',
    { STD: '标准', PRO: '尊享', SERVICE_LEVEL: '服务等级' },
  ],
  ['prorate', '折算方式', 'ProrationRule', { BY_DAY: '按天' }],
  [
    'schedule',
    '协议计划',
    'CommitmentSchedule MilestoneAgreement',
    { ACCEPTANCE: '按验收', NORMAL: '有计费协议' },
  ],
];
for (const [key, label, kinds, lookup] of textDefs)
  textMetric(
    key,
    label,
    kinds,
    (a) => uniq(kinds.split(' ').flatMap((k) => asRows(a, k).map((r) => lookup[r.category] || '规则待核'))),
    '按结算户核对当期登记或规则，缺失只标未查到',
  );
put(
  'level',
  '档位门槛',
  'MB',
  'TieredPricingRule',
  (a) => asRows(a, 'TieredPricingRule')[0]?.units ?? null,
  '单户计价档位的配置值',
);
for (const [key, label, relation, tag, explain] of [
  ['dependency', '基础语音', 'DEPENDS_ON_OFFER', 'VOICE_BASE', '存在依附，不能直接移除'],
  ['conflict', '独立流量包', 'EXCLUDES_OFFER', 'STANDALONE_DATA', '与现有套餐互斥'],
  ['retired', '旧流量包', 'REPLACES_OFFER', 'LEGACY_DATA', '已替换，目录标为退役'],
])
  textMetric(
    key,
    label,
    'ProductOffering OfferingVersion OfferingPlan Subscription',
    (a) => {
      const hit = a.some((x) =>
        x.links.some(
          (r) =>
            r.kind === relation &&
            x.ProductOffering.some((v) => v.id === r.src && ['STD', 'PRO'].includes(v.category)) &&
            x.ProductOffering.some(
              (v) => v.id === r.dst && v.category === tag && (key !== 'retired' || v.state === 'RETIRED'),
            ),
        ),
      );
      return hit ? explain : '缺少关系证据';
    },
    '当期订购的有效产品沿 ' + relation + ' 检查对应目录项及其状态',
  );
const ratio = (a, b) => (b ? (100 * a) / b : null);
function derived(key, label, unit, keys, fn, desc) {
  const deps = keys.split(' ');
  put(
    key,
    label,
    unit,
    [...new Set(deps.flatMap((x) => fields[x].kinds))].join(' '),
    (a, ctx) => fn(...deps.map((x) => fields[x].fn(a, ctx)), ctx),
    desc,
  );
}
derived('net', '税前费用', '元', 'detail taxfield', (x, y) => x - y, '含税明细合计 − 行税额');
derived('pre', '税前原价', '元', 'base out', (x, y) => x + y, '月租 + 套餐外费');
derived('per', '人均费用', '元/人', 'bill people', (x, y) => (y ? x / y : null), '含税总费用 ÷ 去重使用人数');
derived('avg', '户均费用', '元/户', 'bill lines', (x, y) => (y ? x / y : null), '含税总费用 ÷ 付费账户数');
derived('mbper', '人均用量', 'MB/人', 'usage people', (x, y) => (y ? x / y : null), '总用量 ÷ 去重使用人数');
derived(
  'gbcost',
  '综合成本',
  '元/GB',
  'bill usage',
  (x, y) => (y ? (x * 1024) / y : null),
  '含税总费 × 1024 ÷ MB。含固定费，不代表合同单价',
);
derived('netpaid', '净缴款', '元', 'paid refund', (x, y) => x - y, '成功缴款 − 到账退款');
derived('gap', '本金余缺', '元', 'main open', (x, y) => x - y, '企业账面本金 − 未清金额，负数表示缺口');
derived('beyond', '未抵扣量', 'MB', 'usage used', (x, y) => x - y, '总用量 − 免费量抵扣，不等于收费流量');
derived('save10', '假设节省', '元', 'out', (x) => x * 0.1, '税前套餐外费 × 10%，不含税额影响');
for (const [k, l, a, b] of [
  ['taxpct', '税占比', 'tax', 'bill'],
  ['basepct', '月租占比', 'base', 'bill'],
  ['outpct', '超套占比', 'out', 'bill'],
  ['discpct', '折扣力度', 'disc', 'pre'],
  ['netpct', '净缴覆盖率', 'netpaid', 'bill'],
  ['invpct', '开票覆盖率', 'issued', 'bill'],
  ['usepct', '免费量利用率', 'used', 'quota'],
  ['latepct', '延期占比', 'late', 'stages'],
  ['bonuspct', '赠款占比', 'bonus', 'balance'],
  ['creditratio', '未清占额度', 'open', 'limit'],
])
  derived(k, l, '%', a + ' ' + b, ratio, fields[a].label + ' ÷ ' + fields[b].label + ' × 100%');
derived(
  'pct',
  '占全司',
  '%',
  'bill',
  (x, ctx) => ratio(x, ctx.total),
  '当前范围含税金额 ÷ 全司同月含税账单 × 100%',
);
for (const n of [150, 180, 800, 900, 1000, 7500, 7800, 8000])
  derived('B' + n, '预算余缺', '元', 'bill', (x) => 100 * n - x, n + ' 元 − 含税金额，负数表示超出');
export const amount = (k) => fields[k].unit.startsWith('元');
export function format(k, v, change = false) {
  if (v == null) return '无可比分母';
  if (typeof v === 'string') return v;
  const unit = fields[k].unit;
  const decimal = amount(k) || ['%', 'MB/人'].includes(unit);
  const x = amount(k) ? v / 100 : v;
  return (
    (change && x > 0 ? '+' : '') +
    (decimal ? ((Math.sign(x) * Math.round((Math.abs(x) + 1e-9) * 100)) / 100).toFixed(2) : String(x)) +
    (change && unit === '%' ? '个百分点' : unit)
  );
}
put(
  'usageLines',
  '有用量记录的户数',
  '户',
  'UsageSummary',
  (a) => distinct(asRows(a, 'UsageSummary'), 'acct'),
  '按当期数据用量记录的结算户去重，零量记录也纳入',
);

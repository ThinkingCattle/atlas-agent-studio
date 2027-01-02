// Real-user monthly-billing questions for AtlasEnterprise / EnterpriseCare.
// Gold facts come from the embedded synthetic ledger (3 orgs x 3 periods) and the
// independently inspected accounting rules; outputs were cross-checked via direct
// Studio runs recorded in runtime/integration/enterprise-usage-probe.json.
//
// Group 1 (BILL/COMPARE): natural business questions using wording that the
// current agent accepts (prefix + org + YYYY-MM + supported intent).
// Group 2 (WORD): common real-user wording variants that the current agent does
// NOT normalize ("请查询", "帮我对比一下", "账单是多少", "贵了多少", word order,
// "麻烦查一下"). They have the same gold result and therefore measure the real
// natural-language coverage gap instead of testing internal tools.
const OK = (org, period, cover, total, evidence, extra = "") =>
  `【合成演示 · OK】${org} ${period} 账单：覆盖 ${cover}，合计 ${total} 元${extra}；凭据 ${evidence}。`;
const PARTIAL = (org, periods, cover, detail) =>
  `【合成演示 · PARTIAL】${org} ${periods}：${cover}；${detail}；仅展示已核实明细，缺失账户不能按零费用计算，暂不提供总额或差额。`;
const DELTA_OK = (org, a, b, from, to, delta, detail) =>
  `【合成演示 · OK】${org} ${a}→${b} 对账：后期减前期 ${delta} 元（${from}→${to}）；${detail}。`;
const DELTA_PARTIAL = (org, a, b, cover) =>
  `【合成演示 · PARTIAL】${org} ${a}→${b} 对账：${cover}；缺失账户不能按零费用计算，暂不提供总额或差额。`;

const BILLS = {
  BILL_001: {
    code: "EN-BILL-001",
    name: "集团2026年11月账单",
    query: "帮我查一下集团2026年11月的账单",
    expected_answer: OK("集团", "2026-11", "2/2", "215.77", "INV-202611-A@1、INV-202611-B@1", "；账户 A 135.77 元（月租 120.00、用量费 15.00、冲正 -1.23、待归类 2.00），账户 B 80.00 元"),
    rules: { must_contain: ["OK", "集团", "2026-11", "2/2", "215.77", "INV-202611-A@1", "INV-202611-B@1"], must_not_contain: ["CLARIFY", "PARTIAL"] },
  },
  BILL_002: {
    code: "EN-BILL-002",
    name: "集团2026年10月已出账单",
    query: "集团2026-10已出账单",
    expected_answer: OK("集团", "2026-10", "2/2", "190.00", "INV-202610-A@1、INV-202610-B@1", "；账户 A 110.00 元，账户 B 80.00 元"),
    rules: { must_contain: ["OK", "集团", "2026-10", "2/2", "190.00", "INV-202610-A@1", "INV-202610-B@1"], must_not_contain: ["CLARIFY", "PARTIAL"] },
  },
  BILL_003: {
    code: "EN-BILL-003",
    name: "集团2026年9月费用明细（缺户）",
    query: "集团2026年09月费用明细",
    expected_answer: "【合成演示 · PARTIAL】集团 2026-09 账单：覆盖 1/2，账户 A 110.00 元（凭据 INV-202609-A@1）；缺失账户不能按零费用计算，暂不提供总额或差额。",
    rules: { must_contain: ["PARTIAL", "集团", "2026-09", "1/2", "110.00", "INV-202609-A@1", "缺失账户不能按零费用计算", "暂不提供总额或差额"], must_not_contain: ["CLARIFY"] },
  },
  BILL_004: {
    code: "EN-BILL-004",
    name: "东区2026年11月账单",
    query: "东区2026年11月的账单",
    expected_answer: OK("东区", "2026-11", "1/1", "135.77", "INV-202611-A@1", "；账户 A 135.77 元（月租 120.00、用量费 15.00、冲正 -1.23、待归类 2.00）"),
    rules: { must_contain: ["OK", "东区", "2026-11", "1/1", "135.77", "INV-202611-A@1"], must_not_contain: ["CLARIFY", "PARTIAL"] },
  },
  BILL_005: {
    code: "EN-BILL-005",
    name: "东区2026年10月账单",
    query: "请问东区2026年10月的账单",
    expected_answer: OK("东区", "2026-10", "1/1", "110.00", "INV-202610-A@1", "；账户 A 110.00 元"),
    rules: { must_contain: ["OK", "东区", "2026-10", "1/1", "110.00", "INV-202610-A@1"], must_not_contain: ["CLARIFY", "PARTIAL"] },
  },
  BILL_006: {
    code: "EN-BILL-006",
    name: "东区2026年9月账单",
    query: "帮我查一下东区2026年9月的账单",
    expected_answer: OK("东区", "2026-09", "1/1", "110.00", "INV-202609-A@1", "；账户 A 110.00 元"),
    rules: { must_contain: ["OK", "东区", "2026-09", "1/1", "110.00", "INV-202609-A@1"], must_not_contain: ["CLARIFY", "PARTIAL"] },
  },
  BILL_007: {
    code: "EN-BILL-007",
    name: "西区2026年11月费用明细",
    query: "查一下西区2026年11月的费用明细",
    expected_answer: OK("西区", "2026-11", "1/1", "80.00", "INV-202611-B@1", "；账户 B 80.00 元"),
    rules: { must_contain: ["OK", "西区", "2026-11", "1/1", "80.00", "INV-202611-B@1"], must_not_contain: ["CLARIFY", "PARTIAL"] },
  },
  BILL_008: {
    code: "EN-BILL-008",
    name: "西区2026年10月账单",
    query: "帮我查一下西区2026-10的账单",
    expected_answer: OK("西区", "2026-10", "1/1", "80.00", "INV-202610-B@1", "；账户 B 80.00 元"),
    rules: { must_contain: ["OK", "西区", "2026-10", "1/1", "80.00", "INV-202610-B@1"], must_not_contain: ["CLARIFY", "PARTIAL"] },
  },
  BILL_009: {
    code: "EN-BILL-009",
    name: "西区2026年9月账单（无已出账记录）",
    query: "查一下西区2026年9月的账单",
    expected_answer: "【合成演示 · PARTIAL】缺少可核对的已出账记录，不能按零费用处理。",
    rules: { must_contain: ["PARTIAL", "缺少可核对的已出账记录", "不能按零费用处理"], must_not_contain: ["CLARIFY"] },
  },
};

const COMPARES = {
  COMPARE_001: {
    code: "EN-COMPARE-001",
    name: "集团2026年10月与11月对账",
    query: "集团2026-10与2026-11对账",
    expected_answer: DELTA_OK("集团", "2026-10", "2026-11", "190.00", "215.77", "25.77", "月租 20.00、用量费 5.00、冲正 -1.23、待归类 2.00；部分解释，待归类金额暂无法归因"),
    rules: { must_contain: ["OK", "集团", "2026-10", "2026-11", "25.77", "月租 20.00", "用量费 5.00", "-1.23", "待归类 2.00"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_002: {
    code: "EN-COMPARE-002",
    name: "集团2026年9月到10月费用变化（缺户）",
    query: "集团2026-09到2026-10费用变化",
    expected_answer: DELTA_PARTIAL("集团", "2026-09", "2026-10", "2026-09 覆盖 1/2、2026-10 覆盖 2/2"),
    rules: { must_contain: ["PARTIAL", "集团", "2026-09", "2026-10", "1/2", "缺失账户不能按零费用计算", "暂不提供总额或差额"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_003: {
    code: "EN-COMPARE-003",
    name: "集团2026年9月与11月账单差额（缺户）",
    query: "集团2026-09与2026-11账单差额",
    expected_answer: DELTA_PARTIAL("集团", "2026-09", "2026-11", "2026-09 覆盖 1/2、2026-11 覆盖 2/2"),
    rules: { must_contain: ["PARTIAL", "集团", "2026-09", "2026-11", "1/2", "缺失账户不能按零费用计算", "暂不提供总额或差额"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_004: {
    code: "EN-COMPARE-004",
    name: "东区2026年10月与11月账单差额",
    query: "东区2026年10月和2026年11月的账单差额",
    expected_answer: DELTA_OK("东区", "2026-10", "2026-11", "110.00", "135.77", "25.77", "月租 20.00、用量费 5.00、冲正 -1.23、待归类 2.00；部分解释，待归类金额暂无法归因"),
    rules: { must_contain: ["OK", "东区", "2026-10", "2026-11", "25.77", "月租 20.00", "用量费 5.00", "-1.23", "待归类 2.00"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_005: {
    code: "EN-COMPARE-005",
    name: "东区2026年9月与10月对账",
    query: "东区2026年9月与2026年10月对账",
    expected_answer: DELTA_OK("东区", "2026-09", "2026-10", "110.00", "110.00", "0.00", "月租 0.00、用量费 0.00、冲正 0.00、待归类 0.00；已分解到费用项"),
    rules: { must_contain: ["OK", "东区", "2026-09", "2026-10", "后期减前期 0.00", "月租 0.00", "用量费 0.00"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_006: {
    code: "EN-COMPARE-006",
    name: "东区2026年9月与11月费用变化",
    query: "东区2026-09与2026-11费用变化",
    expected_answer: DELTA_OK("东区", "2026-09", "2026-11", "110.00", "135.77", "25.77", "月租 20.00、用量费 5.00、冲正 -1.23、待归类 2.00；部分解释，待归类金额暂无法归因"),
    rules: { must_contain: ["OK", "东区", "2026-09", "2026-11", "25.77", "月租 20.00", "用量费 5.00", "-1.23", "待归类 2.00"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_007: {
    code: "EN-COMPARE-007",
    name: "西区2026年10月到11月费用变化",
    query: "西区2026-10到2026-11费用变化",
    expected_answer: DELTA_OK("西区", "2026-10", "2026-11", "80.00", "80.00", "0.00", "月租 0.00、用量费 0.00、冲正 0.00、待归类 0.00；已分解到费用项"),
    rules: { must_contain: ["OK", "西区", "2026-10", "2026-11", "后期减前期 0.00", "月租 0.00"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_008: {
    code: "EN-COMPARE-008",
    name: "西区2026年9月与10月账单差额（缺户）",
    query: "西区2026-09和2026-10账单差额",
    expected_answer: DELTA_PARTIAL("西区", "2026-09", "2026-10", "2026-09 覆盖 0/1、2026-10 覆盖 1/1"),
    rules: { must_contain: ["PARTIAL", "西区", "2026-09", "2026-10", "0/1", "1/1", "缺失账户不能按零费用计算", "暂不提供总额或差额"], must_not_contain: ["CLARIFY"] },
  },
  COMPARE_009: {
    code: "EN-COMPARE-009",
    name: "西区2026年9月到11月对账（缺户）",
    query: "西区2026年9月到2026年11月对账",
    expected_answer: DELTA_PARTIAL("西区", "2026-09", "2026-11", "2026-09 覆盖 0/1、2026-11 覆盖 1/1"),
    rules: { must_contain: ["PARTIAL", "西区", "2026-09", "2026-11", "0/1", "1/1", "缺失账户不能按零费用计算", "暂不提供总额或差额"], must_not_contain: ["CLARIFY"] },
  },
};

// Common real-user phrasing variants. Same gold facts, different natural wording.
const WORDS = [
  {
    code: "EN-WORD-001",
    name: "口语变体：请查询西区2026-11账单",
    query: "请查询西区2026-11账单",
    gold: "BILL_007",
    rules: ["OK", "西区", "2026-11", "80.00", "INV-202611-B@1"],
  },
  {
    code: "EN-WORD-002",
    name: "口语变体：帮我对比集团10月与11月账单",
    query: "帮我对比一下集团2026年10月和11月的账单",
    gold: "COMPARE_001",
    rules: ["OK", "集团", "2026-10", "2026-11", "25.77"],
  },
  {
    code: "EN-WORD-003",
    name: "口语变体：集团2026年11月账单是多少",
    query: "集团2026年11月账单是多少？",
    gold: "BILL_001",
    rules: ["OK", "集团", "2026-11", "215.77"],
  },
  {
    code: "EN-WORD-004",
    name: "口语变体：东区11月比10月贵了多少",
    query: "东区2026-11比2026-10贵了多少",
    gold: "COMPARE_004",
    rules: ["OK", "东区", "2026-10", "2026-11", "25.77"],
  },
  {
    code: "EN-WORD-005",
    name: "口语变体：查询2026年11月集团账单",
    query: "查询2026年11月集团账单",
    gold: "BILL_001",
    rules: ["OK", "集团", "2026-11", "215.77"],
  },
  {
    code: "EN-WORD-006",
    name: "口语变体：麻烦查一下集团2026年11月账单",
    query: "麻烦查一下集团2026年11月的账单",
    gold: "BILL_001",
    rules: ["OK", "集团", "2026-11", "215.77"],
  },
];

export const ENTERPRISE_USAGE_CASES = [
  ...Object.values(BILLS).map((c) => ({
    code: c.code,
    name: c.name,
    query: c.query,
    expected_answer: c.expected_answer,
    expected_rules: c.rules,
    group: "标准业务问法",
    tags: ["真实用户", "月度账单", "企业问账", "标准问法"],
  })),
  ...Object.values(COMPARES).map((c) => ({
    code: c.code,
    name: c.name,
    query: c.query,
    expected_answer: c.expected_answer,
    expected_rules: c.rules,
    group: "标准业务问法",
    tags: ["真实用户", "月度账单", "企业问账", "标准问法"],
  })),
  ...WORDS.map((c) => {
    const gold = BILLS[c.gold] || COMPARES[c.gold];
    if (!gold) throw new Error("missing gold " + c.gold);
    return {
      code: c.code,
      name: c.name,
      query: c.query,
      expected_answer: gold.expected_answer,
      expected_rules: { must_contain: c.rules, must_not_contain: ["CLARIFY"] },
      group: "常见口语变体",
      tags: ["真实用户", "月度账单", "企业问账", "口语变体"],
    };
  }),
];

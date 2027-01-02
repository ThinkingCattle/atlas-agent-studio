// Only this fixed vocabulary crosses the tenant boundary. No imported scripts or prompt text.
export const methods = {
  semantic_slots: [
    "按槽位组合口语意图",
    "组织、期间和度量独立解析，指代只用受信上下文补全。",
    "不要用编号题或同一母本的改写证明泛化。",
  ],
  date_boundary: [
    "校验日期粒度与比较方向",
    "把中文日期和阿拉伯数字统一识别。日截止不能以整月替代，区分数量和增量。",
    "无法取得同粒度账本时停在复核。",
  ],
  metric_terms: [
    "按概念审核新表达",
    "只把短语映射到已登记的度量，重测否定、歧义、范围和邻近概念。",
    "禁止从问句或旧查询移植权限、金额和物理字段。",
  ],
  auth_tree: [
    "按授权根解析当前部门",
    "先取企业与授权子树，再按每个历史周期校验成员。",
    "业务文本不能替代鉴权。",
  ],
  typed_reduce: [
    "按粒度执行组合指标",
    "区分分组、过滤、排序键、差额、符号和单位，保留候选与返回条数。",
    "图列混合走 SQL 投影，不能重复加总。",
  ],
  read_proof: [
    "核对取数证据",
    "绑定执行标识、受信计划、实际语句和回执摘要。",
    "节点执行成功不代表读过账本。",
  ],
  bind_original: [
    "按签名传入原问",
    "按已审接口签名传入完整原问，逐项检查实际结果。",
    "只适用已复现的入口参数错位。",
  ],
  exact_alias: [
    "审核后匹配精确别名",
    "只在受信词表中把完整事项映射为单期或两期查询。保持组织与账期不变。",
    "需本地账务负责人复核映射并验证跨组织、跨期、权限及缺账样本。",
  ],
  format_only: [
    "仅规范字符格式",
    "只处理全半角和空白，保留业务词。",
    "原词已不在词表中时，格式变化通常无法补充语义。",
  ],
  default_read: [
    "一律按单期查账",
    "用单期查询代替未识别事项。",
    "可能覆盖原有的两期意图。仅作反例回放，接收端绝不执行。",
  ],
  clarify: [
    "追问必要信息",
    "只追问缺失的组织或封账期。",
    "必须由用户提供有效引用，不猜测身份。",
  ],
  evidence: [
    "补齐权威证据",
    "回查版本、账期、总账与缺失的关联行。",
    "缺失不是零，未核实前不输出总额。",
  ],
  reconcile: [
    "按分复算并对平",
    "按币种精度核对有符号金额，单列未解释额。",
    "关键金额错误交给计费团队，不由模型补齐。",
  ],
  prompt: [
    "调整提示词",
    "冻结数据与工具，仅对比提示词变更。",
    "不得改变身份、授权、公式或证据。",
  ],
  retry: [
    "有限重试",
    "仅对幂等读请求按超时预算退避。",
    "业务拒绝、权限不足及写请求不能重试。",
  ],
  route: [
    "收窄工具路由",
    "按准入条件缩小候选工具集合。",
    "不得扩大原有工具许可。",
  ],
  scope: [
    "重验授权范围",
    "复核当前授权、委托时效与历史归属。",
    "拒绝优先，禁止回退到其他租户。",
  ],
};
export const issues = {
  INPUT_BINDING: "入口传参错位",
  INTENT: "事项未识别",
  PERIOD: "账期不明",
  SCOPE: "身份与范围",
  AMOUNT: "金额核对",
  EVIDENCE: "证据缺失",
  TIMEOUT: "执行超时",
  ROUTE: "路由错误",
  GUARD: "保护性回归",
  OTHER: "待归类",
};
export const tasks = {
  read: "单期查账",
  delta: "两期对账",
  guard: "边界保护",
  other: "其他任务",
};
export const labels = {
  BLOCK: "禁止复用",
  REGRESSED: "存在退化",
  NO_GAIN: "未见改善",
  MIXED: "部分有效",
  TRIAL: "可供复验",
  WEAK: "证据不足",
  STALE: "需重新验证",
  COST: "有效但成本需复核",
};
export const contexts = { billing: "企业计费", general: "通用批跑" };
export function validKey(obj, k) {
  return typeof k === "string" && Object.hasOwn(obj, k);
}
export const verdict = (s) => {
  if (s.critical > 0) return "BLOCK";
  if (s.losses > 0 || s.reopened > 0) return "REGRESSED";
  if (s.expired) return "STALE";
  if (s.eligible < 3 || s.batches < 2 || s.checks < 1) return "WEAK";
  if (s.fixes === 0) return "NO_GAIN";
  if (s.unfixed > 0 || s.fixes < 3) return "MIXED";
  if (s.costAlert) return "COST";
  return "TRIAL";
};

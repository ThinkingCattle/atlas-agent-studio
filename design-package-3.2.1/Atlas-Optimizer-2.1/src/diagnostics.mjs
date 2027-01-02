import { methods } from "../core/portable/catalog.mjs";
export function diagnose(c, r) {
  if (r.pass) return null;
  const has = (s) => r.errors.some((x) => x.startsWith(s));
  let hint;
  if (r.error === "EVAL_LLM")
    hint = [
      "裁判异常",
      "核对裁判模型、密钥、额度及错误记录，再复测，禁止归因到 Agent。",
    ];
  else if (r.error)
    hint = [
      "执行",
      "检查平台 Trace、额度与服务可用性，仅对幂等读的暂时性故障重试。",
    ];
  else if (r.businessPass && !r.platformPass)
    hint = [
      "判分分歧",
      "本地金标通过，请在批跑平台复核裁判依据、评分规则与用例版本。",
    ];
  else if (c.expect.status === "DENY" || has("forbidden."))
    hint = ["授权与泄露", "核对角色、组织范围和拒绝分支，禁止回传部分结果。"];
  else if (has("route") || has("tools"))
    hint = ["路由与工具", "检查原问、能力卡、工具白名单与实际调用顺序。"];
  else if (has("output.status"))
    hint = ["终态", "核对是否缺少条件、证据或授权，再定位首次分歧。"];
  else if (has("output.items"))
    hint = ["多目标", "逐项检查引用原文、覆盖、目标顺序和单位。"];
  else if (has("output.") || has("output["))
    hint = ["字段与核算", "检查账期、单位、关联基数、冲正符号与逐项对平。"];
  else hint = ["文本", "检查表达或缺失内容，固定数据口径后复测。"];
  return {
    id: r.id,
    slice: r.slice,
    critical: r.critical,
    traceId: r.traceId,
    executionId: r.executionId,
    stage: hint[0],
    inspect: hint[1],
    differences: r.errors,
  };
}
export function advice(cards) {
  return cards.map((c) => ({
    task: c.task,
    issue: c.issue,
    method: c.method,
    title: methods[c.method][0],
    verdict: c.verdict,
    suggestion:
      c.verdict === "TRIAL"
        ? methods[c.method][1]
        : "暂不复用，先核查证据或退化。",
    boundary: methods[c.method][2],
    fixed: c.fixes,
    unfixed: c.unfixed,
    critical: c.critical,
    regressions: c.losses,
    reopened: c.reopened,
    deltaMs: c.ms?.meanDelta,
    deltaTokens: c.tokens?.meanDelta,
  }));
}

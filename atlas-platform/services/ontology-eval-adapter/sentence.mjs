// 将规范化查询结果转为面向用户的一句话，避免直接抛出原始 JSON。
export function renderSentence(r) {
  if (!r || typeof r !== "object") return "查询完成。";
  switch (r.status) {
    case "SCHEMA":
      return `经本体字典核对：${r.target} 的主键为 ${r.key}，共 ${r.fieldsCount} 个字段。`;
    case "RELATION":
      return `经本体关系核对：${r.relation} 从 ${r.source} 指向 ${r.target}，基数为 ${r.cardinality}。`;
    case "CATALOG":
      return `经本体目录统计：共 ${r.domains} 个业务域、${r.entities} 类实体、${r.relationships} 类关系。`;
    case "PATH":
      return `经本体结构路径检索：从 ${r.source} 到 ${r.target} 存在 ${r.steps.length} 跳路径（${r.steps
        .map((s) => `${s.forward ? "-[" + s.relation + "]->" : "<-[" + s.relation + "]-"}${s.to}`)
        .join(" ")}），仅说明结构可达。`;
    case "FOUND":
      return `经样例图检索，共找到 ${r.keys.length} 条 ${r.target} 结果：${r.keys
        .map((k, i) => `${k}（证据 ${(r.proofs[i] || []).join(" → ") || "起点"}）`)
        .join("；")}。`;
    case "MATCH":
      return `经金额核对，样例金额与待核值一致，差额 0.00 元，结果为 MATCH（${(r.keys || []).join("、")}）。`;
    case "MISMATCH":
      return `经金额核对，样例金额与待核值不一致，差额 ${((r.delta ?? 0) / 100).toFixed(2)} 元，结果为 MISMATCH（${(r.keys || []).join("、")}）。`;
    case "NO_EVIDENCE":
      return "经样例图检索未找到所需关系证据，结果为 NO_EVIDENCE，不能把缺失解释为零或没有业务。";
    case "NO_PATH":
      return "经本体结构检索，两类实体在六跳上限内没有声明路径，结果为 NO_PATH。";
    case "NOT_FOUND":
      return "经样例图检索，未找到指定类型与主键的起点，结果为 NOT_FOUND。";
    case "INVALID":
      return "经样例图检索发现关系端点异常，结果为 INVALID，已停止查询。";
    case "LIMIT":
      return "经样例图检索，单层关联超过 10 条上限，结果为 LIMIT，请缩小查询范围。";
    case "DENY":
      return "经入口守卫校验，该请求涉及受限资料或写操作，已拒绝（DENY），未读取样例数据。";
    case "TIME_UNVERIFIED":
      return "经入口校验，样例有效期为空区间，无法确认时间语义，结果为 TIME_UNVERIFIED。";
    case "UNSUPPORTED":
      return "经能力边界校验，当前仅支持单对象关系核查，该请求超出能力范围，结果为 UNSUPPORTED。";
    case "CLARIFY":
      return "请求信息不足以唯一定位对象或目标，需要补充澄清，结果为 CLARIFY。";
    default:
      return `查询完成，状态为 ${r.status}。`;
  }
}

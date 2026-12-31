export function mineSuggestions({ paired, paths, audit }) {
  const findings = [];
  if (audit) {
    for (const check of audit.checks.filter((item) => !item.ok))
      findings.push({
        id: "audit:" + check.group + ":" + check.id,
        severity: "P0",
        group: check.group,
        detail: check,
        action: "修复资产或本地运行器后重跑审计；未通过前不得发布。",
      });
  }

  const support = (paired && paired.support) || [];
  const proposals = support
    .filter((item) => item.propose)
    .map((item) => ({
      id: [item.task, item.issue, item.method].join("/"),
      type: "method-retrial",
      method: item.method,
      issue: item.issue,
      task: item.task,
      evidence: {
        spans: item.spans,
        traces: item.traces,
        families: item.families,
        batches: item.batches,
        fixes: item.fixes,
      },
      requiresVerification: true,
      deploy: false,
      reason:
        "满足独立 trace、独立母本与多批次门槛，仅建议进入复验，不自动发布。",
    }));

  if (paths && paths.decision === "UNIFY_CANDIDATE" && paths.primary) {
    proposals.push({
      id: "path:" + paths.primary,
      type: "path-candidate",
      method: paths.primary,
      requiresVerification: true,
      deploy: false,
      reason:
        "各状态切片均认可该路径且在 P95 容差内；只作为等价路径候选，需独立复核与灰度。",
    });
  }

  const notes = [];
  if (paired) {
    const card = paired.card;
    notes.push(
      "经验卡判定为 " +
        (card ? card.verdict : "N/A") +
        "，回放建议为 " +
        paired.advice.action +
        "；" +
        (paired.advice.action === "KEEP"
          ? "仅保留本地策略，不改变路由或提示词。"
          : "仍需本地授权与独立核验。"),
    );
    if (support.some((item) => !item.propose && item.fixes >= 3))
      notes.push(
        "存在修复证据但未满足独立母本/多批次门槛，本轮不生成发布建议。",
      );
  }
  if (paths)
    notes.push(
      "路径策略结论 " +
        paths.decision +
        (paths.primary ? "，候选 " + paths.primary : "") +
        "；deploy=false。",
    );
  if (audit)
    notes.push(
      "资产审计 " +
        audit.passed +
        "/" +
        audit.total +
        " 项检查" +
        (audit.allPass ? "通过" : "存在失败项，需阻断发布。"),
    );

  return {
    repeatedSpanGuard: {
      spans: 3,
      traces: 1,
      families: 1,
      propose: false,
      reason: "同一 trace/母本重复出现三次不构成三个独立支持。",
    },
    support,
    proposals,
    findings,
    notes,
    evidence: "synthetic",
    deploy: false,
  };
}

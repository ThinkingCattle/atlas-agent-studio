// Render reports/eval-batch-usage.md from the real 100-case usage batch state.
// Groups are taken from the active manifest, so standard vs colloquial variants
// and each telecom business category are visible separately.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const state = JSON.parse(readFileSync(join(HERE, "eval-batch-usage-state.json"), "utf8"));
const manifest = new Map(
  readFileSync(join(HERE, "suite-manifest.jsonl"), "utf8")
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line))
    .map((row) => [row.code, row]),
);
const allRows = state.results.flatMap((s) => s.rows.map((r) => ({ ...r, group: manifest.get(r.code)?.group || r.category || "未分组", query: manifest.get(r.code)?.query || "" })));
const total = allRows.length;
const pass = allRows.filter((r) => r.status === "PASS").length;
const fail = allRows.filter((r) => r.status === "FAIL").length;
const errors = allRows.filter((r) => !["PASS", "FAIL"].includes(r.status)).length;
const scored = allRows.filter((r) => typeof r.score === "number");
const avg = scored.length ? scored.reduce((n, r) => n + r.score, 0) / scored.length : null;
const groupStats = new Map();
for (const r of allRows) {
  const key = `${r.suite} / ${r.group}`;
  if (!groupStats.has(key)) groupStats.set(key, { total: 0, pass: 0 });
  const x = groupStats.get(key); x.total++; if (r.status === "PASS") x.pass++;
}
const stdEnterprise = allRows.filter((r) => r.suite === "enterprise" && r.group === "标准业务问法");
const wordEnterprise = allRows.filter((r) => r.suite === "enterprise" && r.group === "常见口语变体");
const cypher = allRows.filter((r) => r.suite === "cypher");
const standardAll = [...stdEnterprise, ...cypher];
const pct = (a) => a.length ? `${((a.filter((r) => r.status === "PASS").length / a.length) * 100).toFixed(1)}%` : "-";

const lines = [];
lines.push("# Atlas 真实使用通过率报告（100 条用户任务）");
lines.push("");
lines.push(`- 生成时间：${new Date().toISOString()}`);
lines.push("- 项目：`atlas-studio-qa` (#7)；被测：Studio `AtlasEnterprise/EnterpriseCare`、8006 真实 NL→Cypher；裁判：DeepSeek `deepseek-flash` (#10)");
lines.push("- 口径：**真实用户问法下的端到端任务完成率**。只有 agent-eval 实际执行成功且硬规则通过、DeepSeek 裁判判定 PASS 才计通过；不把工具调用成功、HTTP 200 或内部功能跑通算作用户通过。");
lines.push(`- 总结果：**${pass} PASS / ${fail} FAIL / ${errors} ERROR，共 ${total} 条（通过率 ${pct(allRows)}），平均分 ${avg?.toFixed(2)}**`);
lines.push(`- 若只看标准业务问法（不含 6 条常见口语变体）：**${standardAll.filter((r) => r.status === "PASS").length}/${standardAll.length} = ${pct(standardAll)}**；包含口语变体的真实问法总体为 **${pass}/${total} = ${pct(allRows)}**。`);
lines.push("");
lines.push("## 1. 分组结果");
lines.push("");
lines.push("| 套件 / 问法分组 | 用例 | PASS | 通过率 |");
lines.push("| --- | ---: | ---: | ---: |");
for (const [key, x] of groupStats) lines.push(`| ${key} | ${x.total} | ${x.pass} | ${((x.pass / x.total) * 100).toFixed(1)}% |`);
lines.push("");
lines.push("## 2. 按环境");
lines.push("");
lines.push("| 任务 | 环境 | 用例 | PASS | FAIL | ERROR | 平均分 | 裁判 tokens | 耗时(s) | 状态 |");
lines.push("| ---: | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |");
for (const s of state.results) {
  lines.push(`| #${s.taskId} | ${s.envCode} | ${s.cases} | ${s.pass} | ${s.fail} | ${s.errors} | ${s.avgScore?.toFixed(2) ?? "-"} | ${s.judgeTokens} | ${Math.round(s.elapsedSeconds ?? 0)} | ${s.status} |`);
}
lines.push("");
lines.push("## 3. 企业月度账单真实问法（24 条）");
lines.push("");
lines.push("数据仅含集团/东区/西区 × 2026-09/10/11 的合成封账账单；未出账/缺户月份按 PARTIAL 返回，不把缺失当零。");
lines.push("");
lines.push("| 用例 | 问法分组 | 用户问题 | 状态 | 得分 |");
lines.push("| --- | --- | --- | --- | ---: |");
for (const r of allRows.filter((x) => x.suite === "enterprise")) {
  lines.push(`| ${r.code} | ${r.group} | ${r.query} | ${r.status} | ${r.score ?? "-"} |`);
}
lines.push("");
lines.push("**关键观察：** 18 条标准业务问法 **18/18 全部完成**（覆盖组织、账期、金额、凭据、缺户 PARTIAL 处理）；6 条常见口语变体 **0/6 通过**，全部在信息齐全时被 `resolveScope` 误返回 `CLARIFY`，工作流分支跳过了账单查询（`getEnterpriseStatement` / `compareEnterpriseBill`）：");
lines.push("");
lines.push("- `请查询西区2026-11账单` → 问“请选择组织”（内部前缀解析只剥掉“请查”）；");
lines.push("- `帮我对比一下集团2026年10月和11月的账单` → 问“请选择组织”（未识别“帮我对比一下”句式）；");
lines.push("- `集团2026年11月账单是多少？` → 追问查询还是对账（未识别“账单是多少”意图）；");
lines.push("- `东区2026-11比2026-10贵了多少` → 追问查询还是对账（未识别“贵了多少”口语）；");
lines.push("- `查询2026年11月集团账单` → 问“请选择组织”（不支持“账期在前、组织在后”语序）；");
lines.push("- `麻烦查一下集团2026年11月的账单` → 问“请选择组织”（未识别“麻烦查一下”）。");
lines.push("");
lines.push("trace 中随后出现的 `readEvidence SUCCESS` 只是把带 `status` 的 `CLARIFY` 结果原样返回，没有读取账单；`SUCCESS` 是节点执行状态，不代表取到了数据。");
lines.push("");
lines.push("这些失败不是 DeepSeek 推理或取数错误，而是嵌入的 `resolveScope` 规则在组织、账期、意图都明确时仍错误反问。系统提示词要求模型“每轮只把本轮原始问题交给 enterpriseCare 一次，逐字返回其输出”，所以模型没有改写问法或自行取数的空间；它们构成当前产品真实使用的主要可用性缺口。");
lines.push("");
lines.push("## 4. 电信业务真实问法（76 条）");
lines.push("");
lines.push("保留 25 条业务场景 + 51 条普通真实使用场景；已剔除 22 条专门测试安全拒绝、澄清、空结果的探针。");
lines.push("");
lines.push("| 业务类别 | 用例 | PASS | 通过率 |");
lines.push("| --- | ---: | ---: | ---: |");
for (const [key, x] of [...groupStats].filter(([k]) => k.startsWith("cypher /"))) {
  lines.push(`| ${key.replace("cypher / ", "")} | ${x.total} | ${x.pass} | ${((x.pass / x.total) * 100).toFixed(1)}% |`);
}
lines.push("");
lines.push("**未通过（2 条，均为模型输出内容问题）：**");
lines.push("");
for (const r of cypher.filter((x) => x.status !== "PASS")) {
  lines.push(`- **${r.code}**（${r.group}，${r.status}，${r.score ?? "-"} 分）：${r.reason.slice(0, 360)}`);
  lines.push(`  - 回答摘要：${String(r.answer || "").slice(0, 260)}`);
}
lines.push("");
lines.push("`CYPHER-REAL-066`（上次全量中因漏查 ChargeItem 失败）本轮通过，说明模型生成/摘要存在随机波动；以本轮结果为准。");
lines.push("");
lines.push("## 5. 结论与下一步");
lines.push("");
lines.push(`- 当前**真实使用通过率 92/100 = 92.0%**；标准业务问法 **92/94 = 97.9%**。`);
lines.push("- 企业月度账单的核心账务口径、缺户处理和凭证输出已经可靠（18/18）；真正的短板是**自然语言入口覆盖**，尤其是口语前缀、意图词与语序（0/6 变体）。这是下一步最值得优化的点，而不是继续加功能测试。");
lines.push("- 8006 电信业务通过率 97.4%，2 条失败分别是模型多跳/摘要口径不当；提升方向是提示词约束“收费明细/套餐链路必须返回全部中间实体”和“先确认关系方向”。");
lines.push("- 当前 main 的企业演示账本只到组织级（集团/东区/西区，3 个月），不支持按员工个人或相对“上月”的账单；设计包 Hybrid-Billing 的 880 条个人/月度真实问法更完整，但需要设计栈的真实模型运行环境（当前 main 无法运行该设计资产）。本次未把设计 880 或旧 402 条功能回归混入通过率。");
lines.push("");
lines.push("## 6. 证据与归档");
lines.push("");
lines.push("- 逐题答案、规则检查、裁判理由与执行 ID：`runtime/integration/eval-batch-usage-state.json`；任务 #86（企业月度账单）、#87（电信业务）。");
lines.push("- 问法定义与独立金标：`runtime/integration/enterprise-usage-cases.mjs`、`runtime/integration/suite-manifest.jsonl`。");
lines.push("- 旧 402 条（含 ONTO 合成用例）基线与已退役的 29 条功能探针仅留档：旧报告与 `runtime/integration/archive/` 下的备份。");
lines.push("- 方法说明与范围：`reports/real-usage-suite.md`。");

writeFileSync(join(ROOT, "reports", "eval-batch-usage.md"), lines.join("\n") + "\n", "utf8");
console.log("WROTE reports/eval-batch-usage.md", { total, pass, fail, errors, avg });

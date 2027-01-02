// Probe candidate real-user monthly-billing questions against the running
// AtlasEnterprise/EnterpriseCare agent and save raw outputs for gold design.
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const queries = [
  ["EN-BILL-001", "帮我查一下集团2026年11月的账单"],
  ["EN-BILL-002", "集团2026-10已出账单"],
  ["EN-BILL-003", "集团2026年09月费用明细"],
  ["EN-BILL-004", "东区2026年11月的账单"],
  ["EN-BILL-005", "请问东区2026年10月的账单"],
  ["EN-BILL-006", "帮我查一下东区2026年9月的账单"],
  ["EN-BILL-007", "查一下西区2026年11月的费用明细"],
  ["EN-BILL-008", "帮我查一下西区2026-10的账单"],
  ["EN-BILL-009", "查一下西区2026年9月的账单"],
  ["EN-COMPARE-001", "集团2026-10与2026-11对账"],
  ["EN-COMPARE-002", "集团2026-09到2026-10费用变化"],
  ["EN-COMPARE-003", "集团2026-09与2026-11账单差额"],
  ["EN-COMPARE-004", "东区2026年10月和2026年11月的账单差额"],
  ["EN-COMPARE-005", "东区2026年9月与2026年10月对账"],
  ["EN-COMPARE-006", "东区2026-09与2026-11费用变化"],
  ["EN-COMPARE-007", "西区2026-10到2026-11费用变化"],
  ["EN-COMPARE-008", "西区2026-09和2026-10账单差额"],
  ["EN-COMPARE-009", "西区2026年9月到2026年11月对账"],
  ["EN-WORD-001", "请查询西区2026-11账单"],
  ["EN-WORD-002", "帮我对比一下集团2026年10月和11月的账单"],
  ["EN-WORD-003", "集团2026年11月账单是多少？"],
  ["EN-WORD-004", "东区2026-11比2026-10贵了多少"],
  ["EN-WORD-005", "查询2026年11月集团账单"],
  ["EN-WORD-006", "麻烦查一下集团2026年11月的账单"],
];
const out = [];
for (const [code, message] of queries) {
  const t0 = Date.now();
  try {
    const r = await fetch("http://127.0.0.1:3000/api/run/AtlasEnterprise/EnterpriseCare", {
      method: "POST",
      headers: { "X-Atlas": "1", "Content-Type": "application/json" },
      body: JSON.stringify({ message, params: {} }),
      signal: AbortSignal.timeout(150000),
    });
    const d = await r.json();
    const text = String(d.output || d.error || "").replace(/\s+/g, " ").trim();
    out.push({ code, message, status: d.error ? "ERROR" : "OK", ms: Date.now() - t0, steps: d.tool_calls?.length || 0, output: text, error: d.error || "" });
    console.log(`${code} ${d.error ? "ERROR" : "HTTP " + r.status} ${Date.now() - t0}ms :: ${text.slice(0, 240)}`);
  } catch (e) {
    out.push({ code, message, status: "ERROR", ms: Date.now() - t0, error: e.message });
    console.log(`${code} ERROR :: ${e.message}`);
  }
}
writeFileSync(join(HERE, "enterprise-usage-probe.json"), JSON.stringify(out, null, 2) + "\n", "utf8");

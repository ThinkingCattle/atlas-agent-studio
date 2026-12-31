import { createRunner } from "../src/execute.js";
import { fixture } from "../data/demo.js";
const lab = process.argv[2] === "--lab";
const db = fixture("DEMO", lab);
const run = createRunner("DEMO", {}, lab ? "bound" : "studio");
const prompts = process.argv.slice(lab ? 3 : 2);
for (const q of prompts.length
  ? prompts
  : lab
    ? ["集团分账核对", "合同折扣核查", "付款是否核销", "账单争议复核"].map(
        (x) => "东区2026-11" + x,
      )
    : [
        "集团2026-11账单",
        "集团2026-10与2026-11对账",
        "集团2026-09账单",
        "付款是否核销",
        "本月为什么贵了",
      ]) {
  const a = await run(q, () => db);
  console.log("\n" + q + "  [" + a.ms + " ms]\n" + a.text);
  if (a.result.status === "ERROR") process.exitCode = 1;
}

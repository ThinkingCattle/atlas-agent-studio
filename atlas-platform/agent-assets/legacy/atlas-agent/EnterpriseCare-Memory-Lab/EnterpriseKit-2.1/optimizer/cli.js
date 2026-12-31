import { memory } from "../memory/history.js";
import { store } from "./store.js";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { createRunner } from "../src/execute.js";
import { fixture } from "../data/demo.js";
const [op = "demo", tenant = "DEMO", arg, who] = process.argv.slice(2);
const repo = store(
  op === "demo" ? mkdtempSync(join(tmpdir(), "enterprise-demo-")) : "state",
  tenant,
);
if (op === "preview" || op === "demo") {
  if (op === "preview") {
    const db = memory("state", tenant);
    try {
      const previous = db
        .summary("billing", "atlas-v2", "synthetic")
        .filter((r) => r.issue === "INTENT");
      if (previous.length)
        console.table(
          previous.map(
            ({ task, method, verdict, fixes, eligible, reopened }) => ({
              task,
              method,
              verdict,
              fixes,
              eligible,
              reopened,
            }),
          ),
        );
    } finally {
      db.close();
    }
  }
  const { id, report, experience } = await repo.preview(arg || "data");
  console.log("经验记录", experience);
  console.log("报告编号", id, "可在本地试用", report.approvedForLocal);
  for (const s of ["regression", "check"])
    if (report[s])
      console.table([report[s].before.summary, report[s].after.summary]);
  if (op === "demo") {
    assert.equal(report.approvedForLocal, true);
    const base = repo.current().active;
    const live = repo.promote(id, "demo-reviewer");
    const result = await createRunner(tenant, live.active.aliases)(
      "东区2026-11月结单",
      () => fixture(tenant),
    );
    assert.equal(result.result.status, "OK");
    const restored = repo.rollback("demo-reviewer");
    assert.equal(restored.active.revision, base.revision);
    writeFileSync(
      "output/optimization.json",
      JSON.stringify({ id, report, demoEvents: restored.events }, null, 2),
    );
    console.log("临时环境已验证激活、查账与回滚。没有改变正式词表。");
  }
} else if (op === "promote") console.log(repo.promote(arg, who).active);
else if (op === "rollback") console.log(repo.rollback(arg).active);
else if (op === "status") console.log(repo.current());
else throw Error("支持 demo / preview / promote / rollback / status");

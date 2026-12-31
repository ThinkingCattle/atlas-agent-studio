import { readFileSync } from "node:fs";
import { memory } from "./history.js";
import { migrate } from "./link.js";
import { bundle } from "./export.js";
import { tasks, issues, methods, labels } from "./portable/catalog.mjs";
const [
  op,
  tenant = "DEMO",
  arg,
  context = "atlas-v2",
  environment = "synthetic",
  domain = "billing",
] = process.argv.slice(2);
if (op === "recover") {
  console.log(
    migrate(
      "state",
      tenant,
      arg || "output/optimization.json",
      process.argv[5] || "data",
    ),
  );
} else {
  const db = memory("state", tenant);
  try {
    if (op === "ingest") {
      const records = readFileSync(arg, "utf8")
        .replace(/^\uFEFF/, "")
        .split(/\r?\n/)
        .filter((s) => s.trim())
        .map((s) => JSON.parse(s));
      console.log(db.append(records));
    } else if (op === "history") {
      console.log(
        JSON.stringify(
          db.timeline(
            domain,
            context,
            environment,
            arg === "-" ? undefined : arg,
          ),
          null,
          2,
        ),
      );
    } else if (op === "export") {
      bundle(
        db.summary(domain, context, environment),
        domain,
        environment,
        arg || "output/my-experience",
      );
    } else if (op === "summary") {
      console.table(
        db
          .summary(domain, context, environment)
          .map((c) => ({
            任务: tasks[c.task],
            问题: issues[c.issue],
            方法: methods[c.method][0],
            修复: c.fixes + "/" + c.eligible,
            复发: c.reopened,
            退化: c.losses,
            风险: c.critical,
            判断: labels[c.verdict],
          })),
      );
    } else throw Error("支持 recover / ingest / history / summary / export");
  } finally {
    db.close();
  }
}

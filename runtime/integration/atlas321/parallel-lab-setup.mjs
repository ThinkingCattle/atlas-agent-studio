// Prepare non-versioned local secrets and the host-configured read policy for
// the AtlasParallel agent-eval environment. Tokens are random per run and are
// never printed. The policy contains no secret.
import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { context } from "../../../design-package-3.2.1/Atlas-Parallel-Lab/runtime/cards.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const secrets = join(ROOT, "runtime", "secrets");
const lab = join(HERE, "parallel-lab");
mkdirSync(secrets, { recursive: true });
mkdirSync(join(lab, "logs"), { recursive: true });
mkdirSync(join(lab, "studio-data"), { recursive: true });

const tokenFiles = {
  admin: join(secrets, "parallel-lab-admin.token"),
  run: join(secrets, "parallel-lab-run.token"),
  read: join(secrets, "parallel-lab-read.token"),
};
let created = 0;
for (const file of Object.values(tokenFiles)) {
  if (!existsSync(file)) {
    writeFileSync(file, randomBytes(32).toString("hex") + "\n", { mode: 0o600, flag: "wx" });
    created++;
  }
}

const policy = {
  target: "AtlasParallel/EnterpriseRecall",
  url: "http://127.0.0.1:3440/billing",
  tenant: context.tenant,
  subject: "finance-team",
  role: context.role,
  snapshot: context.schema,
  policy: context.version,
  allow: ["GRAPH", "COLUMN_SQL", "MIXED_SQL"],
  resolve: true,
};
const policyFile = join(lab, "read-policy.json");
writeFileSync(policyFile, JSON.stringify(policy, null, 2) + "\n", "utf8");
console.log(JSON.stringify({ tokensCreated: created, policyFile, target: policy.target, role: policy.role, subject: policy.subject }));

// Register the running Studio 2.3 AtlasParallel target as an agent-eval
// environment using the official Studio integration. No secret is printed.
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { login } from "../eval-client.mjs";
import { register } from "../../../design-package-3.2.1/Atlas-Studio-2.3/integrations/agent-eval/register.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const out = join(HERE, "parallel-lab", "atlas.binding.json");
if (existsSync(out)) throw Error("binding already exists: " + out);
const setupToken = await login();
const runToken = readFileSync(join(ROOT, "runtime", "secrets", "parallel-lab-run.token"), "utf8").trim();
const binding = await register(
  {
    url: "http://127.0.0.1:8000",
    project: "atlas-studio-qa",
    studio: "http://127.0.0.1:3010",
    worker: "http://127.0.0.1:3010",
    target: "AtlasParallel/EnterpriseRecall",
    out,
    shared: true,
  },
  { ...process.env, AGENT_EVAL_SETUP_TOKEN: setupToken, ATLAS_RUN_TOKEN: runToken },
);
console.log(JSON.stringify(binding, null, 2));

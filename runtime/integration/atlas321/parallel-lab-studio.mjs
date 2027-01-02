// Long-running Atlas-Studio-2.3 instance hosting AtlasParallel/EnterpriseRecall
// for the agent-eval batch. Secrets are read from runtime/secrets into the child
// environment only; they are not logged or placed on the command line.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const secret = (name) => readFileSync(join(ROOT, "runtime", "secrets", name), "utf8").trim();
process.env.ATLAS_ENGINE = "quickjs";
process.env.HOST = "127.0.0.1";
process.env.PORT = process.env.PARALLEL_STUDIO_PORT || "3010";
process.env.ATLAS_DATA = join(HERE, "parallel-lab", "studio-data");
process.env.ATLAS_TOKEN = secret("parallel-lab-admin.token");
process.env.ATLAS_RUN_TOKEN = secret("parallel-lab-run.token");
process.env.ATLAS_RUN_TARGET = "AtlasParallel/EnterpriseRecall";
process.env.ATLAS_RUN_ROLE = "finance";
process.env.ATLAS_READ_TOKEN = secret("parallel-lab-read.token");
process.env.ATLAS_READ_CONFIG = join(HERE, "parallel-lab", "read-policy.json");
process.env.ATLAS_RESOLVE_MS = "150000";
process.env.ATLAS_CONCURRENCY = "2";
await import(pathToFileURL(join(ROOT, "design-package-3.2.1", "Atlas-Studio-2.3", "src", "server.js")).href);

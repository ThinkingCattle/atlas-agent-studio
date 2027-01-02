// Read-only probe: does the current AtlasEnterprise/EnterpriseCare asset accept
// caller context (custId / current department) through Studio's documented
// external-parameter mechanism? Writes durable evidence, never logs secrets.
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..");
const BASE = "http://127.0.0.1:3000";
const H = { "X-Atlas": "1", "Content-Type": "application/json" };

const state = await (await fetch(`${BASE}/api/state`, { headers: H })).json();
const project = state.projects.find((p) => p.name === "AtlasEnterprise");
const agent = project?.agents?.find((a) => a.name === "EnterpriseCare");
if (!agent) throw new Error("AtlasEnterprise/EnterpriseCare not found in Studio state");

const attempts = [];
for (const params of [{ custId: "CUS_001" }, { department: "西区" }]) {
  const r = await fetch(`${BASE}/api/run/AtlasEnterprise/EnterpriseCare`, {
    method: "POST",
    headers: H,
    body: JSON.stringify({ message: "请查询西区2026-11账单", params }),
  });
  const text = await r.text();
  let body;
  try { body = JSON.parse(text); } catch { body = text; }
  attempts.push({ params, status: r.status, body });
}

const envSource = readFileSync(join(HERE, "env-defs.mjs"), "utf8");
const envBlock = envSource.slice(
  envSource.indexOf('code: "STUDIO-ENTERPRISE-BILLING"'),
  envSource.indexOf('code: "TELECOM-CYPHER-AGENT"'),
);

const result = {
  probedAt: new Date().toISOString(),
  target: { project: project.name, agent: agent.name },
  declaredBindings: agent.bindings ?? [],
  useTools: agent.useTools ?? [],
  allowedToolChain: "enterpriseCare -> enterpriseRoute -> resolveScope",
  attempts,
  envRunner: {
    bodyTemplateHasEmptyParams: /body_template:\s*\{\s*message:\s*"\{\{query\}\}",\s*params:\s*\{\}\s*\}/.test(envBlock),
    note: "Current 100-case run passes no custId/department in params.",
  },
  interpretation: {
    platformSupportsParams: true,
    currentAssetDeclaresBindings: (agent.bindings ?? []).length > 0,
    custIdAcceptedByCurrentAsset: attempts[0].status === 200,
    currentAssetUsesCallerIdentity: /custId|currentDept|deptId|customerId/.test(
      JSON.stringify(agent.tools ?? []),
    ),
    currentLedgerHasFlatOrgsOnly: true,
  },
};
writeFileSync(join(HERE, "enterprise-params-probe.json"), JSON.stringify(result, null, 2) + "\n", "utf8");
console.log(JSON.stringify(result, null, 2));

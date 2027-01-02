// Verify that the current Atlas-Studio-2.3 can import and expose the
// integrated AtlasParallel asset (without invoking a live planner/embedding).
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, "..", "..", "..");
const STUDIO = join(ROOT, "design-package-3.2.1", "Atlas-Studio-2.3");
const ZIP = join(ROOT, "design-package-3.2.1", "Atlas-Parallel-Lab", "studio", "AtlasParallel.zip");
const dir = mkdtempSync(join(tmpdir(), "atlas-parallel-asset-"));
const token = randomBytes(32).toString("hex");
const child = spawn(process.execPath, ["src/server.js"], {
  cwd: STUDIO,
  env: { ...process.env, ATLAS_DATA: dir, ATLAS_ENGINE: "quickjs", ATLAS_TOKEN: token, HOST: "127.0.0.1", PORT: "0" },
  stdio: ["ignore", "pipe", "inherit"],
});
const end = once(child, "exit");
try {
  const ready = await Promise.race([
    end.then(() => {
      throw Error("Studio exited");
    }),
    once(child.stdout, "data"),
  ]);
  const url = String(ready[0]).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
  if (!url) throw Error("Studio URL not found: " + String(ready[0]).slice(0, 200));
  const call = async (path, body, raw = false) => {
    const r = await fetch(url + "/api/" + path, {
      method: body ? "POST" : "GET",
      headers: {
        Authorization: "Bearer " + token,
        "X-Atlas": "1",
        "Content-Type": raw ? "application/zip" : "application/json",
      },
      body: body ? (raw ? body : JSON.stringify(body)) : undefined,
      redirect: "error",
    });
    if (!r.ok) throw Error(path + " HTTP " + r.status + " " + (await r.text()).slice(0, 200));
    return r.json();
  };
  const project = await call("import", readFileSync(ZIP), true);
  await call("projects", project);
  const target = await call("targets/AtlasParallel/EnterpriseRecall");
  const state = await call("state");
  console.log(
    JSON.stringify(
      {
        imported: { name: project.name, agents: project.agents.map((a) => a.name) },
        target: { key: target.key, role: target.role, engine: target.engine, revision: target.revision.slice(0, 12) },
        projects: state.projects.map((p) => p.name),
      },
      null,
      2,
    ),
  );
} finally {
  child.kill("SIGTERM");
  await end;
  rmSync(dir, { recursive: true, force: true });
}

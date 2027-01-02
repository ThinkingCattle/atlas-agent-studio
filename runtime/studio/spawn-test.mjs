// Sanity probe: can this shell/process spawn a child with piped stdio? (Under the old DSH workspace-write sandbox this failed with EPERM.)
import { spawn } from "node:child_process";
const c = spawn(process.execPath, ["-e", "console.log('pipe-child-ok')"], { stdio: "pipe" });
let out = "";
c.stdout.on("data", (d) => { out += d; });
c.stderr.on("data", (d) => { process.stderr.write(d); });
c.on("error", (e) => { console.log("SPAWN_PIPE_FAIL", e.code, e.message); process.exit(1); });
c.on("close", (code) => { console.log("SPAWN_PIPE_OK", JSON.stringify(out.trim()), "exit", code); });

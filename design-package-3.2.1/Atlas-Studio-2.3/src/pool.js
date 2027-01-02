import { fileURLToPath } from "node:url";
import { spawn, execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const ENGINE = process.env.ATLAS_ENGINE || "docker";
const LOCAL = ENGINE === "quickjs" || ENGINE === "opencode-local";

function launch(onExit) {
  const name = "atlas-" + randomUUID();
  const local = LOCAL;
  const child = local
    ? spawn(
        process.execPath,
        [fileURLToPath(new URL("../sandbox/worker.js", import.meta.url))],
        {
          env:
            ENGINE === "quickjs"
              ? { ATLAS_QUICKJS: "1", SystemRoot: process.env.SystemRoot || "" }
              : {
                  ...process.env,
                  ATLAS_OPENCODE_BIN:
                    process.env.ATLAS_OPENCODE_BIN ||
                    join(
                      ROOT,
                      "..",
                      "..",
                      "atlas-agent-studio",
                      "sandbox",
                      "node_modules",
                      "opencode-windows-x64",
                      "bin",
                      "opencode.exe",
                    ),
                  ATLAS_SESSION_ROOT:
                    process.env.ATLAS_SESSION_ROOT ||
                    join(ROOT, "..", "..", "runtime", "integration", "atlas321", "live-sessions"),
                  OPENCODE_DISABLE_AUTOUPDATE: "1",
                  OPENCODE_DISABLE_DEFAULT_PLUGINS: "1",
                  OPENCODE_DISABLE_MODELS_FETCH: "1",
                  OPENCODE_DISABLE_LSP_DOWNLOAD: "1",
                  OPENCODE_DISABLE_SHARE: "1",
                },
        },
      )
    : spawn("docker", [
        "run",
        "--name",
        name,
        "--rm",
        "-i",
        "--network",
        "none",
        "--read-only",
        "--tmpfs",
        "/tmp:rw,size=256m,mode=1777",
        "--memory",
        "1g",
        "--cpus",
        "1",
        "--pids-limit",
        "128",
        "--cap-drop",
        "ALL",
        "--security-opt",
        "no-new-privileges",
        "--user",
        "1000:1000",
        process.env.ATLAS_IMAGE || "atlas-sandbox:local",
      ]);
  let error = "",
    buffer = "",
    total = 0,
    finished = false,
    timeout,
    task;
  function send(msg) {
    if (child.stdin.writable) child.stdin.write(JSON.stringify(msg) + "\n");
  }
  function finish(err, value) {
    if (finished) return;
    finished = true;
    clearTimeout(timeout);
    child.stdin.end();
    if (err) {
      task?.reject(err);
      if (local) child.kill();
      else execFile("docker", ["rm", "-f", name], () => {});
    } else task?.resolve(value);
  }
  child.on("error", finish);
  child.stdin.on("error", () => {});
  child.stderr.on("data", (c) => {
    error = (error + c).slice(-1000);
  });
  child.on("close", () => {
    const failed = !finished;
    finish(Error(error || "沙箱进程已退出"));
    onExit(failed);
  });
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk) => {
    total += chunk.length;
    if (total > 12000000) return finish(Error("沙箱输出超限"));
    buffer += chunk;
    let pos;
    while ((pos = buffer.indexOf("\n")) !== -1) {
      const raw = buffer.slice(0, pos);
      buffer = buffer.slice(pos + 1);
      try {
        const m = JSON.parse(raw);
        if (m.ready) {
          slot.ready = true;
          continue;
        }
        if (!task || finished) continue;
        if (m.done) finish(m.error ? Error(m.error) : null, m.value);
        else if (m.trace) task.trace(m.trace);
        else
          task.rpc(m).then(
            (value) => send({ id: m.id, value }),
            (e) => send({ id: m.id, error: e.message }),
          );
      } catch (e) {
        finish(e);
      }
    }
  });
  const slot = {
    ready: false,
    stop: () => finish(Error("沙箱已关闭")),
    run(job, rpc, trace) {
      return new Promise((resolve, reject) => {
        task = { rpc, trace, resolve, reject };
        timeout = setTimeout(
          () => finish(Error("沙箱运行超时")),
          job.timeoutMs || 120000,
        );
        send({ job: { ...job, local } });
      });
    },
  };
  return slot;
}

// Warm containers have never seen a job. A used container is always discarded.
export class Pool {
  idle = [];
  busy = new Set();
  min = 0;
  max = 1;
  configure({ min, max }) {
    this.min = min;
    this.max = max;
    while (this.idle.length > Math.max(0, min - this.busy.size))
      this.idle.pop().stop();
    this.fill();
  }
  fill() {
    while (this.idle.length + this.busy.size < this.min)
      this.idle.push(this.create());
  }
  create() {
    const slot = launch((failed) => {
      this.idle = this.idle.filter((s) => s !== slot);
      if (!failed) this.fill();
      else if (this.min > 0) setTimeout(() => this.fill(), 15000).unref();
    });
    return slot;
  }
  stats() {
    return {
      ready: this.idle.filter((v) => v.ready).length,
      starting: this.idle.filter((v) => !v.ready).length,
      busy: this.busy.size,
    };
  }
  async run(job, rpc, trace) {
    if (this.busy.size >= this.max) throw Error("该智能体沙箱处于满载状态");
    const slot = this.idle.shift() || this.create();
    this.busy.add(slot);
    try {
      return await slot.run(job, rpc, trace);
    } finally {
      this.busy.delete(slot);
      this.fill();
    }
  }
  close() {
    this.configure({ min: 0, max: 1 });
    this.busy.forEach((slot) => slot.stop());
  }
}

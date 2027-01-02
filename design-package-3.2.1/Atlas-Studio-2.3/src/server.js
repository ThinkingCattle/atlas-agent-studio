import { installTurns } from "./turns.js";
import { lab } from "./demos.js";
import express from "express";
import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  renameSync,
  existsSync,
} from "node:fs";

import { ZodError } from "zod";
import { sample, policy } from "./example.js";
import { project, model, library } from "./schema.js";
import { demo, indexLibrary, search } from "./providers.js";
import { pack, unpack } from "./archive.js";
import { Pool } from "./pool.js";

const dir = process.env.ATLAS_DATA || ".data";
mkdirSync(dir, { recursive: true, mode: 0o700 });
const file = dir + "/store.json";
const state = existsSync(file)
  ? JSON.parse(readFileSync(file, "utf8"))
  : {
      projects: [sample, lab],
      models: [demo],
      libraries: [await indexLibrary(policy, demo)],
      runs: [],
    };
// Migrate loaded data in memory. The next normal save persists the new fields.
state.projects = state.projects.map((p) => project.parse(p));
function save() {
  writeFileSync(file + ".new", JSON.stringify(state), { mode: 0o600 });
  renameSync(file + ".new", file);
}
function find(items, key) {
  const value = items.find((it) => it.name === key);
  if (!value) throw Error("未找到 " + key);
  return value;
}
function put(list, item) {
  const i = list.findIndex((x) => x.name === item.name);
  if (i < 0) list.push(item);
  else list[i] = item;
  save();
}
const pools = new Map();
function checkCapacity(next) {
  const all = state.projects.filter((p) => p.name !== next.name).concat(next);
  const warm = all
    .flatMap((p) => p.agents)
    .reduce((total, a) => total + a.sandbox.min, 0);
  if (warm > Number(process.env.ATLAS_WARM_LIMIT || 8))
    throw Error("预热容器合计超过 ATLAS_WARM_LIMIT");
}
function sync() {
  const active = new Set();
  for (const p of state.projects)
    for (const a of p.agents) {
      const key = p.name + "/" + a.name;
      active.add(key);
      if (!pools.has(key)) pools.set(key, new Pool());
      pools.get(key).configure(a.sandbox);
    }
  for (const [key, pool] of pools)
    if (!active.has(key)) {
      pool.close();
      pools.delete(key);
    }
}
sync();
const app = express();
const token = process.env.ATLAS_TOKEN;
const host = process.env.HOST || "127.0.0.1";
if (!token && !["127.0.0.1", "localhost", "::1"].includes(host))
  throw Error("对外监听必须设置 ATLAS_TOKEN");
if (
  process.env.ATLAS_RUN_TOKEN &&
  (!token ||
    token === process.env.ATLAS_RUN_TOKEN ||
    !process.env.ATLAS_RUN_TARGET)
)
  throw Error("独立运行令牌需要不同的管理令牌和 ATLAS_RUN_TARGET");
app.use("/api", (req, res, next) => {
  res.set("Cache-Control", "no-store");
  req.runner =
    !!process.env.ATLAS_RUN_TOKEN &&
    req.get("Authorization") === "Bearer " + process.env.ATLAS_RUN_TOKEN;
  if (req.runner) {
    if (!(
      (req.method === "GET" && /^\/targets\/[^/]+\/[^/]+$/.test(req.path)) ||
      (req.method === "POST" && /^\/(?:run|eval)\/[^/]+\/[^/]+$/.test(req.path))
    ))
      return res.sendStatus(403);
  } else if (
    token
      ? req.get("Authorization") !== "Bearer " + token
      : !["127.0.0.1", "localhost", "[::1]"].includes(req.hostname)
  )
    return res.sendStatus(401);
  if (req.get("X-Atlas") !== "1") return res.sendStatus(403);
  next();
});
app.use(express.json({ limit: "12mb" }));
const turns = installTurns(app, {
  dir,
  state,
  pools,
  save,
  checkCapacity,
  sync,
});
app.get("/api/state", (_, res) =>
  res.json({
    projects: state.projects,
    runtime: turns.stats(),
    models: state.models.map(({ apiKey, ...m }) => ({
      ...m,
      hasKey: !!apiKey,
    })),
    libraries: state.libraries.map(({ vectors, engine, ...l }) => l),
    runs: state.runs,
    pools: Object.fromEntries([...pools].map(([k, v]) => [k, v.stats()])),
  }),
);
app.post("/api/projects", (req, res) => {
  const data = project.parse(req.body);
  if (state.projects.some((p) => p.name === data.name))
    throw Error("工程名称已存在");
  checkCapacity(data);
  put(state.projects, data);
  sync();
  res.json(data);
});
app.put("/api/projects/:key", (req, res) => {
  const data = project.parse(req.body);
  if (data.name !== req.params.key) throw Error("工程标识不符");
  find(state.projects, data.name);
  checkCapacity(data);
  put(state.projects, data);
  sync();
  res.json(data);
});
app.post(
  "/api/import",
  express.raw({ type: "application/zip", limit: "8mb" }),
  (req, res) => {
    const data = unpack(req.body);
    // Parse only. Activation requires an explicit project save.
    res.json(data);
  },
);
app.get("/api/projects/:key/zip", (req, res) =>
  res.type("application/zip").send(pack(find(state.projects, req.params.key))),
);
app.put("/api/models", (req, res) => {
  const item = model.parse(req.body);
  if (item.name === "demo") throw Error("不能覆盖演示模型");
  const old = state.models.find((m) => m.name === item.name);
  if (item.apiKey === undefined && old?.baseUrl === item.baseUrl)
    item.apiKey = old?.apiKey;
  put(state.models, item);
  res.json({ ok: true });
});
app.put("/api/libraries", async (req, res) => {
  const item = library.parse(req.body);
  const indexed = await indexLibrary(item, find(state.models, item.model));
  put(state.libraries, indexed);
  res.json(item);
});
app.post("/api/libraries/:key/search", async (req, res) => {
  const l = find(state.libraries, req.params.key);
  res.json(await search(l, find(state.models, l.model), req.body));
});
app.delete("/api/:kind/:key", (req, res) => {
  const { kind, key } = req.params;
  if (!["projects", "models", "libraries"].includes(kind))
    throw Error("未知资源");
  if (
    kind === "models" &&
    (key === "demo" || state.libraries.some((l) => l.model === key))
  )
    throw Error("模型内置或仍被知识库引用");
  if (
    state.projects.some((p) =>
      p.agents.some((a) =>
        kind === "models"
          ? a.model === key
          : kind === "libraries" && a.knowledge.includes(key),
      ),
    )
  )
    throw Error("资源仍被智能体引用");
  const list = state[kind];
  if (kind === "projects") turns.removeHistory(key);
  list.splice(list.indexOf(find(list, key)), 1);
  save();
  sync();
  res.json({ ok: true });
});
app.use(express.static("dist"));
app.use((e, req, res, next) => {
  const error =
    e instanceof ZodError
      ? e.issues.map((v) => v.path.join(".") + " " + v.message).join("\n")
      : e.message;
  res.status(e.http || 400).json({ error });
});
const server = app.listen(Number(process.env.PORT || 3000), host, () =>
  console.log("Atlas http://" + host + ":" + server.address().port),
);
function stop() {
  pools.forEach((p) => p.close());
  server.close();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);

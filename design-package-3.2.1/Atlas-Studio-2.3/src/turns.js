import { readConfig, reader, resolveTurn } from "./reader.js";
import { randomUUID } from "node:crypto";
import { DatabaseSync } from "node:sqlite";
import { choose, Governor, digest } from "./contracts.js";
import { bridge } from "./providers.js";
import { job, project, id } from "./schema.js";

function limit(key, fallback) {
  const v = Number(process.env[key] || fallback);
  if (!Number.isInteger(v) || v < 1 || v > 10000)
    throw Error("无效配额 " + key);
  return v;
}
const engine =
  process.env.ATLAS_ENGINE === "quickjs"
    ? "quickjs"
    : process.env.ATLAS_ENGINE === "opencode-local"
      ? "opencode-local"
      : "docker";
const fail = (http, msg) => {
  throw Object.assign(Error(msg), { http });
};
const get = (arr, name) =>
  arr.find((x) => x.name === name) || fail(404, "未找到 " + name);
function tokenMeter(record, budget, trace) {
  let observed = 0,
    missing = 0;
  return {
    before(model, args) {
      if (++record.modelCalls > (budget?.modelCalls ?? 80))
        throw Error("超过模型调用次数");
      trace({ type: "model", name: model.name });
      if (model.name === "demo") return;
      if (budget && observed + missing >= budget.maxTokens)
        throw Error("模型预算用尽");
      // A missing usage report cannot be treated as zero on a paid model.
      missing += 1;
      record.tokens = null;
    },
    after(usage) {
      const n = usage?.total_tokens;
      if (!Number.isSafeInteger(n) || n < 0) {
        if (budget) throw Error("模型未提供 usage，严格预算下停止");
        return;
      }
      missing--;
      observed += n;
      if (!missing) record.tokens = observed;
      if (budget && observed > budget.maxTokens) throw Error("超过 Token 预算");
    },
  };
}
export function installTurns(
  app,
  { dir, state, pools, save, checkCapacity, sync },
) {
  const readPolicy = readConfig();
  const db = new DatabaseSync(dir + "/runtime.sqlite");
  db.exec(`PRAGMA journal_mode=WAL;
 CREATE TABLE IF NOT EXISTS releases(id INTEGER PRIMARY KEY, project TEXT, revision TEXT, at INTEGER, label TEXT, body TEXT);
 CREATE TABLE IF NOT EXISTS turns(id TEXT PRIMARY KEY, stamp INTEGER, body TEXT);
 CREATE TABLE IF NOT EXISTS requests(key TEXT PRIMARY KEY, fingerprint TEXT, turn TEXT, stamp INTEGER);
 CREATE INDEX IF NOT EXISTS turns_stamp ON turns(stamp);`);
  const queue = new Governor(
    limit("ATLAS_CONCURRENCY", 6),
    limit("ATLAS_QUEUE_LIMIT", 100),
  );
  const pending = new Map();
  function snapshot(p, label) {
    const hash = digest(p);
    db.prepare(
      "INSERT INTO releases(project,revision,at,label,body) VALUES (?,?,?,?,?)",
    ).run(p.name, hash, Date.now(), label, JSON.stringify(p));
  }
  function removeHistory(key) {
    db.prepare("DELETE FROM releases WHERE project=?").run(key);
  }
  function lookup(req) {
    const p = get(state.projects, id.parse(req.params.project)),
      a = get(p.agents, id.parse(req.params.agent));
    const key = p.name + "/" + a.name;
    if (req.runner && key !== process.env.ATLAS_RUN_TARGET)
      fail(403, "令牌未授权此目标");
    const role = req.runner
      ? process.env.ATLAS_RUN_ROLE || "reader"
      : process.env.ATLAS_ROLE || "finance";
    const libs = state.libraries.filter((l) =>
      p.agents.some((a) => a.knowledge.includes(l.name)),
    );
    const models = state.models
      .filter(
        (m) =>
          p.agents.some((a) => a.model === m.name) ||
          libs.some((l) => l.model === m.name),
      )
      .map(({ apiKey, ...m }) => m);
    const revision = digest([
      p,
      role,
      engine,
      models,
      libs,
      readPolicy?.target === key ? readPolicy : null,
      "studio-2.3.0",
    ]);
    return { p, a, key, role, revision };
  }
  app.get("/api/targets/:project/:agent", (req, res) => {
    const { key, role, revision } = lookup(req);
    res.json({ schema: "atlas.turn.v2", key, revision, role, engine });
  });
  app.get("/api/releases/:project", (req, res) => {
    const p = get(state.projects, id.parse(req.params.project));
    res.json({
      current: digest(p),
      items: db
        .prepare(
          "SELECT id,revision,at,label FROM releases WHERE project=? ORDER BY id DESC LIMIT 100",
        )
        .all(p.name),
    });
  });
  app.post("/api/releases/:project", (req, res) => {
    const p = get(state.projects, id.parse(req.params.project));
    const label = req.body?.label;
    if (typeof label !== "string" || !label.trim() || label.length > 80)
      fail(400, "请填写版本说明");
    snapshot(p, label.trim());
    res.json({ revision: digest(p) });
  });
  app.post("/api/releases/:project/:version/restore", (req, res) => {
    const p = get(state.projects, id.parse(req.params.project));
    if (req.body?.current !== digest(p)) fail(409, "工程已变更，请刷新");
    const row = db
      .prepare("SELECT body FROM releases WHERE project=? AND id=?")
      .get(p.name, Number(req.params.version));
    if (!row) fail(404, "未找到版本");
    const restored = project.parse(JSON.parse(row.body));
    checkCapacity(restored);
    snapshot(p, "恢复前自动备份");
    state.projects[state.projects.indexOf(p)] = restored;
    save();
    sync();
    res.json(restored);
  });
  app.get("/api/traces/:id", (req, res) => {
    const r = db
      .prepare("SELECT body FROM turns WHERE id=?")
      .get(req.params.id);
    if (!r) fail(404, "记录已过期或不存在");
    res.json(JSON.parse(r.body));
  });
  app.get("/api/sessions/:id", (req, res) => {
    const items = db
      .prepare(
        "SELECT body FROM turns WHERE json_extract(body,'$.sessionId')=? ORDER BY stamp DESC LIMIT 100",
      )
      .all(req.params.id)
      .map(({ body }) => {
        const { id, key, start, status, duration, capability, revision } =
          JSON.parse(body);
        return { id, key, start, status, duration, capability, revision };
      });
    res.json({ items });
  });
  const stats = () => ({ engine, ...queue.stats() });
  app.get("/api/runtime", (_, res) =>
    res.json({
      ...stats(),
      pools: Object.fromEntries(
        [...pools].map(([k, v]) => [
          k,
          { ...v.stats(), min: v.min, max: v.max },
        ]),
      ),
    }),
  );
  async function execute(req, ctx, args, runId) {
    const { p, a, key, role, revision } = ctx;
    const start = Date.now();
    const record = {
      schema: "atlas.turn.v2",
      id: runId,
      ...(req.evaluation ? { evaluation: req.evaluation } : {}),
      sessionId: args.sessionId || randomUUID(),
      key,
      start,
      revision,
      engine,
      role,
      trace: [],
      message: args.message,
      modelCalls: 0,
      tokens: 0,
      queueMs: 0,
      skills: [],
      route: null,
      capability: null,
    };
    const trace = (e) => {
      if (record.trace.length < 1000)
        record.trace.push({
          seq: record.trace.length + 1,
          ms: Date.now() - start,
          type: String(e.type).slice(0, 40),
          name: String(e.name).slice(0, 100),
        });
    };
    const deadline = start + (a.controls?.timeoutMs || 120000);
    trace({ type: "turn", name: "open" });
    try {
      if (a.controls?.resolve) {
        const before = performance.now();
        const decision = await resolveTurn(readPolicy, record, deadline);
        record.resolveMs = Math.round((performance.now() - before) * 100) / 100;
        record.resolution = decision;
        trace({ type: "resolve", name: decision.capability || decision.code });
      } else if (readPolicy?.target === key && readPolicy.resolve)
        throw Error("解析服务与工程策略不一致");
      const { agent, card, stop } = choose(
        a,
        args.message,
        role,
        record.resolution,
      );
      if (card) {
        record.capability = card.id;
        record.route = card.route;
        trace({ type: "capability", name: card.id });
      }
      if (stop) {
        record.output = stop;
        trace({ type: "terminal", name: stop.status });
      } else {
        const data = reader(readPolicy, { ...record, card, deadline, trace });
        const agents = [];
        function visit(v) {
          if (agents.some((u) => u.name === v.name)) return;
          get(state.models, v.model);
          if (
            engine === "quickjs" &&
            (v.model !== "demo" ||
              v.knowledge.some((n) => get(state.libraries, n).model !== "demo"))
          )
            throw Error("本地验证仅允许 demo 模型与演示向量");
          if (v.permissions.knowledge)
            v.knowledge.forEach((n) => get(state.libraries, n));
          agents.push(v);
          if (v.permissions.subagents)
            for (const child of v.subagents) {
              const c = get(p.agents, child);
              if (c.controls?.strict) throw Error("受控智能体必须单独建立轮次");
              visit(c);
            }
        }
        visit(agent);
        record.skills = agent.permissions.skills ? agent.useSkills : [];
        for (const skill of record.skills)
          trace({ type: "skill", name: skill });
        const dispatch = bridge(
          agents,
          { models: [...state.models], libraries: [...state.libraries] },
          { meter: tokenMeter(record, a.controls, trace), card },
        );
        trace({ type: "queue", name: "enter" });
        record.output = await queue.run(
          key,
          () => pools.get(key)?.max || 1,
          deadline,
          async () => {
            record.queueMs = Date.now() - start;
            if (lookup(req).revision !== revision)
              throw Error("排队时目标版本发生变化");
            trace({ type: "sandbox", name: engine });
            const check = () => {
              if (Date.now() >= deadline || lookup(req).revision !== revision)
                throw Error("轮次超时或授权版本已变更");
            };
            check();
            const result = await pools.get(key).run(
              {
                message: args.message,
                params: args.params,
                agent: agent.name,
                agents,
                card,
                timeoutMs: Math.max(1, deadline - Date.now()),
              },
              async (msg) => {
                check();
                if (msg.op === "read") {
                  if (msg.agent !== agent.name || !a.controls?.strict)
                    throw Error("数据读取仅限严格模式主智能体");
                  return data.read();
                }
                return dispatch(msg);
              },
              trace,
            );
            check();
            data.verify(result);
            // Old sandbox images cannot silently return a string on a contracted request.
            if (
              card &&
              (!result?.status ||
                !record.trace.some(
                  (t) => t.type === "terminal" && t.name === result.status,
                ))
            )
              throw Error("缺少受控终态，请更新沙箱镜像");
            return result;
          },
        );
      }
      record.status = record.output?.status || "RETURNED";
    } catch (e) {
      if (e.http === 429) throw e;
      record.status = "FAILED";
      record.error = e.message.slice(0, 500);
    }
    record.duration = Date.now() - start;
    trace({ type: "turn", name: record.status });
    db.prepare("INSERT INTO turns VALUES(?,?,?)").run(
      record.id,
      start,
      JSON.stringify(record),
    );
    db.prepare(
      "DELETE FROM turns WHERE id IN (SELECT id FROM turns ORDER BY stamp DESC LIMIT -1 OFFSET 2000)",
    ).run();
    db.prepare("DELETE FROM requests WHERE stamp<?").run(Date.now() - 86400000);
    state.runs.unshift(record);
    state.runs.length = Math.min(50, state.runs.length);
    save();
    return record;
  }
  // agent-eval normally stringifies numeric variables. Transport the parameters
  // as one JSON string so IDs, booleans and numeric tool arguments survive.
  app.post(
    "/api/eval/:project/:agent",
    (req, res, next) => {
      if (!req.runner) fail(403, "批跑专用入口需要目标运行令牌");
      const ref = req.get("Idempotency-Key");
      if (!/^ae-[a-f0-9]{16}-exec-\d+-r\d+-t1$/.test(ref || ""))
        fail(400, "缺少有效的单轮执行编号");
      const { paramsJson, ...input } = req.body || {};
      if (
        !input.revision ||
        !input.message ||
        typeof paramsJson !== "string" ||
        paramsJson.length > 16384 ||
        Object.keys(input).some((k) => !["revision", "message"].includes(k))
      )
        fail(400, "无效的批跑请求");
      let params;
      try {
        params = JSON.parse(paramsJson);
      } catch {
        fail(400, "无效的批跑参数 JSON");
      }
      req.body = { ...input, params };
      req.evaluation = { ref, inputHash: digest([input.message, paramsJson]) };
      next();
    },
    run,
  );
  app.post("/api/run/:project/:agent", run);
  async function run(req, res) {
    const ctx = lookup(req);
    const args = job.parse(req.body);
    if (args.revision && args.revision !== ctx.revision)
      fail(409, "目标版本发生变化，请重新建立批次");
    if (ctx.a.controls?.strict && args.message.length > 1500)
      fail(400, "原问超过 1500 个字符");
    for (const k of Object.keys(args.params))
      if (!ctx.a.bindings.some((b) => b.input === k))
        throw Error("未声明的外部参数 " + k);
    const rid = req.get("Idempotency-Key");
    if (!rid) return res.json(await execute(req, ctx, args, randomUUID()));
    if (!/^[a-zA-Z0-9._-]{1,128}$/.test(rid)) fail(400, "无效幂等键");
    const key = digest([
        ctx.key,
        ctx.role,
        req.runner === true,
        rid,
        ...(req.evaluation ? ["agent-eval"] : []),
      ]),
      fp = digest([ctx.revision, args]);
    const seen = db.prepare("SELECT * FROM requests WHERE key=?").get(key);
    if (seen) {
      if (seen.fingerprint !== fp) fail(409, "幂等键对应的输入不一致");
      if (pending.has(key)) return res.json(await pending.get(key));
      const r = db.prepare("SELECT body FROM turns WHERE id=?").get(seen.turn);
      if (!r) fail(409, "上次任务状态不明或记录已过期，请人工复核");
      return res.json(JSON.parse(r.body));
    }
    const turn = randomUUID();
    db.prepare("INSERT INTO requests VALUES(?,?,?,?)").run(
      key,
      fp,
      turn,
      Date.now(),
    );
    const task = execute(req, ctx, args, turn);
    pending.set(key, task);
    try {
      res.json(await task);
    } catch (e) {
      if (e.http === 429)
        db.prepare("DELETE FROM requests WHERE key=?").run(key);
      throw e;
    } finally {
      pending.delete(key);
    }
  }
  return { stats, snapshot, removeHistory };
}

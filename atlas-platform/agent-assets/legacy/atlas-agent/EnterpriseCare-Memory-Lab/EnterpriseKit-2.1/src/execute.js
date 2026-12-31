import { runtime } from "../studio/runtime.js";
import { artifact } from "./build.js";
import { fixture } from "../data/demo.js";
import { plan, scope, deny, review, stop } from "./policy.js";
import { readStatement, comparePeriods, deliver, render } from "./ledger.js";
import { verifySpecial } from "./special.js";
import { randomUUID } from "node:crypto";

// 只给受控运行时一个已经裁剪的投影。工具输入中的自报身份无效。
export function project(db) {
  const g = db.grant;
  if (!scope(db, Date.now())) return { grant: null };
  const history = Object.fromEntries(
    Object.entries(db.history)
      .filter(([p]) => g.periods.includes(p))
      .map(([p, v]) => [
        p,
        Object.fromEntries(
          Object.entries(v).filter(([k]) => g.orgs.includes(k)),
        ),
      ]),
  );
  const records = db.records.filter(
    (r) =>
      r.tenant === g.tenant &&
      g.periods.includes(r.period) &&
      g.accounts.includes(r.account),
  );
  return structuredClone({
    ...db,
    history,
    records,
    lab: g.role === "finance" ? db.lab : null,
  });
}
export function reference(query, db, aliases = {}) {
  let v = plan({ query }, db, aliases, Date.now());
  if (v.status) return v;
  const kind = v.kind;
  v = readStatement(v);
  if (kind === "delta") v = comparePeriods(readStatement(v));
  else if (kind !== "read") v = verifySpecial(v);
  return deliver(v, Date.now());
}
export async function sandbox(agent, query, params = {}, log = []) {
  const rt = runtime(
    agent,
    params,
    async () => {
      throw Error("不允许外部调用");
    },
    (type, name) => log.push({ type, name }),
  );
  const q = await rt.compact(await rt.hook("beforeRun", query));
  const text = await rt.tool("enterpriseCare", { query: q });
  return rt.hook("afterRun", text);
}
// 外部价格、模型和用户提供的 params 均不能改变租户或证据。
// getDb 必须由宿主根据经过验证的会话提供，HTTP 不接受 db、grant 或 aliases。
export function createRunner(tenant, aliases = {}, mode = "bound") {
  if (
    !["studio", "bound"].includes(mode) ||
    (mode === "studio" && tenant !== "DEMO")
  )
    throw Error("模式与租户不匹配");
  const fixed = structuredClone(aliases);
  const agent = artifact(fixed, mode).project.agents[0];
  return async function run(
    query,
    getDb = mode === "studio" ? () => fixture() : null,
  ) {
    const id = randomUUID(),
      start = performance.now(),
      trace = [];
    const finish = (a) => ({
      requestId: id,
      result: a,
      text: render(a),
      ms: Math.round(performance.now() - start),
      trace,
    });
    if (typeof getDb !== "function") return finish(deny());
    try {
      const raw = getDb();
      if (!raw || raw.tenant !== tenant || !scope(raw, Date.now()))
        return finish(deny());
      const db = project(raw);
      const safe =
        typeof query === "string" &&
        query.length <= 160 &&
        !/[\u0000-\u001f]/.test(query)
          ? query.trim()
          : "输入格式无效";
      const text = await sandbox(
        agent,
        safe,
        mode === "studio" ? {} : { projection: db },
        trace,
      );
      const current = getDb();
      if (
        !current ||
        current.tenant !== tenant ||
        !scope(current, Date.now()) ||
        JSON.stringify(current.grant) !== JSON.stringify(db.grant)
      )
        return finish(deny());
      if (db.snapshot !== current.snapshot)
        return finish(review("SNAPSHOT_CHANGED"));
      const expected = reference(safe, project(current), fixed);
      if (text !== render(expected)) return finish(review("OUTPUT_MISMATCH"));
      return finish(expected);
    } catch {
      return finish(
        stop("ERROR", "SERVICE", "服务暂不可用，请保留追踪号后重试。"),
      );
    }
  };
}

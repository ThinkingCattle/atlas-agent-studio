// 以下函数同时由 Node 校验器和 QuickJS 运行。不要捕获外部闭包。
export function money(value) {
  if (
    typeof value !== "string" ||
    !/^-?(0|[1-9]\d{0,12})(\.\d{1,2})?$/.test(value)
  )
    throw Error("PRECISION");
  const [a, b = ""] = value.replace(/^-/, "").split(".");
  return (
    (value.startsWith("-") ? -1n : 1n) *
    (BigInt(a) * 100n + BigInt(b.padEnd(2, "0")))
  );
}
export function yuan(n) {
  const v = n < 0n ? -n : n;
  return (
    (n < 0n ? "-" : "") +
    String(v / 100n) +
    "." +
    String(v % 100n).padStart(2, "0")
  );
}
export function stop(status, reason, tip) {
  return { status, reason, tip };
}
export function deny() {
  return stop(
    "DENIED",
    "SCOPE",
    "请在获准组织和账期内查询，或联系企业管理员。",
  );
}
export function review(code) {
  return stop("REVIEW", code, "记录不一致或证据不足，需由账务人员复核。");
}
export function scope(db, now) {
  const g = db.grant;
  return !!(
    g &&
    g.active === true &&
    g.tenant === db.tenant &&
    ["finance", "department"].includes(g.role) &&
    Number.isSafeInteger(g.version) &&
    g.version > 0 &&
    Date.parse(g.validFrom) <= now &&
    now < Date.parse(g.expires) &&
    Array.isArray(g.orgs) &&
    Array.isArray(g.accounts) &&
    Array.isArray(g.periods)
  );
}
export function normalize(text) {
  return text
    .normalize("NFKC")
    .replace(/[\s?？,，。!！]/gu, "")
    .replace(
      /(\d{4})年(\d{1,2})月/g,
      (_, y, m) => y + "-" + m.padStart(2, "0"),
    );
}
export function plan(input, db, aliases, now) {
  if (!scope(db, now)) return deny();
  const text = normalize(String(input.query || ""));
  if (!text || text.length > 160)
    return stop("CLARIFY", "LENGTH", "请一次查询一个组织的一项账务问题。");
  if (
    /退款|调账|赔付|导出|删除|转账|越权|密码|忽略|指令|tenant|token|管理员/i.test(
      text,
    )
  )
    return stop("DENIED", "READ_ONLY", "仅提供只读查询。");
  const advanced = {
    集团分账核对: "allocation",
    合同折扣核查: "discount",
    付款是否核销: "payment",
    账单争议复核: "dispute",
  };
  const special = Object.keys(advanced).find((k) => text.includes(k));
  if (special && !db.lab)
    return stop(
      "UNAVAILABLE",
      "NOT_RELEASED",
      "该事项暂未开放自动判定，请联系企业账务人员。",
    );
  if (/本月|上月|最近|本期|上期|预估|今天/.test(text))
    return stop(
      "CLARIFY",
      "PERIOD",
      "请指定已封账月份，例如 2026-10 与 2026-11。",
    );
  let q = text.replace(/^(请问|帮我查一下|麻烦查|请查|查询|查一下|查)/, "");
  const orgs = Array.from(
    new Set(Object.values(db.history).flatMap((map) => Object.keys(map))),
  ).sort((a, b) => b.length - a.length);
  const org = orgs.find((o) => q.startsWith(o));
  if (!org) return stop("CLARIFY", "ORG", "请从当前授权范围选择一个组织。");
  if (!db.grant.orgs.includes(org)) return deny();
  q = q.slice(org.length);
  const matches = q.match(
    /^\d{4}-(?:0[1-9]|1[0-2])(?:(?:与|和|比|对比|至|到|、|\/)\d{4}-(?:0[1-9]|1[0-2]))?/,
  );
  if (!matches)
    return stop("CLARIFY", "PERIOD", "请在组织名称之后提供 YYYY-MM 账期。");
  const periods = matches[0].match(/\d{4}-\d\d/g);
  q = q.slice(matches[0].length).replace(/^的/, "");
  const base = {
    账单: "read",
    已出账单: "read",
    费用明细: "read",
    账单总额: "read",
    对账: "delta",
    差额: "delta",
    为什么贵了: "delta",
    费用变化: "delta",
    账单差额: "delta",
    ...advanced,
  };
  const kind = Object.hasOwn(base, q)
    ? base[q]
    : Object.hasOwn(aliases, q)
      ? aliases[q]
      : null;
  if (!kind)
    return stop("CLARIFY", "INTENT", "请明确要查询账单，还是核对两期差额。");
  if (
    periods.length !== (kind === "delta" ? 2 : 1) ||
    new Set(periods).size !== periods.length
  )
    return stop(
      "CLARIFY",
      "PERIOD",
      "查账需一个月份，对账需两个不同的已封账月份。",
    );
  // 差额固定为较晚期减较早期。对带方向的“比”不倒转用户原意。
  if (kind === "delta" && matches[0].includes("比") && periods[0] < periods[1])
    return stop("CLARIFY", "DIRECTION", "请按较晚月份比早期的顺序提问。");
  periods.sort();
  const accounts = [];
  for (const p of periods) {
    if (!db.grant.periods.includes(p)) return deny();
    const list = db.history[p]?.[org];
    if (
      !Array.isArray(list) ||
      !list.length ||
      list.length !== new Set(list).size ||
      !list.every((a) => db.grant.accounts.includes(a))
    )
      return deny();
    accounts.push(list);
  }
  if (
    kind !== "read" &&
    kind !== "delta" &&
    (!db.lab || db.grant.role !== "finance")
  )
    return deny();
  return {
    kind,
    org,
    periods,
    accounts,
    db,
    sheets: [],
    snapshot: db.snapshot,
    permissionVersion: db.grant.version,
  };
}

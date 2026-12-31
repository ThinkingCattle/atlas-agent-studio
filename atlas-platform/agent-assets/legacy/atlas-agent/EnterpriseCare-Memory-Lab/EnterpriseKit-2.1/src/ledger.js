import { scope, deny, review, stop, yuan, money } from "./policy.js";
// 账务层仅在已确定的历史范围内取数，不根据用户提供的租户或交易号查询。
export function readStatement(x) {
  if (x.status) return x;
  const { db, periods, accounts } = x;
  const i = x.sheets.length,
    period = periods[i];
  if (
    !period ||
    !db.snapshot ||
    db.snapshot !== x.snapshot ||
    !Number.isFinite(Date.parse(db.asOf))
  )
    return review("SNAPSHOT");
  const sheet = { period, rows: [], missing: [] };
  for (const account of accounts[i]) {
    const rows = db.records.filter(
      (r) =>
        r.tenant === db.tenant &&
        r.period === period &&
        r.account === account &&
        r.current === true,
    );
    if (!rows.length) {
      sheet.missing.push(account);
      continue;
    }
    if (rows.length !== 1 || rows[0].final !== true) return review("VERSION");
    const r = rows[0];
    if (
      r.currency !== "CNY" ||
      r.currency !== db.currency ||
      r.tax !== "含税" ||
      r.tax !== db.tax
    )
      return review("BASIS");
    if (
      !/^[A-Z0-9-]{1,40}$/.test(r.id) ||
      !Number.isSafeInteger(r.version) ||
      r.version < 1 ||
      !Array.isArray(r.lines) ||
      !r.lines.length
    )
      return review("EVIDENCE");
    const prior = x.sheets.flatMap((s) => s.rows).concat(sheet.rows);
    if (prior.some((a) => a.id === r.id)) return review("DUPLICATE");
    const seen = new Set(prior.flatMap((a) => a.lines.map((l) => l.id)));
    let total = 0n;
    try {
      for (const l of r.lines) {
        if (
          !["月租", "用量费", "冲正", "待归类"].includes(l.kind) ||
          !l.id ||
          seen.has(l.id)
        )
          return review("LINE");
        seen.add(l.id);
        total += money(l.amount);
      }
      if (money(r.total) !== total) return review("UNBALANCED");
    } catch {
      return review("PRECISION");
    }
    sheet.rows.push(r);
  }
  x.sheets.push(sheet);
  return x;
}
export function comparePeriods(x) {
  if (x.status) return x;
  const [a, b] = x.sheets;
  if (!a || !b || a.period >= b.period) return review("PERIOD");
  if (a.missing.length || b.missing.length) return x;
  const common = a.rows
    .map((r) => r.account)
    .filter((k) => b.rows.some((r) => r.account === k));
  if (!common.length) return review("NON_COMPARABLE");
  const parts = {
    月租: 0n,
    用量费: 0n,
    冲正: 0n,
    新增账户: 0n,
    退出账户: 0n,
    待归类: 0n,
  };
  let delta = 0n;
  for (const [s, d] of [
    [a, -1n],
    [b, 1n],
  ])
    for (const r of s.rows) {
      delta += money(r.total) * d;
      if (common.includes(r.account))
        for (const line of r.lines) parts[line.kind] += money(line.amount) * d;
      else parts[d === 1n ? "新增账户" : "退出账户"] += money(r.total) * d;
    }
  if (Object.values(parts).reduce((u, v) => u + v, 0n) !== delta)
    return review("DELTA");
  x.delta = yuan(delta);
  x.parts = Object.fromEntries(
    Object.entries(parts).map(([k, v]) => [k, yuan(v)]),
  );
  return x;
}
export function deliver(x, now) {
  if (x.status) return x;
  const { db, kind, org, periods, sheets } = x;
  if (
    !scope(db, now) ||
    x.permissionVersion !== db.grant.version ||
    x.snapshot !== db.snapshot
  )
    return deny();
  if (sheets.length !== periods.length || !sheets.length)
    return review("PERIOD");
  const incomplete = sheets.some((s) => s.missing.length);
  const evidence = sheets.flatMap((s) =>
    s.rows.map((r) => r.id + "@" + r.version),
  );
  if (!evidence.length)
    return stop(
      "PARTIAL",
      "NO_DATA",
      "缺少可核对的已出账记录，不能按零费用处理。",
    );
  if (!["delta", "read"].includes(kind) && !x.labResult)
    return review("NOT_VERIFIED");
  const answer = {
    status: incomplete ? "PARTIAL" : "OK",
    kind,
    org,
    periods,
    asOf: db.asOf,
    snapshot: x.snapshot,
    currency: db.currency,
    tax: db.tax,
    evidence,
    coverage: sheets.map((s) => [
      s.rows.length,
      s.rows.length + s.missing.length,
    ]),
    reconciliation: incomplete ? "未完成" : "已对平",
    explanation:
      kind !== "delta"
        ? "不适用"
        : incomplete
          ? "无法解释"
          : x.parts["待归类"] === "0.00"
            ? "已分解到费用项"
            : "部分解释",
    items: sheets.map((s) =>
      s.rows.map((r) => ({
        ref: r.id + "@" + r.version,
        account: r.account,
        amount: r.total,
        lines: r.lines.map((l) => [l.kind, l.amount]),
      })),
    ),
  };
  if (incomplete)
    answer.tip =
      "仅展示已核实明细，缺失账户不能按零费用计算，暂不提供总额或差额。";
  else {
    answer.totals = sheets.map((s) =>
      yuan(s.rows.reduce((t, r) => t + money(r.total), 0n)),
    );
    if (kind === "delta") {
      answer.delta = x.delta;
      answer.parts = x.parts;
    }
    if (x.labResult) answer.lab = x.labResult;
  }
  return answer;
}
export function render(a) {
  const prefix = "【合成演示 · " + a.status + "】";
  if (!a.items) return prefix + a.tip;
  const lines = [
    prefix +
      a.org +
      " ｜ " +
      a.currency +
      " " +
      a.tax +
      " ｜ 快照 " +
      a.snapshot +
      " ｜ " +
      a.asOf,
  ];
  a.periods.forEach((p, i) => {
    lines.push(
      p +
        " 覆盖 " +
        a.coverage[i].join("/") +
        (a.totals ? "  合计 " + a.totals[i] + " 元" : ""),
    );
    for (const r of a.items[i])
      lines.push(
        "账户 " +
          r.account +
          "  " +
          r.amount +
          " 元  " +
          r.lines.map(([k, v]) => k + " " + v).join("，") +
          "  凭据 " +
          r.ref,
      );
  });
  if (a.delta !== undefined)
    lines.push(
      "后期减前期 " +
        a.delta +
        " 元，" +
        a.explanation +
        "。" +
        Object.entries(a.parts)
          .map(([k, v]) => k + " " + v)
          .join("，") +
        "。待归类金额暂无法归因。",
    );
  if (a.tip) lines.push(a.tip);
  if (a.lab)
    lines.push("仅限内部复核 · " + a.lab.message + " 依据 " + a.lab.ref);
  return lines.join("\n");
}

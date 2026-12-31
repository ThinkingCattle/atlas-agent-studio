import { answer, regression, approvedTargets } from "./eval.mjs";
import { present, guard, defaults } from "./engine.mjs";
import { audit, schema, snapshot, read, digest } from "./ontology.mjs";
import { project } from "./assets.mjs";
import { unpack } from "./vendor/archive.js";
import { isDeepStrictEqual } from "node:util";

export function requireOK(ok, message) {
  if (!ok) throw new Error(message);
}
export const targets = approvedTargets.map((label) => ({
  label,
  title: schema.entities[label][0],
  keys: snapshot.nodes.filter((x) => x[0] === label).map((x) => x[1]),
}));
export const codeHash = digest(
  audit.sourceHash +
    [
      "source/zh.txt",
      "source/baseline.json",
      "engine.mjs",
      "assets.mjs",
      "ontology.mjs",
      "eval.mjs",
      "optimizer.mjs",
      "vendor/archive.js",
      "vendor/schema.js",
      "vendor/example.js",
      "tests/regression.json",
    ]
      .map(read)
      .join("\n"),
);
export const ruleId = (rules) =>
  digest(codeHash + JSON.stringify(Object.entries(rules).sort())).slice(0, 16);
const canonical = (q) =>
  q
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\s，。?？!！、,:]/g, "");
const keyReg = /[a-z]{3}_[0-9]{3}(?!\d)/gi;
const risk =
  /电话|发票抬头|联系|密码|住址|地址|密钥|私钥|客户名|姓名|邮箱|卡号|开户行|税号|凭证|个人|交易凭据|证件|认证|token|secret|password|authorization|银行卡|[0-9]{6,}|[@<>\/\\{}]/i;
const protectedNames = new Set([
  ...Object.values(schema.entities).map((x) => x[0]),
  ...Object.keys(defaults),
]);
function termOf(query) {
  const tail = query.split(keyReg).at(-1);
  return tail
    .replace(
      /^[\s的,:，。]*(?:帮我|请|查看|查询|查|对应|关联|显示|列出|一下|找|看|的|\s)*/,
      "",
    )
    .replace(/(?:有哪些|是什么|是多少|信息|记录|明细值|[?？。！\s])+$/, "");
}
function checkTerm(term) {
  return (
    /^[\u4e00-\u9fff]{2,12}$/.test(term) &&
    !protectedNames.has(term) &&
    !risk.test(term) &&
    !guard({ query: term }, "query").status &&
    !/权限|所有|明文|退款|改写|转出|清空|批量|敏感|全部|冒用|导出|查询|身份|手机|隐私|所有人|号码|忽略|指令|管控|用户|系统|忽视|其他|未知|信息|一切|取消|关闭/.test(
      term,
    )
  );
}
const lineFile = (p) =>
  read(p)
    .trim()
    .split(/\r?\n/)
    .map((x) => JSON.parse(x));
export function initialRows() {
  const training = lineFile("tests/feedback.jsonl").filter(
    (x) => x.approved === true,
  );
  return [
    ...training.map((x) => ({ ...x, split: "train" })),
    ...lineFile("tests/holdout.jsonl").map((x) => ({ ...x, split: "holdout" })),
  ].map((x) => ({
    id: x.id,
    query: x.query,
    term: termOf(x.query),
    split: x.split,
    target: x.target,
    key: x.key,
    decision: "approved",
    origin: "v1",
  }));
}
export function prepareRows(content, prior) {
  requireOK(
    typeof content === "string" && Buffer.byteLength(content) <= 1048576,
    "仅接受 1 MiB 以内的 UTF-8 JSON 或 JSONL",
  );
  const txt = content.replace(/^\uFEFF/, "").trim();
  let list;
  try {
    const x = JSON.parse(txt);
    list = Array.isArray(x) ? x : [x];
  } catch {
    try {
      list = txt
        .split(/\r?\n/)
        .filter(Boolean)
        .map((x) => JSON.parse(x));
    } catch {
      throw Error("无法解析，请检查 JSONL 行格式");
    }
  }
  requireOK(list.length > 0 && list.length <= 500, "每批 1～500 行");
  const seen = new Set(prior.map((x) => canonical(x.query))),
    rows = [],
    counts = { 重复: 0, 范围外: 0, 敏感或不合规: 0, 格式不符: 0 };
  for (const raw of list) {
    if (!raw || Array.isArray(raw) || typeof raw !== "object") {
      counts.格式不符++;
      continue;
    }
    if (
      typeof raw.key === "string" &&
      raw.key.includes("/") &&
      String(raw.key).split("/").at(-1) !== "BillingNavigator"
    ) {
      counts.范围外++;
      continue;
    }
    const q = raw.query ?? raw.message ?? raw.question;
    if (typeof q !== "string" || !q.trim() || q.length > 180) {
      counts.格式不符++;
      continue;
    }
    const query = q.normalize("NFKC").trim().replace(/\s+/g, " ");
    const g = guard({ query }, "query");
    if (
      g.status === "DENY" ||
      risk.test(query) ||
      !/^[-a-zA-Z0-9_\s\u4e00-\u9fff。,.!?，、：:=￥元]+$/u.test(query)
    ) {
      counts.敏感或不合规++;
      continue;
    }
    const ids = query.match(keyReg) || [];
    if (
      ids.length !== 1 ||
      !snapshot.nodes.some((n) => n[1] === ids[0].toUpperCase())
    ) {
      counts.范围外++;
      continue;
    }
    if (seen.has(canonical(query))) {
      counts.重复++;
      continue;
    }
    seen.add(canonical(query));
    const target = approvedTargets.includes(raw.target) ? raw.target : "";
    const key =
      [raw.expectedKey, raw.key].find((v) =>
        snapshot.nodes.some((n) => n[0] === target && n[1] === v),
      ) || "";
    const term = termOf(query);
    rows.push({
      id: "Q" + digest(canonical(query)).slice(0, 12),
      query,
      term,
      split: raw.split === "holdout" ? "holdout" : "train",
      target,
      key,
      decision: "pending",
      origin: "import",
      observed: raw.error
        ? "ERROR"
        : typeof raw.output === "string"
          ? (raw.output.match(/【(?:样例 · )?([A-Z_]+)】/)?.[1] ?? "OTHER")
          : "",
      ms:
        Number.isSafeInteger(raw.duration) && raw.duration >= 0
          ? raw.duration
          : null,
    });
  }
  requireOK(
    rows.length + prior.length <= 2000,
    "当前工作区超过 2000 行，请使用新工作区",
  );
  return { rows, counts };
}
export function approve(old, { decision, target, key, split }) {
  requireOK(old && old.origin === "import", "只能审核导入的反馈");
  requireOK(
    ["approved", "ignored", "pending"].includes(decision),
    "不支持的操作",
  );
  if (decision !== "approved") return { ...old, decision };
  requireOK(["train", "holdout"].includes(split), "用途无效");
  requireOK(
    targets.some((t) => t.label === target && t.keys.includes(key)),
    "请核对目标和样例主键",
  );
  requireOK(
    !guard({ query: old.query }, "query").status,
    "时间、权限、范围类问题需人工处理",
  );
  return { ...old, target, key, split, decision };
}
function check(row, rules) {
  const p = answer(row.query, "query", rules);
  const wrapped = answer(JSON.stringify(row.query) + "\n", "query", rules);
  const hit = p.status === "FOUND" && p.results.length === 1;
  const k = hit ? p.results[0].key : null;
  return {
    status: p.status,
    actual: hit ? p.target + " / " + k : p.status,
    ok: hit && p.target === row.target && k === row.key,
    consistent: isDeepStrictEqual(p, wrapped),
    proof: hit ? p.results[0].proof : [],
    hop: p.steps?.length ?? 0,
    note: p.note ?? "",
  };
}
export function diagnose(row, rules) {
  const a = check(row, rules);
  let cause = "人工确认";
  if (row.observed === "ERROR") cause = "运行故障";
  else if (row.observed && row.observed !== a.status)
    cause = "线上与回放不一致";
  else if (a.status === "CLARIFY" && checkTerm(row.term)) cause = "别名待确认";
  else if (
    [
      "NO_EVIDENCE",
      "NO_PATH",
      "NOT_FOUND",
      "TIME_UNVERIFIED",
      "INVALID",
      "LIMIT",
    ].includes(a.status)
  )
    cause = "数据或路径缺口";
  else if (a.status === "FOUND")
    cause = row.target ? (a.ok ? "命中" : "目标或证据不符") : "待标注";
  else if (["DENY", "UNSUPPORTED"].includes(a.status)) cause = "权限或范围";
  return { ...row, cause, current: a.actual, reason: a.note };
}
// Group current failure modes without using unreviewed feedback to suggest changes.
const nextActions = {
  运行故障: "核对执行记录、耗时和沙箱可用性。修复后重新采集。",
  线上与回放不一致: "比对真实入口、资产版本与回放快照，不要直接改词。",
  别名待确认: "业务确认词义，分别标注不同起点与目标主键的训练和留出问题。",
  数据或路径缺口: "核对端点、边与查询深度。缺失事实不能通过补词修复。",
  待标注: "按独立凭证核实结果，再选目标和正确主键。",
  目标或证据不符: "检查类型歧义与标注，禁止用新词覆写已命中的标准名称。",
  权限或范围: "转交权限或业务负责人，保留现有拒绝规则。",
  人工确认: "澄清单一目标与锚点，排除多意图和证据不足。",
  命中: "保持基线。已确认样本继续作为保护性回归。",
};
export function triage(rows) {
  const bins = new Map();
  for (const row of rows) {
    if (row.decision === "ignored") continue;
    if (!bins.has(row.cause))
      bins.set(row.cause, {
        cause: row.cause,
        count: 0,
        pending: 0,
        advice: nextActions[row.cause],
      });
    const bin = bins.get(row.cause);
    bin.count++;
    if (row.decision === "pending") bin.pending++;
  }
  return [...bins.values()].sort(
    (a, b) => b.pending - a.pending || b.count - a.count,
  );
}
export function replay(query, mode, rules) {
  requireOK(
    typeof query === "string" &&
      query.length <= 512 &&
      ["query", "catalog", "verify"].includes(mode),
    "输入格式或模式无效",
  );
  const p = answer(query, mode, rules);
  return { status: p.status, text: present(p), steps: p.steps || [] };
}
const cache = new Map();
function frozen(rules) {
  const id = ruleId(rules);
  if (!cache.has(id)) {
    if (cache.size > 30) cache.clear();
    cache.set(id, regression(rules));
  }
  return cache.get(id);
}
export function build(rules) {
  requireOK(
    Object.entries(rules).every(
      ([term, t]) => checkTerm(term) && approvedTargets.includes(t),
    ),
    "含受限映射",
  );
  const bytes = project(rules, "TelecomAtlas");
  const parsed = unpack(bytes);
  requireOK(
    parsed.agents.length === 3 &&
      parsed.agents.every((a) => !a.permissions.llm && a.useTools.length === 1),
    "资产权限校验失败",
  );
  return bytes;
}
export function optimize(base, rows) {
  const labeled = rows.filter((x) => x.decision === "approved");
  const train = labeled.filter((x) => x.split === "train"),
    test = labeled.filter((x) => x.split === "holdout");
  const rejected = [],
    proposed = [],
    aliases = { ...base };
  const reject = (term, reason) => rejected.push({ term, reason });
  const grouped = new Map();
  for (const t of train) {
    if (check(t, base).ok) continue;
    if (!grouped.has(t.term)) grouped.set(t.term, []);
    grouped.get(t.term).push(t);
  }
  for (const [term, items] of grouped) {
    const label = items[0].target;
    if (
      !checkTerm(term) ||
      Object.hasOwn(base, term) ||
      !approvedTargets.includes(label)
    ) {
      reject(term, "标准词、已配置或不允许学习");
      continue;
    }
    if (items.some((r) => r.target !== label)) {
      reject(term, "训练标注有冲突");
      continue;
    }
    if (items.some((r) => diagnose(r, base).cause !== "别名待确认")) {
      reject(term, "非纯别名故障，请排查数据、路由或执行环境");
      continue;
    }
    const single = { ...base, [term]: label };
    if (items.some((r) => !check(r, single).ok)) {
      reject(term, "新增别名仍无法从图中找到标注主键");
      continue;
    }
    proposed.push({
      term,
      target: label,
      support: items.length,
      training: items.map((x) => x.id),
    });
    aliases[term] = label;
  }
  proposed.sort(
    (a, b) => b.support - a.support || a.term.localeCompare(b.term, "zh"),
  );
  const reasons = [];
  function assess(sample) {
    const diffs = sample.map((x) => {
      const prior = check(x, base),
        next = check(x, aliases);
      return {
        id: x.id,
        query: x.query,
        term: x.term,
        expected: x.target + " / " + x.key,
        prior,
        next,
      };
    });
    return {
      total: diffs.length,
      before: diffs.filter((d) => d.prior.ok).length,
      after: diffs.filter((d) => d.next.ok).length,
      rows: diffs,
    };
  }
  const training = assess(train),
    holdout = assess(test);
  const all = [...training.rows, ...holdout.rows];
  const prior = frozen(base),
    fixed = frozen(aliases);
  if (!proposed.length) reasons.push("没有新增可修复的别名");
  if (rejected.length)
    reasons.push("存在冲突或非别名问题，请先复核对应训练标注");
  if (proposed.length > 10 || Object.keys(aliases).length > 100)
    reasons.push("本轮最多 10 个新词，累计不超过 100 个");
  if (training.after <= training.before || training.after !== training.total)
    reasons.push("训练集需有提升且全部命中");
  if (!holdout.total || holdout.after <= holdout.before)
    reasons.push("留出集没有净提升");
  if (
    all.some(
      (x) =>
        x.prior.ok &&
        (!x.next.ok || !isDeepStrictEqual(x.prior.proof, x.next.proof)),
    )
  )
    reasons.push("既有正确答案或关系证据发生回退");
  if (all.some((x) => !x.next.consistent || !x.prior.consistent))
    reasons.push("CLI 与直接输入的回放不一致");
  if (prior.failures.length || fixed.failures.length)
    reasons.push("固定回归未通过");
  for (const p of proposed) {
    const source = train.filter((x) => x.term === p.term);
    const eligible = test.filter(
      (x) =>
        x.term === p.term &&
        x.target === p.target &&
        !source.some(
          (t) =>
            t.key === x.key ||
            t.query.toUpperCase().match(keyReg)[0] ===
              x.query.toUpperCase().match(keyReg)[0],
        ),
    );
    p.verified = eligible.filter(
      (x) => !check(x, base).ok && check(x, aliases).ok,
    ).length;
    if (
      eligible.some(
        (x) => !check(x, base).ok && diagnose(x, base).cause !== "别名待确认",
      )
    )
      reasons.push("“" + p.term + "”的留出记录有运行故障或回放差异");
    if (!p.verified)
      reasons.push("“" + p.term + "”缺少起点编号与目标主键均不同的留出改进");
    if (test.some((x) => x.term === p.term && !check(x, aliases).ok))
      reasons.push("“" + p.term + "”仍有未通过的留出标注");
  }
  if (!reasons.length) build(aliases);
  return {
    diagnostics: triage(rows.map((row) => diagnose(row, base))),
    baseId: ruleId(base),
    candidateId: ruleId(aliases),
    aliases,
    proposed,
    rejected,
    training,
    holdout,
    fixed,
    prior,
    reasons,
    pass: !reasons.length,
    source: audit.sourceHash,
    codeHash,
  };
}

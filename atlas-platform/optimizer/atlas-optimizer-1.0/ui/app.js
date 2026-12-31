const $ = (id) => document.getElementById(id);
const key = location.hash.slice(1) || sessionStorage.getItem("key");
if (key) {
  sessionStorage.setItem("key", key);
  history.replaceState(null, "", "/");
}
let scope = "practice",
  page = "review",
  s,
  busy = false,
  filter = "all",
  word = "",
  offset = 0,
  focus = "";
const esc = (x) =>
  String(x ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
const labels = {
  review: "对照评测",
  inbox: "反馈审核",
  trace: "问题回放",
  history: "版本记录",
};
const tag = (t, c = "soft") => `<span class="tag ${c}">${esc(t)}</span>`;
const button = (action, text, value = "", style = "") =>
  `<button data-act="${action}" data-id="${esc(value)}" class="${style}">${esc(text)}</button>`;
const table = (cols, rows) =>
  `<div class="scroll"><table><thead><tr>${cols.map((t) => "<th>" + t + "</th>").join("")}</tr></thead><tbody>${rows.map((c) => "<tr>" + c.map((x) => '<td class="' + (typeof x === "string" && x.includes('data-act="replay"') ? "wrap" : "") + '">' + x + "</td>").join("") + "</tr>").join("")}</tbody></table></div>`;
const box = (t, body, more = "") =>
  `<section class="panel"><div class="row"><h2>${t}</h2><div class="buttons">${more}</div></div>${body}</section>`;
const stats = (a) =>
  '<div class="stats">' +
  a
    .map(
      ([title, value, note]) =>
        `<div class="stat"><p>${esc(title)}</p><b>${esc(value)}</b><small>${esc(note)}</small></div>`,
    )
    .join("") +
  "</div>";
function notify(text, bad = false) {
  $("notice").innerHTML = text
    ? '<div class="step ' + (bad ? "bad" : "ok") + '">' + esc(text) + "</div>"
    : "";
}
async function call(path, action, data) {
  const r = await fetch("/api/" + path, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: "Bearer " + key,
    },
    body: JSON.stringify({ scope, revision: s?.revision, action, data }),
  });
  if (!r.ok) throw Error((await r.json()).error);
  return path === "zip" ? r.blob() : r.json();
}
function save(blob, path) {
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = path;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}
async function task(fn) {
  if (busy) return;
  busy = true;
  $("scope").disabled = true;
  notify("处理中，请稍候…");
  try {
    const msg = await fn();
    notify(msg || "");
  } catch (e) {
    notify(e.message, true);
  } finally {
    busy = false;
    $("scope").disabled = false;
  }
}
async function refresh() {
  s = await call("state");
  draw();
}
function draw() {
  document
    .querySelectorAll("[data-page]")
    .forEach((n) => n.classList.toggle("selected", n.dataset.page === page));
  $("title").textContent = labels[page];
  $("crumb").textContent =
    (scope === "practice" ? "演练空间" : "本地工作区") +
    "   /   TelecomAtlas   ·   " +
    s.active;
  $("body").innerHTML = {
    review: review,
    inbox: inbox,
    history: historyView,
    trace: trace,
  }[page]();
  if (page === "inbox") {
    list();
    $("filter").value = filter;
    $("search").value = word;
  }
}
function rules() {
  return (
    Object.entries(s.rules)
      .map(
        ([k, v]) =>
          `<div class="rule"><b>${esc(k)}</b> → <code>${esc(v)}</code></div>`,
      )
      .join("") || '<p class="empty">当前使用标准词表，无附加别名。</p>'
  );
}
function bar(name, a, n, color) {
  return `<div class="pair"><span>${name}</span><strong>${a} / ${n}</strong></div><div class="rail"><svg viewBox="0 0 100 1" preserveAspectRatio="none"><rect x="0" y="0" height="1" width="${(100 * a) / (n || 1)}" fill="${color}"/></svg></div>`;
}
function review() {
  const r = s.review,
    train = s.rows.filter(
      (x) => x.decision === "approved" && x.split === "train",
    ).length,
    test = s.rows.filter(
      (x) => x.decision === "approved" && x.split === "holdout",
    ).length;
  const first = stats([
    ["已审核训练", train, "用于发现目标词"],
    ["留出验证", test, "按不同主键验证"],
    ["当前附加别名", Object.keys(s.rules).length, "单次最多新增 10 个"],
    [
      "待审核",
      s.rows.filter((x) => x.decision === "pending").length,
      "未确认的反馈不参与优化",
    ],
  ]);
  if (!r)
    return (
      first +
      `<div class="panel hero"><h2>${scope === "practice" ? "用旧版标注体验一次优化" : "开始新的优化周期"}</h2><p>${scope === "practice" ? "这里从空别名基线开始，用上一版的 5 条反馈和 10 条留出问题评测。可以查看证据、试用候选、确认后再回退，操作不会影响本地工作区。" : "已沿用上一版本体和规则。先导入脱敏反馈，独立标注训练与留出问题。无新收益的候选会被拦截。"}</p><div class="buttons">${button(scope === "practice" ? "evaluate" : "inbox", scope === "practice" ? "运行对照评测 →" : "前往反馈审核 →", "", "primary")}${button("trace", "试查问题")}</div></div>` +
      '<div class="cols">' +
      box("当前别名", rules()) +
      box(
        "发布条件",
        '<p class="help">只允许扩展目标别名，保持图关系、权限与金额算法不变。</p><ol><li>所有已审核训练问题修复成功</li><li>每个新词有独立主键的留出改进</li><li>原本正确的答案与证据不能回退</li><li>固定回归全通过，工程导出再导入一致</li><li>人工确认后仅切换本工作区版本</li></ol>',
      ) +
      "</div>"
    );
  const expired = r.validUntil <= Date.now();
  const compare = (group, title) =>
    box(
      title,
      table(
        ["问题", "目标 / 主键", "基线", "候选", "跳数"],
        group.rows.map((x) => [
          button("replay", x.query, "", "plain"),
          esc(x.expected),
          tag(x.prior.actual, x.prior.ok ? "ok" : "warn"),
          tag(x.next.actual, x.next.ok ? "ok" : "bad"),
          x.next.hop,
        ]),
      ),
    );
  const rulesList = r.proposed
    .map(
      (x) =>
        `<div class="rule"><b>${esc(x.term)}</b><span>→</span><code>${esc(x.target)}</code><small>训练 ${x.support} · 留出改善 ${x.verified}</small></div>`,
    )
    .join("");
  return (
    stats([
      ["候选别名", r.proposed.length, "新增目标词"],
      [
        "训练命中",
        r.training.after + " / " + r.training.total,
        "基线 " + r.training.before + " 条",
      ],
      [
        "留出命中",
        r.holdout.after + " / " + r.holdout.total,
        "基线 " + r.holdout.before + " 条",
      ],
      ["固定检查", r.fixed.passed + " / " + r.fixed.total, "复用上一版回归集"],
    ]) +
    box(
      "评测结论　" +
        tag(
          expired ? "已过期" : r.pass ? "满足门槛 · 待确认" : "保留基线",
          r.pass && !expired ? "ok" : "warn",
        ),
      `<p class="help">评测编号 ${r.ticket}　·　${new Date(r.created).toLocaleString()}　·　有效期 24 小时</p>` +
        r.reasons.map((t) => "<p>" + esc(t) + "</p>").join("") +
        r.rejected
          .map((x) => "<p>" + esc(x.term) + " · " + esc(x.reason) + "</p>")
          .join(""),
      button("report", "下载评测", r.ticket) +
        (r.pass && !expired
          ? button("candidate", "下载候选 ZIP") +
            button("promote", "确认切换", "", "primary")
          : ""),
    ) +
    '<div class="cols">' +
    box(
      "留出命中对比",
      '<div class="chart">' +
        bar("当前版本", r.holdout.before, test, "#b0b8cf") +
        bar("候选规则", r.holdout.after, test, "#6657d6") +
        '</div><p class="help">命中要求单条结果的实体类型与主键均正确。演练分数不能推算生产准确率。</p>',
    ) +
    box("词条变更", rulesList || '<p class="empty">没有可提交的新词。</p>') +
    "</div>" +
    compare(r.holdout, "留出问题 · 点击回放") +
    compare(r.training, "训练问题")
  );
}
const decisions = { pending: "待审核", approved: "已确认", ignored: "已忽略" };
function inbox() {
  const sample = scope === "practice";
  return (
    (sample
      ? '<div class="step soft">演练空间只读既有标注。如需上传，请在左上角切换到“本地 · TelecomAtlas”。</div>'
      : box(
          "导入脱敏反馈",
          `<p class="help">仅导入已脱敏的 BillingNavigator 单对象问题，最多 500 行、1 MiB。会丢弃原始输出与异常详情。标签导入后需要逐条确认。</p><input type="file" id="file" accept=".json,.jsonl,.txt"><p></p><textarea rows="3" id="payload" placeholder="可粘贴 JSON 数组或 JSONL，每行包含 query，选填 target、expectedKey、split"></textarea><div class="row"><small>只接受单个已知样例编号。请勿上传 store.json 或真实账务数据。</small>${button("import", "导入待审核队列", "", "primary")}</div>`,
        )) +
    box(
      "问题归因 · 不含已忽略记录",
      table(
        ["原因", "记录", "待审", "建议处理"],
        s.diagnostics.map((d) => [
          button("cause", d.cause, "", "plain"),
          d.count,
          d.pending,
          esc(d.advice),
        ]),
      ),
    ) +
    box(
      "反馈明细",
      `<div class="line"><select id="filter"><option value="all">全部</option><option value="pending">待审核</option><option value="approved">已确认</option><option value="ignored">已忽略</option></select><input id="search" placeholder="搜索问题、诊断、实体"></div><div id="records"></div>`,
    )
  );
}
function list() {
  const matches = s.rows.filter(
    (x) =>
      (filter === "all" || x.decision === filter) &&
      [x.query, x.target, x.cause, x.term]
        .join(" ")
        .toLowerCase()
        .includes(word.toLowerCase()),
  );
  if (offset >= matches.length) offset = 0;
  const rows = matches
    .slice(offset, offset + 15)
    .map((x) => [
      button("replay", x.query, "", "plain"),
      esc(x.cause),
      esc(x.current),
      esc(x.target || "—"),
      x.split === "train" ? "训练" : "留出",
      tag(decisions[x.decision], x.decision === "approved" ? "ok" : "soft"),
      x.origin === "import"
        ? x.sealed
          ? "已锁定"
          : button("label", "审核", x.id)
        : "基线",
    ]);
  $("records").innerHTML =
    table(["问题", "诊断", "当前结果", "目标", "用途", "状态", "操作"], rows) +
    `<div class="row pager"><small>共 ${matches.length} 条 · 第 ${1 + offset / 15} 页</small><div class="buttons">${offset ? button("prev", "上一页") : ""}${offset + 15 < matches.length ? button("next", "下一页") : ""}</div></div>`;
}
function trace() {
  return (
    box(
      "输入问题",
      `<div class="line"><select id="mode"><option value="query">账务溯源</option><option value="verify">核对金额</option><option value="catalog">本体字典</option></select><input id="q" maxlength="512" value="${esc(focus || s.rows[0].query)}">${button("ask", "回放", "", "primary")}</div><p class="help">使用同一份本体快照。没有评测时两侧使用当前规则。此处不发起外部模型调用。</p>`,
    ) + '<div id="answer"></div>'
  );
}
function showAnswer(a) {
  const side = (p, title) =>
    box(
      title,
      `<div class="flow">${p.steps.length ? "<strong>" + esc(p.steps[0].from) + "</strong>" : ""}${p.steps.map((x) => tag((x.forward ? "" : "← ") + x.relation + (x.forward ? " →" : "")) + "<strong>" + esc(x.to) + "</strong>").join("")}</div><div class="result">${esc(p.text)}</div>`,
      tag(p.status, p.status === "FOUND" ? "ok" : "soft"),
    );
  $("answer").innerHTML =
    '<div class="cols">' +
    side(a.base, "当前版本") +
    side(a.next, "候选模拟") +
    "</div>";
}
function historyView() {
  return (
    box(
      "当前版本",
      `<p><code>${s.active}</code></p><p class="help">工程 SHA-256</p><code>${s.packageHash}</code><details><summary>附加别名与本体来源</summary>${rules()}<p class="code">本体 SHA-256 · ${s.source}</p></details>`,
      s.history.length
        ? button("rollback", "回退至 " + s.history.at(-1), "", "warn")
        : "",
    ) +
    box(
      "操作记录 · 最近 100 条",
      table(
        ["时间", "操作", "版本", "说明", "报告"],
        s.events.map((e) => [
          new Date(e.time).toLocaleString(),
          esc(e.kind),
          "<code>" + esc(e.version) + "</code>",
          esc(e.detail),
          e.kind.startsWith("评测")
            ? button("report", "下载", e.detail.split(" ")[0])
            : "—",
        ]),
      ),
    )
  );
}
function dialog(content) {
  $("modal").innerHTML = content;
  $("dialog").showModal();
}
function keys() {
  const t = s.targets.find((x) => x.label === $("target").value);
  $("key").innerHTML =
    '<option value="">请核对主键</option>' +
    (!t ? "" : t.keys.map((k) => "<option>" + esc(k) + "</option>").join(""));
}
function audit(id) {
  const x = s.rows.find((r) => r.id === id);
  dialog(
    `<h2>审核反馈</h2><p>${esc(x.query)}</p><p>${tag(x.cause)}　提取词　${esc(x.term)}</p><p class="help">${esc(x.reason)}</p><label>用途<select id="split"><option value="train">训练</option><option value="holdout">留出验证</option></select></label><label>经业务确认的目标<select id="target"><option value="">请选择实体</option>${s.targets.map((t) => '<option value="' + t.label + '">' + esc(t.title) + " / " + t.label + "</option>").join("")}</select></label><label>正确主键<select id="key"></select></label><p class="help">请依照独立证据核对。错误、缺边和超限问题不应用别名修复。</p><div class="buttons">${button("close", "取消")}${button("ignored", "忽略", id)}${button("pending", "转待审", id)}${button("approved", "确认标注", id, "primary")}</div>`,
  );
  $("split").value = x.split;
  $("target").value = x.target;
  keys();
  $("key").value = x.key;
  $("target").onchange = keys;
}
function go(name) {
  page = name;
  draw();
  scrollTo(0, 0);
}
async function action(a, id, b) {
  if (a === "close") {
    $("dialog").close();
    return;
  }
  if (a === "refresh") {
    await refresh();
    return;
  }
  if (a === "cause") {
    word = b.textContent;
    filter = "all";
    offset = 0;
    draw();
    $("records").scrollIntoView({ block: "nearest" });
    return;
  }
  if (a === "prev" || a === "next") {
    offset += a === "prev" ? -15 : 15;
    list();
    return;
  }
  if (["trace", "inbox"].includes(a)) {
    go(a);
    return;
  }
  if (a === "replay") {
    focus = b.textContent;
    go("trace");
    a = "ask";
  }
  if (a === "ask") {
    showAnswer(
      await call("compare", "", { query: $("q").value, mode: $("mode").value }),
    );
    return;
  }
  if (a === "active" || a === "candidate") {
    save(
      await call("zip", "", { kind: a }),
      "TelecomAtlas-" +
        (a === "active" ? s.active : s.review.candidateId) +
        ".zip",
    );
    return;
  }
  if (a === "report") {
    save(
      new Blob(
        [JSON.stringify(await call("report", "", { ticket: id }), null, 2)],
        { type: "application/json" },
      ),
      "review-" + id + ".json",
    );
    return;
  }
  if (a === "label") {
    audit(id);
    return;
  }
  if (a === "promote" || a === "rollback") {
    const next = a === "promote" ? s.review.candidateId : s.history.at(-1);
    dialog(
      "<h2>确认" +
        (a === "promote" ? "切换" : "回退") +
        '本地版本</h2><p class="code">' +
        s.active +
        " → " +
        next +
        '</p><p>仅更改当前工作区。不会自动更新 Atlas 已经导入的工程。</p><div class="buttons">' +
        button("close", "取消") +
        button(
          "confirm",
          a === "promote" ? "确认切换" : "确认回退",
          a,
          "primary",
        ) +
        "</div>",
    );
    return;
  }
  let data = {};
  if (a === "confirm") {
    $("dialog").close();
    a = id;
    data =
      a === "promote"
        ? { ticket: s.review.ticket }
        : { current: s.active, previous: s.history.at(-1) };
  }
  if (["approved", "ignored", "pending"].includes(a)) {
    data = {
      id,
      decision: a,
      target: $("target").value,
      key: $("key").value,
      split: $("split").value,
    };
    $("dialog").close();
    a = "label";
  }
  if (a === "import") data = { content: $("payload").value };
  const v = await call("action", a, data);
  if (a === "evaluate") {
    page = "review";
    scrollTo(0, 0);
  }
  if (["promote", "rollback"].includes(a)) page = "history";
  await refresh();
  if (a === "import")
    return (
      "新增 " +
      v.added +
      " 条 · " +
      Object.entries(v.counts)
        .map(([k, n]) => k + " " + n)
        .join(" · ")
    );
  if (a === "label") return "审核已保存，旧候选已失效。";
  if (a === "evaluate")
    return v.pass
      ? "评测完成，请复核结果后再确认。"
      : "评测完成，保留当前版本。";
  return "本地当前版本已更新。";
}
document.addEventListener("click", (e) => {
  const b = e.target.closest("button");
  if (!b || busy) return;
  if (b.dataset.page && s) {
    notify("");
    go(b.dataset.page);
  }
  if (b.dataset.act) task(() => action(b.dataset.act, b.dataset.id, b));
});
$("scope").onchange = () =>
  task(async () => {
    scope = $("scope").value;
    offset = 0;
    focus = word = "";
    filter = "all";
    page = "review";
    await refresh();
  });
document.addEventListener("change", (e) => {
  if (e.target.id === "filter") {
    filter = e.target.value;
    offset = 0;
    list();
  }
  if (e.target.id === "file")
    task(async () => {
      const f = e.target.files[0];
      if (!f) return;
      if (f.size > 1048576) throw Error("文件超过 1 MiB");
      $("payload").value = await f.text();
    });
});
document.addEventListener("input", (e) => {
  if (e.target.id === "search") {
    word = e.target.value;
    offset = 0;
    list();
  }
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && e.target.id === "q") task(() => action("ask"));
});
task(refresh);

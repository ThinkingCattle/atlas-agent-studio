// Atlas 4.3 reference only. Pure ES5. No network or model. Values are integer fen.
var Atlas43 = (function () {
  "use strict";
  function stop(status, code, message) {
    return { status: status, code: code, message: message, source: "合成演示" };
  }
  function find(list, q) {
    var i;
    for (i = 0; i < list.length; i++) if (list[i].query === q) return list[i];
    return null;
  }
  function keys(v, expected) {
    return (
      !!v &&
      typeof v === "object" &&
      !Array.isArray(v) &&
      Object.keys(v).sort().join(",") === expected
    );
  }
  function start(a, via, list) {
    if (
      !keys(a, via === "atlas_plan" ? "goals,mode,query" : "query") ||
      typeof a.query !== "string" ||
      !a.query.trim() ||
      a.query.length > 1500
    )
      return stop("REVIEW", "INPUT", "请提供完整原问，参数不符合约定。");
    var s = find(list, a.query),
      i;
    if (!s)
      return stop("REVIEW", "NO_CAP", "演示目录未覆盖完整问法，未查询账单。");
    if (via === "atlas_catalog") {
      return {
        status: "CATALOG",
        source: "合成演示",
        cards: s.goals
          ? s.goals.map(function (g) {
              return {
                id: g.cap,
                grain: "invoice",
                unit: g.cap === "bill.total" ? "CNY" : "张",
                scope: "集团已封账单",
                exclude: "分组与跨期"
              };
            })
          : []
      };
    }
    if (via === "atlas_plan") {
      if (
        !s.goals ||
        a.mode !== s.mode ||
        !Array.isArray(a.goals) ||
        a.goals.length !== s.goals.length
      )
        return stop("REVIEW", "PLAN", "不支持该组合。");
      for (i = 0; i < s.goals.length; i++) {
        var g = a.goals[i];
        if (
          !keys(g, "cap,quote") ||
          g.cap !== s.goals[i].cap ||
          g.quote !== s.goals[i].quote
        )
          return stop("REVIEW", "QUOTE", "目标与原问不符。");
      }
    } else if (via !== "atlas_query" || s.tool === "atlas_plan")
      return stop(
        "REVIEW",
        "ENTRY",
        "该并列请求需通过 atlas_plan 提交完整目标。"
      );
    if (s.terminal)
      return stop(
        s.terminal === "EXPLAIN" ? "REVIEW" : s.terminal,
        s.terminal === "EXPLAIN" ? "GLOSSARY" : "ENTRY",
        s.message
      );
    return { spec: s, receipts: [] };
  }
  function ensure(b, c) {
    if (!b) throw Error(c);
  }
  function preflight(x, db) {
    if (x.status) return x;
    var g = db.grant;
    if (
      !g ||
      !g.active ||
      g.tenant !== db.tenant ||
      g.role !== "finance" ||
      g.orgs.indexOf("集团") < 0
    )
      return stop("DENY", "SCOPE", "当前无权读取所需范围。");
    if (
      x.spec.id === "compare" &&
      (g.orgs.indexOf("东区") < 0 || g.orgs.indexOf("西区") < 0)
    )
      return stop("DENY", "SCOPE", "当前无权读取所需分组。");
    if (
      !db.snapshot ||
      !db.asOf ||
      !g.version ||
      !(
        Date.parse(g.validFrom) <= Date.parse(db.asOf) &&
        Date.parse(db.asOf) < Date.parse(g.expires)
      )
    )
      return stop("DENY", "SCOPE", "授权或时间锚点无效。");
    var i, p, h, a;
    for (i = 0; i < x.spec.periods.length; i++) {
      p = x.spec.periods[i];
      h = db.history[p];
      if (g.periods.indexOf(p) < 0)
        return stop("DENY", "PERIOD", "当前无权读取所需账期。");
      if (
        !h ||
        !Array.isArray(h["集团"]) ||
        h["集团"].length !== 2 ||
        h["集团"].slice().sort().join("|") !== "A|B"
      )
        return stop("REVIEW", "MEMBERS", "无法独立确认账期内账户清单。");
      if (
        x.spec.id === "compare" &&
        (!h["东区"] ||
          !h["西区"] ||
          h["东区"].join() !== "A" ||
          h["西区"].join() !== "B")
      )
        return stop("REVIEW", "GROUP", "分组归属与演示合同不符。");
      for (a = 0; a < h["集团"].length; a++)
        if (g.accounts.indexOf(h["集团"][a]) < 0)
          return stop("DENY", "SCOPE", "当前无权读取所需账户。");
    }
    x.snapshot = db.snapshot;
    x.asOf = db.asOf;
    x.grant = g.version;
    x.tenant = db.tenant;
    return x;
  }
  function read(x, db) {
    if (x.status || x.receipts.length >= x.spec.periods.length) return x;
    if (
      !db.grant.active ||
      x.grant !== db.grant.version ||
      x.tenant !== db.tenant
    )
      return stop("DENY", "SCOPE", "授权已变更。");
    var p = x.spec.periods[x.receipts.length];
    x.receipts.push({
      snapshot: db.snapshot,
      period: p,
      rows: db.records.filter(function (r) {
        return (
          r.period === p &&
          r.tenant === x.tenant &&
          r.current === true &&
          r.final === true
        );
      })
    });
    return x;
  }
  function fen(s) {
    ensure(
      typeof s === "string" && /^-?(0|[1-9][0-9]{0,8})\.[0-9]{2}$/.test(s),
      "MONEY"
    );
    return Number(s.replace(".", ""));
  }
  function yuan(n) {
    var d = String(Math.abs(n));
    while (d.length < 3) d = "0" + d;
    return (n < 0 ? "-" : "") + d.slice(0, -2) + "." + d.slice(-2);
  }
  function finish(x) {
    if (x.status) return x;
    var kinds = ["月租", "用量费", "冲正", "待归类"];
    try {
      var s = x.spec,
        seen = Object.create(null);
      ensure(x.receipts.length === s.periods.length, "MISSING");
      var sheets = x.receipts.map(function (r, i) {
        ensure(r.snapshot === x.snapshot, "SNAPSHOT");
        ensure(r.period === s.periods[i] && r.rows.length === 2, "COVERAGE");
        var net = [0, 0, 0, 0],
          total = 0,
          accounts = Object.create(null);
        var rows = r.rows.map(function (b) {
          ensure(
            b.tenant === x.tenant &&
              b.period === r.period &&
              b.current === true &&
              b.final === true &&
              b.currency === "CNY" &&
              b.tax === "含税",
            "BASIS"
          );
          ensure(
            (b.account === "A" || b.account === "B") &&
              !accounts[b.account] &&
              b.id === "INV-" + r.period.replace("-", "") + "-" + b.account &&
              !seen[b.id] &&
              b.version === 1,
            "VERSION"
          );
          seen[b.id] = true;
          accounts[b.account] = true;
          var sum = 0,
            lines = Object.create(null);
          ensure(Array.isArray(b.lines) && b.lines.length === 4, "LINES");
          b.lines.forEach(function (l) {
            var k = kinds.indexOf(l.kind);
            ensure(k >= 0 && l.id === b.id + "-" + k && !lines[l.id], "LINES");
            lines[l.id] = true;
            var n = fen(l.amount);
            net[k] += n;
            sum += n;
          });
          ensure(sum === fen(b.total), "RECONCILE");
          total += sum;
          return {
            account: b.account,
            zone: b.account === "A" ? "东区" : "西区",
            fen: sum,
            ref: b.id + "@" + b.version
          };
        });
        rows.sort(function (a, b) {
          return b.fen - a.fen || (a.account < b.account ? -1 : 1);
        });
        return { period: r.period, total: total, net: net, rows: rows };
      });
      var cur = sheets[sheets.length - 1],
        out = {
          status: "COMPLETE",
          source: "合成演示",
          scope: "集团",
          periods: s.periods,
          currency: "CNY",
          tax: "含税",
          asOf: x.asOf,
          evidence: []
        };
      sheets.forEach(function (t) {
        t.rows.forEach(function (r) {
          out.evidence.push(r.ref);
        });
      });
      if (s.id === "metric") out.reversal = yuan(cur.net[2]);
      else if (s.id === "rows")
        out.rows = cur.rows.map(function (r) {
          return { account: r.account, amount: yuan(r.fen) };
        });
      else if (s.id === "plan")
        out.items = [
          { cap: "bill.total", amount: yuan(cur.total) },
          { cap: "bill.count", count: cur.rows.length, unit: "张" }
        ];
      else {
        out.total = yuan(cur.total);
        if (s.id === "compare") {
          var prev = sheets[0],
            n = 0;
          out.previous = yuan(prev.total);
          out.delta = yuan(cur.total - prev.total);
          out.groups = cur.rows.map(function (r) {
            return { zone: r.zone, amount: yuan(r.fen) };
          });
          out.components = kinds.map(function (kind, k) {
            var d = cur.net[k] - prev.net[k];
            n += d;
            return { kind: kind, delta: yuan(d) };
          });
          ensure(n === cur.total - prev.total, "DELTA");
          out.note = "待归类金额已计入总差额，未核实变动原因。";
        }
      }
      ensure(
        encodeURIComponent(JSON.stringify(out)).replace(/%../g, "_").length <=
          4096,
        "OUTPUT"
      );
      return out;
    } catch (e) {
      return stop(
        "REVIEW",
        e.message,
        "账单范围、版本、快照或金额未核对通过，本次不提供部分数字。"
      );
    }
  }
  return {
    start: start,
    preflight: preflight,
    read: read,
    finish: finish,
    stop: stop
  };
})();
if (typeof module !== "undefined" && module.exports) module.exports = Atlas43;

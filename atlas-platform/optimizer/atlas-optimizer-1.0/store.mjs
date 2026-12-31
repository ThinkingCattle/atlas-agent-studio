import { DatabaseSync } from "node:sqlite";
import { randomBytes } from "node:crypto";
import { join } from "node:path";
import { mkdirSync } from "node:fs";
import {
  initialRows,
  prepareRows,
  optimize,
  approve,
  targets,
  build,
  diagnose,
  triage,
  requireOK,
  codeHash,
  ruleId,
  replay,
} from "./optimizer.mjs";
import { read, digest, audit } from "./ontology.mjs";

const scopes = ["practice", "work"];
const stamp = () => new Date().toISOString();
const baseline = JSON.parse(read("source/baseline.json"));
const id = () => randomBytes(10).toString("hex");
const tokenFor = (r) => digest(JSON.stringify(r));
const json = JSON.stringify;
export function openDB(dir = join(import.meta.dirname, "data")) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dir, "optimizer.sqlite"));
  db.exec(
    "PRAGMA busy_timeout=4000; PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; CREATE TABLE IF NOT EXISTS workspaces(name TEXT PRIMARY KEY, state TEXT NOT NULL);CREATE TABLE IF NOT EXISTS packages(id TEXT PRIMARY KEY, hash TEXT NOT NULL, rules TEXT NOT NULL, bundle BLOB NOT NULL);CREATE TABLE IF NOT EXISTS events(n INTEGER PRIMARY KEY,scope TEXT, time TEXT, kind TEXT, detail TEXT, version TEXT, revision INTEGER); CREATE TABLE IF NOT EXISTS reviews(id TEXT PRIMARY KEY,scope TEXT,created TEXT,verdict TEXT);",
  );
  const get = (s) => {
    requireOK(scopes.includes(s), "无效工作区");
    const row = db.prepare("SELECT state FROM workspaces WHERE name=?").get(s);
    if (!row) return null;
    const w = JSON.parse(row.state);
    requireOK(
      w.hash === codeHash,
      "源码或本体已变化，请在新目录复核，不要沿用旧数据库。",
    );
    return w;
  };
  function pack(rules) {
    const version = ruleId(rules);
    if (!db.prepare("SELECT id FROM packages WHERE id=?").get(version)) {
      const bytes = build(rules);
      db.prepare("INSERT INTO packages VALUES(?,?,?,?)").run(
        version,
        digest(bytes),
        json(rules),
        bytes,
      );
    }
    return version;
  }
  function pkg(key) {
    const p = db.prepare("SELECT * FROM packages WHERE id=?").get(key);
    requireOK(
      p && digest(p.bundle) === p.hash && ruleId(JSON.parse(p.rules)) === key,
      "版本内容损坏或不存在",
    );
    return p;
  }
  const save = (w, action, detail) => {
    w.revision++;
    db.prepare("INSERT OR REPLACE INTO workspaces VALUES(?,?)").run(
      w.name,
      json(w),
    );
    db.prepare(
      "INSERT INTO events(scope,time,kind,detail,version,revision) VALUES(?,?,?,?,?,?)",
    ).run(w.name, stamp(), action, detail, w.active, w.revision);
  };
  function transaction(fn) {
    db.exec("BEGIN IMMEDIATE");
    try {
      const v = fn();
      db.exec("COMMIT");
      return v;
    } catch (e) {
      db.exec("ROLLBACK");
      throw e;
    }
  }
  transaction(() => {
    requireOK(baseline.source === audit.sourceHash, "基线与本体版本不匹配");
    for (const name of scopes)
      if (!get(name)) {
        const active = pack(name === "work" ? baseline.aliases : {});
        const w = {
          name,
          hash: codeHash,
          revision: 0,
          active,
          rows: initialRows(),
          past: [],
          review: null,
        };
        save(
          w,
          "初始化",
          name === "work"
            ? "沿用 TelecomAtlas 的 5 个别名"
            : "空别名基线，使用旧版演练集",
        );
      }
  });
  const getReview = (scope, ticket) => {
    const row = db
      .prepare("SELECT * FROM reviews WHERE scope=? AND id=?")
      .get(scope, ticket);
    requireOK(row, "评测不存在");
    return { ticket: row.id, created: row.created, ...JSON.parse(row.verdict) };
  };
  function state(scope) {
    const w = get(scope),
      current = pkg(w.active),
      rules = JSON.parse(current.rules);
    const events = db
      .prepare("SELECT * FROM events WHERE scope=? ORDER BY n DESC LIMIT 100")
      .all(scope);
    const rows = w.rows.map((r) => diagnose(r, rules));
    return {
      scope,
      revision: w.revision,
      active: w.active,
      rules,
      history: w.past,
      events,
      targets,
      packageHash: current.hash,
      source: audit.sourceHash,
      rows,
      diagnostics: triage(rows),
      review: w.review ? getReview(scope, w.review) : null,
    };
  }
  function act(scope, revision, action, data = {}) {
    return transaction(() => {
      const w = get(scope),
        rules = JSON.parse(pkg(w.active).rules);
      requireOK(
        revision === w.revision,
        "版本已变化，请刷新工作区并复核操作。",
      );
      let result = {};
      if (action === "import") {
        requireOK(scope === "work", "请切换到本地工作区导入。");
        const { rows, counts } = prepareRows(data.content, w.rows);
        result = { added: rows.length, counts };
        if (rows.length) {
          w.review = null;
          w.rows.push(...rows);
        }
        save(w, "导入反馈", "新增 " + rows.length + " 条 · " + json(counts));
      } else if (action === "label") {
        const i = w.rows.findIndex((r) => r.id === data.id);
        requireOK(i !== -1, "反馈不存在");
        requireOK(!w.rows[i].sealed, "标注已用于发布，不能重分训练与留出。");
        w.rows[i] = approve(w.rows[i], data);
        w.review = null;
        save(
          w,
          "审核反馈",
          data.id +
            " · " +
            data.decision +
            (data.decision === "approved"
              ? " · " + data.split + " / " + data.target + " / " + data.key
              : ""),
        );
      } else if (action === "evaluate") {
        const e = optimize(rules, w.rows),
          ticket = id();
        const packId = e.pass ? pack(e.aliases) : null;
        const verdict = {
          ...e,
          packageHash: packId ? pkg(packId).hash : null,
          inputs: tokenFor(w.rows),
          validUntil: Date.now() + 86400000,
        };
        db.prepare("INSERT INTO reviews VALUES(?,?,?,?)").run(
          ticket,
          scope,
          stamp(),
          json(verdict),
        );
        w.review = ticket;
        save(
          w,
          e.pass ? "评测通过" : "评测拦截",
          ticket +
            " · " +
            (e.pass
              ? e.proposed.length + " 个别名待确认"
              : e.reasons.join("，").slice(0, 260)),
        );
        result = { ticket, pass: e.pass };
      } else if (action === "promote") {
        requireOK(
          w.review && w.review === data.ticket,
          "确认票号失效，请重新评测。",
        );
        const e = getReview(scope, w.review);
        requireOK(
          e.pass &&
            Date.now() < e.validUntil &&
            e.baseId === w.active &&
            e.inputs === tokenFor(w.rows),
          "候选未通过、已过期或输入变化。",
        );
        const live = optimize(rules, w.rows);
        requireOK(
          live.pass &&
            e.candidateId === live.candidateId &&
            e.codeHash === codeHash &&
            e.packageHash === pkg(live.candidateId).hash,
          "重评未通过，候选发生变动。",
        );
        for (const row of w.rows)
          if (row.origin === "import" && row.decision === "approved")
            row.sealed = true;
        w.past.push(w.active);
        w.active = e.candidateId;
        w.review = null;
        save(w, "切换版本", data.ticket + " · " + e.baseId + " → " + w.active);
      } else if (action === "rollback") {
        requireOK(
          data.current === w.active &&
            w.past.length &&
            data.previous === w.past.at(-1),
          "回退目标已变化或无历史版本。",
        );
        pkg(data.previous);
        w.active = w.past.pop();
        w.review = null;
        save(w, "回退版本", data.current + " → " + w.active);
      } else throw Error("不支持的操作");
      return result;
    });
  }
  function download(scope, kind, revision) {
    const w = get(scope);
    if (revision !== undefined)
      requireOK(revision === w.revision, "导出版本已变化，请刷新工作区");
    let key = w.active;
    if (kind === "candidate") {
      requireOK(w.review, "请先评测。");
      const e = getReview(scope, w.review);
      requireOK(e.pass && Date.now() < e.validUntil, "未通过或已过期");
      key = e.candidateId;
    } else requireOK(kind === "active", "无效版本");
    const p = pkg(key);
    return {
      bytes: Buffer.from(p.bundle),
      filename: "TelecomAtlas-" + key + ".zip",
    };
  }
  function compare(scope, query, mode = "query", revision) {
    const w = get(scope);
    if (revision !== undefined)
      requireOK(revision === w.revision, "对照版本已变化，请刷新工作区");
    const old = JSON.parse(pkg(w.active).rules),
      next = w.review ? getReview(scope, w.review).aliases : old;
    return { base: replay(query, mode, old), next: replay(query, mode, next) };
  }
  return {
    state,
    act,
    download,
    compare,
    report: getReview,
    close: () => db.close(),
  };
}

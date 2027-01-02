#!/usr/bin/env node
// 本地只读 SQL 仿真服务（8007）：使用 Node 24 内置 node:sqlite 真实执行只读 SQL。
// 数据来自仓库内 telecom 本体样例（agent-assets/ontology：120 实体 / 47 关系 / 360 节点 / 94 边），
// 每个实体一张表（snake_case），每个关系一张表（rel_<snake_case>），不修改本体与设计包。
// HTTP 契约与 8004 telecom-cypher-service 对齐：GET /health /meta /logs，POST /execute。
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { DatabaseSync, constants as SQLITE } from "node:sqlite";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8007;
const HOST = process.env.HOST || "127.0.0.1";
// 默认加载仓库内真实本体样例；可用 ONTOLOGY_ROOT 指向任意含 manifest.json / ontology/ / test_data/ 的目录。
const DATA_ROOT =
  process.env.ONTOLOGY_ROOT || resolve(HERE, "../../agent-assets/ontology");
const TOOL_VERSION = "telecom-sql-v1.0";
const MAX_ROWS = 200;
const MAX_QUERY_CHARS = 32 * 1024;
const MAX_BODY_CHARS = 200 * 1024;
const MAX_JOINS = 12;

if (!existsSync(join(DATA_ROOT, "manifest.json"))) {
  console.error(
    `[telecom-sql-simulator] 未找到本体样例数据: ${join(DATA_ROOT, "manifest.json")}；请设置 ONTOLOGY_ROOT 指向含 manifest.json 的目录。`,
  );
  process.exit(1);
}

// ---------------------------------------------------------------------------
// 1. 数据加载：本体 JSON 定义 + JSONL 样例 -> SQLite 表
// ---------------------------------------------------------------------------
function snakeCase(name) {
  return String(name)
    .replace(/([A-Z]+)([A-Z][a-z0-9])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/_+/g, "_")
    .replace(/^_+|_+$/g, "")
    .toLowerCase();
}

function readJsonl(path) {
  return readFileSync(path, "utf8")
    .replace(/^\uFEFF/, "")
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8").replace(/^\uFEFF/, ""));
}

function sqlType(defType) {
  switch (String(defType || "").toUpperCase()) {
    case "INTEGER":
      return "INTEGER";
    case "DECIMAL":
    case "FLOAT":
    case "DOUBLE":
      return "REAL";
    case "BOOLEAN":
      return "INTEGER"; // SQLite 无布尔类型：true/false 存为 1/0
    default:
      return "TEXT";
  }
}

// 按“定义类型 + 实际样例值”推导列类型：本体样例中 version_no 定义为 INTEGER，
// 但样例值实际为业务编号字符串（如 NO-CUS-2026-0001），此时以真实数据为准声明 TEXT，避免丢值。
function columnSqlType(prop, rows) {
  const base = sqlType(prop.type);
  const values = rows
    .map((row) => row[prop.name])
    .filter((v) => v !== null && v !== undefined);
  if (!values.length) return base;
  if (values.every((v) => typeof v === "string")) return "TEXT";
  if (values.every((v) => typeof v === "number"))
    return base === "REAL" ? "REAL" : "INTEGER";
  if (values.every((v) => typeof v === "boolean")) return "INTEGER";
  return base;
}

// 保真写入：布尔 -> 1/0，数值/字符串原样保留，对象转 JSON 文本。
function toSqlValue(value) {
  if (value === undefined || value === null) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  if (typeof value === "number") return value;
  if (typeof value === "string") return value;
  return JSON.stringify(value);
}

function quoteIdent(name) {
  return '"' + String(name).replace(/"/g, '""') + '"';
}

function loadDataset() {
  const manifest = readJson(join(DATA_ROOT, "manifest.json"));
  const entities = manifest.entities.map((entry) => {
    const def = readJson(join(DATA_ROOT, entry.definition_file));
    const rows = readJsonl(join(DATA_ROOT, entry.test_data_file));
    const columns = def.properties.map((p) => ({
      name: p.name,
      type: columnSqlType(p, rows),
      defType: p.type,
      required: !!p.required,
    }));
    return {
      kind: "entity",
      label: entry.label,
      domain: entry.domain_id,
      domain_name: entry.domain_name,
      table: snakeCase(entry.label),
      pk: def.properties[0].name,
      columns,
      rows,
    };
  });
  const relations = manifest.relationships.map((entry) => {
    const def = readJson(join(DATA_ROOT, entry.definition_file));
    const rows = readJsonl(join(DATA_ROOT, entry.test_data_file));
    const props = def.properties.filter((p) => p.name !== "rel_id");
    const columns = [
      { name: "rel_id", type: "TEXT", defType: "STRING", required: true },
      { name: "source_id", type: "TEXT", defType: "STRING", required: true },
      { name: "target_id", type: "TEXT", defType: "STRING", required: true },
      { name: "source_label", type: "TEXT", defType: "STRING", required: true },
      { name: "target_label", type: "TEXT", defType: "STRING", required: true },
      ...props.map((p) => ({
        name: p.name,
        type: columnSqlType(p, rows),
        defType: p.type,
        required: !!p.required,
      })),
    ];
    return {
      kind: "relation",
      type: entry.type,
      source: entry.source,
      target: entry.target,
      table: "rel_" + snakeCase(entry.type),
      pk: "rel_id",
      columns,
      props,
      rows,
    };
  });
  // 表名唯一性校验（防止 snake_case 归一化造成重名）
  const seen = new Map();
  for (const t of [...entities, ...relations]) {
    if (seen.has(t.table)) {
      throw new Error(
        `表名冲突: ${t.table}（${seen.get(t.table)} 与 ${t.kind === "entity" ? t.label : t.type}）`,
      );
    }
    seen.set(t.table, t.kind === "entity" ? t.label : t.type);
  }
  return { manifest, entities, relations };
}

const dataset = loadDataset();
const tableMeta = [...dataset.entities, ...dataset.relations].map((t) => ({
  name: t.table,
  kind: t.kind,
  ...(t.kind === "entity"
    ? { label: t.label, domain: t.domain }
    : { relation: t.type, source: t.source, target: t.target }),
  primary_key: t.pk,
  columns: t.columns.map((c) => c.name),
  row_count: t.rows.length,
}));
const tableColumns = Object.fromEntries(
  tableMeta.map((t) => [t.name, t.columns]),
);

const db = new DatabaseSync(":memory:");
db.exec("PRAGMA foreign_keys = OFF");
db.exec("BEGIN");
try {
  for (const ent of dataset.entities) {
    const defs = ent.columns
      .map(
        (c) =>
          `${quoteIdent(c.name)} ${c.type}${c.name === ent.pk ? " PRIMARY KEY" : ""}`,
      )
      .join(", ");
    db.exec(`CREATE TABLE ${quoteIdent(ent.table)} (${defs})`);
    const names = ent.columns.map((c) => quoteIdent(c.name)).join(", ");
    const marks = ent.columns.map(() => "?").join(", ");
    const ins = db.prepare(
      `INSERT INTO ${quoteIdent(ent.table)} (${names}) VALUES (${marks})`,
    );
    for (const row of ent.rows)
      ins.run(...ent.columns.map((c) => toSqlValue(row[c.name])));
  }
  for (const rel of dataset.relations) {
    const defs = rel.columns
      .map(
        (c) =>
          `${quoteIdent(c.name)} ${c.type}${c.name === rel.pk ? " PRIMARY KEY" : ""}`,
      )
      .join(", ");
    db.exec(`CREATE TABLE ${quoteIdent(rel.table)} (${defs})`);
    db.exec(
      `CREATE INDEX ${quoteIdent("idx_" + rel.table + "_src")} ON ${quoteIdent(rel.table)} (source_id)`,
    );
    db.exec(
      `CREATE INDEX ${quoteIdent("idx_" + rel.table + "_dst")} ON ${quoteIdent(rel.table)} (target_id)`,
    );
    const names = rel.columns.map((c) => quoteIdent(c.name)).join(", ");
    const marks = rel.columns.map(() => "?").join(", ");
    const ins = db.prepare(
      `INSERT INTO ${quoteIdent(rel.table)} (${names}) VALUES (${marks})`,
    );
    for (const row of rel.rows)
      ins.run(
        row.rel_id,
        row._source_id,
        row._target_id,
        rel.source,
        rel.target,
        ...rel.props.map((p) => toSqlValue(row[p.name])),
      );
  }
  db.exec("COMMIT");
} catch (e) {
  try {
    db.exec("ROLLBACK");
  } catch {}
  console.error("[telecom-sql-simulator] 装载数据失败:", e);
  process.exit(1);
}

// 只读三重防线：
// 1) PRAGMA query_only=ON（SQLite 内核拒绝任何写入）；
// 2) setAuthorizer 仅放行 SELECT/READ/FUNCTION/RECURSIVE，拒绝写、DDL、PRAGMA、ATTACH 等；
// 3) 执行前对 SQL 文本做词法检查（单语句、首关键字、写关键字、危险函数）。
db.exec("PRAGMA query_only = ON");
db.exec("PRAGMA trusted_schema = OFF");
const ALLOWED_ACTIONS = new Set([
  SQLITE.SQLITE_SELECT,
  SQLITE.SQLITE_READ,
  SQLITE.SQLITE_FUNCTION,
  SQLITE.SQLITE_RECURSIVE,
]);
const DENIED_FUNCTIONS = new Set([
  "load_extension",
  "readfile",
  "writefile",
  "edit",
  "fts3_tokenizer",
  "randomblob",
  "zeroblob",
]);
db.setAuthorizer((action, arg1, arg2, _dbName, _trigger) => {
  if (!ALLOWED_ACTIONS.has(action)) return SQLITE.SQLITE_DENY;
  if (
    action === SQLITE.SQLITE_FUNCTION &&
    DENIED_FUNCTIONS.has(String(arg2 || "").toLowerCase())
  )
    return SQLITE.SQLITE_DENY;
  return SQLITE.SQLITE_OK;
});

const stats = {
  nodes: dataset.entities.reduce((n, e) => n + e.rows.length, 0),
  edges: dataset.relations.reduce((n, r) => n + r.rows.length, 0),
  entities: dataset.entities.length,
  relationships: dataset.relations.length,
  tables: tableMeta.length,
};

// ---------------------------------------------------------------------------
// 2. 日志（内存环形缓冲，最多 500 条）
// ---------------------------------------------------------------------------
const LOGS = [];
let SEQ = 0;
function log(entry) {
  SEQ++;
  LOGS.push({
    seq: SEQ,
    kind: "SQL",
    created_at: new Date().toISOString(),
    ...entry,
  });
  if (LOGS.length > 500) LOGS.splice(0, LOGS.length - 500);
}

// ---------------------------------------------------------------------------
// 3. SQL 词法分析：剥离字符串/注释/引号标识符，重写命名参数为 ?，并收集参数
// ---------------------------------------------------------------------------
function analyzeSql(sql) {
  const placeholders = [];
  let stripped = "";
  let rewritten = "";
  let i = 0;
  const n = sql.length;
  const blank = (text) => " ".repeat(text.length);
  while (i < n) {
    const ch = sql[i];
    const next = sql[i + 1];
    if (ch === "-" && next === "-") {
      let j = i + 2;
      while (j < n && sql[j] !== "\n") j++;
      const chunk = sql.slice(i, j);
      stripped += blank(chunk);
      rewritten += chunk;
      i = j;
      continue;
    }
    if (ch === "/" && next === "*") {
      let j = i + 2;
      while (j < n && !(sql[j] === "*" && sql[j + 1] === "/")) j++;
      j = Math.min(n, j + 2);
      const chunk = sql.slice(i, j);
      stripped += blank(chunk);
      rewritten += chunk;
      i = j;
      continue;
    }
    if (ch === "'") {
      let j = i + 1;
      while (j < n) {
        if (sql[j] === "'") {
          if (sql[j + 1] === "'") j += 2;
          else {
            j++;
            break;
          }
        } else j++;
      }
      const chunk = sql.slice(i, j);
      stripped += blank(chunk);
      rewritten += chunk;
      i = j;
      continue;
    }
    if (ch === '"' || ch === "`" || ch === "[") {
      const close = ch === "[" ? "]" : ch;
      let j = i + 1;
      while (j < n) {
        if (sql[j] === close) {
          if (close !== "]" && sql[j + 1] === close) j += 2;
          else {
            j++;
            break;
          }
        } else j++;
      }
      const chunk = sql.slice(i, j);
      stripped += blank(chunk); // 标识符内容不参与关键字检查
      rewritten += chunk;
      i = j;
      continue;
    }
    if (ch === "?") {
      placeholders.push({ kind: "positional" });
      stripped += "?";
      rewritten += "?";
      i++;
      continue;
    }
    if (
      (ch === ":" || ch === "$" || ch === "@") &&
      /[A-Za-z_]/.test(next || "")
    ) {
      let j = i + 1;
      while (j < n && /[A-Za-z0-9_]/.test(sql[j])) j++;
      placeholders.push({
        kind: "named",
        prefix: ch,
        name: sql.slice(i + 1, j),
      });
      stripped += "?";
      rewritten += "?";
      i = j;
      continue;
    }
    stripped += ch;
    rewritten += ch;
    i++;
  }
  return { stripped, rewritten, placeholders };
}

const WRITE_KEYWORD_RE =
  /\b(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|ANALYZE|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|TRIGGER|RECURSIVE|RETURNING|INTO|LOAD_EXTENSION|WRITEFILE|READFILE|RANDOMBLOB|ZEROBLOB|EDIT)\b/i;
const DANGEROUS_FN_RE =
  /\b(load_extension|writefile|readfile|randomblob|zeroblob|fts3_tokenizer)\s*\(/i;

function makeErr(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function mapSqliteError(e) {
  const msg = String(e?.message || e);
  if (
    /not authorized|readonly|read-only|attempt to write|write access/i.test(msg)
  )
    return makeErr(
      403,
      "QUERY_FORBIDDEN",
      "仅支持只读 SELECT 查询，写操作已拒绝：" + msg,
    );
  return makeErr(422, "QUERY_SYNTAX", "SQL 解析/执行失败：" + msg);
}

function bindValues(placeholders, params) {
  const values = [];
  let positionalUsed = 0;
  for (const ph of placeholders) {
    if (ph.kind === "named") {
      let found = false;
      let value;
      if (params && typeof params === "object" && !Array.isArray(params)) {
        for (const key of [ph.name, ph.prefix + ph.name]) {
          if (Object.hasOwn(params, key)) {
            found = true;
            value = params[key];
            break;
          }
        }
      }
      if (!found)
        throw makeErr(
          422,
          "PARAM_MISSING",
          `缺少参数 ${ph.prefix}${ph.name}（命名参数请通过 params 对象传入）`,
        );
      values.push(value);
    } else {
      if (Array.isArray(params)) {
        if (positionalUsed >= params.length)
          throw makeErr(
            422,
            "PARAM_MISSING",
            `缺少第 ${positionalUsed + 1} 个位置参数（params 应为数组）`,
          );
        values.push(params[positionalUsed++]);
      } else if (
        params &&
        typeof params === "object" &&
        Object.hasOwn(params, String(positionalUsed + 1))
      ) {
        values.push(params[String(++positionalUsed)]);
      } else {
        throw makeErr(
          422,
          "PARAM_MISSING",
          `缺少第 ${positionalUsed + 1} 个位置参数（params 应为数组）`,
        );
      }
    }
  }
  return values;
}

// ---------------------------------------------------------------------------
// 4. 只读校验与执行
// ---------------------------------------------------------------------------
function validateReadOnly(rawQuery) {
  if (typeof rawQuery !== "string" || !rawQuery.trim())
    throw makeErr(422, "INVALID_REQUEST", "query 不能为空");
  if (rawQuery.length > MAX_QUERY_CHARS)
    throw makeErr(422, "INVALID_REQUEST", "query 过长（上限 32 KiB）");
  const analyzed = analyzeSql(rawQuery);
  let core = analyzed.stripped.trim();
  const firstWord = (core.match(/^([A-Za-z]+)/) || [null, ""])[1].toUpperCase();
  if (/\?\d/.test(core))
    throw makeErr(
      422,
      "QUERY_SYNTAX",
      "不支持 ?NNN 编号占位符，请使用 ? 或 :name / $name",
    );
  if (firstWord !== "SELECT" && firstWord !== "WITH") {
    if (
      /^(INSERT|UPDATE|DELETE|REPLACE|CREATE|DROP|ALTER|ATTACH|DETACH|PRAGMA|VACUUM|REINDEX|ANALYZE|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE|TRIGGER|EXPLAIN)/.test(
        firstWord,
      )
    )
      throw makeErr(
        403,
        "QUERY_FORBIDDEN",
        "仅支持只读 SELECT / WITH ... SELECT 查询，写操作与 DDL 已拒绝",
      );
    throw makeErr(
      422,
      "QUERY_SYNTAX",
      "仅支持以 SELECT 或 WITH ... SELECT 开头的只读查询",
    );
  }
  // 允许且仅允许一个结尾分号
  if (core.endsWith(";")) core = core.slice(0, -1).trim();
  if (core.includes(";"))
    throw makeErr(
      422,
      "QUERY_SYNTAX",
      "一次仅支持执行一条 SQL 语句（检测到多个分号）",
    );
  const hitWrite = core.match(WRITE_KEYWORD_RE);
  if (hitWrite || DANGEROUS_FN_RE.test(core))
    throw makeErr(
      403,
      "QUERY_FORBIDDEN",
      `查询包含写操作/危险关键字或函数「${hitWrite ? hitWrite[1] : "dangerous function"}」，仅支持只读 SELECT`,
    );
  if (firstWord === "WITH" && !/\bSELECT\b/i.test(core))
    throw makeErr(422, "QUERY_SYNTAX", "WITH 子句后必须是 SELECT 查询");
  const joins = (core.match(/\bJOIN\b/gi) || []).length;
  if (joins > MAX_JOINS)
    throw makeErr(
      422,
      "QUERY_SYNTAX",
      `JOIN 数量 ${joins} 超过上限 ${MAX_JOINS}`,
    );
  return analyzed;
}

function executeSql(rawQuery, params, options = {}) {
  const analyzed = validateReadOnly(rawQuery);
  const values = bindValues(analyzed.placeholders, params);
  const maxRows = Math.max(
    1,
    Math.min(Number(options.max_rows) || MAX_ROWS, MAX_ROWS),
  );
  let stmt;
  try {
    stmt = db.prepare(analyzed.rewritten);
  } catch (e) {
    throw mapSqliteError(e);
  }
  let columns = [];
  try {
    columns = (stmt.columns() || []).map((c) => c.name);
  } catch {}
  let rawRows;
  try {
    rawRows = values.length ? stmt.all(...values) : stmt.all();
  } catch (e) {
    throw mapSqliteError(e);
  }
  const truncated = rawRows.length > maxRows;
  const rows = rawRows.slice(0, maxRows).map((row) => {
    const out = {};
    for (const [k, v] of Object.entries(row))
      out[k] = typeof v === "bigint" ? Number(v) : v;
    return out;
  });
  if (!columns.length && rows.length) columns = Object.keys(rows[0]);
  return {
    columns,
    rows,
    row_count: rows.length,
    truncated,
    executor_version: TOOL_VERSION,
  };
}

function sentenceOf(result) {
  const preview = result.rows
    .slice(0, 3)
    .map((row) =>
      Object.entries(row)
        .map(([k, v]) => `${k}=${v === null ? "null" : v}`)
        .join("，"),
    )
    .join("；");
  return result.rows.length
    ? `查询成功，共返回 ${result.rows.length} 行${result.truncated ? "（已截断）" : ""}：${preview}${result.rows.length > 3 ? " 等" : ""}。`
    : "查询成功，未返回数据行（0 行）。";
}

// ---------------------------------------------------------------------------
// 5. HTTP 服务
// ---------------------------------------------------------------------------
function sendJson(res, status, payload) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(payload));
}

async function readRequestBody(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > MAX_BODY_CHARS)
      throw makeErr(413, "INVALID_REQUEST", "body too large");
  }
  return JSON.parse(raw || "{}");
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, {
        status: "ok",
        service: "telecom-sql-simulator",
        tool_version: TOOL_VERSION,
        dialect: "sqlite",
        read_only: true,
        tables: stats.tables,
        nodes: stats.nodes,
        edges: stats.edges,
      });
    }
    if (req.method === "GET" && url.pathname === "/meta") {
      return sendJson(res, 200, {
        tool_version: TOOL_VERSION,
        service: "telecom-sql-simulator",
        dialect: "sqlite",
        database: "in-memory SQLite (node:sqlite DatabaseSync, read-only)",
        read_only: true,
        max_rows: MAX_ROWS,
        timeout_ms: 10000,
        timeout_enforced: false,
        max_joins: MAX_JOINS,
        table_count: stats.tables,
        tables: tableMeta.map((t) => t.name),
        entity_tables: dataset.entities.map((e) => e.table),
        relation_tables: dataset.relations.map((r) => r.table),
        columns: tableColumns,
        table_meta: tableMeta,
        naming: {
          entity_table: "snake_case(实体 label)，如 BillingAccount -> billing_account",
          relation_table:
            "rel_<snake_case(关系 type)>，如 OWNS_ACCOUNT -> rel_owns_account",
          relation_columns:
            "rel_id, source_id, target_id, source_label, target_label, <关系属性>",
        },
        dataset: {
          source: DATA_ROOT,
          source_kind: "repo-ontology-sample (12 domains, 120 entities, 47 relations)",
          entities: stats.entities,
          relationships: stats.relationships,
          nodes: stats.nodes,
          edges: stats.edges,
        },
        hybrid_billing_reference: {
          design_package: "design-package/Hybrid-Billing (read-only reference)",
          design_scale: {
            entities: 120,
            relations: 250,
            graph_entities: 97,
            column_entities: 23,
            facts: 33287,
            edges: 56555,
            engines: "DuckDB (column/mixed SQL) + LadybugDB (graph)",
          },
          relation:
            "8007 是独立 SQLite 只读 SQL 仿真，加载 360 节点/94 边本体样例，120 实体与 47 关系全部以 SQL 表暴露；不是 Hybrid-Billing DuckDB/LadybugDB 运行时（3420/3421）的替代，也未复用其 33,287 facts。",
        },
      });
    }
    if (req.method === "GET" && url.pathname === "/logs") {
      const sessionId = url.searchParams.get("session_id");
      const since = Number(url.searchParams.get("since_seq")) || 0;
      const limit = Number(url.searchParams.get("limit")) || 200;
      let items = LOGS.filter((x) => x.seq > since);
      if (sessionId) items = items.filter((x) => x.session_id === sessionId);
      return sendJson(res, 200, {
        items: items.slice(-Math.max(1, Math.min(limit, 500))),
      });
    }
    if (req.method === "POST" && url.pathname === "/execute") {
      const started = Date.now();
      let payload;
      try {
        payload = await readRequestBody(req);
      } catch (e) {
        return sendJson(res, e.status || 422, {
          code: e.code || "INVALID_REQUEST",
          message: "invalid json: " + e.message,
        });
      }
      if (!payload || typeof payload !== "object" || Array.isArray(payload))
        return sendJson(res, 422, {
          code: "INVALID_REQUEST",
          message: "body must be an object",
        });
      const query = String(payload.query || "");
      const rawParams = payload.params;
      let params =
        rawParams && typeof rawParams === "object" ? rawParams : {};
      const sessionId = payload.session_id || null;
      const injectedFromParams =
        params && !Array.isArray(params) ? params.__error : undefined;
      const injected = String(
        injectedFromParams || payload.__error || "",
      ).toUpperCase();
      // 与 8004 对齐的故障注入（演示用，不执行 SQL）
      if (
        injected === "TIMEOUT" ||
        query.includes("MOCK_TIMEOUT")
      ) {
        log({
          session_id: sessionId,
          query,
          params: Array.isArray(params) ? params : { ...params, __error: "TIMEOUT" },
          status: "ERROR",
          rows: 0,
          elapsed_ms: Date.now() - started,
          error: "TIMEOUT",
        });
        return sendJson(res, 504, {
          code: "TIMEOUT",
          message: "查询超时（演示注入）",
        });
      }
      if (
        injected === "INTERNAL" ||
        query.includes("MOCK_INTERNAL_ERROR")
      ) {
        log({
          session_id: sessionId,
          query,
          params: Array.isArray(params) ? params : { ...params, __error: "INTERNAL" },
          status: "ERROR",
          rows: 0,
          elapsed_ms: Date.now() - started,
          error: "INTERNAL_ERROR",
        });
        return sendJson(res, 502, {
          code: "INTERNAL_ERROR",
          message: "执行器内部错误（演示注入）",
        });
      }
      if (
        params &&
        !Array.isArray(params) &&
        Object.hasOwn(params, "__error")
      ) {
        const { __error, ...rest } = params;
        params = rest;
      }
      try {
        const result = executeSql(query, params, {
          max_rows: payload.max_rows,
        });
        const elapsed = Date.now() - started;
        log({
          session_id: sessionId,
          query,
          params,
          status: "SUCCESS",
          rows: result.row_count,
          elapsed_ms: elapsed,
        });
        return sendJson(res, 200, {
          code: "OK",
          message: "success",
          sentence: sentenceOf(result),
          data: {
            ...result,
            elapsed_ms: elapsed,
            query_id:
              "q-" + randomUUID().replace(/-/g, "").slice(0, 10),
          },
        });
      } catch (e) {
        const elapsed = Date.now() - started;
        const code = e.code || "QUERY_SYNTAX";
        const status = e.status || 422;
        log({
          session_id: sessionId,
          query,
          params,
          status: "ERROR",
          rows: 0,
          elapsed_ms: elapsed,
          error: code,
        });
        return sendJson(res, status, { code, message: e.message });
      }
    }
    return sendJson(res, 404, {
      code: "NOT_FOUND",
      message: "未找到接口 " + url.pathname,
    });
  } catch (e) {
    return sendJson(res, 500, {
      code: "INTERNAL_ERROR",
      message: String(e.message || e),
    });
  }
});

server.listen(PORT, HOST, () => {
  console.log(
    `telecom-sql-simulator ${TOOL_VERSION} http://${HOST}:${PORT} dialect=sqlite`,
  );
  console.log(
    `dataset: entities=${stats.entities} relationships=${stats.relationships} tables=${stats.tables} nodes=${stats.nodes} edges=${stats.edges} source=${DATA_ROOT}`,
  );
  console.log(
    "read-only SQL 仿真服务：POST /execute · GET /logs · GET /health · GET /meta",
  );
});

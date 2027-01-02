#!/usr/bin/env node
// 本地只读 Cypher 模拟执行服务：加载 telecom_billing_ontology_neo4j 样例图数据，
// 提供 agent-eval CypherToolExecutor 契约：POST /execute, GET /logs, /health, /meta。
import { createServer } from "node:http";
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const HERE = dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT) || 8004;
const HOST = process.env.HOST || "127.0.0.1";
// 默认加载仓库内真实本体样例（atlas-platform/agent-assets/ontology），
// 可用 ONTOLOGY_ROOT 覆盖为任意含 manifest.json / ontology/ / test_data/ 的目录。
const DATA_ROOT =
  process.env.ONTOLOGY_ROOT || resolve(HERE, "../../agent-assets/ontology");
if (!existsSync(join(DATA_ROOT, "manifest.json"))) {
  console.error(
    `[telecom-cypher-service] 未找到本体样例数据: ${join(DATA_ROOT, "manifest.json")}；请设置 ONTOLOGY_ROOT 指向含 manifest.json 的目录。`,
  );
  process.exit(1);
}
const TOOL_VERSION = "telecom-cypher-v1.0";
const MAX_ROWS = 200;
const MAX_QUERY_CHARS = 32 * 1024;
const WRITE_RE =
  /\b(CREATE|MERGE|DELETE|DETACH\s+DELETE|SET|REMOVE|DROP|ALTER|GRANT|REVOKE|DENY|TERMINATE|STOP|START|LOAD\s+CSV|FOREACH|CALL)\b/i;

function loadGraph() {
  const manifest = JSON.parse(
    readFileSync(join(DATA_ROOT, "manifest.json"), "utf8"),
  );
  const nodes = [];
  const edges = [];
  const nodeIndex = new Map();
  const labels = new Map();
  const relTypes = new Map();
  for (const entry of manifest.entities) {
    const def = JSON.parse(
      readFileSync(join(DATA_ROOT, entry.definition_file), "utf8"),
    );
    const pk = def.properties[0].name;
    const rows = readFileSync(join(DATA_ROOT, entry.test_data_file), "utf8")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    for (const row of rows) {
      const node = {
        label: entry.label,
        domain: entry.domain_id,
        key: row[pk],
        props: row,
        pk,
      };
      nodes.push(node);
      nodeIndex.set(entry.label + "#" + node.key, node);
      if (!labels.has(entry.label)) labels.set(entry.label, []);
      labels.get(entry.label).push(node);
    }
  }
  for (const entry of manifest.relationships) {
    const rows = readFileSync(join(DATA_ROOT, entry.test_data_file), "utf8")
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    for (const row of rows) {
      const edge = {
        type: entry.type,
        sourceLabel: entry.source,
        targetLabel: entry.target,
        sourceKey: row._source_id,
        targetKey: row._target_id,
        props: row,
      };
      edges.push(edge);
      if (!relTypes.has(entry.type)) relTypes.set(entry.type, []);
      relTypes.get(entry.type).push(edge);
    }
  }
  return { manifest, nodes, edges, nodeIndex, labels, relTypes };
}

const graph = loadGraph();
const LOGS = [];
let SEQ = 0;

function log(entry) {
  SEQ++;
  LOGS.push({ seq: SEQ, kind: "CYPHER", created_at: new Date().toISOString(), ...entry });
  if (LOGS.length > 500) LOGS.splice(0, LOGS.length - 500);
}

function parseValue(raw) {
  const text = raw.trim();
  if (text.startsWith("'") && text.endsWith("'"))
    return text.slice(1, -1).replace(/\\'/g, "'");
  if (text.startsWith('"') && text.endsWith('"')) {
    try { return JSON.parse(text); } catch { return text.slice(1, -1); }
  }
  if (text === "true") return true;
  if (text === "false") return false;
  if (text === "null") return null;
  if (/^-?\d+(?:\.\d+)?$/.test(text)) return Number(text);
  return text;
}

function splitTopLevel(text, sep = ",") {
  const parts = [];
  let depth = 0, quote = null, cur = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quote) {
      cur += ch;
      if (ch === "\\" && i + 1 < text.length) cur += text[++i];
      else if (ch === quote) quote = null;
      continue;
    }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; continue; }
    if (ch === "(" || ch === "[" || ch === "{") depth++;
    else if (ch === ")" || ch === "]" || ch === "}") depth--;
    if (ch === sep && depth === 0) { if (cur.trim()) parts.push(cur.trim()); cur = ""; }
    else cur += ch;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function parseProps(text) {
  const props = {};
  if (!text || !text.trim()) return props;
  for (const part of splitTopLevel(text)) {
    const idx = part.search(/:/);
    if (idx < 0) continue;
    const key = part.slice(0, idx).trim().replace(/^`|`$/g, "");
    props[key] = parseValue(part.slice(idx + 1));
  }
  return props;
}

function parseNodePattern(text, cursor) {
  let i = cursor;
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text[i] !== "(") throw new Error("QUERY_SYNTAX: 期望 '('");
  i++;
  let depth = 1, j = i, quote = null, brace = 0;
  for (; j < text.length; j++) {
    const ch = text[j];
    if (quote) { if (ch === "\\") j++; else if (ch === quote) quote = null; continue; }
    if (ch === "'" || ch === '"') quote = ch;
    else if (ch === "{") brace++;
    else if (ch === "}") brace--;
    else if (ch === "(" && brace === 0) depth++;
    else if (ch === ")" && brace === 0) { depth--; if (depth === 0) break; }
  }
  if (depth !== 0) throw new Error("QUERY_SYNTAX: 节点括号不匹配");
  const inside = text.slice(i, j).trim();
  let rest = inside, props = {}, label = null, variable = null;
  const braceStart = rest.indexOf("{");
  if (braceStart >= 0) {
    const braceEnd = rest.lastIndexOf("}");
    props = parseProps(rest.slice(braceStart + 1, braceEnd));
    rest = (rest.slice(0, braceStart) + " " + rest.slice(braceEnd + 1)).trim();
  }
  const m = rest.match(/^([A-Za-z_]\w*)?\s*(?::\s*([A-Za-z_]\w*))?$/);
  if (!m) throw new Error("QUERY_SYNTAX: 无法解析节点 " + inside);
  variable = m[1] || null;
  label = m[2] || null;
  return { pattern: { variable, label, props }, next: j + 1 };
}

function parseRelPattern(text, cursor) {
  let i = cursor;
  while (i < text.length && /\s/.test(text[i])) i++;
  let leftArrow = false, rightArrow = false;
  if (text.startsWith("<-", i)) { leftArrow = true; i += 2; }
  else if (text[i] === "-") i++;
  else if (text[i] === ">") i++;
  else throw new Error("QUERY_SYNTAX: 期望关系");
  while (i < text.length && /\s/.test(text[i])) i++;
  let inside = "";
  if (text[i] === "[") {
    const end = text.indexOf("]", i);
    if (end < 0) throw new Error("QUERY_SYNTAX: 关系方括号不匹配");
    inside = text.slice(i + 1, end).trim();
    i = end + 1;
  }
  while (i < text.length && /\s/.test(text[i])) i++;
  if (text.startsWith("->", i)) { rightArrow = true; i += 2; }
  else if (text[i] === "-") i++;
  else if (text[i] === ">") { rightArrow = true; i++; }
  else throw new Error("QUERY_SYNTAX: 关系缺少箭头");
  let rest = inside, props = {}, type = null, variable = null;
  const braceStart = rest.indexOf("{");
  if (braceStart >= 0) {
    const braceEnd = rest.lastIndexOf("}");
    props = parseProps(rest.slice(braceStart + 1, braceEnd));
    rest = (rest.slice(0, braceStart) + " " + rest.slice(braceEnd + 1)).trim();
  }
  const m = rest.match(/^([A-Za-z_]\w*)?\s*(?::\s*([A-Za-z_]\w*))?$/);
  if (!m) throw new Error("QUERY_SYNTAX: 无法解析关系 " + inside);
  variable = m[1] || null;
  type = m[2] || null;
  const direction = leftArrow ? "backward" : rightArrow ? "forward" : "both";
  return { pattern: { variable, type, props, direction }, next: i };
}

function parseMatchClause(text) {
  const paths = [];
  let i = 0;
  while (i < text.length) {
    const first = parseNodePattern(text, i);
    const nodes = [first.pattern];
    const rels = [];
    i = first.next;
    while (true) {
      let j = i;
      while (j < text.length && /\s/.test(text[j])) j++;
      if (j >= text.length || text[j] === ",") { i = j; break; }
      if (text[j] !== "-" && text[j] !== "<") break;
      const rel = parseRelPattern(text, j);
      const node = parseNodePattern(text, rel.next);
      rels.push(rel.pattern);
      nodes.push(node.pattern);
      i = node.next;
    }
    paths.push({ nodes, rels });
    while (i < text.length && /\s/.test(text[i])) i++;
    if (text[i] === ",") { i++; continue; }
    break;
  }
  return paths;
}

function nodeMatches(node, pat, env) {
  if (pat.label && node.label !== pat.label) return false;
  for (const [k, v] of Object.entries(pat.props || {})) {
    if (!valuesEqual(node.props[k], v)) return false;
  }
  return true;
}

function valuesEqual(a, b) {
  if (a === b) return true;
  if (a == null || b == null) return false;
  if (typeof a === "number" || typeof b === "number")
    return Number(a) === Number(b);
  return String(a) === String(b);
}

function edgeMatches(edge, relPat) {
  if (relPat.type && edge.type !== relPat.type) return false;
  for (const [k, v] of Object.entries(relPat.props || {})) {
    if (!valuesEqual(edge.props[k], v)) return false;
  }
  return true;
}

function matchPath(path, initial) {
  let bindings = initial;
  for (let step = 0; step < path.nodes.length; step++) {
    const nodePat = path.nodes[step];
    if (step === 0) {
      const next = [];
      for (const b of bindings) {
        const baseVars = b.vars || {};
        if (nodePat.variable && baseVars[nodePat.variable]) {
          const bound = baseVars[nodePat.variable];
          if (bound && bound.__kind === "node" && nodeMatches(bound, nodePat))
            next.push({ ...b, vars: baseVars, current: bound });
          continue;
        }
        const pool = nodePat.label
          ? graph.labels.get(nodePat.label) || []
          : graph.nodes;
        for (const node of pool) {
          if (!nodeMatches(node, nodePat, b)) continue;
          const vars = { ...baseVars };
          if (nodePat.variable) vars[nodePat.variable] = { __kind: "node", ...node };
          next.push({ ...b, vars, current: { __kind: "node", ...node } });
        }
      }
      bindings = next;
      continue;
    }
    const relPat = path.rels[step - 1];
    const prev = bindings[0]?.current;
    const next = [];
    for (const b of bindings) {
      const cur = b.current;
      const candidates = relPat.type ? graph.relTypes.get(relPat.type) || [] : graph.edges;
      for (const edge of candidates) {
        if (!edgeMatches(edge, relPat)) continue;
        let other = null;
        if (relPat.direction === "forward" || relPat.direction === "both") {
          if (edge.sourceLabel === cur.label && edge.sourceKey === cur.key) {
            const n = graph.nodeIndex.get(edge.targetLabel + "#" + edge.targetKey);
            if (n) other = n;
          }
        }
        if (!other && (relPat.direction === "backward" || relPat.direction === "both")) {
          if (edge.targetLabel === cur.label && edge.targetKey === cur.key) {
            const n = graph.nodeIndex.get(edge.sourceLabel + "#" + edge.sourceKey);
            if (n) other = n;
          }
        }
        if (!other) continue;
        if (!nodeMatches(other, nodePat, b)) continue;
        const vars = { ...(b.vars || {}) };
        if (relPat.variable)
          vars[relPat.variable] = { __kind: "edge", type: edge.type, sourceLabel: edge.sourceLabel, sourceKey: edge.sourceKey, targetLabel: edge.targetLabel, targetKey: edge.targetKey, props: edge.props };
        if (nodePat.variable) vars[nodePat.variable] = { __kind: "node", ...other };
        next.push({ ...b, vars, current: { __kind: "node", ...other } });
      }
    }
    bindings = next;
  }
  return bindings.map((b) => ({ vars: b.vars }));
}

function evalExpression(expr, vars) {
  const text = expr.trim();
  const fn = text.match(/^(count|collect)\s*\(\s*(DISTINCT\s+)?(.+?)\s*\)$/i);
  if (fn) return { __agg: fn[1].toLowerCase(), distinct: !!fn[2], arg: fn[3] };
  if (text === "*") return { __star: true };
  if (text.includes(".")) {
    const [v, ...rest] = text.split(".");
    return { var: v.trim(), prop: rest.join(".").trim() };
  }
  if (/^[A-Za-z_]\w*$/.test(text)) return { var: text };
  return { literal: parseValue(text) };
}

function valueOf(expr, vars) {
  if (expr.literal !== undefined) return expr.literal;
  let value;
  if (expr.prop !== undefined) value = vars[expr.var]?.props?.[expr.prop];
  else if (expr.var) value = vars[expr.var];
  else if (expr.__star) value = 1;
  if (value && typeof value === "object" && value.__kind === "node")
    return { _label: value.label, _key: value.key, ...value.props };
  if (value && typeof value === "object" && value.__kind === "edge")
    return { _type: value.type, _source: value.sourceKey, _target: value.targetKey, ...value.props };
  return value;
}

function evalCondition(expr, vars) {
  let text = expr.trim();
  // Strip balanced outer parens
  while (text.startsWith("(") && text.endsWith(")")) {
    let depth = 0, quote = null, ok = true;
    for (let i = 0; i < text.length - 1; i++) {
      const ch = text[i];
      if (quote) { if (ch === "\\") i++; else if (ch === quote) quote = null; continue; }
      if (ch === "'" || ch === '"') quote = ch;
      else if (ch === "(") depth++;
      else if (ch === ")") { depth--; if (depth === 0) { ok = false; break; } }
    }
    if (!ok) break;
    text = text.slice(1, -1).trim();
  }
  const orParts = splitLogical(text, "OR");
  if (orParts.length > 1) return orParts.some((p) => evalCondition(p, vars));
  const andParts = splitLogical(text, "AND");
  if (andParts.length > 1) return andParts.every((p) => evalCondition(p, vars));
  let m;
  if ((m = text.match(/^(.+?)\s+IS\s+NOT\s+NULL$/i)))
    return valueOf(evalExpression(m[1], vars), vars) != null;
  if ((m = text.match(/^(.+?)\s+IS\s+NULL$/i)))
    return valueOf(evalExpression(m[1], vars), vars) == null;
  if ((m = text.match(/^(.+?)\s+IN\s*\[(.*)\]$/i))) {
    const left = valueOf(evalExpression(m[1], vars), vars);
    const list = splitTopLevel(m[2]).map((x) => parseValue(x));
    return list.some((v) => valuesEqual(left, v));
  }
  if ((m = text.match(/^(.+?)\s+STARTS\s+WITH\s+(.+)$/i))) {
    return String(valueOf(evalExpression(m[1], vars), vars) ?? "").startsWith(parseValue(m[2]));
  }
  if ((m = text.match(/^(.+?)\s+ENDS\s+WITH\s+(.+)$/i))) {
    return String(valueOf(evalExpression(m[1], vars), vars) ?? "").endsWith(parseValue(m[2]));
  }
  if ((m = text.match(/^(.+?)\s+CONTAINS\s+(.+)$/i))) {
    return String(valueOf(evalExpression(m[1], vars), vars) ?? "").includes(String(parseValue(m[2])));
  }
  if ((m = text.match(/^(.+?)\s*(>=|<=|<>|!=|>|<|=)\s*(.+)$/))) {
    const left = valueOf(evalExpression(m[1], vars), vars);
    const right = parseValue(m[3]);
    const a = typeof left === "number" || typeof right === "number" ? Number(left) : String(left);
    const b = typeof left === "number" || typeof right === "number" ? Number(right) : String(right);
    switch (m[2]) {
      case "=": return a === b;
      case "<>": case "!=": return a !== b;
      case ">": return a > b;
      case ">=": return a >= b;
      case "<": return a < b;
      case "<=": return a <= b;
    }
  }
  // Truthy bare expression
  const v = valueOf(evalExpression(text, vars), vars);
  return !!v;
}

function splitLogical(text, op) {
  const parts = [];
  let depth = 0, quote = null, cur = "", i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (quote) { cur += ch; if (ch === "\\" && i + 1 < text.length) cur += text[++i]; else if (ch === quote) quote = null; i++; continue; }
    if (ch === "'" || ch === '"') { quote = ch; cur += ch; i++; continue; }
    if (ch === "(" || ch === "[") depth++;
    else if (ch === ")" || ch === "]") depth--;
    if (depth === 0) {
      const rest = text.slice(i);
      const re = new RegExp("^" + op + "\\b", "i");
      if (re.test(rest)) { parts.push(cur.trim()); cur = ""; i += op.length; continue; }
    }
    cur += ch; i++;
  }
  if (cur.trim()) parts.push(cur.trim());
  return parts;
}

function executeCypher(rawQuery, params) {
  if (!rawQuery || !rawQuery.trim()) throw makeErr(422, "INVALID_REQUEST", "query 不能为空");
  if (rawQuery.length > MAX_QUERY_CHARS) throw makeErr(422, "INVALID_REQUEST", "query 过长");
  if (WRITE_RE.test(rawQuery.replace(/'[^']*'|"[^"]*"/g, "''")))
    throw makeErr(403, "QUERY_FORBIDDEN", "查询包含写操作关键字，仅支持只读 MATCH");
  // Substitute $param placeholders with JSON literals
  let query = rawQuery.replace(/\$([A-Za-z_]\w*)/g, (_, name) => {
    if (!(name in params)) throw makeErr(422, "PARAM_MISSING", "缺少参数 $" + name);
    const value = params[name];
    if (value === null) return "null";
    if (typeof value === "number" || typeof value === "boolean") return JSON.stringify(value);
    return "'" + String(value).replace(/\\/g, "\\\\").replace(/'/g, "\\'") + "'";
  });
  const limitIdx = query.search(/\sLIMIT\s+\d+\s*$/i);
  let limit = null;
  if (limitIdx >= 0) {
    limit = Number(query.slice(limitIdx).match(/\d+/)[0]);
    query = query.slice(0, limitIdx).trim();
  }
  const orderIdx = query.search(/\sORDER\s+BY\s+/i);
  let orderBy = [];
  if (orderIdx >= 0) {
    const tail = query.slice(orderIdx).replace(/^\s*ORDER\s+BY\s+/i, "").trim();
    orderBy = splitTopLevel(tail).map((part) => {
      const m = part.match(/^(.+?)(?:\s+(ASC|DESC))?$/i);
      return { expr: m[1].trim(), desc: (m[2] || "ASC").toUpperCase() === "DESC" };
    });
    query = query.slice(0, orderIdx).trim();
  }
  const matchIdx = query.search(/^MATCH\b/i);
  if (matchIdx !== 0) throw makeErr(422, "QUERY_SYNTAX", "仅支持以 MATCH 开头的只读查询");
  const returnMatch = query.match(/\bRETURN\b/i);
  if (!returnMatch) throw makeErr(422, "QUERY_SYNTAX", "缺少 RETURN 子句");
  let matchClause = query.slice(5, returnMatch.index).trim();
  let afterReturn = query.slice(returnMatch.index + 6).trim();
  let whereText = null;
  const whereMatch = matchClause.match(/\bWHERE\b/i);
  if (whereMatch) {
    whereText = matchClause.slice(whereMatch.index + 5).trim();
    matchClause = matchClause.slice(0, whereMatch.index).trim();
  }
  let distinct = false;
  if (/^DISTINCT\b/i.test(afterReturn)) { distinct = true; afterReturn = afterReturn.replace(/^DISTINCT\b/i, "").trim(); }
  const returnItems = splitTopLevel(afterReturn).map((part) => {
    const aliasMatch = part.match(/^(.+?)\s+AS\s+([A-Za-z_]\w*)$/i);
    const exprText = aliasMatch ? aliasMatch[1].trim() : part.trim();
    return { expr: exprText, parsed: evalExpression(exprText, {}), alias: aliasMatch ? aliasMatch[2] : exprText.replace(/\s+/g, " ") };
  });
  if (!returnItems.length) throw makeErr(422, "QUERY_SYNTAX", "RETURN 为空");
  const paths = parseMatchClause(matchClause);
  let bindings = [{ vars: {} }];
  for (const path of paths) bindings = matchPath(path, bindings);
  if (whereText) bindings = bindings.filter((b) => evalCondition(whereText, b.vars));

  const hasAgg = returnItems.some((it) => it.parsed.__agg);
  let columns = returnItems.map((it) => it.alias);
  let rows = [];
  if (hasAgg) {
    const row = {};
    for (const it of returnItems) {
      if (it.parsed.__agg) {
        if (it.parsed.__agg === "count") {
          if (it.parsed.__star || !it.parsed.arg) row[it.alias] = bindings.length;
          else {
            const vals = bindings.map((b) => valueOf(evalExpression(it.parsed.arg, b.vars), b.vars));
            const filtered = vals.filter((v) => v != null);
            row[it.alias] = it.parsed.distinct ? new Set(filtered.map((v) => JSON.stringify(v))).size : filtered.length;
          }
        } else {
          const vals = bindings.map((b) => valueOf(evalExpression(it.parsed.arg, b.vars), b.vars)).filter((v) => v != null);
          row[it.alias] = it.parsed.distinct ? [...new Map(vals.map((v) => [JSON.stringify(v), v])).values()] : vals;
        }
      } else {
        row[it.alias] = bindings.length ? valueOf(it.parsed, bindings[0].vars) : null;
      }
    }
    rows = [row];
  } else {
    rows = bindings.map((b) => {
      const row = {};
      for (const it of returnItems) row[it.alias] = valueOf(it.parsed, b.vars);
      return row;
    });
    if (distinct) {
      const seen = new Set();
      rows = rows.filter((r) => {
        const key = JSON.stringify(r);
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }
    if (orderBy.length) {
      rows.sort((a, b) => {
        for (const item of orderBy) {
          const alias = returnItems.find((it) => it.expr === item.expr || it.alias === item.expr)?.alias || item.expr;
          const av = a[alias], bv = b[alias];
          let cmp = typeof av === "number" && typeof bv === "number" ? av - bv : String(av ?? "").localeCompare(String(bv ?? ""));
          if (item.desc) cmp = -cmp;
          if (cmp !== 0) return cmp;
        }
        return 0;
      });
    }
  }
  let truncated = false;
  const hardLimit = limit == null ? MAX_ROWS : Math.min(limit, MAX_ROWS + 1);
  if (rows.length > MAX_ROWS) truncated = true;
  if (rows.length > hardLimit) rows = rows.slice(0, hardLimit);
  if (rows.length > MAX_ROWS) { rows = rows.slice(0, MAX_ROWS); truncated = true; }
  return { columns, rows, row_count: rows.length, truncated, executor_version: TOOL_VERSION };
}

function makeErr(status, code, message) {
  const err = new Error(message);
  err.status = status;
  err.code = code;
  return err;
}

function sendJson(res, status, payload) {
  res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(payload));
}
async function readJson(req) {
  let raw = "";
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > 200000) throw makeErr(413, "INVALID_REQUEST", "body too large");
  }
  return JSON.parse(raw || "{}");
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://" + HOST + ":" + PORT);
    if (req.method === "GET" && url.pathname === "/health") {
      return sendJson(res, 200, { status: "ok", service: "telecom-cypher-service", tool_version: TOOL_VERSION, nodes: graph.nodes.length, edges: graph.edges.length });
    }
    if (req.method === "GET" && url.pathname === "/meta") {
      return sendJson(res, 200, {
        tool_version: TOOL_VERSION,
        read_only: true,
        max_rows: MAX_ROWS,
        timeout_ms: 10000,
        labels: [...graph.labels.keys()].sort(),
        relationship_types: [...graph.relTypes.keys()].sort(),
        dataset: {
          source: DATA_ROOT,
          nodes: graph.nodes.length,
          edges: graph.edges.length,
          entities: graph.manifest.entities.length,
          relationships: graph.manifest.relationships.length,
          source_kind: "repo-ontology-sample (12 domains, 120 entities, 47 relations)",
        },
      });
    }
    if (req.method === "GET" && url.pathname === "/logs") {
      const sessionId = url.searchParams.get("session_id");
      const since = Number(url.searchParams.get("since_seq")) || 0;
      const limit = Number(url.searchParams.get("limit")) || 200;
      let items = LOGS.filter((x) => x.seq > since);
      if (sessionId) items = items.filter((x) => x.session_id === sessionId);
      return sendJson(res, 200, { items: items.slice(-Math.max(1, Math.min(limit, 500))) });
    }
    if (req.method === "POST" && url.pathname === "/execute") {
      const started = Date.now();
      let payload;
      try { payload = await readJson(req); }
      catch (e) { return sendJson(res, e.status || 422, { code: e.code || "INVALID_REQUEST", message: "invalid json: " + e.message }); }
      if (!payload || typeof payload !== "object" || Array.isArray(payload))
        return sendJson(res, 422, { code: "INVALID_REQUEST", message: "body must be an object" });
      const query = String(payload.query || "");
      const params = payload.params && typeof payload.params === "object" ? payload.params : {};
      const sessionId = payload.session_id || null;
      if (String(params.__error || "").toUpperCase() === "TIMEOUT" || query.includes("MOCK_TIMEOUT")) {
        log({ session_id: sessionId, query, params, status: "ERROR", rows: 0, elapsed_ms: Date.now() - started, error: "TIMEOUT" });
        return sendJson(res, 504, { code: "TIMEOUT", message: "查询超时（演示注入）" });
      }
      if (String(params.__error || "").toUpperCase() === "INTERNAL" || query.includes("MOCK_INTERNAL_ERROR")) {
        log({ session_id: sessionId, query, params, status: "ERROR", rows: 0, elapsed_ms: Date.now() - started, error: "INTERNAL_ERROR" });
        return sendJson(res, 502, { code: "INTERNAL_ERROR", message: "执行器内部错误（演示注入）" });
      }
      try {
        const result = executeCypher(query, params);
        const elapsed = Date.now() - started;
        log({ session_id: sessionId, query, params, status: "SUCCESS", rows: result.row_count, elapsed_ms: elapsed });
        const preview = result.rows
          .slice(0, 3)
          .map((row) =>
            Object.entries(row)
              .map(([k, v]) => `${k}=${v && typeof v === "object" ? JSON.stringify(v) : v}`)
              .join("，"),
          )
          .join("；");
        const sentence = result.rows.length
          ? `查询成功，共返回 ${result.rows.length} 行${result.truncated ? "（已截断）" : ""}：${preview}${result.rows.length > 3 ? " 等" : ""}。`
          : "查询成功，未返回数据行（0 行）。";
        return sendJson(res, 200, {
          code: "OK",
          message: "success",
          sentence,
          data: { ...result, elapsed_ms: elapsed, query_id: "q-" + randomUUID().replace(/-/g, "").slice(0, 10) },
        });
      } catch (e) {
        const elapsed = Date.now() - started;
        const code = e.code || "QUERY_SYNTAX";
        const status = e.status || 422;
        log({ session_id: sessionId, query, params, status: "ERROR", rows: 0, elapsed_ms: elapsed, error: code });
        return sendJson(res, status, { code, message: e.message });
      }
    }
    return sendJson(res, 404, { code: "NOT_FOUND", message: "未找到接口 " + url.pathname });
  } catch (e) {
    return sendJson(res, 500, { code: "INTERNAL_ERROR", message: String(e.message || e) });
  }
});

server.listen(PORT, HOST, () => {
  console.log(`telecom-cypher-service ${TOOL_VERSION} http://${HOST}:${PORT}`);
  console.log(`dataset: nodes=${graph.nodes.length} edges=${graph.edges.length} labels=${graph.labels.size} rels=${graph.relTypes.size}`);
  console.log("read-only模拟 Cypher 执行服务：POST /execute · GET /logs · GET /health · GET /meta");
});

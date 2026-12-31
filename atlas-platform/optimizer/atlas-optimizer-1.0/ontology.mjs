import { unzipSync } from "./vendor/fflate.mjs";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
export const digest = (x) => createHash("sha256").update(x).digest("hex");
export const read = (p) => readFileSync(new URL(p, import.meta.url), "utf8");
const buf = readFileSync(new URL("source/ontology.zip", import.meta.url));
const files = unzipSync(buf, {
  filter: (f) =>
    f.originalSize <= 200000 &&
    /^(manifest\.json|ontology\/[\w/]+\.json|test_data\/[\w/]+\.jsonl)$/.test(
      f.name,
    ),
});
const contents = (f) => Buffer.from(files[f]).toString("utf8");
const definition = (x) => JSON.parse(contents(x.definition_file));
const rows = (x) =>
  contents(x.test_data_file)
    .trim()
    .split(/\r?\n/)
    .map((line) => JSON.parse(line));
export const manifest = JSON.parse(contents("manifest.json"));
const zh = read("source/zh.txt").trim().split(/\s+/);
const valid = (s) => assert.match(s, /^[a-zA-Z][a-zA-Z0-9_]*$/);
const counts = {},
  examples = {},
  hits = {},
  nodes = [],
  edges = [],
  entities = {},
  relations = {},
  qa = [];
function warn(code, ref) {
  counts[code] = (counts[code] || 0) + 1;
  if ((examples[code] ??= []).length < 4) examples[code].push(ref);
}
function validate(row, spec, k) {
  for (const p of spec.properties) {
    const v = row[p.name];
    if (v == null) {
      if (p.required) warn("missing." + p.name, k);
      continue;
    }
    const ok = {
      INTEGER: Number.isSafeInteger(v),
      DECIMAL: Number.isFinite(v),
      DATETIME: typeof v === "string" && Number.isFinite(Date.parse(v)),
      ENUM: p.enum_values?.some((e) => e.code === v),
      STRING: typeof v === "string",
      BOOLEAN: typeof v === "boolean",
    }[p.type];
    if (!ok) warn("invalid." + p.name, k);
  }
  if (row.exp_date && Date.parse(row.eff_date) >= Date.parse(row.exp_date))
    warn("emptyInterval", k);
}
const keys = new Set();
const common = [];
assert.equal(zh.length, manifest.entities.length);
for (const [index, d] of manifest.entities.entries()) {
  const s = definition(d),
    L = d.label;
  valid(L);
  assert.equal(L, s.label);
  assert.equal(d.domain_id, s.domain_id);
  const [first, second, ...rest] = s.properties,
    pk = first.name;
  valid(pk);
  assert.ok(s.neo4j_constraints.includes("UNIQUE(" + pk + ")"));
  const shape = rest.map((p) => [p.name, p.type, p.required]);
  if (!index) common.push(...shape);
  assert.deepEqual(shape, common);
  assert.equal(second.name, pk.replace(/_id$/, "_no"));
  assert(!Object.hasOwn(entities, L));
  entities[L] = [zh[index], s.domain_id, pk];
  qa.push({
    question: zh[index] + " " + L + " 的主键、所属域和字段是什么？",
    answer:
      s.domain_id +
      " " +
      s.domain_name +
      "，主键 " +
      pk +
      "。字段定义 " +
      s.properties
        .map((p) => p.name + " " + p.type + (p.required ? " 必填" : ""))
        .join("，") +
      "。来源 " +
      d.definition_file,
  });
  for (const r of rows(d)) {
    const id = r[pk],
      key = L + "#" + id;
    assert.equal(r._label, L);
    assert.equal(r._domain, d.domain_id);
    assert.equal(r.tenant_id, "T_CN_01");
    assert.equal(r.is_deleted, false);
    assert.equal(typeof id, "string");
    assert(!keys.has(key));
    keys.add(key);
    (hits[id] ??= []).push(L);
    validate(r, s, key);
    nodes.push([L, id, r.status, r.amount, r.currency_code]);
  }
}
const relkeys = new Set(),
  connected = new Set();
for (const d of manifest.relationships) {
  const s = definition(d),
    R = d.type;
  valid(R);
  assert.equal(s.type, R);
  assert.equal(s.direction, "OUTGOING");
  assert.equal(d.source, s.source);
  assert.equal(d.target, s.target);
  assert(entities[d.source] && entities[d.target]);
  assert(!Object.hasOwn(relations, R));
  relations[R] = [s.source, s.target, s.aliases[0], s.cardinality];
  connected.add(s.source);
  connected.add(s.target);
  qa.push({
    question: s.aliases[0] + " " + R + " 的起点、方向、终点和基数是什么？",
    answer:
      s.description +
      "，方向 " +
      s.direction +
      "，基数 " +
      s.cardinality +
      "。来源 " +
      d.definition_file,
  });
  for (const r of rows(d)) {
    validate(r, s, r.rel_id);
    assert.equal(r._type, R);
    assert.equal(r._source_label, s.source);
    assert.equal(r._target_label, s.target);
    assert(
      keys.has(s.source + "#" + r._source_id) &&
        keys.has(s.target + "#" + r._target_id),
      "孤立端点 " + r.rel_id,
    );
    assert(!relkeys.has(r.rel_id));
    relkeys.add(r.rel_id);
    assert.equal(r.status, "ACTIVE");
    edges.push([R, r._source_id, r._target_id, r.rel_id]);
  }
}
assert.equal(Object.keys(entities).length, manifest.entity_count);
assert.equal(Object.keys(relations).length, manifest.relationship_count);
export const schema = { entities, relations, common };
export const snapshot = { nodes, edges };
export const audit = {
  sourceHash: digest(buf),
  generated: manifest.generated_at,
  domains: new Set(Object.values(entities).map((x) => x[1])).size,
  entityCount: Object.keys(entities).length,
  properties: manifest.entities.reduce((t, x) => t + x.property_count, 0),
  relationCount: Object.keys(relations).length,
  nodeCount: nodes.length,
  edgeCount: edges.length,
  unlinked: Object.keys(entities).filter((x) => !connected.has(x)),
  duplicateBareIds: Object.fromEntries(
    Object.entries(hits).filter(([, v]) => v.length > 1),
  ),
  counts,
  examples,
};
export const kb = { name: "TelecomQA", model: "demo", items: qa };

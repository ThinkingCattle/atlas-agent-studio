// 只读检查已解压的 telecom_billing_ontology_neo4j 目录。不会执行导入脚本。
const fs = require("node:fs"),
  path = require("node:path");
if (!process.argv[2]) throw Error("node audit-ontology.cjs ontology-root");
const base = fs.realpathSync(process.argv[2]);
function text(name) {
  const file = fs.realpathSync(path.resolve(base, name));
  if (!file.startsWith(base + path.sep)) throw Error("file outside ontology");
  return fs.readFileSync(file, "utf8").replace(/^\uFEFF/, "");
}
function rows(name) {
  return text(name)
    .split(/\r?\n/)
    .filter((x) => x.trim())
    .map((x) => JSON.parse(x));
}
const manifest = JSON.parse(text("manifest.json"));
const index = new Set(),
  freq = new Map(),
  types = new Set(),
  attached = new Set(),
  domains = new Set();
const x = {
  entities: manifest.entities.length,
  relationships: manifest.relationships.length,
  propertyCount: 0,
  nodeCount: 0,
  stringVersions: 0,
  equalTimeBounds: 0,
  edges: 0,
  missingEndpoints: 0,
};
for (const e of manifest.entities) {
  domains.add(e.domain_id);
  const { properties } = JSON.parse(text(e.definition_file));
  x.propertyCount += properties.length;
  types.add(properties.find((p) => p.name === "version_no")?.type);
  for (const key of new Set(properties.map((p) => p.name)))
    freq.set(key, (freq.get(key) || 0) + 1);
  for (const r of rows(e.test_data_file)) {
    x.nodeCount++;
    if (typeof r.version_no === "string") x.stringVersions++;
    if (r.eff_date != null && r.eff_date === r.exp_date) x.equalTimeBounds++;
    index.add(JSON.stringify([e.label, r[properties[0].name]]));
  }
}
for (const e of manifest.relationships) {
  const rel = JSON.parse(text(e.definition_file));
  attached.add(rel.source);
  attached.add(rel.target);
  for (const r of rows(e.test_data_file)) {
    x.edges++;
    for (const role of ["_source", "_target"])
      if (!index.has(JSON.stringify([r[role + "_label"], r[role + "_id"]])))
        x.missingEndpoints++;
  }
}
x.versionTypes = [...types];
x.domains = domains.size;
x.distinctPropertyNames = freq.size;
x.commonPropertyNames = [...freq.keys()].filter(
  (key) => freq.get(key) === x.entities,
);
x.unlinked = manifest.entities
  .map((e) => e.label)
  .filter((s) => !attached.has(s));
x.unlinkedCount = x.unlinked.length;
console.log(JSON.stringify(x, null, 2));

// 对受信任的原始电信本体归档做只读检查。不会写入 Neo4j。
import { unzipSync, strFromU8 } from "fflate";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
const bytes = readFileSync(process.argv[2]);
let size = 0;
if (bytes.length > 32 * 1024 * 1024) throw Error("归档过大");
const files = unzipSync(bytes, {
  filter: (f) => {
    if (
      !/^(manifest\.json|ontology\/[\w/]+\.json|test_data\/[\w/]+\.jsonl)$/.test(
        f.name,
      )
    )
      return false;
    if ((size += f.originalSize) > 64 * 1024 * 1024)
      throw Error("超出样例核查上限");
    return true;
  },
});
const text = (p) => {
  if (!Object.hasOwn(files, p)) throw Error("缺少 " + p);
  return strFromU8(files[p]);
};
const json = (p) => JSON.parse(text(p));
const m = json("manifest.json"),
  links = new Set(),
  ids = new Set();
let count = 0,
  badVersion = 0,
  invalidInterval = 0,
  duplicates = 0;
for (const e of m.entities) {
  const s = json(e.definition_file);
  for (const line of text(e.test_data_file)
    .trim()
    .split(/\r?\n/)
    .filter(Boolean)) {
    const r = JSON.parse(line),
      id = [r.tenant_id, e.label, r[s.properties[0].name], r.version_no].join(
        "/",
      );
    count++;
    if (ids.has(id)) duplicates++;
    ids.add(id);
    if (!Number.isSafeInteger(r.version_no)) badVersion++;
    if (
      !Number.isFinite(Date.parse(r.eff_date)) ||
      (r.exp_date != null && !(Date.parse(r.eff_date) < Date.parse(r.exp_date)))
    )
      invalidInterval++;
  }
}
for (const r of m.relationships) {
  const s = json(r.definition_file);
  links.add(s.source);
  links.add(s.target);
}
const unlinked = m.entities.map((e) => e.label).filter((v) => !links.has(v));
console.log(
  JSON.stringify(
    {
      sha256: createHash("sha256").update(bytes).digest("hex"),
      entities: m.entities.length,
      relationships: m.relationships.length,
      count,
      badVersion,
      invalidInterval,
      duplicates,
      unlinked,
    },
    null,
    2,
  ),
);
if (badVersion || invalidInterval || duplicates) process.exitCode = 2;

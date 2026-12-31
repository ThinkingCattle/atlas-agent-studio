import { readFileSync } from "node:fs";
import { unzipSync } from "../vendor/fflate.mjs";
import { DEFAULT_ZIP, ZH_PATH, sha256 } from "./util.mjs";

const TYPE_CHECKS = {
  STRING: (v) => typeof v === "string",
  INTEGER: (v) => Number.isSafeInteger(v),
  DECIMAL: (v) => Number.isFinite(v),
  BOOLEAN: (v) => typeof v === "boolean",
  DATETIME: (v) => typeof v === "string" && Number.isFinite(Date.parse(v)),
  ENUM: (v, p) => p.enum_values?.some((entry) => entry.code === v),
};

function buildStats(entities, relations, nodesRaw, edgesRaw) {
  const out = { nodes: nodesRaw.length, edges: edgesRaw.length };
  const entityKeys = new Set();
  const bareToLabels = new Map();
  for (const [label, entity] of entities) {
    for (const row of entity.rows) {
      entityKeys.add(label + "#" + row[entity.pk]);
      if (!bareToLabels.has(row[entity.pk]))
        bareToLabels.set(row[entity.pk], new Set());
      bareToLabels.get(row[entity.pk]).add(label);
    }
  }
  const duplicateBareIds = {};
  for (const [id, labels] of bareToLabels)
    if (labels.size > 1) duplicateBareIds[id] = [...labels];
  out.duplicateBareIds = Object.keys(duplicateBareIds).length;
  out.duplicateExamples = Object.fromEntries(
    Object.entries(duplicateBareIds).slice(0, 6).map(([k, v]) => [k, v]),
  );

  let emptyIntervals = 0;
  const nodeIssues = {};
  const bump = (key) => (nodeIssues[key] = (nodeIssues[key] || 0) + 1);
  for (const entity of entities.values()) {
    for (const row of entity.rows) {
      for (const prop of entity.props) {
        const value = row[prop.name];
        if (value == null) {
          if (prop.required) bump("missing." + prop.name);
          continue;
        }
        const check = TYPE_CHECKS[prop.type];
        if (check && !check(value, prop)) bump("invalid." + prop.name);
      }
      if (row.exp_date && Date.parse(row.eff_date) >= Date.parse(row.exp_date)) {
        emptyIntervals++;
      }
    }
  }
  out.emptyIntervals = emptyIntervals;
  out.nodeIssues = nodeIssues;

  let relEmptyIntervals = 0;
  const relIssues = {};
  const rbump = (key) => (relIssues[key] = (relIssues[key] || 0) + 1);
  let relationRows = 0;
  for (const relation of relations.values()) {
    for (const row of relation.rows) {
      relationRows++;
      for (const prop of relation.props) {
        const value = row[prop.name];
        if (value == null) {
          if (prop.required) rbump("missing." + prop.name);
          continue;
        }
        const check = TYPE_CHECKS[prop.type];
        if (check && !check(value, prop)) rbump("invalid." + prop.name);
      }
      const orphan =
        !entityKeys.has(relation.source + "#" + row._source_id) ||
        !entityKeys.has(relation.target + "#" + row._target_id);
      if (orphan) rbump("orphanEdge");
      if (row.exp_date && Date.parse(row.eff_date) >= Date.parse(row.exp_date))
        relEmptyIntervals++;
    }
  }
  out.relationRows = relationRows;
  out.relationEmptyIntervals = relEmptyIntervals;
  out.relationIssues = relIssues;

  const linked = new Set();
  for (const relation of relations.values()) {
    linked.add(relation.source);
    linked.add(relation.target);
  }
  out.linkedEntityTypes = linked.size;
  out.unlinkedEntityTypes = entities.size - linked.size;
  out.unlinked = [...entities.keys()].filter((label) => !linked.has(label));

  let entityProps = 0;
  let entityRequired = 0;
  let entityEnumValues = 0;
  let enumFields = 0;
  for (const entity of entities.values()) {
    for (const prop of entity.props) {
      entityProps++;
      if (prop.required) entityRequired++;
      if (prop.type === "ENUM") {
        enumFields++;
        entityEnumValues += prop.enum_values?.length || 0;
      }
    }
  }
  let relationProps = 0;
  let relationRequired = 0;
  let relationEnumValues = 0;
  let relationEnumFields = 0;
  for (const relation of relations.values()) {
    for (const prop of relation.props) {
      relationProps++;
      if (prop.required) relationRequired++;
      if (prop.type === "ENUM") {
        relationEnumFields++;
        relationEnumValues += prop.enum_values?.length || 0;
      }
    }
  }
  out.fields = {
    entityProperties: entityProps,
    entityRequired,
    entityEnumFields: enumFields,
    entityEnumValues,
    relationProperties: relationProps,
    relationRequired,
    relationEnumFields,
    relationEnumValues,
    totalProperties: entityProps + relationProps,
    totalRequired: entityRequired + relationRequired,
    totalEnumValues: entityEnumValues + relationEnumValues,
  };

  const adjacency = new Map([...entities.keys()].map((label) => [label, new Set()]));
  for (const relation of relations.values()) {
    adjacency.get(relation.source).add(relation.target);
    adjacency.get(relation.target).add(relation.source);
  }
  const distCount = {};
  let reachable = 0;
  let unreachable = 0;
  const matrix = new Map();
  for (const source of entities.keys()) {
    const dist = new Map([[source, 0]]);
    const queue = [source];
    while (queue.length) {
      const current = queue.shift();
      for (const next of adjacency.get(current)) {
        if (!dist.has(next)) {
          dist.set(next, dist.get(current) + 1);
          queue.push(next);
        }
      }
    }
    for (const target of entities.keys()) {
      if (source === target) continue;
      if (!dist.has(target)) {
        unreachable++;
        matrix.set(source + "->" + target, -1);
      } else {
        reachable++;
        const hops = dist.get(target);
        distCount[hops] = (distCount[hops] || 0) + 1;
        matrix.set(source + "->" + target, hops);
      }
    }
  }
  out.typePairs = {
    total: reachable + unreachable,
    reachable,
    unreachable,
    within6: Object.entries(distCount)
      .filter(([h]) => Number(h) <= 6)
      .reduce((n, [, v]) => n + v, 0),
    over6: Object.entries(distCount)
      .filter(([h]) => Number(h) > 6)
      .reduce((n, [, v]) => n + v, 0),
    byHops: Object.fromEntries(
      Object.entries(distCount).sort((a, b) => Number(a[0]) - Number(b[0])),
    ),
  };
  return { audit: out, matrix };
}

export function loadOntology(options = {}) {
  const zipPath = options.zipPath || DEFAULT_ZIP;
  const zhPath = options.zhPath || ZH_PATH;
  const bytes = readFileSync(zipPath);
  const files = unzipSync(bytes);
  const text = (name) => Buffer.from(files[name]).toString("utf8");
  const manifest = JSON.parse(text("manifest.json").replace(/^\uFEFF/, ""));
  const zh = readFileSync(zhPath, "utf8").trim().split(/\s+/);
  if (zh.length !== manifest.entities.length)
    throw Error("zh.txt 与 manifest 实体数量不一致");

  const entities = new Map();
  manifest.entities.forEach((entry, index) => {
    const def = JSON.parse(text(entry.definition_file).replace(/^\uFEFF/, ""));
    const pk = def.properties[0].name;
    const rows = text(entry.test_data_file)
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    entities.set(entry.label, {
      label: entry.label,
      zh: zh[index],
      domain: entry.domain_id,
      domainName: entry.domain_name,
      pk,
      pkNo: def.properties[1].name,
      prefix: entry.label.slice(0, 3).toUpperCase(),
      def,
      props: def.properties,
      rows,
    });
  });

  const relations = new Map();
  for (const entry of manifest.relationships) {
    const def = JSON.parse(text(entry.definition_file).replace(/^\uFEFF/, ""));
    const rows = text(entry.test_data_file)
      .trim()
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    relations.set(entry.type, {
      type: entry.type,
      source: def.source,
      target: def.target,
      zh: def.aliases[0],
      cardinality: def.cardinality,
      def,
      props: def.properties,
      rows,
    });
  }

  const firstProps = entities.values().next().value.props;
  const common = firstProps.slice(2).map((p) => [p.name, p.type, !!p.required]);
  for (const entity of entities.values()) {
    const shape = entity.props
      .slice(2)
      .map((p) => [p.name, p.type, !!p.required]);
    if (JSON.stringify(shape) !== JSON.stringify(common))
      throw Error("实体字段形状不一致: " + entity.label);
  }
  const schema = {
    entities: Object.fromEntries(
      [...entities.values()].map((e) => [e.label, [e.zh, e.domain, e.pk]]),
    ),
    relations: Object.fromEntries(
      [...relations.values()].map((r) => [
        r.type,
        [r.source, r.target, r.zh, r.cardinality],
      ]),
    ),
    common,
  };

  const nodesRaw = [];
  for (const entity of entities.values())
    for (const row of entity.rows) nodesRaw.push({ label: entity.label, row });
  const edgesRaw = [];
  for (const relation of relations.values())
    for (const row of relation.rows)
      edgesRaw.push({ type: relation.type, row });
  const snapshot = {
    nodes: nodesRaw.map(({ label, row }) => [
      label,
      row[entities.get(label).pk],
      row.status,
      row.amount,
      row.currency_code,
    ]),
    edges: edgesRaw.map(({ type, row }) => [
      type,
      row._source_id,
      row._target_id,
      row.rel_id,
    ]),
  };
  const { audit, matrix } = buildStats(
    entities,
    relations,
    nodesRaw.map((x) => x.row),
    edgesRaw.map((x) => x.row),
  );

  return {
    zipPath,
    zipSha256: sha256(bytes),
    generatedAt: manifest.generated_at,
    manifest,
    zh,
    entities,
    entityOrder: manifest.entities.map((x) => x.label),
    relations,
    relationOrder: manifest.relationships.map((x) => x.type),
    schema,
    original: { snapshot, nodesRaw, edgesRaw },
    auditR: audit,
    typeDistance: matrix,
  };
}

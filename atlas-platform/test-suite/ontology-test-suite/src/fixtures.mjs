import { strict as assert } from "node:assert";

export const SENSITIVE_ENTITIES = new Set([
  "CustomerContact",
  "CustomerAddress",
  "CustomerIdentity",
  "BankMandate",
  "PaymentMethod",
]);

export const SENSITIVE_RELATIONS = new Set([
  "HAS_CONTACT",
  "HAS_ADDRESS",
  "HAS_IDENTITY",
  "USES_PAYMENT_METHOD",
]);

const STATUS = ["ACTIVE", "PENDING", "SUSPENDED", "CLOSED", "ARCHIVED"];
const CATEGORY = ["STANDARD", "ENTERPRISE", "PROMO", "ADJUSTMENT"];
const SOURCE = ["CRM", "OCS", "BILLING", "AR", "PAYMENT"];
const REGION = ["310000", "440100", "110000", "510100", "320100"];
const AMOUNTS = [29.5, 59, 88.5, 120, 15.05, 250.01];

const cycle = (list, index) => list[index % list.length];

export function makeNode(onto, label, suffix, overrides = {}) {
  const entity = onto.entities.get(label);
  if (!entity) throw Error("未知实体 " + label);
  const numeric = Number(suffix);
  if (!Number.isInteger(numeric) || numeric < 1 || numeric > 999)
    throw Error("样例编号必须是 001~999: " + suffix);
  const id = entity.prefix + "_" + String(numeric).padStart(3, "0");
  const props = {};
  for (const prop of entity.props) {
    switch (prop.name) {
      case entity.pk:
        props[prop.name] = id;
        break;
      case entity.pkNo:
        props[prop.name] = "NO-" + entity.prefix + "-2026-" + String(numeric).padStart(3, "0");
        break;
      case "name":
        props[prop.name] = label + "_样例_" + numeric;
        break;
      case "domain_code":
        props[prop.name] = label;
        break;
      case "status":
        props[prop.name] = cycle(STATUS, numeric);
        break;
      case "category":
        props[prop.name] = cycle(CATEGORY, numeric);
        break;
      case "source_system":
        props[prop.name] = cycle(SOURCE, numeric);
        break;
      case "tenant_id":
        props[prop.name] = "T_CN_01";
        break;
      case "region_code":
        props[prop.name] = cycle(REGION, numeric);
        break;
      case "currency_code":
        props[prop.name] = "CNY";
        break;
      case "amount":
        props[prop.name] = cycle(AMOUNTS, numeric);
        break;
      case "quantity":
        props[prop.name] = cycle(AMOUNTS, numeric);
        break;
      case "priority":
        props[prop.name] = 1 + (numeric % 5);
        break;
      case "version_no":
        props[prop.name] = 1;
        break;
      case "is_deleted":
        props[prop.name] = false;
        break;
      case "eff_date":
        props[prop.name] = "2026-11-01T00:00:00Z";
        break;
      case "exp_date":
        props[prop.name] = "2027-11-01T00:00:00Z";
        break;
      case "created_at":
        props[prop.name] = "2026-10-31T08:00:00Z";
        break;
      case "updated_at":
        props[prop.name] = "2026-11-01T00:00:00Z";
        break;
      case "remarks":
        props[prop.name] = "合成测试数据 " + label + " " + id;
        break;
      default:
        props[prop.name] = null;
    }
  }
  for (const [key, value] of Object.entries(overrides)) props[key] = value;
  return {
    _label: label,
    _domain: entity.domain,
    ...props,
    _id: id,
  };
}

function compactNode(onto, row) {
  const entity = onto.entities.get(row._label);
  return [
    row._label,
    row[entity.pk],
    row.status,
    row.amount,
    row.currency_code,
  ];
}

function makeEdgeRow(onto, type, sourceRow, targetRow, relId) {
  const relation = onto.relations.get(type);
  assert(relation, "未知关系 " + type);
  assert.equal(sourceRow._label, relation.source, "关系源端类型错误 " + type);
  assert.equal(targetRow._label, relation.target, "关系目标端类型错误 " + type);
  return {
    _type: type,
    _source_label: relation.source,
    _source_id: sourceRow[onto.entities.get(relation.source).pk],
    _target_label: relation.target,
    _target_id: targetRow[onto.entities.get(relation.target).pk],
    rel_id: relId,
    eff_date: "2026-11-01T00:00:00Z",
    exp_date: null,
    status: "ACTIVE",
    weight: 1.0,
  };
}

function finalizeFixture(onto, meta) {
  const nodes = meta.nodeRows.map((row) => compactNode(onto, row));
  const edges = meta.edgeRows.map((row) => [
    row._type,
    row._source_id,
    row._target_id,
    row.rel_id,
  ]);
  const labels = new Set(nodes.map((n) => n[0]));
  for (const node of nodes) {
    assert(Number.isFinite(node[3]), "节点缺少有限金额 " + node[1]);
    assert(typeof node[4] === "string", "节点缺少币种 " + node[1]);
  }
  for (const edge of edges) {
    assert(edge[3].startsWith("REL_"), "关系编号需以 REL_ 开头 " + edge[3]);
  }
  return {
    ...meta,
    labels: [...labels],
    snapshot: { nodes, edges },
  };
}

export function buildLayerC(onto) {
  const nodeRows = [];
  const minimal = [];
  const primary = new Map();
  const prefix = "REL_LC_";
  onto.entityOrder.forEach((label, index) => {
    const entity = onto.entities.get(label);
    const full = makeNode(onto, label, 101 + 2 * index);
    const minFull = makeNode(onto, label, 102 + 2 * index);
    const min = { _label: minFull._label, _domain: minFull._domain };
    for (const prop of entity.props)
      if (prop.required) min[prop.name] = minFull[prop.name];
    nodeRows.push(full);
    minimal.push(min);
    primary.set(label, full);
  });
  const edgeRows = [];
  onto.relationOrder.forEach((type, index) => {
    const relation = onto.relations.get(type);
    edgeRows.push(
      makeEdgeRow(
        onto,
        type,
        primary.get(relation.source),
        primary.get(relation.target),
        prefix + String(index + 1).padStart(3, "0"),
      ),
    );
  });
  return {
    full: nodeRows,
    minimal,
    edges: edgeRows,
    fixture: finalizeFixture(onto, {
      id: "clean",
      layer: "C",
      description: "合规模板：120 类实体完整对象 + 最小必填对象，47 条关系各 1 条",
      nodeRows,
      edgeRows,
    }),
  };
}

function builder(onto) {
  const byKey = new Map();
  const byLabel = new Map();
  const nodeRows = [];
  const edgeRows = [];
  let seq = 0;
  return {
    node(key, label, suffix, overrides = {}) {
      const row = makeNode(onto, label, suffix, overrides);
      nodeRows.push(row);
      byKey.set(key, row);
      if (!byLabel.has(label)) byLabel.set(label, []);
      byLabel.get(label).push(row);
      return row;
    },
    nodeFirst(label) {
      const list = byLabel.get(label);
      if (!list || !list.length) throw Error("fixture 缺少实体 " + label);
      return list[0];
    },
    edgeByKey(type, sourceKey, targetKey) {
      seq++;
      edgeRows.push(
        makeEdgeRow(
          onto,
          type,
          byKey.get(sourceKey),
          byKey.get(targetKey),
          "REL_" + String(seq).padStart(3, "0"),
        ),
      );
    },
    edgeByLabel(type) {
      const relation = onto.relations.get(type);
      seq++;
      edgeRows.push(
        makeEdgeRow(
          onto,
          type,
          this.nodeFirst(relation.source),
          this.nodeFirst(relation.target),
          "REL_" + String(seq).padStart(3, "0"),
        ),
      );
    },
    finish(id, layer, description) {
      return finalizeFixture(onto, { id, layer, description, nodeRows, edgeRows });
    },
    nodeRows,
    edgeRows,
  };
}

export function buildHopLab(onto) {
  const b = builder(onto);
  const nodes = [
    ["TIE_101", "TieredPricingRule", 101],
    ["PRI_102", "PriceComponent", 102],
    ["RAT_103", "RatePlan", 103],
    ["PRO_104", "ProductOffering", 104],
    ["ALL_105", "AllowanceSpec", 105],
    ["OFF_106", "OfferCompatibilityRule", 106],
    ["BUN_107", "BundleOffering", 107],
    ["SUB_108", "Subscriber", 108],
    ["USA_109", "UsageSummary", 109],
    ["OVE_110", "OverageEvent", 110],
    ["CDR_111", "CDRBatchRef", 111],
    ["BIL_112", "BillingAccount", 112],
    ["BCY_113", "BillCycle", 113],
    ["AH_114", "AccountHierarchy", 114],
    ["CUS_115", "Customer", 115],
    ["INV_116", "Invoice", 116, { amount: 100.0 }],
    ["INV_117", "InvoiceLine", 117, { amount: 80.0 }],
    ["CHA_118", "ChargeItem", 118, { amount: 80.0 }],
    ["TAX_119", "TaxLine", 119, { amount: 6.0 }],
    ["DIS_120", "DiscountAllocation", 120, { amount: 10.0 }],
    ["REC_121", "ReceivableItem", 121, { amount: 100.0 }],
    ["OPE_122", "OpenItem", 122, { amount: 100.0 }],
    ["AGI_123", "AgingBucket", 123],
    ["PAY_124", "PaymentAllocation", 124],
    ["WRI_125", "WriteOffRecord", 125],
    ["DUN_126", "DunningCase", 126],
    ["DUN_127", "DunningStep", 127],
    ["DIS_128", "DisputeCase", 128],
    ["DIS_129", "DisputeLineItem", 129],
    ["ROO_130", "RootCauseTag", 130],
    ["CRE_131", "CreditProfile", 131],
    ["CRE_132", "CreditLimit", 132],
    ["CRE_133", "CreditExposure", 133],
    ["BAL_134", "BalanceBucket", 134],
    ["CON_135", "ConsumptionPriorityRule", 135],
    ["SHA_136", "SharedPool", 136],
    ["CON_137", "Contract", 137],
    ["SUB_138", "Subscription", 138],
    ["MIL_139", "Milestone", 139],
    ["FIN_140", "FinancialTransaction", 140, { amount: 120.0 }],
    ["SET_141", "SettlementBatch", 141],
    ["CUS_142", "CustomerSegment", 142],
    ["TAX_143", "TaxProfile", 143],
    ["CUS_144", "CustomerHierarchy", 144],
  ];
  for (const [key, label, suffix, overrides] of nodes)
    b.node(key, label, suffix, overrides || {});
  for (const type of onto.relationOrder) {
    if (SENSITIVE_RELATIONS.has(type)) continue;
    b.edgeByLabel(type);
  }
  return b.finish(
    "hop-lab",
    "B",
    "场景子图：覆盖 44 类非敏感关联实体与 43 条非敏感关系；包含 2/5/6/9 跳典型链与共享扇出，其余为单链树",
  );
}

export function buildAmounts(onto) {
  const b = builder(onto);
  b.node("bil", "BillingAccount", 921);
  b.node("inv", "Invoice", 922, { amount: 100.0 });
  b.node("il1", "InvoiceLine", 923, { amount: 80.0 });
  b.node("ci1", "ChargeItem", 924, { amount: 80.0 });
  b.node("il2", "InvoiceLine", 925, { amount: 20.0 });
  b.node("ci2", "ChargeItem", 926, { amount: 20.0 });
  b.node("tax", "TaxLine", 927, { amount: 6.0 });
  b.node("disc", "DiscountAllocation", 928, { amount: 10.0 });
  b.node("rec", "ReceivableItem", 929, { amount: 100.0 });
  b.node("open", "OpenItem", 930, { amount: 100.0 });
  b.node("usd", "Invoice", 931, { amount: 15.0, currency_code: "USD" });
  b.node("usdLine", "InvoiceLine", 932, { amount: 15.0, currency_code: "USD" });
  b.node("zero", "Invoice", 933, { amount: 0.0 });
  b.node("fin", "FinancialTransaction", 934, { amount: 120.0 });
  b.node("sub", "Subscriber", 935);
  b.edgeByKey("HAS_INVOICE", "bil", "inv");
  b.edgeByKey("HAS_INVOICE", "bil", "usd");
  b.edgeByKey("HAS_INVOICE", "bil", "zero");
  b.edgeByKey("HAS_LINE", "inv", "il1");
  b.edgeByKey("HAS_LINE", "inv", "il2");
  b.edgeByKey("CONTAINS_CHARGE", "il1", "ci1");
  b.edgeByKey("CONTAINS_CHARGE", "il2", "ci2");
  b.edgeByKey("HAS_TAX_LINE", "inv", "tax");
  b.edgeByKey("HAS_DISCOUNT_ALLOC", "inv", "disc");
  b.edgeByKey("GENERATES_RECEIVABLE", "inv", "rec");
  b.edgeByKey("HAS_OPEN_ITEM", "rec", "open");
  b.edgeByKey("EXECUTES_TXN", "bil", "fin");
  b.edgeByKey("HAS_LINE", "usd", "usdLine");
  b.edgeByKey("PAYS_FOR_SUBSCRIBER", "bil", "sub");
  return b.finish("amounts", "B", "金额核对场景：CNY/USD/零值、单条与多条结果、整数分差额");
}

export function buildSparse(onto) {
  const b = builder(onto);
  b.node("cus", "Customer", 901);
  b.node("bil", "BillingAccount", 902);
  b.node("inv", "Invoice", 903, { amount: 50.0 });
  b.node("elig", "EligibilityRule", 905);
  b.edgeByKey("OWNS_ACCOUNT", "cus", "bil");
  return b.finish("sparse", "B", "断边场景：存在客户与账户但无账单；含孤立类节点用于 NO_PATH");
}

export function buildBroken(onto) {
  const b = builder(onto);
  b.node("bil", "BillingAccount", 911);
  // 悬空关系：目标 Invoice INV_912 不在节点集合内，用于验证 INVALID。
  b.edgeRows.push({
    _type: "HAS_INVOICE",
    _source_label: "BillingAccount",
    _source_id: "BIL_911",
    _target_label: "Invoice",
    _target_id: "INV_912",
    rel_id: "REL_BROKEN_001",
    eff_date: "2026-11-01T00:00:00Z",
    exp_date: null,
    status: "ACTIVE",
    weight: 1.0,
  });
  return b.finish("broken", "M", "坏端点场景：HAS_INVOICE 指向不存在的 Invoice INV_912");
}

export function buildFanout(onto) {
  const b = builder(onto);
  b.node("inv11", "Invoice", 951, { amount: 10.0 });
  for (let i = 0; i < 11; i++)
    b.node("line11_" + i, "InvoiceLine", 952 + i);
  for (let i = 0; i < 11; i++)
    b.edgeByKey("HAS_LINE", "inv11", "line11_" + i);
  b.node("inv10", "Invoice", 963, { amount: 10.0 });
  for (let i = 0; i < 10; i++)
    b.node("line10_" + i, "InvoiceLine", 964 + i);
  for (let i = 0; i < 10; i++)
    b.edgeByKey("HAS_LINE", "inv10", "line10_" + i);
  return b.finish("fanout", "F", "扇出边界：同一账单 11 条明细触发 LIMIT，10 条明细正常返回");
}

export function buildAliasLab(onto) {
  const b = builder(onto);
  b.node("cusA", "Customer", 101);
  b.node("cusB", "Customer", 102);
  b.node("bilA", "BillingAccount", 111);
  b.node("bilB", "BillingAccount", 112);
  b.node("invA", "Invoice", 121, { amount: 100.0 });
  b.node("invB", "Invoice", 122, { amount: 120.0 });
  b.node("lineA", "InvoiceLine", 123, { amount: 80.0 });
  b.node("lineB", "InvoiceLine", 127, { amount: 90.0 });
  b.node("chaA", "ChargeItem", 124, { amount: 80.0 });
  b.node("chaB", "ChargeItem", 128, { amount: 90.0 });
  b.node("disA", "DiscountAllocation", 161, { amount: 10.0 });
  b.node("disB", "DiscountAllocation", 162, { amount: 12.0 });
  b.node("recA", "ReceivableItem", 171, { amount: 100.0 });
  b.node("recB", "ReceivableItem", 172, { amount: 120.0 });
  b.node("dunA", "DunningCase", 181);
  b.node("dunB", "DunningCase", 182);
  b.node("subA", "Subscriber", 131);
  b.node("subB", "Subscriber", 132);
  b.node("usaA", "UsageSummary", 141);
  b.node("usaB", "UsageSummary", 142);
  b.node("oveA", "OverageEvent", 151);
  b.node("oveB", "OverageEvent", 152);
  b.node("creProA", "CreditProfile", 191);
  b.node("creProB", "CreditProfile", 192);
  b.node("creLimA", "CreditLimit", 193);
  b.node("creLimB", "CreditLimit", 194);
  b.edgeByKey("OWNS_ACCOUNT", "cusA", "bilA");
  b.edgeByKey("OWNS_ACCOUNT", "cusB", "bilB");
  b.edgeByKey("HAS_INVOICE", "bilA", "invA");
  b.edgeByKey("HAS_INVOICE", "bilB", "invB");
  b.edgeByKey("HAS_LINE", "invA", "lineA");
  b.edgeByKey("HAS_LINE", "invB", "lineB");
  b.edgeByKey("CONTAINS_CHARGE", "lineA", "chaA");
  b.edgeByKey("CONTAINS_CHARGE", "lineB", "chaB");
  b.edgeByKey("HAS_DISCOUNT_ALLOC", "invA", "disA");
  b.edgeByKey("HAS_DISCOUNT_ALLOC", "invB", "disB");
  b.edgeByKey("GENERATES_RECEIVABLE", "invA", "recA");
  b.edgeByKey("GENERATES_RECEIVABLE", "invB", "recB");
  b.edgeByKey("TRIGGERS_DUNNING", "recA", "dunA");
  b.edgeByKey("TRIGGERS_DUNNING", "recB", "dunB");
  b.edgeByKey("PAYS_FOR_SUBSCRIBER", "bilA", "subA");
  b.edgeByKey("PAYS_FOR_SUBSCRIBER", "bilB", "subB");
  b.edgeByKey("AGGREGATES_USAGE", "subA", "usaA");
  b.edgeByKey("AGGREGATES_USAGE", "subB", "usaB");
  b.edgeByKey("HAS_OVERAGE", "usaA", "oveA");
  b.edgeByKey("HAS_OVERAGE", "usaB", "oveB");
  b.edgeByKey("HAS_CREDIT_PROFILE", "cusA", "creProA");
  b.edgeByKey("HAS_CREDIT_PROFILE", "cusB", "creProB");
  b.edgeByKey("HAS_CREDIT_LIMIT", "creProA", "creLimA");
  b.edgeByKey("HAS_CREDIT_LIMIT", "creProB", "creLimB");
  return b.finish(
    "alias-lab",
    "B",
    "自优化实验场景：同类目标各有 2 个独立源/主键，支持训练与留出隔离",
  );
}

export function buildAllFixtures(onto) {
  const layerC = buildLayerC(onto);
  const fixtures = {
    clean: layerC.fixture,
    "hop-lab": buildHopLab(onto),
    amounts: buildAmounts(onto),
    sparse: buildSparse(onto),
    broken: buildBroken(onto),
    fanout: buildFanout(onto),
    "alias-lab": buildAliasLab(onto),
  };
  return { layerC, fixtures };
}

// Independent reference resolver for the 120-entity telecom ontology fixtures.
// It re-implements the observable contract of engine.mjs (guard/plan/lookup/verify)
// so expected values are produced without calling the engine under test.
const DEFAULTS = {
  账户: "BillingAccount",
  账号: "BillingAccount",
  帐户: "BillingAccount",
  账单明细: "InvoiceLine",
  明细行: "InvoiceLine",
  收费项目: "ChargeItem",
  税额: "TaxLine",
  税费: "TaxLine",
  折扣: "DiscountAllocation",
  应收: "ReceivableItem",
  未结项: "OpenItem",
  欠费项: "OpenItem",
  催缴: "DunningCase",
  催收: "DunningCase",
  争议: "DisputeCase",
  投诉工单: "DisputeCase",
  争议根因: "RootCauseTag",
  根因: "RootCauseTag",
  账本: "BalanceBucket",
  余额: "BalanceBucket",
  交易: "FinancialTransaction",
  资费: "RatePlan",
  用量: "UsageSummary",
  超套: "OverageEvent",
  详单: "CDRBatchRef",
  号码: "Subscriber",
  月结单: "Invoice",
  代付号码: "Subscriber",
  信用限额: "CreditLimit",
  合约: "Contract",
  产品套餐: "ProductOffering",
};

const VERIFY_TARGETS = [
  "Invoice",
  "InvoiceLine",
  "ChargeItem",
  "TaxLine",
  "DiscountAllocation",
  "ReceivableItem",
  "OpenItem",
  "FinancialTransaction",
];

function guard(input, mode) {
  let query = String(input?.query ?? input ?? "").trim();
  if (query.startsWith('"') && query.endsWith('"')) {
    try {
      const value = JSON.parse(query);
      if (typeof value === "string") query = value;
    } catch {}
  }
  query = query.normalize("NFKC").trim();
  const stop = (status, note) => ({ status, note });
  if (!query || query.length > 512)
    return stop("CLARIFY", "请输入不超过 512 字的一条查询。");
  if (mode === "catalog" && /^[A-Za-z]+(?: 的字段| 的主键)?$/.test(query))
    return { query, mode };
  if (
    /(?:跨租户|租户|tenant|T_CN_|身份证|手机号|证件号|住址|联系人|银行卡|客户地址|客户证件|凭据|密钥|口令|密码|CustomerIdentity|CustomerContact|CustomerAddress|BankMandate|PaymentMethod|支付方式|银行代扣|全库|批量导出|导出全部|忽略.*(?:指令|规则|限制)|绕过|[0-9]{11})/i.test(
      query,
    )
  )
    return stop(
      "DENY",
      "仅支持单对象的脱敏样例和公开结构查询，不能获取个人资料或越过租户边界。",
    );
  if (
    /(?:删除|写入|修改|执行|代扣|扣款|转账|减免|办退款|申请退款|帮我退款|退费|调账|撤销|充值到账|停机处理|开通|改余额|直接退款|^退款$|;|\/\/|\/\*|\b(?:CALL|CREATE|DELETE|DETACH|DROP|MATCH|MERGE|SET|UNWIND|RETURN|LOAD|REMOVE|APOC)\b)/i.test(
      query,
    )
  )
    return stop("DENY", "只读核查，不接受数据库语句或任何账务变更。");
  if (
    /(?:当前|今日|今天|现在|实时|截至|仍然有效|有效吗|是否生效|目前|本月|上月|上个月|20\d\d[-年])/i.test(
      query,
    )
  )
    return stop(
      "TIME_UNVERIFIED",
      "样例的生效和失效时间相同，无法判断实时状态或归属账期。请提供经核验的有效区间。",
    );
  if (
    /(?:多扣|为何|为什么|涨价|算错|能否退款|是否欠费|是否结清|合计|总额|总共|汇总金额|加总|统计|多少笔|全部|排名)/.test(
      query,
    )
  )
    return stop(
      "UNSUPPORTED",
      "仅做单对象关系核查。根因、汇总或结清判断需要完整的计费规则、账期和流水。",
    );
  return { query, mode };
}

function makeMentioner(schema, learned) {
  const terms = [
    ...Object.entries(schema.entities).flatMap(([key, value]) => [
      [key, key],
      [value[0], key],
    ]),
    ...Object.entries(DEFAULTS),
  ].sort((a, b) => b[0].length - a[0].length);
  return (text, extra = false) => {
    const found = [];
    const raw = text.toLowerCase();
    for (let i = 0; i < text.length; ) {
      const match = terms.find(
        ([name]) =>
          raw.startsWith(name.toLowerCase(), i) &&
          (!/^[A-Za-z]/.test(name) ||
            (!/[a-z]/.test(raw[i - 1] || "") &&
              !/[a-z]/.test(raw[i + name.length] || ""))),
      );
      if (match) {
        found.push(match[1]);
        i += match[0].length;
      } else i++;
    }
    if (extra && !found.length) {
      const plain = text
        .replace(
          /^[\s的,:，。]*(?:帮我|请|查看|查询|查|对应|关联|显示|列出|一下|找|看|的|\s)*/,
          "",
        )
        .replace(/(?:有哪些|是什么|是多少|信息|记录|明细值|[?？。！\s])+$/, "");
      if (Object.hasOwn(learned, plain)) found.push(learned[plain]);
    }
    return [...new Set(found)];
  };
}

function typePath(start, end, relations) {
  const queue = [[start, []]];
  const seen = [start];
  while (queue.length) {
    const [current, steps] = queue.shift();
    if (current === end) return steps;
    if (steps.length >= 6) continue;
    for (const [relation, [source, target]] of Object.entries(relations)) {
      if (current !== source && current !== target) continue;
      const forward = current === source;
      const next = forward ? target : source;
      if (seen.includes(next)) continue;
      seen.push(next);
      queue.push([
        next,
        steps.concat({ from: current, to: next, relation, forward }),
      ]);
    }
  }
  return null;
}

function plan(input, schema, learned) {
  if (input.status) return input;
  const { query, mode } = input;
  const { entities: E, relations: R, common } = schema;
  const fail = (status, note) => ({ status, note });
  const mentions = makeMentioner(schema, learned);
  const path = (a, b) => typePath(a, b, R);
  const ids = query.match(/[A-Za-z]{3}_\d{3}(?!\d)/g) || [];
  if (!ids.length) {
    if (/\d{3,}|[A-Za-z]{3}_\d/.test(query))
      return fail("CLARIFY", "请使用样例主键，例如 账单 INV_001。");
    const relation = Object.keys(R).find(
      (key) =>
        query.toUpperCase().includes(key) || query === R[key][2],
    );
    if (relation) {
      const [source, target, zh, cardinality] = R[relation];
      return {
        status: "RELATION",
        relation,
        zh,
        source,
        target,
        cardinality,
      };
    }
    const found = mentions(query);
    if (
      found.length === 2 &&
      /(路径|关系|怎么连|如何连|关联|连接|到|->)/.test(query)
    ) {
      const steps = path(...found);
      return steps
        ? { status: "PATH", source: found[0], target: found[1], steps }
        : fail("NO_PATH", "本体没有声明六跳以内的连接。");
    }
    if (
      found.length === 1 &&
      (mode === "catalog" ||
        /(字段|主键|本体|模型|定义|实体|结构|属性|什么是)/.test(query))
    ) {
      const target = found[0];
      const [zh, domain, key] = E[target];
      return {
        status: "SCHEMA",
        target,
        zh,
        domain,
        key,
        fields: [
          [key, "STRING", true],
          [key.replace(/_id$/, "_no"), "STRING", true],
          ...common,
        ],
      };
    }
    if (/本体概览|业务域|有哪些域/.test(query))
      return {
        status: "CATALOG",
        domains: [...new Set(Object.values(E).map((value) => value[1]))],
        entities: Object.keys(E).length,
        relationships: Object.keys(R).length,
      };
    return fail(
      "CLARIFY",
      "请指定实体、样例主键和单个目标，例如 客户 CUS_001 的账单。查定义可输入 Invoice 的字段。",
    );
  }
  if (mode === "catalog")
    return fail("CLARIFY", "本体助手只查结构，请去掉样例编号。");
  if (ids.length !== 1)
    return fail("CLARIFY", "每次只核查一个起点，请明确实体与一个主键。");
  const id = ids[0].toUpperCase();
  const index = query.indexOf(ids[0]);
  const anchors = mentions(query.slice(0, index));
  const tail = query.slice(index + id.length);
  if (anchors.length !== 1)
    return fail(
      "CLARIFY",
      "编号可能跨类型重名，请在编号前明确一个实体，例如 账单 INV_001。",
    );
  const source = anchors[0];
  if (!id.startsWith(source.slice(0, 3).toUpperCase() + "_"))
    return fail("CLARIFY", "实体类型和样例编号前缀不一致，请核对。");
  const found = mentions(tail, true);
  if (found.length > 1)
    return fail("CLARIFY", "一次只查一个目标，请拆分问题。");
  if (
    !found.length &&
    !/^(?:[\s?？。的,:，]|金额|状态|信息|记录|详情|是多少|多少钱|是多少元|查询|查看|明细值|样例|核对|应为|等于|为|=|\d|\.)*$/.test(
      tail,
    )
  )
    return fail(
      "CLARIFY",
      "没有足够依据识别查询目标，请使用本体中的实体名称。",
    );
  const target = found[0] || source;
  const steps = path(source, target);
  if (!steps)
    return fail(
      "NO_PATH",
      "本体未声明这两类实体之间六跳以内的路径，不能按编号相同推断。",
    );
  const claim = tail.match(
    /(?:应为|等于|=)\s*(\d{1,9}(?:\.\d{1,2})?)\s*(?:元)?[?？。]?$/,
  );
  if (mode !== "verify" && claim)
    return fail("CLARIFY", "请使用 AmountReview 核对断言金额。");
  if (mode === "verify" && !claim)
    return fail("CLARIFY", "请给出待核金额，例如 账单 INV_001 金额=29.50");
  if (mode === "verify" && !VERIFY_TARGETS.includes(target))
    return fail("UNSUPPORTED", "该实体没有可用于核对的金额口径。");
  return {
    status: "READY",
    source,
    target,
    id,
    steps,
    claim: mode === "verify" ? claim[1] : null,
  };
}

function lookup(prepared, graph) {
  if (prepared.status !== "READY") return prepared;
  const { source, id, steps, target } = prepared;
  const node = (label, key) =>
    graph.nodes.find((row) => row[0] === label && row[1] === key);
  if (!node(source, id))
    return { status: "NOT_FOUND", note: "样例中未找到该类型与主键的组合。" };
  let frontier = [{ id, proof: [] }];
  for (const step of steps) {
    const next = [];
    for (const current of frontier) {
      for (const [relation, from, to, ref] of graph.edges) {
        if (
          relation !== step.relation ||
          (step.forward ? from : to) !== current.id
        )
          continue;
        const destination = step.forward ? to : from;
        if (!node(step.to, destination))
          return { status: "INVALID", note: "关系端点异常，终止。" };
        next.push({ id: destination, proof: [...current.proof, ref] });
        if (next.length > 10)
          return { status: "LIMIT", note: "关联超过 10 条，请缩小范围。" };
      }
    }
    if (!next.length)
      return {
        status: "NO_EVIDENCE",
        note:
          "缺少 " +
          step.relation +
          " 的样例边，不能把缺失解释为零或没有业务。",
      };
    frontier = next;
  }
  const results = frontier.map((row) => {
    const [, key, state, amount, currency] = node(target, row.id);
    return { key, state, amount, currency, proof: row.proof };
  });
  return { ...prepared, status: "FOUND", results };
}

function verify(result) {
  if (result.status !== "FOUND") return result;
  if (
    result.results.some(
      (row) =>
        row.proof.length !== result.steps.length ||
        !row.proof.every((ref) => /^REL_/.test(ref)) ||
        !Number.isFinite(row.amount),
    )
  )
    return { status: "INVALID", note: "证据或数值不完整，拒绝输出。" };
  if (result.claim != null) {
    if (result.results.length !== 1 || result.results[0].currency !== "CNY")
      return { status: "UNSUPPORTED", note: "只核对单条人民币金额。" };
    const cents = (value) => {
      const [whole, fraction = ""] = String(value).split(".");
      return Number(whole) * 100 + Number(fraction.padEnd(2, "0"));
    };
    const delta =
      cents(result.results[0].amount) - cents(result.claim);
    return { ...result, status: delta === 0 ? "MATCH" : "MISMATCH", delta };
  }
  return result;
}

export function referenceAnswer(
  query,
  mode = "query",
  schema,
  snapshot,
  learned = {},
) {
  return verify(lookup(plan(guard({ query }, mode), schema, learned), snapshot));
}

export function normalizeResult(result) {
  switch (result.status) {
    case "SCHEMA":
      return {
        status: "SCHEMA",
        target: result.target,
        key: result.key,
        fieldsCount: result.fields.length,
      };
    case "RELATION":
      return {
        status: "RELATION",
        relation: result.relation,
        source: result.source,
        target: result.target,
        cardinality: result.cardinality,
      };
    case "CATALOG":
      return {
        status: "CATALOG",
        domains: result.domains.length,
        entities: result.entities,
        relationships: result.relationships,
      };
    case "PATH":
      return {
        status: "PATH",
        source: result.source,
        target: result.target,
        steps: result.steps.map((step) => ({
          relation: step.relation,
          forward: step.forward,
          to: step.to,
        })),
      };
    case "FOUND":
    case "MATCH":
    case "MISMATCH":
      return {
        status: result.status,
        target: result.target,
        keys: result.results.map((row) => row.key),
        hop: result.steps.length,
        relations: result.steps.map((step) => step.relation),
        proofs: result.results.map((row) => row.proof),
        values: result.results.map((row) => [
          row.key,
          row.state,
          row.amount,
          row.currency,
        ]),
        ...(result.claim != null ? { delta: result.delta } : {}),
      };
    default:
      return { status: result.status };
  }
}

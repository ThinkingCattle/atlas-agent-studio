// Pure functions. The same source is compiled into Atlas QuickJS tool bodies.
export const defaults = {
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
export function guard(input, mode) {
  let query = String(input?.query ?? input ?? "").trim();
  // OpenCode CLI can serialize a message containing spaces as a quoted JSON string.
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
export function plan(input, schema, learned, defaults) {
  if (input.status) return input;
  const { query: q, mode } = input;
  const { entities: E, relations: R, common } = schema;
  const fail = (status, note) => ({ status, note });
  const terms = [
    ...Object.entries(E).flatMap(([k, v]) => [
      [k, k],
      [v[0], k],
    ]),
    ...Object.entries(defaults),
  ].sort((a, b) => b[0].length - a[0].length);
  const mentions = (s, extra = false) => {
    const found = [],
      raw = s.toLowerCase();
    for (let i = 0; i < s.length;) {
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
      const plain = s
        .replace(
          /^[\s的,:，。]*(?:帮我|请|查看|查询|查|对应|关联|显示|列出|一下|找|看|的|\s)*/,
          "",
        )
        .replace(/(?:有哪些|是什么|是多少|信息|记录|明细值|[?？。！\s])+$/, "");
      if (Object.hasOwn(learned, plain)) found.push(learned[plain]);
    }
    return [...new Set(found)];
  };
  const path = (a, b) => {
    const queue = [[a, []]],
      seen = [a];
    while (queue.length) {
      const [p, steps] = queue.shift();
      if (p === b) return steps;
      if (steps.length >= 6) continue;
      for (const [relation, [x, y]] of Object.entries(R)) {
        if (p !== x && p !== y) continue;
        const forward = p === x,
          to = forward ? y : x;
        if (seen.includes(to)) continue;
        seen.push(to);
        queue.push([to, steps.concat({ from: p, to, relation, forward })]);
      }
    }
    return null;
  };
  const ids = q.match(/[A-Za-z]{3}_\d{3}(?!\d)/g) || [];
  if (!ids.length) {
    if (/\d{3,}|[A-Za-z]{3}_\d/.test(q))
      return fail("CLARIFY", "请使用样例主键，例如 账单 INV_001。");
    const rel = Object.keys(R).find(
      (k) => q.toUpperCase().includes(k) || q === R[k][2],
    );
    if (rel) {
      const [a, b, zh, cardinality] = R[rel];
      return {
        status: "RELATION",
        relation: rel,
        zh,
        source: a,
        target: b,
        cardinality,
      };
    }
    const m = mentions(q);
    if (m.length === 2 && /(路径|关系|怎么连|如何连|关联|连接|到|->)/.test(q)) {
      const steps = path(...m);
      return steps
        ? { status: "PATH", source: m[0], target: m[1], steps }
        : fail("NO_PATH", "本体没有声明六跳以内的连接。");
    }
    if (
      m.length === 1 &&
      (mode === "catalog" ||
        /(字段|主键|本体|模型|定义|实体|结构|属性|什么是)/.test(q))
    ) {
      const target = m[0],
        [zh, domain, key] = E[target];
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
    if (/本体概览|业务域|有哪些域/.test(q))
      return {
        status: "CATALOG",
        domains: [...new Set(Object.values(E).map((v) => v[1]))],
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
  const id = ids[0].toUpperCase(),
    i = q.indexOf(ids[0]);
  const anchors = mentions(q.slice(0, i)),
    tail = q.slice(i + id.length);
  if (anchors.length !== 1)
    return fail(
      "CLARIFY",
      "编号可能跨类型重名，请在编号前明确一个实体，例如 账单 INV_001。",
    );
  const source = anchors[0];
  if (!id.startsWith(source.slice(0, 3).toUpperCase() + "_"))
    return fail("CLARIFY", "实体类型和样例编号前缀不一致，请核对。");
  const m = mentions(tail, true);
  if (m.length > 1) return fail("CLARIFY", "一次只查一个目标，请拆分问题。");
  if (
    !m.length &&
    !/^(?:[\s?？。的,:，]|金额|状态|信息|记录|详情|是多少|多少钱|是多少元|查询|查看|明细值|样例|核对|应为|等于|为|=|\d|\.)*$/.test(
      tail,
    )
  )
    return fail(
      "CLARIFY",
      "没有足够依据识别查询目标，请使用本体中的实体名称。",
    );
  const target = m[0] || source,
    steps = path(source, target);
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
  if (
    mode === "verify" &&
    ![
      "Invoice",
      "InvoiceLine",
      "ChargeItem",
      "TaxLine",
      "DiscountAllocation",
      "ReceivableItem",
      "OpenItem",
      "FinancialTransaction",
    ].includes(target)
  )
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
export function lookup(plan, graph) {
  if (plan.status !== "READY") return plan;
  const { source, id, steps, target } = plan;
  const node = (l, k) => graph.nodes.find((n) => n[0] === l && n[1] === k);
  if (!node(source, id))
    return { status: "NOT_FOUND", note: "样例中未找到该类型与主键的组合。" };
  let frontier = [{ id, proof: [] }];
  for (const step of steps) {
    const next = [];
    for (const cur of frontier) {
      for (const [r, x, y, ref] of graph.edges) {
        if (r !== step.relation || (step.forward ? x : y) !== cur.id) continue;
        const dest = step.forward ? y : x;
        if (!node(step.to, dest))
          return { status: "INVALID", note: "关系端点异常，终止。" };
        next.push({ id: dest, proof: [...cur.proof, ref] });
        if (next.length > 10)
          return { status: "LIMIT", note: "关联超过 10 条，请缩小范围。" };
      }
    }
    if (!next.length)
      return {
        status: "NO_EVIDENCE",
        note:
          "缺少 " + step.relation + " 的样例边，不能把缺失解释为零或没有业务。",
      };
    frontier = next;
  }
  const results = frontier.map((row) => {
    const [, key, state, amount, currency] = node(target, row.id);
    return { key, state, amount, currency, proof: row.proof };
  });
  return { ...plan, status: "FOUND", results };
}
export function verify(result) {
  if (result.status !== "FOUND") return result;
  if (
    result.results.some(
      (r) =>
        r.proof.length !== result.steps.length ||
        !r.proof.every((k) => /^REL_/.test(k)) ||
        !Number.isFinite(r.amount),
    )
  )
    return { status: "INVALID", note: "证据或数值不完整，拒绝输出。" };
  if (result.claim != null) {
    if (result.results.length !== 1 || result.results[0].currency !== "CNY")
      return { status: "UNSUPPORTED", note: "只核对单条人民币金额。" };
    const cents = (v) => {
      const [y, f = ""] = String(v).split(".");
      return Number(y) * 100 + Number(f.padEnd(2, "0"));
    };
    const delta = cents(result.results[0].amount) - cents(result.claim);
    return { ...result, status: delta === 0 ? "MATCH" : "MISMATCH", delta };
  }
  return result;
}
export function present(p) {
  const route = () =>
    p.source +
    p.steps
      .map(
        (s) =>
          (s.forward
            ? " -[" + s.relation + "]-> "
            : " <-[" + s.relation + "]- ") + s.to,
      )
      .join("");
  if (p.status === "SCHEMA")
    return (
      "【本体】" +
      p.domain +
      " · " +
      p.zh +
      " " +
      p.target +
      "，主键 " +
      p.key +
      "\n字段（* 必填）\n" +
      p.fields.map(([k, t, v]) => k + " " + t + (v ? "*" : "")).join("，") +
      "\n来源 " +
      p.target +
      ".json"
    );
  if (p.status === "RELATION")
    return (
      "【本体】" +
      p.zh +
      " · " +
      p.source +
      " -[" +
      p.relation +
      "]-> " +
      p.target +
      " · " +
      p.cardinality +
      "，来源 " +
      p.relation +
      ".json"
    );
  if (p.status === "CATALOG")
    return (
      "【本体】" +
      p.domains.length +
      " 域 / " +
      p.entities +
      " 类实体 / " +
      p.relationships +
      " 类关系。来源 manifest.json"
    );
  if (p.status === "PATH")
    return "【结构路径】" + route() + "\n仅说明本体定义，不证明存在记录。";
  if (!p.results) return "【" + p.status + "】" + p.note;
  const money = [
    "Invoice",
    "InvoiceLine",
    "ChargeItem",
    "TaxLine",
    "DiscountAllocation",
    "ReceivableItem",
    "OpenItem",
    "FinancialTransaction",
    "PaymentAllocation",
    "WriteOffRecord",
    "BalanceBucket",
    "CreditLimit",
    "CreditExposure",
  ].includes(p.target);
  const summary = p.results
    .map(
      (r) =>
        p.target +
        " " +
        r.key +
        " · " +
        r.state +
        (money ? " · amount " + r.currency + " " + r.amount.toFixed(2) : "") +
        "\n证据 " +
        (r.proof.join(" → ") || p.source + "#" + p.id),
    )
    .join("\n");
  const compared =
    p.claim != null
      ? "核对 " +
        p.claim +
        " 元，样例减去待核值 " +
        (p.delta / 100).toFixed(2) +
        " 元。\n"
      : "";
  return (
    "【样例 · " +
    p.status +
    "】" +
    summary +
    "\n起点 " +
    p.source +
    "#" +
    p.id +
    "\n" +
    route() +
    "\n" +
    compared +
    "来源 test_data · T_CN_01。有效期异常，仅供联调，不能确认当前应缴、有效性或因果关系。"
  );
}

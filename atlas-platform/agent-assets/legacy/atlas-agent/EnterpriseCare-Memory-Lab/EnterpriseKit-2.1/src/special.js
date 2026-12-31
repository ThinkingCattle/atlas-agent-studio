import { review, yuan, money } from "./policy.js";
// 二期验证器。支持单张账单、单个关联事项。禁止写入、审批和发起工单。
export function verifySpecial(x) {
  if (x.status) return x;
  const r = x.sheets[0]?.rows[0],
    p = x.db.lab?.[x.kind];
  if (
    !r ||
    !p ||
    !p.ref ||
    x.sheets[0].missing.length ||
    x.sheets[0].rows.length !== 1 ||
    r.id !== p.invoice ||
    r.version !== p.version
  )
    return review("LINK");
  const line = r.lines.find((l) => l.id === p.line);
  let message;
  try {
    switch (x.kind) {
      case "allocation": {
        if (
          !p.shares?.length ||
          new Set(p.shares.map((a) => a[0])).size !== p.shares.length ||
          p.shares.some(([id]) => !id)
        )
          return review("SHARE");
        const gap =
          money(r.total) - p.shares.reduce((s, a) => s + money(a[1]), 0n);
        if (gap !== 0n) return review("SHARE_GAP");
        message = "指定账单的分摊合计与票面相符。未判断规则是否适用。";
        break;
      }
      case "discount": {
        if (
          !line ||
          !Number.isInteger(p.bps) ||
          p.bps < 0 ||
          p.bps > 10000 ||
          !(p.from <= r.period && r.period < p.until)
        )
          return review("TERM");
        const base = money(p.base);
        if (base < 0n) return review("BASE");
        const due = (base * BigInt(10000 - p.bps) + 5000n) / 10000n;
        if (due !== money(line.amount)) return review("RATE");
        message =
          "指定条款按行四舍五入后为 " + yuan(due) + " 元，与账单行一致。";
        break;
      }
      case "payment": {
        if (
          !p.txn ||
          !p.ar ||
          p.received !== true ||
          !p.postings.length ||
          money(p.due) !== money(r.total) ||
          money(p.due) <= 0n
        )
          return review("RECEIPT");
        const seen = new Set();
        let paid = 0n;
        for (const l of p.postings) {
          if (
            !l.id ||
            seen.has(l.id) ||
            l.txn !== p.txn ||
            l.ar !== p.ar ||
            l.reversed !== false ||
            money(l.amount) <= 0n
          )
            return review("POSTING");
          seen.add(l.id);
          paid += money(l.amount);
        }
        if (
          paid > money(p.amount) ||
          money(p.open) < 0n ||
          money(p.due) - paid !== money(p.open)
        )
          return review("OPEN");
        message = "已核销 " + yuan(paid) + " 元，剩余未结 " + p.open + " 元。";
        break;
      }
      case "dispute":
        if (
          !line ||
          !/^SR-\d+$/.test(p.ticket) ||
          !["已受理", "复核中", "已关闭"].includes(p.state)
        )
          return review("CASE");
        message =
          "已有工单 " +
          p.ticket +
          "，状态为" +
          p.state +
          "。本次未提交新申请。";
        break;
      default:
        return review("KIND");
    }
  } catch {
    return review("SPECIAL_EVIDENCE");
  }
  x.labResult = { ref: p.ref, message };
  return x;
}

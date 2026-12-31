// 合成的已封账记录。只把已授权的单一企业投影写入演示包。
export function fixture(tenant = "DEMO", lab = false) {
  const months = ["2026-09", "2026-10", "2026-11"];
  const orgs = { 集团: ["A", "B"], 东区: ["A"], 西区: ["B"] };
  const records = [];
  for (const period of months) {
    const last = period === months[2];
    for (const account of orgs.集团) {
      if (period === months[0] && account === "B") continue;
      const id = "INV-" + period.replace("-", "") + "-" + account;
      const amounts =
        account === "B"
          ? ["80.00", "0.00", "0.00", "0.00"]
          : last
            ? ["120.00", "15.00", "-1.23", "2.00"]
            : ["100.00", "10.00", "0.00", "0.00"];
      records.push({
        tenant,
        period,
        account,
        id,
        version: 1,
        final: true,
        current: true,
        currency: "CNY",
        tax: "含税",
        total: account === "B" ? "80.00" : last ? "135.77" : "110.00",
        lines: amounts.map((amount, i) => ({
          id: id + "-" + i,
          kind: ["月租", "用量费", "冲正", "待归类"][i],
          amount,
        })),
      });
    }
  }
  return {
    tenant,
    asOf: "2026-12-05T12:00:00+08:00",
    snapshot: "S01",
    currency: "CNY",
    tax: "含税",
    history: Object.fromEntries(months.map((p) => [p, structuredClone(orgs)])),
    records,
    grant: {
      tenant,
      role: "finance",
      version: 7,
      orgs: Object.keys(orgs),
      accounts: ["A", "B"],
      periods: months,
      validFrom: "2020-01-01T00:00:00Z",
      expires: "2099-01-01T00:00:00Z",
      active: true,
    },
    lab: lab
      ? {
          allocation: {
            ref: "AL-01",
            invoice: "INV-202611-A",
            version: 1,
            shares: [
              ["D1", "100.00"],
              ["D2", "35.77"],
            ],
          },
          discount: {
            ref: "CT-09",
            invoice: "INV-202611-A",
            version: 1,
            line: "INV-202611-A-0",
            from: "2026-01",
            until: "2027-01",
            base: "150.00",
            bps: 2000,
          },
          payment: {
            ref: "PAY-01",
            invoice: "INV-202611-A",
            version: 1,
            txn: "TX-1",
            received: true,
            amount: "135.77",
            due: "135.77",
            open: "0.00",
            ar: "AR-9",
            postings: [
              {
                id: "PA-9",
                txn: "TX-1",
                ar: "AR-9",
                amount: "135.77",
                reversed: false,
              },
            ],
          },
          dispute: {
            ref: "DS-01",
            invoice: "INV-202611-A",
            version: 1,
            line: "INV-202611-A-2",
            ticket: "SR-007",
            state: "复核中",
          },
        }
      : null,
  };
}
export function restricted() {
  const db = fixture();
  db.grant.orgs = ["东区"];
  db.grant.accounts = ["A"];
  db.grant.role = "department";
  return db;
}

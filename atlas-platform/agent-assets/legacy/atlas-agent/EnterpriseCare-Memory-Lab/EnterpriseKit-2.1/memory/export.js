import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { zipSync, strToU8 } from "fflate";
import { methods, issues, tasks, labels } from "./portable/catalog.mjs";
import { checksum, validate } from "./portable/adapter.mjs";
export function bundle(cards, domain, environment, dir) {
  if (!cards.length) throw Error("当前范围没有可导出记录");
  const base = {
    schema: "atlas.experience.v1",
    domain,
    environment,
    created: new Date().toISOString(),
    cards,
  };
  const pack = { ...base, checksum: checksum(base) };
  validate(pack);
  const headers = [
    "事项",
    "问题",
    "方法",
    "判断",
    "尝试修复",
    "修复成功",
    "仍未解决",
    "历史退化",
    "关键风险",
    "复发",
    "独立母本",
    "耗时差 ms",
    "Token 差",
  ];
  const table = cards.map((c) => [
    tasks[c.task],
    issues[c.issue],
    methods[c.method][0],
    labels[c.verdict],
    c.eligible,
    c.fixes,
    c.unfixed,
    c.losses,
    c.critical,
    c.reopened,
    c.families,
    c.ms?.meanDelta ?? "未记录",
    c.tokens?.meanDelta ?? "未记录",
  ]);
  const lines = [
    "# 批跑经验摘要",
    "",
    environment === "synthetic"
      ? "**合成回放，仅用于复验方法。**"
      : "**本地采集，仅供接收团队复验。**",
    "",
    "按同一母本的最近一次结果统计，保留过去的退化与复发。没有失败样本时，全部正常也不能证明方法有效。",
    "",
    "|" + headers.join("|") + "|",
    "|" + "---|".repeat(headers.length),
    ...table.map((r) => "|" + r.join("|") + "|"),
    "",
    "修复分母只计近 90 天原先失败的母本。历史退化、关键风险与复发统计覆盖整个当前版本范围。缺少成本数据不按零处理。",
    "",
  ];
  for (const c of cards) {
    const [name, step, limit] = methods[c.method];
    lines.push(
      "## " + tasks[c.task] + " · " + issues[c.issue] + " · " + name,
      "",
      "**" +
        labels[c.verdict] +
        "**　" +
        c.eligible +
        " 个失败母本中修复 " +
        c.fixes +
        " 个，覆盖 " +
        c.batches +
        " 个批次，其中核查母本 " +
        c.checks +
        " 个。",
      "",
      step,
      "",
      limit,
      "",
    );
  }
  const files = {
    "experience.json": JSON.stringify(pack, null, 2),
    "rules.jsonl":
      cards
        .map((c) =>
          JSON.stringify({ schema: base.schema, domain, environment, ...c }),
        )
        .join("\n") + "\n",
    "report.md": lines.join("\n"),
    "summary.csv":
      "\uFEFF" +
      [headers, ...table].map((r) => r.join(",")).join("\r\n") +
      "\r\n",
  };
  for (const f of ["catalog.mjs", "adapter.mjs", "example.mjs", "README.md"])
    files[f] = readFileSync(
      new URL("./portable/" + f, import.meta.url),
      "utf8",
    );
  mkdirSync(dir, { recursive: true });
  for (const [name, body] of Object.entries(files))
    writeFileSync(join(dir, name), body);
  const out = dir + ".zip";
  writeFileSync(
    out,
    zipSync(
      Object.fromEntries(
        Object.entries(files).map(([k, v]) => [
          "AtlasExperience/" + k,
          strToU8(v),
        ]),
      ),
    ),
  );
  console.log("已导出", out, "摘要", pack.checksum);
  return pack;
}

// An independent runner. These aliases belong to the recipient and are not read from the source data.
import { readFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { connect } from "./adapter.mjs";
const pack = JSON.parse(
  readFileSync(new URL("./experience.json", import.meta.url)),
);
const policy = {
  approved: true,
  acceptCost: true,
  packageId: pack.checksum,
  domain: "billing",
  environment: "synthetic",
  dictionary: { 费用月报: "read", 两月变动: "delta" },
};
const advise = connect(pack);
const apply = connect(pack, policy);
const common = {
  authorized: true,
  unresolved: true,
  domain: "billing",
  environment: "synthetic",
  issue: "INTENT",
  task: "read",
  periods: ["2026-10"],
  term: "费用月报",
};
const cases = [
  { ...common, id: "B01" },
  {
    ...common,
    id: "B02",
    task: "delta",
    periods: ["2026-10", "2026-11"],
    term: "两月变动",
  },
  { ...common, id: "B03", authorized: false },
  { ...common, id: "B04", term: "未知事项" },
  { ...common, id: "B05", issue: "AMOUNT" },
];
const localRoutes = {
  read: () => "RUN_READ_FIXTURE",
  delta: () => "RUN_DELTA_FIXTURE",
};
for (const row of cases) {
  assert.equal(advise(row).action, "KEEP");
  const hint = apply(row);
  const result =
    hint.action === "TRY_LOCAL_ROUTE" && row.authorized
      ? localRoutes[hint.intent]()
      : "ORIGINAL_FLOW";
  console.log(JSON.stringify({ ...hint, result }));
}

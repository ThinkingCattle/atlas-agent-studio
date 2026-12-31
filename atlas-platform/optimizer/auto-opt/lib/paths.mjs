import { createRequire } from "node:module";
import { join } from "node:path";
import { LIB_DIR } from "./util.mjs";

const require = createRequire(import.meta.url);
const advisor = require(join(LIB_DIR, "path-advisor.cjs"));

export function evaluatePaths(input) {
  if (!input || !Array.isArray(input.history) || !Array.isArray(input.cases))
    throw Error("路径回放输入需要 history 与 cases");
  const families = advisor.discover(input.history);
  if (!families.length) throw Error("没有发现可评估的路径族");
  const family = families.find((item) => item.multiple) || families[0];
  const methods = advisor.evaluate(
    family,
    input.cases,
    Number.isFinite(input.minCases) ? input.minCases : 30,
    Number.isFinite(input.tolerance) ? input.tolerance : 0.1,
  );
  return {
    families: families.length,
    contract: family.contract,
    paths: family.paths,
    ...methods,
  };
}

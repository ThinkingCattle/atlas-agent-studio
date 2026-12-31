import { createRequire } from "node:module";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { readFileSync, readdirSync } from "node:fs";
const [studio, engine, ...zips] = process.argv.slice(2);
if (!studio || !engine || !zips.length)
  throw Error("node check-studio.mjs studio-root Atlas42-root file.zip [...]");
const { unpack } = await import(
  pathToFileURL(resolve(studio, "src/archive.js")).href
);
const { unzipSync } = createRequire(resolve(studio, "package.json"))("fflate");
const { parse, version } = createRequire(import.meta.url)("acorn");
const imports = [],
  scripts = [];
for (const f of zips) {
  const file = f.split("/").pop(),
    buf = readFileSync(f);
  try {
    const { name, agents } = unpack(buf),
      a = agents[0];
    imports.push({
      file,
      name,
      agent: a.name,
      useTools: a.useTools,
      useSkills: a.useSkills,
      workflows: a.workflows.map((x) => x.name),
      tools: a.tools.length,
    });
    for (const [p, x] of Object.entries(unzipSync(buf)))
      if (p.endsWith(".js")) check(p, Buffer.from(x).toString("utf8"), true);
  } catch (e) {
    imports.push({ file, error: e.message });
  }
}
function check(p, code, wrap = false) {
  try {
    parse(wrap ? "function body(input){\n" + code + "\n}" : code, {
      ecmaVersion: 5,
    });
    scripts.push({ p, es5: true });
  } catch (e) {
    scripts.push({ p, es5: false, firstError: e.message });
  }
}
for (const p of [
  "dist/atlas42.es5.js",
  ...readdirSync(join(engine, "src"))
    .filter((p) => p.endsWith("es5.js"))
    .map((x) => "src/" + x),
])
  check(p, readFileSync(join(engine, p), "utf8"));
console.log(
  JSON.stringify(
    { node: process.version, acorn: version, imports, scripts },
    null,
    2,
  ),
);

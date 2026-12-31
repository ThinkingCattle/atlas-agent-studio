import { artifact } from "../src/build.js";
import { writeFileSync, mkdirSync } from "node:fs";
import { strict as assert } from "node:assert";
import { pack, unpack } from "../studio/archive.js";
const { project, bytes } = artifact();
assert.deepEqual(unpack(pack(project)), project);
mkdirSync("output", { recursive: true });
writeFileSync("output/AtlasEnterprise.zip", bytes);
console.log("Atlas 导入和二次导出验证通过", bytes.length, "bytes");

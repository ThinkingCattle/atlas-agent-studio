import { readFileSync } from "node:fs";
import { unpack } from "./archive.js";
export const lab = unpack(
  readFileSync(new URL("../examples/Atlas43Lab.zip", import.meta.url)),
);

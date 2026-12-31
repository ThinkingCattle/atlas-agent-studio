import { mkdirSync, readFileSync, writeFileSync, rmSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const SRC_DIR = dirname(fileURLToPath(import.meta.url));
export const SUITE_ROOT = resolve(SRC_DIR, "..");
export const ATLAS_ROOT = resolve(SUITE_ROOT, "..", "..");
export const OPT_ROOT = join(ATLAS_ROOT, "Atlas-Optimizer-1.0", "AtlasOptimizer");
export const ENGINE_PATH = join(OPT_ROOT, "engine.mjs");
export const ZH_PATH = join(OPT_ROOT, "source", "zh.txt");
export const DEFAULT_ZIP = join(SUITE_ROOT, "..", "telecom_billing_ontology_neo4j.zip");
export const WORKSPACE = join(SUITE_ROOT, "workspace");
export const DATA_DIR = join(WORKSPACE, "data");
export const CASES_DIR = join(WORKSPACE, "cases");
export const REPORT_DIR = join(WORKSPACE, "reports");
export const EXPERIENCE_DIR = join(WORKSPACE, "experience");

export function ensureDir(path) {
  mkdirSync(path, { recursive: true });
  return path;
}

export function readText(path) {
  return readFileSync(path, "utf8");
}

export function readJson(path) {
  return JSON.parse(readText(path).replace(/^\uFEFF/, ""));
}

export function writeJson(path, value) {
  ensureDir(dirname(path));
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n", "utf8");
}

export function writeText(path, text) {
  ensureDir(dirname(path));
  writeFileSync(path, text, "utf8");
}

export function writeJsonl(path, rows) {
  writeText(path, rows.map((row) => JSON.stringify(row)).join("\n") + "\n");
}

export function sha256(value) {
  return createHash("sha256").update(value).digest("hex");
}

export function parseArgv(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      if (key.startsWith("no-")) args[key.slice(3)] = false;
      else if (i + 1 < argv.length && !argv[i + 1].startsWith("--"))
        args[key] = argv[++i];
      else args[key] = true;
    } else args._.push(token);
  }
  return args;
}

export function resetDir(path) {
  if (existsSync(path)) rmSync(path, { recursive: true, force: true });
  ensureDir(path);
}

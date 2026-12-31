import {
  readFileSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
  statSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, resolve, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

export const LIB_DIR = dirname(fileURLToPath(import.meta.url));
export const TOOL_ROOT = resolve(LIB_DIR, "..");
export const ATLAS43_ROOT = resolve(TOOL_ROOT, "..");
export const WORKSPACE = join(ATLAS43_ROOT, "workspace");
export const ASSETS_DIR = join(WORKSPACE, "assets");
export const REPORT_DIR = join(WORKSPACE, "reports");
export const EXPERIENCE_DIR = join(WORKSPACE, "experience");
export const IMPORTS_REGISTRY = join(WORKSPACE, "imports.json");
export const DEFAULT_ZIP = join(ATLAS43_ROOT, "Atlas43Lab.zip");
export const DEFAULT_LAB = join(ATLAS43_ROOT, "design-lab", "Atlas43");
export const DEFAULT_ASSET = join(ASSETS_DIR, "Atlas43Lab");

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

export function writeText(path, text) {
  ensureDir(dirname(path));
  writeFileSync(path, text, "utf8");
}

export function writeJson(path, value) {
  writeText(path, JSON.stringify(value, null, 2) + "\n");
}

export function sha256(data) {
  return createHash("sha256").update(data).digest("hex");
}

export function sha256File(path) {
  return sha256(readFileSync(path));
}

export function toPosix(path) {
  return path.split(sep).join("/");
}

export function walkFiles(root, current = root, out = []) {
  for (const name of readdirSync(current).sort()) {
    const full = join(current, name);
    const info = statSync(full);
    if (info.isDirectory()) walkFiles(root, full, out);
    else out.push(toPosix(relative(root, full)));
  }
  return out;
}

export function exists(path) {
  return existsSync(path);
}

export function parseArgv(argv) {
  const args = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      if (key.startsWith("no-")) {
        args[key.slice(3)] = false;
      } else if (i + 1 < argv.length && !argv[i + 1].startsWith("--")) {
        args[key] = argv[++i];
      } else {
        args[key] = true;
      }
    } else {
      args._.push(token);
    }
  }
  return args;
}

export function nowIso() {
  return new Date().toISOString();
}

import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual as equal } from "node:util";
import { unzipSync } from "../vendor/fflate.mjs";
import {
  ATLAS43_ROOT,
  DEFAULT_ZIP,
  DEFAULT_LAB,
  ASSETS_DIR,
  IMPORTS_REGISTRY,
  ensureDir,
  readText,
  readJson,
  writeJson,
  sha256File,
  walkFiles,
  exists,
  nowIso,
} from "./util.mjs";

const SCRIPT_PATH = /^RunScript\/[\w-]+\.js$/;

function listNames(list) {
  if (!Array.isArray(list)) throw Error("清单必须是数组");
  return list.map((item) => (typeof item === "string" ? item : item?.name));
}

function checkStepRefs(steps, toolNames, workflowNames) {
  for (const step of steps) {
    if (!step || typeof step !== "object") throw Error("工作流节点无效");
    if (step.type === "tool" && !toolNames.has(step.ref))
      throw Error("工作流引用的工具不存在 " + step.ref);
    if (step.type === "workflow" && !workflowNames.has(step.ref))
      throw Error("工作流引用的子工作流不存在 " + step.ref);
    if (step.type === "script" && typeof step.code !== "string")
      throw Error("工作流脚本缺少代码");
    for (const key of ["then", "else", "body"])
      if (Array.isArray(step[key]))
        checkStepRefs(step[key], toolNames, workflowNames);
  }
}

export function loadAsset(packageRoot) {
  const root = resolve(packageRoot);
  const pkgPath = join(root, "package.json");
  if (!existsSync(pkgPath)) throw Error("找不到 package.json: " + root);
  const pkg = readJson(pkgPath);
  if (
    !Array.isArray(pkg.agents) ||
    !pkg.agents.length ||
    new Set(pkg.agents).size !== pkg.agents.length
  )
    throw Error("非法智能体清单");

  const agents = pkg.agents.map((name) => {
    const base = join(root, "agents", name);
    const config = readJson(join(base, "AGENT", "pesesionzation.json"));
    const systemPrompt = readText(
      join(base, "AGENT", "prompt", "system-prompt.prompt"),
    );
    const hook = readText(join(base, "AGENT", name + ".ts"));
    const readList = (type) =>
      listNames(readJson(join(base, "AGENT", "used-" + type + ".json")));

    const skills = readList("skill").map((skill) => ({
      ...readJson(join(base, "SKILL", skill, skill + ".json")),
      markdown: readText(join(base, "SKILL", skill, skill, "SKILL.md")),
    }));

    const tools = readList("tools").map((tool) => {
      const raw = readJson(join(base, "TOOL", tool + ".json"));
      if (raw.name !== tool)
        throw Error("工具清单与工具定义名称不一致 " + tool);
      const { script, ...rest } = raw;
      if (!script) return rest;
      if (!SCRIPT_PATH.test(script)) throw Error("工具脚本路径非法 " + script);
      return { ...rest, code: readText(join(base, "TOOL", script)) };
    });

    const readWorkflowScript = (path) => {
      if (typeof path !== "string" || !SCRIPT_PATH.test(path))
        throw Error("工作流脚本路径非法 " + path);
      return readText(join(base, "WORKFLOW", path));
    };
    const hydrate = (steps) =>
      steps.map((step) => {
        if (step.type === "script" && step.script)
          return { type: "script", code: readWorkflowScript(step.script) };
        const next = { ...step };
        for (const key of ["then", "else", "body"])
          if (Array.isArray(step[key])) next[key] = hydrate(step[key]);
        return next;
      });

    const workflows = readList("workflow").map((flowName) => {
      const flow = readJson(
        join(base, "WORKFLOW", flowName + "-agent-flow.json"),
      );
      return { ...flow, steps: hydrate(flow.steps) };
    });

    const toolNames = new Set(tools.map((t) => t.name));
    const workflowNames = new Set(workflows.map((w) => w.name));
    for (const tool of tools) {
      if (tool.kind === "workflow" && !workflowNames.has(tool.ref))
        throw Error("工具引用的工作流不存在 " + tool.ref);
      if (tool.kind === "tool" && !toolNames.has(tool.ref))
        throw Error("工具引用的工具不存在 " + tool.ref);
      if (tool.kind === "script" && typeof tool.code !== "string")
        throw Error("脚本工具缺少代码 " + tool.name);
    }
    for (const flow of workflows)
      checkStepRefs(flow.steps, toolNames, workflowNames);
    for (const used of config.useTools || [])
      if (!toolNames.has(used)) throw Error("启用的工具不存在 " + used);
    if (systemPrompt === undefined || hook === undefined)
      throw Error("缺少系统提示词或 Hook");

    return {
      ...config,
      name,
      systemPrompt,
      hook,
      skills,
      tools,
      workflows,
    };
  });

  const files = walkFiles(root);
  return {
    name: pkg.name,
    version: pkg.version || "1.0.0",
    packageRoot: root,
    agents,
    files,
    toolsCount: agents.reduce((n, a) => n + a.tools.length, 0),
    workflowsCount: agents.reduce((n, a) => n + a.workflows.length, 0),
    skillsCount: agents.reduce((n, a) => n + a.skills.length, 0),
  };
}

function expectedZipHash() {
  const sums = join(DEFAULT_LAB, "SHA256SUMS.txt");
  if (!existsSync(sums)) return null;
  const line = readText(sums)
    .split(/\r?\n/)
    .find((row) => row.trim().endsWith("Atlas43Lab.zip"));
  return line ? line.trim().split(/\s+/)[0] : null;
}

async function roundTripViaOptimizer(zipPath) {
  const archivePath = resolve(
    ATLAS43_ROOT,
    "..",
    "Atlas-Optimizer-1.0",
    "AtlasOptimizer",
    "vendor",
    "archive.js",
  );
  if (!existsSync(archivePath))
    return { checked: false, ok: null, note: "未找到优化器归档编解码器" };
  try {
    const { pack, unpack } = await import(pathToFileURL(archivePath).href);
    const bytes = readFileSync(zipPath);
    const parsed = unpack(bytes);
    const again = unpack(pack(parsed));
    return { checked: true, ok: equal(parsed, again), note: "pack/unpack 往返一致" };
  } catch (error) {
    return {
      checked: true,
      ok: false,
      note: String(error.message || error).slice(0, 200),
    };
  }
}

function assertSafeEntry(name) {
  if (
    !name ||
    name.startsWith("/") ||
    /[\\:\0]/.test(name) ||
    name.split("/").some((part) => part === ".." || part === ".")
  )
    throw Error("ZIP 路径不安全: " + name);
}

export async function importAsset(options = {}) {
  const zipPath = resolve(options.zipPath || DEFAULT_ZIP);
  const destRoot = resolve(options.destRoot || ASSETS_DIR);
  const registryPath = resolve(options.registryPath || IMPORTS_REGISTRY);
  if (!existsSync(zipPath)) throw Error("找不到资产包 " + zipPath);
  const bytes = readFileSync(zipPath);
  const entries = unzipSync(bytes);
  const names = Object.keys(entries).filter((n) => !n.endsWith("/"));
  for (const name of names) assertSafeEntry(name);
  const pkgEntry = names.find((n) => /^(?:[^/]+\/)?package\.json$/.test(n));
  if (!pkgEntry)
    throw Error("ZIP 根目录缺少 package.json，不是 Atlas 资产归档");
  const top = pkgEntry.includes("/") ? pkgEntry.split("/")[0] : null;
  if (!top) throw Error("资产归档应包含单一顶层工程目录");
  const roots = new Set(names.map((n) => n.split("/")[0]));
  if (roots.size !== 1) throw Error("资产归档包含多个顶层目录");

  ensureDir(destRoot);
  const targetDir = join(destRoot, top);
  if (options.force && existsSync(targetDir))
    rmSync(targetDir, { recursive: true, force: true });
  for (const name of names) {
    const target = resolve(destRoot, name);
    if (!target.startsWith(destRoot + "\\") && !target.startsWith(destRoot + "/"))
      throw Error("ZIP 条目越界: " + name);
    ensureDir(dirname(target));
    writeFileSync(target, Buffer.from(entries[name]));
  }

  const asset = loadAsset(targetDir);
  const actual = sha256File(zipPath);
  const expected = options.expectedSha256 || expectedZipHash();
  const roundTrip = await roundTripViaOptimizer(zipPath);

  const registry = existsSync(registryPath)
    ? readJson(registryPath)
    : { imports: {} };
  const record = {
    package: asset.name,
    version: asset.version,
    sourceZip: zipPath,
    sha256: actual,
    sha256Expected: expected,
    hashVerified: expected
      ? expected.toLowerCase() === actual.toLowerCase()
      : null,
    importedAt: nowIso(),
    destination: targetDir,
    files: asset.files.length,
    agents: asset.agents.map((agent) => ({
      name: agent.name,
      model: agent.model,
      tools: agent.tools.map((t) => t.name),
      publicTools: agent.useTools || [],
      workflows: agent.workflows.map((w) => w.name),
      skills: agent.skills.map((s) => s.name),
      permissions: agent.permissions,
      sandbox: agent.sandbox,
      contextLimit: agent.contextLimit,
      compactAt: agent.compactAt,
    })),
    validation: {
      format: "atlas-legacy-archive/v1",
      packageJson: true,
      agents: asset.agents.length,
      tools: asset.toolsCount,
      workflows: asset.workflowsCount,
      skills: asset.skillsCount,
    },
    roundTrip,
  };
  registry.imports ||= {};
  registry.imports[asset.name] = record;
  writeJson(registryPath, registry);
  return record;
}

export function ensureImported(options = {}) {
  const registryPath = resolve(options.registryPath || IMPORTS_REGISTRY);
  const assetRoot = resolve(options.assetRoot || join(ASSETS_DIR, "Atlas43Lab"));
  if (existsSync(registryPath) && existsSync(join(assetRoot, "package.json"))) {
    const registry = readJson(registryPath);
    const record =
      registry.imports &&
      Object.values(registry.imports).find(
        (item) => resolve(item.destination) === assetRoot,
      );
    return { registry, record: record || null, assetRoot };
  }
  return { registry: null, record: null, assetRoot };
}

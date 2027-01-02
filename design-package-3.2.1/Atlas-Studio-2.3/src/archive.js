import { canvas } from "./canvas.js";
import { isDeepStrictEqual } from "node:util";
import { Unzip, UnzipInflate, strFromU8, strToU8, zipSync } from "fflate";
import { project, id } from "./schema.js";

export function pack(raw) {
  const { name, agents } = project.parse(raw);
  const files = {};
  function put(path, value) {
    files[name + "/" + path] = strToU8(
      typeof value === "string" ? value : JSON.stringify(value, null, 2),
    );
  }
  put("package.json", {
    name,
    version: "1.0.0",
    agents: agents.map((a) => a.name),
  });
  for (const { skills, tools, workflows, hook, ...config } of agents) {
    const root = "agents/" + config.name + "/";
    const save = (f, v) => put(root + f, v);
    save("berf.json", {
      name: config.name,
      icon: "resource/" + config.name + ".svg",
    });
    put(
      "resource/" + config.name + ".svg",
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 60 60"><rect width="60" height="60" rx="15" fill="#6552d8"/><text x="30" y="40" text-anchor="middle" font-size="30" fill="white">${config.name[0]}</text></svg>`,
    );
    save("AGENT/prompt/system-prompt.prompt", config.systemPrompt);
    save("AGENT/" + config.name + ".ts", hook);
    save("AGENT/pesesionzation.json", config);
    for (const [type, list] of Object.entries({
      tools,
      skill: skills,
      workflow: workflows,
    }))
      save(
        "AGENT/used-" + type + ".json",
        list.map(({ name, description }) => ({ name, description })),
      );
    for (const { markdown, ...s } of skills) {
      save(`SKILL/${s.name}/${s.name}/SKILL.md`, markdown);
      save(`SKILL/${s.name}/${s.name}.json`, s);
    }
    for (const { code, ...t } of tools) {
      const file = t.name + ".json";
      if (t.kind === "script") {
        t.script = "RunScript/" + t.name + ".js";
        save("TOOL/" + t.script, code);
      }
      save("TOOL/" + file, t);
      for (const lang of ["default", "zh-CN", "en-US"])
        save("TOOL/i18n/" + lang + "/" + file, {
          description: t.locale?.[lang] ?? t.description,
        });
    }
    for (const f of workflows) {
      let i = 0;
      function serialize(nodes) {
        return nodes.map((n) => {
          if (n.type === "script") {
            const script = `RunScript/${f.name}-${++i}.js`;
            save("WORKFLOW/" + script, n.code);
            const { code, ...rest } = n;
            return { ...rest, script };
          }
          return nested(n, serialize);
        });
      }
      const { graph, svg } = canvas(f);
      save("WORKFLOW/" + f.name + "-canvas.json", graph);
      save("WORKFLOW/" + f.name + "-canvas.svg", svg);
      save("WORKFLOW/" + f.name + "-agent-flow.json", {
        canvas: f.name + "-canvas.json",
        ...f,
        steps: serialize(f.steps),
      });
    }
  }
  if (
    Object.keys(files).length > 2000 ||
    Object.values(files).reduce((sum, bytes) => sum + bytes.length, 0) >
      12 * 1024 * 1024
  )
    throw Error("归档超过 2000 个文件或 12 MiB");
  return Buffer.from(zipSync(files, { level: 6 }));
}
function nested(n, fn) {
  const node = { ...n };
  for (const k of ["then", "else", "body"]) if (k in n) node[k] = fn(n[k]);
  return node;
}
function decode(bytes) {
  const files = new Map();
  let size = 0,
    count = 0;
  const unzip = new Unzip((file) => {
    const path = file.name;
    if (
      ++count > 2000 ||
      path.length > 300 ||
      path.startsWith("/") ||
      /[\\:\0]/.test(path) ||
      path.split("/").some((v) => v === ".." || v === ".") ||
      files.has(path)
    )
      throw Error("不安全或重复的 ZIP 路径");
    if (path.endsWith("/")) return;
    if (
      /\.(py[cw]?|sh|exe|ts[x]?)$/i.test(path) &&
      !/^([^/]+\/)?(agents|智能体归档目录)\/[^/]+\/AGENT\/[^/]+\.ts$/.test(path)
    )
      throw Error("仅 Hook 支持 TS，其他脚本只支持 JS");
    let chunks = [];
    files.set(path, null);
    file.ondata = (err, data, final) => {
      if (err) throw err;
      size += data.length;
      if (size > 12 * 1024 * 1024) throw Error("解压后不得超过 12 MiB");
      chunks.push(data);
      if (final) files.set(path, strFromU8(Buffer.concat(chunks)));
    };
    file.start();
  });
  unzip.register(UnzipInflate);
  for (let i = 0; i < bytes.length; i += 2048)
    unzip.push(bytes.subarray(i, i + 2048), i + 2048 >= bytes.length);
  if ([...files.values()].includes(null)) throw Error("ZIP 文件不完整");
  return files;
}
export function unpack(bytes) {
  const files = decode(bytes);
  const manifest = [...files.keys()].find((k) =>
    /^([^/]+\/)?package\.json$/.test(k),
  );
  if (!manifest) throw Error("找不到 package.json");
  const root = manifest.slice(0, -12);
  function read(path) {
    const result = files.get(root + path);
    if (result === undefined) throw Error("缺少文件 " + path);
    return result;
  }
  const { name, agents } = JSON.parse(read("package.json"));
  if (
    !Array.isArray(agents) ||
    !agents.length ||
    agents.length > 100 ||
    new Set(agents).size !== agents.length
  )
    throw Error("非法智能体清单");
  const dir = files.has(
    root + "agents/" + agents[0] + "/AGENT/pesesionzation.json",
  )
    ? "agents/"
    : "智能体归档目录/";
  return project.parse({
    name,
    agents: agents.map((key) => {
      const prefix = dir + id.parse(key) + "/";
      const text = (p) => read(prefix + p),
        json = (p) => JSON.parse(text(p));
      const list = (type) => {
        const names = json("AGENT/used-" + type + ".json").map((v) =>
          id.parse(v.name ?? v),
        );
        if (names.length > 100 || new Set(names).size !== names.length)
          throw Error("资产清单重复或数量超过限制");
        return names;
      };
      const js = (dir, path) => {
        if (typeof path !== "string" || !/^RunScript\/[\w-]+\.js$/.test(path))
          throw Error("脚本仅支持 RunScript 下的 .js 文件");
        return text(dir + "/" + path);
      };
      function hydrate(nodes) {
        return nodes.map((n) => {
          if (n.type === "script" && n.script) {
            const { script, ...rest } = n;
            return { ...rest, code: js("WORKFLOW", script) };
          }
          return nested(n, hydrate);
        });
      }
      return {
        ...json("AGENT/pesesionzation.json"),
        name: key,
        systemPrompt: text("AGENT/prompt/system-prompt.prompt"),
        hook: text("AGENT/" + key + ".ts"),
        skills: list("skill").map((s) => ({
          ...json(`SKILL/${s}/${s}.json`),
          markdown: text(`SKILL/${s}/${s}/SKILL.md`),
        })),
        tools: list("tools").map((t) => {
          const { script, ...tool } = json("TOOL/" + t + ".json");
          if (tool.name !== t) throw Error("工具清单与名称不一致");
          for (const [locale, alias] of [
            ["zh-CN", "zh-ZN"],
            ["en-US", "eg-EN"],
          ]) {
            const lang = [locale, alias].find((l) =>
              files.has(root + prefix + "TOOL/i18n/" + l + "/" + t + ".json"),
            );
            if (!lang) continue;
            const label = json(
              "TOOL/i18n/" + lang + "/" + t + ".json",
            ).description;
            if (label !== tool.description || tool.locale?.[locale])
              tool.locale = { ...tool.locale, [locale]: label };
          }
          return script ? { ...tool, code: js("TOOL", script) } : tool;
        }),
        workflows: list("workflow").map((f) => {
          const { canvas: mirror, ...flow } = json(
            "WORKFLOW/" + f + "-agent-flow.json",
          );
          if (mirror !== undefined) {
            if (
              mirror !== f + "-canvas.json" ||
              !isDeepStrictEqual(json("WORKFLOW/" + mirror), canvas(flow).graph)
            )
              throw Error("画布镜像与工作流不一致 " + f);
          }
          return { ...flow, steps: hydrate(flow.steps) };
        }),
      };
    }),
  });
}

import { buildGraph, WIDTH, HEIGHT } from "../web/graph.js";
const titles = {
  start: "开始",
  script: "JS 脚本",
  tool: "平台工具",
  workflow: "子流程",
  loop: "循环",
  branch: "分支",
  business: "授权读取",
  llm: "大模型",
  end: "结束",
  join: "分支汇合",
  repeat: "循环结束",
  slot: "空路径",
  checkpoint: "轨迹标记",
  assert: "结果断言",
  parallel: "并行工具",
  knowledge: "知识检索",
  save: "暂存",
  load: "读取暂存",
};
const escape = (s) =>
  String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;");
export function canvas(flow) {
  const rendered = buildGraph(flow);
  const nodes = rendered.nodes.map(({ id, data, position }) => {
    const s = data.path ? data.step : null;
    const input = s?.inputs
      ? JSON.stringify(s.inputs)
      : s?.inputPath || (id === "end" ? flow.outputPath : null);
    return {
      id,
      kind: data.type,
      ...position,
      ...(s?.nodeId ? { result: s.nodeId } : {}),
      ...(s?.ref ? { ref: s.ref } : {}),
      ...(input ? { input } : {}),
    };
  });
  const edges = rendered.edges.map(
    ({ source, sourceHandle, target, targetHandle }) => ({
      source,
      sourceHandle,
      target,
      targetHandle,
    }),
  );
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const left = Math.min(...nodes.map((n) => n.x)) - 45,
    top = Math.min(...nodes.map((n) => n.y)) - 105;
  const w = Math.max(...nodes.map((n) => n.x)) - left + WIDTH + 45,
    h = Math.max(...nodes.map((n) => n.y)) - top + HEIGHT + 105;
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${left} ${top} ${w} ${h}" font-family="Microsoft YaHei,sans-serif"><defs><marker id="arrow" markerWidth="8" markerHeight="8" refX="7" refY="3" orient="auto"><path d="M0 0 L7 3 L0 6Z" fill="#517384"/></marker></defs><rect x="${left}" y="${top}" width="${w}" height="${h}" fill="#f4f7fa"/><text x="${left + 40}" y="${top + 40}" font-size="21" fill="#153044">Atlas / ${escape(flow.name)}</text>` +
    edges
      .map((e) => {
        const a = byId.get(e.source),
          b = byId.get(e.target),
          x = a.x + WIDTH,
          y = a.y + HEIGHT / 2,
          z = b.y + HEIGHT / 2,
          mid = (x + b.x) / 2,
          back = e.sourceHandle === "back";
        const level =
          Math.max(
            ...nodes.filter((n) => n.id.startsWith(b.id + ".")).map((n) => n.y),
            a.y,
            b.y,
          ) +
          HEIGHT +
          35;
        const d = back
          ? `M${a.x + 100} ${a.y + HEIGHT} V${level} H${b.x + 100} V${b.y + HEIGHT}`
          : `M${x} ${y} C${mid} ${y} ${mid} ${z} ${b.x} ${z}`;
        const label =
          { then: "是", else: "否", body: "循环体" }[e.sourceHandle] || "";
        return `<path d="${d}" fill="none" stroke="#517384" stroke-width="1.8" marker-end="url(#arrow)" ${back ? 'stroke-dasharray="5 4"' : ""}/><text x="${x + 8}" y="${y + (e.sourceHandle === "else" ? 22 : -10)}" fill="#436577" font-size="13">${label}</text>`;
      })
      .join("") +
    nodes
      .map((n) => {
        const color =
          {
            start: "#026956",
            end: "#026956",
            branch: "#b34658",
            loop: "#007e97",
            llm: "#7045a3",
          }[n.kind] || "#214e80";
        const short = (v) => escape(v.length > 25 ? v.slice(0, 24) + "…" : v);
        return `<g transform="translate(${n.x},${n.y})"><rect width="${WIDTH}" height="${HEIGHT}" rx="12" fill="white" stroke="#bdccd9"/><rect width="6" height="${HEIGHT}" rx="3" fill="${color}"/><text x="16" y="29" fill="${color}" font-size="17" font-weight="bold">${titles[n.kind] || escape(n.kind)}</text><text x="16" y="55" fill="#20394c" font-size="13">${short(n.result ? "$" + n.result : n.id)}</text><text x="16" y="83" font-size="12" fill="#465c6c">${short(n.input || n.ref || "")}</text></g>`;
      })
      .join("") +
    "</svg>";
  return { graph: { schema: "atlas.canvas.v1", nodes, edges }, svg };
}

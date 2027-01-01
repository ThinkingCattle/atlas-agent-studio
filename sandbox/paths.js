// A deliberately small path language. No expressions, function calls or inherited fields.
const unsafe = new Set(["constructor", "prototype", "__proto__"]);
export function parts(path) {
  if (
    typeof path !== "string" ||
    path.length > 192 ||
    !/^\$[a-zA-Z][\w-]{0,47}(?:\.(?:[a-zA-Z][\w-]{0,47}|0|[1-9]\d{0,5})){0,12}$/.test(
      path,
    )
  )
    throw Error("无效的结果路径 " + String(path).slice(0, 192));
  const fields = path.slice(1).split(".");
  if (fields.some((x) => unsafe.has(x))) throw Error("禁止访问原型");
  return fields;
}
export function lookupPath(outputs, path) {
  const [name, ...fields] = parts(path);
  if (!outputs.has(name)) throw Error("结果尚未产生 " + name);
  let v = outputs.get(name);
  for (const key of fields) {
    if (v === null || typeof v !== "object" || !Object.hasOwn(v, key))
      throw Error("结果路径不存在 " + path);
    v = v[key];
  }
  return structuredClone(v);
}
export function checkPaths(flow) {
  const names = new Set(["start", "end"]);
  function walk(steps, visible) {
    for (const n of steps) {
      if (n.nodeId && names.has(n.nodeId))
        throw Error("节点标识重复或被保留 " + n.nodeId);
      if (n.nodeId) names.add(n.nodeId);
      if (n.inputPath && n.inputs) throw Error("请选择单个路径或多字段映射");
      for (const ref of [
        ...(n.inputPath ? [n.inputPath] : []),
        ...Object.values(n.inputs || {}),
      ]) {
        if (!visible.has(parts(ref)[0]))
          throw Error("只能引用同一流程中已执行的上游节点 " + ref);
      }
      for (const key of ["body", "then", "else"])
        if (n[key]) walk(n[key], new Set(visible));
      if (n.nodeId) visible.add(n.nodeId);
    }
    return visible;
  }
  const visible = walk(flow.steps, new Set(["start"]));
  if (flow.outputPath && !visible.has(parts(flow.outputPath)[0]))
    throw Error("结束节点引用的结果不可用");
}

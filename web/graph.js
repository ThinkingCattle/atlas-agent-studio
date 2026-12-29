// The execution tree is authoritative. Each editable edge identifies one
// insertion point in a concrete steps, then, else or body array.
export const WIDTH = 208,
  HEIGHT = 106;
const DX = 292,
  DY = 202;
export const getAt = (flow, path) =>
  path.split(".").reduce((v, k) => v[k], flow);
export function makeStep(type) {
  return {
    type,
    ...({
      script: { code: "return input;" },
      branch: { condition: "return Boolean(input);", then: [], else: [] },
      loop: { times: 2, body: [] },
      business: {},
      parallel: { refs: [] },
      assert: { condition: "return input != null;", reason: "结果为空" },
      save: { key: "source" },
      load: { key: "source" },
      checkpoint: { key: "verified" },
      llm: { prompt: "请总结用户的输入" },
    }[type] ?? { ref: "" }),
  };
}

export function buildGraph(flow) {
  const nodes = [],
    edges = [];
  const heights = new Map();
  function measure(steps) {
    let height = 1;
    for (const step of steps) {
      if (step.type === "branch")
        height = Math.max(height, measure(step.then) + measure(step.else));
      if (step.type === "loop")
        height = Math.max(height, measure(step.body) + 0.6);
    }
    heights.set(steps, height);
    return height;
  }
  measure(flow.steps);
  function node(id, type, x, y, step = null, more = {}) {
    const offset = flow.layout?.[id];
    const position = {
      x: x * DX + (offset?.x ?? 0),
      y: y * DY + (offset?.y ?? 0),
    };
    nodes.push({
      id,
      type: "card",
      position,
      width: WIDTH,
      height: HEIGHT,
      data: { type, step, ...more },
      draggable: type !== "slot",
    });
    return id;
  }
  function link(from, to, slot, targetHandle = "in") {
    const [source, sourceHandle] = from;
    edges.push({
      id: source + ":" + sourceHandle,
      source,
      sourceHandle,
      target: to,
      targetHandle,
      type: "wire",
      data: { slot },
    });
  }
  function series(steps, path, x, y, from) {
    for (const [i, step] of steps.entries()) {
      const id = path + "." + i;
      node(id, step.type, x++, y, step, { path, index: i });
      link(from, id, { path, index: i });
      from = [id, "out"];
      const lane = (key, center) => {
        const sub = step[key],
          route = id + "." + key;
        if (sub.length) return series(sub, route, x, center, [id, key]);
        const slot = { path: route, index: 0 };
        const empty = node(route + ".slot", "slot", x, center, null, {
          slot,
          key,
        });
        link([id, key], empty, slot);
        return { x: x + 1, from: [empty, "out"], slot: null };
      };
      if (step.type === "branch") {
        const yes = lane("then", y - heights.get(step.else) / 2);
        const no = lane("else", y + heights.get(step.then) / 2);
        x = Math.max(yes.x, no.x);
        const end = node(id + ".join", "join", x++, y, step, { owner: id });
        link(yes.from, end, yes.slot, "yes");
        link(no.from, end, no.slot, "no");
        from = [end, "out"];
      }
      if (step.type === "loop") {
        const body = lane("body", y - 0.3);
        x = body.x;
        const end = node(id + ".join", "repeat", x++, y, step, { owner: id });
        link(body.from, end, body.slot);
        link([end, "back"], id, null, "back");
        from = [end, "out"];
      }
    }
    return { x, from, slot: { path, index: steps.length } };
  }
  const start = node("start", "start", 0, 0);
  const result = series(flow.steps, "steps", 1, 0, [start, "out"]);
  link(result.from, node("end", "end", result.x, 0), result.slot);
  return { nodes, edges };
}

export function editTree(flow, action) {
  const next = structuredClone(flow);
  const graph = buildGraph(next);
  const before = graph.nodes;
  const stepNode = (id) => before.find((n) => n.id === id && n.data.path);
  const moved = stepNode(action.target);
  const slot = action.slot;
  let selection;
  if (action.type === "connect") {
    if (!moved) throw Error("请连接到业务节点的左侧端口");
    const edge = graph.edges.find(
      (e) =>
        e.source === action.source && e.sourceHandle === action.sourceHandle,
    );
    if (
      !edge?.data.slot ||
      action.source === moved.id ||
      edge.data.slot.path.startsWith(moved.id + ".") ||
      action.source.startsWith(moved.id + ".")
    )
      throw Error("不能将节点接入自身或自己的子流程");
    if (edge.target === moved.id) return { flow, selected: moved.id };
    const { path, index } = edge.data.slot;
    const destination = getAt(next, path);
    const original = getAt(next, moved.data.path);
    original.splice(moved.data.index, 1);
    destination.splice(
      index - Number(original === destination && moved.data.index < index),
      0,
      moved.data.step,
    );
    selection = moved.data.step;
  } else if (action.type === "insert") {
    selection = makeStep(action.kind);
    getAt(next, slot.path).splice(slot.index, 0, selection);
  } else if (action.type === "delete") {
    if (!moved) throw Error("此节点由工作流自动生成");
    getAt(next, moved.data.path).splice(moved.data.index, 1);
  }
  // Paths may shift after splicing. Carry offsets with the step object, not its old index.
  const oldIds = new Map(
    before.filter((n) => n.data.path).map((n) => [n.data.step, n.id]),
  );
  delete next.layout;
  const after = buildGraph(next).nodes;
  const layout = {};
  for (const n of after) {
    const previous = n.data.step
      ? oldIds.get(n.data.step) + (n.data.owner ? ".join" : "")
      : n.id;
    if (flow.layout?.[previous] && n.data.type !== "slot")
      layout[n.id] = flow.layout[previous];
  }
  if (Object.keys(layout).length) next.layout = layout;
  const selected =
    selection &&
    after.find((n) => n.data.path && n.data.step === selection)?.id;
  return { flow: next, selected };
}

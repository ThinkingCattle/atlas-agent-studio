import React, { useState, useEffect, useRef, useMemo } from "react";
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  Handle,
  BaseEdge,
  EdgeLabelRenderer,
  Position,
  MiniMap,
  MarkerType,
  getBezierPath,
  getSmoothStepPath,
  useReactFlow,
  useViewport,
  useUpdateNodeInternals,
} from "@xyflow/react";
import {
  Plus,
  Minus,
  Play,
  Flag,
  Code2,
  Database,
  Blocks,
  Workflow,
  BrainCircuit,
  Split,
  Repeat,
  Merge,
  Move,
  Trash2,
  ChevronDown,
  Scan,
  LayoutDashboard,
  Undo2,
  Redo2,
  Pencil,
  X,
  Expand,
  Shrink,
  GripVertical,
  Check,
} from "lucide-react";
import { buildGraph, editTree, getAt, WIDTH, HEIGHT } from "./graph";
import "@xyflow/react/dist/style.css";
import "./workflows.css";

const kinds = {
  start: ["开始", Play, "#3577ef", "接收工具输入"],
  script: ["JS 脚本", Code2, "#526ce6", "处理输入数据"],
  knowledge: ["知识检索", Database, "#0aa184", "查询向量知识库"],
  tool: ["平台工具", Blocks, "#ef8b31", "调用已有工具"],
  workflow: ["子工作流", Workflow, "#3381df", "复用其他工作流"],
  llm: ["大模型 LLM", BrainCircuit, "#8857df", "使用智能体模型"],
  branch: ["条件分支", Split, "#db648e", "按条件选择路径"],
  loop: ["循环", Repeat, "#0c9bb3", "重复执行循环体"],
  business: [
    "受控读取",
    Database,
    "#2b6e95",
    "按宿主的只读授权读取一次已核验结果，不接受动态地址或查询语句",
  ],
  parallel: [
    "并行工具",
    Split,
    "#3782c1",
    "同一输入调用 2 至 4 个工具，按工具名合并结果",
  ],
  assert: ["结果断言", Check, "#168474", "仅返回 true 时继续，否则结束本轮"],
  save: ["暂存结果", Database, "#177b81", "将当前输入复制到本工作流的临时变量"],
  load: ["读取暂存", Database, "#177b81", "将变量值作为本节点的输出"],
  checkpoint: ["轨迹标记", Flag, "#c37737", "只将标记名写入执行轨迹"],
  join: ["合并分支", Merge, "#db648e", "传递选中分支的结果"],
  repeat: ["循环结束", Repeat, "#0c9bb3", "返回最后一轮结果"],
  end: ["结束", Flag, "#7955d9", "返回工作流结果"],
};
const choices = [
  "script",
  "knowledge",
  "tool",
  "workflow",
  "llm",
  "branch",
  "loop",
  "business",
  "parallel",
  "assert",
  "save",
  "load",
  "checkpoint",
];
const refNames = { tool: "工具", workflow: "工作流", knowledge: "知识库" };
function SymbolIcon({ type }) {
  const [, Icon, color] = kinds[type];
  return (
    <span className="wf-symbol" style={{ background: color }}>
      <Icon />
    </span>
  );
}
function summary(type, s) {
  if (type === "script") return s.code.trim() || "编辑脚本";
  if (type === "parallel") return s.refs.join(" + ") || "选择并行工具";
  if (type === "assert") return s.reason;
  if (s?.key) return s.key;
  if (type === "branch") return "条件成立 / 不成立";
  if (type === "loop") return "重复执行 " + s.times + " 次";
  if (type === "llm") return s.prompt || "填写系统指令";
  if (refNames[type]) return s.ref || "请选择" + refNames[type];
  return kinds[type][3];
}
function Card({ id, data }) {
  const { type, step, slot, insert, active } = data;
  const sync = useUpdateNodeInternals();
  useEffect(() => {
    sync(id);
  }, [id, type, sync]);
  const target = (key = "in", top = "50%") => (
    <Handle
      type="target"
      position={Position.Left}
      id={key}
      style={{ top }}
      isConnectable={!!data.path}
    />
  );
  const source = (key = "out", top = "50%") => (
    <Handle type="source" position={Position.Right} id={key} style={{ top }} />
  );
  if (type === "slot")
    return (
      <div className="wf-slot">
        {target()}
        <button className="nodrag" onClick={() => insert(slot)}>
          <Plus />
          {{ then: "条件成立", else: "条件不成立", body: "循环体" }[data.key]}
        </button>
        {source()}
      </div>
    );
  const [label, , color] = kinds[type];
  return (
    <div
      data-kind={type}
      className={"wf-node " + (active ? "wf-active" : "")}
      style={{ "--tint": color }}
    >
      {type === "join" ? (
        <>
          {target("yes", "33%")}
          {target("no", "67%")}
        </>
      ) : (
        type !== "start" && target()
      )}
      <div className="wf-node-title">
        <SymbolIcon type={type} />
        <strong>{label}</strong>
        <GripVertical className="wf-grip" />
      </div>
      {type === "branch" ? (
        <div className="wf-routes">
          <span>成立</span>
          <span>不成立</span>
        </div>
      ) : (
        <div className={"wf-desc " + (type === "script" ? "wf-mono" : "")}>
          {summary(type, step)}
        </div>
      )}
      {type === "branch" ? (
        <>
          {source("then", "61%")}
          {source("else", "84%")}
        </>
      ) : (
        type !== "end" && source(type === "loop" ? "body" : "out")
      )}
      {type === "repeat" && (
        <Handle
          type="source"
          position={Position.Bottom}
          id="back"
          isConnectable={false}
        />
      )}
      {type === "loop" && (
        <Handle
          type="target"
          position={Position.Bottom}
          id="back"
          isConnectable={false}
        />
      )}
    </div>
  );
}
function Wire(props) {
  const { data, markerEnd, sourceHandleId } = props;
  const back = sourceHandleId === "back";
  const [path, x, y] = back
    ? getSmoothStepPath({ ...props, offset: 54, borderRadius: 14 })
    : getBezierPath({ ...props, curvature: 0.34 });
  return (
    <>
      <BaseEdge
        path={path}
        markerEnd={markerEnd}
        style={{
          stroke: back ? "#12a2ae" : data.active ? "#7962e7" : "#a7afc6",
          strokeDasharray: back ? "6 4" : "none",
          strokeWidth: 2,
        }}
      />
      <EdgeLabelRenderer>
        {(back || (data.slot && !props.target.endsWith(".slot"))) && (
          <div
            className="wf-edge-label nodrag nopan"
            style={{
              transform: `translate(-50%, -50%) translate(${x}px, ${y}px)`,
            }}
          >
            {back ? (
              <span>下一轮</span>
            ) : (
              <button
                title="在连线上插入节点"
                aria-label="插入节点"
                onClick={() => data.insert(data.slot)}
              >
                <Plus />
              </button>
            )}
          </div>
        )}
      </EdgeLabelRenderer>
    </>
  );
}
const nodeTypes = { card: Card },
  edgeTypes = { wire: Wire };
const labelFor = (key) =>
  ({ then: "条件成立", else: "条件不成立", body: "循环体" })[key];
function Inspector({ node, flow, agent, update, drop, insert, close }) {
  const { type, step, path, index } = node.data;
  const field = (key, title, kind = "code") => (
    <label>
      {title}
      {kind === "number" ? (
        <input
          type="number"
          min={1}
          max={100}
          value={step[key]}
          onChange={(e) => update(key, Number(e.target.value))}
        />
      ) : (
        <textarea
          className={kind}
          rows={9}
          spellCheck={false}
          value={step[key]}
          onChange={(e) => update(key, e.target.value)}
        />
      )}
    </label>
  );
  const refs = {
    tool: agent.tools.map((t) => t.name),
    workflow: agent.workflows
      .filter((f) => f.name !== flow.name)
      .map((f) => f.name),
    knowledge: agent.knowledge,
  };
  return (
    <div className="wf-inspector">
      <header>
        <div className="row">
          <SymbolIcon type={type} />
          <h3>{kinds[type][0]}</h3>
        </div>
        <button className="icon" title="关闭配置" onClick={close}>
          <X />
        </button>
      </header>
      <div className="wf-form">
        <small>
          {kinds[type][3]}。
          {type === "script"
            ? "使用 input 接收上一步结果，通过 return 返回值。"
            : type === "branch"
              ? "返回真值时走成立路径，否则走不成立路径。"
              : type === "loop"
                ? "每轮接收上一轮的输出，index 从 0 开始。"
                : ""}
        </small>
        <label>
          节点标识
          <input
            value={step.nodeId || ""}
            placeholder="例如 receipt"
            onChange={(e) => update("nodeId", e.target.value)}
          />
        </label>
        {!step.inputs && (
          <label>
            输入路径
            <input
              placeholder="$start.query 或 $receipt.items.0"
              value={step.inputPath || ""}
              onChange={(e) => update("inputPath", e.target.value)}
            />
          </label>
        )}
        {!step.inputPath && (
          <label>
            多字段路径映射
            <textarea
              key={node.id}
              rows={3}
              placeholder={'{"q":"$start.query","data":"$receipt"}'}
              defaultValue={
                step.inputs ? JSON.stringify(step.inputs, null, 2) : ""
              }
              onChange={(e) => e.target.setCustomValidity("")}
              onBlur={(e) => {
                try {
                  const v = e.target.value.trim();
                  update("inputs", v ? JSON.parse(v) : undefined);
                } catch {
                  e.target.setCustomValidity("请填写有效的路径映射 JSON");
                  e.target.reportValidity();
                }
              }}
            />
          </label>
        )}
        <small>
          留空时沿用上一步结果。分支与循环完成后，使用它们自身的标识引用最终结果。
        </small>
        {type === "script" && field("code", "JavaScript")}
        {type === "branch" && field("condition", "分支条件 · JavaScript")}
        {type === "loop" && field("times", "循环次数（1–100）", "number")}
        {type === "parallel" &&
          refs.tool.map((v) => (
            <label key={v}>
              <input
                type="checkbox"
                checked={step.refs.includes(v)}
                onChange={(e) =>
                  update(
                    "refs",
                    e.target.checked
                      ? [...step.refs, v]
                      : step.refs.filter((t) => t !== v),
                  )
                }
              />{" "}
              {v}
            </label>
          ))}
        {type === "assert" && (
          <>
            {field("condition", "条件 · JavaScript")}
            <label>
              失败原因
              <input
                value={step.reason}
                onChange={(e) => update("reason", e.target.value)}
              />
            </label>
          </>
        )}
        {["save", "load", "checkpoint"].includes(type) && (
          <label>
            标识符
            <input
              value={step.key}
              onChange={(e) => update("key", e.target.value)}
            />
          </label>
        )}
        {type === "llm" && field("prompt", "系统指令", "area")}
        {refs[type] && (
          <label>
            选择{refNames[type]}
            <select
              value={step.ref}
              onChange={(e) => update("ref", e.target.value)}
            >
              <option disabled value="">
                请选择
              </option>
              {refs[type].map((v) => (
                <option key={v}>{v}</option>
              ))}
            </select>
            {!refs[type].length && (
              <small>
                {type === "knowledge"
                  ? "请先在智能体设计中关联知识库。"
                  : "请先创建可引用的" + refNames[type] + "。"}
              </small>
            )}
          </label>
        )}
        {["then", "else", "body"].map(
          (k) =>
            step[k] && (
              <button
                key={k}
                onClick={() =>
                  insert({ path: node.id + "." + k, index: step[k].length })
                }
              >
                <Plus />
                在「{labelFor(k)}」中添加
              </button>
            ),
        )}
        <div className="wf-inline">
          <button onClick={() => insert({ path, index })}>
            <Plus />
            前插节点
          </button>
          <button onClick={() => insert({ path, index: index + 1 })}>
            <Plus />
            后插节点
          </button>
        </div>
      </div>
      <footer>
        <button className="wf-delete" onClick={drop}>
          <Trash2 />
          删除节点
        </button>
        <button className="primary" onClick={close}>
          <Check />
          完成
        </button>
      </footer>
    </div>
  );
}
function ZoomBar({ fit }) {
  const { zoom } = useViewport();
  const { zoomIn, zoomOut, zoomTo } = useReactFlow();
  return (
    <div className="wf-zoom wf-floating">
      <button className="icon" title="缩小" onClick={() => zoomOut()}>
        <Minus />
      </button>
      <button className="icon" title="恢复 100%" onClick={() => zoomTo(1)}>
        {Math.round(100 * zoom)}%
      </button>
      <button className="icon" title="放大" onClick={() => zoomIn()}>
        <Plus />
      </button>
      <i />
      <button className="icon" title="适应画布" onClick={fit}>
        <Scan />
      </button>
    </div>
  );
}
function Board({ agent, flow, change, toast, save }) {
  const api = useReactFlow();
  const stage = useRef(null);
  const [selected, select] = useState(null),
    [slot, show] = useState(null);
  const [drag, setDrag] = useState(null);
  const history = useRef({ undo: [], redo: [] });
  const [version, refresh] = useState(0);
  const graph = useMemo(() => buildGraph(flow), [flow]);
  const current = graph.nodes.find((n) => n.id === selected && n.data.path);
  const fit = () =>
    api.fitView({
      padding: 0.075,
      maxZoom: 1.12,
      minZoom: 0.12,
      duration: 150,
    });
  // Keep editing legible on narrow canvases. The Fit control always shows the whole graph.
  const focus = useRef(null);
  useEffect(() => {
    const pane = stage.current;
    let frame;
    function center() {
      const w = pane.clientWidth,
        h = pane.clientHeight;
      if (!w || !h) return;
      const nodes = api.getNodes();
      if (!nodes.length) return;
      const bounds = api.getNodesBounds(nodes);
      const whole = Math.min(
        (w - 50) / bounds.width,
        (h - 150) / bounds.height,
      );
      if (whole > 0.67 && !selected) {
        fit();
        return;
      }
      const n =
        nodes.find((n) => n.id === (selected || focus.current)) ?? nodes[0];
      const zoom = selected ? 0.94 : 0.8;
      const x =
        n.id === "start"
          ? 32 - n.position.x * zoom
          : w / 2 - (n.position.x + WIDTH / 2) * zoom;
      const y = h / 2 - (n.position.y + HEIGHT / 2) * zoom;
      api.setViewport({ x, y, zoom }, { duration: 140 });
    }
    const ob = new ResizeObserver(() => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(center);
    });
    ob.observe(pane);
    return () => {
      cancelAnimationFrame(frame);
      ob.disconnect();
    };
  }, [version, selected]);
  function replace(next, remember = true) {
    if (remember) {
      const h = history.current;
      h.undo.push(flow);
      if (h.undo.length > 50) h.undo.shift();
      h.redo = [];
    }
    agent.workflows[agent.workflows.indexOf(flow)] = next;
    change();
  }
  function travel(from, to) {
    const h = history.current;
    if (!h[from].length) return;
    h[to].push(flow);
    replace(h[from].pop(), false);
    select(null);
    show(null);
    refresh((x) => x + 1);
  }
  function edit(action) {
    try {
      const { flow: next, selected } = editTree(flow, action);
      if (next !== flow) replace(next);
      focus.current = selected;
      select(selected);
      show(null);
      refresh((x) => x + 1);
    } catch (e) {
      toast(e.message);
    }
  }
  function drop() {
    if (!current) return;
    const s = current.data.step;
    if (
      [s.then, s.else, s.body].some((v) => v?.length) &&
      !confirm("同时删除该节点中的所有子节点？")
    )
      return;
    edit({ type: "delete", target: selected });
  }
  function update(k, value) {
    const next = structuredClone(flow);
    if (value === undefined || (["nodeId", "inputPath"].includes(k) && !value))
      delete getAt(next, selected)[k];
    else getAt(next, selected)[k] = value;
    replace(next);
  }
  function auto() {
    focus.current = null;
    select(null);
    show(null);
    if (flow.layout) {
      const next = { ...flow };
      delete next.layout;
      replace(next);
    }
    refresh((x) => x + 1);
  }
  function insert(at) {
    show(at);
  }
  function add(kind) {
    const at =
      slot ??
      (current
        ? { path: current.data.path, index: current.data.index + 1 }
        : { path: "steps", index: flow.steps.length });
    edit({ type: "insert", slot: at, kind });
  }
  function onDrop(e) {
    const kind = e.dataTransfer.getData("application/atlas-node");
    if (!choices.includes(kind)) return;
    e.preventDefault();
    const pos = api.screenToFlowPosition({ x: e.clientX, y: e.clientY });
    // Choose the closest insertion point, including empty lanes.
    const byId = new Map(graph.nodes.map((n) => [n.id, n.position]));
    let distance = Infinity,
      nearest;
    for (const edge of graph.edges) {
      if (!edge.data.slot) continue;
      const a = byId.get(edge.source),
        b = byId.get(edge.target);
      const center = edge.target.endsWith(".slot")
        ? b
        : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const d = Math.hypot(
        center.x + WIDTH / 2 - pos.x,
        center.y + HEIGHT / 2 - pos.y,
      );
      if (d < distance) {
        nearest = edge.data.slot;
        distance = d;
      }
    }
    edit({ type: "insert", kind, slot: nearest });
  }
  function finishDrag(_, node) {
    setDrag(null);
    const origin = graph.nodes.find((n) => n.id === node.id);
    const point = flow.layout?.[node.id] ?? { x: 0, y: 0 };
    const x = Math.round(point.x + node.position.x - origin.position.x);
    const y = Math.round(point.y + node.position.y - origin.position.y);
    if (x !== point.x || y !== point.y)
      replace({ ...flow, layout: { ...flow.layout, [node.id]: { x, y } } });
  }
  function close() {
    show(null);
    select(null);
  }
  useEffect(() => {
    function handle(e) {
      if (document.querySelector(".overlay")) return;
      if (e.key === "Escape") {
        slot ? show(null) : close();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        save();
        return;
      }
      if (e.target.closest("input,textarea,select,[contenteditable]")) return;
      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        drop();
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        e.shiftKey ? travel("redo", "undo") : travel("undo", "redo");
      }
    }
    window.addEventListener("keydown", handle);
    return () => window.removeEventListener("keydown", handle);
  });
  const nodes = graph.nodes.map((n) => ({
    ...n,
    position: drag?.id === n.id ? drag.position : n.position,
    data: { ...n.data, insert, active: n.id === selected },
  }));
  const edges = graph.edges.map((e) => ({
    ...e,
    markerEnd: {
      type: MarkerType.ArrowClosed,
      color: e.sourceHandle === "back" ? "#12a2ae" : "#a7afc6",
      width: 15,
      height: 15,
    },
    data: {
      ...e.data,
      insert,
      active: selected === e.source || selected === e.target,
    },
  }));
  return (
    <div className="wf-board">
      <div className="wf-stage" ref={stage}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          minZoom={0.12}
          maxZoom={2.2}
          fitView
          fitViewOptions={{ padding: 0.075, maxZoom: 1.12 }}
          nodesConnectable
          elementsSelectable={false}
          deleteKeyCode={null}
          nodesDraggable
          onNodeClick={(_, n) => {
            if (n.data.slot) return insert(n.data.slot);
            if (n.data.path || n.data.owner) {
              show(null);
              focus.current = n.data.owner ?? n.id;
              select(focus.current);
            } else if (n.id === "start") insert({ path: "steps", index: 0 });
            else insert({ path: "steps", index: flow.steps.length });
          }}
          onNodeDrag={(_, n) => setDrag({ id: n.id, position: n.position })}
          onNodeDragStop={finishDrag}
          onConnect={(c) => edit({ ...c, type: "connect" })}
          onPaneClick={close}
          connectionRadius={28}
          snapToGrid
          snapGrid={[8, 8]}
          onDrop={onDrop}
          onDragOver={(e) => {
            e.preventDefault();
            e.dataTransfer.dropEffect = "copy";
          }}
          onEdgeDoubleClick={(_, e) => e.data.slot && insert(e.data.slot)}
        >
          <Background gap={20} size={1.35} color="#cfd4e5" />
          <MiniMap
            nodeColor={(n) => kinds[n.data.type]?.[2] ?? "#d8dcea"}
            maskColor="rgba(215,220,235,.4)"
            nodeBorderRadius={12}
            zoomable
            pannable
          />
        </ReactFlow>
        <div className="wf-operations wf-floating">
          <button
            className="icon"
            title="撤销"
            disabled={!history.current.undo.length}
            onClick={() => travel("undo", "redo")}
          >
            <Undo2 />
          </button>
          <button
            className="icon"
            title="重做"
            disabled={!history.current.redo.length}
            onClick={() => travel("redo", "undo")}
          >
            <Redo2 />
          </button>
          <i />
          <button className="icon" title="自动排版" onClick={auto}>
            <LayoutDashboard />
            自动排版
          </button>
          <button
            className="icon"
            title="结束节点返回路径"
            onClick={() => {
              const v = prompt(
                "结束节点返回路径，留空返回最后一步结果",
                flow.outputPath || "",
              );
              if (v === null) return;
              const next = structuredClone(flow);
              if (v.trim()) next.outputPath = v.trim();
              else delete next.outputPath;
              replace(next);
            }}
          >
            <Flag /> 返回路径
          </button>
        </div>
        <button
          className="primary wf-add"
          onClick={() =>
            insert(
              current
                ? { path: current.data.path, index: current.data.index + 1 }
                : { path: "steps", index: flow.steps.length },
            )
          }
        >
          <Plus />
          添加节点
        </button>
        <ZoomBar fit={fit} />
        <div className="wf-dock wf-floating">
          {choices.map((k) => (
            <button
              key={k}
              aria-label={"添加" + kinds[k][0]}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/atlas-node", k);
                e.dataTransfer.effectAllowed = "copy";
              }}
              title={"添加" + kinds[k][0]}
              onClick={() => add(k)}
            >
              <SymbolIcon type={k} />
              {kinds[k][0]}
            </button>
          ))}
        </div>
        <div className="wf-legend">
          <Move />
          拖动空白处平移 <span /> 滚轮缩放 <span />{" "}
          从右侧端口连到目标节点可调整顺序
        </div>
      </div>
      {slot ? (
        <div className="wf-inspector wf-picker">
          <header>
            <h3>添加节点</h3>
            <button className="icon" title="关闭" onClick={() => show(null)}>
              <X />
            </button>
          </header>
          <small>
            {slot.path === "steps"
              ? "主流程"
              : labelFor(slot.path.split(".").at(-1))}{" "}
            · 插入到第 {slot.index + 1} 位
          </small>
          <div>
            {choices.map((k) => (
              <button key={k} onClick={() => add(k)}>
                <SymbolIcon type={k} />
                {kinds[k][0]}
              </button>
            ))}
          </div>
        </div>
      ) : (
        current && (
          <Inspector
            node={current}
            {...{ flow, agent, update, drop, insert, close }}
          />
        )
      )}
    </div>
  );
}
export function Workflows({
  agent,
  flowName,
  setFlowName,
  open,
  remove,
  ...props
}) {
  const flow =
    agent.workflows.find((v) => v.name === flowName) ?? agent.workflows[0];
  const [expanded, expand] = useState(false);
  return (
    <section className={"wf-page" + (expanded ? " wf-full" : "")}>
      <header className="wf-bar">
        <div className="row wf-switch">
          <span className="wf-logo">
            <Workflow />
          </span>
          {flow ? (
            <>
              <div>
                <select
                  aria-label="选择工作流"
                  value={flow.name}
                  onChange={(e) => setFlowName(e.target.value)}
                >
                  {agent.workflows.map((w) => (
                    <option key={w.name}>{w.name}</option>
                  ))}
                </select>
                <small>{flow.description || agent.name}</small>
              </div>
              <button
                className="icon"
                title="工作流设置"
                onClick={() => open("workflows", flow)}
              >
                <Pencil />
              </button>
              <button
                className="icon"
                title="删除工作流"
                onClick={() => remove("workflows", flow.name)}
              >
                <Trash2 />
              </button>
            </>
          ) : (
            <b>工作流画布</b>
          )}
        </div>
        <div className="row">
          <button onClick={() => open("workflows")}>
            <Plus />
            新建工作流
          </button>
          {expanded && (
            <button className="primary" onClick={props.save}>
              保存
            </button>
          )}
          <button
            className="icon"
            title={expanded ? "退出全屏" : "全屏画布"}
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Shrink /> : <Expand />}
          </button>
        </div>
      </header>
      {flow ? (
        <ReactFlowProvider key={flow.name}>
          <Board {...{ agent, flow, ...props }} />
        </ReactFlowProvider>
      ) : (
        <div className="wf-blank">
          <Workflow />
          <h2>创建第一个工作流</h2>
          <small>从画布添加节点，再通过工具提供给智能体。</small>
          <button className="primary" onClick={() => open("workflows")}>
            <Plus />
            创建工作流
          </button>
        </div>
      )}
    </section>
  );
}

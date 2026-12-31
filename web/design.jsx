import React, { useState } from "react";
import {
  Bot,
  Plus,
  Blocks,
  Database,
  BookOpen,
  Trash2,
  SlidersHorizontal,
  ChevronRight,
  Play,
  RotateCcw,
  Box,
  ArrowUpRight,
  MessageSquareText,
  Cpu,
  Sparkles,
  Maximize2,
  Minimize2,
} from "lucide-react";
import { Field, Modal, Pick } from "./editors";
import {
  TraceTimeline,
  formatDuration,
  resultText,
  splitRunKey,
} from "./runs";

export function Designer({ agent: a, project, state, change, open, remove }) {
  const [draft, setDraft] = useState([]);
  const [tab, setTab] = useState(0),
    [pick, setPick] = useState("");
  const field = (k, title, kind = "area", rows = 4, obj = a, options) => (
    <Field {...{ k, title, kind, rows, obj, options, change }} />
  );
  const options = {
    useTools: ["工具", Blocks, a.tools],
    useSkills: ["Skills", BookOpen, a.skills],
    knowledge: ["知识库", Database, state.libraries],
    subagents: [
      "子智能体",
      Bot,
      project.agents.filter((v) => v.name !== a.name),
    ],
  };
  const pool = state.pools[project.name + "/" + a.name];
  return (
    <section className="design">
      <div className="agentbar">
        <span className="avatar">
          <Bot />
        </span>
        <div className="grow">
          <div className="row">
            <h2>{a.name}</h2>
            <span className="badge">Agent</span>
          </div>
          <small>OpenCode 内核</small>
        </div>
        <select
          aria-label="切换智能体"
          value={a.name}
          onChange={(e) => open("switch", e.target.value)}
        >
          {project.agents.map((v) => (
            <option key={v.name}>{v.name}</option>
          ))}
        </select>
        <button
          className="icon bordered"
          title="新建智能体"
          onClick={() => open("agents")}
        >
          <Plus />
        </button>
        {project.agents.length > 1 && (
          <button
            className="icon"
            title="删除智能体"
            onClick={() => remove("agents", a.name)}
          >
            <Trash2 />
          </button>
        )}
      </div>
      <div className="tabs">
        {["基础配置", "权限设置", "沙箱与上下文", "Hook 脚本", "参数透传"].map(
          (s, i) => (
            <button
              key={s}
              className={tab === i ? "current" : ""}
              onClick={() => setTab(i)}
            >
              {s}
            </button>
          ),
        )}
      </div>
      <div className="fields">
        {tab === 0 && (
          <>
            <label>
              运行模型
              <div className="row model">
                <Cpu />
                <select
                  value={a.model}
                  onChange={(e) => {
                    a.model = e.target.value;
                    change();
                  }}
                >
                  {!state.models.some((m) => m.name === a.model) && (
                    <option value={a.model}>缺少模型 · {a.model}</option>
                  )}
                  {state.models.map((m) => (
                    <option value={m.name} key={m.name}>
                      {m.name === "demo" ? "离线演示模型" : m.chat} · {m.name}
                    </option>
                  ))}
                </select>
                <button
                  className="icon"
                  onClick={() => open("models")}
                  title="配置新模型"
                >
                  <SlidersHorizontal />
                </button>
              </div>
            </label>
            {field(
              "mainPrompt",
              <span className="fieldTitle">
                核心能力与规则配置 <small>Core Capabilities &amp; Rules</small>
                <i>{a.mainPrompt.length}</i>
              </span>,
              "area",
              4,
            )}
            {field(
              "systemPrompt",
              <span className="fieldTitle">
                系统提示词 <small>System Prompt</small>
                <i>{a.systemPrompt.length}</i>
              </span>,
              "area",
              4,
            )}
            <h3 className="spaced">能力配置</h3>
            <div className="abilities">
              {Object.entries(options).map(([key, [title, Icon]]) => (
                <button
                  key={key}
                  onClick={() => {
                    setDraft([...a[key]]);
                    setPick(key);
                  }}
                >
                  <span className={"tile " + key}>
                    <Icon />
                  </span>
                  <div>
                    <b>{title}</b>
                    <small>{a[key].join("、") || "未关联"}</small>
                  </div>
                  <span className="count">{a[key].length}</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
            {pick && (
              <Modal
                title={"关联" + options[pick][0]}
                close={() => setPick("")}
                save={() => {
                  a[pick] = draft;
                  change();
                  setPick("");
                }}
              >
                <Pick
                  list={[
                    ...new Set(
                      options[pick][2].map((v) => v.name).concat(a[pick]),
                    ),
                  ]}
                  selected={draft}
                  change={() => setDraft([...draft])}
                />
              </Modal>
            )}
          </>
        )}
        {tab === 1 && (
          <>
            <h3>能力权限</h3>
            <small>禁用后，直接与间接调用均受限制。</small>
            {Object.entries({
              tools: "工具调用",
              skills: "加载 Skills",
              knowledge: "知识检索",
              subagents: "委派子智能体",
              llm: "工作流调用 LLM",
            }).map(([k, title]) => (
              <label className="toggle" key={k}>
                {title}
                <input
                  type="checkbox"
                  checked={a.permissions[k]}
                  onChange={(e) => {
                    a.permissions[k] = e.target.checked;
                    change();
                  }}
                />
              </label>
            ))}
            <h3>禁用指定工具</h3>
            <Pick
              list={a.tools.map((v) => v.name)}
              selected={a.permissions.deniedTools}
              change={change}
            />
          </>
        )}
        {tab === 2 && (
          <>
            <h3>Docker 沙箱池</h3>
            <small>
              每次运行使用独立容器，完成后销毁。当前就绪 {pool?.ready ?? 0}{" "}
              个，运行中 {pool?.busy ?? 0} 个。
            </small>
            <div className="grid">
              {field("min", "最小实例数", "number", 1, a.sandbox)}
              {field("max", "最大实例数", "number", 1, a.sandbox)}
            </div>
            <h3>上下文管理</h3>
            <div className="grid">
              {field("contextLimit", "上下文上限（字符）", "number")}
              {field("compactAt", "压缩阈值（字符）", "number")}
            </div>
            {field("compress", "压缩脚本 · JavaScript", "code", 8)}
          </>
        )}
        {tab === 3 && (
          <>
            <h3>生命周期 Hook</h3>
            <small>
              使用 TypeScript 函数体。event 为 beforeRun、afterRun、beforeTool
              或 afterTool。返回值替换 input，工具名可通过 tool 获取。
            </small>
            {field("hook", a.name + ".ts", "code", 16)}
          </>
        )}
        {tab === 4 && (
          <>
            <h3>外部参数透传</h3>
            <small>
              仅向目标工具注入声明过的参数，在右侧调试区填写参数 JSON。
            </small>
            {a.bindings.map((b, i) => (
              <div key={i} className="row binding">
                {field("input", "外部参数", "text", 1, b)}
                {field("tool", "工具", "text", 1, b, a.tools)}
                {field("param", "工具参数", "text", 1, b)}
                <button
                  className="icon"
                  onClick={() => {
                    a.bindings.splice(i, 1);
                    change();
                  }}
                >
                  <Trash2 />
                </button>
              </div>
            ))}
            <button
              onClick={() => {
                a.bindings.push({ input: "", tool: "", param: "" });
                change();
              }}
            >
              <Plus />
              添加映射
            </button>
          </>
        )}
      </div>
    </section>
  );
}
export function Trace({ run }) {
  const trace = run.trace || [];
  const failed = !!run.error;
  const { project, agent } = splitRunKey(run.key);
  return (
    <div className="result run-result">
      <p className="bubble">{run.message}</p>
      <div className="run-meta">
        <span className={"run-badge " + (failed ? "failed" : "passed")}>
          {failed ? "运行失败" : "运行成功"}
        </span>
        <small>
          {trace.length} 步 · {formatDuration(run.duration)}
        </small>
      </div>
      <div className="row run-agent">
        <span className="tile">
          <Bot />
        </span>
        <div>
          <b>{agent}</b>
          <small>{project}</small>
        </div>
      </div>
      <div className={"run-output-card " + (failed ? "failed" : "")}>
        <div className="run-output-head">
          <span>{failed ? "错误信息" : "输出结果"}</span>
          <small>{formatDuration(run.duration)}</small>
        </div>
        <pre>{resultText(run)}</pre>
      </div>
      <details className="run-trace-fold" open>
        <summary>
          执行轨迹 · {trace.length} 步 · {formatDuration(run.duration)}
        </summary>
        <TraceTimeline trace={trace} compact />
      </details>
    </div>
  );
}
export function Debug({ agent, run, busy, record, clear }) {
  const [text, set] = useState(""),
    [params, setParams] = useState("{}"),
    [expanded, expand] = useState(false);
  function submit() {
    if (!busy && text.trim()) {
      run(text, params);
      set("");
    }
  }
  return (
    <aside className={"debug " + (expanded ? "expanded" : "")}>
      <header>
        <span className="row">
          <MessageSquareText />
          <h3>沙箱调试</h3>
        </span>
        <div className="row">
          <button
            className="icon"
            title="清空调试"
            onClick={() => {
              clear();
              set("");
            }}
          >
            <RotateCcw />
          </button>
          <button
            title="切换大小"
            className="icon"
            onClick={() => expand(!expanded)}
          >
            {expanded ? <Minimize2 /> : <Maximize2 />}
          </button>
        </div>
      </header>
      <div className="debugbody">
        {busy ? (
          <div className="center">
            <span className="spinner" />
            <h3>正在沙箱中运行</h3>
            <small>首次启动容器可能需要一些时间</small>
          </div>
        ) : record ? (
          <Trace run={record} />
        ) : (
          <div className="center">
            <div className="art">
              <div className="orbit" />
              <div className="robot">
                <div className="face">
                  <i />
                  <i />
                </div>
              </div>
              <Sparkles className="spark" />
              <span className="dot" />
            </div>
            <h2>开始调试 {agent.name}</h2>
            <small>输入一条消息，测试智能体的实际表现</small>
            {agent.knowledge.includes("policy") && (
              <div className="suggest">
                {["如何申请退货？", "订单什么时候发货？"].map((q) => (
                  <button key={q} onClick={() => set(q)}>
                    {q}
                    <ArrowUpRight />
                  </button>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="composer">
        {agent.bindings.length > 0 && (
          <details>
            <summary>外部参数 · JSON</summary>
            <textarea
              value={params}
              onChange={(e) => setParams(e.target.value)}
            />
          </details>
        )}
        <textarea
          placeholder="输入测试消息…"
          value={text}
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault();
              submit();
            }
          }}
        />
        <div className="row">
          <small>
            <Box /> 独立沙箱
          </small>
          <button
            className="primary"
            disabled={busy || !text.trim()}
            onClick={submit}
          >
            <Play />
            创建并运行
          </button>
        </div>
      </div>
      <div className="hint">Enter 运行 · Shift + Enter 换行</div>
    </aside>
  );
}

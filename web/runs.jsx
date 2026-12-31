import React, { useMemo, useState } from "react";
import {
  Activity,
  Bot,
  Box,
  Braces,
  ChevronDown,
  Clock,
  Database,
  FileJson,
  Filter,
  History,
  Layers,
  ListTree,
  MessageSquareText,
  Minimize2,
  Play,
  Search,
  Timer,
  Waypoints,
  Webhook,
  Workflow,
  Wrench,
} from "lucide-react";
import "./runs.css";

const TYPE_META = {
  hook: { Icon: Webhook, tone: "hook" },
  opencode: { Icon: Bot, tone: "model" },
  tool: { Icon: Wrench, tone: "tool" },
  workflow: { Icon: Workflow, tone: "flow" },
  node: { Icon: Box, tone: "node" },
  knowledge: { Icon: Database, tone: "knowledge" },
  compact: { Icon: Minimize2, tone: "compact" },
};

const TYPE_HINT = {
  hook: "生命周期 Hook",
  opencode: "主模型 / OpenCode 调用",
  tool: "工具调用",
  workflow: "工作流",
  node: "工作流节点",
  knowledge: "知识库检索",
  compact: "上下文压缩",
};

function metaFor(type) {
  return TYPE_META[type] || { Icon: Activity, tone: "misc" };
}

export function formatDuration(ms) {
  if (ms == null || Number.isNaN(Number(ms))) return "—";
  const value = Number(ms);
  if (value < 1000) return `${Math.round(value)} ms`;
  return `${(value / 1000).toFixed(2)} s`;
}

function formatTime(ts) {
  if (!ts) return "—";
  try {
    return new Date(ts).toLocaleString("zh-CN", {
      hour12: false,
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return String(ts);
  }
}

export function splitRunKey(key = "") {
  const parts = String(key).split("/");
  return {
    project: parts[0] || "—",
    agent: parts.slice(1).join("/") || parts[0] || "—",
  };
}

export function resultText(run) {
  if (run.error) return String(run.error);
  if (typeof run.output === "string") return run.output;
  if (run.output == null) return "（无输出）";
  try {
    return JSON.stringify(run.output, null, 2);
  } catch {
    return String(run.output);
  }
}

function statusOf(run) {
  return run.error
    ? { failed: true, cls: "failed", text: "失败" }
    : { failed: false, cls: "passed", text: "成功" };
}

export function TraceTimeline({ trace = [], compact = false }) {
  if (!trace.length)
    return <div className="trace-empty">本次运行未记录到调用步骤</div>;
  return (
    <ol className={"trace-timeline" + (compact ? " compact" : "")}>
      {trace.map((step, index) => {
        const { Icon, tone } = metaFor(step.type);
        const at = typeof step.at === "number" ? step.at : null;
        return (
          <li className="trace-step" data-tone={tone} key={index}>
            <span className="trace-rail" aria-hidden="true">
              <span className="trace-node">
                <Icon />
              </span>
              {index < trace.length - 1 && <span className="trace-link" />}
            </span>
            <div className="trace-main">
              <span className="trace-seq">
                {String(index + 1).padStart(2, "0")}
              </span>
              <span
                className="trace-kind"
                title={TYPE_HINT[step.type] || step.type}
              >
                {step.type}
              </span>
              <span className="trace-name">{step.name}</span>
              {at != null && (
                <span className="trace-at">+{(at / 1000).toFixed(2)} s</span>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

function RunItem({ run, active, onSelect }) {
  const { project, agent } = splitRunKey(run.key);
  const status = statusOf(run);
  const steps = run.trace?.length || 0;
  const types = new Set((run.trace || []).map((step) => step.type)).size;
  return (
    <button
      type="button"
      className={
        "rc-item " + status.cls + (active ? " active" : "")
      }
      onClick={onSelect}
      aria-pressed={active}
    >
      <span className="rc-item-top">
        <span className={"rc-pill " + status.cls}>{status.text}</span>
        <time dateTime={run.start ? new Date(run.start).toISOString() : undefined}>
          {formatTime(run.start)}
        </time>
      </span>
      <span className="rc-item-title">
        <strong>{agent}</strong>
        <em>{project}</em>
      </span>
      <span className="rc-item-msg">{run.message || "（无输入消息）"}</span>
      <span className="rc-item-meta">
        <span>
          <Timer />
          {formatDuration(run.duration)}
        </span>
        <span>
          <ListTree />
          {steps} 步
        </span>
        <span>
          <Layers />
          {types} 类事件
        </span>
      </span>
    </button>
  );
}

function RunDetail({ run }) {
  const { project, agent } = splitRunKey(run.key);
  const status = statusOf(run);
  const trace = run.trace || [];
  const counts = new Map();
  for (const step of trace)
    counts.set(step.type, (counts.get(step.type) || 0) + 1);
  const raw = JSON.stringify(run, null, 2);
  return (
    <article className="rc-panel">
      <div className="rc-detail-head">
        <div className="rc-detail-top">
          <span className="rc-eyebrow">
            RUN DETAIL · {String(run.id || "").slice(0, 8)}
          </span>
          <span className={"rc-pill " + status.cls}>{status.text}</span>
        </div>
        <div className="rc-detail-title">
          <div>
            <p className="rc-project">{project}</p>
            <h2>{agent}</h2>
          </div>
          <div className="rc-detail-when">
            <time dateTime={run.start ? new Date(run.start).toISOString() : undefined}>
              <Clock />
              {formatTime(run.start)}
            </time>
            <span className="rc-run-id" title={run.id}>
              {run.id}
            </span>
          </div>
        </div>
        <div className="rc-quote">
          <MessageSquareText />
          <p>{run.message || "（无输入消息）"}</p>
        </div>
        <div className="rc-kpis">
          <div>
            <span>
              <Timer />
              总耗时
            </span>
            <strong>{formatDuration(run.duration)}</strong>
          </div>
          <div>
            <span>
              <ListTree />
              调用步骤
            </span>
            <strong>{trace.length}</strong>
          </div>
          <div>
            <span>
              <Layers />
              事件类型
            </span>
            <strong>{counts.size}</strong>
          </div>
          <div>
            <span>
              <Activity />
              运行状态
            </span>
            <strong className={status.cls}>{status.text}</strong>
          </div>
        </div>
      </div>

      <section className="rc-section">
        <div className="rc-section-head">
          <div>
            <span className="rc-eyebrow">CALL CHAIN</span>
            <h3>
              <Waypoints />
              调用链
              <small>{trace.length} 步</small>
            </h3>
          </div>
          <div className="rc-type-counts">
            {[...counts.entries()].map(([type, count]) => {
              const { Icon, tone } = metaFor(type);
              return (
                <span
                  className="rc-type-count"
                  data-tone={tone}
                  key={type}
                  title={TYPE_HINT[type] || type}
                >
                  <Icon />
                  {type}
                  <b>{count}</b>
                </span>
              );
            })}
          </div>
        </div>
        <TraceTimeline trace={trace} />
      </section>

      <section className="rc-section">
        <div className="rc-section-head">
          <div>
            <span className="rc-eyebrow">OUTPUT</span>
            <h3>
              <FileJson />
              {status.failed ? "错误信息" : "输出结果"}
            </h3>
          </div>
          <span className={"rc-pill " + status.cls}>
            {status.failed ? "运行失败" : "运行成功"}
          </span>
        </div>
        <pre className={"rc-output " + (status.failed ? "failed" : "")}>
          {resultText(run)}
        </pre>
      </section>

      <details className="rc-raw">
        <summary>
          <Braces />
          原始记录
          <span>JSON · {raw.length} 字符</span>
          <ChevronDown />
        </summary>
        <pre>{raw}</pre>
      </details>
    </article>
  );
}

export default function RunsPage({ runs = [], onDebug }) {
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [agentKey, setAgentKey] = useState("all");
  const [selectedId, setSelectedId] = useState(
    () => (runs.find((run) => run.trace?.length) || runs[0])?.id || "",
  );

  const stats = useMemo(() => {
    const failed = runs.filter((run) => run.error).length;
    const durations = runs
      .map((run) => run.duration)
      .filter((value) => typeof value === "number");
    const steps = runs.reduce(
      (total, run) => total + (run.trace?.length || 0),
      0,
    );
    return {
      total: runs.length,
      passed: runs.length - failed,
      failed,
      rate: runs.length
        ? Math.round(((runs.length - failed) / runs.length) * 100)
        : null,
      avg: durations.length
        ? Math.round(
            durations.reduce((total, value) => total + value, 0) /
              durations.length,
          )
        : null,
      steps,
    };
  }, [runs]);

  const keys = useMemo(
    () => [...new Set(runs.map((run) => run.key))].sort(),
    [runs],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return runs.filter((run) => {
      if (status === "passed" && run.error) return false;
      if (status === "failed" && !run.error) return false;
      if (agentKey !== "all" && run.key !== agentKey) return false;
      if (!q) return true;
      const haystack = [
        run.key,
        run.message,
        run.error,
        run.output == null
          ? ""
          : typeof run.output === "string"
            ? run.output
            : JSON.stringify(run.output),
        ...(run.trace || []).map((step) => `${step.type} ${step.name}`),
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [runs, query, status, agentKey]);

  const selected =
    filtered.find((run) => run.id === selectedId) || filtered[0] || null;

  return (
    <div className="rc-root">
      <div className="rc-aurora" aria-hidden="true" />
      <div className="rc-hero">
        <div>
          <span className="rc-eyebrow">CALL TRACE · LOCAL RUNS</span>
          <h1>调用链日志</h1>
          <p className="rc-hero-desc">
            最近 {runs.length} 次沙箱运行，共 {stats.steps} 个调用步骤。选择左侧记录，查看完整调用链、耗时与输出结果。
          </p>
        </div>
        <div className="rc-hero-side">
          {onDebug && (
            <button type="button" className="rc-debug" onClick={onDebug}>
              <Play />
              新建调试运行
            </button>
          )}
          <div className="rc-stats">
            <div className="rc-stat">
              <span>运行总数</span>
              <strong>{stats.total}</strong>
            </div>
            <div className="rc-stat good">
              <span>成功</span>
              <strong>{stats.passed}</strong>
            </div>
            <div className="rc-stat bad">
              <span>失败</span>
              <strong>{stats.failed}</strong>
            </div>
            <div className="rc-stat">
              <span>成功率</span>
              <strong>{stats.rate == null ? "—" : stats.rate + "%"}</strong>
            </div>
            <div className="rc-stat">
              <span>平均耗时</span>
              <strong>{formatDuration(stats.avg)}</strong>
            </div>
            <div className="rc-stat run">
              <span>调用步骤</span>
              <strong>{stats.steps}</strong>
            </div>
          </div>
        </div>
      </div>

      {runs.length === 0 ? (
        <div className="rc-empty">
          <History />
          <h3>暂无调用链日志</h3>
          <p>前往“智能体设计”，在沙箱调试区输入消息并创建运行；成功后这里会出现完整调用链。</p>
          {onDebug && (
            <button type="button" className="rc-debug" onClick={onDebug}>
              <Play />
              开始调试
            </button>
          )}
        </div>
      ) : (
        <>
          <div className="rc-toolbar">
            <div className="rc-search">
              <Search />
              <input
                aria-label="搜索运行记录"
                placeholder="搜索消息、智能体、工具或步骤名称…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
              {query && (
                <button
                  type="button"
                  className="rc-clear"
                  aria-label="清空搜索"
                  onClick={() => setQuery("")}
                >
                  ×
                </button>
              )}
            </div>
            <div className="rc-filters" role="group" aria-label="按状态筛选">
              {[
                ["all", "全部", stats.total],
                ["passed", "成功", stats.passed],
                ["failed", "失败", stats.failed],
              ].map(([value, label, count]) => (
                <button
                  type="button"
                  key={value}
                  data-status={value}
                  aria-pressed={status === value}
                  className={"rc-filter" + (status === value ? " active" : "")}
                  onClick={() => setStatus(value)}
                >
                  {label}
                  <b>{count}</b>
                </button>
              ))}
            </div>
            <div className="rc-select">
              <Filter />
              <select
                aria-label="按智能体筛选"
                value={agentKey}
                onChange={(event) => setAgentKey(event.target.value)}
              >
                <option value="all">全部智能体</option>
                {keys.map((key) => (
                  <option value={key} key={key}>
                    {key}
                  </option>
                ))}
              </select>
              <ChevronDown />
            </div>
            <span className="rc-count">
              显示 {filtered.length} / {runs.length}
            </span>
          </div>

          <div className="rc-layout">
            <section className="rc-list" aria-label="运行记录列表">
              {filtered.length === 0 ? (
                <div className="rc-empty-small">
                  没有匹配当前搜索或筛选条件的运行记录
                </div>
              ) : (
                filtered.map((run) => (
                  <RunItem
                    key={run.id}
                    run={run}
                    active={selected?.id === run.id}
                    onSelect={() => setSelectedId(run.id)}
                  />
                ))
              )}
            </section>
            <section className="rc-detail-wrap" aria-live="polite">
              {selected ? (
                <RunDetail run={selected} />
              ) : (
                <div className="rc-empty">
                  <History />
                  <h3>没有匹配的运行记录</h3>
                  <p>换一个关键词，或切换状态 / 智能体筛选试试。</p>
                </div>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

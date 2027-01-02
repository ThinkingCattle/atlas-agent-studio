import React, { useEffect, useState } from "react";
import {
  Activity,
  Boxes,
  Camera,
  History,
  Plus,
  Trash2,
  ShieldCheck,
  Clock3,
} from "lucide-react";
import { Trace } from "./design";
import "./runtime.css";

const options = (xs) => xs.map((x) => <option key={x}>{x}</option>);
const limits = [
  ["modelCalls", "模型调用上限", 1, 32],
  ["maxTokens", "Token 预算", 256, 2000000],
  ["maxSteps", "执行步数", 1, 500],
  ["timeoutMs", "总超时（ms）", 1000, 180000],
  ["maxSkills", "Skill 上限", 0, 10],
];
function Lines({ title, value, onChange }) {
  // Preserve line breaks while users edit a multi-value field.
  const [raw, set] = useState(value.join("\n"));
  return (
    <label>
      {title}
      <textarea
        value={raw}
        rows={Math.min(5, Math.max(2, value.length))}
        onChange={(e) => {
          set(e.target.value);
          onChange(
            e.target.value
              .split("\n")
              .map((x) => x.trim())
              .filter(Boolean),
          );
        }}
      />
    </label>
  );
}
export function Policies({ agent: a, change }) {
  const [index, select] = useState(0);
  const p = a.controls,
    c = p?.cards[index];
  const update = (obj, k, v) => {
    obj[k] = v;
    change();
  };
  function create() {
    const suffix = Date.now().toString(36);
    const entry = {
      id: "cap." + suffix,
      title: "新能力",
      roles: ["finance"],
      route: "L5",
      enabled: false,
      tool: "",
      phrases: [],
      status: "REVIEW",
      reply: "请转人工复核。",
      goals: [],
      required: [],
      skills: [],
      grain: "",
      unit: "",
      exclude: "",
      bindings: [],
    };
    p.cards.push(entry);
    select(p.cards.length - 1);
    change();
  }
  const field = (title, k) => (
    <label>
      {title}
      <input value={c[k]} onChange={(e) => update(c, k, e.target.value)} />
    </label>
  );
  const lines = (title, k) => (
    <Lines
      title={title + " · 每行一项"}
      value={c[k]}
      onChange={(v) => update(c, k, v)}
    />
  );
  function tool(v) {
    c.tool = v;
    c.goals = v === "atlas_plan" ? [{ cap: "", quote: "" }] : [];
    if (v) {
      delete c.status;
      delete c.reply;
    } else {
      c.status = "REVIEW";
      c.reply = "请转人工复核。";
      c.required = [];
    }
    change();
  }
  return (
    <div className="rt">
      <div className="rt-body">
        <header>
          <div>
            <h2>能力与执行策略</h2>
            <small>
              {a.name}　/　
              {p ? (p.strict ? "严格匹配" : "兼容模式") : "沿用原有工具权限"}
            </small>
          </div>
          {!p ? (
            <button
              className="primary"
              onClick={() =>
                update(a, "controls", {
                  strict: true,
                  es5: true,
                  maxSkills: 2,
                  modelCalls: 4,
                  maxSteps: 80,
                  maxTokens: 16000,
                  timeoutMs: 90000,
                  cards: [],
                })
              }
            >
              <ShieldCheck />
              启用执行策略
            </button>
          ) : (
            <button
              onClick={() => {
                if (
                  confirm(
                    "移除所有能力、预算与角色限制？保存后将恢复通用模式。",
                  )
                ) {
                  delete a.controls;
                  select(0);
                  change();
                }
              }}
            >
              移除策略
            </button>
          )}
        </header>
        {!p ? (
          <section>
            <h3>此智能体尚未配置能力卡</h3>
            <p>
              启用后可为每种问法指定角色、工具、按需载入的 Skill
              和结果字段。新策略默认严格匹配，未登记的问法会转人工复核。
            </p>
            <small>可切换到 Atlas43Lab 工程查看完整示例。</small>
          </section>
        ) : (
          <>
            <section>
              <header>
                <h3>单轮预算</h3>
                <div className="rt-tags">
                  {[
                    ["strict", "严格匹配"],
                    ["resolve", "受信语义解析"],
                    ["es5", "ES5 校验"],
                  ].map(([k, v]) => (
                    <label key={k}>
                      <input
                        type="checkbox"
                        checked={!!p[k]}
                        onChange={(e) => update(p, k, e.target.checked)}
                      />{" "}
                      {v}
                    </label>
                  ))}
                </div>
              </header>
              <div className="rt-limits">
                {limits.map(([k, v, min, max]) => (
                  <label key={k}>
                    {v}
                    <input
                      type="number"
                      min={min}
                      max={max}
                      value={p[k]}
                      onChange={(e) => update(p, k, Number(e.target.value))}
                    />
                  </label>
                ))}
              </div>
              <small>
                {p.resolve
                  ? "受信服务解析完整原问，按能力 ID 和角色校验。需启用严格匹配，并配置只读服务。"
                  : p.strict
                    ? "原问须精确匹配。未命中转复核，角色不符则拒绝。"
                    : "未匹配将进入通用模式，可调用其他已授权工具。"}{" "}
                Token 按模型返回的实际用量校验。
              </small>
            </section>
            <div className="rt-columns">
              <section className="rt-list">
                <header>
                  <h3>能力卡 · {p.cards.length}</h3>
                  <button className="icon" title="新增能力" onClick={create}>
                    <Plus />
                  </button>
                </header>
                {p.cards.map((x, i) => (
                  <button
                    key={i}
                    className={i === index ? "picked" : ""}
                    onClick={() => select(i)}
                  >
                    <b>{x.route}</b>
                    <span>
                      {x.title}
                      <small>{x.enabled ? x.tool || x.status : "未启用"}</small>
                    </span>
                  </button>
                ))}
              </section>
              {c ? (
                <section key={index + ":" + p.cards.length}>
                  <header>
                    <h3>{c.title}</h3>
                    <div className="row">
                      <label>
                        <input
                          type="checkbox"
                          checked={c.enabled}
                          onChange={(e) =>
                            update(c, "enabled", e.target.checked)
                          }
                        />{" "}
                        启用
                      </label>
                      <button
                        title="删除能力"
                        className="icon"
                        onClick={() => {
                          if (confirm("删除此能力？")) {
                            p.cards.splice(index, 1);
                            select(0);
                            change();
                          }
                        }}
                      >
                        <Trash2 />
                      </button>
                    </div>
                  </header>
                  <div className="rt-form">
                    {field("能力 ID", "id")}
                    {field("显示名称", "title")}
                    <label>
                      链路级别
                      <select
                        value={c.route}
                        onChange={(e) => update(c, "route", e.target.value)}
                      >
                        {options(["L0", "L1", "L2", "L3", "L4", "L5"])}
                      </select>
                    </label>
                    <label>
                      执行入口
                      <select
                        value={c.tool}
                        onChange={(e) => tool(e.target.value)}
                      >
                        <option value="">静态答复</option>
                        {options(
                          a.useTools.filter((t) => t !== "atlas_catalog"),
                        )}
                      </select>
                    </label>
                    {lines("授权角色", "roles")}
                    {lines(
                      p.resolve ? "示例问法（仅展示）" : "触发原问",
                      "phrases",
                    )}
                    {!c.tool ? (
                      <>
                        <label>
                          终态
                          <select
                            value={c.status}
                            onChange={(e) =>
                              update(c, "status", e.target.value)
                            }
                          >
                            {options(["EXPLAIN", "CLARIFY", "REVIEW", "DENY"])}
                          </select>
                        </label>
                        {field("答复", "reply")}
                      </>
                    ) : (
                      <>
                        {field("数据粒度", "grain")}
                        {field("单位", "unit")}
                        {lines("必需返回字段", "required")}
                        {lines("本体对象说明", "bindings")}
                        <label className="wide">
                          限制说明
                          <input
                            value={c.exclude}
                            onChange={(e) =>
                              update(c, "exclude", e.target.value)
                            }
                          />
                        </label>
                        <div className="wide">
                          按需 Skill · 最多两项
                          <div className="rt-tags">
                            {a.useSkills.map((s) => (
                              <label key={s}>
                                <input
                                  type="checkbox"
                                  checked={c.skills.includes(s)}
                                  disabled={
                                    !c.skills.includes(s) &&
                                    c.skills.length >= Math.min(p.maxSkills, 2)
                                  }
                                  onChange={(e) =>
                                    update(
                                      c,
                                      "skills",
                                      e.target.checked
                                        ? [...c.skills, s]
                                        : c.skills.filter((x) => x !== s),
                                    )
                                  }
                                />
                                {s}
                              </label>
                            ))}
                          </div>
                        </div>
                        {c.tool === "atlas_plan" && (
                          <>
                            <div className="wide">
                              <header>
                                计划目标
                                <button
                                  disabled={c.goals.length >= 3}
                                  onClick={() =>
                                    update(c, "goals", [
                                      ...c.goals,
                                      { cap: "", quote: "" },
                                    ])
                                  }
                                >
                                  增加目标
                                </button>
                              </header>
                              <small>
                                各段原文用“，同时”连接后，须与触发原问完全一致。
                              </small>
                            </div>
                            {c.goals.map((g, i) => (
                              <React.Fragment key={i}>
                                <label>
                                  目标 {i + 1}
                                  <input
                                    value={g.cap}
                                    onChange={(e) =>
                                      update(g, "cap", e.target.value)
                                    }
                                  />
                                </label>
                                <label>
                                  原文片段
                                  <div className="row">
                                    <input
                                      value={g.quote}
                                      onChange={(e) =>
                                        update(g, "quote", e.target.value)
                                      }
                                    />
                                    <button
                                      className="icon"
                                      title="删除目标"
                                      disabled={c.goals.length === 1}
                                      onClick={() =>
                                        update(
                                          c,
                                          "goals",
                                          c.goals.filter((x) => x !== g),
                                        )
                                      }
                                    >
                                      <Trash2 />
                                    </button>
                                  </div>
                                </label>
                              </React.Fragment>
                            ))}
                          </>
                        )}
                      </>
                    )}
                  </div>
                </section>
              ) : (
                <section>
                  <h3>新增一张能力卡</h3>
                  <p>
                    先选择工具或静态答复，再登记问法和角色。保存后可在智能体设计中调试。
                  </p>
                </section>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

export function Monitor({ project, dirty, api, refresh, select, fail, toast }) {
  const [live, set] = useState(),
    [versions, store] = useState(),
    [label, write] = useState(""),
    [trace, show] = useState(),
    [id, find] = useState(""),
    [busy, lock] = useState(false);
  const path = "releases/" + project.name;
  const load = () => api(path).then(store);
  useEffect(() => {
    let active = true;
    const poll = () =>
      api("runtime")
        .then((v) => {
          if (active) set(v);
        })
        .catch((e) => {
          if (active) fail(e);
        });
    load().catch(fail);
    poll();
    const interval = setInterval(poll, 4000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [path]);
  async function submit(row) {
    if (row && !confirm("恢复已保存的工程版本？将同时备份当前版本。")) return;
    lock(true);
    try {
      if (row) {
        const p = await api(path + "/" + row.id + "/restore", "POST", {
          current: versions.current,
        });
        await refresh();
        select(p);
        toast("已恢复工程并备份原版本");
      } else {
        await api(path, "POST", { label });
        write("");
        await load();
        toast("已保存工程快照");
      }
    } catch (e) {
      fail(e);
    } finally {
      lock(false);
    }
  }
  return (
    <div className="rt">
      <div className="rt-body">
        <header>
          <div>
            <h2>运行中心</h2>
            <small>全平台资源 · 4 秒刷新</small>
          </div>
          <strong>
            {live?.engine === "docker"
              ? "Docker / OpenCode"
              : "QuickJS / 本地验证"}
          </strong>
        </header>
        {live && (
          <>
            <div className="rt-metrics">
              {[
                [Activity, "执行中", live.busy, live.limit],
                [Clock3, "等待中", live.waiting, live.maxWaiting],
                [
                  Boxes,
                  "已预热",
                  Object.values(live.pools).reduce((n, p) => n + p.ready, 0),
                ],
              ].map(([I, title, n, max]) => (
                <section key={title}>
                  <span className="row">
                    <I />
                    {title}
                  </span>
                  <b>{n}</b>
                  {max && <small> / {max}</small>}
                </section>
              ))}
            </div>
            <section>
              <h3>沙箱池</h3>
              {Object.entries(live.pools).map(([k, p]) => (
                <div key={k} className="rt-line">
                  <b>{k}</b>
                  <small>
                    预热 {p.ready}　启动中 {p.starting}　占用 {p.busy}　配额{" "}
                    {p.min} – {p.max}
                  </small>
                </div>
              ))}
            </section>
          </>
        )}
        <section>
          <h3 className="row">
            <History />
            轮次查询
          </h3>
          <form
            className="row"
            onSubmit={(e) => {
              e.preventDefault();
              show(null);
              api("traces/" + encodeURIComponent(id.trim()))
                .then(show)
                .catch(fail);
            }}
          >
            <input
              required
              value={id}
              onChange={(e) => find(e.target.value)}
              placeholder="输入批跑报告中的 Trace ID"
            />
            <button>查看轨迹</button>
          </form>
          {trace && <Trace run={trace} />}
        </section>
        <section>
          <h3 className="row">
            <Camera />
            {project.name} · 工程快照
          </h3>
          <p>
            快照保存当前工程的智能体和资产。模型、知识库和运行记录独立存储。
          </p>
          <div className="row">
            <input
              placeholder="版本说明"
              value={label}
              maxLength={80}
              onChange={(e) => write(e.target.value)}
            />
            <button
              className="primary"
              disabled={dirty || busy || !label.trim()}
              onClick={() => submit()}
            >
              创建快照
            </button>
          </div>
          {dirty && <small>请先保存草稿，再创建或恢复快照。</small>}
          {versions?.items.map((row) => (
            <div key={row.id} className="rt-line">
              <div>
                <b>{row.label}</b>
                <small>
                  {new Date(row.at).toLocaleString()} ·{" "}
                  {row.revision.slice(0, 12)}
                </small>
              </div>
              <button
                disabled={busy || dirty || row.revision === versions.current}
                onClick={() => submit(row)}
              >
                {row.revision === versions.current ? "当前内容" : "恢复"}
              </button>
            </div>
          ))}
        </section>
      </div>
    </div>
  );
}

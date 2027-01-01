import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ShieldCheck,
  Activity,
  Bot,
  Blocks,
  Workflow,
  BookOpen,
  Database,
  Boxes,
  History,
  Cpu,
  ChevronRight,
  ChevronsUpDown,
  PanelLeft,
  Plus,
  Trash2,
  Save,
  Download,
  Upload,
  FolderOpen,
  Search,
  Pencil,
  Check,
} from "lucide-react";
import { Editor, labels, Modal } from "./editors";
import { Workflows } from "./workflows";
import { Designer, Debug, Trace } from "./design";
import { newAgent } from "../src/example";
import "./style.css";
import { Policies, Monitor } from "./runtime";

async function api(path, method = "GET", data, zip = false) {
  const headers = {
    "X-Atlas": "1",
    "Content-Type": zip ? "application/zip" : "application/json",
  };
  if (sessionStorage.atlas)
    headers.Authorization = "Bearer " + sessionStorage.atlas;
  const res = await fetch("/api/" + path, {
    method,
    headers,
    body: zip ? data : JSON.stringify(data),
  });
  if (res.status === 401) {
    const token = prompt("请输入 ATLAS_TOKEN");
    if (token) {
      sessionStorage.atlas = token;
      return api(path, method, data, zip);
    }
    throw Error("未登录");
  }
  if (!res.ok) throw Error((await res.json()).error);
  if (res.headers.get("content-type")?.includes("zip")) return res.blob();
  return res.json();
}
function download(blob, name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
const nav = {
  design: ["智能体设计", Bot],
  tools: ["工具", Blocks],
  workflows: ["工作流", Workflow],
  skills: ["Skills", BookOpen],
  policies: ["能力与策略", ShieldCheck],
  libraries: ["知识库", Database],
  models: ["模型配置", Cpu],
  projects: ["资产包管理", Boxes],
  monitor: ["运行中心", Activity],
  runs: ["运行记录", History],
};
const tips = {
  tools: "使用 JavaScript，或引用工作流与其他工具。",
  skills: "管理当前智能体可选的 SKILL.md 与版本。",
  libraries: "独立维护 Q&A 数据，使用 Embedding 向量检索。",
  models: "管理 OpenAI 兼容的对话模型和向量模型。",
  projects: "一个工程可包含多个智能体归档。知识库与模型单独管理。",
  runs: "最近 50 次沙箱运行的结果和执行轨迹。",
};
function App() {
  const [state, setState] = useState(),
    [project, setP] = useState(),
    [key, setKey] = useState(),
    [page, setPage] = useState("design"),
    [flowName, setFlowName] = useState(""),
    [form, edit] = useState(),
    [dirty, mark] = useState(false),
    [msg, notify] = useState(""),
    [busy, setBusy] = useState(false),
    [record, show] = useState(),
    [narrow, collapse] = useState(false),
    [search, searchFor] = useState();
  const timer = useRef();
  const a = project?.agents.find((a) => a.name === key);
  const toast = (m) => {
    notify(m);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => notify(""), 4500);
  };
  const fail = (e) => toast(e.message);
  function go(k) {
    setPage(k);
    history.replaceState(
      null,
      "",
      location.pathname +
        location.search +
        (k === "workflows" ? "#workflows" : ""),
    );
  }
  function select(p, name = p?.agents[0].name) {
    setP(structuredClone(p));
    setKey(name);
    show(null);
    mark(false);
    setFlowName("");
    go(p ? "design" : "projects");
  }
  async function refresh(initial = false) {
    const s = await api("state");
    setState(s);
    if (initial) {
      const canvas = location.hash === "#workflows";
      select(s.projects[0]);
      if (canvas && s.projects.length) go("workflows");
    }
    return s;
  }
  useEffect(() => {
    refresh(true).catch(fail);
  }, []);
  useEffect(() => {
    function warn(e) {
      e.preventDefault();
      e.returnValue = "";
    }
    if (dirty) window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  if (!state) return <div className="loading">{msg || "Atlas Studio"}</div>;
  function change() {
    setP({ ...project });
    mark(true);
  }
  async function save(p = project) {
    const saved = await api("projects/" + p.name, "PUT", p);
    if (p.name === project.name) {
      setP(saved);
      mark(false);
    }
    await refresh();
    toast("工程已保存");
  }
  async function run(message, params) {
    setBusy(true);
    try {
      const data = JSON.parse(params);
      if (dirty) await save();
      const r = await api("run/" + project.name + "/" + key, "POST", {
        message,
        params: data,
      });
      show(r);
      await refresh();
    } catch (e) {
      fail(e);
    } finally {
      setBusy(false);
    }
  }
  function open(kind, old) {
    if (kind === "switch") {
      if (busy) return;
      setKey(old);
      setFlowName("");
      show(null);
      return;
    }
    let item = old
      ? structuredClone(old)
      : {
          name: "",
          ...({
            tools: { description: "", kind: "script", code: "return input;" },
            skills: { description: "", version: "1.0.0", markdown: "# " },
            workflows: {
              description: "",
              steps: [{ type: "script", code: "return input;" }],
            },
            libraries: { model: "demo", items: [{ question: "", answer: "" }] },
            models: { baseUrl: "", chat: "", embedding: "" },
          }[kind] || {}),
        };
    delete item.hasKey;
    edit({ kind, old, item });
  }
  async function commit({ kind, item, old }) {
    if (kind === "projects") {
      if (dirty) await save();
      const p = await api("projects", "POST", {
        name: item.name,
        agents: [newAgent(item.name.slice(0, 42) + "-Agent")],
      });
      await refresh();
      select(p);
      return;
    }
    if (["libraries", "models"].includes(kind)) {
      if (!old && state[kind].some((v) => v.name === item.name))
        throw Error("名称已存在");
      await api(kind, "PUT", item);
      await refresh();
      toast("已保存");
      return;
    }
    const p = structuredClone(project);
    const list =
      kind === "agents" ? p.agents : p.agents.find((a) => a.name === key)[kind];
    if (old) list[list.findIndex((v) => v.name === old.name)] = item;
    else list.push(kind === "agents" ? newAgent(item.name) : item);
    await save(p);
    if (kind === "workflows") setFlowName(item.name);
    if (kind === "agents") {
      setKey(item.name);
      show(null);
    }
  }
  async function remove(kind, name) {
    if (!confirm("确认删除 " + name + "？")) return;
    try {
      if (["projects", "models", "libraries"].includes(kind)) {
        await api(kind + "/" + name, "DELETE");
        const s = await refresh();
        if (kind === "projects" && name === project?.name)
          select(s.projects[0]);
      } else {
        const p = structuredClone(project),
          list =
            kind === "agents"
              ? p.agents
              : p.agents.find((a) => a.name === key)[kind];
        list.splice(
          list.findIndex((v) => v.name === name),
          1,
        );
        await save(p);
        if (kind === "agents") {
          setKey(p.agents[0].name);
          show(null);
        }
      }
    } catch (e) {
      fail(e);
    }
  }
  async function importZip(e) {
    const file = e.target.files[0];
    e.target.value = "";
    if (!file) return;
    try {
      const p = await api("import", "POST", file, true);
      if (state.projects.some((x) => x.name === p.name)) {
        const name = prompt("工程已存在，请为导入的副本命名", p.name + "-copy");
        if (!name) return;
        p.name = name;
      }
      if (
        !confirm(
          `导入 ${p.name} 中的 ${p.agents.length} 个智能体？仅导入可信资产。`,
        )
      )
        return;
      if (dirty) await save();
      await api("projects", "POST", p);
      await refresh();
      select(p);
      toast("导入成功");
    } catch (e) {
      fail(e);
    }
  }
  async function exportZip(name) {
    if (dirty && project.name === name) await save();
    download(await api("projects/" + name + "/zip"), name + ".zip");
  }
  const [title, Icon] = nav[page];
  function selectProject(p) {
    if (dirty && !confirm("放弃尚未保存的修改？")) return;
    select(p);
  }
  const list = state[page] || a?.[page] || [];
  return (
    <div className={"app " + (narrow ? "narrow" : "")}>
      <nav>
        <div className="brand">
          <svg viewBox="0 0 40 40">
            <path fill="#8467ff" d="M20 1 39 35H28L20 20l-8 15H1Z" />
            <path fill="#b5a7ff" d="M20 1 5 28l16-9 5-8Z" />
            <path fill="#fff" d="m20 27 5 8H15Z" />
          </svg>
          <strong>
            Atlas <span>Studio</span>
          </strong>
        </div>
        <div className="project">
          <FolderOpen />
          <select
            aria-label="当前工程"
            disabled={busy}
            value={project?.name || ""}
            onChange={(e) =>
              selectProject(
                state.projects.find((v) => v.name === e.target.value),
              )
            }
          >
            {state.projects.map((p) => (
              <option key={p.name}>{p.name}</option>
            ))}
          </select>
          <ChevronsUpDown />
        </div>
        {Object.entries(nav).map(([k, [label, I]], i) => (
          <React.Fragment key={k}>
            {[0, 5, 7].includes(i) && (
              <div className="group">
                {{ 0: "智能体开发", 5: "资源管理", 7: "工作空间" }[i]}
              </div>
            )}
            <button
              title={label}
              disabled={!a && (i < 5 || k === "monitor")}
              className={page === k ? "active" : ""}
              onClick={() => go(k)}
            >
              <I />
              <span>{label}</span>
            </button>
          </React.Fragment>
        ))}
        <div className="grow" />
        <div className="profile">
          <b>A</b>
          <div>
            Atlas Studio<small>v2.3.0</small>
          </div>
        </div>
      </nav>
      <main>
        <header className="top">
          <div className="row">
            <button
              title="收起侧边栏"
              className="icon"
              onClick={() => collapse(!narrow)}
            >
              <PanelLeft />
            </button>
            <i />
            <span>{project?.name || "工作空间"}</span>
            <ChevronRight />
            <b>{title}</b>
          </div>
          <div className="row">
            {project && (
              <>
                <span className="saved">
                  {dirty ? (
                    "● 未保存"
                  ) : (
                    <>
                      <Check />
                      已保存
                    </>
                  )}
                </span>
                <button
                  title="导出资产包"
                  onClick={() => exportZip(project.name).catch(fail)}
                >
                  <Download />
                  <span>导出</span>
                </button>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => save().catch(fail)}
                >
                  <Save />
                  保存
                </button>
              </>
            )}
          </div>
        </header>
        {page === "policies" && a ? (
          <Policies key={project.name + key} agent={a} change={change} />
        ) : page === "monitor" && project ? (
          <Monitor
            key={project.name}
            {...{ project, dirty, api, refresh, select, fail, toast }}
          />
        ) : page === "workflows" && a ? (
          <Workflows
            agent={a}
            {...{ flowName, setFlowName, open, remove, change, toast }}
            save={() => save().catch(fail)}
          />
        ) : page === "design" && a ? (
          <div className="workspace">
            <Designer
              key={key}
              {...{ agent: a, project, state, change, open, remove }}
            />
            <Debug
              key={project.name + "/" + a.name}
              local={state.runtime.engine === "quickjs"}
              agent={a}
              {...{ busy, record, run }}
              clear={() => show(null)}
            />
          </div>
        ) : (
          <div className="library">
            <header>
              <div>
                <h1>{title}</h1>
                <small>{tips[page]}</small>
              </div>
              <div className="row">
                {page === "projects" && (
                  <label className="button">
                    <Upload />
                    导入资产包
                    <input
                      type="file"
                      hidden
                      accept=".zip"
                      onChange={importZip}
                    />
                  </label>
                )}
                {page !== "runs" && (
                  <button className="primary" onClick={() => open(page)}>
                    <Plus />
                    新建{labels[page]}
                  </button>
                )}
              </div>
            </header>
            {list.length === 0 && (
              <div className="empty">
                <Icon />
                <h3>暂无{title}</h3>
              </div>
            )}
            {page === "runs"
              ? list.map((r) => (
                  <details key={r.id} className="resource">
                    <summary>
                      {r.key} · {new Date(r.start).toLocaleString()} ·{" "}
                      {r.error ? "失败" : "成功"}
                    </summary>
                    <Trace run={r} />
                  </details>
                ))
              : list.map((v) => (
                  <div key={v.name} className="resource row">
                    <span className={"tile " + page}>
                      <Icon />
                    </span>
                    <div className="grow">
                      <h3>{v.name}</h3>
                      <small>
                        {v.description ||
                          v.chat ||
                          (v.items
                            ? v.items.length + " 条问答 · " + v.model
                            : v.agents
                              ? v.agents.length + " 个智能体"
                              : v.kind)}
                      </small>
                    </div>
                    {page === "libraries" && (
                      <>
                        <button
                          onClick={() =>
                            searchFor({ name: v.name, query: "", results: [] })
                          }
                        >
                          <Search />
                          检索
                        </button>
                        <button
                          className="icon"
                          title="下载 JSON"
                          onClick={() =>
                            download(
                              new Blob([JSON.stringify(v, null, 2)]),
                              v.name + ".json",
                            )
                          }
                        >
                          <Download />
                        </button>
                      </>
                    )}
                    {page === "projects" ? (
                      <>
                        <button onClick={() => selectProject(v)}>
                          打开工程
                        </button>
                        <button
                          className="icon"
                          title="下载资产包"
                          onClick={() => exportZip(v.name).catch(fail)}
                        >
                          <Download />
                        </button>
                      </>
                    ) : (
                      !(page === "models" && v.name === "demo") && (
                        <button onClick={() => open(page, v)}>
                          <Pencil />
                          编辑
                        </button>
                      )
                    )}
                    {!(page === "models" && v.name === "demo") && (
                      <button
                        className="icon"
                        title="删除"
                        onClick={() => remove(page, v.name)}
                      >
                        <Trash2 />
                      </button>
                    )}
                  </div>
                ))}
          </div>
        )}
      </main>
      {form && (
        <Editor
          {...{ state, form, commit, agent: a }}
          close={() => edit(null)}
          fail={toast}
        />
      )}
      {search && (
        <Modal
          title={"向量检索 · " + search.name}
          close={() => searchFor(null)}
          action="检索"
          save={async () => {
            try {
              searchFor({
                ...search,
                results: await api(
                  "libraries/" + search.name + "/search",
                  "POST",
                  { query: search.query },
                ),
              });
            } catch (e) {
              fail(e);
            }
          }}
        >
          <input
            placeholder="输入问题"
            value={search.query}
            onChange={(e) => searchFor({ ...search, query: e.target.value })}
          />
          {search.results.map((r, i) => (
            <p key={i}>
              <b>
                {r.question} · {r.score.toFixed(3)}
              </b>
              <br />
              {r.answer}
            </p>
          ))}
        </Modal>
      )}
      {msg && (
        <div className="toast" onClick={() => notify("")}>
          {msg}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")).render(<App />);

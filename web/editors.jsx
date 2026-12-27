import React, { useState } from "react";
import {
  Plus,
  Trash2,
  ArrowUp,
  ArrowDown,
  X,
  Code2,
  Workflow,
  Database,
  BrainCircuit,
  Split,
  Repeat,
  Blocks,
  Upload,
} from "lucide-react";

export function Field({
  title,
  obj,
  k,
  change,
  kind = "text",
  options,
  placeholder,
  rows = 4,
  disabled = false,
}) {
  const props = {
    disabled,
    placeholder,
    value: obj[k] ?? "",
    onChange: (e) => {
      obj[k] = kind === "number" ? Number(e.target.value) : e.target.value;
      change();
    },
  };
  return (
    <label>
      {title}
      {options ? (
        <select {...props}>
          <option value="" disabled>
            请选择
          </option>
          {options.map((o) => (
            <option key={o.name ?? o} value={o.name ?? o}>
              {o.label ?? o.name ?? o}
            </option>
          ))}
        </select>
      ) : ["area", "code"].includes(kind) ? (
        <textarea {...props} className={kind} rows={rows} spellCheck="false" />
      ) : (
        <input {...props} type={kind} />
      )}
    </label>
  );
}
export function Modal({ title, close, children, save, action = "确定" }) {
  return (
    <div className="overlay">
      <section className="modal">
        <header>
          <h2>{title}</h2>
          <button className="icon" onClick={close}>
            <X />
          </button>
        </header>
        <div className="modalbody">{children}</div>
        <footer>
          <button onClick={close}>取消</button>
          <button className="primary" onClick={save}>
            {action}
          </button>
        </footer>
      </section>
    </div>
  );
}
export function Pick({ list, selected, change }) {
  return (
    <div className="pick">
      {list.length ? (
        list.map((n) => (
          <label key={n}>
            <input
              type="checkbox"
              checked={selected.includes(n)}
              onChange={(e) => {
                if (e.target.checked) selected.push(n);
                else selected.splice(selected.indexOf(n), 1);
                change();
              }}
            />
            {n}
          </label>
        ))
      ) : (
        <small>暂无可选项，请先创建资源。</small>
      )}
    </div>
  );
}

const types = {
  script: ["JS 脚本", Code2],
  knowledge: ["知识检索", Database],
  tool: ["工具", Blocks],
  workflow: ["子工作流", Workflow],
  llm: ["LLM", BrainCircuit],
  branch: ["条件分支", Split],
  loop: ["循环", Repeat],
};
function nodes(type) {
  return {
    type,
    ...({
      script: { code: "return input;" },
      loop: { times: 2, body: [] },
      branch: { condition: "return Boolean(input);", then: [], else: [] },
      llm: { prompt: "请总结用户的输入" },
    }[type] ?? { ref: "" }),
  };
}
function Steps({ steps, change, refs }) {
  const [type, set] = useState("script");
  return (
    <div className="steps">
      {steps.map((s, i) => {
        const [title, Icon] = types[s.type];
        const field = (k, title, kind = "code") => (
          <Field {...{ k, title, kind, change }} obj={s} rows={3} />
        );
        function move(to) {
          steps.splice(to, 0, ...steps.splice(i, 1));
          change();
        }
        return (
          <article className="node" key={i}>
            <header>
              <Icon />
              <b>
                {i + 1} · {title}
              </b>
              <span className="grow" />
              <button
                className="icon"
                disabled={!i}
                onClick={() => move(i - 1)}
              >
                <ArrowUp />
              </button>
              <button
                className="icon"
                disabled={i === steps.length - 1}
                onClick={() => move(i + 1)}
              >
                <ArrowDown />
              </button>
              <button
                className="icon"
                onClick={() => {
                  steps.splice(i, 1);
                  change();
                }}
              >
                <Trash2 />
              </button>
            </header>
            {s.type === "script" && field("code", "JavaScript")}
            {s.type === "llm" && field("prompt", "系统指令", "area")}
            {s.type === "branch" && field("condition", "判断条件 · JavaScript")}
            {s.type === "loop" && field("times", "重复次数（1–100）", "number")}
            {refs[s.type] && (
              <Field
                title="引用资源"
                obj={s}
                change={change}
                k="ref"
                options={refs[s.type]}
              />
            )}
            {["body", "then", "else"].map(
              (k, j) =>
                s[k] && (
                  <section key={k}>
                    <h4>{["循环体", "条件成立", "条件不成立"][j]}</h4>
                    <Steps steps={s[k]} {...{ change, refs }} />
                  </section>
                ),
            )}
          </article>
        );
      })}
      <div className="row">
        <select value={type} onChange={(e) => set(e.target.value)}>
          {Object.keys(types).map((k) => (
            <option key={k} value={k}>
              {types[k][0]}
            </option>
          ))}
        </select>
        <button
          onClick={() => {
            steps.push(nodes(type));
            change();
          }}
        >
          <Plus />
          添加节点
        </button>
      </div>
    </div>
  );
}
export const labels = {
  tools: "工具",
  workflows: "工作流",
  skills: "Skill",
  libraries: "知识库",
  models: "模型",
  projects: "工程",
  agents: "智能体",
};
export function Editor({ form, agent, state, close, commit, fail }) {
  const { kind, item, old } = form;
  const [, render] = useState(0);
  const change = () => render((n) => n + 1);
  const [busy, set] = useState(false);
  const field = (k, title, kind = "text", options, rows, placeholder) => (
    <Field
      {...{ k, title, kind, options, change, rows, placeholder }}
      obj={item}
      disabled={k === "name" && !!old}
    />
  );
  const refs = {
    tool: agent?.tools.filter((t) => kind !== "tools" || t.name !== item.name),
    workflow: agent?.workflows.filter(
      (t) => kind !== "workflows" || t.name !== item.name,
    ),
    knowledge: agent?.knowledge,
  };
  async function save() {
    if (busy) return;
    set(true);
    try {
      await commit(form);
      close();
    } catch (e) {
      fail(e.message);
    } finally {
      set(false);
    }
  }
  return (
    <Modal
      title={(old ? "编辑" : "新建") + labels[kind]}
      close={close}
      save={save}
      action={busy ? "保存中…" : "保存"}
    >
      {field(
        "name",
        "名称",
        "text",
        null,
        null,
        "英文字母开头，可使用数字、短横线和下划线",
      )}
      {["tools", "skills", "workflows"].includes(kind) &&
        field("description", "描述")}
      {kind === "tools" && (
        <>
          <label>
            执行方式
            <select
              value={item.kind}
              onChange={(e) => {
                item.kind = e.target.value;
                delete item.ref;
                delete item.code;
                if (item.kind === "script") item.code = "return input;";
                change();
              }}
            >
              {["script", "workflow", "tool"].map((k) => (
                <option value={k} key={k}>
                  {types[k][0]}
                </option>
              ))}
            </select>
          </label>
          {item.kind === "script"
            ? field(
                "code",
                "JavaScript · input 为入参，可调用 knowledge(name, query, k)",
                "code",
                null,
                9,
              )
            : field("ref", "引用目标", "text", refs[item.kind])}
        </>
      )}
      {kind === "skills" && (
        <>
          {field("version", "版本")}
          {field("markdown", "SKILL.md", "code", null, 12)}
        </>
      )}
      {kind === "workflows" && (
        <>
          <h3>执行流程</h3>
          <small>上一步的返回值作为下一步的 input。循环内可读取 index。</small>
          <Steps steps={item.steps} {...{ change, refs }} />
        </>
      )}
      {kind === "models" && (
        <>
          {field(
            "baseUrl",
            "OpenAI 兼容 API 地址",
            "url",
            null,
            null,
            "https://api.openai.com/v1",
          )}
          {field("chat", "对话模型 ID")}
          {field("embedding", "Embedding 模型 ID（可选）")}
          {field(
            "apiKey",
            "API Key",
            "password",
            null,
            null,
            old ? "同地址留空保留原密钥" : "可选",
          )}
          <small>密钥只保存在服务端，不进入资产包或沙箱。</small>
        </>
      )}
      {kind === "libraries" && (
        <>
          {field(
            "model",
            "向量模型",
            "text",
            state.models
              .filter((m) => m.embedding)
              .map((m) => ({
                name: m.name,
                label: m.name + " · " + m.embedding,
              })),
          )}
          <div className="row">
            <h3>问答条目 · {item.items.length}</h3>
            <span className="grow" />
            <label className="button">
              <Upload />
              导入 JSON / 文本
              <input
                hidden
                type="file"
                accept=".json,.txt,.md"
                onChange={async (e) => {
                  try {
                    const file = e.target.files[0];
                    if (!file) return;
                    const text = await file.text();
                    const raw = /\.(md|txt)$/i.test(file.name)
                      ? text
                          .split(/\n\s*\n/)
                          .flatMap(
                            (s) => s.trim().match(/[\s\S]{1,800}/gu) ?? [],
                          )
                          .map((v) => ({ question: v, answer: v }))
                      : JSON.parse(text);
                    const items = raw.items || raw;
                    if (
                      !Array.isArray(items) ||
                      !items.every(
                        (i) =>
                          typeof i?.question === "string" &&
                          typeof i?.answer === "string",
                      )
                    )
                      throw Error("需要 question 和 answer 字段");
                    item.items = items;
                    change();
                  } catch (e) {
                    fail(e.message);
                  }
                }}
              />
            </label>
          </div>
          {item.items.map((q, i) => (
            <div key={i} className="node">
              <header>
                <b>Q&A · {i + 1}</b>
                <button
                  className="icon"
                  onClick={() => {
                    item.items.splice(i, 1);
                    change();
                  }}
                >
                  <Trash2 />
                </button>
              </header>
              <Field obj={q} k="question" title="问题" change={change} />
              <Field
                obj={q}
                k="answer"
                title="回答"
                kind="area"
                change={change}
                rows={2}
              />
            </div>
          ))}
          <button
            onClick={() => {
              item.items.push({ question: "", answer: "" });
              change();
            }}
          >
            <Plus />
            添加问答
          </button>
        </>
      )}
    </Modal>
  );
}

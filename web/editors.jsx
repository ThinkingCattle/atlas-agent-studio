import React, { useState } from "react";
import { Plus, Trash2, X, Upload } from "lucide-react";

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

const toolKinds = { script: "JS 脚本", workflow: "工作流", tool: "工具" };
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
    workflow: agent?.workflows,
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
      action={
        busy
          ? "保存中…"
          : kind === "workflows" && !old
            ? "创建并打开画布"
            : "保存"
      }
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
                  {toolKinds[k]}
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

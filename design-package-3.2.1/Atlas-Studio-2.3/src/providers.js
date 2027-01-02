import { buildSystemPrompt } from "../sandbox/prompt.js";
import { query } from "./schema.js";
export const demo = {
  name: "demo",
  chat: "离线工具演示",
  embedding: "hash-512",
  baseUrl: "",
};
function normalize(vector) {
  if (!Array.isArray(vector) || !vector.every(Number.isFinite))
    throw Error("Embedding 返回格式错误");
  const length = Math.sqrt(vector.reduce((s, v) => s + v * v, 0));
  if (!length) throw Error("Embedding 向量为空");
  return vector.map((x) => x / length);
}
function localEmbedding(q) {
  const vector = new Array(512).fill(0);
  const chars = Array.from(q.toLowerCase().replace(/\s+/g, ""));
  for (let i = 0; i < chars.length; i++) {
    const a = chars[i].codePointAt(0);
    vector[a % 512]++;
    if (i) vector[(a * 37 + chars[i - 1].codePointAt(0)) % 512] += 1.5;
  }
  return normalize(vector);
}
async function api(model, path, body) {
  const res = await fetch(model.baseUrl.replace(/\/+$/, "") + path, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(50000),
    headers: {
      "Content-Type": "application/json",
      ...(model.apiKey ? { Authorization: "Bearer " + model.apiKey } : {}),
    },
    body: JSON.stringify(body),
  });
  if (!res.ok)
    throw Error(`模型 ${model.name} ${path} 返回 HTTP ${res.status}`);
  return res.json();
}
async function embed(model, texts) {
  if (!model?.embedding) throw Error("请配置 Embedding 模型");
  if (model.name === "demo") return texts.map(localEmbedding);
  const { data } = await api(model, "/embeddings", {
    model: model.embedding,
    input: texts,
  });
  if (data?.length !== texts.length) throw Error("Embedding 返回数量不一致");
  return data
    .sort((a, b) => a.index - b.index)
    .map((x) => normalize(x.embedding));
}
export async function indexLibrary(library, model) {
  const vectors = [];
  for (let i = 0; i < library.items.length; i += 32)
    vectors.push(
      ...(await embed(
        model,
        library.items.slice(i, i + 32).map((x) => x.question),
      )),
    );
  return {
    ...library,
    vectors,
    engine: [model.baseUrl, model.embedding].join("#"),
  };
}
export async function search(library, model, input) {
  const { query: q, k } = query.parse(input);
  if (!library || !model) throw Error("未找到知识库或模型");
  if (library.engine !== [model.baseUrl, model.embedding].join("#"))
    throw Error("Embedding 配置已变化，请重新保存知识库");
  const [vector] = await embed(model, [q]);
  return library.items
    .map((item, i) => {
      const v = library.vectors[i];
      if (v.length !== vector.length) throw Error("向量维度不匹配");
      return { ...item, score: v.reduce((s, n, j) => s + n * vector[j], 0) };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
export async function chat(
  model,
  { messages, tools },
  account = () => {},
  card,
) {
  if (!model) throw Error("请先配置 Agent 使用的模型");
  if (model.name === "demo") {
    const last = messages.at(-1);
    const text =
      typeof last.content === "string"
        ? last.content
        : last.content.map((p) => p.text).join("");
    if (last.role === "tool") return { content: text };
    const first =
      (card &&
        tools?.find((t) => t.function.name === "atlas_tool_" + card.tool)) ??
      tools?.find((t) => t.function.name.startsWith("atlas_tool_")) ??
      tools?.[0];
    if (!first) return { content: "离线演示 · " + text };
    return {
      tool_calls: [
        {
          id: "call_demo",
          type: "function",
          function: {
            name: first.function.name,
            arguments: JSON.stringify(
              card?.goals.length
                ? {
                    query: card.phrases[0],
                    mode: card.goals.length === 1 ? "single" : "separate",
                    goals: card.goals,
                  }
                : { query: card?.phrases[0] ?? text },
            ),
          },
        },
      ],
    };
  }
  // Host-resolved strict cards already name the one capability the model may
  // use. Without forcing that function, a live model may ignore the card and
  // ask a clarification, which the strict guard correctly rejects.
  const forced =
    card && tools?.find((t) => t.function.name === "atlas_tool_" + card.tool);
  const { choices, usage } = await api(model, "/chat/completions", {
    model: model.chat,
    messages,
    ...(tools?.length ? { tools } : {}),
    ...(forced
      ? {
          tool_choice: {
            type: "function",
            function: { name: forced.function.name },
          },
        }
      : {}),
    stream: false,
  });
  account(usage);
  const answer = choices?.[0]?.message;
  if (!answer) throw Error("模型没有返回消息");
  return answer;
}
export function bridge(agents, { libraries, models }, { meter, card } = {}) {
  let count = 0;
  return async ({ agent, op, args }) => {
    if (++count > 80) throw Error("超过模型及知识库调用上限");
    const config = agents.find((a) => a.name === agent);
    if (!config) throw Error("未知智能体");
    if (
      op === "knowledge" &&
      config.permissions.knowledge &&
      config.knowledge.includes(args.name)
    ) {
      const lib = libraries.find((l) => l.name === args.name);
      return search(
        lib,
        models.find((m) => m.name === lib?.model),
        { query: args.query, k: args.k },
      );
    }
    if (op === "chat") {
      // Agent calls always carry the filtered tools array, even if empty.
      // Workflow LLM nodes have their own instructions and do not pass tools.
      if (Object.hasOwn(args, "tools")) {
        const [first, ...rest] = args.messages;
        if (
          first?.role !== "system" ||
          first.content !== buildSystemPrompt(config) ||
          rest.some((m) => m.role === "system" || m.role === "developer")
        )
          throw Error("SystemPrompt 与基础配置不一致，请重新构建沙箱镜像");
      }
      const model = models.find((m) => m.name === config.model);
      meter?.before(model, args);
      return chat(
        models.find((m) => m.name === config.model),
        args,
        (usage) => meter?.after(usage),
        agent === agents[0].name ? card : null,
      );
    }
    throw Error("请求未获授权");
  };
}

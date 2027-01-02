// Minimal API client for the local agent-eval lab. No secrets are printed.
export const BASE = (process.env.EVAL_BASE || "http://127.0.0.1:8000/api/v1").replace(/\/$/, "");
export const PROJECT_CODE = process.env.EVAL_PROJECT_CODE || "atlas-studio-qa";
export const JUDGE_CODE = process.env.EVAL_JUDGE_CODE || "DEEPSEEK-FLASH-JUDGE";

export function asList(value) {
  if (Array.isArray(value)) return value;
  return value?.items || value?.data || [];
}

export async function api(method, path, body, token, projectId) {
  const headers = { Accept: "application/json" };
  if (token) headers.Authorization = "Bearer " + token;
  if (projectId) headers["X-Project-Id"] = String(projectId);
  if (body !== undefined) headers["Content-Type"] = "application/json";
  let lastError;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(BASE + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(120_000),
      });
      const text = await res.text();
      let data;
      try {
        data = JSON.parse(text);
      } catch {
        data = text;
      }
      if (!res.ok) {
        const detail = typeof data === "string" ? data : JSON.stringify(data);
        const err = new Error(`${method} ${path} -> HTTP ${res.status}: ${detail.slice(0, 500)}`);
        err.status = res.status;
        err.body = data;
        if (res.status >= 500 && attempt < 2) {
          lastError = err;
          await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
          continue;
        }
        throw err;
      }
      return { ok: true, status: res.status, data };
    } catch (error) {
      const network = /fetch failed|ECONNREFUSED|ECONNRESET|timeout|aborted/i.test(String(error));
      if (network && attempt < 2) {
        lastError = error;
        await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
        continue;
      }
      throw error;
    }
  }
  throw lastError || new Error("request failed");
}

export async function login() {
  const username = process.env.EVAL_USERNAME || "admin";
  const password = process.env.EVAL_PASSWORD || "admin123";
  const r = await api("POST", "/auth/login", { username, password });
  const token = r.data.access_token || r.data.token;
  if (!token) throw new Error("login did not return an access token");
  return token;
}

export async function listAll(path, token, projectId, pageSize = 200, maxPages = 50) {
  const items = [];
  let total = null;
  for (let page = 1; page <= maxPages; page++) {
    const sep = path.includes("?") ? "&" : "?";
    const r = await api("GET", `${path}${sep}page=${page}&page_size=${pageSize}`, undefined, token, projectId);
    const chunk = asList(r.data);
    items.push(...chunk);
    total = typeof r.data?.total === "number" ? r.data.total : items.length;
    if (items.length >= total || chunk.length === 0) break;
  }
  return { items, total };
}

export async function resolveProject(token) {
  // agent-eval 2.6.x requires a project context even for the project-list
  // bootstrap endpoints. Use an existing demo project (fresh demo seed has
  // id=1) or an explicit EVAL_BOOTSTRAP_PROJECT_ID, then resolve the lab
  // project by code from the returned membership list.
  let r;
  let lastError;
  const bootstrapIds = [
    process.env.EVAL_BOOTSTRAP_PROJECT_ID,
    "1",
  ].filter(Boolean);
  for (const id of bootstrapIds) {
    try {
      r = await api("GET", "/workspaces/projects", undefined, token, id);
      break;
    } catch (error) {
      lastError = error;
    }
  }
  if (!r) throw lastError || new Error("cannot bootstrap project context");
  const projects = asList(r.data);
  const project =
    projects.find((p) => p.code === PROJECT_CODE) ||
    projects.find((p) => p.code === "atlas-studio-qa") ||
    projects[0];
  if (!project) throw new Error("no project found on agent-eval; create/seed " + PROJECT_CODE);
  return project;
}

export async function resolveJudgeModel(token, projectId) {
  const { items } = await listAll("/models", token, projectId);
  const model =
    items.find((m) => m.code === JUDGE_CODE && (m.role || "").toUpperCase() === "JUDGE") ||
    items.find((m) => m.code === JUDGE_CODE) ||
    items.find(
      (m) =>
        (m.role || "").toUpperCase() === "JUDGE" &&
        /deepseek/i.test(`${m.code} ${m.model_name} ${m.provider}`) &&
        m.is_active !== false,
    );
  if (!model) throw new Error("no DeepSeek judge model found; expected " + JUDGE_CODE);
  return model;
}

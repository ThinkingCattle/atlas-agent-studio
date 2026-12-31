const $ = (selector, root = document) => root.querySelector(selector);

let state = null;
let pollTimer = null;
let logTimer = null;
let toastTimer = null;
const logCache = new Map();

const STATUS_TEXT = {
  passed: "通过",
  failed: "失败",
  running: "运行中",
  queued: "排队中",
};

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[ch]));
}

function fmtTime(iso) {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleString("zh-CN", {
      hour12: false,
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  } catch {
    return String(iso);
  }
}

function shortHash(hash) {
  if (!hash) return "-";
  return hash.slice(0, 12) + "…" + hash.slice(-4);
}

async function api(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({ error: response.statusText }));
  if (!response.ok) throw Error(data.error || "HTTP " + response.status);
  return data;
}

function toast(message, isError = false) {
  const el = $("#toast");
  el.textContent = message;
  el.className = "toast show" + (isError ? " error" : "");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (el.className = "toast"), 3200);
}

function showBanner(message) {
  const banner = $("#banner");
  if (!message) {
    banner.classList.add("hidden");
    banner.textContent = "";
    return;
  }
  banner.textContent = message;
  banner.classList.remove("hidden");
}

function jobOf(asset) {
  if (!asset.runningJobId || !state) return null;
  return state.jobs.find((job) => job.id === asset.runningJobId) || null;
}

function statusOf(asset) {
  const job = jobOf(asset);
  if (job) return job.status;
  return asset.lastRun ? asset.lastRun.status : null;
}

function statusText(status) {
  return status ? STATUS_TEXT[status] || status : "未运行";
}

function pill(status) {
  if (!status) return '<span class="pill">未运行</span>';
  return `<span class="pill ${esc(status)}">${esc(statusText(status))}</span>`;
}

function renderRuntime() {
  const runtime = state.runtime;
  const strip = $("#runtime-strip");
  const link = $("#runtime-link");
  if (!runtime) {
    strip.classList.add("hidden");
    link.classList.add("hidden");
    return;
  }
  link.href = runtime.url;
  link.classList.remove("hidden");
  const engine = runtime.opencode
    ? runtime.opencode.found
      ? `${(runtime.opencode.bin || "opencode").split(/[\\/]/).pop()}${runtime.opencode.version ? " · v" + runtime.opencode.version : ""}`
      : "未安装"
    : runtime.sandbox
      ? `沙箱池 ${runtime.sandbox.ready}/${runtime.sandbox.pools}`
      : "-";
  const batch = state.batchPlatform;
  if (batch) {
    const evalLink = $("#eval-link");
    evalLink.href = batch.url;
    evalLink.textContent = "agent-eval 批跑平台" + (batch.available ? "（在线）" : "（离线）") + " ↗";
  }
  strip.classList.remove("hidden");
  strip.innerHTML = `
    <div class="runtime-main">
      <span class="runtime-dot ${runtime.available ? "ok" : "off"}"></span>
      <div>
        <strong>${esc(runtime.name)}</strong>
        <p>${esc(runtime.description || "")}</p>
        <code class="runtime-url">${esc(runtime.url)}</code>
      </div>
    </div>
    <div class="runtime-stats">
      <span><em>状态</em>${runtime.available ? "在线" : "未启动"}</span>
      <span><em>版本</em>${esc(runtime.version || "-")}</span>
      <span><em>工程 / 资产</em>${runtime.assets ?? "-"}</span>
      <span><em>运行记录</em>${runtime.runs ?? "-"}</span>
      <span><em>模型 / 知识库</em>${runtime.models ?? "-"} / ${runtime.libraries ?? "-"}</span>
      <span><em>引擎</em>${esc(engine)}</span>
    </div>
    <a class="btn primary small" href="${esc(runtime.url)}" target="_blank" rel="noopener">打开 Atlas Studio（3000）↗</a>`;
}

function renderStats() {
  const s = state.stats;
  $("#stats").innerHTML = `
    <div class="stat"><span>当前资产包</span><strong>${s.assets}</strong></div>
    <div class="stat"><span>可批跑套件</span><strong>${s.runnable}</strong></div>
    <div class="stat good"><span>最近通过</span><strong>${s.passed}</strong></div>
    <div class="stat bad"><span>最近失败</span><strong>${s.failed}</strong></div>
    <div class="stat run"><span>运行中 / 排队</span><strong>${s.running} / ${s.queued}</strong></div>
    <div class="stat"><span>累计检查项</span><strong>${s.cases}</strong></div>`;
}

function renderAssetCard(asset) {
  const status = statusOf(asset);
  const busy = !!asset.runningJobId;
  const last = asset.lastRun;
  const reportButtons = (asset.reportFiles || [])
    .map(
      (file) => `
      <button class="btn small report report-btn" data-report="${esc(asset.id)}" data-index="${file.index}"
        ${file.exists ? "" : 'disabled title="报告尚未生成"'}>${esc(file.label)}</button>`,
    )
    .join("");
  const inventory = (asset.metrics || [])
    .map(
      ([label, value]) =>
        `<div class="metric"><span>${esc(label)}</span><strong>${esc(value)}</strong></div>`,
    )
    .join("");
  const runMetrics = last
    ? (last.metrics || [])
        .map((m) => `<span><em>${esc(m.label)}</em>${esc(m.value)}</span>`)
        .join("")
    : "";
  const files = (asset.files || [])
    .map(
      ([label, path]) =>
        `<li>${esc(label)}：<code>${esc(path)}</code></li>`,
    )
    .join("");
  const logText = logCache.get(asset.id) || "等待输出…";
  return `
  <article class="asset-card ${busy ? "running" : status === "failed" ? "failed" : status === "passed" ? "passed" : ""}" data-asset-card="${esc(asset.id)}">
    <div class="card-top">
      <div class="badge-row">
        <span class="badge">${esc(asset.type)}</span>
        <span class="badge format">${esc(asset.format)}</span>
      </div>
      ${pill(status)}
    </div>
    <h3>${esc(asset.name)}</h3>
    <p class="subtitle">${esc(asset.subtitle)}</p>
    <div class="tags">${(asset.tags || []).map((tag) => `<span class="tag">${esc(tag)}</span>`).join("")}</div>
    <p class="summary">${esc(asset.summary)}</p>
    <div class="metrics">${inventory}</div>

    <div class="suite">
      <div class="suite-head">
        <span class="suite-label">批跑套件 · ${esc(asset.suite?.name || "未配置")}</span>
        <span class="muted" style="font-size:11px">${asset.suite?.available ? "就绪" : "不可用"}</span>
      </div>
      <p>${esc(asset.suite?.description || "")}</p>
      <div class="card-actions">
        <button class="btn primary run-btn" data-run="${esc(asset.id)}" ${busy || !asset.suite?.available ? "disabled" : ""}>
          ${busy ? "批跑中…" : last ? "重新批跑" : "开始批跑"}
        </button>
        ${reportButtons}
        ${
          asset.runtimeAsset && state.runtime?.available
            ? `<a class="btn small ghost" href="${esc(state.runtime.url)}" target="_blank" rel="noopener" title="Studio 内工程: ${esc(asset.runtimeAsset)}">在 Studio 打开 ↗</a>`
            : ""
        }
      </div>
    </div>

    ${
      last
        ? `<div class="last-run ${esc(last.status)}">
            <div class="last-head">
              <span>最近批跑 ${last.seeded ? "（历史结果）" : ""}</span>
              <time>${esc(fmtTime(last.finishedAt))}</time>
            </div>
            <div class="run-metrics">${runMetrics || '<span class="muted">无明细</span>'}</div>
          </div>`
        : `<div class="last-run idle">尚未批跑。点击“开始批跑”执行套件；结果与报告会自动保存在本地。</div>`
    }

    <div class="log-wrap ${busy ? "" : "hidden"}" data-log-wrap="${esc(asset.id)}">
      <div class="log-head"><span>实时日志</span><span class="live-dot"></span></div>
      <pre id="log-${esc(asset.id)}" class="log">${esc(logText)}</pre>
    </div>

    <details class="details">
      <summary>路径、摘要与文件</summary>
      <ul>
        <li>位置：<code>${esc(asset.location)}</code></li>
        ${asset.imported ? `<li>导入副本：<code>${esc(asset.imported)}</code></li>` : ""}
        <li>版本：${esc(asset.version)} · SHA-256：<code title="${esc(asset.sha256)}">${esc(shortHash(asset.sha256))}</code></li>
        <li>归档存在：${asset.exists ? "是" : "否"}</li>
        ${files}
      </ul>
    </details>
  </article>`;
}

function renderAssets() {
  $("#assets").innerHTML = state.assets.map(renderAssetCard).join("");
  for (const asset of state.assets) {
    const job = jobOf(asset);
    if (job && logCache.get(asset.id)) {
      const pre = document.getElementById("log-" + asset.id);
      if (pre) {
        pre.textContent = logCache.get(asset.id);
        pre.scrollTop = pre.scrollHeight;
      }
    }
  }
}

function renderJobs() {
  const list = state.jobs || [];
  if (!list.length) {
    $("#jobs").innerHTML = '<div class="job-empty">暂无批跑任务。点击资产卡片上的“开始批跑”或“批跑全部”创建任务。</div>';
    return;
  }
  $("#jobs").innerHTML = list
    .slice(0, 12)
    .map((job) => {
      const result =
        job.summary && typeof job.summary.passed === "number"
          ? `${job.summary.passed}/${job.summary.total ?? "?"}`
          : job.summary?.metrics?.[0]?.value || "-";
      return `
      <div class="job-row">
        <span class="job-time">${esc(fmtTime(job.finishedAt || job.startedAt || job.queuedAt))}</span>
        <div class="job-name">
          <strong>${esc(job.assetName)}</strong>
          <span>${esc(job.suiteName)} · ${esc(job.id)}</span>
        </div>
        ${pill(job.status)}
        <div class="job-result">
          ${esc(result)}
          <button class="btn small ghost" data-joblog="${esc(job.id)}">日志</button>
        </div>
      </div>`;
    })
    .join("");
}

function render() {
  if (!state) return;
  $("#platform-desc").textContent = state.platform.description;
  $("#server-time").textContent = "服务时间 " + fmtTime(state.platform.time);
  $("#footer-node").textContent = "Node " + state.platform.node;
  renderRuntime();
  renderStats();
  renderAssets();
  renderJobs();
}

async function pollActiveLogs() {
  if (!state) return;
  const busy = state.assets.filter((asset) => asset.runningJobId);
  for (const asset of busy) {
    try {
      const data = await api(
        "/api/jobs/" + encodeURIComponent(asset.runningJobId) + "?lines=160",
      );
      const text = data.log || "等待输出…";
      logCache.set(asset.id, text);
      const pre = document.getElementById("log-" + asset.id);
      if (pre) {
        const nearBottom =
          pre.scrollHeight - pre.scrollTop - pre.clientHeight < 48;
        pre.textContent = text;
        if (nearBottom) pre.scrollTop = pre.scrollHeight;
      }
    } catch {}
  }
}

function schedule(busy) {
  clearTimeout(pollTimer);
  pollTimer = setTimeout(() => loadState(true), busy ? 1200 : 5000);
  if (busy) {
    if (!logTimer) logTimer = setInterval(pollActiveLogs, 1000);
  } else if (logTimer) {
    clearInterval(logTimer);
    logTimer = null;
  }
}

async function loadState(silent = false) {
  try {
    const next = await api("/api/state");
    state = next;
    showBanner("");
    render();
    const busy = state.stats.running > 0 || state.stats.queued > 0;
    schedule(busy);
    if (busy) pollActiveLogs();
  } catch (error) {
    showBanner(
      "无法连接 GDE 平台服务：" + error.message + "（请确认启动窗口仍在运行）",
    );
    schedule(false);
  }
}

async function runAsset(assetId) {
  try {
    const result = await api("/api/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ assetId }),
    });
    logCache.set(assetId, "任务已创建，等待日志…");
    toast("已开始批跑：" + result.job.assetName + " · " + result.job.suiteName);
    await loadState();
  } catch (error) {
    toast(error.message, true);
    await loadState();
  }
}

async function runAll() {
  try {
    const result = await api("/api/run-all", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    if (!result.jobs.length) toast("没有可批跑的资产包（可能正在运行中）");
    else toast("已排队 " + result.jobs.length + " 个批跑任务，将顺序执行");
    await loadState();
  } catch (error) {
    toast(error.message, true);
    await loadState();
  }
}

function openDialog(label, title, meta, body) {
  $("#report-label").textContent = label;
  $("#report-title").textContent = title;
  $("#report-meta").textContent = meta;
  $("#report-body").textContent = body;
  const dialog = $("#report-dialog");
  if (!dialog.open) dialog.showModal();
  $("#report-body").scrollTop = 0;
}

async function openReport(assetId, index) {
  const asset = state.assets.find((item) => item.id === assetId);
  try {
    const data = await api(
      "/api/report?asset=" + encodeURIComponent(assetId) + "&index=" + index,
    );
    openDialog(
      data.label,
      asset ? asset.name : assetId,
      data.path + " · " + data.size + " bytes · 更新于 " + fmtTime(data.updatedAt),
      data.text,
    );
  } catch (error) {
    toast(error.message, true);
  }
}

async function openJobLog(jobId) {
  try {
    const data = await api("/api/jobs/" + encodeURIComponent(jobId) + "?lines=800");
    const job = data.job;
    openDialog(
      "批跑日志",
      job.assetName + " · " + job.suiteName,
      job.id + " · " + statusText(job.status) + " · " + fmtTime(job.finishedAt || job.startedAt),
      data.log || "（无日志）",
    );
  } catch (error) {
    toast(error.message, true);
  }
}

$("#assets").addEventListener("click", (event) => {
  const runBtn = event.target.closest(".run-btn");
  if (runBtn && !runBtn.disabled) {
    runAsset(runBtn.dataset.run);
    return;
  }
  const reportBtn = event.target.closest(".report-btn");
  if (reportBtn && !reportBtn.disabled) {
    openReport(reportBtn.dataset.report, Number(reportBtn.dataset.index));
  }
});
$("#jobs").addEventListener("click", (event) => {
  const btn = event.target.closest("[data-joblog]");
  if (btn) openJobLog(btn.dataset.joblog);
});
$("#run-all-btn").addEventListener("click", runAll);
$("#refresh-btn").addEventListener("click", () => loadState(true));
$("#refresh-jobs-btn").addEventListener("click", () => loadState(true));
$("#dialog-close").addEventListener("click", () => $("#report-dialog").close());
$("#report-dialog").addEventListener("click", (event) => {
  if (event.target.id === "report-dialog") $("#report-dialog").close();
});

loadState();

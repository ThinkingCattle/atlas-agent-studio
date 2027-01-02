# Atlas Parallel Lab · 本地 DeepSeek + agent-eval 验证运行说明

本目录是 `design-package-3.2.1/Atlas-Parallel-Lab` 验证用的本地接线，不修改设计包的规划/守卫逻辑。详细结果见 [`reports/atlas-parallel-lab-agent-eval.md`](../../../../reports/atlas-parallel-lab-agent-eval.md)。

## 当前接线

| 服务 | 地址 | 说明 |
| --- | --- | --- |
| DeepSeek 规划适配器 | `http://127.0.0.1:18544/v1` | 把 Qwen/llama-server 请求转为 DeepSeek JSON Object；Key 来自 `runtime/secrets/deepseek.key` |
| BGE 向量服务 | `http://127.0.0.1:18548` | `Xenova/bge-small-en-v1.5` ONNX fp32，384 维、CLS、归一化 |
| 受信读取/解析宿主 | `http://127.0.0.1:3440` | 运行真实检索、DeepSeek 规划、守卫与 DuckDB/LadybugDB 核账 |
| Atlas Studio 2.3 | `http://127.0.0.1:3010` | 加载 `AtlasParallel/EnterpriseRecall`，QuickJS，role=finance，`ATLAS_RESOLVE_MS=150000` |
| agent-eval | `http://127.0.0.1:8000`，前端 `:5173` | 环境 **#33**，12 条用例 `PARALLEL-DS-01`…`12`，完整批跑任务 **#90** |

密钥文件（仅在 `runtime/secrets/`，不可提交）：`parallel-lab-admin.token`、`parallel-lab-run.token`、`parallel-lab-read.token`、`deepseek.key`。本目录的 JSON/JSONL 证据不包含这些值。

## 启动（本地后台运行，无弹出窗口）

需先启动 agent-eval 本地栈（PostgreSQL、Redis、API、worker、前端 5173）：

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File D:\GitSpace\Atlas\runtime\agent-eval\start-all.ps1
```

在后台任务/隐藏终端中分别启动以下进程。`$node` 与 `$dlls` 使用本机已验证路径；LadybugDB 需要 OpenSSL 3 DLL 在 `PATH` 中。

```powershell
$node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
$dlls = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\python\DLLs'
$env:PATH = "$dlls;C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin;$env:PATH"
Set-Location D:\GitSpace\Atlas
```

1）规划适配器（后台）：

```powershell
& $node D:\GitSpace\Atlas\runtime\integration\atlas321\parallel-deepseek-planner.mjs
```

2）BGE 向量服务（后台；首次会下载约 134 MB 模型到 `parallel-lab/models/`）：

```powershell
Set-Location D:\GitSpace\Atlas\runtime\integration\atlas321\parallel-embed
& $node embed-server.mjs
```

3）受信读取宿主（后台）：

```powershell
Set-Location D:\GitSpace\Atlas
$env:ATLAS_PLANNER_URL = 'http://127.0.0.1:18544/v1/chat/completions'
$env:ATLAS_PLANNER_MODEL = 'deepseek-flash'
$env:ATLAS_EMBED_URL = 'http://127.0.0.1:18548/v1/embeddings'
& $node D:\GitSpace\Atlas\runtime\integration\atlas321\parallel-lab-read-service.mjs
```

4）Studio 2.3（后台）：

```powershell
& $node D:\GitSpace\Atlas\runtime\integration\atlas321\parallel-lab-studio.mjs
```

初始化令牌与 `read-policy.json`（已存在则保留）：

```powershell
& $node D:\GitSpace\Atlas\runtime\integration\atlas321\parallel-lab-setup.mjs
```

## 导入、注册、建用例、批跑

以下脚本均从仓库根目录运行，顺序执行：

```powershell
# 导入并保存 AtlasParallel（幂等；Studio 必须在 3010 运行）
& $node runtime\integration\atlas321\parallel-lab-import.mjs

# 首次注册环境（官方 register.mjs 包装；binding 已存在时会拒绝覆盖）
& $node runtime\integration\atlas321\parallel-lab-register.mjs

# 创建/复核 12 条用例（已存在则复用并确保 atlas_args="{}"）
& $node runtime\integration\atlas321\parallel-lab-platform-cases.mjs

# 创建并轮询新的真实 agent-eval 任务
& $node runtime\integration\atlas321\parallel-lab-platform-run.mjs --label batch --new
```

单个问题直连 Studio（仅调试，不产生平台记录）：

```powershell
& $node runtime\integration\atlas321\parallel-lab-run-once.mjs "How much extra did we get hit for going beyond our plan in November?"
```

## 产物

- 绑定：`runtime/integration/atlas321/parallel-lab/atlas.binding.json`
- 用例：`runtime/integration/atlas321/parallel-lab/cases.json`
- 本次批跑：`platform-results-batch.json`、`platform-analysis-batch.json`、`platform-task-batch.json`
- 保留的试跑：`platform-results-pilot.json`（修正后的 1 条 PASS）；任务 #88 因缺少 `atlas_args` 为无效试跑，不计入
- 日志：`runtime/integration/atlas321/parallel-lab/logs/`（`planner-calls.jsonl`、`embed-calls.jsonl`、`read-service.jsonl`、`platform-batch.log` 等）
- Studio 数据：`runtime/integration/atlas321/parallel-lab/studio-data/`（含运行记录；不要提交到 Git）

## 注意

- 改动 `AtlasParallel` 资产、read-policy、角色或引擎会改变 Studio 目标 revision，旧环境绑定不会自动跟随；需要重新注册环境并重跑。
- 12 条结果只对应一次本地批跑；失败题、模型波动和 12 条样本的边界见报告第 5 节。
- 不要把 `runtime/secrets/`、`studio-data/`、`models/` 或 `node_modules` 提交进 Git。

# Atlas 最新代码 / Agent 资产 / 自优化工具 / 测试数据 / 报告 Git 交付清单

- 整理时间：2027-01-02（Asia/Shanghai）
- 源快照：`D:\GitSpace\Atlas` 根目录，本地分支 `main`，提交 `8b92a24`（905 个文件，约 78.4 MB）
- 交付目标：`ThinkingCattle/atlas-agent-studio` 仓库的新分支 **`atlas-lab-3.2.1`**（以 `57db1ad` 为基线，包含服务改动 `fb259ac` 与本次 3.2.1 交付；不修改 `main`）
- 推送状态：**已推送**到 `ThinkingCattle/atlas-agent-studio` 的 `atlas-lab-3.2.1` 分支，首笔交付提交 `078b81a83fe43d0c5c9cd39afaa9f95ffc554766`；`main` 保持 `57db1ad` 未动。详见第 6 节。

## 1. 交付范围

| 目录 / 文件 | 文件数 | 大小 | 内容 |
| --- | ---: | ---: | --- |
| [design-package-3.2.1/](../design-package-3.2.1) | 586 | 约 26.9 MB | 最新 3.2.1 工作包：`Atlas-Studio-2.3`（源码、构建产物、测试、文档、示例）、`Hybrid-Billing`（中英文数据层、执行引擎、469 条用例与离线/live 结果，约 22.4 MB）、`Atlas-Parallel-Lab`（主 Agent/五路检索/置信度/严格守卫/回放/测试/经验）、`Atlas-Model-Trial`、`Atlas-Optimizer-2.1`、`SHA256SUMS.txt` |
| [reports/](.) | 16 | 约 0.35 MB | 全部评测、接入、集成、旧平台、查询服务、设计对照与本交付说明（见第 2 节） |
| [runtime/integration/](../runtime/integration) | 204 | 约 11.5 MB | 3.2.1 离线/live/合并结果、逐题明细、DeepSeek 回环代理与调用日志、Parallel Lab 12 条平台结果与日志、旧 100 条真实使用评测集与状态、平台 113 条用例快照 |
| [runtime/studio/](../runtime/studio) | 41 | 约 0.7 MB | 旧 Studio 启动/运行脚本、资产导入 JSON、运行记录与日志（不含 sessions/sandbox-deps） |
| [runtime/query/](../runtime/query) | 27 | 约 0.3 MB | 8004–8007 查询服务脚本、冒烟脚本、结果与日志 |
| [runtime/agent-eval/](../runtime/agent-eval) | 25 | 约 0.9 MB | 平台启动/健康/停止脚本、`scripts/` 工具链、OpenAPI 与字段清单；**不含令牌、口令、数据库、日志、traces、tmp** |
| [patches/](../patches) | 1 | 约 66 KB | `atlas-agent-studio` 查询服务与 SQL 模拟器改动的可应用补丁（来自其本地提交 `fb259ac`） |
| 根目录文件 | 4 | 约 37.7 MB | `README.md`、`Atlas-Review.md`、`Atlas-Hybrid-Billing-Windows-x64.zip`（3.2.1 原始输入包 35.3 MB）、`Atlas-Parallel-Lab.zip`（最新设计原始输入包 2.33 MB） |
| `.gitignore` | 1 | — | 密钥、依赖、缓存、会话、模型权重、旧包与外部仓库的忽略规则 |

> 主仓库首次提交共 **905 个文件、约 78.4 MB**（含上面两个原始 ZIP）。`design-package-3.2.1` 中 `Atlas-Studio-2.3/dist` 与 `Atlas-Optimizer-2.1/checks` 虽被子目录 `.gitignore` 覆盖，已显式强制加入，保证构建产物与检查结果随仓库交付。

### 1.1 Agent 资产包

已包含的可导入/可验证资产：

- `design-package-3.2.1/Atlas-Parallel-Lab/studio/AtlasParallel.zip`（34 个逻辑条目，`AtlasParallel/EnterpriseRecall`）
- `design-package-3.2.1/Atlas-Studio-2.3/examples/Atlas.zip`、`Atlas43Lab.zip`
- `design-package-3.2.1/Hybrid-Billing/next/artifacts/AtlasNext.zip`（及 `unpacked/` 源码）
- `runtime/studio/imports/*.json`（旧 Studio 的 AtlasEnterprise / TelecomAtlas / Atlas43Lab 等导入工程）
- 旧主仓库 `atlas-agent-studio` 中的 `atlas-platform/agent-assets/**` 仍在该独立仓库与上游远端历史中，未重复复制到本仓库。

### 1.2 自优化工具

- 完整 `design-package-3.2.1/Atlas-Optimizer-2.1/`：`atlas.mjs`、`core/`、`evolution/`、`adapters/`、`src/`、`tests/`、`reference42/`、`cases/`、`reports/`、`checks/`、`迁移与自优化.md` 等。
- 该工具在 3.2.1 的实测证据：单测 19/19、经验入库 114 对/9 修复/7 卡、178 条用例加载 178/178、迁移退出码 0；详见 [3.2.1 离线报告](atlas-3.2.1-simulation.md) 与 `runtime/integration/atlas321/optimizer-*.log`。
- Parallel Lab 的经验导出（23 条 review-only lessons）在 `design-package-3.2.1/Atlas-Parallel-Lab/results/lessons.jsonl`，优化器说明见其 `optimizer/memory.mjs` 与 `README.md`。

### 1.3 测试用例与真实数据

- **3.2.1 全量**：469 条交互（240 客户原问、15 续答、64 迁移、12 部门/请求、42 压力、32 追加、40 冻结后、S01 24）；离线 461/469，live 452/469；与旧电信 76 条合并为 545 条唯一交互，线上/离线混合口径分别为 535/545 与 526/545。数据在 `Hybrid-Billing/customer-lab`、`Hybrid-Billing/next/eval`、`Hybrid-Billing/next/release`、`runtime/integration/atlas321/merged-*` 与 `live-strict-results/`。
- **Parallel Lab**：12 条完整金标（596–607）、平台任务 #90 的 12 条执行；11 PASS/1 FAIL=91.67%，严格计划+答案 11/12；证据在 `runtime/integration/atlas321/parallel-lab/`。
- **旧真实使用集**：100 条（企业 24 + 电信 76），任务 #86/#87 实测 92/100；数据在 `runtime/integration/suite-manifest.jsonl` 与 `eval-batch-usage-state.json`。
- **当前 agent-eval 平台快照**：113 条用例、4 个环境、8 个任务、5 个裁判模型（含 2 个 mock）；已导出至 [platform-snapshot-2027-01-02.json](../runtime/integration/exports/platform-snapshot-2027-01-02.json)，不含密钥值、令牌和运行数据库。
- **测试代码**：`Atlas-Studio-2.3/test/*.test.js`（30/30）、`Atlas-Parallel-Lab/tests/lab.test.mjs`（11/11）、`Atlas-Optimizer-2.1/tests/*.test.mjs`（19/19）、`Hybrid-Billing/next/eval/contracts.test.mjs`；优化器/回放的测试与验收日志见 `runtime/integration/atlas321/`。

## 2. 报告清单

- [Parallel Lab · DeepSeek + agent-eval 验证报告](atlas-parallel-lab-agent-eval.md)（最新：环境 #33、任务 #90、12 条结果）
- [Atlas-Parallel-Lab 并入 3.2.1 报告](atlas-parallel-lab-integration.md)
- [Atlas 3.2.1 真实 DeepSeek live 报告](atlas-3.2.1-live-deepseek.md)
- [Atlas 3.2.1 离线 QuickJS 报告](atlas-3.2.1-simulation.md)
- [旧真实使用评测集](real-usage-suite.md)、[旧真实使用批跑报告](eval-batch-usage.md)、[ONTO 移除前 402 条基线](eval-batch-full.md)、[定向复跑](eval-retry-error.md)、[16 条试点](pilot-batch.md)、[ONTO 移除记录](onto-case-removal.md)
- [设计包 vs 代码对照](design-vs-code.md)、[Studio 运行证据](studio-runtime.md)、[agent-eval 无 Docker 本地栈](eval-infra.md)、[查询服务验证](query-services.md)、[PostgreSQL 后台窗口修复](pg-window-fix.md)

## 3. 独立 Git 仓库与补丁

`atlas-agent-studio` 与 `agent-eval` 是独立的上游 Git 仓库，根仓库不把它们作为普通目录重复提交。

- **`atlas-agent-studio`**：原 `main` 停在 `57db1ad`，工作区有 4 个已修改服务文件和 3 个新文件（SQL 模拟器、README）。已在本地新建并切换到分支 **`atlas-lab-3.2.1`**，提交 **`fb259ac3b0818dc4993aa3a5d938b989f359ce0c`**（`Add SQL simulator and harden query services for Atlas lab`，9 文件 +1275/−22）。补丁已放入本仓库 [patches/atlas-agent-studio-services-2027-01-02.patch](../patches/atlas-agent-studio-services-2027-01-02.patch)，可在 `57db1ad` 上 `git am`。
- **`agent-eval`**：第三方上游仓库（`LiZheng0613/agent-eval`），本次未改业务代码，未提交；其工作区有两个未跟踪的 pnpm 锁文件，未纳入本交付。
- 旧 Studio 服务分支 `atlas-lab-3.2.1` 目前也是**仅本地提交**，未推送。

## 4. 明确排除的内容

| 排除项 | 原因 |
| --- | --- |
| `runtime/secrets/`（DeepSeek Key、3 个本地令牌文件） | 密钥与认证信息，绝不提交 |
| `runtime/agent-eval/admin.token`、`pg-superuser-password.txt`、`local-state.json`、`backend/.env`、数据库、日志、traces、tmp | 本地运行凭据与状态 |
| `runtime/db/`（PostgreSQL/Redis 二进制与数据目录，约 1.6 GB） | 运行环境，不是源码/评测数据 |
| `runtime/studio/sessions/`、`runtime/studio/sandbox-deps/`（约 285 MB）与模型权重 `runtime/integration/atlas321/parallel-lab/models/`（约 128 MB） | 可重建的临时会话、依赖与下载权重 |
| `runtime/integration/atlas321/live-sessions/`（4,913 文件，约 2.2 GB） | 模型运行临时沙箱与会话缓存 |
| `runtime/integration/atlas321/parallel-lab/studio-data/` | 含运行 sqlite 的本地 Studio 状态；结果已另存 JSON |
| 所有 `node_modules/`、`.pnpm-store/`、`.runtime/`、`.data/`、`__pycache__/`、`*.pyc` | 依赖、构建/运行缓存 |
| 第三方 `agent-eval` 仓库本身 | 独立上游仓库；本交付只包含其运行脚本、平台数据快照与结果，不复制其源码 |
| `/design-package/`（旧 3.1 设计包）与 `/design-package-parallel-lab/`（最新实验原始解压副本） | 旧版本或与 `design-package-3.2.1/` 重复的输入副本 |
| `runtime/compare/`（约 38 MB，旧设计对照环境） | 旧对照环境，报告与最终结果已保留 |
| `runtime/studio/studio.pid`、`runtime/query/run/` | 运行 PID 状态 |

说明：第 1 节的根目录 ZIP 是原始输入包，保留用于可追溯性；如只需要源码与结果，可在后续提交中移除。

## 5. 安全检查

- 对 **905 个已暂存文件**与 **6 个 ZIP 归档**（含 4,293 条目的 3.2.1 原始输入包）做精确值扫描：DeepSeek Key、3 个 `parallel-lab-*` 令牌、`sk-`/`ghp_`/`github_pat_`/AWS Key/私钥头部模式，**命中 0**。
- 暂存区不含 `runtime/secrets`、数据库、模型权重、会话缓存或外部仓库。
- 仓库仍包含 local 演示默认口令 `admin` / `admin123`（README、历史报告、平台启动/冒烟脚本、旧的 `eval-client.mjs`）。它是仅绑定回环地址的本地演示账号，不是生产密钥；**若仓库要公开，请先改密并清理历史，或保持私有**。生产凭据和 DeepSeek Key 从未写入任何报告或提交对象。

## 6. 推送结果与校验

- **远端地址**：`git@github.com:ThinkingCattle/atlas-agent-studio.git`（HTTPS fetch 仍为 `https://github.com/ThinkingCattle/atlas-agent-studio.git`）。
- **目标分支**：`atlas-lab-3.2.1`（新分支，不改 `main`）。
- **推送结果**：成功；`git ls-remote` 返回 `078b81a83fe43d0c5c9cd39afaa9f95ffc554766 refs/heads/atlas-lab-3.2.1`，与本地交付提交一致；`refs/heads/main` 仍为 `57db1ad75f0b65d344acb5b8b472d07026244b46`。
- **SSH 认证**：使用本机专用 Ed25519 key `C:\Users\WIN\.ssh\id_ed25519_atlas`，公钥已添加到 GitHub 账号；私钥未进入仓库或日志。`ssh -T git@github.com` 返回 `Hi ThinkingCattle! You've successfully authenticated`。
- **分支内容**：`57db1ad` → `fb259ac`（查询服务与 SQL 模拟器）→ `078b81a`（3.2.1 交付），本清单随后另有仅更新推送状态的文档提交。
- **本地备份**：根目录快照仓库提交 `8b92a24`（`D:\GitSpace\Atlas`，905 文件）与 `D:\GitSpace\Atlas-delivery-2027-01-02.bundle` 仍保留。
- **后续操作**：可在 GitHub 上对 `atlas-lab-3.2.1` 发起 PR 评审后合并；本次没有改动 `main`，也没有创建 GitHub Release。根目录快照与 bundle 是附加本地备份，不替代远端分支。

# GDE 批跑平台

面向本地工作区的资产包总览与批跑控制台：自动发现 `D:\Atlas` 与 `D:\Atlas-Agent` 当前资产包，展示格式、规模、历史结果，并可按资产一键批跑、查看实时日志与报告。

## 启动

```powershell
# 使用随包 Node 24（或系统 node >= 24）
& "D:\Atlas\Atlas-Optimizer-1.0\AtlasOptimizer\runtime\node.exe" server.mjs
# 或：npm start
```

默认监听 `http://127.0.0.1:4310/`（仅回环地址，无外部依赖；可用 `GDE_PORT` 覆盖端口）。浏览器打开控制台输出的地址即可。服务启动后会把 PID/URL 写入 `.gde/server.json`。

## 当前登记资产（registry.json）

| 资产包 | 形态 | 批跑套件 |
| --- | --- | --- |
| Atlas43Lab · EnterpriseCare43 | atlas-legacy-archive/v1 | `autoopt run`：导入校验、37 项审计、配对回放、路径择优与经验建议 |
| telecom_billing_ontology_neo4j | 120 实体本体 + 数据 | `run-suite all`：581 条用例批跑 + 5 个别名自优化 + 经验包 |
| TelecomAtlas · Atlas Optimizer 1.0 | Atlas v1 归档 + 本地优化器 | 独立副本 `practice evaluate/report`：5/5、10/10、331/331 |
| AtlasEnterprise · EnterpriseCare 2.1 | Atlas 归档（基线 + 候选） | `node --test`：核心/优化器/记忆 22 项测试 |
| telecom-billing · Atlas Agent 本地示例 | atlas-studio/v1 | `atlas simulate`：451 项检查（57 4.2 协议 + 390 电信协议 + E2E + 自优化门禁） |

所有批跑均只读本地文件并在各自工作目录输出报告；不联网、不调用模型、不自动发布。

## 工作方式

- 服务只读 `registry.json` 与已有报告；任务由 `POST /api/run` / `POST /api/run-all` 触发，子进程输出实时写入 `.gde/logs/<jobId>.log`。
- 最近结果保存在 `.gde/state.json`，任务摘要保存在 `.gde/jobs.json`；重启后会保留历史并把运行中任务标记为“服务重启中断”。
- 报告通过 `GET /api/report?asset=<id>&index=<n>` 读取，只允许读取登记在 `registry.json` 中 `suite.reportFiles` 的文件。
- 所有 Runner 位于 `runners/`：`optimizer.mjs`（复制到 `runtime/atlas-optimizer-work` 运行，避免改动原包）、`enterprise.mjs`、`atlas-agent-sim.mjs`。
- 安全边界：仅监听 `127.0.0.1`，请求体限制 64 KB，报告单文件限制 2 MB，无鉴权，供本机单人使用；不要暴露到公网。

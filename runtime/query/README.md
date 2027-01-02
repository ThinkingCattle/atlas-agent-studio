# runtime/query — 查询与仿真服务运行脚本

本目录管理 Atlas 本地四个查询/仿真服务的启动、停止、状态检查与可重复冒烟测试：

| 服务 | 端口 | 目录（`atlas-agent-studio/atlas-platform/services/`） | 数据/依赖 | 测试 |
| --- | ---: | --- | --- | --- |
| telecom-cypher-service（只读 Cypher 仿真） | 8004 | `telecom-cypher-service` | `agent-assets/ontology`（360 节点 / 94 边） | `smoke-cypher.mjs`、`smoke-agent.mjs` |
| ontology-eval-adapter（本体用例适配器） | 8005 | `ontology-eval-adapter` | `test-suite/ontology-test-suite` + 本体 zip + `engine.mjs` | `smoke-cypher.mjs` |
| cypher-agent-service（真实 NL→Cypher 代理） | 8006 | `cypher-agent-service` | 8004 + DeepSeek `deepseek-flash`（`/v1`） | `smoke-agent.mjs` |
| sql-simulator（只读 SQL 仿真，新增） | 8007 | `sql-simulator` | `agent-assets/ontology`（167 张 SQLite 表） | `smoke-sql.mjs` |

未占用 3000/8000/5432/6379；不需要 8008。未修改 `agent-eval`、Studio `.data`、`design-package/Hybrid-Billing` 或本体数据。

## 一键启动 / 停止 / 状态

```powershell
# 推荐之一：在独立终端前台保持 + 崩溃自动重启（Ctrl+C 结束）
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\serve-all.ps1

# 或：只启动一轮（脚本返回后子进程是否存活取决于所在终端/任务；见下方「DSH 注意事项」）
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\start-all.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\status.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\stop-all.ps1
```

单个服务：`start-cypher.ps1`（8004）、`start-sql.ps1`（8007）、`start-ontology.ps1`（8005）、`start-agent.ps1`（8006）。

脚本行为：

- 自动使用 Node 24：`DSH_NODE_EXE` 环境变量优先，否则默认 `C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe`（本机 node 不在 PATH）。
- 启动前检查端口是否已被占用（TCP 探测，避免 8004-8007 冲突）；已在运行则复用。
- 后台启动 node，PID 写入 `runtime/query/run/<name>.pid`；stdout/stderr 写入 `runtime/query/logs/<name>.out.log` / `.err.log`。
- 等待 `GET /health` 通过后再返回；失败时打印 stderr 尾部。
- `stop-all.ps1` 只停止 PID 文件记录且看起来是我们的 node 进程，然后删除 PID 文件。

### DSH 注意事项（重要）

在 DSH 工具里，**每次前台命令结束时该命令的整个子进程树会被清理**：普通 `Start-Process` 启动的服务在命令返回后立即退出；WMI `Win32_Process.Create`、`schtasks`、`Register-ScheduledTask` 在本机当前权限下均被拒绝访问，explorer 也不可用。因此：

- 在 DSH 内请用 `run_in_background: true` 运行长驻的 `serve-all.ps1`（内部拉起四个服务并每 5 秒检测/重启）。本次实测该方式可让 8004/8005/8006/8007 跨多次工具调用稳定在线。
- `start-all.ps1` 适合交互式终端/计划任务等“命令返回后子进程仍存活”的环境；在 DSH 前台命令里单独运行它，服务会随命令结束被清理。
- 后台 job 被终止时其子进程树会一起结束；`run/*.pid` 可能残留，运行 `stop-all.ps1` 可清理 PID 文件（会提示进程已退出）。
- `run/`、`logs/`、`results/` 与 `_inspect/` 为运行产物；测试结果 JSON 在 `results/`，日志在 `logs/`。

## 冒烟测试

```powershell
$node = "C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
& $node runtime\query\smoke-sql.mjs      # 8007：20 项断言，无模型调用
& $node runtime\query\smoke-cypher.mjs   # 8004 + 8005：24 项断言，无模型调用
& $node runtime\query\smoke-agent.mjs    # 8006 真实 DeepSeek：7 类问题 + 日志/执行证据
# 或依次运行全部（agent 真实调用约 15–25 秒）：
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\run-smoke.ps1
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\query\run-smoke.ps1 -SkipAgent
```

- 每个脚本把逐项 PASS/FAIL、耗时与关键证据写入 `runtime/query/results/<suite>-<UTC时间>.json`，失败时退出码为 1。
- `smoke-agent.mjs` 会真实消耗 DeepSeek tokens（7 条短问题），只应在 8006 空闲或批跑结束后运行；不要与 402 条批跑并发运行。
- 可用环境变量覆盖地址：`CYPHER_URL`（8004）、`ONTOLOGY_URL`（8005）、`AGENT_URL`（8006）、`SQL_URL`（8007）。

## 配置与数据来源

- **本体样例**：`atlas-agent-studio/atlas-platform/agent-assets/ontology`（`manifest.json` + `ontology/` 定义 + `test_data/` JSONL；120 实体 / 47 关系 / 360 节点 / 94 边）。与 `agent-assets/source-zips/telecom_billing_ontology_neo4j.zip` 同源；8004/8006/8007 直接读该目录，8005 读 zip（SHA-256 `bc34f5f8f108bb01f55b566f3be3c67e605a14d712aeffad5e9d2850fb1d0931`）。
- **中文实体名**：`atlas-agent-studio/atlas-platform/optimizer/atlas-optimizer-1.0/source/zh.txt`（120 项）。
- **参考引擎**：`atlas-agent-studio/atlas-platform/optimizer/atlas-optimizer-1.0/engine.mjs`（8005 直接加载）。
- **DeepSeek 密钥**：`runtime/secrets/deepseek.key`（不入库、不打印、不写报告）。8006 服务自身按 `DEEPSEEK_API_KEY` → `DEEPSEEK_API_KEY_FILE`（默认该文件）→ `OPENCODE_AUTH_PATH` 读取；`start-agent.ps1` 只检查文件存在，不读取内容。本目录脚本与测试结果中均无密钥。
- **模型**：`deepseek-flash`；base URL `https://api.deepseek.com/v1`（OpenAI 兼容 `/chat/completions`）。

## 常用环境变量

| 变量 | 作用 | 默认 |
| --- | --- | --- |
| `DSH_NODE_EXE` | 指定 node.exe | 本机 DSH runtime 下的 node（见上） |
| `ONTOLOGY_ROOT` | 8004/8006/8007 本体目录 | `atlas-agent-studio/atlas-platform/agent-assets/ontology` |
| `ONTOLOGY_SUITE_ROOT` / `ONTOLOGY_ZIP` / `ZH_PATH` / `ONTOLOGY_ENGINE_ROOT` | 8005 套件、zip、中文名、引擎 | 仓库内对应路径 |
| `CYPHER_EXEC_URL` | 8006 调用的执行器 | `http://127.0.0.1:8004/execute` |
| `DEEPSEEK_MODEL` / `DEEPSEEK_BASE_URL` | 8006 模型与 base | `deepseek-flash` / `https://api.deepseek.com/v1` |
| `DEEPSEEK_API_KEY` / `DEEPSEEK_API_KEY_FILE` / `OPENCODE_AUTH_PATH` | 8006 密钥来源 | 空 / `runtime/secrets/deepseek.key` / `~/.local/share/opencode/auth.json` |
| `PORT` / `HOST` | 各服务监听 | 8004/8005/8006/8007，`127.0.0.1` |

## 验证记录

完整实测结果、查询样例、限制与 Hybrid-Billing 对照见 `reports/query-services.md`。本次最终结果：

- `smoke-sql.mjs`：20/20 PASS（含 1/3/4 跳 JOIN、中文条件、聚合、CTE、参数绑定、10 条写/绕过拒绝、多语句拒绝、截断、日志）。
- `smoke-cypher.mjs`：23/23 PASS（8004 14 项 + 8005 9 项）。
- `smoke-agent.mjs`：10/10 PASS（7 条真实 DeepSeek 问题 + 8004 执行日志关联 + 8006 日志/健康与密钥泄露检查）。
- 8006 真实链路：deepseek-flash，生成/执行/摘要三段 trace 与 usage 均落盘；写操作 → refusal，缺标识 → clarify。
- 服务均独立后台运行（长驻 supervisor 后台 job），PID 见 `run/*.pid`，日志见 `logs/`。

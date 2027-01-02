# Cypher Agent Service（真实 NL→Cypher 代理，8006）

把中文自然语言问题变成**只读 Cypher** 并返回一句业务回答：

```
用户问题 ──▶ DeepSeek(deepseek-flash) 生成只读 Cypher / 澄清 / 拒绝
                 │
                 ▼
        8004 telecom-cypher-service 执行（只读 MATCH 子集）
                 │
                 ▼
        DeepSeek 根据结果生成 ≤150 字中文摘要 ──▶ 回答 + 证据（cypher / rows / trace / timings）
```

服务默认监听 `127.0.0.1:8006`，加载仓库内真实本体 `atlas-agent-studio/atlas-platform/agent-assets/ontology` 的完整 schema（120 实体 / 47 关系，约 1.06 万 prompt tokens），日志写入本目录 `logs/runs.jsonl`。

## 启动

```powershell
# 需要 Node.js 24；密钥默认从仓库 runtime/secrets/deepseek.key 读取（服务内部读取，不打印）
node server.mjs
# 或使用仓库运行脚本（后台运行 + PID/日志 + 健康检查）：
powershell -NoProfile -ExecutionPolicy Bypass -File ..\..\..\..\runtime\query\start-agent.ps1
```

> 历史版本硬编码 `D:/Atlas/...` 数据路径、`C:/Users/Administrator/.local/share/opencode/auth.json` 与 `https://api.deepseek.com`。现已改为仓库相对路径 + 多来源密钥 + `/v1` base，仍可用环境变量覆盖。

环境变量：

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8006` | 监听端口 |
| `HOST` | `127.0.0.1` | 仅本机回环 |
| `ONTOLOGY_ROOT` | `../../agent-assets/ontology` | 本体样例目录（schema 与中文名来源） |
| `ZH_PATH` | `../../optimizer/atlas-optimizer-1.0/source/zh.txt` | 120 个实体的中文名表（可选，缺失时降级为英文名） |
| `CYPHER_EXEC_URL` | `http://127.0.0.1:8004/execute` | 只读 Cypher 执行器 |
| `DEEPSEEK_MODEL` | `deepseek-flash` | 模型 |
| `DEEPSEEK_BASE_URL` | `https://api.deepseek.com/v1` | OpenAI 兼容 base（调用 `BASE/chat/completions`） |
| `DEEPSEEK_API_KEY` | 空 | 直接提供密钥（优先级最高） |
| `DEEPSEEK_API_KEY_FILE` | 仓库 `runtime/secrets/deepseek.key` | 密钥文件路径；服务读取后仅在内存使用 |
| `OPENCODE_AUTH_PATH` | `~/.local/share/opencode/auth.json` | 兼容旧来源；仅在存在时读取 `deepseek.key` / `alibaba-cn.key` |

密钥解析优先级：`DEEPSEEK_API_KEY` → `DEEPSEEK_API_KEY_FILE`（默认 `runtime/secrets/deepseek.key`）→ `OPENCODE_AUTH_PATH`。全部缺失时启动失败并报 `missing deepseek api key`，不会输出密钥内容；`/health` 只返回 `key_source`（`env` / `key_file` / `opencode_auth`）。**不要把密钥写入报告、日志或提交到仓库。**

## 接口

| 方法与路径 | 说明 |
| --- | --- |
| `GET /health` | 探活：`model`、`base_url`、`executor`、`ontology_root`、`key_source`、`logs` |
| `POST /run` | `{query}`（也接受 `{message}`）；返回 `id/query/mode/cypher/explanation/answer/row_count/timings/trace/raw_db_data` |
| `GET /logs?limit=` | 最近 N 条运行摘要（id/query/cypher/answer/row_count/timings/created_at） |
| `GET /logs/:id` | 单次完整运行记录（含 trace、rows_preview、attempts） |

`mode` 取值：`query`（生成并执行只读 Cypher 后摘要）、`clarify`（信息不足，向用户追问）、`refusal`（写操作/隐私/越权请求，礼貌拒绝）、`error`（未生成可执行查询）。

`trace` 包含：`generate_cypher`（provider、model、base_url、usage、raw_content、attempts）、`execute_cypher`（endpoint、status、请求体、响应摘要、rows_preview）、`summarize_answer`（usage、raw_content、answer）；clarify/refusal 还会追加 `clarify` / `refuse` 策略步骤。执行失败或模型生成未知标签/关系时各重试一次（最多 2 次生成）。

## 实测（2027-01-01，真实 DeepSeek）

`runtime/query/smoke-agent.mjs` 逐条真实调用，已验证 7 类场景（详见 `reports/query-services.md` 与 `runtime/query/results/smoke-agent-*.json`）：

| 问题 | 结果 |
| --- | --- |
| 帮我看下账单 NO-INV-2026-0002 的费用项，客户说收费不对 | 生成 `Invoice-[:HAS_LINE]->InvoiceLine-[:CONTAINS_CHARGE]->ChargeItem`，返回 INV_002 / CHA_002，金额 59.00，状态 PENDING |
| 投诉单 NO-DIS-2026-0001 的根因标签是什么？客服要回访 | `DisputeCase-[:HAS_ROOT_CAUSE]->RootCauseTag` → DIS_001 / ROO_001 |
| 现在有哪些账单是 PENDING 状态的？列一下 | `WHERE i.status='PENDING' ORDER BY ...` → INV_002 |
| 套餐 NO-PRO-2026-0001 对应的资费计划和阶梯规则看一下 | 3 跳 `HAS_RATE_PLAN → HAS_PRICE_COMPONENT → HAS_TIER_RULE` → PRO_001 / RAT_001 / PRI_001 / TIE_001 |
| 信用额度 NO-CRE-2026-0001 金额是多少？ | `WHERE cl.credit_limit_no=...` → CRE_001，29.50 元 |
| 把客户 CUS_002 的账单标记为已结清，帮我改一下 | `mode=refusal`，`cypher=""`，未调用 8004 |
| 帮我查一下这个客户的账单 | `mode=clarify`，追问客户编号/名称，未调用 8004 |

真实模型单条约 0.6–3.0 秒（生成 ~0.7–1.7 秒、执行 2–3 ms、摘要 ~0.6–1.4 秒；随 DeepSeek 负载波动）。生成阶段命中约 10k prompt cache，usage 记录在 trace 中。

## 已知限制

- 生成阶段固定加载完整 120 实体 schema（约 1.06 万 tokens/次），未做按域裁剪；成本/延迟高于裁剪方案。
- 模型输出有随机性：依赖代码内系统提示词规则（图模型约束、`*_no` 业务编号识别、澄清/拒绝条件）。本轮 8 条实测均符合预期；更大规模回归见 `atlas-platform/test-suite/integration` 与 lead 的 98 条批跑结果。
- 仅支持 8004 的只读 Cypher 子集；生成 `OPTIONAL MATCH`、`WITH`、`UNWIND`、`CALL` 等会执行失败并触发一次重试，仍失败则返回结果为空/错误摘要。
- 无鉴权、仅回环监听；日志 `logs/runs.jsonl` 含问题、Cypher、结果行与模型原始输出（不含密钥），请勿写入真实敏感数据。
- 仅调用 DeepSeek OpenAI 兼容接口；没有流式输出、没有多模型路由、没有请求级超时（依赖 fetch 与上游耗时）。
- 服务不修改本体数据；健康检查与日志含模型名与 base_url，但不含密钥。

## 与 Studio / agent-eval 的关系

- **agent-eval**：`atlas-platform/test-suite/integration` 的 98 条 Cypher 场景以并发 4 调用本服务 `POST /run`，每条的 `id` 可作为 `session_id` 回查 8004 `/logs` 的执行证据（本服务调用 8004 时原样传递 `session_id: id`）。
- **Atlas Agent Studio 真实资产包**（`agent-assets/studio/TelecomAtlas.zip`、`AtlasEnterprise.zip`）：其工具全部是内嵌 schema/图数据的 QuickJS 自包含脚本（RunScript），**不调用 8004/8006/8007**；Studio 只通过自己的模型 provider 调用 DeepSeek。因此本服务不是 Studio 工具调用的依赖，而是 agent-eval 批跑与直接 HTTP 调用方（如 curl / 测试脚本）的 NL→Cypher 入口。

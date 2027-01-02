# Atlas 3.2.1 真实 DeepSeek 接入与全量 Live 批跑报告

> **批跑归属（重要）：** 本报告的全部成绩来自 Atlas 3.2.1 包内自带的本地 harness：`next/launch.mjs` + `next/eval/replay.mjs` + `next/eval/judge.mjs`，**不是通过 agent-eval 的 environment / task / worker / DeepSeek 裁判链路**。此前的 100 条真实使用通过率（92/100）才是 agent-eval 任务 #86/#87 的结果；3.2.1 的 469 条本轮没有创建 agent-eval task，也没有 execution ID。若需要平台口径，需要先把 Studio 2.3 的 `/api/eval` 目标注册进 agent-eval，并确定用例/裁判映射后重跑。

- 时间：2027-01-02 10:41–11:36（Asia/Shanghai）；最终全量 live 模型调用窗口 11:10:53–11:33:57
- 输入资产：`Atlas-3.2.1-Windows-x64.zip` → `design-package-3.2.1/Hybrid-Billing/next`
- 模型：真实 DeepSeek `deepseek-flash`，上游 `https://api.deepseek.com/v1`
- 本轮 live 密钥：由回环代理进程从 `runtime/secrets/deepseek.key` 读取；不写入本轮新增的 Studio 数据、日志或报告
- 结论：**全量 469 条 live 结果 452 PASS / 17 FAIL = 96.38%**；direct **376/393 = 95.67%**，guard **76/76 = 100%**。本轮共实际调用 DeepSeek **905 次、1,023,607 tokens，全部 HTTP 200**。

> 注意：这个 96.38% 是将 live 接线修到可用后的结果。3.2.1 包原样 live 路径（未加 `tool_choice` 和严格卡片提示）在 S01 上两次只有 **18/24** 和 **12/24**，模型大量改为自行追问、被严格 guard 拒绝；原样全量尝试因此中止。两种情况都在下文分开记录，不能混为一个数字。

## 1. 是否真的调用了外部大模型

是。本次不是“本地模拟 + 事后声称调模型”，有三层直接证据：

| 证据 | 观测 |
| --- | --- |
| 上游模型 | DeepSeek `/v1/models` 返回 `deepseek-flash`、`deepseek-v4-pro`；本轮实际使用 `deepseek-flash` |
| 最终 live 全量 | `runtime/integration/atlas321/deepseek-proxy-log.jsonl`：时间窗内 **905 次请求、全部 HTTP 200、1,023,607 tokens** |
| 请求形态 | 393 次首个直接业务工具调用、384 次工具结果后的模型续写、**128 次**工作流“展示顺序建议”LLM 节点调用 |

模型在链路中的职责与原包设计一致：

1. **宿主**继续负责意图/范围/账期/指标解析、授权校验、只读取数和结构化回执；
2. 严格卡片（`controls.strict=true` + `resolve=true`）下，模型必须调用卡片指定的唯一工具 `atlas_query`，参数 `query` 必须等于当前原问；
3. 模型第二轮生成的自然语言文本不直接作为答案；`guard` 以实际回执替换并用 `afterRun` 校验；
4. `AtlasNext` 工作流的 `hint` LLM 节点会在多行结果时给“展示顺序建议”；这部分也真实调用了模型（128 次），只影响展示顺序建议，不提供数值；
5. 没有任何模型输出被用来执行 SQL、改权限或生成金标。

### 密钥与传输

包内原本只有 Docker OpenCode 的真实模型入口，没有 Windows 本机 OpenCode 引擎。本次新增本地回环转发：

```text
Studio(providers.js) → http://127.0.0.1:3439/v1/chat/completions
  → deepseek-proxy.mjs（读取 runtime/secrets/deepseek.key）
  → https://api.deepseek.com/v1/chat/completions
```

- Studio 的模型配置只保存回环 URL；真实 Key 仅在代理进程内存中。
- `deepseek-proxy-log.jsonl` 只记录模型名、消息数、tools、tool_choice、token、状态、耗时和响应元数据，不记录 Key/Authorization。
- 对本轮新增的 `runtime/integration/atlas321`、`design-package-3.2.1/Hybrid-Billing/.runtime`、`next/live-strict` 与结果副本做扫描：**3,496 个文本文件，0 个 `sk-`/真实 Key 命中**；工作区全量密钥扫描也仍为 **0 泄漏**。

## 2. 为什么必须做 live 接线修复

包 README 说明真实模型需要 Docker + `HYBRID_CHAT_URL`；当前 Windows 主机没有 Docker/WSL，包内也没有 Windows OpenCode 二进制。我使用了本机已有的 `atlas-agent-studio/sandbox/node_modules/opencode-windows-x64/bin/opencode.exe`（v1.19.6），并做了以下 live-only 运行层补丁：

| 文件 | 补丁 | 说明 |
| --- | --- | --- |
| `Atlas-Studio-2.3/src/pool.js` | 新增 `ATLAS_ENGINE=opencode-local` 本地 worker 启动 | 不调用 Docker；仍走原 worker/guard/MCP |
| `Atlas-Studio-2.3/sandbox/worker.js` | session 目录、MCP 命令、OpenCode 路径、Windows 环境变量可本地运行 | 用 `process.execPath` 启动 MCP；opencode 用环境指定 |
| `Atlas-Studio-2.3/src/turns.js` | 识别 `opencode-local` 引擎标签 | 影响 revision/目标报告，不影响权限 |
| `Atlas-Studio-2.3/src/providers.js` | 严格卡片存在时，把 `tool_choice` 固定为 `atlas_tool_atlas_query` | 对应包内“一张卡片只能调用指定工具”的 guard 合同 |
| `Hybrid-Billing/next/launch.mjs` | 允许 `opencode-local` live；支持 `LIVE_STRICT_NOTE=1` | live 模式追加“宿主已解析、必须调用卡片工具、query 只复制最后原问”的提示 |
| `Hybrid-Billing/next/eval/replay.mjs` | 透传 live 环境变量 | 让批量回放能带 `HYBRID_CHAT_*`/`ATLAS_OPENCODE_BIN` |
| `runtime/integration/atlas321/deepseek-proxy.mjs` | 新增回环 Key 转发代理 | 读 Key 文件；不写回 Studio |
| `runtime/integration/atlas321/run-live-all.mjs` | 两组并行回放 + 统一 judge | old 255 条一组，其余 214 条一组 |

原始源码已备份在 `runtime/integration/atlas321/live-patch-vendor-backup/`；原始 ZIP 未改，`next/artifacts/AtlasNext.zip`、测试题和金标未改。此次改的是**运行引擎接线**和 **live 模式严格卡片约束**，不是测试集或业务数据。

### 原样 live 路径的实际表现

| 运行 | 设置 | S01 结果 | 说明 |
| --- | --- | ---: | --- |
| raw live 第一次 | 原包提示，默认 `tool_choice=auto` | 18/24 | 6 条模型不调用工具，`NO_RECEIPT` |
| raw live 第二次（原样全量首组） | 同上 | 12/24 | 12 条 `HTTP502`；旧客户组到 50 条时已有 28 次 guard 失败（23 次未调用工具、5 次参数错误），已停止 |
| 仅强制 `tool_choice` | 不追加提示 | 21/24、18/24 | 仍有模型忽略工具约束或改写参数 |
| `tool_choice` + 严格卡片提示 | 当前最终设置 | 23/24、24/24 | 两次 S01 复验；随后跑全量 |

原样路径的失败不是 API 故障，也不是账务错误：DeepSeek 在若干问法上自行以“口径不明，请确认”结束而不调用卡片工具，guard 判 `NO_RECEIPT`；部分调用把 `atlasContext` JSON、空白或自造文本写入 `query`，guard 判 `ORIGINAL_OR_GOALS`。这与 `AtlasNext` 严格卡片的“模型必须调用卡片工具且逐字复制原问”不一致，网关将其返回为 `HTTP502`。

## 3. 真实模型全量结果

运行方式：`deepseek-flash` + `opencode-local` + `tool_choice` 强制卡片工具 + `LIVE_STRICT_NOTE=1`；两组并行（old 255 条，其余 214 条），最后统一 `judge.mjs`。结果目录 `design-package-3.2.1/Hybrid-Billing/next/live-strict`，已复制到 `runtime/integration/atlas321/live-strict-results/`。

| 组 | 交互数 | PASS | FAIL | 通过率 | 其中 |
| --- | ---: | ---: | ---: | ---: | --- |
| 补传会话 S01（原企业 24） | 24 | 23 | 1 | 95.83% | EN-COMPARE-008 模型未调用工具 |
| 客户原问 240 | 240 | 226 | 14 | 94.17% | 8 条旧金标 + 6 条模型工具问题 |
| 第二轮续答 15 | 15 | 15 | 0 | 100% | |
| 无编号迁移 64 | 64 | 64 | 0 | 100% | |
| 部门与请求 12 | 12 | 12 | 0 | 100% | 含 4 个 HTTP 拦截；离线同口径 |
| 压力题 42 | 42 | 42 | 0 | 100% | |
| 追加题 32 | 32 | 31 | 1 | 96.88% | F015 模型参数错误 |
| 冻结后新增 40 | 40 | 39 | 1 | 97.50% | X017 模型参数错误 |
| **合计** | **469** | **452** | **17** | **96.38%** | direct 376/393 = 95.67%；guard 76/76 = 100% |

与离线 QuickJS（461/469，98.29%）的关系：

- 两边 guard 都是 **76/76**；direct 差异为 **385 → 376（-9）**。
- 8 条旧金标失败完全不变：`U042/U045/U051/U052/U054/U086/U093/U168`（7 条额外字段、1 条排序口径）。
- 因此本轮真实模型带来的额外失败正好是 **9 条**（见下表），没有改变 8 条旧金标的判定。
- 469 条中的 direct = 393（其中 376 通过、8 旧金标失败、9 模型工具失败）；guard = 76（全部通过）。
- 若沿用此前合并的 545 条清单（旧企业 24 已去重），将本轮 3.2.1 live 452/469 与既有电信 74/76 合并：**526/545 = 96.51%**（混合口径；3.2.1 live 加固 + 旧 8006 真实模型，不建议当作统一准确率）。

### 9 条真实模型工具遵从失败

| 用例 | 组 | 原问 | guard 失败 | 实际发生 |
| --- | --- | --- | --- | --- |
| EN-COMPARE-008 | session | 西区2026-09和2026-10账单差额 | `NO_RECEIPT` | 模型输出追问，未调用工具 |
| U041 | old | 上个月话费榜前十发我，旁边放上流量 | `NO_RECEIPT` | 同上 |
| U118 | old | 周工说11月套餐优惠跟10月不一样了，约定减的和实际减的分别变多少 | `NO_RECEIPT` | 同上 |
| U048 | old | 这个月到今天谁用得最快？按已用流量给我五个人，看看还剩几兆赠的 | `ORIGINAL_OR_GOALS` | 调用工具但 `query` 不是原问 |
| U142 | old | 上月没结掉的金额哪三个部门最大？这些部门的钱各收回了几成？ | `ORIGINAL_OR_GOALS` | 同上 |
| U205 | old | 先找上月本金盖不住尾款的人，缺口最大的五个 | `ORIGINAL_OR_GOALS` | 同上 |
| U211 | old | 上月底哪些部门临时提额用得多？按给到的临额排前三，带上原始额度 | `ORIGINAL_OR_GOALS` | 同上 |
| F015 | acceptance | 上期出来的费用，只统计员工自备的手机 | `ORIGINAL_OR_GOALS` | 同上 |
| X017 | fresh | 上上月跟上月流量分别多少？前后差了多少兆 | `ORIGINAL_OR_GOALS` | 同上 |

6 条 `ORIGINAL_OR_GOALS` 的参数错误包括：空白串（3 次）、`{}`、把 `atlasContext` JSON 当原问、模型自造“未收到具体用户问题文本”作为 query；不是金额或权限问题。它们与 8 条旧金标失败合计 17 条 FAIL。

### 128 次展示顺序提示调用

`AtlasNext` 工作流的 `hint` 节点在多行结果时调用模型，要求只给展示顺序建议、不得输出数值或改写回执。本轮共 128 次，全部 HTTP 200，token 已计入 1,023,607。它们不参与 PASS/FAIL 判定，但说明真实模型不仅用于首轮工具调用，也参与了工作流的提示节点。部分提示返回“缺构成项，无法确定”，属于该节点自身输出，不影响结构化主回执与裁判。

## 4. 调用量、耗时与证据

| 指标 | 最终全量 live |
| --- | ---: |
| 模型请求 | 905（全部 HTTP 200） |
| 输入/输出总 tokens | 1,023,607 |
| 首个直接业务工具调用 | 393 |
| 工具结果后的续写 | 384 |
| 展示顺序提示 LLM 节点 | 128 |
| finish_reason | `tool_calls` 390 / `stop` 515 |
| 模型调用时间窗 | 2027-01-02 11:10:53–11:33:57（约 23 分钟；两组并行） |
| 分组耗时 | old 1,387,145 ms；其余 758,326 ms |
| 上游错误 | 0（905 次请求全部 200，无 429/5xx） |

注：`messages=3` 的 393 次中，390 次返回 `tool_calls`（384 次参数正确 + 6 次参数错误），3 次返回 `stop`（未调用工具）；`messages=5` 的 384 次是成功工具调用后的续写；`messages=2` 的 128 次是 hint 节点。这个拆分与 452 通过 / 17 失败逐项对得上。

证据文件：

- `runtime/integration/atlas321/live-strict-results/`：完整 `grades.jsonl`、`summary.json`、各组 `*.jsonl`、`逐题验收.csv`；
- `runtime/integration/atlas321/live-strict-judge.log`：最终判分控制台输出；
- `runtime/integration/atlas321/live-strict-old.log`、`live-strict-other.log`：两组回放日志（含 guard 失败与对应 ID）；
- `runtime/integration/atlas321/live-strict-run.log`：编排器耗时与 judge 退出码；
- `runtime/integration/atlas321/live-summary.json`：本报告数字的机器可读汇总；
- `runtime/integration/atlas321/deepseek-proxy-log.jsonl`：905 次请求的模型/token/状态/工具调用/时间，不含 Key；
- 原样 live 与中间加固证据：`live-session.log`（18/24）、`live-baseline-partial.log`（12/24 且旧组中止）、`live-fixed-session*.log`、`live-strict-session*.log`；原样结果已复制到 `runtime/integration/atlas321/live-baseline-session/`。

## 5. 局限与判断

1. **96.38% 是加固后的 live 接线成绩**：`tool_choice` 强制卡片工具、live-only 提示注入、本地 OpenCode 引擎都不是原包默认行为；原样 live 路径在 S01 上只有 18/24、12/24，未完成全量。若评测目标是“直接打开原包接模型”的成绩，不应引用 96.38%，而应引用原样 live 结果并解决断线问题。
2. **没有 Docker，不是包方原定隔离路径**：本机使用已有 `opencode-windows-x64@1.19.6`；包内 Docker 指定的是 `opencode-linux-x64@1.3.10`。MCP、guard、宿主 reader 仍在，但本机没有 Linux 容器的只读根文件系统/网络隔离，不能等同生产安全边界。
3. **单次全量 + 模型随机性**：S01 两次原样 live 相差 6 条（18/24 vs 12/24），加固后 S01 也有 23/24 与 24/24；469 条只跑了一轮，96.38% 是单次观测，不是稳定期望。
4. **8 条旧金标争议尚未解决**：与离线相同，仍按包方规则计 FAIL；它们不是模型带来的新问题。
5. **宿主仍然是确定性解析**：真实模型没有被允许自行决定组织/账期/指标或执行 SQL；它只决定是否调用指定的工具、是否逐字传原问，以及给展示顺序建议。若期望“模型直接理解并规划全部自然语言问法”，这个 3.2.1 架构并不是那种设计；本报告的 96.38% 不代表自由模型驱动查询的准确率。
6. **未测 `deepseek-v4-pro`**；本轮只用 `deepseek-flash`。`ATLAS_SEMANTIC_*` 的可选缺度量提示没有启用；默认受信解析仍是确定性规则。
7. **不是 agent-eval 批跑**：最终 live 判定使用包内离线 `judge.mjs` 和本地回环网关，不是旧 agent-eval 的 DeepSeek 裁判；合计数不能与旧 100 条真实模型成绩直接混用。

## 6. 复现与恢复

前置：`runtime/secrets/deepseek.key` 存在；`runtime/integration/atlas321/deepseek-proxy.mjs` 能读到该文件。代理单独运行（它会监听 3439 并读 Key）：

```powershell
node runtime\integration\atlas321\deepseek-proxy.mjs
```

另开终端（或后台 job）运行完整 live：

```powershell
node runtime\integration\atlas321\run-live-all.mjs
```

`run-live-all.mjs` 自动设置 `ATLAS_ENGINE=opencode-local`、`HYBRID_CHAT_MODEL=deepseek-flash`、`HYBRID_CHAT_URL=http://127.0.0.1:3439/v1`、`ATLAS_OPENCODE_BIN`、`ATLAS_SESSION_ROOT`、`LIVE_STRICT_NOTE=1`，并行两组的 `REPLAY_DIR=live-strict`，最后运行 `next/eval/judge.mjs`。它要求 `next/live-strict` 不存在；复跑前请移走旧目录。

- 原始包 ZIP 未改；要回到未加固的源码，可用 `runtime/integration/atlas321/live-patch-vendor-backup/` 中的备份文件覆盖对应文件。 
- 本轮 live 运行没有覆盖 `next/release`；此前离线复跑刷新了该目录，原厂快照保存在 `runtime/integration/archive/atlas-3.2.1-vendor-release/`，live 结果在 `next/live-strict`。
- 旧 agent-eval / Studio / 8006 仍未重启；本轮不依赖它们。若要和旧电信 76 条继续合并，使用 `runtime/integration/atlas321/merged-catalog.jsonl` 并单独标注旧结果来自另一运行时。

## 7. 建议

1. 如果决定把真实模型作为 3.2.1 的发布形态，建议把 `tool_choice` 强制卡片工具和“宿主已解析、不得再追问”的严格卡片约束**正式收进资产/Studio 2.3**，而不是只放在本机补丁里；否则升级后 live 路径会再次退化。
2. 对剩余 9 条模型遵从失败，优先测试：(a) `temperature=0`；(b) 更明确的“query 只复制最后一条原话、不得包含 atlasContext”提示；(c) `deepseek-v4-pro` 对比；并统计每次修改的独立盲测效果。
3. 8 条旧金标争议由业务方定最终字段/排序口径；这是金标契约问题，不是模型问题。
4. 若要对外报“生产准确率”，仍需新增**未参与本轮调优**的盲测，并补足模型/并发/成本/脱敏/隔离验证；本轮 96.38% 只能作为本地加固 live 路径的成绩。

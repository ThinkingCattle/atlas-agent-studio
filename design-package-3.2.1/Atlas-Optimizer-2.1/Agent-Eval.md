# 用 Atlas Optimizer 2.1 拉起 agent-eval 批跑

## 调用链与数据边界

```text
Optimizer（私有）             agent-eval 1.2.0               Atlas Studio 2.1
校验题目和绑定   ── HTTP ──▶   校验并复用单轮用例
提交一个选题任务 ──────────▶   限流、并发、重试
                              worker ───────────────────▶ 校验令牌、角色、版本、参数
                                                        路由 → 沙箱 → Agent → 工具 → 工作流
                              执行详情、裁判 ◀──────────── output、工具轨迹、Trace ID
回收详情、核对金标 ◀────────  任务状态、逐题执行与版本
对照实验 → 错误诊断 → 私有记忆 → 可移植经验卡
```

优化器的 eval 命令只访问绑定的 agent-eval，运行平台的地址用于校验。平台不可达时直接报告故障。没有直接运行 Agent 的兜底路径。注册是维护者的一次性操作。开发用的 run 命令、Run-Direct.cmd 和 Run-Demo.cmd 单独保留，不参与上述链路。

对接版本为 [LiZheng0613/agent-eval 9deca16](https://github.com/LiZheng0613/agent-eval/tree/9deca16b7cdec0e24588db43e8d7fab7c3adc57c)。核对位置包括 backend/agent_eval/api/v1 下的 environments、cases、tasks、executions，services/engine 下的 executor、judge。使用原生环境模板、任务和执行查询 API，无需在上游仓库安装插件或修改其数据库。

## 1　准备

需要 Node.js 24 或更新版本。先由维护者按套件中的 Studio 注册文档完成绑定，取得 atlas.binding.json。首次接入最好先在隔离演示项目运行。确认选中的项目已有可用裁判模型，并取得它在模型管理中的数字 ID。这里的 ID 是 agent-eval 的模型配置 ID，与 Studio 对话模型名称独立。付费裁判、付费模型和重试都可能产生费用。

在 agent-eval 的个人中心「MCP 令牌」签发 PROJECT 范围的短期令牌。默认个人环境需要与注册者使用同一账号，可签发不同权限的令牌。使用不同账号时请由维护者注册共享环境，并检查项目授权。

| 持有者 | 最小工作权限或内容 |
|---|---|
| Studio 维护者 | ATLAS_TOKEN 管理工程，ATLAS_RUN_TOKEN 运行指定目标。注册用 AGENT_EVAL_SETUP_TOKEN 配 environment:read、environment:write |
| agent-eval worker | 通过环境的 secret 变量取得目标专用运行令牌。只访问已绑定的运行平台和裁判 |
| 优化器 | AGENT_EVAL_TOKEN 配 environment:read、case:read、task:read、task:create、execution:read。自动新建用例另需 case:create。不要授予 environment:secret_read、模型管理或平台管理权限 |
| 绑定文件 | 服务根地址、项目编码、环境 ID、注册编码、目标、版本、角色和引擎。无运行令牌、PAT 或模型密钥 |

使用可信的绑定文件。在新 PowerShell 终端进入优化器目录，按下例设置，只在当前进程使用令牌。不要复制 Studio 的启动环境到优化器。

```powershell
$env:AGENT_EVAL_URL = "http://127.0.0.1:8080"
$env:AGENT_EVAL_BINDING = (Resolve-Path .\atlas.binding.json).Path
$env:AGENT_EVAL_JUDGE = Read-Host "输入项目中可用裁判的数字 ID"
$secret = Read-Host "输入批跑用项目令牌" -AsSecureString
$env:AGENT_EVAL_TOKEN = [System.Net.NetworkCredential]::new('', $secret).Password
$env:ATLAS_WORKERS = "2"
```

## 2　发起一批并续查

快速查看可运行 `.\Run-Platform.cmd`，也可把 JSONL 路径作为参数。无人值守使用 Run-Scheduled.cmd，需提前向计划任务注入相同环境。可通过 ATLAS_CASES 指定文件。每次独立启动都会发起新批次，避免与 agent-eval 的周期调度重复。脚本不会自动创建计划。若要固定实验目录、续查或做版本对照，使用 CLI。

```powershell
$baseArgs = @("eval","--binding",$env:AGENT_EVAL_BINDING,"--judge",$env:AGENT_EVAL_JUDGE,"--cases","cases/billing.jsonl","--out","runs/base","--concurrency","2","--qps","5")
node atlas.mjs @baseArgs
```

- 运行开始会显示唯一的任务 ID 和目录。agent-eval 的任务列表中按 Atlas-加批次 UUID 搜索。默认等待 3600 秒，--wait 0 发起后只查一次，--poll 2000 每两秒查看状态。超时或 Ctrl+C 只结束本地等待。远端可能继续运行和计费，需要停止时在平台停止。
- 用同一命令追加 `--resume` 续查，例如 `node atlas.mjs @baseArgs --resume`。使用原来的目录和参数。如果创建任务时响应丢失，会按唯一批次名查找任务，再核对环境、用例集合、重试和并发。查不到或有多个匹配项时停止，不盲目重发。若确认平台未受理，另建新目录重新发起。中断后仍有 running.lock 时，先核对 PID 与目录是否仍被占用。
- --concurrency 可选 1–20，默认 2。--qps 为 1–100 的整数，默认 5。--retries 默认 0，最大 5，执行重试交由 agent-eval 统一管理。GET 遇临时错误有限重试。不会自动重发 POST。多次执行可能计费或产生副作用。
- --slice L4 只跑选定分组。对照记忆要求完整批次。退出码 0 表示所选样本全部通过，1 表示存在未通过的执行，2 表示不完整、分离、接口故障、参数或对照错误。

## 3　对接已有用例和平台判分

| 模式 | 行为 |
|---|---|
| 默认同步 | 本地 id、问题、参数 JSON、裁判 ID 计算稳定编码。按编码精确匹配或新建 SINGLE 用例，不覆盖已存在的用例 |
| --reuse | 仅复用先前同步的远端用例。未找到、未审批、已停用、裁判或输入不符时停止 |
| --map mapping.json | 显式指定每个本地 ID 对应的远端数字用例 ID，例如 `{"B01":171,"B02":172}`。需覆盖本次所选全部题目，不能重复。只读校验，保留上游的评分规则 |

当前支持单轮 SINGLE、单个显式裁判、非流式、无自检追问、立即执行一轮。多跳工具链仍可在这一个 Agent 请求内运行。平台已有用例需处于 ACTIVE，审批为 NOT_REQUIRED 或 APPROVED，不绑定独立环境。原问须一致，request_variables 只放 atlas_args，值为与本地 params 一致的紧凑 JSON 字符串，空参数设置为 `"{}"`。示例平台变量对象为 `{"atlas_args":"{\"count\":2,\"approved\":false}"}`。没有兼容模板的上游多轮、模拟器或仅规则判分用例不参与本版自动复盘。

用例的金标、禁出字段、预期工具和分组留在本地。原问、ID、工具参数、运行输出与轨迹会进入批跑平台。裁判可能看到问题与答案。仅使用授权的测试数据。默认新建用例沿用平台判分配置，金额和权限等精确约束仍由优化器核验。

| 调用 | 用途 |
|---|---|
| GET /api/v1/environments/{id} | 核对 URL、固定模板、版本、执行编号、环境状态与并发上限。过滤变量，避免在本地保存环境原文 |
| GET、POST /api/v1/cases | 查重、检查版本与审批、按需新建。首次运行 300 条用例会产生逐题同步请求，建议先跑一个分组 |
| POST /api/v1/tasks | SELECTED 和去重后的 case_ids，环境 ID 明确，auto_start 为真。一个本地批次对应一个平台任务 |
| GET /api/v1/tasks/{id} | 轮询任务。任务完成不表示通过。平台异常停止时不会将残缺数据当作完整批次 |
| GET /api/v1/executions 及 /executions/{id} | 按任务每页最多 200 条，按 case_id 选择最后一次 attempt_no。校验执行归属、题目版本、裁判 ID 和 Atlas 回执 |

只在平台 PASS、本地业务金标通过且回执可验证时记通过。平台 FAIL 与本地通过记判分分歧。平台 PASS 但账单金额、路由或工具不符，保留字段差异。裁判异常、运行失败、缺失或过期的回执均阻断通过，技术故障不写入策略效果。平台任务总计与回收结果对不上时标 INCOMPLETE。数据不完整时不要按当前已回收的子集解释准确率。

## 4　从批跑回到自优化

一次只调整一处能力或规则。在 Studio 保存基准快照并完成基准批次，再更改、保存、重新注册为 candidate.binding.json。固定测试数据快照、模型、评分规则和裁判配置，避免在原 ID 上更换底层模型。保持同一 worker 地址、Agent、角色、执行引擎、项目、用例和执行参数，使用不同任务和目标版本。

```powershell
node atlas.mjs eval --binding candidate.binding.json --judge $env:AGENT_EVAL_JUDGE --cases cases/billing.jsonl --out runs/candidate --concurrency 2 --qps 5 --reuse --before runs/base --method route --context ledger01 --memory state/ledger01
```

- manifest.json 记录平台任务、用例 ID/版本、目标和参数。任务到终态后回收详情。results.jsonl 保存判定、差异、执行 ID、Atlas Trace、工具轨迹、尝试次数和耗时，无原始问题、答案或密钥。上游原始轨迹仍受平台保留期限限制。
- summary.json 和 report.html 区分平台结果、业务金标和最终结论。ms 是最终尝试的 Agent 请求耗时，包含 Atlas 排队，未包含裁判和整批等待。serverMs、queueMs、Agent Token 和 judgeTokens 分开记录。模拟 Token 不可用于估算真实成本。
- failures.jsonl 与 diagnosis.json 用于排查失败。凭 executionId 查看批跑执行详情，凭 traceId 打开 Studio 运行中心。若证据已过期，应使用新批次重测。
- SQLite 记录对照效果，重复比较同一配对不会重复计票。实验记忆固定为 LAB / general / synthetic。review-*.json 用于内部复盘，experience-*.json 用于跨工具交换。移植接口和证据门槛见 README.md。只有更换版本并完成复验才有新证据。没有自动修改、发布或回滚生产资产。
- 联调报告收录在 reports/agent-eval/。其余 reports 子目录是此前的直连回归，仅用于历史参考。可用 `npm test` 运行本地测试，不需要外部服务。

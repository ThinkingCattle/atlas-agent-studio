# 将 Atlas Studio 2.1 注册为 agent-eval 的执行环境

[agent-eval](https://github.com/LiZheng0613/agent-eval/tree/9deca16b7cdec0e24588db43e8d7fab7c3adc57c) 1.2.0 提供用例库、任务、并发调度、裁判和执行详情。Studio 负责身份、版本、路由、隔离运行和 Trace。评测客户端通过 agent-eval 的 REST API 创建任务和读取结果。Studio 和评测客户端无需访问彼此的代码或数据库。

```text
评测客户端 ── POST /api/v1/tasks ──▶ agent-eval
    ▲                            ├─ worker ──▶ Studio /api/eval/{工程}/{智能体}
    │                            │               └─ 权限与预算 → Agent → Tool → Workflow
    └─ 任务状态与 executions 详情 ◀──┴─ 采集 Atlas 回执 → 判分
```

## 1　配置两个独立服务

先启动 agent-eval。已有部署直接使用原服务。开发验证可参考[上游安装说明](https://github.com/LiZheng0613/agent-eval/blob/9deca16b7cdec0e24588db43e8d7fab7c3adc57c/README.md)，本地 Web 根地址默认为 http://127.0.0.1:8080 。登录后选择有权限的团队，记录项目编码。为评测准备一套能用的裁判模型，确认模型配置 ID，可先在用例工作台测试。

在 Studio 目录执行下面的 PowerShell 命令。仓库源码首次需 npm ci 和 npm run build。预构建包可跳过。根据安全规范从密钥服务注入 ATLAS_TOKEN 和 ATLAS_RUN_TOKEN，示例用交互输入避免将密钥保存到命令历史。两个令牌需不同且随机性足够。

```powershell
function Read-AtlasSecret([string]$Label) {
  $s = Read-Host $Label -AsSecureString
  return [System.Net.NetworkCredential]::new('', $s).Password
}
$env:ATLAS_TOKEN = Read-AtlasSecret "Studio 管理令牌"
$env:ATLAS_RUN_TOKEN = Read-AtlasSecret "Studio 运行令牌"
$env:ATLAS_RUN_TARGET = "Atlas43Lab/EnterpriseCare43"
$env:ATLAS_RUN_ROLE = "finance"
$env:ATLAS_ENGINE = "quickjs"
$env:HOST = "127.0.0.1"
$worker = "http://127.0.0.1:3000"
```

- 当 agent-eval 的 worker 在 Windows Docker Desktop 容器内时，容器里的 127.0.0.1 指向容器自己。在**启动 Studio 前**将 `$worker` 改为 `"http://host.docker.internal:3000"`，让 Studio 监听 Docker 可达的接口，例如 `$env:HOST = "0.0.0.0"`。先用防火墙将入站访问限制到本机和可信 Docker 网络。使用下面的 server.js 启动方式。Start-Local.cmd 会强制绑定回环地址。
- 其他主机请用受保护的 HTTPS 地址，配置受信任的反向代理、证书及访问控制。若启用上游地址白名单，仅放行实际所需地址。若服务跨主机，--studio 指注册进程看到的 Studio 地址，--worker 指执行器看到的同一个 Studio 地址。
- 快速验证使用 QuickJS 子进程、可信演示资产和 demo 模型。要运行 OpenCode，请先构建镜像 `npm run sandbox:build`，再将 `$env:ATLAS_ENGINE = "docker"`。任一目标修改后需重新注册。

```powershell
$studio = Start-Process -FilePath node -ArgumentList "src/server.js" -NoNewWindow -PassThru
```

等待日志出现 Studio 地址。在浏览器访问 http://127.0.0.1:3000 ，用管理令牌打开目标，确保工程已存在。示例默认包含在新数据目录里，旧目录可导入 examples/Atlas43Lab.zip。

## 2　一次注册一个目标版本

在 agent-eval 个人中心签发 PROJECT 类型的短期令牌，注册权限为 environment:read 和 environment:write。在启动 Studio 的同一 PowerShell 终端执行以下命令，脚本会先查询目标版本，然后在指定项目创建执行环境。

```powershell
$env:AGENT_EVAL_URL = "http://127.0.0.1:8080"
$env:AGENT_EVAL_PROJECT = "ask-bill-dev"
$env:AGENT_EVAL_SETUP_TOKEN = Read-AtlasSecret "agent-eval 注册令牌"
node integrations/agent-eval/register.mjs --studio http://127.0.0.1:3000 --worker $worker --out atlas.binding.json
Remove-Item Env:AGENT_EVAL_SETUP_TOKEN
```

默认 PERSONAL 仅用于同一账号下的不同授权令牌。需要跨账号执行时，由有权的维护者显式添加 --shared，并限制环境修改和密钥读取权限。不要向批跑账号授予 environment:secret_read。验证环境的管理员或具备密钥读取权限的账号可能从环境详情看到明文。运行令牌写入上游的 secret 变量，管理令牌不会传入 agent-eval。只把无密钥的 atlas.binding.json 交给评测客户端。

注册不会覆盖已有同名文件。环境创建请求未收到明确回应时，先去环境管理核对，避免重复创建。变更资产、模型、角色或引擎后，旧绑定不会自动跟随。换新文件名重新注册，归档停用的旧环境并按需轮换令牌。绑定锁定摘要，不保存可运行的旧副本。

## 3　运行协议

| 环节 | 合同 |
|---|---|
| 目标确认 | GET /api/targets/:project/:agent，返回 key、role、engine、revision 和 schema |
| 执行请求 | POST /api/eval/:project/:agent，必须发送 X-Atlas 值 1、Bearer 运行令牌和 Idempotency-Key |
| 请求体 | 只接受 message、paramsJson、revision。paramsJson 是一个 JSON 对象的字符串，最长 16384 字符。未知参数仍由目标校验拒绝 |
| 幂等键 | ae-加上注册生成的 16 位十六进制标识，再接 -exec-{execution_id}-r{reclaim_count}-t1。服务端只接受单轮，绑定目标、角色和相同请求。重复提交返回原回执，冲突返回 409 |
| 返回值 | atlas.turn.v2，output 为答案，id 为 Atlas Trace，evaluation.ref 连接执行编号。evaluation.inputHash 为 UTF-8 编码 JSON.stringify([message,paramsJson]) 的 SHA-256 摘要，仅用于输入对账 |
| 错误 | 401 或 403 核对令牌与角色，400 核对模板或参数，409 核对运行版本，429 检查队列。即使 HTTP 成功，仍需检查回执中的 error、status 和业务字段 |

注册模板自动将 query 映射到 message，将 request_variables.atlas_args 映射到 paramsJson。创建 SINGLE 用例时，空参数也要设置为字符串 `"{}"`。问题、用例变量、请求及响应会进入上游记录，上游裁判和外部模型可能接收内容。使用隔离的合成数据或获准的脱敏数据。勿把授权令牌、客户原始数据或答案填进用例变量。

上游模板使用 `$.output`、`$.sessionId`、`$.capability`。复核时从执行详情 turns[0].response_raw.body 取完整回执，按 id 到 Studio 运行中心查询，核对 agent-eval 编号。未知执行、回执过期、角色或版本不一致均应阻断通过。上游接管和重试会生成新键，可能再次执行，建议只使用只读任务或独立的业务幂等保护。

单机验证从并发 2、QPS 5、重试 0 开始。任务并发、环境并发、Studio 的全局队列和单 Agent 沙箱数分别生效。注册默认超时 180 秒、环境上限 20。平台不自动发布候选。常规调试仍使用 /api/run，两个入口复用同一执行链。

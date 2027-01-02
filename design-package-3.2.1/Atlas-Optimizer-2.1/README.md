# Atlas Optimizer 2.1 · 批跑调度与修复经验

默认批跑路径为 **优化器 → agent-eval → Atlas Studio 2.1 → Agent**。请先看 [批跑接入、续查与复盘](Agent-Eval.md)。原有离线和直连命令保留用于调试。使用 Node.js 24 及内置 SQLite，无 npm 依赖。没有平台工程目录、管理员凭据、模型密钥或数据库访问权也能执行独立评测。附带原 4.2 离线参考工程，请在私有环境使用。

## 1　Windows 上开始

解压到较短的目录，例如 `D:\GitSpace\Agent\Atlas-Optimizer-2.1`。打开终端执行 `node -v`，检查主版本至少为 24。

|操作|运行内容|
|---|---|
|双击 Run-Demo.cmd|独立执行合成账务脚本与九条用例，自动打开本地 HTML 报告|
|在配置好的终端运行 Run-Platform.cmd|向 agent-eval 提交一个任务，回收执行记录，与本地金标交叉判定。可传 JSON 或 JSONL 路径作为首个参数|
|运行 Run-Scheduled.cmd|通过 agent-eval 无交互运行，自动创建带时间的目录，返回退出码。可作为 Windows 任务计划程序的操作。未自动创建任何计划任务|
|Run-Direct.cmd|直连指定的 Atlas 运行平台，供开发排错|
|执行 npm test|批跑和经验测试。所有服务替身只监听回环地址|
|执行 npm run replay|4.3 修复记忆、重复母本与等价路径演示，写入 checks|
|执行 npm run optimize42|原 4.2 词典、候选建议、路径回放、故障注入和直达审计，覆盖 reference42/reports 对应演示结果|

Run-Platform.cmd 和 Run-Scheduled.cmd 读取 AGENT_EVAL_URL、AGENT_EVAL_TOKEN、AGENT_EVAL_JUDGE、AGENT_EVAL_BINDING、ATLAS_WORKERS 和 ATLAS_CASES。两者均不会自动回退到直连或离线模式。

```powershell
node atlas.mjs eval --binding atlas.binding.json --judge $env:AGENT_EVAL_JUDGE --cases cases/billing.jsonl --out runs/base
```

### 开发排错用的直接调用

Run-Direct.cmd 读取 ATLAS_URL、ATLAS_PROJECT、ATLAS_AGENT、ATLAS_WORKERS 和 ATLAS_RUN_TOKEN。默认调用目标为 Atlas43Lab/EnterpriseCare43。仅在调试终端使用运行令牌，禁止使用管理令牌。

```powershell
node atlas.mjs run --cases cases/billing.jsonl --out runs/offline
node atlas.mjs run --cases cases/billing.jsonl --url http://127.0.0.1:3000 --out runs/base --concurrency 4 --timeout 120000
node atlas.mjs run --cases cases/billing.jsonl --url http://127.0.0.1:3000 --out runs/base --concurrency 4 --timeout 120000 --resume
node atlas.mjs run --cases cases/billing.jsonl --url http://127.0.0.1:3000 --slice L4 --out runs/complex
node atlas.mjs run --cases cases/qa.json --url http://127.0.0.1:3000 --project Atlas --agent Atlas-Agent --out runs/qa
```

不提供 --url 只执行本地演示引擎，不能验证远端模型、权限与沙箱。离线引擎只支持内置九个问题。任意新业务用例请接入平台或实现自己的适配器。Q&A 示例使用另一个目标，启用单目标批跑令牌时须单独授权该目标。Windows 中文用例保存为 UTF-8，支持 BOM。

## 2　离线和直连调试流程

```text
读取与校验 → 确定分组 → 固定版本和套件摘要 → 建批、独占写锁
              ↓
    并发提交单题 → 校验回执 → 本地金标评分 → 逐条刷新写入
              ↓
    分组统计 → 失败诊断 → HTML 与 JSON → 可选配对比较
              ↓
    本地 SQLite → 效果和退化记录 → 脱敏经验卡 → 外部批跑器复验
```

- `--concurrency` 默认 4，可设 1–20。控制在途数。能同时执行多少任务取决于平台队列、目标池和供应商限额。
- `--retries` 默认 2，可设 0–5。网络请求失败、超时、HTTP 429、502、503、504 按 200 ms 起步的指数退避重试，复用同一批次与用例生成的幂等键。目标预检失败直接退出。业务拒绝、答错、回执不完整不会重复推理。
- `--timeout` 单次请求超时为毫秒，默认 90000，允许 100–300000。建议略高于平台总超时。客户端端到端时延含重试与排队。
- `--slice L4` 精确选择分组。文件中的 slice 可以使用中文。未指定则跑全量。目录已有内容会拒绝覆盖。
- Ctrl+C 停发新任务，等待在途任务落盘。使用相同用例、版本、角色、地址、超时、并发及重试参数，加 --resume。续跑跳过已有完整记录，已记录的失败也跳过。强制断电可能留下 running.lock，确认该目录无进程写入后移走锁再续跑。尾行无换行会被截去，该题复用原幂等键重试。状态不明、超过服务端去重期限或数据源已变时，先核对轨迹。
- 权限异常、目标不存在、HTTP 409 或版本回执不一致会停止派发，已在途的记录仍会落盘。退出码 0 表示选中用例全部通过，1 表示有失败，2 表示参数错误、中断、批次不完整或配对失败。无自动发布、资产替换、定时扣费操作。

### 2.1 用例合同

支持 JSON 数组和逐行 JSONL。每个用例有唯一 id、干净原问和期望终态。示例可直接用于 JSONL。

```json
{"id":"B01","slice":"L1","message":"集团2026-11账单","expect":{"status":"COMPLETE","total":"215.77","currency":"CNY"},"route":"L1","absent":["partial"],"family":"baseB01","task":"read","issue":"AMOUNT","split":"regression","critical":true}
```

|字段|语义|
|---|---|
|id、message、params|唯一实验 ID、原问和可选外部入参。受控账务模式不接受自报角色和任意入参|
|expect|对象逐字段匹配，额外字段默认允许。数组长度、顺序、每个元素均核对。金额建议使用定点字符串，数字和字符串严格区分|
|includes、absent|答复 message 或 text 必须包含的片段、输出顶层禁止出现的字段。字段存在且值为 null 仍算出现|
|route、tools|可选的路线与完整工具轨迹，含间接工具，按顺序核对。并行节点如有非确定顺序不宜锁定全序|
|slice、family|统计分组和业务母本。相同底层账单的改写必须共用母本。未指明时按 unclassified 合并，避免虚增独立证据|
|split、task、issue|regression 或 check。任务类别为 read、delta、guard、other。问题类别及可用方法见 core/portable/catalog.mjs。分类由评测者维护|
|critical|设为 true 的用例不通过时记关键风险。未经允许的输出、拒绝保护失效和错误完成须优先核对|

COMPLETE 和 RETURNED 不能只写期望状态。业务金标保留在本地。HTTP 只提交 message、params、revision，幂等键放在请求头。测试集与提示词请独立维护，模型不能看到金标。演示数据按手工金额验证，不能据九条样例声称全本体覆盖。正式评测需增加真实分布抽样、长短链路、改写、证据异常、拒绝和跨期边界，另设未参与调优的盲测集。

### 2.2 输出与判定

|文件|检查项|
|---|---|
|manifest.json|批次 ID、套件和环境摘要、目标版本、参数|
|results.jsonl|按完成顺序追加每题的判定、差异路径、尝试次数、Trace ID、时延、Token 和可用的工具轨迹|
|failures.jsonl、diagnosis.json|失败明细和检查建议。仅按实际可观察的症状分组，无法由一次失败证明根因|
|summary.json|总体及分组通过率、错答完成、关键风险数、P50、P95、已知 Token 和样本数、结果摘要|
|report.html|离线查看分组与逐题结果。用 Trace ID 在 Studio 的运行中心查询原始执行链|

通过率为通过数除以已记录数，未完成数单列。错答完成率为“判定不通过且返回 COMPLETE 或 RETURNED”除以全部这两种业务完成数，无分母返回 null。P50/P95 取排序后向上取整的经验分位数。小批次的 P95 通常就是最大值。未观测的 Token 不按零处理。SUITE_PASS 仅代表本次选题，BLOCKED 有失败，INCOMPLETE 有遗漏，deploy 恒为 false。

## 3　从改动到经验

通过 agent-eval 的新批次请按 [2.1 接入手册](Agent-Eval.md) 运行 eval 并附加 --before、--memory、--method、--context。以下 run 示例仅展示直连调试。

在完全相同的目标、服务地址、角色、执行模式、用例和并发参数下运行基准版。保存工程快照，一次只修改一处，例如修复原问传递或恢复一个能力映射。再对候选版执行以下命令。

```powershell
node atlas.mjs run --cases cases/billing.jsonl --url http://127.0.0.1:3000 --out runs/candidate --concurrency 4 --timeout 120000 --before runs/base --method route --context ledger01 --memory state/ledger01
```

也可以单独比较已跑完的两批。

```powershell
node atlas.mjs compare --cases cases/billing.jsonl --before runs/base --after runs/candidate --method route --context ledger01 --out state/ledger01
```

- 比较要求同一套完整用例、不同目标版本、相同执行参数。拒绝残缺批次、重复 ID、数据摘要不一致和技术执行异常。外部实际数据版本仍由评测者通过固定快照及 context 保证。方法名称是人为声明的干预，工具不能证明因果。
- 经验分区包含目标、角色、服务地址、执行模式、基准与候选版本、context、用例摘要和执行参数。本版批跑比较只生成 LAB / general / synthetic 实验经验。不同客户请使用不同的本地记忆目录，禁止混用真实客户数据。相同配对重复导入不加票。
- 本地 LAB/experience.sqlite 保存加盐后的题目、母本、批次标识和配对效果。review-*.json 输出每个问题的时间线、修复、未解决、退化、复发、关键风险、耗时与 Token 变化。只把 experience-*.json 作为经验包传递，避免分享数据库、时间线、原始用例、授权信息或 trace。
- 以业务母本去重，回归与核查集禁止复用同一母本。90 天内至少 3 个原本失败的独立母本、2 个独立基准与候选批次以及 1 个核查母本，才继续评估复验资格。重复同一份基准不增加独立批次数。出现关键风险优先 BLOCK，有退化或复发则 REGRESSED。其他判定包括 STALE、WEAK、NO_GAIN、MIXED、COST 和 TRIAL。平均成本或时延显著上升时需复核。TRIAL 仍需要新环境验证。
- 经验包的校验摘要用于发现意外损坏。来源真实性仍需自行验证。把 core/portable 下两个 mjs 文件与经验包交给其他批跑器。调用 connect(pack) 后传入 id、domain、environment、task、issue，读取 trial、avoid、costReview。默认 KEEP，历史有效的方法只作为候选，退化方法进入避用清单。不得加载经验包中的可执行代码。

```js
import { readFileSync } from "node:fs"
import { connect } from "./core/portable/adapter.mjs"
const lookup = connect(JSON.parse(readFileSync(process.argv[2], "utf8")))
console.log(lookup({id:"t1",domain:"general",environment:"synthetic",task:"read",issue:"AMOUNT"}))
```

## 4　如何扩展和回归

`src/batch.mjs` 导出 runBatch，接受自定义 adapter。设置稳定的 info（key、revision、engine、role）和异步 run({message, params}, idempotencyKey)，返回 output、route、tools、traceId、tokens、queueMs、serverMs。内置远程适配器使用 HTTPS 或回环 HTTP，不跟随重定向。平台与批跑器不共享目录。对接其他模型或工具时仍需验证幂等、权限和回执。

`reference42/` 独立保留原词典、受控候选、路径评测和故障注入。它的历史输入格式与单轮结果不同。批跑明细无法替代分词、候选全集、TopK 和标注数据，不能直接拿来训练原词典。优先从 diagnosis 和 Trace 定位首次分歧，补充已标注的语义或路径证据后，再走原有离线评审。新批次的 paired memory 记录方法效果，不自行改写生产资产。

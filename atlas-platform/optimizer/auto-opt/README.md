# Atlas 4.3 资产包导入与自动优化工具

本工具把 `Atlas43Lab.zip`（Atlas 4.3 设计样例，旧版 Atlas 归档格式）导入到本地工作区，验证归档、结构、运行结果与安全边界，并基于随附样例输入提供一套可重复执行的自动优化流水线。全程只读、离线、不调用模型或数据库；所有结论都标记 `deploy: false`、`evidence: synthetic`，不会自动发布或改写生产配置。

## 目录

```text
auto-opt/
├─ autoopt.mjs              # CLI 入口
├─ selftest.mjs             # 本地自检
├─ lib/
│  ├─ asset.mjs             # ZIP 导入、资产加载与结构校验
│  ├─ runner.mjs            # 本地 ES5 工具/画布/Hook 运行器
│  ├─ audit.mjs             # 场景、守卫、故障、变异与语法审计
│  ├─ history.mjs           # SQLite 经验库、去重、生命周期与判定
│  ├─ paired.mjs            # 配对回放（before/after → 事件 → 经验包）
│  ├─ paths.mjs             # 路径择优（PathAdvisor）封装
│  ├─ mine.mjs              # 方法复验建议、路径候选与审计发现
│  ├─ adapter.mjs           # atlas.experience.v1 验证与本地建议适配器
│  ├─ catalog.mjs           # 固定方法/问题/任务/上下文词表与判定阈值
│  └─ path-advisor.cjs      # ES5 路径择优算法（复用 4.2）
└─ vendor/fflate.mjs        # ZIP 解包（来自 Atlas Optimizer 的离线依赖）
```

导入产物与报告写在 `../workspace/`：

```text
workspace/
├─ imports.json                         # 导入登记：摘要、校验与资产清单
├─ assets/Atlas43Lab/                   # 导入的资产包（70 个文件）
├─ experience/DEMO/experience.sqlite    # 本地经验库
├─ experience/experience.json           # atlas.experience.v1 经验包
└─ reports/
   ├─ audit.json                        # 资产审计明细（37 项）
   ├─ paths.json                        # 路径择优结果
   ├─ optimization-report.json/.md      # 自动优化报告
   └─ atlas43-run-report.json           # run 汇总
```

## 快速开始

Node.js 24 即可，无 npm 依赖。可用系统 `node`，或随 Atlas Optimizer 提供的
`..\Atlas-Optimizer-1.0\AtlasOptimizer\runtime\node.exe`。

```powershell
node autoopt.mjs import                 # 导入并校验 Atlas43Lab.zip
node autoopt.mjs audit                  # 本地运行审计 37 项
node autoopt.mjs optimize --reset-experience
node autoopt.mjs run --reimport         # 导入 + 审计 + 优化一步完成
node autoopt.mjs selftest               # 自检
```

`import` 默认读取 `../Atlas43Lab.zip`，用 `SHA256SUMS.txt` 校验摘要，并复用 Atlas Optimizer 的归档编解码器验证 `pack/unpack` 往返一致；随后解包到 `workspace/assets/Atlas43Lab` 并用本地运行器加载。

## 做了什么

### 1. 导入与本地运行

- 资产：`Atlas43Lab / EnterpriseCare43`，1 个 Agent、8 个工具（3 个公开：`atlas_query`、`atlas_catalog`、`atlas_plan`）、3 张原生画布（`directBill`、`planBill`、`executeBill`）、8 个 Skill。
- `runner.mjs` 直接执行导入包中的 ES5 工具、画布分支、压缩脚本和 TS Hook，不依赖 `atlas-agent-studio` 或 Docker。
- `audit.mjs` 复核 9 个场景（含 `compare/direct/rows/metric/plan/missing` 与 `clarify/explain/unsupported`）、10 个守卫与 Hook 检查、6 个故障注入、7 个账本变异、15 个 ES5 语法检查；并核对公开工具边界与 `permissions.llm=false` 等约束。

### 2. 自动优化流水线

- **配对回放**：读取 `before.json`/`after.json`，按原问对齐、只看 `want` 金标字段重算对错；生成标准事件写入 SQLite（WAL），重复导入自动跳过；按 `task/issue/method` 汇总生命周期、复发、退化、关键错误、批次与核查集数量，输出判定（`BLOCK/REGRESSED/NO_GAIN/MIXED/TRIAL/WEAK/STALE/COST`）。
- **经验包与建议适配**：生成带 SHA-256 校验和的 `atlas.experience.v1` 包；`advise` 可在无本地策略时只返回 `KEEP`，只有在本地策略已批准、摘要匹配、问题/任务匹配、授权与未解决标记齐全、账期合法且词表命中时才返回 `TRY_LOCAL_ROUTE`（主 Agent 仍需自行完成路由）。
- **路径择优**：复用 4.2 `PathAdvisor`，按租户/权限/状态/规模/新鲜度/版本切片评估路径，输出 `UNIFY_CANDIDATE` 与主候选（样例：`graph.v3`）。
- **建议与发现**：只有满足 ≥3 个独立母本、≥3 条独立 trace、≥2 个批次、无退化且至少 3 次修复的方法才进入复验建议；同 trace 重复片段不计数；审计失败项以 P0 finding 阻断。所有建议 `requiresVerification: true`、`deploy: false`。

样例默认结果：

| 项目 | 结果 |
| --- | --- |
| 资产审计 | 37/37 通过；scenarios 9/9、guards 10/10、faults 6/6、mutations 7/7、syntax 15 |
| 配对回放 | 修复前 1/5 → 修复后 5/5；首次入库 5、重复导入跳过 5 |
| 经验判定 | `WEAK`（单批次、无独立核查）；适配建议 `KEEP` |
| 路径择优 | `UNIFY_CANDIDATE`，主候选 `graph.v3` |
| 部署 | `deploy: false` |

## 自定义输入

- `optimize --before <before.json> --after <after.json> --batch <新批次>`：替换配对样本；同一批次同题同方法内容变化会报冲突，需要换批次号。可用 `--reset-experience` 重建本地库。
- `optimize --paths <paths.json>`：替换路径回放输入（字段：`history`、`cases`、`minCases`、`tolerance`）。
- `advise --pack <experience.json> --policy <policy.json> --rows <rows.jsonl>`：按本地策略输出 JSONL 建议；不传 `--rows` 时读取标准输入，无输入则用经验包首张卡片生成一条示例。
- `--tenant/--domain/--environment/--context/--task/--issue/--method/--at/--split`：覆盖经验事件的标准字段（只允许 `history.mjs` 白名单字段）。

## 设计边界

- 该资产包采用旧版 Atlas 归档格式（`package.json` + `agents/...`），不是 `D:\Atlas-Agent` 使用的 `atlas-studio/v1`；因此本工具自带导入与运行器，不修改 `Atlas-Agent`，也不声称已接入 Studio 画布或真实模型。
- 默认数据是合成样例：`before/after` 来自原 4.2 合成直达回归，`paths` 来自原自优化路径夹具；本工具只演示经验和路径优化流程，不能代表生产准确率或性能。
- 生产化仍需：真实日志采集与脱敏、独立盲测批次、权限与身份宿主、跨调用预算、审批/签名/灰度与回滚。工具不会自动上线任何候选。

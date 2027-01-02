# Atlas 3.2.1 设计包验证与测试集合并报告

> 说明：本报告是默认**离线 QuickJS 模拟**结果（无外部大模型）。真实 DeepSeek live 接入与 469 条加固 live 结果见 [Atlas 3.2.1 真实 DeepSeek 接入与全量 Live 批跑报告](atlas-3.2.1-live-deepseek.md)。

- 时间：2027-01-02 08:54–09:02（Asia/Shanghai）
- 输入包：`C:\Users\WIN\Downloads\Atlas-3.2.1-Windows-x64.zip`（37,958,979 字节，4,349 个归档条目）
- 解压工作副本：`design-package-3.2.1/`；原始压缩包未改动
- 运行环境：Windows 10 x64、Node.js v24.22.3；新包自带 QuickJS + DuckDB + LadybugDB，本地模拟默认不调用外部大模型
- 旧 agent-eval / Studio / 8006 服务在本次开始时均为停机；本次 3.2.1 验证使用包内临时回环端口完成，不依赖旧服务

## 1. 先看结论

| 口径 | 通过 / 总数 | 通过率 | 说明 |
| --- | ---: | ---: | --- |
| **AtlasNext 3.2.1 本地模拟（469 条交互）** | **461 / 469** | **98.29%** | 本轮 Windows 独立复跑；与包方快照结果完全一致 |
| 其中：直接业务取数（direct） | 385 / 393 | 97.96% | 需返回业务结果的题 |
| 其中：守卫/权限/澄清/拒绝（guard） | 76 / 76 | 100% | 不应取数的题 |
| 冻结后 40 条首测（历史首测） | 37 / 40 | 92.50% | 修复前首测；当前 40/40 是复验回归，不能当首测准确率 |
| 既有电信 76 条（旧 8006，真实 DeepSeek） | 74 / 76 | 97.37% | 2027-01-01 的结果；不属于 3.2.1 本地仿真，本次未重跑 |
| **合并清单（545 条交互，混合口径）** | **535 / 545** | **98.17%** | 3.2.1 469 条 + 旧电信 76 条；两种运行方式，不能当统一产品准确率 |

**最重要的两点：**

1. 上一轮的 6 条企业口语变体（`请查询西区…`、`帮我对比一下…`、`账单是多少？`、`贵了多少`、账期前置、`麻烦查一下…`）在 3.2.1 中全部通过，分别返回了正确金额、差额和凭据，不再是 `CLARIFY`。
2. 新包 3.2.1 的 8 条 FAIL **全部落在旧客户题 240 条（`old`）**；其余 7 组共 229 条全部通过。8 条中 7 条是旧金标要求额外 `bill/usage` 字段、1 条是旧排序口径差异，均按包方规则保留 FAIL，没有人为改为通过。

## 2. 新包内容与版本

| 目录 | 内容 | 本次处理 |
| --- | --- | --- |
| `Hybrid-Billing/next/` | Atlas 企业问账 3.2.1：AtlasNext/EnterpriseCare、受信网关、确定性解析、QuickJS/DuckDB/LadybugDB、469 条本地验证 | 完整复跑 |
| `Atlas-Studio-2.3/` | Studio 2.3 运行/前端/资产包 | 被 3.2.1 本地网关用于严格沙箱运行 |
| `Atlas-Optimizer-2.1/` | 自优化/自演化工具、批跑调度、迁移与经验包；含 178 条 optimizer 导出和 evolution 测试用例 | 单测、经验回放、178 条加载、迁移与经验入库均验证 |
| `先读我.txt`、`SHA256SUMS.txt` | 入口说明与校验清单 | 读取；解压后逐文件校验 4,348/4,348 一致（发布快照文件用归档副本核对） |

版本元数据注意：`Hybrid-Billing/package.json` 的 `version` 仍写 `3.1.0`，但包名、`先读我.txt`、README、设计与验收文档均标为 3.2.1；`SHA256SUMS.txt` 与运行资产来自本次 3.2.1 包。这是发布元数据未同步，不影响本次运行结果。

## 3. 测试集合并

合并脚本：`runtime/integration/atlas321/build-merged-suite.mjs`。合并的是**当前活动真实使用集（100 条）**与**3.2.1 包内 469 条交互**，不包含已退役的 ONTO/402 旧集。

| 集合 | 条数 | 处理 |
| --- | ---: | --- |
| 3.2.1 `session`（补传会话 S01） | 24 | 与当前企业 24 条原问**逐字相同**，按代码与文本核对 24/24；用 3.2.1 结果替代旧 `AtlasEnterprise` 结果 |
| 3.2.1 其他 7 组 | 445 | 全部纳入：`old` 240 + `follow` 15 + `transfer` 64 + `dept` 12 + `challenge` 42 + `acceptance` 32 + `fresh` 40 |
| 当前电信 76 条 | 76 | 另一个 Agent（8006 NL→Cypher，真实 DeepSeek）；作为独立子系统保留 |
| 旧企业 24 条 | 24 | 与 `session` 完全重复，去重；旧 18/24 只作历史对照，不重复计入 |
| 3.2.1 `optimizer-178` | 178 | 是 transfer/challenge/acceptance/fresh 的子集，**不是新增 178 条**；不额外计数 |
| **合并唯一交互** | **545** | **469（AtlasNext）+ 76（电信）** |

说明：

- `follow` 的 15 条是续答交互，`id` 以 `b` 结尾；3.2.1 的 469 是**交互数**，不是 469 个互不相同的自然语言句子。
- 仅 24 条企业题因完全相同而去重；`上月账单` 等重复文本出现在不同夹具/部门上下文中，保留为不同测试。
- 不能直接把旧 100 与 469 相加：`100 + 469 = 569` 会重复计算 24 条企业题，并同时把同一批题记为旧 18/24 与新 24/24。若误加会得到 553/569（97.19%），该数字不采用。
- 新包 8 组含续答、权限/协议和重复意图，包方明确要求**不合并为一个生产准确率**；本报告同时给分组、direct/guard 和混合合计，避免用一个数字掩盖口径。

## 4. 3.2.1 本地模拟实跑结果

命令：`run-atlas321-verify.ps1`（等价于包内 `Verify.cmd` 的 7 步，但去掉交互式 `pause` 并注入 OpenSSL DLL 路径）。执行内容：8 条契约测试 → 8 组重放 → 离线裁判 → 经验归档 → 迁移实验 → 报告 → 覆盖率检查。全部退出码 0；日志 `runtime/integration/atlas321/verify-3.2.1.log`。

### 4.1 分组结果

| 组 | 条数 | 通过 | 失败 | 通过率 | 备注 |
| --- | ---: | ---: | ---: | ---: | --- |
| 补传会话 S01（原企业 24） | 24 | 24 | 0 | 100% | 标准 18/18，口语变体 6/6 |
| 客户原问 240 | 240 | 232 | 8 | 96.67% | 唯一有失败的组；旧金标 8 条待评审 |
| 第二轮续答 15 | 15 | 15 | 0 | 100% | 一次澄清后的第二句绑定 |
| 无编号迁移 64 | 64 | 64 | 0 | 100% | 48 取数 + 16 边界 |
| 部门与请求 12 | 12 | 12 | 0 | 100% | 4 授权读取 + 4 范围拒绝 + 4 HTTP 拦截 |
| 压力题 42 | 42 | 42 | 0 | 100% | 修复后转回归 |
| 追加题 32 | 32 | 32 | 0 | 100% | 修复后转回归 |
| 冻结后新增 40 | 40 | 40 | 0 | 100% | 修复后复验；首测 37/40 |
| **合计** | **469** | **461** | **8** | **98.29%** | direct 385/393（97.96%）；guard 76/76（100%） |

与包方发布快照比较：本轮独立复跑同样 **461/469**，同样是 8 条 FAIL，逐题 `pass` 判定 **0 条变化**。输出中的 traceId、耗时与回执文本会重新生成，因此文件哈希不同；判定与失败集合一致。

### 4.2 上一轮的 6 条口语变体已修复

| 用例 | 问法 | 本轮实际结果 |
| --- | --- | --- |
| EN-WORD-001 | 请查询西区2026-11账单 | 西区 2026-11 覆盖 1/1，合计 **80.00 元**，凭据 `INV-202611-B@1` |
| EN-WORD-002 | 帮我对比一下集团2026年10月和11月的账单 | 两期覆盖 2/2，后期减前期 **+25.77 元**；月租 20.00、用量费 5.00、冲正 -1.23、待归类 2.00 |
| EN-WORD-003 | 集团2026年11月账单是多少？ | 集团 2026-11 覆盖 2/2，合计 **215.77 元**，凭据 A/B 两户 |
| EN-WORD-004 | 东区2026-11比2026-10贵了多少 | 东区两期覆盖 1/1，后期减前期 **+25.77 元** |
| EN-WORD-005 | 查询2026年11月集团账单 | 集团 2026-11 合计 **215.77 元** |
| EN-WORD-006 | 麻烦查一下集团2026年11月的账单 | 集团 2026-11 合计 **215.77 元** |

6 条均 `status=COMPLETE`、`statementStatus=OK`、`evidence=true`、`stage=read`；旧版 `CLARIFY` 误拒绝已消失。这也验证了上一轮指出的两条设计规则：前缀/语序/缩写月份可解析；单期默认查账、两期比较默认差额。旧资产 `AtlasEnterprise` 的 18/24 基线仍在历史报告中，没有改写。

### 4.3 8 条失败明细

全部在 `old`（客户原问 240）组：

| 用例 | 原问 | 失败路径 | 口径 |
| --- | --- | --- | --- |
| U042 | 11月比10月，谁的流量多用得最多？前十个就好 | `VALUE .rows[0].values[0].bill` | 旧金标要求额外带出 `bill` 字段；新版按最小字段返回 |
| U045 | 上月NOC按流量从多到少排一下，用两张卡的合到一行 | `VALUE .rows[0].values[0].bill` | 同上 |
| U051 | 上个月花到两百块和两百以上的，全列给我，我找部门核对 | `VALUE .rows[0].values[0].usage` | 旧金标要求额外带出 `usage` |
| U052 | 上月有好几张卡的人里，谁话费排前五？ | `VALUE .rows[0].values[0].usage` | 同上 |
| U054 | 11月用量最少的五个人给我，没用的先别算 | `VALUE .rows[0].values[0].bill` | 旧金标要求额外带出 `bill` |
| U086 | 研二的群里上月谁用得多？跨组协作的人也要算上 | `VALUE .rows[0].values[0].bill` | 同上 |
| U093 | 只看自带手机走公司报账的，上个月流量前五给我 | `VALUE .rows[0].values[0].bill` | 同上 |
| U168 | 11月一兆都没用但有赠送流量的员工帮我找出来，还剩多少？ | `GROUP .order` | 旧金标按配额排序，新版按余量排序；样本中余量与配额同序但排序键不同 |

旧组共 240 条：232 PASS；其中 20 条守卫全部通过。包方设计文档将这 8 条列为“旧回归仍需评审”，并明确保留扣分；本次没有改金标或放宽规则。其余 229 条（session 24 + follow 15 + transfer 64 + dept 12 + challenge 42 + acceptance 32 + fresh 40）全部通过。

### 4.4 冻结首测 40 条

- 包内 `history/r3/fresh-graded.jsonl`：**37/40 = 92.5%** 首测通过；失败 `X020`（税/优惠并列漏税）、`X027`（“头一个”返回 10 行）、`X039`（删除写意图被当查询返回金额）。
- 修复后这 40 条转为回归集，本轮 **40/40**。报告同时保留这两个数字：**不能拿修复后的 40/40 当作未见样本准确率**；只有首测 37/40 具有冻结盲测含义，且样本只有 40 条、由开发方编写，不能外推生产准确率。

### 4.5 Windows 运行问题与修复

包方 README 注明其验证环境为 Linux，未在 Windows 实机运行；本次在 Windows 首次实跑发现：

- 首次 `node --test next/eval/contracts.test.mjs` 失败：`@ladybugdb/core/lbugjs.node` 加载报 `ERR_DLOPEN_FAILED`（“The specified module could not be found”）。
- PE 导入表确认 `lbugjs.node` 依赖 `libssl-3-x64.dll` 与 `libcrypto-3-x64.dll`，包内没有携带这两个 OpenSSL 3 DLL；系统已装 VC++ 运行库。
- 将本机 Python 自带 OpenSSL 3 DLL 目录加入 `PATH` 后，LadybugDB 与 DuckDB 均正常加载；8 条契约测试 8/8，全量验证退出码 0。
- 复现脚本：`runtime/integration/atlas321/run-atlas321-verify.ps1`（自动把该目录加入 `PATH`，无交互）；首次失败日志 `contracts-test.log`，修复后日志 `verify-3.2.1.log`。上线前应把 OpenSSL 依赖随包携带或在部署文档中显式声明。

## 5. 既有电信 76 条（单独口径）

- 环境：`TELECOM-CYPHER-AGENT` → 8006 真实 NL→Cypher → 8004；2027-01-01 实跑结果 **74/76 = 97.37%**，0 ERROR。
- 失败：`CYPHER-BIZ-015`（模型答查询为空，缺 `BIL_001/CUS_001`）、`CYPHER-REAL-006`（金额/资费计划正确但漏 `PRI_001`）。
- 本次旧 agent-eval、Studio、8006/8004 均停机，未重跑这 76 条；它们不属于 3.2.1 包的能力范围（包内没有电信 NL→Cypher Agent），因此不纳入“3.2.1 成功率”。若并入合并清单合计，只能标明“混合口径”。

## 6. 自优化/自演化工具与用例

工具目录：`Atlas-Optimizer-2.1/`；实际执行结果：

| 检查 | 结果 |
| --- | --- |
| 优化器单元测试（`node --test tests/*.test.mjs`） | **19/19 PASS**，覆盖批跑、配对记忆、经验迁移、经验卡、agent-eval 适配等 |
| 3.2.1 的 `archive.mjs` 经验入库 | 114 对修复前后样本 **inserted 114 / skipped 0**；7 张方法卡，9 个修复事件，全部 `WEAK` |
| `optimizer-178.jsonl` 加载 | `loadCases` **178/178**；178 条全部是 469 条的子集（transfer 64 + challenge 42 + acceptance 32 + fresh 40） |
| 迁移实验 | `migrate.mjs` 退出码 0；120 实体/250 关系改名、用量变更及故意结构冲突均按预期阻断 |
| `core/replay.mjs` 经验回放 | before 1 → after 5，assessment `WEAK`，action `KEEP`，`deploy=false`（仅候选，不自动发布） |

自优化工具的作用是把“修复前失败→修复后通过”的配对样本归因成方法卡；所有卡片均为 `WEAK`，不能当作独立验证或自动上线依据。本报告没有把自优化经验回放算入业务成功率。

## 7. 局限与判断

- **不是统一准确率**：3.2.1 的 8 组题包含开发回归、续答、部门/权限协议；包方明确要求分组看。合并 545 条只是清单级计数，且电信部分来自另一运行时、另一时间。
- **本地模拟不是真实模型**：3.2.1 默认 QuickJS + 本地仿真账本，`semantic` 可选接口本次未启用；因此这是确定性解析/执行/回放成绩，不是“真实大模型 + 生产数据”的准确率。
- **唯一盲测信号只有 40 条**：首测 37/40（92.5%），修复后 40/40；样本由开发方编写、共享账本，Wilson 区间也不能外推生产。
- **旧题 8 条仍有争议**：7 条是旧金标额外字段、1 条是排序键口径，不是简单算错金额；但按统一规则仍记 FAIL。
- **版本元数据**：`Hybrid-Billing/package.json` 仍为 3.1.0，文档/资产为 3.2.1；`@ladybugdb` 缺少随包 OpenSSL 3 DLL。两点应在正式发布前修正。
- **旧平台状态**：本次没有重启旧 agent-eval/8006；旧 76 条仅为既有结果，时间戳为 2027-01-01。若需要“当天重跑”的电信结果，需要另行启动旧栈。

## 8. 产物与复跑

| 文件 | 内容 |
| --- | --- |
| `runtime/integration/atlas321/merged-catalog.jsonl` | 合并后的 545 条清单（469 AtlasNext + 76 电信），含 runner/fixture/set/来源 |
| `runtime/integration/atlas321/merged-results.jsonl` | 545 条逐题结果（pass、miss/traceId/ms 或 executionId/score/reason） |
| `runtime/integration/atlas321/merged-summary.json` | 分组、失败、重叠、optimizer、合并合计与注意事项 |
| `runtime/integration/atlas321/verify-3.2.1.log` | 本轮 Windows 全量验证日志 |
| `runtime/integration/atlas321/contracts-test.log`、`optimizer-tests.log`、`optimizer-replay.log` | 契约测试、优化器 19 项测试、经验回放 |
| `runtime/integration/archive/atlas-3.2.1-vendor-release/` | 包方原始 release 快照（运行前的 28 个文件：23 个顶层文件 + 5 个 `experience/` 文件） |
| `runtime/integration/atlas321/SHA256SUMS-vendor.txt` | 包方校验清单副本 |
| `design-package-3.2.1/` | 解压后的完整 3.2.1 工作副本（本轮验证改写了其 `next/release`；原始快照见上） |

复跑：

```powershell
# 1) 3.2.1 全部本地验证（自动设置 LadybugDB 所需 OpenSSL DLL PATH）
powershell -NoProfile -ExecutionPolicy Bypass -File runtime\integration\atlas321\run-atlas321-verify.ps1

# 2) 重新合并当前清单与 3.2.1 结果
& 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe' `
  runtime\integration\atlas321\build-merged-suite.mjs `
  --release D:\GitSpace\Atlas\design-package-3.2.1\Hybrid-Billing\next\release --label rerun
```

> 建议：把 3.2.1 作为企业问账候选版本单独迭代。下一轮真正有说服力的指标，应新增一批**未参与本次修复**的冻结盲测（不计入本轮 40 条），并明确 8 条旧金标争议的最终业务口径；不要把合并清单的 98.17% 或修复后的 40/40 当作生产准确率。

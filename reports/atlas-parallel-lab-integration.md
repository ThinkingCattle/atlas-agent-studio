# Atlas-Parallel-Lab 最新设计并入当前 3.2.1 代码报告

- 时间：2027-01-02 16:35–16:40（Asia/Shanghai）
- 输入：`C:\Users\WIN\Downloads\Atlas-Parallel-Lab.zip`（2,444,753 字节，130 个条目）与 `C:\Users\WIN\Downloads\Atlas-Review.md`
- 原始包完整校验：129/129 个文件 SHA-256 与 `SHA256SUMS.txt` 一致；单独提供的 `Atlas-Review.md` 与包内副本 SHA-256 完全相同（`03730ab1…`）
- 合并目标：`design-package-3.2.1/`，保留现有中文 3.2.1、实时 DeepSeek live 补丁和默认生产路径不变

> **后续验证（2027-01-02 17:00–17:09）：** 按用户要求改用 DeepSeek Flash 规划、补齐本地 BGE-small-en-v1.5 ONNX 向量，并注册 agent-eval 环境 **#33**、创建 12 条平台用例、完成真实任务 **#90**（11 PASS / 1 FAIL = 91.67%，严格计划+答案 11/12）。这取代了下方“尚未注册/未跑真实模型”的当时状态；详细结果与限制见 [Parallel Lab · DeepSeek + agent-eval 验证报告](atlas-parallel-lab-agent-eval.md)。本报告的离线合并验证（11/11 测试、回放 11/12·9/12·10/12）保持不变。

## 1. 结论

新设计已作为**新的实验路径**并入当前 3.2.1 工作代码，没有替换当前中文 3.2.1 的默认问账链路：

- `Atlas-Parallel-Lab`（主 Agent 语义规划、五路检索、置信度、严格守卫、回放/测试/优化经验）已放入当前包；
- `Atlas-Model-Trial` 作为回放金标与模型试验资料一并放入；
- 新英文数据层 `Hybrid-Billing/en` 已并入当前共享 `Hybrid-Billing`；
- 当前 `Atlas-Studio-2.3` 直接承载 `AtlasParallel/EnterpriseRecall` 资产，不再保留重复的 `Studio-Lab` 副本；
- 新包自带的 `Studio-Lab` 是当前 Studio 的旧版局部验证副本（仅支持 QuickJS，未含当前 Windows 本地引擎与 live 补丁）；其需要的解析器超时配置 `ATLAS_RESOLVE_MS` 已合并进当前 Studio，现有 live 模式补丁全部保留。

离线验证通过：**11/11 结构测试**；short / full / adaptive 三组回放分别 **11/12、9/12、10/12** 项严格通过，与厂商原始结果完全一致；当前 Studio 可以导入该资产并取得目标 revision。

## 2. 合并映射

| 新包内容 | 并入位置 | 说明 |
| --- | --- | --- |
| `Atlas-Parallel-Lab/runtime`、`offline`、`tests`、`optimizer`、`studio`、`results` | `design-package-3.2.1/Atlas-Parallel-Lab/` | 61 个文件；保留设计与运行数据 |
| `Atlas-Parallel-Lab/Studio-Lab` | **不保留** | 当前 `Atlas-Studio-2.3` 已包含其 QuickJS 本地模式并额外带有 Windows 本地引擎与 live 补丁；把 `Studio-Lab` 需要的 `ATLAS_RESOLVE_MS` 支持合入当前 Studio，不引入旧副本 |
| `Atlas-Model-Trial/` | `design-package-3.2.1/Atlas-Model-Trial/` | 回放金标、模型对照结果与评分脚本 |
| `Hybrid-Billing/en/` | `design-package-3.2.1/Hybrid-Billing/en/` | 10 个英文身份、范围、指标、执行与呈现模块；与现有 3.2.1 数据/执行层共用 |
| `Atlas-Review.md`、`Case-Review.md` | `design-package-3.2.1/Atlas-Parallel-Lab/` | 最新设计评审与逐题复核 |
| `AtlasParallel.zip` | `design-package-3.2.1/Atlas-Parallel-Lab/studio/AtlasParallel.zip` | 由当前 Studio 2.3 的 `archive.js` 重建后，34 个逻辑条目内容与厂商包完全一致 |

为适配当前 Studio 做的修改：

- `Atlas-Studio-2.3/src/reader.js`：支持 `ATLAS_RESOLVE_MS`（3000–150000 ms），默认仍为 3 秒；备份为 `runtime/integration/atlas321/reader-before-parallel-lab.js`。
- `Atlas-Parallel-Lab/studio/smoke.mjs`：临时 Studio 工作目录从 `Studio-Lab` 改为当前 `../Atlas-Studio-2.3`。
- `Atlas-Parallel-Lab/studio/build.mjs`：`pack/unpack` 改为引用当前 `../Atlas-Studio-2.3/src/archive.js`。
- `Atlas-Parallel-Lab/README.md`：更新为当前合并后的路径与运行方式（不再要求单独安装 `Studio-Lab` 依赖）。

现有中文 3.2.1 的 `AtlasNext/EnterpriseCare`、其离线 `next/release` 结果和 live DeepSeek 补丁均未替换；新架构仍按设计评审建议作为独立实验路径运行。

## 3. 验证结果

### 3.1 离线回归与回放

在 `design-package-3.2.1/Atlas-Parallel-Lab` 下使用当前 3.2.1 依赖运行：

| 验证 | 结果 |
| --- | --- |
| `node --test tests/lab.test.mjs` | **11/11 PASS** |
| `node offline/diagnose.mjs` | 退出码 0 |
| `node offline/replay.mjs` | 退出码 0；见下表 |
| `node offline/risk.mjs` | 退出码 0；风险/校准结果与原包一致 |
| `node optimizer/memory.mjs` | 退出码 0，输出 `Review-only lessons: 23` |
| `node offline/report.mjs` | 退出码 0 |
| 当前 `Atlas-Studio-2.3`：`node --test test/*.test.js` | **30/30 PASS**（合入 `ATLAS_RESOLVE_MS` 后回归） |

三组规划回放的实际运行结果（使用真实 DuckDB/LadybugDB 重做查询、核账和评分，不调用模型）：

| 方案 | 严格通过（计划与答案） | 仅答案正确 | 错答直答 | 停止 | 总 tokens |
| --- | ---: | ---: | ---: | ---: | ---: |
| short（五路融合后 8 项） | **11/12** | 11/12 | 1 | 0 | 3,544 |
| full（47 项全量） | **9/12** | 9/12 | 2 | 1 | 8,587 |
| adaptive（弱证据改写再检索） | **10/12** | 11/12 | 1 | 0 | 3,740 |

以上数字与 `design-package-parallel-lab` 原始包结果完全一致。`results/replay.json` 和 `lessons.*` 因本次运行刷新了时间/生成字段，其余回放输入与诊断、风险、分面、时序、studio 样本结果逐字节未变（例如 `diagnostics.json`、`risk.json`、`facets.json`、`timing.json`、`checks.txt`、`proposals.jsonl`、`control.jsonl`、`supplement.jsonl` 均相同）。

### 3.2 Studio 资产

- `node studio/build.mjs` 退出码 0；用当前 Studio 的 `archive.js` 重建的 `AtlasParallel.zip` 34 个内部条目与厂商 ZIP 逐条内容相同（ZIP 压缩字节因打包器不同而不同）。
- 用当前 `Atlas-Studio-2.3` 本地模式做导入验证：成功创建工程 `AtlasParallel`，Agent 为 `EnterpriseRecall`，目标 `AtlasParallel/EnterpriseRecall` 返回 `role=finance`、`engine=quickjs`、`revision=493949d7cf43`，项目列表为 `Atlas / Atlas43Lab / AtlasParallel`。
- 验证脚本：`runtime/integration/atlas321/check-parallel-asset.mjs`；验证日志：`runtime/integration/atlas321/parallel-lab-studio-check.log`。

## 4. 新设计在当前代码中的位置

- 设计评审与实测结论：`design-package-3.2.1/Atlas-Parallel-Lab/Atlas-Review.md`
- 逐题英文问答：`.../Atlas-Parallel-Lab/Case-Review.md`
- 运行入口：`.../Atlas-Parallel-Lab/offline/*.mjs`、`runtime/*.mjs`、`studio/smoke.mjs`
- 测试：`.../Atlas-Parallel-Lab/tests/lab.test.mjs`
- 经验导出：`.../Atlas-Parallel-Lab/results/lessons.jsonl`（23 条，review-only）
- Studio 资产：`.../Atlas-Parallel-Lab/studio/AtlasParallel.zip`
- 共享英文数据层：`design-package-3.2.1/Hybrid-Billing/en/`

按设计评审，当前定位是**独立实验工程 / 可导入 Studio 资产**，不是正式生产链路：

- 主 Agent 负责判断交付物、口径和依赖；宿主负责权限、证据、只读查询和核账；
- 五路召回（术语、BM25、向量、结构、历史）+ 相对分差置信度仅用于诊断，当前没有一档可自动跳过复审；
- 设计评审建议继续实验、暂缓生产发布；本集成保留这个边界。

## 5. 尚未完成 / 限制

1. **Qwen3-4B 仍未验证**：模型权重和 `llama.cpp` 服务器未随包提供。后续按用户要求用 `deepseek-flash` 替代规划器，并补了一个本地真实 BGE-small-en-v1.5 ONNX 向量服务，完成了 12 条真实模型、真实数据库、经 Studio 资产与 agent-eval 平台执行的验证；这不是 Qwen 结果，也不是 469 条全量结果。详见 [DeepSeek + agent-eval 验证报告](atlas-parallel-lab-agent-eval.md)。
2. **agent-eval 注册已在后续完成**：已注册环境 **#33**（`AtlasParallel/EnterpriseRecall`，revision `7073cbf6…`），创建 12 条用例（596–607），平台任务 **#90** 完成：11 PASS / 1 FAIL / 0 ERROR，91.67%。当前只走 Studio 资产的 short 规划路径，未启用 adaptive 弱证据改写；详见过渡后的验证报告。
3. **仍是独立实验路径**：本次没有把主 Agent 规划器替换为当前 3.2.1 中文 `AtlasNext` 的默认入口。若要提升为默认链路，需要另行决定产品切换、中文/英文数据与模型策略、长期适配服务及平台验收。
4. **Git 推送未完成**：根目录仍不是 Git 仓库；目标远端和 GitHub 认证尚未提供，当前只有本地合并代码。推送前的整理清单和阻塞项见交付说明。

## 6. 复现

```powershell
cd D:\GitSpace\Atlas\design-package-3.2.1\Atlas-Parallel-Lab
$node = 'C:\Users\WIN\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe'
& $node --test tests/lab.test.mjs
& $node offline/diagnose.mjs
& $node offline/replay.mjs
& $node offline/risk.mjs
& $node optimizer/memory.mjs
& $node offline/report.mjs
& $node studio/build.mjs
& $node ..\..\runtime\integration\atlas321\check-parallel-asset.mjs
```

在 Windows 上需要给 LadybugDB 注入 OpenSSL 3 DLL 路径，沿用现有 `runtime/integration/atlas321/run-atlas321-verify.ps1` 或手动将 Python 的 `DLLs` 目录加入 `PATH`。

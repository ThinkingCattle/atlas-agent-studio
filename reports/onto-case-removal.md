# ONTO-* 合成本体用例清理记录

> **后续变更（2027-01-01 15:24）：** 本记录是 15:12 清理 ONTO 后的状态；随后按用户“用例要是实际用户问法”的要求，活动集重建为 **100 条真实使用问法**（企业月度账单 24 + 电信业务 76），原 7 条 Studio 工具探针与 22 条 Cypher 边界探针也已退役。当前平台状态与通过率以 [真实使用评测集](real-usage-suite.md) 和 [真实使用批跑报告](eval-batch-usage.md) 为准。本记录中的“当前 105 条”等表述仅代表当时。

- 时间：2027-01-01 15:12（Asia/Shanghai）
- 指令：用户指出 `ONTO-HOP-LAB-QUERY` 这类测试用例没有意义，要求直接移除。
- 处理口径：移除全部 `ONTO-*` 合成本体 fixture 用例族（6 个环境、297 条用例），保留 Studio 与 Cypher 的真实用例。历史批跑报告和状态文件留档，不重写历史结果。

## 1. 删除前范围

| 类型 | 对象 |
| --- | --- |
| 环境（6） | `ONTO-CLEAN-QUERY`(#25)、`ONTO-HOP-LAB-QUERY`(#26)、`ONTO-SPARSE-QUERY`(#27)、`ONTO-BROKEN-QUERY`(#28)、`ONTO-FANOUT-QUERY`(#29)、`ONTO-AMOUNTS-VERIFY`(#30) |
| 用例（297） | 上述 6 个环境内的全部用例：120 + 154 + 4 + 1 + 2 + 16 |
| 任务（12） | 仅绑定上述 ONTO 环境的批跑/复跑任务：#7、#8、#10、#11、#12（pilot），#16、#17、#18、#19、#20、#52（full），#85（ERROR 定向复跑）。全部为 `COMPLETED`，无运行中任务 |
| 平台对象总数（删除前） | 10 个环境（9 真实 + 1 冒烟）、403 条用例（402 真实 + 1 冒烟）、19 个任务 |

保留的真实用例：

- `STUDIO-TELECOM-BN`：5 条
- `STUDIO-TELECOM-AR`：2 条
- `TELECOM-CYPHER-AGENT`：98 条（25 条业务场景 + 73 条真实使用场景）
- 另有平台冒烟用例 `SMOKE-MOCK-001`、环境 `SMOKE-MOCK-OFFLINE`、任务 #9 保留。

## 2. 备份

删除前已存档到 `runtime/integration/archive/`：

| 文件 | 内容 |
| --- | --- |
| `onto-removed-backup.json` | 6 个 ONTO 环境的完整配置、297 条用例的完整对象、12 个 ONTO 任务及其全部执行记录（共 304 条执行摘要） |
| `suite-manifest-402-before-onto-removal.jsonl` | 删除前 402 条用例清单（含 ONTO 金标与来源） |
| `suite-summary-402-before-onto-removal.json` | 删除前套件汇总 |
| `eval-setup-state-402-before-onto-removal.json` | 删除前平台环境/用例/模型映射状态 |

另保留原始证据：`runtime/integration/eval-batch-state.json`、`eval-retry-state.json`、`eval-pilot-state.json`、`reports/eval-batch-full.md`、`reports/eval-retry-error.md`、`reports/pilot-batch.md`。历史基线仍为 399 PASS / 2 FAIL / 1 ERROR，定向复跑 #85 PASS/100，有效 400/402；这些是**归档结果**，不再代表当前平台的活动用例集。

## 3. 已执行操作

1. 通过 `POST /api/v1/cases/batch-delete` 软删除 297 条 ONTO 用例：`deleted=297, missing=[]`（进入平台回收站；平台只提供软删除，没有硬删 API）。
2. 通过 `DELETE /api/v1/tasks/{id}` 硬删除 12 个仅绑定 ONTO 环境的任务及其执行明细/冷盘 Trace（这是物理删除 ONTO 环境的前置条件，因为平台禁止删除仍被历史任务引用的环境）。备份见上。
3. 通过 `DELETE /api/v1/environments/{id}` 物理删除 6 个 ONTO 环境，全部成功。
4. 重新执行 `build-manifest.mjs` 与 `setup-eval.mjs`，刷新 `suite-manifest.jsonl` 与 `eval-setup-state.json` 为当前有效范围。

命令与结果可在 `runtime/integration/onto-removal.log`、`onto-removal-result.json` 复核；删除脚本为 `runtime/integration/remove-onto-cases.mjs`（不带 `--execute` 为只读预览）。

## 4. 删除后状态

| 项目 | 数量 |
| --- | ---: |
| ONTO 环境 | **0**（原 6 个已物理删除） |
| 活动 ONTO 用例 | **0**（297 条已软删除入回收站，不在活动用例库） |
| ONTO 历史任务 | **0**（12 个任务及执行记录已删除，备份留档） |
| 活动真实环境 | **3**：`STUDIO-TELECOM-BN`、`STUDIO-TELECOM-AR`、`TELECOM-CYPHER-AGENT` |
| 活动真实用例 | **105**（7 Studio + 98 Cypher），全部绑定 DeepSeek 裁判 #10 |
| 全部活动用例（含平台冒烟） | **106** |
| 全部活动环境（含冒烟） | **4** |
| 剩余任务 | **7**：#4、#5、#6（pilot 的 Studio/Cypher）、#9（平台冒烟）、#13、#14、#15（full 的 Studio/Cypher），均 `COMPLETED` |
| Studio 工程 / 模型记录 | 4 个工程 / 2 个模型未受影响（runs 历史保留） |
| 仿真服务 | 8004/8005/8006/8007 仍在线，未删除服务代码；8005 仅不再被活动用例引用 |

## 5. 脚本与默认范围

- `runtime/integration/build-manifest.mjs`：默认只输出 **105** 条 Studio + Cypher 用例；传入 `--include-ontology`（或 `INCLUDE_ONTOLOGY=1`）才重新生成含 297 条 ONTO 的 402 条清单。
- `runtime/integration/env-defs.mjs`：6 个 ONTO 环境改为仅由 `INCLUDE_ONTOLOGY=1` 选入；默认只保留 3 个真实环境定义。
- `runtime/integration/setup-eval.mjs`：按新默认清单/环境刷新状态；不会自动导入或重建 ONTO。`suite-summary.json` 已更新为 105 条。
- `runtime/integration/run-batch.mjs`：默认按 `eval-setup-state.json` 当前 105 条用例创建任务；历史 402 条运行需显式使用归档目录/旧状态，不建议直接覆盖现有状态。
- `runtime/integration/verify-final.mjs`：已改为校验“当前活动范围”（105 条真实用例、3 个真实环境、无 ONTO 环境/用例、剩余 7 个任务均完成），并单独校验归档的 402 基线未被改写。

## 6. 如需恢复

1. 从 `runtime/integration/archive/onto-removed-backup.json` 取出用例 ID/对象；先通过平台回收站恢复这些软删除用例（`/api/v1/cases/{id}/restore` 或批量恢复接口）。
2. 15:12 当时可用 `node runtime/integration/build-manifest.mjs --include-ontology` 重建含 ONTO 的清单；在 15:24 真实使用集重建后，该命令会在当前 100 条上追加 297 条 ONTO（共 397 条），**不包含**随后退役的旧 Studio/Cypher 29 条探针。若只恢复 ONTO 部分，在 `INCLUDE_ONTOLOGY=1` 下运行 `setup-eval.mjs` 重建 6 个 ONTO 环境并导入；若要完整恢复旧 402 集，需用 `archive/suite-manifest-402-before-onto-removal.jsonl` 与备份手工恢复全部旧用例。ONTO 用例代码在回收站中仍占用，必须先恢复，不能直接重复创建。
3. 已物理删除的 12 个历史任务/执行记录无法通过平台原样恢复；其任务元数据与执行摘要保存在 `onto-removed-backup.json`，完整业务结果见历史报告与 state JSON。需要重现可在恢复环境后用原命令重新批跑。

> 注意：本操作只影响 agent-eval 平台的对象；不会删除仓库里的本体测试集、8005 适配器代码或 8004–8007 服务。也不影响 Studio 的真实工程与历史运行记录。

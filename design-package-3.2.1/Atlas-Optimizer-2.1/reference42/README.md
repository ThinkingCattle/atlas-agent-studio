# Atlas 4.2 自优化工具 · 本地版

从上次修正过直达接口的 4.2 工程独立提取。新增 optimize.js、tools/replay.js、路径夹具导出与中文汇总。已包含回放需要的业务引擎、提示资产、配置、样例和测试。无需 Python、模型密钥、数据库或 npm install。平台脚本在 src 与 dist，采用 ES5。以下离线工具使用 Node.js 24，不能粘贴到平台工作流节点。

## 先跑样例

在解压后的 Atlas-Optimizer-4.2 目录打开终端，运行

    node optimize.js

正常退出码为 0。打开 reports/demo/汇总.md，再看 reports/optimizer.json。入口会构建 dist、运行训练与回放、独立核对直达查询五个用例，并故意注入一次失败验证阻断。reports/fault/gate.json 应为 BLOCKED。只有全部检查符合预期才给 DEMO_PASS，deploy 始终为 false。命令会覆盖当前目录内同一模式的报告，如需保留旧数据请另复制目录后运行。

## 工程导航

| 模块 | 输入与操作 | 输出 |
|---|---|---|
| stats.js、src/dict.es5.js | 已审核历史按租户、版本、场景及父实体统计，90 天窗口，排除重复与冲突，隔离测试 trace | candidate.json、changes.json、metrics.json、previous.json |
| mine.js | 对审核问法按口径分组，支持度达到 3 条独立 trace 才建议审核别名 | suggestions.json |
| downshift.js | 比对模型和确定性计算的正确性、耗时、token | downshift.json |
| tests/optimizer.es5.js、tools/replay.js | 按任务合同发现多路径，在状态与权限切片逐一回放，比较合格路径 P95 | reports/replay.json，或命令行输出 |
| tools/grade.js | 比较允许的子图、语义 IR、最终行结果 | graph.json、evaluation-input.json |
| tools/score-agent.js | 对外部模型的真实行动和目标 ID 评分 | 命令行 JSON |
| run.js、optimize.js | 构建、本地门禁、故障注入及回归 | gate.json、direct-audit.json、汇总.md |

## 替换成脱敏数据

先复制 fixtures/sample.json。保留 tenant、schema、asOf、history、cases。history 使用 split=train、confirmed=true、有效日期、唯一 trace、term、kind、scene、parent、id 和 rejected 数组。属性必须写父实体。每条 cases 另设 gold、allowed 和基础候选 base。测试 trace 不得出现在训练集。previous 为同租户、同版本的旧词典分片，可删除。导入需自行提供 questions、calls、graphCases 等可选字段，格式参考 fixtures/questions.json、fixtures/calls.json、reports/demo/evaluation-input.json。仅使用脱敏副本。

    node optimize.js fixtures/sample.json

这个命令演示自定义数据入口，预期退出码 1。检查 reports/import/汇总.md 和 gate.json。IMPORT_BLOCKED 表示只完成片段评测，不能将演示链路当作真实业务回放。内置断言和路径样例仍来自本地夹具。若为 BLOCKED 或输入异常，以 reports/optimizer.json 的错误为准，不要使用残留旧报告。候选文件不自动写回线上。

## 单独运行

    node tools/replay.js fixtures/paths.json
    node tools/grade.js reports/demo/evaluation-input.json
    node tools/score-agent.js --blind
    node tools/score-agent.js predictions.json
    node tools/prompt.js plan payables
    node tests/direct-audit.js

predictions.json 需自行采集，格式为含 id、action、goals 数组字段的对象列表，每题一条。不要把 fixtures/agent-eval.json 的答案发给模型。可用 node tests/fixture-path.js 重新生成路径输入。自有路径数据需包含 confirmed 历史、reviewed 真值和每条路线在相同 inputRef、snapshot 下的运行回执。默认每切片至少 30 例、P95 容差 10%。UNIFY_CANDIDATE 表示可送审，SPLIT 保留分流，MORE_REPLAY 补样本，REVIEW 无可用方案。

## 边界

本包自动构建并评测候选。生产接口、真实 LLM、原始日志抽取、动态枚举全量采集、生产推送和自动回滚未接入。历史分析维度.md 为早期设计参考，当前能力以本 README、源码与报告为准。

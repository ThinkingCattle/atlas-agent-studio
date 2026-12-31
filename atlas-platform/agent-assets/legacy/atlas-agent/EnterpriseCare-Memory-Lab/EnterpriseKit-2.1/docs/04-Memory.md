# 企业计费演示的批跑经验与迁移

## 与 Atlas 4.2 的关系

本模块在 EnterpriseCare 2.0 上独立开发。目录名中的 2.1 只是这个实验分支的名称，与原会话附录中的 Atlas 2.1 无版本关系。已对照本次上传的 4.2 设计、验证工程和优化器。该模块保留问题和手段的前后对照，不接管 4.2 的业务入口、词典、路径评测或线上授权。原有 Studio 资产 ZIP 保持不变。

|功能|边界|
|---|---|
|现有自动记录|仅处理本地企业样例中精确别名的配对回放。自定义配对可按下表导入。|
|4.2 原工具|词典、候选、路径与本地替代机会使用各自的报告格式。不能把 4.2 的目录直接传给 recover。|
|后续对接建议|按 trace、目标、业务母本、版本与相同快照关联前后结果。需先扩充问题及方法分类，分开记录候选召回和业务交付，未经匹配的单边报告只供诊断。|
|跨团队|经验只给复验建议。SQLite、客户信息、内部词条及权限留在本地。不得把专家意见或历史命中直接当成业务事实。|

## 快速操作

在本目录的上一级工程根目录执行。Node.js 24 自带 SQLite。命令行可能出现实验特性提示。

```powershell
# 从交付的 2.0 合成报告回填 14 条配对观察。再次执行自动跳过。
node memory/cli.js recover DEMO output/optimization.json data

# 正常使用优化器。打印此前建议，每次有配对结果时自动记忆。
node optimizer/cli.js preview DEMO data

# 查看本租户统计和指定问题母本的轨迹
node memory/cli.js summary DEMO
node memory/cli.js history DEMO A1

# 导出本租户当前范围经验，不打包历史原文
node memory/cli.js export DEMO output/team-pack

# 另做一次隔离演练，得到含正反例的 output/experience.zip
node memory/demo.js
node output/experience/example.mjs
```

Windows 上双击 Export-Memory.cmd 可快速导出 DEMO 持久库。它不自动制造样本。首次使用先执行 recover 或 preview。只需演练可直接使用已打包的 output/experience.zip。优化器 demo 和记忆 demo 均使用临时库，不改变已激活词表。

## 如何处理旧问题

1. 有 2.0 报告和原输入目录时，recover 校验报告摘要和三个输入文件的联合摘要，再按 caseId 精确对齐。支持 output/optimization.json 包装格式和以摘要命名的旧报告。旧报告无时间字段时，优先取演练事件时间，再取文件修改时间，这一回退需要人工确认。没有前后对照时不推断疗效。迁移原始档案前先做只读备份。
2. 其他系统已有历史记录时，把同一个问题在相同金标、数据和权限下的基线及候选结果整理为 memory/pairs.example.jsonl 的结构，批量导入。缺乏基准的客服日志只能作为待标注问题，请先冻结原快照并复测。切勿把用户满意自动当成账务正确。
3. 记录按租户、来源、业务域、版本范围、任务、问题和处理方法分组。family 代表同一原始业务问题，改写同义句保留 family。同批同题同方法重复导入跳过，内容冲突则整批拒绝。回归和核查禁止复用同一母本。每个母本只用最近一次计入当前效果，历史退化和复发保留。
4. 失败变通过是修复，持续失败是未解决，原先通过变失败是退化，修复后再次失败记录为复发。复发针对同一方法、问题和业务母本的重测结果，不代表已经在客户生产系统观察到复发。history 输出逐次记录、时间和摘要。单次试验没有通过发布审批时也能记录经验。
5. 正式回放请一次改变一项。若同时变更模型、提示词与工具，记录只能说明组合版本的效果。当前 Atlas 自动记忆的是固定回放方式下的别名候选，不能由此归因其他模块。身份、核算与证据由对应负责人修复。不会自动调账、写图谱或训练模型。

### 其他团队写回结果

```powershell
node memory/cli.js ingest DEMO memory/pairs.example.jsonl
node memory/cli.js history DEMO f1 custom-v1 synthetic billing
node memory/cli.js summary DEMO - custom-v1 synthetic billing
node memory/cli.js export DEMO output/custom custom-v1 synthetic billing
```

|字段|约定|
|---|---|
|tenant、environment、domain|本地租户，synthetic 合成或 observed 已观测，billing 计费或 general 通用。三者隔离|
|context、version|context 表示可比的模型、流程、金标和数据基准范围，version 记录当次候选。换基准请换 context|
|batch、caseId、family、at|批次、用例、业务母本与含时区的 ISO 时间。前三项使用稳定伪标识，禁止个人信息|
|split、task|regression 或 check。任务限 read、delta、guard、other|
|issue、method|问题和处理方法须在 memory/portable/catalog.mjs 中登记。目前支持 9 类问题和 10 种方法|
|before、after|必填布尔 pass 和 critical。可填 ms、tokens，未填视作缺失。veto 可在整批关键风险时标记受影响记录|

## 怎样判断一个办法值不值得复用

这些是保守的**试用条件**。以同一母本最近一次配对为准，只把过去 90 天内基线失败的问题列入修复分母。至少 3 个失败母本、分布在 2 个批次、含 1 个核查母本，才做方向性判断。正确率与故障率的生产验收需要独立的大样本。

|标签|含义与下一步|
|---|---|
|BLOCK|出现关键风险，停止复用，交由负责人审查|
|REGRESSED|有历史退化或复发。即使最近已修好也需排除原因并在重新确认的基准范围内验证|
|NO_GAIN|在此类已观测失败上没有改善，避免反复试同一方法|
|MIXED|只修好部分，先按错误来源继续细分|
|WEAK / STALE|证据不足或已过期，不能给正向建议|
|TRIAL|有一致的修复记录，可在本地独立核查集试验|
|COST|有改善但配对平均耗时或 Token 增幅超过 25%。需要接收方显式接受成本才能选用|

耗时变化使用双方都有观测值的所有有效配对。修复前可能只执行了澄清，修复后执行完整核算，比较时要结合任务完成率。未采集 Token 时不记为零。保护样本全部通过仅代表没有观察到退化。

## 独立导出与应用

对外只交付生成的经验 ZIP。不要分发完整工程、state、原始评测报告和客户数据。包内有 summary.csv、report.md、experience.json、rules.jsonl、固定的 catalog.mjs 与 adapter.mjs、可运行的 example.mjs 和 README.md。原始问答、企业词汇、客户标识与账单明细不进入经验包。经验包仍含小样本聚合数与成本，应按组织要求审批。

对方不需要安装 Atlas。支持 Node.js 的程序可直接 import，其他语言可启动子进程读写 UTF-8 JSONL。适配器默认仅输出建议。只有接收方批准固定摘要、环境和业务域匹配、使用本地已审词典并由可信宿主确认授权后，才允许在本地回放中选择单期或两期路由。示例函数使用虚构数据，不直接执行企业财务操作。对方的结果可再通过 ingest 写回新的本地经验库。撤掉策略即恢复观察模式。

内置演练把 2.0 合成报告中的 4 个术语问题与 2 个新的集团问法汇总，再实际验证仅做字符规范化的效果。六个问题重复使用同一套底层合成账户，不能解释为独立企业样本。上次 2.0 的单次回填本身不足以推荐方法。历史记录只会对后续 preview 提示经验，原发布门槛、审核和回滚继续独立执行，经验不能替代当前版本验收。

## 运维边界

本地 SQLite 路径为 state/租户/experience.sqlite。数据库内不保存原始问题文本，标识以本地随机盐散列。租户目录依赖主机文件访问控制，尚未提供多用户身份、磁盘加密、自动清理或远程同步。90 天是评估窗口，并非自动删除策略。备份时使用 SQLite 一致性备份或先关闭写入端。外部输入需要可信标注与业务负责人审批。经验包摘要校验只用于识别内容变化。

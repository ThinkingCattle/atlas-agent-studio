# Atlas Optimizer 1.0 · 电信计费 Agent 自优化工作台

在本机把已复核的查询失败转成目标别名，比较修改前后的主键与关系证据，导出可在 Atlas 中试用的 TelecomAtlas 工程。支持人工确认和逐级回退。不会改生产系统、财务数据、模型权重或现有 Atlas 工程。

## Windows 首次使用

1. 将 ZIP 完整解压到可写目录，例如 `D:\GitSpace\Agent\AtlasOptimizer`。请勿在压缩软件内直接双击运行。
2. 双击 `Start-Optimizer.cmd`。随包提供 Windows x64 Node.js 24，运行优化器无需安装依赖、Docker、Neo4j 或配置 API 密钥。若浏览器未打开，复制控制台内完整本机链接到浏览器，仅自己使用。
3. 进入“演练 · 旧版回放”，点“运行对照评测”。预期新增 5 个别名、训练 0/5 → 5/5、留出 5/10 → 10/10、旧版固定检查 331/331。点击留出问题，对照路径和关系 ID。点击“下载评测”和“下载候选 ZIP”留存结果。
4. 确认后可在“版本记录”回退。不同页面同时操作时请先刷新。关闭浏览器不代表停止服务，在命令窗口按 Ctrl+C 结束。
5. 要在 Atlas 验证，导入工作台导出的 `TelecomAtlas-版本号.zip`。请使用新工程名保留旧版本。优化器整包不能作为智能体工程导入。真正运行 Atlas 沙箱仍需原 Atlas 工作台及其 Docker 环境。

## 在本地工作区体验增量优化

切换到“本地 · TelecomAtlas”，已有 5 个确认别名，不增加新反馈时评测会保留基线。进入“反馈审核”，可粘贴此前 TelecomKit 操作指南中的同一组演练问题。以下两行是旧指南示例转成导入格式，不是新增业务测试集。

```jsonl
{"query":"账单 INV_001 的计费子项","target":"ChargeItem","expectedKey":"CHA_001","split":"train"}
{"query":"客户 CUS_002 的计费子项","target":"ChargeItem","expectedKey":"CHA_002","split":"holdout"}
```

导入后按“待审核”筛选。逐条点击“审核”，先按独立凭证核对训练与留出用途及正确主键，再确认标注。运行对照评测后，检查新增的“计费子项”与两条关联证据。下载候选包试用，确认后再切换。演示请在独立解压副本中操作，成功切换会锁定本次已用标注。若显示新增 0 条，先检查是否已经导入相同问题。

仅导入脱敏内容，不要上传整个运行数据库。问题、标注和报告以明文保存在本机。输入前须脱敏，过滤器无法识别所有个人信息。停止服务后备份整个 `data` 文件夹及对应程序版本。程序不会自动同步服务器。

## 自检与文档

Windows PowerShell 在当前目录执行 `.\runtime\node.exe selfcheck.mjs`。Linux 或 macOS 使用本机 Node.js 24 执行 `node selfcheck.mjs`，运行 `node server.mjs` 后手动打开终端链接。若 Node 提示 TypeScript 类型擦除为实验能力，检查是否同时显示自检 OK 或本机地址。CLI 详细参数见设计文档。

- [工具详细设计与操作说明](docs/Optimizer-Design.html)　[Markdown 源文件](docs/Optimizer-Design.md)
- [480 条测试用例与数据构造策略](docs/Testing-Strategy.html)　[Markdown 源文件](docs/Testing-Strategy.md)

测试部分为规划，未新建 480 条用例、数据集或执行结果。`tests` 中仅复用旧版回归和教学标注。旧版评分不代表生产准确率或 95% 业务覆盖。

## 版本与来源

本地单人试用版，按 Atlas v1 接口适配。`source/ontology.zip` 为用户提供的本体，`source/baseline.json` 保存旧版 5 个演示词。包内包含本体和用户资产，请勿作为公共演示素材分发。

`vendor` 包含 Atlas 工程归档模块、fflate、Zod 的运行依赖和相应许可。Windows x64 便携 Node.js 24.24.0 及许可位于 `runtime`。未附带外部模型或第三方服务密钥。

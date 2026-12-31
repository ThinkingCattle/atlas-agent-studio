# Atlas 4.3 融合设计与演示

先在浏览器打开 Atlas-4.3.html。九个问题使用固定的决策示例，执行结果由同一个 ES5 核心计算。网页可切换场景、注入故障、查看每个节点的职责和返回值。无需联网、服务器或模型密钥。Atlas-4.3.md 是编辑稿。

## 在 Studio 中看工作流

只导入 Atlas43Lab.zip。工程名 Atlas43Lab，Agent 为 EnterpriseCare43，与原来的 AtlasEnterprise 分开。导入同名工程前先保存已有版本。通过工具引用三张可编辑画布。

|画布|责任|
|---|---|
|directBill|直达请求先核对输入和登记问法，允许后进入 executeBill|
|planBill|校验两个并列目标、逐字引用和能力 ID，共用 executeBill|
|executeBill|范围预检、第一次读取、按需读取第二期、验收与失败分支|

本地 Studio 示例默认 demo 模型只调用第一个工具。建议先按原样输入以下三行中的任意一行，每次单独运行。运行 Studio 沙箱仍需按工作台要求准备 Docker 镜像。离线网页不依赖 Docker。

- 集团2026-11账单
- 集团2026-11已封账总额，按东区和西区列出，与2026-10相比各收费项变化多少
- 集团2026-09账单

分别预期 215.77 元、后期增加 25.77 元、缺账转 REVIEW。并列计划通过本地脚本直接测试。离线网页中的解释和澄清使用预录主 Agent 动作。真实模型自动选工具、跨调用预算、权限快照、动态 Skill 和 Neo4j 尚未接入。当前 Studio 资产只接收完全匹配的合成例句，支持的 6 个取数场景见 example/scenarios.json。名为 none 的 3 个场景由网页演示，直接查数工具对概念解释返回 REVIEW。不要用客户数据替换此包。

## 在 Windows 或 Linux 上本地复核

完整解压后在本目录打开终端。需要 Node.js 24。以下两条无需额外 npm 依赖，第二条会在临时目录建立演示 SQLite，运行结束关闭并清理临时库，同时更新 checks 下的两个摘要。

```powershell
node lab/check.cjs
node optimizer/replay.mjs
```

- checks/local.json 是 26 项规则检查与九个预设场景的回放。checks/studio.json 是工作台归档往返和 9 项 QuickJS 直接调用检查。15 项 ES5 检查包括 JS 工具体、画布脚本、控制条件及压缩脚本，不包括 TS Hook 和离线工具。
- optimizer/input 的 before、after 来自原 4.2 合成直达回归。paths 来自原自优化源码的双状态路径夹具。optimizer/path-advisor.cjs 复用 4.2 路径算法，history.mjs 和 portable 使用此前经验实验并增加入口参数分类。这些样例不属于企业账务训练集。
- checks/optimization.json 记录重新判分、去重、路径与建议，checks/experience.json 只含聚合经验。示例使用固定的回放日期，超过 90 天会从 WEAK 变为 STALE，两种都应 KEEP。该包只示范一次历史经验接入，没有自动发布能力。

在隔离目录中将 checks/experience.json 与 optimizer/portable 下两个 mjs 文件放在同一目录。可在该目录用 PowerShell 给批跑适配器传入一行 JSON。返回 KEEP 表示不改变本地策略。

```powershell
'{"id":"test","domain":"general","environment":"synthetic","task":"other","issue":"INPUT_BINDING"}' | node adapter.mjs experience.json
```

## 重建 Studio 资产

使用已安装依赖的 atlas-agent-studio 仓库。以下示例假设工作台仓库在本目录旁边。build 会重写本目录下的演示 ZIP。studio-check 由调用方提供 Acorn 8 语法检查器。若只看设计和运行纯本地演示，无需执行这些步骤。

```powershell
node lab/build.mjs ../atlas-agent-studio
npm install --ignore-scripts --no-audit --no-fund acorn@8.15.0
node lab/studio-check.mjs ../atlas-agent-studio
```

源码位置为 design 下的系统提示词、主提示词、技能与 TS Hook，example 下的 ES5 核算、演练和 2.0 合成数据，lab/build.mjs 中的工具及原生画布定义。离线 HTML 的可选重建命令为 python lab/page.py，依赖 Python 3 和 Pandoc 3，仅负责文档生成。平台工作流与工具仅使用 ES5 JavaScript。

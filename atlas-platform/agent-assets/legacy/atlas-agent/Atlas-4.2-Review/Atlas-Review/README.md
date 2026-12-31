# Atlas 4.2 核对证据

先打开 Atlas-4.2-Alignment.html。Markdown 为相同内容的编辑稿。附件未重新分发，原件 SHA-256 摘要和两份源码逐文件比对在 files.json。本次在 Linux 和 Node.js 24.22.3 复测，以下为解压后可用的 PowerShell 命令。仅对可信的工程副本执行。原包 run.js 与 optimize.js 会覆盖所在目录下的报告。

## 最短复查

把详细工程中的 Atlas42 和独立包中的 Atlas-Optimizer-4.2 放在本目录。无需安装 npm 包。

```powershell
node verify-42.cjs .\Atlas42
node verify-42.cjs .\Atlas-Optimizer-4.2
```

脚本只读取本地演示资产并调用已上传工程的入口。它打印行为记录，退出成功表示脚本能跑完，不表明生产放行。两次输出在本次环境一致。重点查看 results/checks.json 中的 plans、projection、graph、history 和 metrics。projection 检查的是静态提示词和工具枚举，不表示读取了受限的业务数据。

## 参考工程的命令

```powershell
cd Atlas42
node run.js
node tests/direct-audit.js
node tools/agent.js
node tools/grade.js reports/demo/evaluation-input.json
node tools/score-agent.js --blind
node run.js --fault
node run.js fixtures/sample.json
cd ..
cd Atlas-Optimizer-4.2
node optimize.js
node tools/replay.js fixtures/paths.json
node optimize.js fixtures/sample.json
cd ..
```

故障注入和两条导入命令预期退出码 1。旧版专题失败仅在另一个副本用验证目录 agent.original.js 替换 tools/agent.js 后可复现。两份原件都已包含修复，日常复测无需替换。

## 另两项检查

```powershell
node audit-ontology.cjs .\telecom_billing_ontology_neo4j
```

参数是含 manifest.json 的已解压本体根目录。脚本只检查定义与样例，不运行 Cypher。主键按本包每类定义的第一个字段识别。

若已有装好依赖的 Studio 仓库和两份附件 ZIP，可选复核导入结果和 ES5 语法。在本目录独立安装 Acorn，第三个参数起传入待测 ZIP。请将文件名按实际解压位置替换。检查只调用仓库的导入器，不启动服务。

```powershell
npm install --ignore-scripts --no-audit --no-fund acorn@8.15.0
node check-studio.mjs .\atlas-agent-studio .\Atlas42 ".\Atlas-4.2-详细设计与验证工程 (1).zip" ".\Atlas-4.2-自优化工具源码包.zip" .\AtlasEnterprise.zip
```

## 文件说明

- results/codes 记录各条命令的退出码。old-demo、old-direct 是故意复现旧问题，direct 为修正后结果。out 为标准输出，部分是 Node 控制台文本。
- results/paths.out、results/graph.out 和 results/score.out 分别是固定路径回放、图评分和未执行的模型盲题。
- results/studio.json 与 results/ontology.json 是导入与语法检查、本体统计结果。results/enterprise-demo.txt 为 2.0 企业合成样例本机回放，耗时不含真实模型。
- gates 目录保留门禁、词典、机会、别名与报告摘要。results/optimizer-demo.json 对应演示模式。gates/optimizer-import.json 是之后执行自定义导入的结果。
- results/portable-example.jsonl 和 results/memory-tests.txt 仅对应独立的企业经验实验，不参与 4.2 的门禁。

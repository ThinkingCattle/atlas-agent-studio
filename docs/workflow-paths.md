# 工作流路径与画布镜像

Studio 2.3 新增路径取值和画布导出。继续使用开始、条件分支、脚本、大模型、平台工具、子流程、循环、结束等节点。Agent 通过工具进入工作流，工作流通过平台工具和子流程复用能力。脚本使用 JavaScript。Hook 使用可擦除类型的 TypeScript。

## 画布配置

单击节点，在右侧填写唯一的节点标识，例如 `receipt`。下游节点可引用 `$start.query`、`$receipt`、`$receipt.items.0.amount`。输入路径和多字段映射只能选一个。两项都空时沿用上一步的结果。多字段映射用 JSON，例如 `{"question":"$start.query","value":"$receipt.value"}`。通过画布工具栏的「返回路径」选择结束节点的值。默认返回最后一步结果。

```json
{
  "name": "readFlow",
  "description": "展示路径引用",
  "steps": [
    {"type":"script","nodeId":"q","inputPath":"$start.query","code":"return input.trim();"},
    {"type":"tool","nodeId":"reply","ref":"lookup","inputs":{"query":"$q"}},
    {"type":"branch","nodeId":"selected","inputPath":"$reply","condition":"return input.ok;","then":[{"type":"script","code":"return input.value;"}],"else":[{"type":"script","code":"return null;"}]}
  ],
  "outputPath": "$selected"
}
```

- 节点标识以字母开头，最多 48 个字符，禁止重复和保留名。路径仅支持自有字段和数字索引，禁止动态表达式与原型字段。前向引用、跨分支引用、直接引用内部循环值或运行时缺字段均报错。
- 分支返回实际执行路径的结果。循环每轮获得外层已完成节点及当前轮输入，循环节点返回最后一轮的结果。把需要的值通过分支或循环自身输出带回外层。子流程独立建立路径空间。命名步骤最多留存 128 个结果，每个不超过 128 KiB。
- 执行以 steps 及命名路径为准。每个 WORKFLOW 目录导出三份文件。*-agent-flow.json 包含业务步骤、脚本引用和布局，*-canvas.json 记录节点、端口、坐标和连线，*-canvas.svg 可直接预览。镜像由同一个画布算法生成。导入时校验 JSON 镜像一致性，SVG 仅供阅读，不在平台执行。旧包可省略镜像。画布编辑或移动后重新导出即可刷新。手动改节点标识时需同步修改全部下游引用。
- beforeRun、beforeTool、afterTool、afterRun 均在沙箱内运行。严格卡片的 afterRun 在 Docker 和 QuickJS 中收到相同的结构化回执。平台返回已校验结果，Hook 不得改写原问和回执。普通无卡模式保留原行为。升级时务必重建沙箱镜像，并重新绑定评测版本。

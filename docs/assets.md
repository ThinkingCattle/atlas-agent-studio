# 资产包与脚本规范 · 兼容 v1

可直接解压 [Atlas.zip](../examples/Atlas.zip) 对照。标识符以英文字母开头，最多 48 位，支持数字、下划线、短横线。描述、提示词与内容支持中文。当前协议由 [Zod 定义](../src/schema.js) 和 [ZIP 编解码器](../src/archive.js) 约束。

```text
Atlas/
├── package.json                           工程名、版本、agents 名称数组
├── resource/Atlas-Agent.svg               导出时按名称生成
└── agents/Atlas-Agent/
    ├── berf.json                          名称和图标
    ├── AGENT/
    │   ├── prompt/system-prompt.prompt    第二段系统提示词原文
    │   ├── Atlas-Agent.ts                 Hook 函数体
    │   ├── pesesionzation.json            核心能力与规则、基础配置和直接引用
    │   ├── used-tools.json
    │   ├── used-skill.json
    │   └── used-workflow.json
    ├── SKILL/customer-care/
    │   ├── customer-care/SKILL.md
    │   └── customer-care.json             版本、名称和描述
    ├── TOOL/
    │   ├── support.json
    │   ├── format.json
    │   ├── RunScript/format.js
    │   └── i18n/{default,zh-CN,en-US}/    每个工具一个描述 JSON
    └── WORKFLOW/
        ├── RunScript/support-flow-1.js
        └── support-flow-agent-flow.json
```

保留了 `pesesionzation.json`、`berf.json` 和三个 `used-*.json` 文件名。归档目录采用 `agents`，也识别「智能体归档目录」。工作流脚本文件统一用 `.js`。导入限制为 8 MiB 压缩包、12 MiB 解压内容、2000 个条目，工程配置本身最多 3 MiB。包根目录的 `package.json` 是清单，平台不会运行 npm 生命周期命令。

## 配置与授权

`used-*.json` 记录全部可编辑资产，包括被其他工具和工作流间接调用的资源。只有 `useTools` 中显式选择、且未被禁用的工具才注册为 MCP 工具。`permissions.deniedTools` 会同时阻止间接调用。工作流没有直接注册通道。

「基础配置」只有两段可编辑提示词。第一段「核心能力与规则配置」写入 `coreRules`，第二段「系统提示词」以 `AGENT/prompt/system-prompt.prompt` 为准。配置内的 `systemPrompt` 是第二段的同步副本，导入时不会重复拼接。旧工程、旧快照和 ZIP 的 `mainPrompt` 自动迁移为 `coreRules`。两个字段同时存在且值不同时拒绝导入，避免静默覆盖。

两段非空原文按顺序以一个空行分隔，纯空白段跳过。界面预览、OpenCode 的 `AGENTS.md` 与最终唯一的 `role=system` 消息复用同一合并逻辑。用户问题单独传递。按权限加载的 Skill 和能力卡以独立的 `atlasContext` JSON 资料发送，使用 user 级别，避免向系统指令追加内容。子智能体在自己的轮次使用自己的两段提示词，父智能体工具描述只包含委派对象的名称。

`contextLimit` 与 `compactAt` 以字符计，应用于消息内容和序列化消息的长度。压缩脚本接收字符串 `input` 并返回压缩文本。达到阈值时处理当前输入或工具消息，保留系统提示词和调用结构。压缩后仍超限会报错。每次调试从一个新会话开始，不自动带入历史调试记录。

`sandbox.min` 为 0–8，`sandbox.max` 为 1–20，最小值不能超过最大值。无策略时总超时默认 120 秒，OpenCode 子进程上限 90 秒，最多 8 个会话，子智能体嵌套最多 4 层。

### 2.0 可选策略

在 `pesesionzation.json` 内配置 `controls`。严格模式通过原问匹配角色授权后的单一能力，最多载入两份 Skill，单轮允许一次目录、一次业务工具。脚本受 `es5` 开关约束，Hook 仍使用 TS。版本、预算、只读回执、并行和暂存节点见 [2.0 设计](Studio-2.0.md)。无此字段时保持通用执行方式。新字段和新增节点不保证能导入旧平台。

## 工具与工作流

工具选择一种执行方式。`script` 引用 `RunScript/*.js`，`workflow` 通过 `ref` 引用工作流，`tool` 通过 `ref` 引用另一工具。模型传入 `query` 和可选的 JSON 字符串 `data`，后者解析并合并进输入对象。

例如，要把业务系统的 `tenant` 传给工具 `support` 的 `tenantId` 字段，在「参数透传」增加以下配置并在运行接口传入 `params.tenant`。透传参数覆盖工具的同名入参，未声明的外部参数会被拒绝。

```json
[{"input":"tenant","tool":"support","param":"tenantId"}]
```

流程按照 `steps` 顺序执行，每一步的输出作为下一步的 `input`。在左侧选择「工作流」即可直接打开画布，使用顶部下拉框切换流程。新建流程包含一个原样返回输入的 JS 节点。

- 点击连线上的「＋」可插入节点。也可以把底部组件拖到画布上，组件会插入最近的连线或空分支。
- 单击节点，在右侧编辑脚本、模型指令、引用目标或条件。分支的两条路径和循环体可以继续嵌套节点。
- 拖动卡片只改变显示位置。从右侧端口拖到另一业务节点的左侧端口，会将目标节点及其子结构移动到该出口后，原位置自动接续。使用循环节点表达重复执行。任意环路和跨分支跳转不在执行协议内。
- 拖动空白处平移，滚轮缩放，使用「适应画布」查看全图。自动排版会清除手动偏移。可用撤销、重做或 Ctrl+Z、Ctrl+Shift+Z 调整当前编辑。
- 点击「保存」或按 Ctrl+S 保存整个工程。可选的 `layout` 字段随工作流 JSON 导出，保存各节点相对自动排版的坐标偏移。旧资产包会自动排版，运行仍只依赖 `steps`。

| type | 运行行为 |
| --- | --- |
| `script` | 执行 JS 函数体，使用 `return` 返回 JSON 可表示的值 |
| `knowledge` | `ref` 必须是已关联知识库，以 `input.query` 或输入字符串检索 |
| `tool` | `ref` 工具名，依然检查权限 |
| `workflow` | `ref` 子工作流名 |
| `llm` | 使用当前模型，把 `prompt` 作为系统指令，将输入序列化为用户消息 |
| `loop` | `times` 为 1–100，反复执行 `body`，`index` 从 0 开始，每轮沿用上轮结果 |
| `branch` | 执行 `condition` JS 函数体，按返回值的真假选择 `then` 或 `else` 节点数组 |

工具和工作流可双向引用。运行时检查当前调用路径，拒绝递归环路与超过 16 层的引用。每个智能体会话有 200 步预算。循环使用显式循环节点。脚本在独立 QuickJS VM 内运行，可用内存 16 MiB，执行中断时限 5 秒，禁止使用 Python、Node 文件系统、模块和网络。脚本是同步函数体，不使用 `export`、`await` 或 Promise。

## 脚本接口

在脚本中调用 `knowledge(name, query, k)` 返回相似度降序的 `{question,answer,score}` 数组。`k` 默认 3，范围 1–20。服务端还会核对知识库权限。业务系统可以直接使用 README 中的 HTTP 检索接口。

```js
const [hit] = knowledge("policy", input.query, 1)
return hit?.answer ?? "请联系人工客服"
```

Hook 使用可擦除类型标注的 TypeScript 函数体，支持 `beforeRun`、`beforeTool`、`afterTool`、`afterRun`。返回值替换对应输入或输出。抛出错误会中止本次运行。

```ts
const phase: string = event
if (phase === "beforeTool" && tool === "support" && !input.query) {
  throw new Error("请输入问题")
}
return input
```

知识库独立导入和下载。JSON 可使用 [policy.json](../examples/policy.json) 的结构或问答对象数组，界面按当前选择的名称与模型重建向量。下载不包含密钥或模型向量。

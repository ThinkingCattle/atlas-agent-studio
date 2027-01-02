# Atlas Agent Studio 2.3.0

面向业务智能体的中文设计器。每个工程可以维护多个智能体，通过 ZIP 迁移提示词、TypeScript Hook、Skills、工具与工作流。运行时在隔离的 Docker 容器中启动原生 OpenCode，模型连接和知识库由服务端单独管理。

智能体的「基础配置」只编辑两段提示词。先填写「核心能力与规则配置」，再填写「系统提示词」。展开「预览 SystemPrompt」可检查合并结果。每次 Agent 请求仅发送一条 system 消息。导入旧工程时自动沿用原 mainPrompt 的内容作为第一段。

![智能体设计与沙箱调试](docs/studio.png)

## 2.3 快速验证

[工作流结果路径与画布镜像](docs/workflow-paths.md) · [按业务含义选能力](docs/semantic-routing.md) · [对接 agent-eval 批跑平台](docs/agent-eval.md) · [设计与运行协议](docs/Studio-2.0.md) · [4.3 账务演示资产](examples/Atlas43Lab.zip) · [资产规范](docs/assets.md)

- Windows 安装 Node.js 24 LTS，双击 `Start-Local.cmd`。源码版首次安装和构建需要 npm 联网。其他系统运行 `npm ci`、`npm run build`、`npm run local`。本地模式在一次性子进程里运行 QuickJS 和 demo，适合验证可信资产。完整模型和子智能体链路请选 Docker。
- 打开 http://127.0.0.1:3000 ，左上角切换到 **Atlas43Lab**，选「单期直达」，点击「创建并运行」，合成账本应返回 `215.77` 元。已有数据目录不会自动添加示例，可以手动导入。旧版同名样例请用副本名并调整调用地址。
- 在「能力与策略」设角色、路由、Skill 和单轮预算。需要支持自然问法时，可在严格模式启用「受信语义解析」，并由管理员配置对应的解析与只读服务。默认保留精确匹配。在「运行中心」检查沙箱队列、创建快照、按 Trace ID 回查。工作流继续通过画布编辑。
- 独立评测客户端向 agent-eval 提交任务，worker 调用 Studio 的专用批跑入口。Studio 保留运行轨迹。用例、评分、候选对照和经验库由外部系统维护。
- 这是单机验证版本。管理权限允许编辑执行资产，请保护管理令牌、数据目录和只读配置。

## 完整 Docker 启动

使用 Node.js 24、npm、支持 Linux x86-64 容器的 Docker 与 BuildKit。运行服务的用户需要使用 Docker 的权限。镜像锁定了 Linux x64 的 OpenCode 二进制，其他架构需要兼容的运行环境。

```sh
git clone -b feature/studio-v2-runtime https://github.com/ThinkingCattle/atlas-agent-studio.git
cd atlas-agent-studio
npm ci
npm run setup
npm start
```

打开 [http://127.0.0.1:3000](http://127.0.0.1:3000)。首次构建需要访问 Docker Hub 和 npm。修改前端后运行 `npm run build`，修改沙箱后运行 `npm run sandbox:build` 并重启服务。开发时可保留 `npm start`，另开终端执行 `npm run dev` 启动 Vite 代理。

1. 在默认工程 Atlas 里，选择「如何申请退货？」并点击「创建并运行」。有未保存的配置时会先保存，运行结束后展开「执行轨迹」。
2. 在「工作流」中打开 `support-flow`。它先提取问题，通过 `policy` 检索售后政策，再调用内部工具 `format`。智能体通过 `support` 访问该工作流。
3. 在「模型配置」中添加 OpenAI 兼容地址（包括 `/v1`）、模型 ID 和 API Key。对话模型需支持工具调用。在「基础配置」中选择该模型并保存。
4. 在「知识库」中选择带 Embedding ID 的配置，导入 [policy.json](examples/policy.json) 或编辑问答，保存时计算向量。更换向量模型后需要重新保存对应知识库。可用「检索」检查相似度。文本及 Markdown 按段落和每 800 字切片。
5. 在「资产包管理」中导入 [Atlas.zip](examples/Atlas.zip)。同名工程会提示输入副本名称。迁移到其他环境后，请单独补齐模型和知识库。详见 [资产与脚本规范](docs/assets.md)。

内置 `demo` 用固定规则选择第一个可用业务工具，并原样返回结果。没有工具时会回显输入。演示知识库使用 512 维字符特征哈希向量。该模式可离线检查调用链，实际语义理解和检索需要配置对话模型和 Embedding 服务。

## 工作流画布

[本地打开画布](http://127.0.0.1:3000/#workflows) 后可直接拖动节点、通过连线插入或移动步骤，在右侧设置节点参数。分支、合并和循环体会在同一画布展开。编辑后点击「保存」，节点位置会随工程和 ZIP 资产包保留。

![工作流画布](docs/workflow.png)

## 运行架构

- 前端为 React 和 Vite，后端为 Express。`src/schema.js` 校验工程结构、直接引用、脚本语法、参数映射和资源上限。工程导入只在内存里解包，不向平台文件系统释放上传的脚本。
- `src/pool.js` 按工程和智能体分别管理预热与最大并发。请求优先消耗未使用的预热容器，达到上限时进入有界队列，队列已满返回 HTTP 429。任务完成销毁容器并补足最小实例数。子智能体在同一容器内使用独立的 OpenCode 会话和工作目录。
- `sandbox/worker.js` 生成 `AGENTS.md` 及 OpenCode 配置，运行 `opencode run --format json`。默认禁用原生工具，`sandbox/mcp.js` 通过本地 MCP 提供允许的工具、知识检索和子智能体。模型请求再次过滤工具列表。工作流没有模型直连入口。
- 脚本通过 QuickJS WASM 执行。容器没有外网、宿主目录挂载或模型凭据。容器只通过标准输入输出向服务端请求模型或向量检索。外部模型可以收到提示词、工具结果与知识库内容，请使用可信服务。
- `src/providers.js` 通过 `/chat/completions` 和 `/embeddings` 调用模型。只按归一化向量点积进行余弦相似度排序，采用内存线性扫描，适合小规模知识库。每个库最多 5000 条。
- 参考了 [ThinkingCattle/opencode 的 Agent 和 Session 实现](https://github.com/ThinkingCattle/opencode/tree/736eee925684b26e042bfbd55df105dc49ea63d6/packages/core/src)。实际集成通过 [OpenCode](sandbox/LICENSE.opencode) 发布包 `opencode-linux-x64@1.3.10`、MCP 与模型网关完成。仓库未复制整个上游源码。

## API

请求需携带 `X-Atlas: 1`。启用令牌时同时传入 `Authorization: Bearer <ATLAS_TOKEN>`。服务端同步等待沙箱，HTTP 客户端超时应大于 120 秒。运行记录中 `error` 表示任务失败，`output` 表示结果。

```sh
curl http://127.0.0.1:3000/api/run/Atlas/Atlas-Agent \
  -H 'X-Atlas: 1' -H 'Content-Type: application/json' \
  -d '{"message":"如何申请退货？","params":{}}'

curl http://127.0.0.1:3000/api/libraries/policy/search \
  -H 'X-Atlas: 1' -H 'Content-Type: application/json' \
  -d '{"query":"订单什么时候发货？","k":2}'
```

| 接口 | 用途 |
| --- | --- |
| `GET /api/targets/:project/:agent` | 查询目标角色、运行引擎和版本摘要 |
| `POST /api/eval/:project/:agent` | agent-eval 单轮执行，强制使用限定目标的运行令牌、版本和执行编号 |
| `GET /api/state` | 工程、模型摘要、知识库、沙箱状态与最近 50 条运行记录 |
| `POST /api/import` | 提交 `application/zip` 原始字节，校验并返回工程，需另行保存 |
| `POST /api/projects`、`PUT /api/projects/:key` | 新建、更新完整工程 |
| `GET /api/projects/:key/zip` | 下载工程 |
| `PUT /api/models`、`PUT /api/libraries` | 保存模型、写入知识库并重建索引 |
| `DELETE /api/:kind/:key` | 删除工程、模型或知识库，检查引用关系 |

## 部署边界

当前为单机、单进程、可信管理员使用的版本。默认监听回环地址，数据写入 `.data/store.json` 和 `.data/runtime.sqlite`，文件权限为 0600。模型密钥以明文保存在本机该文件中。文件还包含知识库和运行输入输出，请保护存储与备份。不要将服务直接暴露到公网。多租户部署前需要独立的身份与权限体系、密钥托管、审计、出站地址限制和持久化服务。

| 变量 | 默认值 | 含义 |
| --- | --- | --- |
| `HOST`、`PORT` | `127.0.0.1`、`3000` | 非本机监听必须配置 `ATLAS_TOKEN`，建议使用 TLS 反向代理 |
| `ATLAS_TOKEN` | 空 | 可选管理员令牌，界面保存在当前标签页会话中 |
| `ATLAS_RUN_TOKEN`、`ATLAS_RUN_TARGET`、`ATLAS_RUN_ROLE` | 关闭，默认角色 reader | 外部单轮执行令牌、工程/智能体和固定角色，必须与管理令牌不同 |
| `ATLAS_DATA` | `.data` | 数据文件夹 |
| `ATLAS_IMAGE` | `atlas-sandbox:local` | 可信沙箱镜像 |
| `ATLAS_WARM_LIMIT` | 8 | 全部工程的最小实例数之和上限 |

容器以非 root 身份运行，使用只读根文件系统、256 MiB 临时目录、1 CPU、1 GiB 内存及 128 个进程上限。仅导入可信来源的工程。知识库和模型按名称绑定，导入后要核对授权和脚本。Docker 故障会导致运行失败，服务不会在宿主机回退执行资产脚本。

## 验证

```sh
npm test
npm run test:sandbox
npm run test:ui
```

单元与 API 测试使用本地兼容服务，覆盖密钥脱敏、ZIP、权限、工作流、Hook、向量检索等。沙箱测试需要已构建镜像。可设置 `ATLAS_ENGINE=quickjs` 单独进行 UI 测试。UI 测试还需要生产构建和 Chromium，默认路径 `/usr/bin/chromium`，可用 `CHROME` 指定。测试使用独立的临时数据目录。Node.js 部分版本会打印 TypeScript 类型擦除的实验性提示。

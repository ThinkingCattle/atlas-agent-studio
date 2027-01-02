# Atlas Agent Studio 2.1.0 运行平台设计与验证方案

**版本定位**　单机开发与验证版。Studio 负责设计、执行、审计和工程回退。独立优化器维护金标、任务发起、策略对照和经验。[agent-eval](agent-eval.md) 维护远端用例、批跑调度、判分与执行详情。三个工程通过 HTTP 协作，可独立升级。关闭优化器，平台仍可完整执行智能体。

## 一、从一个账务问题看清系统边界

企业财务人员问“集团2026-11已封账总额，同时集团2026-11已封账账单有几张”。同一组织和账期，两个独立交付物。平台锁定身份和版本，选中并列两问能力，向主 Agent 提供两段原文、目标和少量 Skill。主 Agent 只能选择查目录或提交计划。计划缺项、改写范围或颠倒顺序都会失败。演示工作流复用一次账期读取，分别返回 215.77 元与 2 张。批跑器在自己的进程核对金额、单位、顺序和终态。

若问题改成“分区域列出两期变化及各收费项贡献”，两期、分区和收费项使用共同口径。走专用查询，先核对覆盖与分组合计，再交付整体结果。缺账单时输出 REVIEW，不能把缺失金额记为零。演示总额从 190.00 元到 215.77 元，差额 25.77 元，分项为 20.00、5.00、−1.23 和 2.00 元，均为合成数据。

```text
平台管理员 → 工程、能力卡、工具、Skill、工作流画布 → 保存 / 快照 / 导出
用户或批跑工具 → 目标版本 → 身份及原问 → 能力匹配 → 解释、追问、拒绝、复核
                                             ↓ 命中取数能力
                                  有界队列 → 一次性执行实例
                                             ↓
                          主 Agent → 目录或查询、计划 → 私有工作流
                                             ↓
                                  受控读取 → 核验 → 结构化终态
                                             ↓
                    Trace 与耗时 ← 轮次记录 → 用户或批跑工具
                                               ↓ 独立进程
                     金标评分 → 失败定位 → 配对复盘 → 经验包 → 人工评审
```

|边界|实现位置|输入与输出|
|---|---|---|
|工程与资产|web/main.jsx、src/schema.js、src/archive.js|多 Agent 工程、ZIP 校验、引用一致性、导入预览。保留旧文件名和间接引用清单|
|能力策略|web/runtime.jsx、src/contracts.js|可编辑角色、触发原问、工具、Skill、计划、结果字段与预算。使用能力 ID 串联事件|
|执行控制|src/turns.js、src/pool.js|版本固定、幂等、排队、模型计量、轮次追踪、工程快照与回退|
|沙箱内核|sandbox/worker.js、mcp.js、guard.js|Docker 执行原生 OpenCode，MCP 只提供本轮工具。guard 检查提案和终态|
|工作流|web/workflows.jsx、web/graph.js、sandbox/runtime.js|可视化编排、JS 处理、知识库、节点权限、循环和并行|
|外部服务|src/providers.js、src/reader.js|宿主持有模型和只读服务配置。沙箱不持有密钥|
|独立评测|另发的 Atlas Optimizer 2.0|仅查询目标及提交单轮请求。独立 SQLite 经验库，无管理接口写权限|

## 二、资产与运行策略

### 基础配置的两段提示词

|顺序|编辑项|建议填写内容|
|---|---|---|
|1|核心能力与规则配置（coreRules）|解决哪些任务、如何选工具、必须满足的条件、哪些情况拒绝或追问|
|2|系统提示词（systemPrompt）|角色身份、回答风格、输出格式与表达要求|

「预览 SystemPrompt」为只读视图。平台将两段原文按上述顺序用一个空行连接，省略纯空白段。界面预览、沙箱中的 AGENTS.md 和发送给 Agent 模型的唯一一条 system 消息使用同一份合并逻辑。用户消息单独传递。Skill 与本轮能力卡经授权后作为独立 JSON 上下文资料提供，不修改这两段文字。工作流 LLM 节点继续使用各自的节点配置。

2.0.1 自动把旧资产、持久化工程和快照中的 mainPrompt 迁移为第一段，原 systemPrompt 保留为第二段。升级时请同步更新前端、服务和 Docker 镜像。新导出的工程使用 coreRules，旧版程序无法直接读取。切换版本后请创建新批次。

### 2.1 两条执行路径

未设置 `controls` 的旧工程继续使用通用工具、知识库和子 Agent。严格模式用于企业只读服务。兼容模式下未命中的问法会进入通用执行路径，因此有角色隔离要求时须启用严格模式。旧工程可先备份、导入为副本，再启用策略。保存直接影响后续请求，先在副本验证。

严格模式的能力卡以原问全文精确匹配，命中后检查角色与直接工具白名单。未匹配转 REVIEW，未授权转 DENY。只有命中卡和准许的 Skill 进入决策上下文。每轮最多两份 Skill，明文提示词仍需管理员检查是否含有其他角色的信息。严格模式关闭外部参数透传和子 Agent 委派。角色来自服务端配置，调用体不能自报身份。

|级别|交付类型|演示执行|
|---|---|---|
|L0|概念定义|EXPLAIN，无取数|
|L1|固定账期|单期汇总，或因缺证据复核|
|L2|跨对象明细|账单按账户金额排序|
|L3|领域指标|按有符号金额计算冲正净额|
|L4|多期比较或多目标|专用比较走 query，独立两问走 plan|
|L5|条件缺失或不支持|CLARIFY 或 REVIEW|

级别表达交付复杂度。状态表达是否完成。目录的 CATALOG 只描述能力。COMPLETE 表示满足平台终态格式，业务正确性仍由账务对平与独立金标共同验证。通用文本输出为 RETURNED，技术异常记录 FAILED。

### 2.2 能力卡与工具合同

`examples/Atlas43Lab.zip` 包含 1 个智能体、9 张卡、8 个工具、8 份 Skill 和 3 条画布工作流。配置落在 `AGENT/pesesionzation.json` 的 `controls`。示例仅登记九种完整问法，不提供任意自然语言到账务查询的自动编译。添加新问法时需要同时检查卡、脚本和服务的映射。

- `atlas_catalog({query})` 最多一次，只回当前允许的短卡。受控路径在 guard 中生成目录，不向模型传整个资产包。
- `atlas_query({query})` 接完整原问。由 `directBill` 调用私有工具 `acceptQuery`。
- `atlas_plan({query,mode,goals})` 支持 single 一项和 separate 两至三项。目标只有 cap 和 quote，必须按顺序完全覆盖原问。演示使用连接词“，同时”。由 `planBill` 调用 `acceptPlan`。
- 两个业务入口合计一次尝试，校验失败后禁止缩减约束重试。共用 `executeBill` 的 precheck、readPeriod、verifyBill。原问最长 1500 个 JS 字符串长度单位，工具终态最大 4096 个 UTF-8 字节。缺字段、错序、失败时夹带部分结果都会拒绝。结构化结果直接交付，主模型仅收到业务终态标签。
- `roles`、`tool`、`skills`、`required` 和 `goals` 参与执行校验。粒度、单位、本体对象和排除说明用于设计及理解，业务脚本或数据服务仍要验证对象、单位和公式。只在前端填写单位不会产生换算逻辑。
- TS Hook 负责生命周期校验。受控入口核对原问和工具参数，出口核对原始工具结果。Skill 写决策原则、反例和边界。JS 脚本写输入检查、计算、对平和组装。工作流连接脚本与服务。严禁将组织授权、账务公式或密钥托付给提示词。

### 2.3 画布工作流

入口只能由工具引用。支持 JS、工具、子工作流、Embedding 知识检索、LLM、条件分支、显式循环。允许工具和工作流互相引用，运行时禁止递归环，调用深度最多 16。每段脚本创建独立 QuickJS VM，限内存 16 MiB、执行中断阈值 5 秒。启用 ES5 后用 Acorn 在保存和导入时检查脚本、表达式及压缩脚本。Hook 保留可擦除类型的 TS。

|新增节点|规则|
|---|---|
|并行工具 parallel|2 至 4 个不同工具，输入分别复制，按工具名合并结果。拒绝嵌套并行。只用于独立只读任务，无事务回滚|
|结果断言 assert|JS 必须返回 true，失败中止，原因进入错误记录|
|暂存 save 和读取 load|每次工作流调用独享变量空间。分支与循环共享本层，子工作流另建。最多 16 个键，每值不超过 64 KiB|
|轨迹标记 checkpoint|记录静态名称及相对时间，不记录节点数据|
|受控读取 business|由宿主冻结目标和查询条件，工作流不能指定 URL 或执行语句|

通过画布连线、移动、插入和撤销编辑。分支与循环展开为结构化执行树。布局随 ZIP 保存。压缩脚本适用于通用上下文，严格路径不能通过压缩改写原问。

## 三、单轮运行与接口

请求统一带 `X-Atlas: 1`。启用认证后带 `Authorization: Bearer <token>`。旧版直连客户端使用前两项。2.1 的 agent-eval worker 使用 [专用单轮入口](agent-eval.md)。

|接口|用途|
|---|---|
|GET /api/targets/:project/:agent|返回 schema、key、revision、role、engine|
|POST /api/run/:project/:agent|传 message、可选 params、revision、sessionId。可加 Idempotency-Key 请求头|
|GET /api/traces/:id|管理端查看一轮的输入、结果、预算和轨迹|
|GET /api/sessions/:id|按会话关联最近 100 轮概要。会话 ID 用于关联，不能继承授权、旧金额和聊天记忆|
|GET /api/runtime|全局容量和各池已就绪、启动中、运行中数量|
|GET /api/releases/:project|当前工程散列和最近 100 个快照记录|
|POST /api/releases/:project|传 label 备份已保存工程|
|POST /api/releases/:project/:id/restore|传 current 做并发保护，恢复前自动备份当前工程|

```powershell
$root = 'http://127.0.0.1:3000/api'
$key = 'Atlas43Lab/EnterpriseCare43'
$headers = @{ 'X-Atlas' = '1' }
if ($env:ATLAS_RUN_TOKEN) { $headers.Authorization = "Bearer $env:ATLAS_RUN_TOKEN" }
$target = Invoke-RestMethod "$root/targets/$key" -Headers $headers
$headers['Idempotency-Key'] = [guid]::NewGuid().ToString()
$payload = @{ message = '集团2026-11账单'
              revision = $target.revision } | ConvertTo-Json
Invoke-RestMethod "$root/run/$key" -Method Post -Headers $headers -ContentType 'application/json' -Body ([Text.Encoding]::UTF8.GetBytes($payload))
```

服务端返回 `atlas.turn.v2`，含 id、sessionId、key、revision、engine、role、status、output、trace、duration、queueMs、modelCalls、tokens、route、skills 和 capability。HTTP 成功仅表示已获得运行记录。调用者还要检查 error、status 和输出字段。

版本摘要覆盖整个工程、角色、执行模式、使用中的模型非密钥配置、引用库内容、相关只读配置和协议版本。模型供应商内部变更及镜像同标签更新无法自动识别，实验期间须锁定模型和镜像。入队、发出服务请求和交付前复查版本。请求版本冲突返回 409。幂等键按目标、角色和令牌类别隔离，重复请求复用在途任务或原记录。记录已过期或状态不明返回 409，避免自动重复执行。去重索引约保留 24 小时，轨迹最近 2000 轮，平台首页展示最近 50 轮。仅用于只读操作。

## 四、只读账务服务与图谱

默认不连接真实数据。试接先复制专用工程，将业务入口指向含「受控读取」节点的工作流，返回该节点的原始结果。使用宿主文件 `examples/read-config.json` 的格式配置 `ATLAS_READ_CONFIG`，另用环境变量 `ATLAS_READ_TOKEN` 提供服务令牌。重启生效。文件中的 target、role 和 allow 必须匹配目标、当前角色和能力 ID，使用单租户、固定测试主体。未配置时节点拒绝执行。已绑定的取数能力必须收到匹配回执，失败不会退回合成数据。

宿主仅向固定 HTTPS 地址或本机回环 HTTP 发送 POST，禁止跳转。请求体包含 schema=atlas.read.v1、turn、key、role、tenant、subject、revision、snapshot、policy、capability、at、message 和 goals。只读服务返回 JSON 对象，receipt 必须逐字段等于上述请求去除 at、message、goals 后的对象，result 是最终业务对象。一次只读调用上限 30 秒，响应不超过 16 KiB，业务终态仍限 4096 字节。宿主在返回前比对 result，拒绝跨快照或被改写的结果。

数据服务须自行再次鉴权，并按能力 ID 选用已批准的参数化查询模板，校验权限、账期归属、唯一有效版本、币种、行表对平和证据。若使用 Neo4j，由该服务持有只读账号，Bolt 仅内网可见。此版提供协议、节点和模拟服务测试，未部署 Neo4j，也未实现电信全本体编译器。Q&A 知识库独立维护，只使用 Embedding 相似度，不能当账单事实源。

## 五、运行边界与容量规划

|参数|建议与默认值|
|---|---|
|ATLAS_TOKEN|管理令牌。对外监听必填，管理端可读取原问和输出。请使用 TLS 与访问控制|
|ATLAS_ROLE|管理调试角色默认 finance|
|ATLAS_RUN_TOKEN、ATLAS_RUN_TARGET、ATLAS_RUN_ROLE|独立批跑令牌须与管理令牌不同，限定一个工程/智能体。默认角色 reader，演示需显式设 finance|
|ATLAS_CONCURRENCY、ATLAS_QUEUE_LIMIT|全局执行上限 6，排队上限 100。队满返回 429，排队时间计入超时|
|ATLAS_WARM_LIMIT|默认总预热 8。单 Agent 最小实例数 0–8，最大并发 1–20|
|ATLAS_DATA|默认 .data。store.json 含明文模型配置和近期记录，runtime.sqlite 含快照、轮次及去重索引。停服后备份整个目录|
|ATLAS_IMAGE|默认 atlas-sandbox:local。更换镜像后重启。完整运行要求 Linux x64 容器|

演示账务单轮上限为 3 次模型调用、200 步、60 秒、12000 Token。时间包含排队和冷启动。Token 依据对话接口 usage.total_tokens 返回后核算，可能超出最后一次请求的预算，不能替代供应商限额。没有 usage 的真实模型在启用预算时会中止。Embedding 和数据服务的费用单独核算。demo 计 0，不代表真实成本。

批跑并发、平台总并发、Agent 最大实例数和供应商请求额度分别生效。并发 20 只表示客户端最多有 20 个在途请求。每个 Docker 实例限制 1 CPU、1 GiB，4 核 16 GiB 主机上应从 2 个实例逐步加到 4 个，记录排队、CPU、内存、超时、429 和 P95，再决定扩容。平均可持续吞吐上界约为有效并行实例数除以平均占用秒数。不能承诺单机 20 个同时执行的 OpenCode 实例。

## 六、验证和上线顺序

1. Windows 安装 Node.js 24，执行 Start-Local.cmd，使用可信资产和演示模型验证画布、终态、快照。这个模式绕过 OpenCode 模型决策，只执行已匹配入口或首个可用工具，未提供容器级隔离。
2. 安装 Docker Desktop，切换到 Linux 容器，运行 Start-Docker.cmd。用同一份用例验证 OpenCode、MCP、容器销毁和队列。保持脚本、知识库、角色一致，区分模型问题与资产问题。
3. 在副本上对接真实模型、已脱敏的只读服务及固定数据快照，验证未授权、空数据、跨期、并列目标、超时和字段缺失。关闭无关 LLM 节点，检查模型出站内容。真实密钥不得写入资产包。
4. 基准版和候选版用独立工具配对。先处理越权、错答完成、部分泄露、金额错误，再比较分组通过率、P95 和 Token。候选退化则恢复工程快照，并另外恢复相应的模型、知识库及数据版本。经验只提供复验建议，不直接发布。
5. 面向运营、2B、2C 使用独立工程和角色，复用已审工作流模板。外部身份网关先确定服务对象和授权域，再在域内选择一个主 Agent。当前服务可按明确工程与 Agent 路由，尚无跨租户自动分发、长期对话状态、分布式调度或灰度发布。

验收命令为 npm test、npm run build、npm run test:sandbox、npm run test:ui。UI 自动化使用 Chromium。Windows 可设置 CHROME 指向浏览器程序。平台不安装或启动优化器。批跑金标、客户用例和经验包都应保存在独立私有目录。

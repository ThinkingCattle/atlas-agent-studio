# 企业计费演示 · 批跑记忆实验扩展

**先读 [经验模块使用说明](docs/04-Memory.md)。** 基于 EnterpriseCare 2.0 独立开发。此包和原会话附录中的 Atlas 2.1 是两条不同的开发线，尚未集成到上传的 Atlas 4.2。不要将此目录或 ZIP 当成 4.2 平台资产导入。安装 Node.js 24 后可在解压目录运行以下命令。

```powershell
node --test tests/core.test.js tests/optimizer.test.js tests/memory.test.js
node output/experience/example.mjs
```

以下为原 2.0 操作说明。其 ES5 兼容性及 4.2 适配仍需处理。

# Atlas 企业计费 Agent 与自优化工具 2.0

**建议先在浏览器打开 docs/Atlas-Guide.html。** 这是离线手册，可查看画布、展开节点代码、浏览优化结果和修改耗时假设。推荐导入 output/AtlasEnterprise.zip。另有可选的 AtlasEnterprise-Candidate.zip，增加两个企业别名。两个包的工程名相同，请先备份已有同名工程。外部整包是开发目录。

## 在 Windows 上验证

安装 Node.js 24 后，完整解压到较短的路径，例如 D:\Atlas2。双击 Verify-Windows.cmd。内附纯 JS 与 WASM 依赖，首次验证无需联网。请勿直接在压缩包里双击。若仅复制了源码，可用 npm ci --ignore-scripts 恢复锁定依赖。

```powershell
node tools/build.js
node --test tests/core.test.js tests/optimizer.test.js
node tools/demo.js "集团2026-10与2026-11对账"
node tools/demo.js --lab
node optimizer/cli.js demo
node tools/candidate.js
node tools/bench.js 20
node tools/load.js
node tools/docs.js
```

前三步使用同一套资产定义和 Atlas QuickJS 运行时。demo 演练不会改变正在使用的词表。load 使用临时本机端口。重新运行会覆盖同名报告。源码可读的单元分别位于 src、policies 和 optimizer。

## 在 Atlas Studio 导入

在工作台上传 output/AtlasEnterprise.zip，选择 AtlasEnterprise → EnterpriseCare。保留 demo 模型与默认权限，准备好 Atlas 沙箱镜像。进入工作流设计器即可在原生画布编辑。不要导入整个开发包。

|输入|合成快照预期行为|
|---|---|
|集团2026-11账单|两张账单，215.77 元|
|集团2026-10与2026-11对账|后期增加 25.77 元，2 元尚未归类|
|集团2026-09账单|覆盖 1/2，只展示已核实的明细|
|本月为什么贵了|先询问封账月份|
|付款是否核销|暂未开放|
|东区2026-11月结单|初始词表需澄清，候选激活后读出 135.77 元|

独立联调 Docker 时需要运行 Linux 容器的 Docker Desktop 或 Docker Engine。若已有 atlas-sandbox:local 镜像可跳过构建。

```powershell
docker build -t atlas-sandbox:local sandbox
node tools/docker.js
```

## 启动可选的本机只读接口

下面的 PowerShell 示例只生成演示密钥。请先在同一窗口保存两个令牌。服务端只监听环回地址。

```powershell
$env:ATLAS_FINANCE = [guid]::NewGuid().ToString()
$env:ATLAS_EAST = [guid]::NewGuid().ToString()
$server = Start-Process node -ArgumentList "tools/server.js" -PassThru -NoNewWindow
Start-Sleep -Seconds 2
$payload = [Text.Encoding]::UTF8.GetBytes('{"query":"集团2026-11账单"}')
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:8032/v1/billing -Headers @{Authorization="Bearer $env:ATLAS_FINANCE"} -ContentType "application/json" -Body $payload
Stop-Process -Id $server.Id
```

企业接口与 Studio 演示各自独立。接口加载 state/DEMO 当前词表，重启应用生效。任何真实账务数据、身份令牌和人工审核记录都应保留在受控业务服务端。此包没有接入生产身份、Neo4j、工单或收费模型。勿将真实数据写入 fixture 或带入可下载 ZIP。

## 目录和依据

- docs/01-Architecture.md 说明资产和工作流，docs/02-Optimizer.md 说明自优化，docs/03-Economics.md 说明工期、质量和成本。
- studio 是从 ThinkingCattle/atlas-agent-studio 的 b2eb5a0 直接复制的六个兼容文件，源为 src/archive.js、schema.js、providers.js、pool.js，sandbox/runtime.js 和 web/graph.js。sandbox 保留同版容器构建脚本及 OpenCode 许可。依赖版本见 package-lock.json。
- 本次在新工作区按上一轮评审重建独立实现，未取得旧优化器和原本体文件，不依赖旧目录。data 中均为便于核查的合成输入。output 下保留测试、时延与优化记录。
- 工程版本为 2.0.0，Atlas 归档中的 package.json 由平台统一写入协议版本 1.0.0。即使业务代码没变，重复压缩产生的 ZIP 摘要也可能因时间戳不同而改变。

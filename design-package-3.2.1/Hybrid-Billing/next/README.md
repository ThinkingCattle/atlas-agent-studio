# Atlas 企业问账 3.2.1 本地验证

建议先用浏览器打开 **release/Atlas-Review.html**，再看 **设计与推演.md**。页面离线可用。469 条输入包含原问、澄清续答、口语变体、授权测试和冻结后复验。右侧可展开原始回执与查询语句。体验本身无需发送真实客户数据。

## Windows x64

1. 安装 Node.js 24 LTS x64。把完整包解压到短路径，例如 D:\Atlas32，保留 Studio、Optimizer、Hybrid-Billing 同级。不要与旧工程混合覆盖。包内带 Windows x64 的 DuckDB 与 LadybugDB 依赖。默认 QuickJS 模式不用 Docker 或模型密钥。
2. 在 Hybrid-Billing\next 双击 Start-Next.cmd。命令行会显示本机管理入口和本次登录令牌。在本机浏览器打开 http://127.0.0.1:3420 ，选择 AtlasNext / EnterpriseCare。可试“我这月的费用为什么变多了？”或“上个月话费榜前十发我，旁边放上流量”。按 Ctrl+C 停止。
3. 先停止前一个服务，再运行 Start-S01.cmd 试附件的“请查询西区2026-11账单”“东区2026-11比2026-10贵了多少”“集团2026年09月费用明细”。两个账本独立，不能把西区硬映射为西南分公司。
4. Verify.cmd 会使用临时回环端口跑全量、更新 release 的本地报告，并重做一次迁移实验。请保留原压缩包作为结果快照。可单独执行 node eval/contracts.test.mjs 快速检查。旧运行目录与修改后的工程冲突时可为 BILLING_DIR 指定新目录。不要把 .runtime 打包或上传。

## 网关验证

以下从 Hybrid-Billing 目录在 PowerShell 中运行。默认不打开外部网关。生成只在本机使用的独立测试令牌，启动脚本后在同一安全环境的客户端使用该令牌。默认管理端口 3420，宿主端口 3421，问账端口 3422，全部仅绑定回环。

~~~powershell
$env:HYBRID_GATEWAY_TOKEN = node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
$env:ATLAS_DEPT = "技术中心"
node next/launch.mjs
~~~

- POST /v1/ask 使用 Bearer 令牌，body 示例为 {"custId":"90501372","message":"上月账单"}。网关仅接受 custId、message、可选的 currentDept 和 continuation。技术中心的 currentDept 校验值为目录 ID 1921919952840158332。S01 企业标识为 DEMO。调用者不能通过换参数扩大权限。
- 部门由启动时的 ATLAS_DEPT 绑定，默认企业财务。技术中心含研一和研二，查采购应拒绝。S01 可以绑定集团、东区或西区。切换账本前应清除与新账本不相容的部门设置。
- 多轮测试在网关进行。第一句“研发上月花了多少？”收到澄清后，把同一回复中的 continuation 原样带入第二次 POST，message 改为“研一，顺带给个人数。”。有效期 5 分钟，只能续一次。试验网关以令牌作为单主体边界，不可当共享多用户入口。
- 每次直接查询经 Studio 严格沙箱，确认最终返回与宿主回执一致。超过沙箱直接返回限制时，Studio 内给摘要，网关恢复完整 rows。权限拒绝和澄清在宿主侧提前结束。结构化 fields、rows 和自然语言摘要需一起看。禁止将本地演示端口暴露到公网。

## 代码与验证入口

~~~powershell
node next/build.mjs
node --test next/eval/contracts.test.mjs
node next/eval/replay.mjs session
node next/eval/judge.mjs session
node next/eval/replay.mjs
node next/eval/judge.mjs
node next/eval/archive.mjs
node next/eval/report.mjs
node next/eval/coverage.mjs
node next/eval/diff.mjs
node next/eval/migrate.mjs
~~~

- 运行资产压缩包为 next/artifacts/AtlasNext.zip。必须搭配本目录宿主代码。Studio 严格资产禁止工具直接接收任意外部参数，受信上下文放在网关和解析服务。前台只需要选择一个 Agent。不要把题集或历史经验放进模型知识库。
- 资产解包、画布镜像和工作流配置位于 next/artifacts/unpacked。系统提示由核心能力与规则、系统提示词两段组成。脚本为 JS，Hook 为 TS。压缩脚本保留直通，当前测试不含长期上下文压缩。
- release/optimizer-178.jsonl 可供独立优化器 loadCases 使用。178 条来自 64+42+32+40，不含原 240 和协议题。特殊 S01 证据、续答与外部权限断言由本地裁判完成。通用单轮评分只覆盖其结构化预期，不能代替取数证据检查。长回执通过问账网关恢复，直接接 Studio 评分时应为附件摘要另加回执适配。
- 受信服务默认在本地做确定性解析。ATLAS_SEMANTIC_URL 与 ATLAS_SEMANTIC_MODEL 可选，仅限本机回环的兼容接口，在缺度量时给候选确认建议，不得执行模型提供的 SQL。本次未测外部大模型。切换 OpenCode 需 Docker、受信镜像、HYBRID_CHAT_MODEL 和 HYBRID_CHAT_URL 等配置，不影响受信前置解析的职责。
- 本次验证使用 Linux、Node.js 24、QuickJS、DuckDB 和 LadybugDB。已验证打包目录、原生依赖文件、资产 pack/unpack、本地服务和批跑。没有实机运行 Windows、生产 Gauss 或外部 agent-eval 服务。生产接入需另做鉴权、传输安全、投影水位、分页、审计脱敏、缓存隔离和并发验证。

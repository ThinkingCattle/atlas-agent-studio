# Atlas Parallel Lab

[先看设计评审与实测](Atlas-Review.md)。本目录已并入当前 `design-package-3.2.1` 工作包：`Atlas-Parallel-Lab`、`Atlas-Model-Trial` 与现有 `Hybrid-Billing` 同级；英文数据层位于 `Hybrid-Billing/en`；Studio 使用现有的 `../Atlas-Studio-2.3`，不再保留单独的 `Studio-Lab` 副本。使用 Node.js 24.22.3 或兼容的 24.x 版本、npm 和可写临时目录，建议选择无空格的短路径。原始验证环境为 Linux x64，本次已在 Windows 上完成离线复跑。

## 不下载模型，先验证回放

当前工作包的 `Hybrid-Billing/node_modules` 已安装。也可在解压根目录分别执行以下命令（首次安装依赖需要网络）：

```powershell
cd Hybrid-Billing
# 需要时: npm ci --include=optional
cd ../Atlas-Parallel-Lab
node --test tests/lab.test.mjs
node offline/diagnose.mjs
node offline/replay.mjs
node offline/risk.mjs
node optimizer/memory.mjs
node offline/report.mjs
```

回放验证已有规划请求摘要，实际加载 DuckDB 与 LadybugDB 并重做查询、核账和评分，不向模型发请求。新建环境若 npm 忽略了可选的原生包，请启用 optional dependencies。评分和时间文件会更新，原始模型记录不会覆盖。结构测试用到本地连接失败模拟。不要用未审核的数据覆盖样本后继续沿用旧的清单。

## 重新调用模型

模型权重和 llama.cpp 需另行准备，未放进压缩包。实测使用 llama.cpp b6000 的 llama-server。Windows 在两个 PowerShell 窗口运行对应命令，路径根据实际位置调整。

- [Qwen3-4B-Instruct-2507 Q4_K_M](https://huggingface.co/unsloth/Qwen3-4B-Instruct-2507-GGUF) 的 GGUF 文件。实测 SHA256 为 `3605803b982cb64aead44f6c1b2ae36e3acdb41d8e46c8a94c6533bc4c67e597`。
- [BGE-small-en-v1.5 F16](https://huggingface.co/CompendiumLabs/bge-small-en-v1.5-gguf) 的 GGUF 文件。实测 SHA256 为 `f0b2fef971e8366438bfd2d9aefea1b0115919389448806d290237f638bae999`。384 维，CLS 池化。

```powershell
.\llama-server.exe -m .\Qwen3-4B-Instruct-2507-Q4_K_M.gguf -t 2 -c 4096 --port 18544 --host 127.0.0.1 -a qwen3-4b-instruct-2507 --jinja --reasoning-format none
```

```powershell
.\llama-server.exe -m .\bge-small-en-v1.5-f16.gguf --embedding --pooling cls --port 18548 --host 127.0.0.1 -t 2 -c 1024 -ub 512 -a bge-small-en-v1.5
```

在 Atlas-Parallel-Lab 目录运行。以下入口仅接受预审样本编号，避免把受限的公司级实验作为开放服务。

```powershell
node offline/live.mjs 11
node offline/live.mjs 3 4
node studio/smoke.mjs 11
node studio/smoke.mjs 1
```

- `offline/live.mjs` 独立运行一个或至多三个已切分目标。设置 ATLAS_TRACE=1 可看本地诊断。遇到复核时 CLI 以错误码停止。Studio 入口会返回结构化状态。
- `studio/smoke.mjs` 动态启动当前 `../Atlas-Studio-2.3` 的本地临时 Studio 和一次性授权适配器，导入 `studio/AtlasParallel.zip`，提交所选问题，保存结果后关闭进程并清理临时目录。QuickJS 沙箱使用 demo 调度，真实 BGE 和 Qwen 在受信解析器调用。没有调用 OpenCode、Docker、百炼或 agent-eval。演示限定单一财务身份。当前 Studio 的受信解析超时可用 `ATLAS_RESOLVE_MS` 调到最多 150 秒；smoke 在临时进程中设置该上限，正式实例默认仍为 3 秒。只导入资产可查看画布，执行依赖配套解析与读数服务。`node studio/build.mjs` 可重建资产。
- 默认模型端点在 127.0.0.1。兼容服务需支持 chat/completions 以及严格 json_schema，使用 ATLAS_PLANNER_URL、ATLAS_PLANNER_MODEL 和可选 ATLAS_PLANNER_KEY。切换到 HTTPS 会将问题和候选说明发给指定服务。向量服务 ATLAS_EMBED_URL 仅支持回环地址。
- 如需重做多路实验请先复制整个实验目录。`node offline/index.mjs` 重建向量索引，`node offline/recall-bench.mjs` 只读取无答案输入，`node offline/facet-test.mjs` 做设备条件实验。另存原 results 中的 proposals.jsonl、control.jsonl、supplement.jsonl 并移出工作副本，依次运行 `node offline/infer.mjs`、`node offline/control.mjs`、`node offline/supplement.mjs`，再执行上面的诊断、回放和风险分析。三个模型日志以独占创建模式写入。只想复跑八项规划时，用 `node offline/replay.mjs --short`。变更方法后不得把旧样本当独立盲测。
- `offline/manifest.mjs` 是离线生成快照字段与路径清单的工具，生产迁移须先复核口径与基数。`offline/oracle` 与相邻 Atlas-Model-Trial 仅供评分。历史经验导出在 `results/lessons.jsonl`，含收益与副作用，不提供执行权。
- 工程保留 3.3 系列的账务执行模块和 4.2 原版 ES5 词典。当前集成使用 `../Atlas-Studio-2.3` 的本地 QuickJS 启动器与现有 `Hybrid-Billing` 依赖；本包不含真实客户数据、密钥或外部模型权重。

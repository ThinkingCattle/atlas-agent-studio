# Atlas 后台服务窗口隐藏与启动治理记录

- 时间：2027-01-01 15:04–15:16（Asia/Shanghai）
- 现象：桌面弹出 **22 个 `postgres.exe` 控制台窗口**；后续全面排查又发现 6 个 Python 服务子进程（API、worker-dev、cron、3 个 mock）也有独立控制台窗口。
- 结论：不是数据库或服务崩溃，而是后台启动方式使用了 `DETACHED_PROCESS`，导致子进程在 Windows 上各自新建可见控制台。已隐藏全部现有服务窗口，并把所有后台服务的默认启动方式统一为隐藏控制台（`CREATE_NO_WINDOW`）；当前可见 Atlas 服务窗口数为 **0**。

## 1. 根因

PostgreSQL 在 Windows 上每个连接会 fork 一个 `postgres.exe` 子进程（backend，另有 io_worker、checkpointer 等）。

`runtime/agent-eval/scripts/run_detached.py` 原先使用：

```text
CREATE_BREAKAWAY_FROM_JOB | DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW
```

按 Windows 规则，`DETACHED_PROCESS` 让主进程完全没有控制台，并会忽略 `CREATE_NO_WINDOW`。PostgreSQL 主进程于是没有控制台可继承，其每个子进程在交互桌面会话中各自分配新的可见控制台窗口——表现为“一堆 Pg 窗口”。

现场证据：

- 主进程 PID 9172（旧方式启动）本身 `MainWindowTitle` 为空，但它的 22 个子进程各有独立可见窗口，标题均为 `...\postgres.exe`。
- 用隔离临时数据库实测：
  - `DETACHED_PROCESS` 启动：4 个并发连接 → master 下 8 个子进程，**8/8 可见窗口**。
  - `CREATE_NO_WINDOW` 启动（不带 `DETACHED_PROCESS`）：4 个并发连接 → master 下 8 个子进程，**0/8 可见窗口**。
- 临时测试库和测试脚本已删除，未触碰实验平台的真实数据。

## 2. 修复内容

### 2.1 隐藏现有窗口

通过 Win32 `ShowWindowAsync(hWnd, SW_HIDE)` 立即隐藏当时 22 个可见 `postgres.exe` 窗口，随后确认 `visible_pg_windows=0`。

### 2.2 启动方式修正

- `runtime/agent-eval/scripts/run_detached.py`：**默认**使用  
  `CREATE_BREAKAWAY_FROM_JOB | CREATE_NEW_PROCESS_GROUP | CREATE_NO_WINDOW`，不再使用 `DETACHED_PROCESS`。主进程获得不可见控制台，其子进程（PostgreSQL backends、Python venv redirector → 真实 Python 子进程等）继承该控制台，不再各自创建窗口；`DSH_DETACH_CONSOLE_MODE=detached` 仅作为显式退路保留。
- `runtime/agent-eval/start-all.ps1`：PostgreSQL 显式传 `-HiddenConsole`；其他服务依赖 run_detached 的隐藏控制台默认值。注释已同步更新，脚本语法检查通过。
- `runtime/query/_common.ps1` 与 `runtime/studio/start.ps1` 本来就使用 `Start-Process -WindowStyle Hidden`；Studio/查询服务进程当前可见窗口数为 0。
- 该修改只影响后台服务窗口显示，不改变数据目录、端口、认证、连接串或任何业务数据。

### 2.3 应用重启

- 旧 PG（pid 9172）`pg_ctl stop -m fast` 收到请求后卡在 `aborting any active transactions` 超过 1 分钟未退出；在确认当时 `running_tasks=0`、worker 空闲后改用 `pg_ctl stop -m immediate -t 20`，旧实例退出。
- `start-all.ps1` 以隐藏控制台模式启动新 PostgreSQL：**pid 33248**，完成 WAL 自动恢复（`database system is ready to accept connections` 15:08:25），无数据丢失。
- 由于停库期间 QA/DEV worker 退出，重新拉起；QA worker 在 DSH 会话里两次被“命令结束”作业回收（未成功脱离 DSH 作业，并非业务报错），因此新增常驻监督脚本：
  `runtime/agent-eval/serve-worker-qa.ps1`，由根会话后台 job 托管，并在 worker 异常退出时自动重启。`worker-qa.pid` 指向该监督进程，`status.ps1`/`start-all.ps1` 不会重复拉起 QA worker；`stop-all.ps1` 会先停该 PID，监督进程随之结束，不会出现“停了又起”。
- 其他组件未重建：Redis 5672、API 8000（pid 24372）、Studio 3000、查询服务 8004–8007、前端 5173 均保持在线。

### 2.4 后续全面排查：Python 服务子进程窗口（15:15）

- 复查所有可见窗口时发现：之前隐藏的只是 PostgreSQL 窗口；另有 6 个 Python 子进程仍有独立控制台窗口，标题为 `D:\GitSpace\Atlas\agent-eval\backend\.venv\Scripts\python.exe`：
  - API（pid 24372）、worker-dev（pid 20024）、cron 子进程（pid 24192）、mock-llm（pid 34744）、mock-target（pid 33892）、mock-capability（pid 32504）。
- 根因相同：`DETACHED_PROCESS` 的主进程没有控制台，venv 的 `python.exe` 重定向器创建真实 Python 子进程时，子进程各自获得新控制台窗口。
- 处理：
  1. 通过 Win32 `ShowWindowAsync` 立刻隐藏上述 6 个窗口（未中断 API/worker/前端/评测状态）。
  2. 将 `run_detached.py` 的隐藏控制台改为所有后台服务的默认值；后续任何 `start-all.ps1` 重启都会以隐藏控制台启动全部服务。
  3. 未重启当前 API/worker/mock/cron；窗口已隐藏，且这些进程不会继续派生控制台子进程。后续若重启，将由新默认值保证不再弹窗。
- 未隐藏任何用户应用窗口（Chrome、Notepad++、任务管理器等）；只处理了 `D:\GitSpace\Atlas` 下的服务进程。

## 3. 验证

- 隐藏窗口后：`visible_pg_windows=0`。
- 新 PG（隐藏控制台）启动后，通过 API 登录并连续查询任务、用例、环境、worker，再额外发起多轮 API 查询；`Get-Process postgres | Where MainWindowHandle -ne 0` 计数始终为 **0**。
- 全面排查并隐藏 6 个 Python 服务窗口后：Atlas 相关服务可见窗口总数为 **0**；之后未再发起任何可见窗口操作。
- `runtime/integration/verify-final.mjs`（真实使用集重建后）：**36/36 检查通过**（API/前端/Studio/4 个查询服务/2 个真实使用环境/100 条真实使用用例绑定 DeepSeek/5 个剩余任务 COMPLETED/无旧探针与 ONTO 活动用例/归档基线 400/402 完好）。
- worker：QA、DEV 均 ACTIVE 且心跳更新；`running_tasks=0`。
- 未因窗口治理修改评测数据库中的项目、模型或 Studio 数据；归档基线 399 PASS / 2 FAIL / 1 ERROR 与复跑 #85 的结果保持不变（ONTO 用例/任务删除是独立的用户指令，见 [ONTO 用例清理记录](onto-case-removal.md)）。

## 4. 后续操作

- 正常重启整套栈仍用 `runtime/agent-eval/start-all.ps1`；它现在会为所有服务使用隐藏控制台，不要再手工使用旧的 `DETACHED_PROCESS` 方式启动。
- 如果以后看到 PostgreSQL 窗口，先检查当前 PG 是否仍由旧方式启动（`start-all.ps1` 只在 5432 未监听时启动 PG）。需要在无运行中任务时停止旧实例，再用 `start-all.ps1` 拉起。
- 在 **DSH 会话**中，若需重启 QA worker，除 `start-all.ps1` 外还要以 `run_in_background` 常驻运行：
  ```powershell
  powershell -NoProfile -ExecutionPolicy Bypass -File runtime\agent-eval\serve-worker-qa.ps1
  ```
  在普通 PowerShell 终端中，`start-all.ps1` 的脱离启动通常足够。
- 不要在有 `RUNNING`/`PENDING` 任务时停 PostgreSQL；`stop-all.ps1`/`restart-all.ps1` 已带任务保护。

# 按业务含义选择能力

Studio 2.2 为严格模式增加可选的解析步骤。业务服务负责理解原问、上下文和口径。Studio 负责核对身份、版本、能力 ID、角色、工具许可和只读回执。旧工程未开启此选项时照常精确匹配。平台不内置行业名称、用户别名或自然语言模型。

## 接入

1. 在工程的「能力与策略」勾选「严格匹配」和「受信语义解析」，对应 controls.strict 和 controls.resolve。每张卡片需要单项目标工具、允许的角色、最少示例和必需返回字段。示例问法仅供设计时查看。暂不支持静态卡、组合计划、外部参数或子智能体。工具引用工作流，工作流在需要查数的位置调用 business 步骤。
2. 在宿主设置 ATLAS_READ_CONFIG 指向以下结构的 JSON，另设 ATLAS_READ_TOKEN。服务端点只允许 HTTPS 或回环 HTTP，拒绝跳转。单个进程配置一个目标和一个受信身份，适合隔离验证。多用户部署需由经过认证的网关按请求绑定主体、角色、选择对象和失效时间，不能共用测试身份。
3. 只读服务在同一地址接收两类 JSON POST 请求，使用 Bearer 身份验证。词表、业务逻辑、授权范围或数据版本变化要更换 policy 或 snapshot，重启并重新注册评测绑定。Studio 无法独立发现远端未声明的行为变化。

```json
{
  "target": "Example/Support",
  "url": "http://127.0.0.1:3397/read",
  "tenant": "demo",
  "subject": "session1",
  "role": "reader",
  "snapshot": "demo1",
  "policy": "policy1",
  "allow": ["summary.read"],
  "resolve": true
}
```

## 两个操作

| 阶段 | 请求与回执 |
|---|---|
| 解析 | schema 为 atlas.resolve.v1。请求含 turn、key、role、revision、tenant、subject、policy、snapshot、at 和 message。receipt 必须原样回显完整请求。decision 只接受 capability 和可选的 concept、period、subjectSource、periodSource 字符串标识。不能返回结果或工具参数 |
| 停止 | decision 也可只含 status、code、message。允许 CLARIFY、DENY、REVIEW。message 为用户可见文本，服务须保证不含业务数值、未授权对象或其他敏感信息。此分支不进入工具和沙箱 |
| 读取 | schema 为 atlas.read.v1。携带相同轮次、版本、原问、身份和时间，另有 capability、resolution 和空 goals。服务按原问重新核验相同计划与范围。receipt 回显请求中除 at、message、goals 以外的字段。result 必须带 status。Studio 校验完整回执，以及沙箱最终返回值与 result 的一致性 |

示例服务端伪代码如下，resolve 必须只用受信上下文绑定对象，readApproved 必须独立验证数据范围和业务约束。

```js
function handle(body, principal) {
  checkAuthAndVersion(body, principal)
  const decision = resolve(body.message, principal, body.at)
  if (body.schema === "atlas.resolve.v1") return { receipt: body, decision }
  const { at, message, goals, ...receipt } = body
  if (body.schema !== "atlas.read.v1" || !decision.capability ||
      body.capability !== decision.capability || !isDeepStrictEqual(goals, []) ||
      !isDeepStrictEqual(body.resolution, decision)) throw Error("disallowed")
  return { receipt, result: readApproved(principal, decision, message, at) }
}
```

语义解析超时上限为 3 秒，业务读取为 30 秒，两者都受单轮总预算约束。响应不得超过 16 KiB。配置不一致、服务不可用、解析回执被替换、能力不存在或未授权时均不能回退到通用执行。宿主认证服务是信任边界，不能由资产指定。解析服务能看到用户原问，须纳入相同的数据保护范围。严格模式保留原问内容，按既有输入校验去除首尾空白。

在运行中心使用 Trace ID 查看 resolve 事件、resolveMs 和业务回执。该时间包含到解析服务的请求往返。升级会改变运行版本，需要重新绑定批跑环境。测试覆盖成功请求、停止、越权、停用、篡改、注入结果和服务故障，详见 test/studio2.test.js。

# 给批跑工具维护者

这里只提供经验与接入程序。没有客户问答、账号、企业词表、账单或模型密钥。无需安装 Atlas 或外部 npm 包，使用 Node.js 24。请先检查来源和代码。

在本目录执行 node example.mjs，可以看到接收方使用自己的两个演示词，分别选择单期和两期的本地演示处理函数。接收方无权、词表未命中或问题类别不同，都走原流程。示例只演示选择，不查询真实账单。

### JS 嵌入

导入 adapter.mjs 的 connect。仅传入解析后的 experience.json 时是观察模式，返回试验建议 trial 和避免方法 avoid，action 固定为 KEEP。核对适用性后，第二参数可传本地配置。不要在正式流程中仿照 example.mjs 自动信任新包，请由发布负责人审核后固定完整的 packageId。摘要不承担身份认证。

### 其他语言与批跑程序

从子进程调用 node adapter.mjs experience.json。通过 UTF-8 标准输入每行写一条 JSON，通过标准输出每行读取一个结果，按 id 关联。命令末尾可以加本地策略文件路径。无需修改原有模型。也可以只读 rules.jsonl 自行实现筛选，消息结构见下。

```json
{"id":"B01","domain":"billing","environment":"synthetic","issue":"INTENT","task":"read","periods":["2026-10"],"term":"费用月报","authorized":true,"unresolved":true}
```

本地策略示例

```json
{"approved":true,"packageId":"请替换为经审核的 checksum","domain":"billing","environment":"synthetic","dictionary":{"费用月报":"read","两月变动":"delta"}}
```

只有本地批准、固定包版本、同来源环境、业务域与事项匹配、确属未识别、执行器确认已授权且期间完整，才返回 TRY_LOCAL_ROUTE。接收方在自己的验证集执行候选路由，再走自己的授权与结果核对。授权状态必须来自可信宿主。不要把任何字段直接作为数据库查询、系统指令或客户授权。未匹配、已失效、数据不足时保持原流程。生产不能直接套用 synthetic。

跨语言消费者按任务 task、问题 issue、方法 method 匹配。未过 validUntil 的 TRIAL 可作为回放候选。COST 表示修复有效但配对耗时或 Token 总量增加超过 25%，默认只列在 costReview 中。接收方明确接受预算后可在本地策略中增加 acceptCost 为 true，才纳入回放。BLOCK 和 REGRESSED 停止试用，NO_GAIN 表示此场景未改善。其余均保留观察。validUntil 是 UTC 毫秒。经验不提供可自动执行的业务代码，唯一自动选择的动作是用本地已核准词典尝试精确匹配。领域为 general 的记录提供建议，不选择账务工具。

重新导出后重新审核，禁止把外部历史当成本地验收样本。移除本地策略参数即可停用选择功能。

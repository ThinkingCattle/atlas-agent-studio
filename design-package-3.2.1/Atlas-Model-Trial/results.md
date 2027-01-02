# Atlas 语义规划实验

来自过拟合审计的 12 个英文口语改写。模型独立读取完整的 47 项英文指标表，判断指标、操作和月份。宿主只接受结构化结果，按授权的模拟企业和数据快照执行查询。每条单独请求，无历史消息，无示范答案。模型调用与评测分文件执行。

|模型|指标|操作|月份|整份计划|最终回答|错答|澄清|错误或其他停止|
|---|---:|---:|---:|---:|---:|---:|---:|---:|
|旧版 0.6B 辅助流程（历史）|—|—|—|—|2/12|3|7|0|
|qwen3-0.6b|5/12|8/12|11/12|4/12|4/12|6|2|0|
|qwen3-4b-instruct-2507|10/12|10/12|12/12|9/12|10/12|2|0|0|

|模型|回报输入 token|生成 token|单题平均总 token|P50 秒|P95 秒|首题秒|
|---|---:|---:|---:|---:|---:|---:|
|qwen3-0.6b|7136|263|616.6|5.90|21.06|21.06|
|qwen3-4b-instruct-2507|7136|363|624.9|17.24|64.49|64.49|

P95 使用最近秩法，12 条时等于最大值。单题耗时含本地推理及数据查询，不含服务启动。模型服务缓存了公共前缀。输入 token 按接口回报汇总，不能直接推算云端费用。

## 解释边界

旧版使用词典、正则和模型协助。此次直接让模型选计划，所有题目共享一份按 ID 字母排序的候选表和人工编写的英文指标说明。表中没有问题或答案映射。旧版与新实验的差异包含多项流程改动。两个新实验若使用同一签名，可直接比较两种模型配置，但量化方式和模型版本不同。测试题已公开，样本经过挑选，且提示说明是在已知问题背景下编写。结果仅说明这些表达在当前配置下的表现，不能外推客户准确率。

本实验只支持预先审核的企业级合成问题。未通过 Studio 全链路，未验证跨部门身份、对话、并发或生产数据。答复必须与事先准备的标准结果严格一致且有查询证据。澄清和接口失败均记为未通过。请勿把实验脚本接入面向客户的请求入口。

## qwen3-0.6b

|编号|英文原问|模型指标 / 操作 / 账期|实际返回|标准答案|结果|
|---|---|---|---|---|---|
|1|What did November set us back altogether?|dun / difference / 2026-12|Company · 2026-12 MTD through 18 vs 2026-11  ·  Amount in collections change +129.06 CNY|Company · 2026-11  ·  Bill 7688.88 CNY|未通过|
|2|How much extra did we get hit for going beyond our plan in November?|out / explain / 2026-11|Please clarify the requested measure or scope.|Company · 2026-11  ·  Overage 3682.02 CNY|未通过|
|3|How big was the government's cut of our November invoice?|pct / value / 2026-11|Please clarify the requested measure or scope.|Company · 2026-11  ·  Tax 435.36 CNY|未通过|
|4|How much money did you receive from us in November, before any reversals?|dun / difference / 2026-11|Company · 2026-11 vs 2026-10  ·  Amount in collections change +105.11 CNY|Company · 2026-11  ·  Payments 6021.09 CNY|未通过|
|5|How much money had actually come back to us in November?|refund / value / 2026-11|Company · 2026-11  ·  Refunds received 141.03 CNY|Company · 2026-11  ·  Refunds received 141.03 CNY|通过|
|6|At the end of November how much was left for us to settle?|balance / value / 2026-11|Company · 2026-11  ·  Balance 25583.06 CNY|Company · 2026-11  ·  Outstanding 1808.82 CNY|未通过|
|7|How many megs did we get through in November across all our lines?|usage / value / 2026-11|Company · 2026-11  ·  Usage 1507670 MB|Company · 2026-11  ·  Usage 1507670 MB|通过|
|8|How much of November's included data went untouched?|usage / value / 2026-11|Company · 2026-11  ·  Usage 1507670 MB|Company · 2026-11  ·  Allowance remaining 64091 MB|未通过|
|9|If November's bill were split evenly across the accounts, what would each one come to?|avg / value / 2026-11|Company · 2026-11  ·  Cost per account 137.30 CNY/account|Company · 2026-11  ·  Cost per account 137.30 CNY/account|通过|
|10|How much of our November payments did you keep once everything sent back to us was taken out?|pendingN / value / 2026-11|Company · 2026-11  ·  Open disputes 12|Company · 2026-11  ·  Net paid 5880.06 CNY|未通过|
|11|Where did the jump in this month's spend come from?|caseN / value / 2026-12|Company · 2026-12 MTD through 18  ·  Dispute count 42|Company · 2026-12 MTD through 18 vs 2026-11  ·  Bill change +501.51 CNY, Overage +473.12 CNY, Tax +28.39 CNY|未通过|
|12|Who chewed through the most bandwidth in November? Name only.|usage / top_person / 2026-11|Company · 2026-11  ·  Du Hong|Company · 2026-11  ·  Du Hong|通过|

## qwen3-4b-instruct-2507

|编号|英文原问|模型指标 / 操作 / 账期|实际返回|标准答案|结果|
|---|---|---|---|---|---|
|1|What did November set us back altogether?|out / difference / 2026-11|Company · 2026-11 vs 2026-10  ·  Overage change -66.88 CNY|Company · 2026-11  ·  Bill 7688.88 CNY|未通过|
|2|How much extra did we get hit for going beyond our plan in November?|out / difference / 2026-11|Company · 2026-11 vs 2026-10  ·  Overage change -66.88 CNY|Company · 2026-11  ·  Overage 3682.02 CNY|未通过|
|3|How big was the government's cut of our November invoice?|tax / value / 2026-11|Company · 2026-11  ·  Tax 435.36 CNY|Company · 2026-11  ·  Tax 435.36 CNY|通过|
|4|How much money did you receive from us in November, before any reversals?|paid / value / 2026-11|Company · 2026-11  ·  Payments 6021.09 CNY|Company · 2026-11  ·  Payments 6021.09 CNY|通过|
|5|How much money had actually come back to us in November?|refund / value / 2026-11|Company · 2026-11  ·  Refunds received 141.03 CNY|Company · 2026-11  ·  Refunds received 141.03 CNY|通过|
|6|At the end of November how much was left for us to settle?|open / value / 2026-11|Company · 2026-11  ·  Outstanding 1808.82 CNY|Company · 2026-11  ·  Outstanding 1808.82 CNY|通过|
|7|How many megs did we get through in November across all our lines?|usage / value / 2026-11|Company · 2026-11  ·  Usage 1507670 MB|Company · 2026-11  ·  Usage 1507670 MB|通过|
|8|How much of November's included data went untouched?|free / value / 2026-11|Company · 2026-11  ·  Allowance remaining 64091 MB|Company · 2026-11  ·  Allowance remaining 64091 MB|通过|
|9|If November's bill were split evenly across the accounts, what would each one come to?|avg / value / 2026-11|Company · 2026-11  ·  Cost per account 137.30 CNY/account|Company · 2026-11  ·  Cost per account 137.30 CNY/account|通过|
|10|How much of our November payments did you keep once everything sent back to us was taken out?|netpaid / value / 2026-11|Company · 2026-11  ·  Net paid 5880.06 CNY|Company · 2026-11  ·  Net paid 5880.06 CNY|通过|
|11|Where did the jump in this month's spend come from?|bill / explain / 2026-12|Company · 2026-12 MTD through 18 vs 2026-11  ·  Bill change +501.51 CNY, Overage +473.12 CNY, Tax +28.39 CNY|Company · 2026-12 MTD through 18 vs 2026-11  ·  Bill change +501.51 CNY, Overage +473.12 CNY, Tax +28.39 CNY|通过|
|12|Who chewed through the most bandwidth in November? Name only.|mbper / top_person / 2026-11|Company · 2026-11  ·  Du Hong|Company · 2026-11  ·  Du Hong|未通过|


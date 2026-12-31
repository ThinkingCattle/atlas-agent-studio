# 电信计费本体测试批跑报告（合成样例）

- 本体包 SHA-256: `bc34f5f8f108bb01f55b566f3be3c67e605a14d712aeffad5e9d2850fb1d0931`
- 生成时间: 2026-12-29T04:13:58.250Z
- 用例: 581/581 通过（100%），失败 0；并发 8，耗时 87 ms
- 被测引擎: `Atlas-Optimizer-1.0/AtlasOptimizer/engine.mjs`；期望值由 `src/reference.mjs` 独立生成

## 分组结果

| 分组 | 用例 | 通过 |
| --- | ---: | ---: |
| amount-verify | 16 | 16 |
| catalog-direction | 94 | 94 |
| catalog-overview | 1 | 1 |
| catalog-path | 20 | 20 |
| catalog-relation | 47 | 47 |
| catalog-schema | 120 | 120 |
| direct-onehop | 47 | 47 |
| guard-clarify | 10 | 10 |
| guard-deny | 12 | 12 |
| guard-time | 3 | 3 |
| guard-unsupported | 4 | 4 |
| instance-self | 120 | 120 |
| multi-hop | 30 | 30 |
| path-negative | 10 | 10 |
| reverse-onehop | 47 | 47 |

## 预期状态分布

| 状态 | 用例 | 通过 |
| --- | ---: | ---: |
| CATALOG | 1 | 1 |
| CLARIFY | 12 | 12 |
| DENY | 34 | 34 |
| FOUND | 231 | 231 |
| INVALID | 1 | 1 |
| LIMIT | 1 | 1 |
| MATCH | 9 | 9 |
| MISMATCH | 2 | 2 |
| NO_EVIDENCE | 1 | 1 |
| NO_PATH | 13 | 13 |
| NOT_FOUND | 1 | 1 |
| PATH | 98 | 98 |
| RELATION | 47 | 47 |
| SCHEMA | 120 | 120 |
| TIME_UNVERIFIED | 3 | 3 |
| UNSUPPORTED | 7 | 7 |

## 本体与数据覆盖

- 实体字典: 120/120；关系定义: 47/47
- 有向遍历: 86 条 PATH + 8 条被入口 guard 拦截（敏感类型结构未公开，记为发现项）
- 一跳断言: 94（FOUND 86，隐私 DENY 8）
- 多跳正向（2~6 跳）: {"2":6,"3":6,"4":6,"5":6,"6":6}
- 原始快照质量基线 R: 360 节点 / 94 边；空区间 360；version_no 类型不符 360；裸编号重复 54
- 类型对最短距离: 可达 2256（≤6 跳 2164，>6 跳 92），不可达 12024

## 失败明细

- 无。

## 口径说明

- 本批为可执行参数化用例（581 条），结构与部分多跳/金额/守卫全覆盖；不等同于 480 条逻辑预算全部完成，也不代表真实流量 95% 覆盖。
- 原始快照中 360 个节点的有效期为空区间、version_no 为字符串；合规样例使用修正后的合规模板与场景子图。

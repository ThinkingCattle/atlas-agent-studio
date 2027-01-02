# 资产装配
system.md 作为稳定系统规则，main.md 为主任务指令。index.json 是声明清单。每轮按授权投影可用能力、技能索引和已接入 Tool；只加载当前相关技能正文。skills/*/SKILL.md 为领域规则及反例。specialists 默认关闭，不能调用执行工具。tools/*.json 作为函数签名，workflows/*.json 只是节点适配说明。对照根目录手册中的边界与上线步骤。非生产参考加载器在 tools/agent.js。

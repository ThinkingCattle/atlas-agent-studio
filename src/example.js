export function newAgent(name) {
  return {
    name,
    systemPrompt:
      "你是一个严谨的业务助手。请使用简洁的中文回答，无法确定时说明原因。",
    mainPrompt: "帮助用户查证信息并整理答案。",
    model: "demo",
    hook: "// 生命周期：beforeRun、afterRun、beforeTool、afterTool\nconst result: unknown = input;\nreturn result;",
    contextLimit: 32000,
    compactAt: 24000,
    compress: "return input.slice(-12000);",
    sandbox: { min: 0, max: 2 },
    tools: [],
    skills: [],
    workflows: [],
    useTools: [],
    useSkills: [],
    knowledge: [],
    subagents: [],
    bindings: [],
    permissions: {
      tools: true,
      skills: true,
      knowledge: true,
      subagents: true,
      llm: true,
      deniedTools: [],
    },
  };
}
export const sample = {
  name: "Atlas",
  agents: [
    {
      ...newAgent("Atlas-Agent"),
      mainPrompt:
        "查询产品知识库，解答客户关于订单、物流和退换货的问题。优先调用 support 工具，引用检索到的政策。",
      tools: [
        {
          name: "support",
          description: "根据用户问题查询售后知识库",
          kind: "workflow",
          ref: "support-flow",
        },
        {
          name: "format",
          description: "整理查询结果",
          kind: "script",
          code: 'return input[0]?.answer ?? "暂无匹配的政策";',
        },
      ],
      skills: [
        {
          name: "customer-care",
          version: "1.0.0",
          description: "服务沟通规范",
          markdown: "# 服务规范\n先回答问题，再说明后续步骤。不得虚构政策。",
        },
      ],
      workflows: [
        {
          name: "support-flow",
          description: "检索售后政策并提取答案",
          steps: [
            { type: "script", code: "return input.query ?? input;" },
            { type: "knowledge", ref: "policy" },
            { type: "tool", ref: "format" },
          ],
        },
      ],
      useTools: ["support"],
      useSkills: ["customer-care"],
      knowledge: ["policy"],
    },
  ],
};
export const policy = {
  name: "policy",
  model: "demo",
  items: [
    {
      question: "如何申请退货？",
      answer:
        "签收后 7 天内，可在「我的订单」中选择商品并点击「申请退货」，提交原因后等待审核。",
    },
    {
      question: "订单什么时候发货？",
      answer: "付款后通常在 48 小时内发货，可在订单详情查看物流。",
    },
    {
      question: "如何修改收货地址？",
      answer: "未发货的订单可在订单详情中修改收货地址。",
    },
  ],
};

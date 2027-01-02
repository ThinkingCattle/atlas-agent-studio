import { file, save, studio, read } from '../src/io.mjs';
import { target } from './config.mjs';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
const { pack, unpack } = await import(pathToFileURL(path.join(studio, 'src/archive.js')));
const { unzipSync } = await import(pathToFileURL(path.join(studio, 'node_modules/fflate/esm/index.mjs')));
const definitions = [
  ['STATEMENT_SQL', '封账账本核对', 'L2', '麻烦看下本期集团对账明细', 'statement'],
  ['GRAPH', '图表费用及关系', 'L1', '帮我看看研一上个月的税费', 'graph'],
  ['COLUMN_SQL', '支付、退款、用量', 'L2', '查一下销一上期退款到账多少', 'column'],
  ['MIXED_SQL', '费用联合列存', 'L3', '财务部上个月每GB摊多少费用', 'mixed'],
];
const hook = `const stage: string = event;
if (stage === 'beforeRun' && (typeof input !== 'string' || !input.trim())) throw Error('问题不能为空');
if (stage === 'beforeTool' && tool === 'atlas_query' && typeof input.query !== 'string') throw Error('缺少原始问题');
if ((stage === 'afterTool' && tool === 'atlas_query') || stage === 'afterRun') {
 if (!input || !input.status) throw Error('未收到终态');
 if (input.status === 'COMPLETE' && (!input.mode || !input.metric || !input.tree || !input.subject || !input.periods.length)) throw Error('缺少证据范围');
 if (input.status === 'COMPLETE' && (typeof input.verified !== 'number' || !input.message))throw Error('缺少执行证据');
 if (input.statementStatus==='PARTIAL' && (input.delta||input.buckets.some(function(b){return b.total!==undefined;})))throw Error('缺户不得合计');
 if (input.rows && input.limit && input.rows.length>input.limit) throw Error('超过排名上限');
 if (input.status !== 'COMPLETE' && (input.value != null || input.result != null || input.delta != null)) throw Error('非成功状态不得泄露金额');
}
return input;`;
const primary = {
  name: 'enterprise_read',
  description: '保留原问，按宿主计划调用子流程，核验结果后原样返回。',
  outputPath: '$receipt',
  steps: [
    {
      type: 'script',
      nodeId: 'request',
      inputPath: '$start.query',
      code: 'return {query:input,check:true};',
    },
    { type: 'tool', ref: 'verify_request', nodeId: 'accepted', inputPath: '$request' },
    { type: 'workflow', ref: 'read_facts', nodeId: 'receipt', inputPath: '$accepted' },
    {
      type: 'branch',
      condition: "return input.status === 'COMPLETE';",
      nodeId: 'gate',
      inputPath: '$receipt',
      then: [
        {
          type: 'loop',
          nodeId: 'checked',
          times: 3,
          body: [
            {
              type: 'script',
              nodeId: 'verifyField',
              inputs: {
                tree: '$receipt.tree',
                status: '$receipt.status',
                metric: '$receipt.metric',
                mode: '$receipt.mode',
                periods: '$receipt.periods',
              },
              code: "if(index===0 && (!input.periods.length||input.periods.length>3))throw Error('无效账期');if(index===1 && ['GRAPH','COLUMN_SQL','MIXED_SQL','STATEMENT_SQL'].indexOf(input.mode)<0)throw Error('非法存储计划');if(index===2 && ['ACCOUNT','GROUP','OPV'].indexOf(input.tree)<0)throw Error('组织口径异常');return input;",
            },
          ],
        },
        {
          type: 'branch',
          nodeId: 'multi',
          inputPath: '$receipt',
          condition: 'return !!input.rows && input.rows.length > 1;',
          then: [
            {
              type: 'llm',
              nodeId: 'hint',
              inputPath: '$receipt.metric',
              prompt: '仅给出该复合指标的展示顺序建议。禁止输出数值或改写回执。',
            },
          ],
          else: [{ type: 'checkpoint', key: 'singleResult' }],
        },
      ],
      else: [{ type: 'checkpoint', key: 'stopped' }],
    },
  ],
};
const a = {
  name: target.split('/')[1],
  coreRules:
    '服务由登录主体绑定企业和部门，未指定对象取授权根。未绑定员工的个人请求不能退回整企。受信 custId 由宿主校验，禁止从原问覆盖。账户树与群树以客户为根，OPV 按管理客户过滤。COPE 与 BYOD 只标记设备，不能推断付款人，严禁披露私人活动。你为企业财务提供只读账务核对。必须保留原问和全部限制。默认企业上下文不等于个人。重名或指标不明须澄清。多口径冲突转人工复核。',
  systemPrompt:
    '分清总量和增量、成功和在途、暂计和同期。按员工先合卡，按期先分组；缺户不推定为零。只调用一次 atlas_query，参数 query 必须完整复制当前原问。无权改写查询对象、账期、指标或执行语句。以授权回执为准。图加列全走 SQL。分清税额与税率，区分户均和人均，净付款不等于应收，未封账只报告暂计。',
  model: 'demo',
  hook,
  compress: 'return input;',
  contextLimit: 24000,
  compactAt: 16000,
  sandbox: { min: 0, max: 4 },
  controls: {
    resolve: true,
    strict: true,
    es5: true,
    maxSkills: 2,
    modelCalls: 5,
    maxSteps: 40,
    timeoutMs: 90000,
    maxTokens: 18000,
    cards: definitions.map(([id, title, route, q, skill]) => ({
      id,
      title,
      route,
      phrases: [q],
      roles: ['finance'],
      enabled: true,
      tool: 'atlas_query',
      skills: ['scope', skill],
      required: ['metric', 'subject', 'periods', 'mode', 'verified', 'tree'],
      grain: '授权对象 × 原账期 × 指标',
      exclude: '不按相似度扩大授权，不为未确认的查询补金额。',
    })),
  },
  tools: [
    {
      name: 'atlas_query',
      description: '提交完整原问，取回同范围签收的账务结果。',
      kind: 'workflow',
      ref: 'enterprise_read',
    },
    {
      name: 'verify_request',
      kind: 'script',
      description: '校验输入完整性，不在脚本内执行数据库访问。',
      code: "if(!input.check||typeof input.query!=='string'||!input.query.trim())throw Error('empty');return input;",
    },
  ],
  workflows: [
    primary,
    {
      name: 'read_facts',
      description: '由宿主校验能力、图表与列存路由、跨口径对账。',
      steps: [
        { type: 'checkpoint', key: 'authorize' },
        { type: 'business', nodeId: 'facts' },
        {
          type: 'assert',
          inputPath: '$facts',
          condition: "return ['COMPLETE','REVIEW','CLARIFY','DENY'].indexOf(input.status)>=0;",
          reason: '终态不可信',
        },
      ],
      outputPath: '$facts',
    },
  ],
  skills: Object.entries({
    statement:
      '每期按授权账户逐户验明含税凭据。缺户只列覆盖和已核实记录，禁止补零。比较取后期减前期，待归类单独列示。',
    scope:
      '默认账户树，群树按成员，OPV 按管理视图，父级含所有子级。多树口径不明先澄清。公司配机 COPE、自备设备 BYOD 只核企业结算。部门简称必须唯一，员工按账期归属。跨期先算各期再求差。付费户和人数分别去重。金额缺失不得补零。',
    graph:
      '争议属于应收。待确认的账单欠费不等于未结应收。免费资源先分清总量、已抵扣和余量。纯图路径只访问图上记录。核对税类账项、非税行税字段及独立税详情。三者互斥，禁止相加。',
    column:
      '交易、核销、退款、调整及用量类只走 SQL。支付仅结算成功，退款只算实际到账，流量以 MB 为原始单位。租户、月份、授权范围在 SQL 内下推。',
    mixed:
      '图和列组合只能执行 SQL。先按租户、账期、账户聚合每种事实，再连接只读图投影，禁止把支付重复计入每一行费用。',
  }).map(([name, markdown]) => ({ name, description: markdown, markdown, version: '3.2.0' })),
  useTools: ['atlas_query'],
  useSkills: ['scope', 'graph', 'column', 'mixed', 'statement'],
  subagents: [],
  bindings: [],
  knowledge: [],
  permissions: { tools: true, skills: true, llm: true, knowledge: false, subagents: false, deniedTools: [] },
};
fs.mkdirSync(file('next/artifacts'), { recursive: true });
const zip = pack({ name: target.split('/')[0], agents: [a] });
unpack(zip);
fs.writeFileSync(file('next/artifacts/AtlasNext.zip'), zip);
for (const [key, bytes] of Object.entries(unzipSync(zip)))
  save('next/artifacts/unpacked/' + key, new TextDecoder().decode(bytes));

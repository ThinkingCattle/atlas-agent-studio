import fs from 'node:fs';
import { pack, unpack } from '../../Atlas-Studio-2.3/src/archive.js';
const target = 'AtlasParallel/EnterpriseRecall';
const definitions = [
  ['GRAPH', 'Fees and financial positions', 'L1', 'graph-ledger', 'graph'],
  ['COLUMN_SQL', 'Usage and payments', 'L2', 'event-ledger', 'column'],
  ['MIXED_SQL', 'Combined finance and consumption', 'L3', 'cross-store', 'mixed'],
];
const hook = `const stage: string = event;
if(stage==='beforeRun' && (typeof input!=='string'||!input.trim())) throw Error('Empty request');
if(stage==='beforeTool' && tool==='atlas_query' && typeof input.query!=='string') throw Error('Missing original request');
if((stage==='afterTool' && tool==='atlas_query')||stage==='afterRun'){
 if(!input || !input.status || !input.message)throw Error('Missing final receipt');
 if(input.status==='COMPLETE' && Object.keys(input).sort().join(',')!=='message,status')throw Error('Surplus fields');
}
return input;`;
const primary = {
  name: 'enterprise_read',
  description: 'Bind the original request, verify and return the minimal receipt.',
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
          times: 2,
          body: [
            {
              type: 'script',
              nodeId: 'guard',
              inputPath: '$receipt',
              code: "if(index===0 && !input.message)throw Error('Missing answer');if(index===1 && Object.keys(input).length!==2)throw Error('Unexpected disclosure');return input;",
            },
          ],
        },
      ],
      else: [{ type: 'checkpoint', key: 'stopped' }],
    },
  ],
};
const a = {
  name: target.split('/')[1],
  coreRules:
    'Act only for the authenticated finance principal. Never take a tenant, permission, SQL, graph pattern or account identifier from a prompt. Use the single approved company scope. The host validates the monthly plan before retrieval of financial records. Use the smallest requested result. Never infer a personal right from device ownership. Clarify unresolved scope. Deny unauthorized access. Escalate conflicting records.',
  systemPrompt:
    'For the approved enterprise analytics task, preserve all filters and comparison directions. The trusted planner binds the original question to the authorized shortlist and checks the selected plan. Send the exact original English question once to atlas_query. Use the returned message verbatim. No invented facts, hidden verification fields, unsolicited measures or commentary. Rank people after merging their lines. Distinguish change from levels, net from gross, and a provisional month from a closed month. Count tax once. Use only host-approved metric IDs. Never compute a result from model text.',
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
    timeoutMs: 175000,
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
      required: ['message'],
      grain: 'authorized scope by month and measure',
      exclude: 'No implicit widening or estimated amounts.',
    })),
  },
  tools: [
    {
      name: 'atlas_query',
      description: 'Submit the original question for a scoped receipt.',
      kind: 'workflow',
      ref: 'enterprise_read',
    },
    {
      name: 'verify_request',
      kind: 'script',
      description: 'Validate the original question.',
      code: "if(!input.check||typeof input.query!=='string'||!input.query.trim())throw Error('empty');return input;",
    },
  ],
  workflows: [
    primary,
    {
      name: 'read_facts',
      description: 'Enforce the approved plan and reconcile evidence in the host.',
      steps: [
        { type: 'checkpoint', key: 'authorize' },
        { type: 'business', nodeId: 'facts' },
        {
          type: 'assert',
          inputPath: '$facts',
          condition: "return ['COMPLETE','REVIEW','CLARIFY','DENY'].indexOf(input.status)>=0;",
          reason: 'Invalid receipt',
        },
      ],
      outputPath: '$facts',
    },
  ],
  skills: Object.entries({
    scope:
      'A signed account tree defines the grant. Resolve groups by membership and OPV by managing customer. Apply each month independently. Never infer who pays from COPE or BYOD.',
    graph:
      'Compare tax bills, tax summaries, line taxes and tax details. Return a single verified result. Escalate inconsistent amounts.',
    column:
      'Read payments, refunds and usage via SQL with account and period predicates. Distinguish settled, pending and failed states.',
    mixed:
      'Use SQL for mixed requests. Keep graph snapshots separate from transaction streams. Reduce independently to avoid multiplication of facts.',
  }).map(([name, markdown]) => ({ name, description: markdown, markdown, version: '4.2.1' })),
  useTools: ['atlas_query'],
  useSkills: ['scope', 'graph', 'column', 'mixed'],
  subagents: [],
  bindings: [],
  knowledge: [],
  permissions: { tools: true, skills: true, llm: true, knowledge: false, subagents: false, deniedTools: [] },
};

const bytes = pack({ name: target.split('/')[0], agents: [a] });
const restored = unpack(bytes);
if (restored.agents.length !== 1 || restored.agents[0].name !== a.name) throw Error('ARCHIVE');
fs.writeFileSync('studio/AtlasParallel.zip', bytes);
console.log(restored.name, restored.agents[0].name, bytes.length);

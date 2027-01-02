const vm=require('node:vm'),fs=require('node:fs'),{beforeTool,afterTool}=require('./host/hook.ts');
const b={};vm.runInNewContext(fs.readFileSync(__dirname+'/dist/atlas40.es5.js','utf8'),b);
const model=require('./config/semantic.json'),registry=require('./config/registry.json'),shard=require('./stats').build(require('./fixtures/sample.json')).shard;
const ms=Date.parse('2026-12-24T02:00:00Z');
const auth={tenant:'demo',subject:'U1',department:'D1',read:true,deptRead:true,task:'t',revision:1,scopeVersion:'s',schema:'po.v1',timezone:'Asia/Shanghai',ticket:'R'};
function simulate(q,opts={}){
 const c=beforeTool({...auth,...opts.auth},{query:q},ms).ctx;
 const db=opts.data||require('./fixtures/business.json'),m=opts.model||model;
 const calls=[];
 const ids={Settlement:['approved.v1','APPROVED','settlementId','id,payableFen'],Payment:['netPayments.v1','POSTED_FOR_APPROVED','paymentId','id,settlementId,signedFen'],PurchaseLine:['goods.v1','RECOGNIZED','lineId','id,day,fen'],Freight:['freight.v1','RECOGNIZED','feeId','id,day,fen']};
 const host={now:()=>ms+1,permit:(c,j)=>c.tenant==='demo'&&c.department==='D1'&&j.cap!==opts.forbid,
 preflightJob:(c,j)=>ids[j.entity]?.join('|')===[j.cap,j.filter,j.grain,j.fields.join(',')].join('|'),
 execute(c,j){
  calls.push(j.cap);if(opts.timeout)throw Error('timeout');
  let rows;
  if(j.entity==='Settlement')rows=db.Settlement.filter(x=>x[2]==='APPROVED'&&(x[3]||'D1')===c.department).map(([id,payableFen])=>({id,payableFen}));
  else if(j.entity==='Payment')rows=db.Payment.filter(x=>x[3]==='POSTED'&&(x[4]||'D1')===c.department).map(([id,settlementId,signedFen])=>({id,settlementId,signedFen}));
  else rows=db[j.entity].filter(x=>j.ranges.some(r=>x[1]>=r.start&&x[1]<r.endExclusive)&&(x[3]||'D1')===c.department).map(([id,day,fen])=>({id,day,fen}));
  const a={id:j.id,cap:j.cap,scope:j.scope,grain:j.grain,version:j.version,success:true,full:true,asOf:ms,expires:ms+5000,unit:'CNY_FEN',snapshot:'A',rows};
  return opts.edit?opts.edit(a,j):a;
 },
 allow:()=>true,preflight:()=>true,read(c,cap,req){
  calls.push(cap);
  if(!req.text||req.params.v0!=='U1'||req.params.v1!=='PENDING')throw Error('No local adapter for this query');
  return {ticket:c.ticket,tenant:c.tenant,cap,complete:true,rows:[{orderId:'P1',amountCny:1200}]};
 }};
 const p=b.Atlas40.start(q,c,m);
 const answer=opts.baseline?b.Atlas32.run(q,c,host,shard,registry):(opts.engine||b.Atlas40).run(q,c,host,shard,registry,m,opts.graphCfg);
 return {q,plan:p,calls,answer:afterTool(answer,true)};
}
if(require.main===module)console.log(JSON.stringify(simulate(process.argv[2]||'还有多少钱没付'),null,2));
module.exports=simulate;

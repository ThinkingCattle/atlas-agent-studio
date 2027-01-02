// Node.js 24 local harness. Model calls are supplied externally, never inferred by the harness.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm'),root=path.resolve(__dirname,'..');
const load=file=>fs.readFileSync(path.join(root,file),'utf8'),json=file=>JSON.parse(load(file));
const index=json('agent/index.json'),cards=json('config/capabilities.json'),models=json('config/semantic.json');
const {beforeTool,afterTool}=require('../host/hook.ts'),{createTurn}=require('../host/agent-port.ts');
const rt={};vm.runInNewContext(load('dist/atlas42.es5.js'),rt);
function assemble(ids=[],visible=cards.map(x=>x.id)){
 if(ids.length>index.budget.skillsPerTurn||new Set(ids).size!==ids.length||!ids.every(id=>index.skills.some(x=>x.id===id)))throw Error('SKILL_SCOPE');
 const base=index.always.map(x=>load('agent/'+x));
 const offer=cards.filter(x=>visible.includes(x.id)).map(x=>x.id+' '+x.title+'（不含'+x.exclude+'）');
 const selected=ids.map(id=>load('agent/skills/'+id+'/SKILL.md'));
 return {system:base[0],main:[base[1],'## 本轮可提案范围',...offer,'## 可选知识',...index.skills.map(x=>x.id+' '+x.when),...selected].join('\n'),tools:index.tools.map(x=>json('agent/tools/'+x+'.json')),loaded:ids};
}
function demo(query,skills=[],opts={}){
 const timestamp=Date.parse('2026-12-24T02:00:00Z');
 const auth={tenant:'demo',subject:'U1',department:'D1',read:true,deptRead:true,task:'t',revision:1,scopeVersion:'s',schema:'po.v1',timezone:'Asia/Shanghai',ticket:'R'};
 const {ctx:c}=beforeTool(auth,{query},timestamp);
 const db=json('fixtures/business.json'),reads=[];
 const visible=cards.filter(x=>x.id!==opts.hidden).map(x=>x.id);
 const services={
 live:()=>!opts.expired,
 visible:(c,id)=>visible.includes(id),
 permit:(c,j)=>c.tenant==='demo'&&c.department==='D1'&&opts.deny!==j.cap,
 preflightJob:(c,j)=>!opts.block&&['approved.v1','netPayments.v1','goods.v1','freight.v1'].includes(j.cap),
 now:()=>timestamp+1,
 direct:(_,q)=>require('../graph-demo')({q}).answer,
 execute:(c,j)=>{
  reads.push(j.cap);
  if(opts.fail)throw Error('timeout');
  let rows;
  if(j.entity==='Settlement')rows=db.Settlement.filter(x=>x[2]==='APPROVED'&&(x[3]||'D1')===c.department).map(([id,payableFen])=>({id,payableFen}));
  else if(j.entity==='Payment')rows=db.Payment.filter(x=>x[3]==='POSTED'&&(x[4]||'D1')===c.department).map(([id,settlementId,signedFen])=>({id,settlementId,signedFen}));
  else rows=db[j.entity].filter(x=>j.ranges.some(r=>x[1]>=r.start&&x[1]<r.endExclusive)&&(x[3]||'D1')===c.department).map(([id,day,fen])=>({id,day,fen}));
  return {id:j.id,scope:j.scope,cap:j.cap,grain:j.grain,unit:'CNY_FEN',version:j.version,full:!opts.partial,success:true,asOf:timestamp,expires:timestamp+5000,snapshot:opts.split?j.cap:'S1',rows};
 }};
 const call=createTurn(query,c,cards,models,rt,services);
 return {assets:assemble(skills,visible),reads,invoke(name,args){let res=call(name,args);return res.status==='CATALOG'?res:afterTool(res,true);}};
}
module.exports={assemble,demo};
if(require.main===module){
 const q='还有多少钱没付，同时未结清结算单有几笔',t=demo(q,['plan','payables']);
 const proposal={query:q,mode:'separate',goals:[{quote:'还有多少钱没付',cap:'open.total'},{quote:'未结清结算单有几笔',cap:'open.count'}]};
 const result=t.invoke('atlas_plan',proposal);
 console.log(JSON.stringify({source:'recorded proposal, no LLM',loaded:t.assets.loaded,proposal,reads:t.reads,result},null,2));
}

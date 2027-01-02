// Trusted host integration. Instantiate once per user turn, retain budgets while tools run.
type Ctx42 = {read:boolean;deptRead:boolean;tenant:string;department:string;task:string;ticket:string;subject:string;revision:number;scopeVersion:string;schema:string;anchorMs:number}
type Goal42={quote:string;cap:string};
type Args42={query:string;goals?:Goal42[];mode?:string};
type Offer42={id:string;title:string;grain:string;unit:string;exclude:string;skill:string;canonical:string};
type Job42={id:string;cap:string;version:string;scope:string};
type Receipt42={snapshot:string;asOf:number};
type Output42={status:string;reason?:string;[key:string]:unknown};
type Services42={
 live:(ctx:Ctx42)=>boolean;
 visible:(ctx:Ctx42,id:string)=>boolean;
 permit:(ctx:Ctx42,job:Job42)=>boolean;
 preflightJob:(ctx:Ctx42,job:Job42)=>boolean;
 execute:(ctx:Ctx42,job:Job42)=>Receipt42;
 now:()=>number;
 direct:(ctx:Ctx42,q:string)=>Output42;
};
type Runtime42={
 AgentGuard:{verify:(a:Args42,q:string,o:Offer42[],m:unknown)=>{status:string;reason?:string;items:{cap:string;canonical:string}[]}};
 Atlas40:{start:(query:string,c:Ctx42,m:unknown)=>{status:string;jobs:Job42[];model:string};finish:(p:unknown,c:Ctx42,r:Receipt42[],t:number)=>Output42}
};
export function createTurn(original:string,c:Ctx42,offers:Offer42[],models:unknown,rt:Runtime42,h:Services42){
 let catalogUsed=false,readUsed=false;
 const fail=(reason:string,status="REVIEW")=>({status,reason});
 const bounded=(x:Output42)=>encodeURIComponent(JSON.stringify(x)).replace(/%../g,'_').length<=4096?x:fail('OUTPUT_LIMIT');
 return function call(name:string,a:Args42):Output42{
  try{
   if(!c.read||!h.live(c))return fail('SCOPE','DENY');
   if(!a||a.query!==original||!original.trim()||original.length>1500)return fail('ORIGINAL_MISMATCH');
   if(readUsed)return fail('TURN_LIMIT');
   if(name!=='atlas_plan'&&Object.keys(a).sort().join(',')!=='query')return fail('EXTRA_ARGS');
   const approved=offers.filter(x=>c.deptRead&&h.visible(c,x.id));
   if(name==='atlas_catalog'){
    if(catalogUsed)return fail('CATALOG_LIMIT');
    catalogUsed=true;
    return bounded({status:'CATALOG',cards:approved.map(({id,title,grain,unit,exclude,skill})=>({id,title,grain,unit,exclude,skill}))});
   }
   if(name!=='atlas_plan'&&name!=='atlas_query')return fail('UNKNOWN_TOOL');
   readUsed=true;
   if(name==='atlas_query'){
    const o=h.direct(c,original);
    if(!h.live(c))return fail('SCOPE','DENY');
    return ['COMPLETE','CLARIFY','REVIEW','DENY','FAILED'].includes(o.status)?bounded(o):fail('UNSEALED');
   }
   if(!c.deptRead)return fail('SCOPE','DENY');
   const proposal=rt.AgentGuard.verify(a,original,approved,models);
   if(proposal.status!=='VERIFIED')return fail(proposal.reason||'PLAN');
   const plans=proposal.items.map(g=>rt.Atlas40.start(g.canonical,c,models));
   if(!plans.every((p,i)=>p.status==='READ'&&p.model===proposal.items[i].cap))return fail('CONTRACT');
   const unique=new Map<string,Job42>();
   for(const p of plans)for(const job of p.jobs){
    const prev=unique.get(job.id);
    if(prev&&JSON.stringify(prev)!==JSON.stringify(job))return fail('CONFLICT');
    unique.set(job.id,job);
   }
   const jobs=[...unique.values()];
   if(!jobs.every(j=>h.permit(c,j)))return fail('CAPABILITY','DENY');
   if(!jobs.every(j=>h.preflightJob(c,j)))return fail('PREFLIGHT');
   const receipts=new Map<string,Receipt42>();
   for(const j of jobs){
    if(!h.live(c)||!h.permit(c,j))return fail('SCOPE','DENY');
    receipts.set(j.id,h.execute(c,j));
   }
   if(!h.live(c))return fail('SCOPE','DENY');
   if(new Set([...receipts.values()].map(x=>x.snapshot)).size!==1)return fail('SNAPSHOT');
   const now=h.now();
   const items=plans.map((p,i)=>({cap:proposal.items[i].cap,answer:rt.Atlas40.finish(p,c,p.jobs.map(j=>receipts.get(j.id)!),now)}));
   const bad=items.find(i=>i.answer.status!=='COMPLETE');
   if(bad)return fail(bad.answer.reason||'INCOMPLETE',bad.answer.status==='DENY'?'DENY':'REVIEW');
   return bounded({status:'COMPLETE',mode:a.mode,items});
  }catch(e){return fail('HOST','FAILED');}
 };
}

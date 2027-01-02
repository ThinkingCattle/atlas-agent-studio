// Isolated, read-only experiment on a fixed synthetic company. Not a production endpoint.
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {openStores} from '../Hybrid-Billing/src/stores.mjs';
import {identity} from '../Hybrid-Billing/en/org.mjs';
import {publicIds,metrics,closure} from '../Hybrid-Billing/en/metrics.mjs';
import {answer} from '../Hybrid-Billing/en/execute.mjs';
const [name='small',order='ascending']=process.argv.slice(2);
if(!/^[a-z0-9_-]+$/.test(name)||!['ascending','descending'].includes(order))throw Error('Invalid name or order');
const url=new URL(process.env.ATLAS_PLANNER_URL||'http://127.0.0.1:18546/v1/chat/completions');
if(url.search||url.hash||url.username||url.password||!(url.protocol==='https:'||url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname)))throw Error('Use HTTPS or localhost');
const model=process.env.ATLAS_PLANNER_MODEL||'qwen3-0.6b';
const questions=JSON.parse(fs.readFileSync('inputs.json','utf8'));
const ids=publicIds.slice().sort();
if(order==='descending')ids.reverse();
const descriptions={paid:'gross successful incoming payments before refunds',pays:'count of successful payments',failed:'count of failed payment attempts',refund:'money already returned to payer',wait:'refunds still pending',netpaid:'payments minus settled refunds',open:'unsettled receivables',usage:'overall mobile data consumed in MB',quota:'total included MB granted',used:'MB consumed from allowance',free:'remaining unused included MB',bill:'total billed expense including taxes',per:'bill divided by distinct employees',avg:'bill divided by distinct accounts',out:'extra fees beyond the plan',tax:'total tax amount',net:'billed amount before tax'};
const fields={measure:[...ids,'unknown'],operation:['value','difference','explain','top_person','top_team','clarify'],month:[...identity.months,'unknown']};
const schema={type:'object',properties:Object.fromEntries(Object.entries(fields).map(([k,values])=>[k,{type:'string',enum:values}])),required:Object.keys(fields),additionalProperties:false};
const system=[
'You are the semantic planner for a read-only enterprise telecom account. Interpret the English request. Return a structured plan only. No examples, figures or SQL.',
'The snapshot is '+identity.asOf.slice(0,10)+'. Resolve calendar references to YYYY-MM. For changes select the later month. Default to the current month if no date is given.',
'Use value for one amount, difference for a change since the previous month, explain for a request for causes of a bill change, top_person or top_team for the name of the leader. Use clarify for unsupported or ambiguous requests. No new scope is permitted.',
'Available measures in the authorized catalog:',
ids.map(k=>k+' = '+(descriptions[k]||metrics[k].label)+' ['+metrics[k].unit+']').join('\n'),
'/no_think'
].join('\n');
const sha=x=>createHash('sha256').update(JSON.stringify(x)).digest('hex');
const base=name+'-'+order;
const log=fs.openSync(base+'.jsonl','wx');
fs.writeFileSync(base+'.config.json',JSON.stringify({model,order,system,schema,temperature:0,signature:sha([system,schema,questions]),questionHash:sha(questions)},null,2));
function validate(plan){
 if(!plan||Array.isArray(plan)||Object.keys(plan).length!==3||Object.entries(fields).some(([k,v])=>!v.includes(plan[k])))throw Error('Invalid model plan');
 const {measure:k,operation:op,month}=plan;
 if(k==='unknown'||month==='unknown'||op==='clarify')return null;
 if(op==='explain'&&k!=='bill'||k==='pct')return null;
 const periods=[month];
 if(op==='difference'||op==='explain'){
  const d=new Date(month+'-01T00:00:00Z');d.setUTCMonth(d.getUTCMonth()-1);
  const prev=d.toISOString().slice(0,7);
  if(!identity.months.includes(prev))return null;
  periods.push(prev);
 }
 const show=op==='explain'?['bill','base','out','disc','tax']:[k];
 const dim=op==='top_person'?'E':op==='top_team'?'D':'-';
 return {spec:{scope:'tenant',subject:identity.tenant,name:identity.org,tree:'ACCOUNT'},periods,operation:op==='difference'?'change':op,metrics:show,allKeys:closure(show),dim,limit:dim==='-'?0:1,asc:false,namesOnly:dim!=='-',order:['desc',k],cmp:false,tests:[]};
}
const store=await openStores();
try{
 for(const {question,id} of questions){
  const start=performance.now();const row={id,question,model};
  try{
   const response=await fetch(url,{method:'POST',redirect:'error',signal:AbortSignal.timeout(300000),headers:{'Content-Type':'application/json',...(process.env.ATLAS_PLANNER_KEY?{Authorization:'Bearer '+process.env.ATLAS_PLANNER_KEY}:{})},body:JSON.stringify({model,messages:[{role:'system',content:system},{role:'user',content:question+' /no_think'}],temperature:0,max_tokens:96,response_format:{type:'json_schema',json_schema:{name:'plan',strict:true,schema}}})});
   if(!response.ok)throw Error('HTTP '+response.status);
   const data=await response.json(),c=data.choices?.[0];
   row.modelMs=Math.round(performance.now()-start);row.usage=data.usage;row.returnedModel=data.model;
   if(c?.finish_reason!=='stop'||c.message?.tool_calls||c.message?.refusal)throw Error('Incomplete response');
   row.plan=JSON.parse(c.message.content);
   const p=validate(row.plan);
   if(p){
    const r=await answer(store,p);
    row.output=r.output;row.evidence=!!r.audit?.text;
    row.route=!row.evidence?null:r.audit.text.startsWith('MATCH')?'GRAPH':r.audit.text.includes('graph_snapshot')?'MIXED_SQL':'COLUMN_SQL';
   }else row.output={status:'CLARIFY',message:'Please clarify the requested measure or scope.'};
  }catch(e){row.output={status:'ERROR'};row.error=e.message.startsWith('HTTP')?e.message:e.name;}
  row.ms=Math.round(performance.now()-start);
  fs.writeSync(log,JSON.stringify(row)+'\n');console.log(id,row.plan||row.error,row.ms);
 }
}finally{fs.closeSync(log);await store.close()}

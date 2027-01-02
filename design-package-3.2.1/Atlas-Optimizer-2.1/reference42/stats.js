const dict=require('./src/dict.es5.js'),A=require('node:assert/strict');
function build(data){
 const {tenant,schema,asOf,history,cases}=data, entries=Object.create(null),seen=new Map(),hold=new Set(),rejects={};
 function drop(k){rejects[k]=(rejects[k]||0)+1;}
 const text=s=>typeof s==='string'&&s.trim().length>0;
 A([tenant,schema,asOf].every(text)&&Number.isFinite(Date.parse(asOf)));
 A(cases.length>0);
 function check(x){
  A([x.trace,x.term,x.kind,x.scene].every(text)&&['entity','attr'].includes(x.kind));
  A(x.kind==='entity'?!x.parent:text(x.parent));
 }
 cases.forEach(x=>{check(x);A(text(x.gold)&&Array.isArray(x.allowed)&&x.allowed.includes(x.gold));hold.add(x.trace);});
 for(const e of history){
  if(e.split!=='train'||e.confirmed!==true){drop('unconfirmed');continue;}
  check(e); A(!hold.has(e.trace),'train/test trace overlap');
  A(text(e.id)&&Array.isArray(e.rejected)&&e.rejected.every(text)&&!e.rejected.includes(e.id));
  const age=(Date.parse(asOf)-Date.parse(e.day))/86400000;
  if(!(age>=0&&age<=90)){drop('outsideWindow');continue;}
  const k=JSON.stringify([e.kind,e.term]),ctx=JSON.stringify([e.scene,e.parent||""]);
  const sid=JSON.stringify([e.trace,k,ctx,e.spanId||'']);
  if(seen.has(sid)){A.equal(seen.get(sid),e.id,'conflicting supervision');drop('duplicate');continue;}
  seen.set(sid,e.id);
  const rows=entries[k]||(entries[k]=[]);
  function update(id,col){
   let t=rows.find(x=>x.id===id);
   if(!t){t={id,pos:0,neg:0,scopes:Object.create(null)};rows.push(t);}
   const s=t.scopes[ctx]||(t.scopes[ctx]={pos:0,neg:0});s[col]++;t[col]++;
  }
  update(e.id,'pos');new Set(e.rejected).forEach(id=>update(id,'neg'));
 }
 const actions=[];
 for(const [k,rows] of Object.entries(entries)){
  entries[k]=rows.filter(r=>r.pos>0).sort((a,b)=>b.pos-a.pos);
  for(const r of rows)for(const [ctx,c] of Object.entries(r.scopes))
   actions.push({key:JSON.parse(k),id:r.id,context:JSON.parse(ctx),...c,action:c.neg?'CHECK_CONFLICT':c.pos<3?'RECALL_ONLY':'REVIEW_FOR_BOOST'});
 }
 return {shard:{tenant,schema,asOf,entries},rejects,actions};
}
function evaluate(data,shard){
 const records=data.cases.map(x=>{
  const r=dict.rank(shard,data,x), hist=dict.lookup(shard,x).map(y=>y.id).filter(y=>x.allowed.includes(y));
  return {trace:x.trace,kind:x.kind,gold:x.gold,base:(x.base||[]).filter(y=>x.allowed.includes(y)),history:hist,ranked:r.candidates.map(y=>y.id),suggested:r.suggested};
 });
 const metrics={};
 for(const kind of ['entity','attr','all']){
  const rows=records.filter(x=>x.kind===kind||kind==='all'),n=rows.length;if(!n)continue;
  const m=metrics[kind]={n};
  for(const channel of ['base','history','ranked']){
   const hit=rows.filter(x=>x[channel].includes(x.gold)).length,total=rows.reduce((v,x)=>v+x[channel].length,0);
   m[channel]={hit,total,recall:hit/n,precision:total?hit/total:null,top1:rows.filter(x=>x[channel][0]===x.gold).length/n,recall3:rows.filter(x=>x[channel].slice(0,3).includes(x.gold)).length/n};
  }
  const issued=rows.filter(x=>x.suggested),wrong=issued.filter(x=>x.suggested!==x.gold);
  m.suggestions={issued:issued.length,wrong:wrong.length,coverage:issued.length/n,precision:issued.length?1-wrong.length/issued.length:null};
 }
 return {metrics,records};
}
module.exports={build,evaluate};

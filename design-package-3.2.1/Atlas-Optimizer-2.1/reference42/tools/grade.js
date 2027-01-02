// Each input is a single trusted slice (tenant, condition semantics and snapshot).
const equal=require('node:util').isDeepStrictEqual;
const fields=['entities','attributes','edges','values'];
function compare(actual,expected){
 const a=new Set(actual),b=new Set(expected);
 if(!b.size)throw Error('empty requirement');
 const missing=[...b].filter(x=>!a.has(x)),hit=b.size-missing.length;
 const p=a.size?hit/a.size:0,r=hit/b.size;
 return {hit,required:b.size,returned:a.size,missing,precision:p,recall:r,f1:p+r?2*p*r/(p+r):0};
}
function grade(x){
 const {gold,pool,accepted,job,answer}=x;
 if(!gold?.alternatives?.length||!accepted?.length)throw Error('missing independent reference');
 const plans=gold.alternatives.filter(a=>accepted.includes(a.id)).map(a=>{
  const stats={},selected={};let covered=true,exact=true;
  for(const k of fields){
   const g=gold.common[k].concat(a[k]);
   stats[k]=compare(pool[k],g);selected[k]=compare(job?.graph?.[k]||[],g);
   if(stats[k].missing.length)covered=false;
   if(selected[k].missing.length||selected[k].returned!==selected[k].required)exact=false;
  }
  return {id:a.id,stats,covered,exact:exact&&job?.path===a.id};
 });
 if(plans.length!==new Set(accepted).size)throw Error('unknown gold plan');
 const covered=plans.some(p=>p.covered),semantic=plans.some(p=>p.exact&&p.covered)&&equal(job?.ir,gold.ir);
 const result=answer?.status==='COMPLETE'&&answer.grain===gold.ir.grain&&answer.scope==='本部门'&&equal(answer.period,gold.ir.createdDay)&&answer.count===gold.rows.length&&equal(answer.rows,gold.rows);
 return {plans,covered,semantic,result,complete:covered&&semantic&&result,wrong:answer?.status==='COMPLETE'&&!(covered&&semantic&&result)};
}
function batch(items){
 if(!Array.isArray(items)||!items.length)throw Error('empty evaluation');
 const cases=items.map(grade),count=k=>cases.filter(r=>r[k]).length;
 return {n:cases.length,coverage:count('covered')/cases.length,semantic:count('semantic')/cases.length,result:count('result')/cases.length,complete:count('complete')/cases.length,wrong:count('wrong'),cases};
}
module.exports={grade,batch};
if(require.main===module)console.log(JSON.stringify(batch(JSON.parse(require('fs').readFileSync(process.argv[2],'utf8'))),null,2));

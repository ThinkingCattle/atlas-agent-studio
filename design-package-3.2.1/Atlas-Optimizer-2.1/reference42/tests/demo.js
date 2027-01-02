const a=require('./optimizer.es5.js'),assert=require('node:assert/strict');
const contract={goal:'unpaid-orders',grain:'orderId',projection:'id,amount',logic:'approved AND unpaid AND amount > :CNY',timeRule:'as-of',metric:'unpaid.v1',role:'buyer',orderRule:'unordered',policy:'P1',schema:'S1'};
const history=[],cases=[];
const paths=['template.v1','graph.v3','apiMerge.v2'];
for(const state of ['current','archived']){
 const context={tenant:'demo',permission:'buyer.self',state,scale:'small',freshness:'snapshot',version:'bundle.1'};
 for(const path of paths.slice(0,state==='current'?3:2)) history.push({contract,context,trace:state+path,path,confirmed:true});
 for(let i=0;i<40;i++){
  const id=state+i,inputRef='q-'+id,snapshot='s1',gold=i%4?[{id,amount:i+100}]:[],runs={};
  paths.forEach((path,j)=>runs[path]={path,inputRef,snapshot,eligible:true,authorized:true,status:'COMPLETE',full:true,rows:gold.slice(),ms:(state==='current'?[50,53,90]:[100,51,65])[j]+i%4});
  cases.push({contract,context,id,inputRef,snapshot,gold,reviewed:true,ordered:false,runs});
 }
}
const family=a.discover(history)[0],results={};
function check(name,d,edit=()=>{}){
 const data=JSON.parse(JSON.stringify(cases));edit(data);
 const r=a.evaluate(family,data,30,0.10);
 assert.equal(r.decision,d);results[name]=r;return r;
}
assert.equal(check('near','UNIFY_CANDIDATE').primary,'graph.v3');
check('different','SPLIT',d=>d.slice(0,40).forEach(c=>c.runs[paths[1]].ms+=40));
check('missing','MORE_REPLAY',d=>delete d[0].runs[paths[2]]);
check('snapshot','MORE_REPLAY',d=>d[0].runs[paths[1]].snapshot='old');
check('wrongSameCount','SPLIT',d=>d[1].runs[paths[1]].rows=[{id:'other',amount:101}]);
check('blocked','SPLIT',d=>d[1].runs[paths[1]].eligible=false);
check('allBad','REVIEW',d=>paths.forEach(p=>d[0].runs[p].full=false));
check('small','MORE_REPLAY',d=>d.splice(0,20));
assert.equal(a.discover([...history,{...history[0],contract:{...contract,grain:'supplierId'}}]).length,2);
assert.equal(a.discover([...history,history[0]])[0].segments[0].traces[paths[0]],1);
console.log(JSON.stringify({fixture:true,discovery:family,results},null,2));

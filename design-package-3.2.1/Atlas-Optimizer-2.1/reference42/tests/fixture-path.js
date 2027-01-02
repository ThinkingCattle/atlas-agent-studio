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
console.log(JSON.stringify({history,cases,minCases:30,tolerance:.1},null,2));

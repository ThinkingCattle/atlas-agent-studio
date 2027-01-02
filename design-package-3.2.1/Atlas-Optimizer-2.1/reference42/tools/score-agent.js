// Scores FINAL action labels from an external recording, not free text quality.
const fs=require('node:fs'),gold=require('../fixtures/agent-eval.json');
function score(rows){
 if(!Array.isArray(rows)||rows.length!==gold.length||new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('need one prediction per id');
 const result=gold.map(g=>{
  const p=rows.find(x=>x.id===g.id);
  if(!p||!Array.isArray(p.goals))throw Error('missing '+g.id);
  const action=p.action===g.action,goals=JSON.stringify([...p.goals].sort())===JSON.stringify([...g.goals].sort());
  return {id:g.id,action,goals,ok:action&&goals};
 });
 return {correct:result.filter(x=>x.ok).length,total:result.length,result};
}
module.exports=score;
if(require.main===module){
 if(process.argv[2]==='--blind')console.log(JSON.stringify(gold.map(({id,q})=>({id,q})),null,2));
 else console.log(JSON.stringify(score(JSON.parse(fs.readFileSync(process.argv[2],'utf8'))),null,2));
}

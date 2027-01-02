// Only sanitized, reviewed, single-scope traces. No policy writes.
module.exports=function mine(events){
 const groups=new Map(),ideas=[];
 for(const e of events){
  if(e.split!=='train'||e.confirmed!==true||![e.trace,e.phrase,e.topic,e.concept,e.grain,e.scope,e.schema].every(x=>typeof x==='string'&&x.trim()))continue;
  const phrase=e.phrase.trim().replace(/^(请问|请帮我|帮我)/,'').replace(/[。?？]$/,'');
  if(!phrase||phrase.length>60||/[0-9@]/.test(phrase))continue;
  const key=JSON.stringify([e.scope,e.schema,phrase]),target=JSON.stringify([e.topic,e.concept,e.grain]);
  const g=groups.get(key)||new Map(),ids=g.get(target)||new Set();
  ids.add(e.trace);g.set(target,ids);groups.set(key,g);
 }
 for(const [key,g] of groups){
  const [scope,schema,phrase]=JSON.parse(key),targets=[...g].map(([k,s])=>({target:JSON.parse(k),support:s.size}));
  ideas.push({scope,schema,phrase,targets,action:g.size>1?'CHECK_CONFLICT':targets[0].support>=3?'REVIEW_ALIAS':'COLLECT'});
 }
 return ideas;
};

// Offline summary of audited opportunities only. Each event describes one model call.
module.exports=function audit(events){
 const groups=new Map(),seen=new Set();
 for(const e of events){
  if(!e.task||!e.trace||!e.call||!e.operation||!e.version||e.confirmed!==true)continue;
  if(!['PERIOD','UNIT','AGGREGATE','FORMULA','TEMPLATE'].includes(e.operation))continue;
  const id=JSON.stringify([e.trace,e.call]); if(seen.has(id))continue;seen.add(id);
  const key=JSON.stringify([e.task,e.operation,e.version]);
  const g=groups.get(key)||{task:e.task,operation:e.operation,version:e.version,count:0,matched:0,distinct:new Set(),observedTokens:0,netMs:0};
  g.count++;g.distinct.add(e.trace);
  if(e.localMatchesGold===true&&[e.modelMs,e.localMs,e.tokens].every(x=>Number.isFinite(x)&&x>=0)){
    g.matched++;g.observedTokens+=e.tokens;g.netMs+=e.modelMs-e.localMs;
  }
  groups.set(key,g);
 }
 return [...groups.values()].map(g=>({...g,distinct:g.distinct.size,action:g.count!==g.matched?'CHECK_GAP':g.distinct.size>=3&&g.netMs>0?'REPLAY_CANDIDATE':'COLLECT'}));
};

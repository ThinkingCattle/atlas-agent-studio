/* Consume ONE trusted tenant/schema shard. Input terms are normalized span keys. */
var HistoryDict=(function(){
  "use strict";
  function lookup(shard,span){
    return shard.entries[JSON.stringify([span.kind,span.term]) ]||[];
  }
  function rank(shard,ctx,span){
    if(shard.tenant!==ctx.tenant||shard.schema!==ctx.schema)throw Error("SHARD_MISMATCH");
    var raw=lookup(shard,span),allowed=span.allowed,seen=Object.create(null),out=[];
    if(!Array.isArray(allowed))throw Error("ALLOWLIST_REQUIRED");
    function add(id,base){
      if(allowed.indexOf(id)<0||seen[id])return;
      seen[id]=true;
      var e=null;
      raw.forEach(function(x){if(x.id===id)e=x;});
      var a=e&&e.scopes[JSON.stringify([span.scene,span.parent||""])], score=base;
      if(e)score+=Math.min(0.15,e.pos/(e.pos+e.neg+5)*0.15);
      if(a)score+=0.5*(a.pos-a.neg)/(a.pos+a.neg+3);
      out.push({id:id,score:score,scoped:a||null});
    }
    (span.base||[]).forEach(function(id,i){add(id,0.25/(i+1));});
    raw.forEach(function(x){add(x.id,0);});
    out.sort(function(a,b){return b.score-a.score||(a.id<b.id?-1:1);});
    var top=out[0],s=top&&top.scoped,margin=top?top.score-(out[1]?out[1].score:0):0;
    var suggested=s&&s.pos>=3&&s.neg===0&&margin>=0.15?top.id:null;
    return {candidates:out,margin:margin,suggested:suggested,requiresVerification:true};
  }
  return {rank:rank,lookup:lookup};
}());
if(typeof module!=="undefined"&&module.exports)module.exports=HistoryDict;

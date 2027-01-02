// Model supplies goals, not a database command. Host provides the immutable original.
var AgentGuard=(function(){
 "use strict";
 function exact(x,k){return x&&typeof x==="object"&&!Array.isArray(x)&&Object.keys(x).sort().join(",")===k;}
 function reject(reason){return {status:"REVIEW",reason:reason};}
 function clean(s){return s.trim().replace(/^(请问|请帮我|帮我)/,"").replace(/^(本部门|我们部门)/,"").replace(/[?？。]$/,"");}
 function verify(args,original,offers,models){
  if(!exact(args,"goals,mode,query")||args.query!==original||typeof original!=="string"||!original.trim()||original.length>1500)return reject("INPUT");
  var goals=args.goals,i,g,at=0,seen=Object.create(null),approved=[],card,match,term,separator;
  if(!Array.isArray(goals)||goals.length<1||goals.length>3||args.mode!==(goals.length===1?"single":"separate"))return reject("PLAN");
  for(i=0;i<goals.length;i++){
   g=goals[i];
   if(!exact(g,"cap,quote")||typeof g.cap!=="string"||typeof g.quote!=="string"||!g.quote.trim()||seen[g.cap])return reject("GOAL");
   if(i>0){
    separator=/^(?:，同时|；|;|，另外)/.exec(original.slice(at));
    if(!separator)return reject("NOT_INDEPENDENT");
    at+=separator[0].length;
   }
   if(original.slice(at,at+g.quote.length)!==g.quote)return reject("QUOTE");
   at+=g.quote.length;
   term=clean(g.quote);
   match=offers.filter(function(x){
    var m=models.models.filter(function(y){return y.id===x.model;})[0];
    return x.aliases.indexOf(term)>=0||term===x.canonical||(m&&m.patterns.length===1&&m.patterns[0].indexOf(term)>=0);
   });
   if(match.length!==1||match[0].id!==g.cap)return reject("UNVERIFIED_MAPPING");
   card=match[0];seen[g.cap]=true;
   approved.push({cap:card.id,canonical:card.canonical});
  }
  return at===original.length?{status:"VERIFIED",items:approved}:reject("RESIDUAL");
 }
 return {verify:verify};
}());

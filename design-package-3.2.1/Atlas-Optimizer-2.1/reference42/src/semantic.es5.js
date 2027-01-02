var Atlas40=(function(base,D){
 "use strict";
 function own(o,k){return o&&Object.prototype.hasOwnProperty.call(o,k);}
 function guard(v,k){if(!v)throw Error(k);}
 function stop(s,k){return {status:s,reason:k};}
 function key(c){return JSON.stringify([c.tenant,c.department,c.subject,c.ticket,c.scopeVersion,c.schema,c.task,c.revision,c.anchorMs,c.today,c.timezone]);}
 function ok(c){return c&&c.read===true&&c.deptRead===true&&c.tenant&&c.department&&c.subject&&c.task&&c.ticket&&c.scopeVersion&&c.today&&c.currency==="CNY"&&c.calendar==="natural"&&typeof c.anchorMs==="number";}
 function clean(q){return q.trim().replace(/^(请帮我|请问|帮我|请)/,"").replace(/^(查询|统计|看看)/,"").replace(/^(我们部门|本部门)/,"").replace(/[？?。]$/,"");}
 function matches(s,pattern){
  var positions=[0];
  pattern.forEach(function(tokens){
   var next=[];
   positions.forEach(function(pos){tokens.forEach(function(t){
    if(s.slice(pos,pos+t.length)===t&&next.indexOf(pos+t.length)<0)next.push(pos+t.length);
   });});positions=next;
  });return positions.indexOf(s.length)>=0;
 }
 function start(q,c,m){
  if(!c||c.read!==true)return stop("DENY","SCOPE");
  if(typeof q!=="string"||!q.trim()||q.length>1500)return stop("REVIEW","INPUT");
  if(/删除|修改|取消|新增|更新数据/.test(q))return stop("DENY","READ_ONLY");
  try{
   var s=clean(q),hits=m.models.filter(function(x){return matches(s,x.patterns);});
   if(!hits.length)return {status:"BASE"};
   if(!ok(c))return stop("DENY","DEPARTMENT");
   if(hits.length!==1)return stop("CLARIFY","问题匹配多个业务口径，请明确指标。");
   var a=hits[0],concept=a.concept;
   if(a.ask)return {status:"CLARIFY",route:"L5",reason:a.ask};
   guard(m.scope==="department"&&m.schema===c.schema&&m.version==="sem.demo.1","MODEL_VERSION");
   var order=[],seen=Object.create(null),jobs=[],ranges=null;
   if(concept==="costDelta"){
    var cur=D.period(c.today,"上月");ranges=[D.period(cur.start,"上月"),cur];
   }
   function visit(id){
    guard(own(m.concepts,id),"UNMAPPED");
    guard(seen[id]!==1,"CYCLE");if(seen[id]===2)return;
    seen[id]=1;var n=m.concepts[id];
    if(n.needs)n.needs.forEach(visit);
    else{
     guard(own(m.bindings,n.source),"NO_BINDING");
     var b=m.bindings[n.source];
     jobs.push({id:c.ticket+"."+id,scope:key(c),leaf:id,cap:b.cap,entity:b.entity,fields:b.fields,filter:b.filter,grain:b.grain,tenant:c.tenant,department:c.department,ranges:ranges,asOf:c.anchorMs,version:m.version});
    }
    seen[id]=2;order.push(id);
   }
   visit(concept);
   var root=m.concepts[concept],signature=jobs.map(function(j){return j.leaf+"="+j.cap;}).join("|");
   guard((concept==="costDelta"&&root.formula==="COMPONENT_DELTA"&&signature==="goods=goods.v1|freight=freight.v1")||
    ((concept==="openBalance"&&root.formula==="SUM_OPEN"||concept==="openCount"&&root.formula==="COUNT_OPEN")&&signature==="payable=approved.v1|netPaid=netPayments.v1"),"CONTRACT");
   return {status:"READ",scope:key(c),version:m.version,route:a.route,model:a.id,question:a.question,topic:a.topic,concept:concept,grain:root.grain,formula:root.formula,order:order,jobs:jobs,ranges:ranges,claim:/上涨|增加/.test(s)?"UP":/下降/.test(s)?"DOWN":null};
  }catch(e){return stop("REVIEW",e.message);}
 }
 function finish(p,c,receipts,now){
  if(!ok(c))return stop("DENY","SCOPE");
  try{
   guard(p.status==="READ"&&p.scope===key(c)&&p.version==="sem.demo.1"&&typeof now==="number"&&now>=c.anchorMs&&now-c.anchorMs<300000,"STALE");
   guard(Array.isArray(receipts)&&receipts.length===p.jobs.length,"INCOMPLETE");
   var data=Object.create(null),snap=receipts[0].snapshot;
   p.jobs.forEach(function(j){
    var rs=receipts.filter(function(x){return x.id===j.id;}),r=rs[0],ids=Object.create(null);
    guard(rs.length===1&&r.success===true&&r.full===true&&r.scope===key(c)&&r.cap===j.cap&&r.grain===j.grain&&r.version===p.version&&r.unit==="CNY_FEN"&&r.asOf===c.anchorMs&&typeof r.expires==="number"&&r.expires>now&&typeof snap==="string"&&snap&&r.snapshot===snap&&Array.isArray(r.rows)&&r.rows.length<=100,"RECEIPT");
    r.rows.forEach(function(row){
     guard(typeof row.id==="string"&&row.id&&!ids[row.id]&&Object.keys(row).sort().join(",")===j.fields.slice().sort().join(","),"GRAIN");ids[row.id]=1;
    });data[j.leaf]=r.rows;
   });
   var out={status:"COMPLETE",scope:"本部门",asOf:c.anchorMs,metric:p.concept,route:p.route};
   if(p.concept==="costDelta"){
    var b=[0,0],g=[0,0],f=[0,0];
    function sum(rows,z){rows.forEach(function(x){
     var i=x.day>=p.ranges[1].start?1:0,t=p.ranges[i];
     guard(typeof x.day==="string"&&D.period(x.day,"今天").start===x.day&&x.day>=t.start&&x.day<t.endExclusive,"PERIOD");
     D.fixed(x.fen);z[i]+=x.fen;D.fixed(z[i]);
    });}
    sum(data.goods,g);sum(data.freight,f);
    b[0]=g[0]+f[0];b[1]=g[1]+f[1];
    out.currency="CNY";out.periods=p.ranges;out.previous=D.fixed(b[0]);out.current=D.fixed(b[1]);out.delta=D.fixed(b[1]-b[0]);
    out.components={goods:D.fixed(g[1]-g[0]),freight:D.fixed(f[1]-f[0])};
    out.direction=b[1]>b[0]?"UP":b[1]<b[0]?"DOWN":"FLAT";out.premise=p.claim===null?null:p.claim===out.direction;
    out.interpretation="仅按货款和运费拆解金额变化，不能据此断定业务原因。";return out;
   }
   var bills=Object.create(null),paid=Object.create(null),total=0,n=0;
   data.payable.forEach(function(x){D.fixed(x.payableFen);guard(x.payableFen>=0,"NEGATIVE_DUE");bills[x.id]=x.payableFen;paid[x.id]=0;});
   data.netPaid.forEach(function(x){
    guard(typeof x.settlementId==="string"&&own(bills,x.settlementId),"UNMATCHED_PAYMENT");
    D.fixed(x.signedFen);paid[x.settlementId]+=x.signedFen;D.fixed(paid[x.settlementId]);
   });
   Object.keys(bills).forEach(function(id){
    var v=bills[id]-paid[id];guard(paid[id]>=0&&v>=0,"ADJUSTMENT");if(v>0)n++;total+=v;D.fixed(total);
   });
   if(p.concept==="openCount")out.count=n;else {out.currency="CNY";out.amount=D.fixed(total);}
   return out;
  }catch(e){return stop("REVIEW",e.message);}
 }
 function run(q,c,h,shard,r,m){
  var p=start(q,c,m);
  if(p.status==="BASE")return base.run(q,c,h,shard,r);
  if(p.status!=="READ")return p;
  try{
   if(!p.jobs.every(function(j){return h.permit(c,j)===true;}))return stop("DENY","CAPABILITY");
   if(!p.jobs.every(function(j){return h.preflightJob(c,j)===true;}))return stop("REVIEW","PREFLIGHT");
   return finish(p,c,p.jobs.map(function(j){return h.execute(c,j);}),h.now());
  }catch(e){return stop("FAILED","HOST");}
 }
 return {start:start,finish:finish,run:run};
}(Atlas32,Deterministic));

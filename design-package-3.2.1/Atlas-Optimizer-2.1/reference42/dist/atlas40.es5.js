/* ES5 reference. Host callbacks are private. No user-supplied IR or Cypher. */
var Atlas3 = (function () {
    "use strict";
    function result(status, route, reason) {
        return {status:status, route:route, reason:reason};
    }
    function plan(q) {
        var m, ir = {schema:"po.v1", grain:"orderId", filters:[], relation:null, output:"orders"};
        function eq(k,v) {ir.filters.push([k,"EQ",v]);}
        if (q==="查询我的待审批订单") {
            eq("approver","SELF"); eq("approval","PENDING");
            return {route:"L1", template:"myPending.v1", ir:ir};
        }
        m=/^查询(我的待审批|已审批)(且未付款)?(?:且金额超过([1-9][0-9]{0,7})(万)?元)?的?采购订单(并返回供应商名称)?$/.exec(q);
        if(m) {
            if(m[1]==="我的待审批") {eq("approver","SELF");eq("approval","PENDING");}
            else {eq("approval","APPROVED");}
            if(m[2]) {eq("payment","UNPAID");}
            if(m[3]) {ir.filters.push(["amount","GT",Number(m[3])*(m[4]?10000:1)]);}
            if(m[5]) {ir.relation="order_supplier";ir.output="ordersWithSupplier";}
            return {route:"L2",ir:ir};
        }
        if(q==="按供应商统计已审批采购订单金额") {
            eq("approval","APPROVED");ir.relation="order_supplier";
            ir.output="sumCny";ir.grain="supplierId";
            return {route:"L3",metric:"approvedCny.v1",ir:ir};
        }
        if(q==="查询已审批且有逾期记录的采购订单") {
            eq("approval","APPROVED");ir.output="orderIds";
            return {route:"L4",ir:ir,other:"overdueOrderIds.v1",merge:"INTERSECT_DISTINCT_orderId"};
        }
        if(q==="查询有问题的订单")return result("CLARIFY","L5","请指定问题类型，例如付款逾期或交付逾期。");
        return result("REVIEW","L5","UNSUPPORTED_EXPRESSION");
    }
    function compile(ir,c) {
        var match="MATCH (o:PurchaseOrder)", w=["o.tenantId = $tenant"], p={tenant:c.tenant,cap:101};
        var fields={approval:"approvalStatus",payment:"paymentStatus",approver:"approverId",amount:"amountCny"};
        var ret="o.id AS orderId, o.amountCny AS amountCny ORDER BY orderId";
        if(ir.relation==="order_supplier"){
            match+="-[:BELONGS_TO]->(s:Supplier)";w.push("s.tenantId = $tenant");
        }
        ir.filters.forEach(function(f,i){
            var key="v"+i;
            if(!Object.prototype.hasOwnProperty.call(fields,f[0])||f[1]!== (f[0]==="amount"?"GT":"EQ"))throw Error("FILTER");
            w.push("o."+fields[f[0]]+(f[1]==="GT"?" > $":" = $")+key);
            p[key]=f[0]==="approver"?c.subject:f[2];
        });
        if(ir.output==="ordersWithSupplier")ret="o.id AS orderId, o.amountCny AS amountCny, s.name AS supplierName ORDER BY orderId";
        if(ir.output==="sumCny")ret="s.id AS supplierId, sum(o.amountCny) AS sumCny ORDER BY supplierId";
        if(ir.output==="orderIds")ret="DISTINCT o.id AS orderId ORDER BY orderId";
        return {text:match+" WHERE "+w.join(" AND ")+" RETURN "+ret+" LIMIT $cap",params:p};
    }
    function valid(rows,kind){
        var seen=Object.create(null),id=kind==="sumCny"?"supplierId":"orderId";
        var keys={orders:"amountCny,orderId",ordersWithSupplier:"amountCny,orderId,supplierName",orderIds:"orderId",sumCny:"sumCny,supplierId"};
        return Array.isArray(rows)&&rows.length<=100&&rows.every(function(x){
            if(!x||Object.keys(x).sort().join(",")!==keys[kind]||typeof x[id]!=="string"||!x[id]||seen[x[id]])return false;
            seen[x[id]]=true;
            return Object.keys(x).every(function(k){
                return k==="amountCny"||k==="sumCny"?typeof x[k]==="number"&&isFinite(x[k]):typeof x[k]==="string";
            });
        });
    }
    function run(query,c,host) {
        var t,cmd,rows,other,ids,route="ENTRY";
        if(!c||c.read!==true||!c.tenant||!c.subject||!c.ticket)return result("DENY",route,"SCOPE");
        if(typeof query!=="string"||query.length>1500)return result("REVIEW",route,"INPUT");
        if(/删除|修改|取消|新增/.test(query))return result("DENY",route,"READ_ONLY");
        t=plan(query.trim());if(t.status)return t;
        route=t.route;
        function checked(cap,request,kind) {
            var r;
            if(host.allow(c,cap,t.ir)!==true)throw Error("DENY");
            r=host.read(c,cap,request);
            if(!r||r.ticket!==c.ticket||r.cap!==cap||r.complete!==true||r.tenant!==c.tenant||!valid(r.rows,kind))throw Error("RECEIPT");
            return r.rows;
        }
        try{
            cmd=compile(t.ir,c);
            if(host.preflight(c,t,cmd)!==true)return result("REVIEW",route,"PREFLIGHT");
            rows=checked("graph.po.v1",cmd,t.ir.output);
            if(t.other){
                other=checked(t.other,{tenant:c.tenant},"orderIds");
                ids=Object.create(null);other.forEach(function(r){ids[r.orderId]=true;});
                rows=rows.filter(function(r){return ids[r.orderId]===true;});
            }
            return {status:"COMPLETE",route:route,grain:t.ir.grain,count:rows.length,rows:rows};
        } catch(e){
            if(e.message==="DENY")return result("DENY",route,"CAPABILITY");
            return result(e.message==="RECEIPT"?"REVIEW":"FAILED",route,e.message==="RECEIPT"?"RECEIPT":"HOST_ERROR");
        }
    }
    return {run:run};
}());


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


var Deterministic=(function(){
 "use strict";
 function requireOk(ok,msg){if(!ok)throw Error(msg);}
 function pad(x){return (x<10?"0":"")+x;}
 function date(y,m,d){return new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);}
 function parts(s){
  requireOk(typeof s==="string"&&/^[1-9]\d{3}-\d\d-\d\d$/.test(s),"DATE");
  var p=s.split("-").map(Number);p[1]--;
  requireOk(date(p[0],p[1],p[2])===s,"DATE");return p;
 }
 function period(today,name){
  var p=parts(today),y=p[0],m=p[1],d=p[2],q=Math.floor(m/3)*3,
      w=(new Date(Date.UTC(y,m,d)).getUTCDay()+6)%7,a,b;
  if(name==="今天"||name==="昨天"||name==="最近7天"){
   a=date(y,m,d-(name==="昨天"?1:name==="最近7天"?6:0));b=date(y,m,d+(name==="昨天"?0:1));
  }else if(name==="本周"||name==="上周"){
   d-=w+(name==="上周"?7:0);a=date(y,m,d);b=date(y,m,d+7);
  }else if(name==="本月"||name==="上个月"||name==="上月"){
   if(name!=="本月")m--;a=date(y,m,1);b=date(y,m+1,1);
  }else if(name==="本季度"||name==="上季度"){
   if(name==="上季度")q-=3;a=date(y,q,1);b=date(y,q+3,1);
  }else if(name==="今年"||name==="去年"){
   if(name==="去年")y--;a=date(y,0,1);b=date(y+1,0,1);
  }else throw Error("PERIOD");
  return {start:a,endExclusive:b};
 }
 function peer(r){
  function back(s){var p=parts(s);requireOk(p[2]===1,"FULL_MONTHS_ONLY");return date(p[0]-1,p[1],1);}
  return {start:back(r.start),endExclusive:back(r.endExclusive)};
 }
 function previousWorkday(s,calendar){
  var p=parts(s),i,x;
  for(i=1;i<=31;i++){
   x=date(p[0],p[1],p[2]-i);
   requireOk(calendar&&(calendar[x]===true||calendar[x]===false),"CALENDAR_GAP");
   if(calendar[x])return x;
  }throw Error("CALENDAR_LIMIT");
 }
 // Max 899,999,999,999 cents per operand. x10000 and rounding remain exact.
 function amount(text){
  var m=typeof text==="string"&&/^(0|[1-9]\d{0,10})(?:\.(\d+))?(亿|万)?元?$/.exec(text);
  requireOk(m,"AMOUNT");
  var n=m[3]==="亿"?10:m[3]==="万"?6:2,f=m[2]||"";
  requireOk(f.length<=n,"PRECISION");
  var value=Number(m[1]+(f+"0000000000").slice(0,n));
  return check(value);
 }
 function check(x){requireOk(typeof x==="number"&&Math.floor(x)===x&&Math.abs(x)<900000000000,"RANGE");return x;}
 function fixed(x){var n=Math.abs(check(x));return (x<0?"-":"")+Math.floor(n/100)+"."+pad(n%100);}
 function round(n,d){
  var a=Math.abs(n),r=a%d;
  return (n<0?-1:1)*((a-r)/d+(r*2>=d?1:0));
 }
 function calc(op,values){
  requireOk(Array.isArray(values)&&values.length>0&&values.length<=1000,"INPUT");
  var a=values.map(check),v,unit="CNY";
  if(op==="SUM"||op==="AVG") {
   v=a.reduce(function(x,y){return check(x+y);},0);if(op==="AVG")v=round(v,a.length);
  }else{
   requireOk(a.length===2,"ARITY");
   if(op==="SUB")v=check(a[0]-a[1]);
   else{
    requireOk(op==="RATIO"||op==="GROWTH_RATE","FORMULA");
    requireOk(a[1]>0,"NONPOSITIVE_BASE");
    unit="PERCENT";v=round(check(op==="RATIO"?a[0]:a[0]-a[1])*10000,a[1]);
   }
  }
  return {unit:unit,value:fixed(v)};
 }
 return {period:period,peer:peer,previousWorkday:previousWorkday,amount:amount,fixed:fixed,calc:calc};
}());


/* Keep plan and receipts in trusted workflow storage. Never accept either from the Agent. */
var Atlas32=(function(D,L,old){
 "use strict";
 function stop(status,reason){return {status:status,reason:reason};}
 function assert(x,message){if(!x)throw Error(message);}
 function context(c){return JSON.stringify([c.tenant,c.subject,c.department,c.task,c.revision,c.ticket,c.scopeVersion,c.schema,c.timezone,c.today,c.anchorMs,c.rule]);}
 function authorized(c){return c&&c.read===true&&c.deptRead===true&&c.department&&c.tenant&&c.subject&&c.ticket&&c.scopeVersion&&c.task&&c.today&&c.schema==="po.v1"&&c.calendar==="natural"&&c.currency==="CNY"&&c.rule==="approved-cny.v1";}
 function start(query,c,shard,r){
  if(!authorized(c))return stop("DENY","SCOPE");
  if(typeof query!=="string"||query.length>1500)return stop("REVIEW","INPUT");
  if(/删除|新增|修改|取消/.test(query))return stop("DENY","READ_ONLY");
  var m=/^统计(我们部门|本部门)(上个月|上月|上季度|去年)已审批且未付款且(总额|金额)(超过|不低于)([0-9.]+[万亿]?元)的(采购单|采购订单)总额(及同比增长率)?$/.exec(query.trim());
  if(!m)return stop("REVIEW","UNSUPPORTED_OR_RESIDUAL");
  try{
   assert(r.role==="department"&&r.metric==="approvedUnpaidTotal"&&r.source==="PurchaseOrder"&&r.dateStorage==="LOCAL_ISO_DAY"&&r.scale===2&&r.rounding==="HALF_UP"&&r.nonPositiveBase==="REVIEW"&&r.id===c.rule&&r.schema===c.schema&&r.timeField==="createdDay"&&r.currency===c.currency&&r.calendar===c.calendar&&r.capability==="dept.po.sum.v1"&&r.formula==="GROWTH_RATE"&&r.maxRows===100&&r.grain==="orderId","REGISTRY");
   var evidence=[],range=D.period(c.today,m[2]),minimum=D.amount(m[5]),cmp=m[4]==="超过"?">":">=";
   function bind(term,kind,parent,allowed,id){
    var out=L.rank(shard,c,{kind:kind,term:term,scene:"采购",parent:parent,allowed:allowed});
    evidence.push({term:term,suggestion:out.suggested});return out.suggested===id;
   }
   if(m[6]==="采购单"&&!bind(m[6],"entity","",["PO","PR"],"PO"))return stop("CLARIFY","ENTITY");
   if(m[3]==="总额"&&!bind(m[3],"attr","PO",["PO.amount","PO.paid"],"PO.amount"))return stop("CLARIFY","ATTRIBUTE");
   var ranges=m[7]?[range,D.peer(range)]:[range];
   var jobs=ranges.map(function(x,i){
    return {id:c.ticket+"."+i,cap:r.capability,scope:context(c),range:x,
      text:"MATCH (o:PurchaseOrder) WHERE o.tenantId = $tenant AND o.departmentId = $dept AND o.createdDay >= $from AND o.createdDay < $until AND o.approvalStatus = $approval AND o.paymentStatus = $payment AND o.amountFen "+cmp+" $minimum RETURN o.id AS orderId, o.amountFen AS fen ORDER BY orderId LIMIT $limit",
      params:{tenant:c.tenant,dept:c.department,from:x.start,until:x.endExclusive,approval:"APPROVED",payment:"UNPAID",minimum:minimum,limit:r.maxRows+1}};
   });
   return {status:"READ",route:"L1",scope:context(c),jobs:jobs,formula:m[7]?r.formula:"SUM",evidence:evidence};
  }catch(e){return stop("REVIEW",e.message);}
 }
 function finish(plan,c,receipts,now,external){
  if(!authorized(c))return stop("DENY","SCOPE");
  try{
   assert(plan.status==="READ"&&context(c)===plan.scope&&typeof now==="number"&&isFinite(now)&&now>=c.anchorMs&&now-c.anchorMs<300000,"CONTEXT");
   assert(Array.isArray(receipts)&&receipts.length===plan.jobs.length,"INCOMPLETE");
   var snapshot=receipts[0].snapshot;
   var totals=plan.jobs.map(function(job){
    var matches=receipts.filter(function(a){return a.id===job.id;}),a=matches[0];
    assert(matches.length===1&&a.scope===plan.scope&&a.cap===job.cap&&a.full===true&&a.success===true&&a.snapshot===snapshot&&typeof snapshot==="string"&&snapshot.length>0&&typeof a.expires==="number"&&a.expires>now&&a.unit==="FEN"&&Array.isArray(a.rows)&&a.rows.length<=100,"RECEIPT");
    var seen=Object.create(null);
    return a.rows.reduce(function(total,row){
     assert(typeof row.orderId==="string"&&row.orderId&&!seen[row.orderId]&&Object.keys(row).length===2,"GRAIN");
     seen[row.orderId]=true;
     assert(typeof row.fen==="number"&&row.fen>=job.params.minimum&&(!/amountFen > /.test(job.text)||row.fen>job.params.minimum),"AMOUNT");
     D.fixed(row.fen);D.fixed(total+row.fen);return total+row.fen;
    },0);
   });
   var output={status:"COMPLETE",route:plan.route,metric:c.rule,timezone:c.timezone,period:plan.jobs[0].range,amount:D.fixed(totals[0]),currency:"CNY"};
   if(plan.formula==="GROWTH_RATE"){
    output.priorPeriod=plan.jobs[1].range;output.priorAmount=D.fixed(totals[1]);
    var value=D.calc(plan.formula,totals);
    if(external){
     var verify=external({operation:plan.formula,values:totals.map(D.fixed)});
     assert(verify&&verify.unit===value.unit&&verify.value===value.value,"CALC_MISMATCH");
    }
    output.growthPercent=value.value;
   }
   return output;
  }catch(e){return stop("REVIEW",e.message);}
 }
 function run(q,c,host,shard,registry){
  if(!c||c.read!==true)return stop("DENY","SCOPE");
  if(typeof q!=="string")return stop("REVIEW","INPUT");
  if(!/^统计/.test(q.trim()))return old.run(q,c,host);
  var p=start(q,c,shard,registry);
  if(p.status!=="READ")return p;
  try{
   if(!p.jobs.every(function(j){return host.permit(c,j)===true;}))return stop("DENY","CAPABILITY");
   if(!p.jobs.every(function(j){return host.preflightJob(c,j)===true;}))return stop("REVIEW","PREFLIGHT");
   return finish(p,c,p.jobs.map(function(j){return host.execute(c,j);}),host.now(),host.calculate);
  }catch(e){return stop("FAILED","HOST");}
 }
 return {start:start,finish:finish,run:run};
}(Deterministic,HistoryDict,Atlas3));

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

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

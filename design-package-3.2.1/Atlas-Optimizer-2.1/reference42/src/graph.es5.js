/* Atlas 4.1. Bounded read grammar. Only a trusted host may provide catalog, evidence, jobs or receipts. */
var Atlas41=(function(base,D){
 "use strict";
 function stop(status,reason){return {status:status,reason:reason};}
 function check(v,why){if(!v)throw Error(why);}
 function valid(c){return c&&c.read===true&&c.deptRead===true&&c.tenant&&c.department&&c.subject&&c.ticket&&c.task&&c.scopeVersion&&c.schema==="po.v1"&&c.currency==="CNY"&&c.calendar==="natural"&&c.timezone&&c.today&&typeof c.anchorMs==="number";}
 function scope(c){return JSON.stringify([c.tenant,c.subject,c.department,c.ticket,c.task,c.revision,c.schema,c.scopeVersion,c.timezone,c.today,c.anchorMs]);}
 function parse(q,c,cfg){
  if(!c||c.read!==true)return stop("DENY","AUTH");
  if(typeof q!=="string"||!q.trim()||q.length>1500)return stop("REVIEW","INPUT");
  if(/删除|修改|取消订单|新增|更新数据/.test(q))return stop("DENY","READ_ONLY");
  if(!/供应商(所在|所属)地区/.test(q))return {status:"BASE"};
  if(!valid(c))return stop("DENY","DEPT_SCOPE");
  var m=/^(?:请问|请|麻烦帮我)?(?:查询|查一下)(?:本部门)?(去年|今年)采购金额(超过|不低于)([0-9.]+[亿万]?元)[，,]?已审批(且|但)(未付款|尚未付款)[，,]?且供应商(?:所在|所属)地区为([\u4e00-\u9fa5]{2})(?:或([\u4e00-\u9fa5]{2}))?的采购订单[，,]返回订单编号、供应商名称和采购金额[，,]按金额(降序|升序)(?:排列)?[。？?]?$/.exec(q.trim());
  if(!m)return stop("REVIEW","UNCOVERED_EXPRESSION");
  try{
   check(cfg.version==="order.region.v1"&&cfg.schema===c.schema&&cfg.grain==="orderId","REGISTRY");
   var places=m[7]?[m[6],m[7]]:[m[6]],codes=[];
   places.forEach(function(x){
    var code=cfg.cities[x];check(typeof code==="string"&&/^[A-Z]{2}$/.test(code),"UNKNOWN_AREA");
    if(codes.indexOf(code)<0)codes.push(code);
   });
   return {status:"LOOKUP",scope:scope(c),ir:{root:"PurchaseOrder",grain:"orderId",scope:"department",logic:"AND",
    createdDay:D.period(c.today,m[1]),amount:{op:m[2]==="超过"?"GT":"GE",fen:D.amount(m[3])},
    approval:"APPROVED",payment:"UNPAID",role:"orderSupplier",areaIn:codes.sort(),
    select:["orderNo","supplierName","amountFen"],order:["amountFen",m[8]==="降序"?"DESC":"ASC","orderId ASC"]}};
  }catch(e){return stop(e.message==="UNKNOWN_AREA"?"CLARIFY":"REVIEW",e.message);}
 }
 function definition(id,ir){
  var node=id==="REGION_NODE";
  check(node||id==="REGION_FIELD","UNSUPPORTED_PATH");
  var g={entities:["PurchaseOrder","Supplier"],
   attributes:["PurchaseOrder.id","PurchaseOrder.orderNo","PurchaseOrder.createdDay","PurchaseOrder.amountFen","PurchaseOrder.approvalStatus","PurchaseOrder.paymentStatus","Supplier.name"],
   edges:["PurchaseOrder>BELONGS_TO>Supplier:1"],values:["PurchaseOrder.approvalStatus=APPROVED","PurchaseOrder.paymentStatus=UNPAID"]};
  var attr=node?"Region.code":"Supplier.regionCode";
  if(node){g.entities.push("Region");g.edges.push("Supplier>LOCATED_IN>Region:1");}
  g.attributes.push(attr);
  ir.areaIn.forEach(function(x){g.values.push(attr+"="+x);});
  return g;
 }
 function missing(g,pool){
  var miss=[];
  Object.keys(g).forEach(function(k){
   check(pool&&Array.isArray(pool[k]),"CANDIDATE_FORMAT");
   g[k].forEach(function(x){if(pool[k].indexOf(x)<0)miss.push(k+":"+x);});
  });return miss;
 }
 function compile(ir,node,c){
  var match="MATCH (o:PurchaseOrder)-[:BELONGS_TO]->(s:Supplier)"+(node?"-[:LOCATED_IN]->(r:Region)":"");
  var where=["o.tenantId = $tenant","o.departmentId = $dept","s.tenantId = $tenant"];
  if(node)where.push("r.tenantId = $tenant");
  where.push("o.createdDay >= $from","o.createdDay < $to","o.amountFen "+(ir.amount.op==="GT"?">":">=")+" $minFen",
    "o.approvalStatus = $approval","o.paymentStatus = $payment",(node?"r.code":"s.regionCode")+" IN $areas");
  return {text:match+" WHERE "+where.join(" AND ")+" RETURN o.id AS orderId, o.orderNo AS orderNo, s.name AS supplierName, o.amountFen AS amountFen ORDER BY amountFen "+(ir.order[1]==="DESC"?"DESC":"ASC")+", orderId ASC LIMIT $cap",
   params:{tenant:c.tenant,dept:c.department,from:ir.createdDay.start,to:ir.createdDay.endExclusive,minFen:ir.amount.fen,approval:ir.approval,payment:ir.payment,areas:ir.areaIn.slice(),cap:101}};
 }
 function choose(req,c,cfg,e){
  try{
   check(valid(c)&&req.status==="LOOKUP"&&req.scope===scope(c),"CONTEXT");
   check(e.scope===req.scope&&e.version===cfg.version&&e.version==="order.region.v1"&&e.sameGrain===true&&e.snapshot&&e.role==="orderSupplier","CONTRACT");
   var report=[],eligible=[];
   cfg.plans.forEach(function(p){
    var graph=definition(p.id,req.ir),miss=missing(graph,e.pool),node=p.id==="REGION_NODE";
    check(p.cap===(node?"po.area.node.v1":"po.area.field.v1")&&typeof p.cost==="number"&&isFinite(p.cost)&&p.cost>0,"CAPABILITY");
    var usable=e.enabled.indexOf(p.cap)>=0&&(node?e.currentNode===true:e.currentField===true);
    report.push({id:p.id,missing:miss,usable:usable});
    if(!miss.length&&usable)eligible.push({plan:p,graph:graph});
   });
   if(!eligible.length)return {status:"REVIEW",reason:"NO_COMPLETE_PATH",checks:report};
   eligible.sort(function(x,y){return x.plan.cost-y.plan.cost;});
   var a=eligible[0];
   return {status:"READ",route:"L2",version:e.version,scope:req.scope,snapshot:e.snapshot,ir:req.ir,checks:report,graph:a.graph,path:a.plan.id,cap:a.plan.cap,statement:compile(req.ir,a.plan.id==="REGION_NODE",c)};
  }catch(x){return stop("REVIEW",x.message);}
 }
 function finish(j,c,r,now){
  if(!valid(c))return stop("DENY","SCOPE");
  try{
   check(j.status==="READ"&&j.scope===scope(c)&&r.scope===j.scope&&r.version===j.version&&r.snapshot===j.snapshot&&r.cap===j.cap&&r.success===true&&r.full===true&&r.grain==="orderId"&&r.unit==="CNY_FEN"&&typeof now==="number"&&now>=c.anchorMs&&now-c.anchorMs<300000&&typeof r.expires==="number"&&r.expires>now,"RECEIPT");
   check(Array.isArray(r.rows)&&r.rows.length<=100,"INCOMPLETE");
   var seen=Object.create(null),prev=null,asc=j.ir.order[1]==="ASC";
   var rows=r.rows.map(function(x){
    check(Object.keys(x).sort().join(",")==="amountFen,orderId,orderNo,supplierName"&&[x.orderId,x.orderNo,x.supplierName].every(function(v){return typeof v==="string"&&v.length>0;})&&!seen[x.orderId],"GRAIN");
    seen[x.orderId]=true;
    check(j.ir.amount.op==="GT"?x.amountFen>j.ir.amount.fen:x.amountFen>=j.ir.amount.fen,"FILTER");
    if(prev)check(prev.amountFen===x.amountFen?prev.orderId<x.orderId:(asc?prev.amountFen<x.amountFen:prev.amountFen>x.amountFen),"SORT");
    prev=x;return {orderNo:x.orderNo,supplierName:x.supplierName,amountCny:D.fixed(x.amountFen)};
   });
   var o={status:"COMPLETE",route:"L2",scope:"本部门",grain:"orderId",count:rows.length,period:j.ir.createdDay,rows:rows};
   check(encodeURIComponent(JSON.stringify(o)).replace(/%../g,"_").length<=4096,"OUTPUT_LIMIT");return o;
  }catch(e){return stop("REVIEW",e.message);}
 }
 function run(q,c,h,shard,r,m,cfg){
  var req=parse(q,c,cfg);
  if(req.status==="BASE")return base.run(q,c,h,shard,r,m);
  if(req.status!=="LOOKUP")return req;
  try{
   var ev=h.lookupGraph(c,req),job=choose(req,c,cfg,ev);
   if(job.status!=="READ")return stop(job.status,job.reason);
   if(h.permit(c,job)!==true)return stop("DENY","CAPABILITY");
   if(h.preflightJob(c,job)!==true)return stop("REVIEW","PREFLIGHT");
   return finish(job,c,h.execute(c,job),h.now());
  }catch(e){return stop("FAILED","HOST");}
 }
 return {parse:parse,choose:choose,finish:finish,run:run};
}(Atlas40,Deterministic));

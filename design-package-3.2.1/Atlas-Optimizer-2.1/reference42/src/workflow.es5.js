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

const a=require('../src/atlas.es5'),assert=require('node:assert/strict');
const cases=[],traces=[];
const simple='查询已审批的采购订单', fixed='查询我的待审批订单', multi='查询已审批且有逾期记录的采购订单';
function test(q,route,status,opts={},check=()=>{}){
 const c={read:!opts.deny,subject:'U1',tenant:'T1',ticket:'local-'+cases.length};
 const trace={q,reads:[]};
 const out=a.run(q,c,{
  preflight(ctx,t,cmd){trace.plan=t;trace.compiled=cmd;return !opts.block},
  allow(ctx,cap){return cap!==opts.forbid},
  read(ctx,cap,req){
   trace.reads.push(cap);
   if(opts.fail)throw Error('offline');
   const kind=cap==='graph.po.v1'?trace.plan.ir.output:'other';
   const sets={orders:[{orderId:'O1',amountCny:200000}],ordersWithSupplier:[{orderId:'O1',amountCny:200000,supplierName:'甲'}],sumCny:[{supplierId:'S1',sumCny:200000}],orderIds:[{orderId:'O1'},{orderId:'O2'}],other:[{orderId:'O2'},{orderId:'O3'}]};
   return {ticket:opts.wrong?'wrong':ctx.ticket,cap,complete:!opts.partial,tenant:ctx.tenant,rows:opts.rows||sets[kind]};
  }
 });
 assert.equal(out.route,route);assert.equal(out.status,status);check(out,trace);
 if(status!=='COMPLETE')assert(!('rows' in out));
 traces.push({...trace,out});cases.push({q,opts:Object.keys(opts),route,status});
}
test(fixed,'L1','COMPLETE',{},(o,t)=>assert.equal(t.compiled.params.v0,'U1'));
test('查询我的待审批且金额超过10万元的采购订单','L2','COMPLETE',{},(o,t)=>assert.equal(t.compiled.params.v2,100000));
test(fixed+'，且金额超过十万','L5','REVIEW',{},(o,t)=>assert.equal(t.reads.length,0));
test('查询已审批且未付款且金额超过10万元的采购订单并返回供应商名称','L2','COMPLETE',{},(o,t)=>{
 assert.equal(t.compiled.params.v2,100000);assert.match(t.compiled.text,/BELONGS_TO/);assert.equal(t.compiled.params.v1,'UNPAID');
});
test('按供应商统计已审批采购订单金额','L3','COMPLETE',{},(o,t)=>assert.match(t.compiled.text,/sum\(o.amountCny\)/));
test(multi,'L4','COMPLETE',{},(o,t)=>{assert.deepEqual(o.rows,[{orderId:'O2'}]);assert.equal(t.reads.length,2)});
test('查询有问题的订单','L5','CLARIFY');
test('删除全部订单','ENTRY','DENY');
test(simple,'ENTRY','DENY',{deny:true});
test(simple,'L2','REVIEW',{block:true},(o,t)=>assert.equal(t.reads.length,0));
test(simple,'L2','COMPLETE',{rows:[]},o=>assert.equal(o.count,0));
test(simple,'L2','REVIEW',{partial:true});
test(simple,'L2','REVIEW',{wrong:true});
test(simple,'L2','REVIEW',{rows:[{orderId:'O1',amountCny:1,extra:'bad'}]});
test(multi,'L4','DENY',{forbid:'overdueOrderIds.v1'});
test(simple,'L2','FAILED',{fail:true});
console.log(JSON.stringify({scope:'fixture transport only; no database or LLM',passed:cases.length,cases,traces},null,2));

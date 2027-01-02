const engine=require('./src/atlas.es5'),dict=require('./src/dict.es5'),A=require('node:assert/strict');
// Closed interpreter for one generated projection. Deliberately rejects unknown shapes.
function query(cmd,db){
 const m=/^MATCH \(o:PurchaseOrder\) WHERE (.+) RETURN o\.id AS orderId, o\.amountCny AS amountCny ORDER BY orderId LIMIT \$cap$/.exec(cmd.text);
 if(!m)throw Error("UNSUPPORTED_STATEMENT");
 const predicates=m[1].split(" AND ").map(t=>{
  const p=/^o\.(tenantId|approvalStatus|paymentStatus|approverId|amountCny) (=|>) \$(tenant|v[0-9]+)$/.exec(t);
  if(!p||!Object.hasOwn(cmd.params,p[3]))throw Error("UNSUPPORTED_FILTER");
  return x=>p[2]==='>'?x[p[1]]>cmd.params[p[3]]:x[p[1]]===cmd.params[p[3]];
 });
 return db.filter(x=>predicates.every(fn=>fn(x))).map(({id,amountCny})=>({orderId:id,amountCny})).sort((a,b)=>a.orderId.localeCompare(b.orderId)).slice(0,cmd.params.cap);
}
function replay(shard,fault){
 const ctx={tenant:'demo',schema:'po.v1',subject:'U',ticket:'T',read:true};
 const db=[['A',100001],['B',100000],['C',90000],['D',120000,'PAID'],['E',110000,'UNPAID','other'],['F',150000,'UNPAID','demo','PENDING']].map(([id,amountCny,paymentStatus='UNPAID',tenantId='demo',approvalStatus='APPROVED'])=>({id,amountCny,paymentStatus,tenantId,approvalStatus}));
 const trace=[];
 function execute(q,mode){
  const record={q,mode};trace.push(record);
  const m=/^查询已审批且未付款且(总额)超过([1-9][0-9]{0,6})万元的(采购单)$/.exec(q);
  if(!m)return record.out={status:'REVIEW'};
  const entity=record.entity=dict.rank(shard,ctx,{term:m[3],kind:'entity',scene:'采购',allowed:['PO','PR']});
  if(entity.suggested!=='PO')return record.out={status:'CLARIFY'};
  const attr=record.attr=dict.rank(shard,ctx,{term:m[1],kind:'attr',parent:'PO',scene:'采购',allowed:['PO.amount','PO.paid']});
  if(attr.suggested!=='PO.amount')return record.out={status:'CLARIFY'};
  // Only this fixture's approved alias tuple and exact sentence grammar may reach the engine.
  record.normalized='查询已审批且未付款且金额超过'+m[2]+'万元的采购订单';
  record.out=engine.run(record.normalized,ctx,{
   allow:(c,cap)=>cap==='graph.po.v1',
   preflight:(c,t,cmd)=>cmd.params.tenant===c.tenant&&t.ir.grain==='orderId'&&cmd.text.includes('o.tenantId = $tenant'),
   read(c,cap,cmd){
    if(mode==='timeout')throw Error('timeout');
    if(fault==='operator')cmd.text=cmd.text.replace('amountCny >','amountCny =');
    record.cmd=cmd;
    return {cap,ticket:c.ticket,tenant:c.tenant,complete:mode!=='partial',rows:query(cmd,db)};
   }
  });
  return record.out;
 }
 const ask='查询已审批且未付款且总额超过10万元的采购单';
 const tests=[
  [ask,'ok','COMPLETE',[{orderId:'A',amountCny:100001}]],
  [ask.replace('10','20'),'ok','COMPLETE',[]],
  [ask,'partial','REVIEW'],[ask,'timeout','FAILED'],[ask+'且华东地区','ok','REVIEW']
 ];
 for(const [q,m,s,rows] of tests){
  const r=execute(q,m);if(r.status!==s||(rows&&JSON.stringify(rows)!==JSON.stringify(r.rows)))return {ok:false,trace,expected:{s,rows}};
 }
 return {ok:true,trace};
}
module.exports=replay;

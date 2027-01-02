const {demo}=require('../tools/agent'),assert=require('node:assert/strict');
const cases=[
 ['查询我的待审批订单',{status:'COMPLETE',route:'L1',grain:'orderId',count:1,rows:[{orderId:'P1',amountCny:1200}]}],
 ['还有多少钱没付',{status:'COMPLETE',route:'L3',scope:'本部门',metric:'openBalance',amount:'1600.00',currency:'CNY'}],
 ['为什么上月采购成本比上上月上涨',{status:'COMPLETE',metric:'costDelta',delta:'1000.00',components:{goods:'1200.00',freight:'-200.00'}}],
 ['按供应商统计未付余额和笔数',{status:'REVIEW',reason:'UNSUPPORTED_EXPRESSION'}],
 [require('../fixtures/graph.json').q,{status:'COMPLETE',route:'L2',count:2,rows:[{orderNo:'PO-B',supplierName:'乙',amountCny:'1900000.00'},{orderNo:'PO-A',supplierName:'甲',amountCny:'1100000.00'}]}]
];
let rows=cases.map(([query,want])=>{const got=demo(query).invoke('atlas_query',{query});
const ok=Object.keys(want).every(k=>require('node:util').isDeepStrictEqual(got[k],want[k]));
return {query,want,got,ok}});
console.log(JSON.stringify(rows,null,2));assert(rows.every(x=>x.ok));

const {demo,assemble}=require('../tools/agent'),A=require('node:assert/strict'),fs=require('fs'),idx=require('../agent/index.json');
const results=[];
function test(id,fn){fn();results.push(id)}
const first='还有多少钱没付',second='未结清结算单有几笔',q=first+'，同时'+second;
const plan={query:q,mode:'separate',goals:[{quote:first,cap:'open.total'},{quote:second,cap:'open.count'}]};
test('prompt assets loaded',()=>{
 const x=assemble();A.equal(x.tools.length,3);A.equal(x.loaded.length,0);A(x.system.includes('只读'));A(x.main.includes('separate'));
 for(const {id} of idx.skills)A(assemble([id]).main.includes('name: '+id+'\n'));
 for(const {id} of idx.specialists)A(fs.readFileSync(__dirname+'/../agent/specialists/'+id+'.md','utf8').includes('JSON'));
 A.deepEqual(JSON.parse(x.main.split('~~~json')[1].split('~~~')[0]),plan);
});
test('no unregistered skill',()=>A.throws(()=>assemble(['unknown'])));
test('on demand budget',()=>A.throws(()=>assemble(['plan','metrics','report'])));
test('catalog read only',()=>{const h=demo(q,[],{hidden:'open.total'});A(!h.invoke('atlas_catalog',{query:q}).cards.some(x=>x.id==='open.total'));A.equal(h.invoke('atlas_catalog',{query:q}).reason,'CATALOG_LIMIT');A.equal(h.reads.length,0)});
test('combined answers reuse 2 reads',()=>{
 const t=demo(q,['plan','payables']),a=t.invoke('atlas_plan',plan);A.equal(a.items[0].answer.amount,'1600.00');A.equal(a.items[1].answer.count,2);A.equal(t.reads.length,2);
 A.equal(t.invoke('atlas_plan',plan).reason,'TURN_LIMIT');A.equal(t.reads.length,2);
});
test('query fast path',()=>A.equal(demo('查询我的待审批订单').invoke('atlas_query',{query:'查询我的待审批订单'}).status,'COMPLETE'));
test('catalog then approved alias',()=>{
 const query='应付账款还剩多少没结清',t=demo(query);A.equal(t.invoke('atlas_catalog',{query}).status,'CATALOG');A.equal(t.invoke('atlas_plan',{query,mode:'single',goals:[{quote:query,cap:'open.total'}]}).items[0].answer.amount,'1600.00');
});
test('different families',()=>{
 const quote='上月比上上月的采购成本变化了多少',query=q+'；'+quote,t=demo(query);
 A.equal(t.invoke('atlas_plan',{query,mode:'separate',goals:plan.goals.concat({quote,cap:'cost.change'})}).items[2].answer.delta,'1000.00');A.equal(t.reads.length,4);
});
function reject(id,opt={},p=plan,status='REVIEW',reads=0,original=q){
 test(id,()=>{const t=demo(original,[],opt),r=t.invoke('atlas_plan',p);A.equal(r.status,status);A(!r.items);A.equal(t.reads.length,reads)});
}
reject('partial goal',{}, {...plan,mode:'single',goals:plan.goals.slice(0,1)});
reject('wrong metric',{}, {...plan,goals:[{quote:first,cap:'cost.change'},plan.goals[1]]});
reject('fabricated quote',{}, {...plan,goals:[{quote:'未付款余额是多少',cap:'open.total'},plan.goals[1]]});
reject('identity spoof',{}, {...plan,tenant:'other'});
reject('rewritten input',{}, {...plan,query:first});
reject('requires join',{}, {...plan,query:q.replace('，同时','且')},'REVIEW',0,q.replace('，同时','且'));
reject('dropped grouping',{}, {...plan,query:'按供应商'+q},'REVIEW',0,'按供应商'+q);
reject('hidden capability',{hidden:'open.count'});
reject('no authorization',{deny:'netPayments.v1'},plan,'DENY');
reject('expired',{expired:true},plan,'DENY');
reject('preflight',{block:true});
reject('different snapshots',{split:true},plan,'REVIEW',2);
reject('incomplete receipt',{partial:true},plan,'REVIEW',2);
reject('read failure',{fail:true},plan,'FAILED',1);
console.log(JSON.stringify({type:'asset and protocol checks only; no model inference',passed:results.length,results},null,2));

const A=require('node:assert/strict'),run=require('../graph-demo'),{grade,batch}=require('../tools/grade'),ref=require('../fixtures/gold.json'),{q,pool}=require('../fixtures/graph.json');
const passed=[],examples=[];
function test(n,fn){fn();passed.push(n);}
const accept=['REGION_FIELD','REGION_NODE'];
function input(r,accepted=accept,gold=ref){return {...r,accepted,gold};}
function without(...names){return Object.fromEntries(Object.entries(pool).map(([k,vs])=>[k,vs.filter(v=>!names.includes(v))]));}
function positive(name,opt,id,allowed=accept,gold=ref){test(name,()=>{
 const r=run(opt),sample=input(r,allowed,gold);
 A.equal(r.job?.path,id);A.equal(r.reads,1);A(grade(sample).complete);examples.push(sample);
});}
positive('joint binding despite distractor ranked first',{},accept[0]);
positive('field stale uses bridge',{evidence:{currentField:false}},accept[1],[accept[1]]);
positive('region edge missing uses direct code',{pool:without('Supplier>LOCATED_IN>Region:1')},accept[0]);
positive('direct enum absent uses region',{pool:without('Supplier.regionCode=SH')},accept[1]);
positive('node disabled',{evidence:{enabled:['po.area.field.v1']}},accept[0],[accept[0]]);
const alt=structuredClone(ref);alt.ir.amount.op='GE';alt.ir.order[1]='ASC';
alt.rows=[{orderNo:'PO-C',supplierName:'甲',amountCny:'1000000.00'},...ref.rows.slice().reverse()];
positive('GE and ascending',{q:q.replace('超过','不低于').replace('降序','升序')},accept[0],accept,alt);
function expect(name,opt,status,reads=0){test(name,()=>{const r=run(opt);A.equal(r.answer.status,status);A.equal(r.reads,reads);});}
expect('no common projection',{pool:without('Supplier.name')},'REVIEW');
expect('no directed connection',{pool:without('PurchaseOrder>BELONGS_TO>Supplier:1')},'REVIEW');
expect('no payment evidence',{pool:without('PurchaseOrder.paymentStatus=UNPAID')},'REVIEW');
expect('one value missing on each alternative',{pool:without('Region.code=SH','Supplier.regionCode=BJ')},'REVIEW');
expect('stale both',{evidence:{currentField:false,currentNode:false}},'REVIEW');
expect('wrong role',{evidence:{role:'payee'}},'REVIEW');
expect('wrong cardinality',{evidence:{sameGrain:false}},'REVIEW');
expect('unknown region',{q:q.replace('上海','杭州')},'CLARIFY');
expect('unhandled clause',{q:q+'，不含甲'},'REVIEW');
expect('wrong scope',{q:q.replace('去年','全公司去年')},'REVIEW');
expect('authorization',{deny:true},'DENY');
expect('department unauthorized',{auth:{deptRead:false}},'DENY');
expect('invalid preflight',{block:true},'REVIEW');
expect('timeout',{timeout:true},'FAILED',1);
expect('snapshot mismatch',{edit:r=>({...r,snapshot:'Z'})},'REVIEW',1);
expect('partial',{edit:r=>({...r,full:false})},'REVIEW',1);
expect('duplicates',{edit:r=>({...r,rows:[r.rows[0],r.rows[0]]})},'REVIEW',1);
expect('order',{edit:r=>({...r,rows:r.rows.reverse()})},'REVIEW',1);
expect('over limit',{edit:r=>({...r,rows:Array(101).fill(r.rows[0])})},'REVIEW',1);
test('set union trap',()=>{const g=grade(input(run({pool:without('Region.code=SH','Supplier.regionCode=BJ')})));A(!g.covered&&!g.semantic&&!g.complete);});
test('wrong output despite equal size',()=>{const r=run({edit:r=>{r.rows[0].supplierName='错误';return r}});const g=grade(input(r));A(g.covered&&g.semantic&&g.wrong&&!g.result);});
test('missing order role in IR',()=>{const x=structuredClone(examples[0]);x.job.ir.order=[];A(grade(x).wrong);});
test('unapproved alternative',()=>{const x=structuredClone(examples[0]);x.accepted=[accept[1]];A(grade(x).wrong);});
test('missing graph attribute with correct rows',()=>{const x=structuredClone(examples[0]);x.job.graph.attributes.pop();A(grade(x).wrong);});
test('legacy route retained',()=>{A.equal(run({q:'还有多少钱没付'}).answer.status,'COMPLETE');});
console.log(JSON.stringify({passed:passed.length,names:passed,examples,metrics:batch(examples)},null,2));

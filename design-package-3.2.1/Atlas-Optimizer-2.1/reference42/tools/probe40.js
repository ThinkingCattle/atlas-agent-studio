const path=require('node:path'),fs=require('node:fs'),root=path.resolve(process.argv[2]||path.join(__dirname,'..'));
const sim=require(path.join(root,'try.js')), data=require(path.join(root,'fixtures/business.json'));
const sets=[
 ['余额',['还有多少钱没付','未付款余额是多少','应付未付总额'],['还有多少钱没有付','未付款余额有多少','未付的应付总额是多少','我们部门还欠供应商多少款','应付账款还剩多少没结清','请帮我算一下尚未支付的金额']],
 ['笔数',['未结清结算单有几笔','还有多少笔结算单没付清','未付清的结算单有多少笔'],['未结清的结算单有几笔','还有几笔结算单没付清','未付清的结算单有几笔','统计尚未结清的结算单数量','有多少笔结算单还没付完','结算单中未付清的共几笔']],
 ['成本拆解',['上月比上上月采购成本变化了多少','为什么上月采购成本比上上月上涨','为何上个月采购成本相比上上月增加'],['上月比上上月的采购成本变化了多少','上月采购成本比上上月为何上涨','上个月的采购成本比上上个月多了多少','上月与上上月相比，采购成本各项变了多少','能帮我拆解一下上月相对上上月的采购成本增量吗','对比上上月，上月采购成本的增量来自哪些项']]
];
const rows=[];
function normalize(q){
 return q.replace(/^(麻烦帮我查一下)/,'').replace(/呢[？?]?$/,'').replace(/([一-龥]) +(?=[一-龥])/g,'$1');
}
let variant='原版';

function test(group,q,type,opts={},expected){
 const input=variant==='原版'?q:normalize(q);
 const {answer:a,calls}=sim(input,opts);
 let ok=a.status==='COMPLETE'&&(type==='余额'?a.amount==='1600.00':type==='笔数'?a.count===2:a.delta==='1000.00'&&a.components?.goods==='1200.00'&&a.components?.freight==='-200.00');
 if(expected)ok=expected(a,calls);
 rows.push({variant,group,type,q,input,status:a.status,ok,calls:calls.length,result:JSON.stringify(a)});
}
for(variant of ["原版","实验规范化"]){
for(const [type,qs,aliases] of sets){
 for(const q of qs)for(const [group,fn] of [['原句',x=>x],['已支持前缀',x=>'请问本部门'+x+'？'],['未支持前缀',x=>'麻烦帮我查一下'+x],['内部空格',x=>x.slice(0,3)+' '+x.slice(3)],['语气词',x=>x+'呢？']])test(group,fn(q),type);
 for(const q of aliases)test('同义改写',q,type);
 for(const q of ['全公司'+qs[0],qs[0]+'，只看华东',qs[0]+'，不含供应商甲','去年同期'+qs[0]])test('范围变化',q,type,{},(a,c)=>a.status!=='COMPLETE'&&c.length===0);
}
for(const n of [99,100,101,500]){
 const db={...data,Settlement:Array.from({length:n},(_,i)=>['id'+i,100,'APPROVED']),Payment:[]};
 test('行数限制 '+n,'还有多少钱没付','余额',{data:db},a=>n<=100?a.amount===n+'.00':a.status==='REVIEW');
}
}
const groups={};
for(const x of rows){const g=groups[x.variant+x.group]??={n:0,passed:0,status:{}};g.n++;g.passed+=+x.ok;g.status[x.status]=(g.status[x.status]||0)+1;}
console.log(groups);
fs.writeFileSync(path.join(root,'reports/probe40.csv'),'\ufeff'+[Object.keys(rows[0]),...rows.map(x=>Object.values(x))].map(row=>row.map(x=>'"'+String(x).replace(/"/g,'""')+'"').join(',')).join('\r\n'));

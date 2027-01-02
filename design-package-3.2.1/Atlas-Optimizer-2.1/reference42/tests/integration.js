const fs=require('node:fs'),vm=require('node:vm'),A=require('node:assert/strict'),cp=require('node:child_process');
const {beforeTool,afterTool}=require('../host/hook.ts'),r=require('../config/registry.json'),sample=require('../fixtures/sample.json'),shard=require('../stats').build(sample).shard;
const code=fs.readFileSync(__dirname+'/../dist/atlas32.es5.js','utf8'),box={};vm.runInNewContext(code,box);
const D=box.Deterministic,flow=box.Atlas32,results=[];
function test(name,fn){fn();results.push(name);}
const ms=Date.parse('2026-12-31T16:10:00Z'),auth={tenant:'demo',subject:'u',department:'D1',task:'t',ticket:'R1',revision:1,read:true,deptRead:true,scopeVersion:'s1',schema:'po.v1',timezone:'Asia/Shanghai'};
const q='统计我们部门上个月已审批且未付款且总额超过10万元的采购单总额及同比增长率',c=beforeTool(auth,{query:q},ms).ctx;
const rows=[['1','2026-12-01',12500000],['2','2026-12-31',12500000],['3','2025-12-31',20000000],['4','2026-12-15',10000000],['5','2027-01-01',99999999],['6','2026-12-02',99999999,'D2'],['7','2026-12-02',99999999,'D1','other'],['8','2026-12-03',99999999,'D1','demo','PAID'],['9','2026-12-03',99999999,'D1','demo','UNPAID','PENDING']];
function receipt(c,j){
 const p=j.params,gt=j.text.includes('amountFen > ');
 A(gt||j.text.includes('amountFen >= '));
 const subset=rows.filter(([id,day,v,dept='D1',tenant='demo',payment='UNPAID',approval='APPROVED'])=>tenant===p.tenant&&dept===p.dept&&payment===p.payment&&approval===p.approval&&day>=p.from&&day<p.until&&(gt?v>p.minimum:v>=p.minimum));
 return {id:j.id,scope:j.scope,cap:j.cap,unit:'FEN',success:true,full:true,snapshot:'S',expires:ms+5000,rows:subset.map(([orderId,,fen])=>({orderId,fen}))};
}
const host={permit:()=>true,preflightJob:()=>true,execute:receipt,now:()=>ms+1};
function run(query=q,override={},ctx=c){return afterTool(flow.run(query,ctx,{...host,...override},shard,r),true);}
const plan=flow.start(q,c,shard,r),ok=run();
test('Shanghai year transition',()=>A.equal(c.today,'2027-01-01'));
test('separate zone',()=>A.equal(beforeTool({...auth,timezone:'UTC'},{query:q},ms).ctx.today,'2026-12-31'));
test('reject spoof',()=>A.throws(()=>beforeTool(auth,{query:q,tenant:'other'},ms)));
test('leap day',()=>A.equal(D.period('2024-03-01','昨天').start,'2024-02-29'));
test('Monday',()=>A.equal(D.period('2026-01-01','本周').start,'2025-12-29'));
test('quarter',()=>A.equal(D.period(c.today,'上季度').start,'2026-10-01'));
test('calendar',()=>A.equal(D.previousWorkday(c.today,{'2026-12-31':false,'2026-12-30':true}),'2026-12-30'));
test('missing calendar',()=>A.throws(()=>D.previousWorkday(c.today,{})));
test('decimal',()=>A.equal(D.calc('SUM',[D.amount('0.1'),D.amount('0.2')]).value,'0.30'));
test('unit',()=>A.equal(D.amount('1.5亿元'),15000000000));
test('precision',()=>A.throws(()=>D.amount('0.001元')));
test('overflow',()=>A.throws(()=>D.amount('100亿元')));
test('ratio',()=>A.equal(D.calc('RATIO',[1,3]).value,'33.33'));
test('negative growth',()=>A.equal(D.calc('GROWTH_RATE',[2,3]).value,'-33.33'));
test('half up',()=>A.equal(D.calc('AVG',[-1,0]).value,'-0.01'));
test('zero',()=>A.throws(()=>D.calc('GROWTH_RATE',[1,0])));
test('end to end',()=>{A.equal(ok.amount,'250000.00');A.equal(ok.priorAmount,'200000.00');A.equal(ok.growthPercent,'25.00')});
test('GE',()=>A.equal(run(q.replace('超过','不低于')).amount,'350000.00'));
test('one period',()=>A.equal(run(q.split('及')[0]).amount,'250000.00'));
test('zero prior',()=>A.equal(run(q.replace('10万元','30万元')).reason,'NONPOSITIVE_BASE'));
test('scope',()=>A.equal(run(q,{}, {...c,deptRead:false}).status,'DENY'));
test('residual',()=>A.equal(run(q+'只要华东').status,'REVIEW'));
test('stale receipt',()=>A.equal(run(q,{now:()=>ms+5000}).status,'REVIEW'));
test('different snapshots',()=>A.equal(run(q,{execute:(c,j)=>({...receipt(c,j),snapshot:j.id})}).status,'REVIEW'));
test('external disagreement',()=>A.equal(run(q,{calculate:()=>({unit:'PERCENT',value:'1.00'})}).reason,'CALC_MISMATCH'));
test('no partial read on denial',()=>A.equal(run(q,{permit:(c,j)=>j.id.endsWith('0'),execute:()=>{throw Error()}}).status,'DENY'));
test('duplicate id',()=>A.equal(run(q,{execute:(c,j)=>{let a=receipt(c,j);a.rows.push(a.rows[0]);return a}}).reason,'GRAIN'));
test('timeout',()=>A.equal(run(q,{execute:()=>{throw Error()}}).status,'FAILED'));
test('legacy L5',()=>A.equal(run('查询有问题的订单').status,'CLARIFY'));
if(process.argv.includes('--python')){
 const calc=req=>JSON.parse(cp.execFileSync('python3',[__dirname+'/../host/calculate.py'],{input:JSON.stringify(req),encoding:'utf8'}));
 test('python comparison',()=>A.equal(run(q,{calculate:calc}).growthPercent,'25.00'));
 test('python large',()=>A.equal(calc({operation:'SUM',values:['99999999999999999999.99','0.01']}).value,'100000000000000000000.00'));
}
console.log(JSON.stringify({passed:results.length,results,example:{q,plan,ok}},null,2));

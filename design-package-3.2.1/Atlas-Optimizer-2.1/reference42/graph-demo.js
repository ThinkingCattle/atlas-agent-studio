const fs=require('node:fs'),vm=require('node:vm'),box={},D=require('./fixtures/graph.json'),cfg=require('./config/graph.json');
const {beforeTool,afterTool}=require('./host/hook.ts');
vm.runInNewContext(fs.readFileSync(__dirname+'/dist/atlas41.es5.js','utf8'),box);
const graph=box.Atlas41,ms=Date.parse('2026-12-24T02:00:00Z');
const auth={tenant:'demo',subject:'U1',department:'D1',read:true,deptRead:true,task:'t',revision:1,scopeVersion:'s',schema:'po.v1',timezone:'Asia/Shanghai',ticket:'R'};
const copy=x=>JSON.parse(JSON.stringify(x));
function demo(opt={}){
 const q=opt.q||D.q,c=beforeTool({...auth,...opt.auth},{query:q},ms).ctx;
 const pool=copy(opt.pool||D.pool),report={q,pool,reads:0};
 const h={
  now:()=>ms+10,
  lookupGraph(c,req){report.request=copy(req);return {scope:req.scope,version:cfg.version,sameGrain:true,snapshot:'S',role:'orderSupplier',currentNode:true,currentField:true,enabled:cfg.plans.map(p=>p.cap),pool,...opt.evidence};},
  permit:(c,j)=>!opt.deny&&c.tenant==='demo'&&c.department==='D1',
  preflightJob(c,j){report.job=copy(j);return !opt.block&&j.statement.params.tenant===c.tenant&&j.statement.params.dept===c.department;},
  execute(c,j){
   report.reads++;if(opt.timeout)throw Error('TIMEOUT');
   const {text,params:p}=j.statement;
   const node=text.includes('[:LOCATED_IN]'),gt=text.includes('o.amountFen > '),desc=text.includes('amountFen DESC');
   if(!gt&&!text.includes('o.amountFen >= '))throw Error('FILTER');
   const rows=[];
   for(const [id,date,amountFen,s,pay='UNPAID',dept='D1',status='APPROVED',tenant='demo'] of D.orders){
    const [supplierName,code,region]=D.suppliers[s];
    if(tenant===p.tenant&&dept===p.dept&&status===p.approval&&pay===p.payment&&date>=p.from&&date<p.to&&(gt?amountFen>p.minFen:amountFen>=p.minFen)&&p.areas.includes(node?D.regions[region]:code))
     rows.push({orderId:id,orderNo:'PO-'+id,supplierName,amountFen});
   }
   rows.sort((a,b)=>(desc?-1:1)*(a.amountFen-b.amountFen)||a.orderId.localeCompare(b.orderId));
   const receipt={scope:j.scope,version:j.version,snapshot:'S',cap:j.cap,success:true,full:true,grain:'orderId',unit:'CNY_FEN',expires:ms+5000,rows:rows.slice(0,p.cap)};
   return opt.edit?opt.edit(receipt):receipt;
  }
 };
 if(graph.parse(q,c,cfg).status==="BASE")return require("./try")(q,opt);
 const a=graph.run(q,c,h,require('./stats').build(require('./fixtures/sample.json')).shard,require('./config/registry.json'),require('./config/semantic.json'),cfg);
 report.answer=afterTool(a,true);
 if(report.request)report.checks=copy(graph.choose(report.request,c,cfg,h.lookupGraph(c,report.request))).checks;
 return report;
}
module.exports=demo;
if(require.main===module)console.log(JSON.stringify(demo({q:process.argv[2]}),null,2));

'use strict';
const fs=require('node:fs'),path=require('node:path'),cp=require('node:child_process'),assert=require('node:assert/strict');
const arg=process.argv[2],input=arg&&path.resolve(arg);
process.chdir(__dirname);
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const write=(f,x)=>fs.writeFileSync(f,JSON.stringify(x,null,2)+'\n');
function run(args,code=0){
 const r=cp.spawnSync(process.execPath,args,{encoding:'utf8',maxBuffer:16*1024*1024});
 if(r.status!==code)throw Error(args.join(' ')+' '+r.stdout+' '+r.stderr);
 return r.stdout
}
const gate='reports/optimizer.json';
fs.mkdirSync('reports',{recursive:true});
write(gate,{status:'BLOCKED',deploy:false});
try{
 let root='reports/demo/';
 // All input imports stay offline. Refuse to turn a partially evaluated dataset into a pass.
 if(input){
  run(['run.js',input],1);root='reports/import/';
  const g=read(root+'gate.json');
  if(g.stage!=='FLOW'||!g.reasons.includes('custom data evaluated at span level only; business replay adapter required'))throw Error(JSON.stringify(g));
 }else run(['run.js']);
 const audit=JSON.parse(run(['tests/direct-audit.js']));
 assert(audit.length===5&&audit.every(x=>x.ok));write(root+'direct-audit.json',audit);
 const g=read(root+'gate.json');
 if(!input){
  assert.equal(g.status,'DEMO_PASS');
  run(['run.js','--fault'],1);
  const f=read('reports/fault/gate.json');
  assert(f.status==='BLOCKED'&&f.reasons.includes('flow mismatch'));
 }
 const grades=read(root+'metrics.json').metrics, paths=read(root+'paths31.json').results;
 const rows=Object.entries(grades).map(([k,v])=>'| '+[k,v.n,v.base.recall3,v.history.recall3,v.ranked.recall3,v.suggestions.issued,v.suggestions.wrong].join(' | ')+' |');
 const summary={status:input?'IMPORT_BLOCKED':'DEMO_PASS',deploy:false,reasons:g.reasons,folder:root,checks:audit.length,wrong:grades.all.suggestions.wrong};
 const result=['# Atlas 4.2 离线评测',summary.status+'　｜　禁止生产发布',...g.reasons,
 '| 类别 | 样本 | 基础 R@3 | 历史 R@3 | 融合 R@3 | 建议数 | 错建议 |\n|---|---:|---:|---:|---:|---:|---:|\n'+rows.join('\n'),
 '## 候选动作',...['candidate','suggestions','downshift'].map(k=>{let a=read(root+k+'.json');let c={};for(const x of a.actions||a)c[x.action]=(c[x.action]||0)+1;return k+'　'+JSON.stringify(c)}),
 '## 内置路径回放（固定演示数据）',...Object.entries(paths).map(([k,v])=>k+'　'+v.decision+'　'+(v.primary||'')),
 '内置直达用例通过 '+audit.length+' 项。详见 direct-audit.json。未执行真实模型或生产查询。'];
 fs.writeFileSync(root+'汇总.md',result.join('\n\n'));
 write(gate,summary);console.log(summary);
 if(input)process.exitCode=1;
}catch(e){write(gate,{status:'BLOCKED',deploy:false,error:e.message});throw e}

const fs=require('node:fs'),path=require('node:path'),A=require('node:assert/strict'),cp=require('node:child_process');
const stats=require('./stats'),simulate=require('./simulate');
const demo=!process.argv[2]||process.argv[2]==='--fault',fault=process.argv[2]==='--fault'?'operator':'',src=demo?path.join(__dirname,'fixtures/sample.json'):path.resolve(process.argv[2]);
const out=path.join(__dirname,'reports',fault?'fault':demo?'demo':'import');
fs.mkdirSync(out,{recursive:true});
function save(k,v){fs.writeFileSync(path.join(out,k+'.json'),JSON.stringify(v,null,2));}
const gate={stage:'START',status:'BLOCKED',deploy:false,reasons:[]};save('gate',gate);
try{
 gate.stage='BUILD';
 require('./build');
 gate.stage='AGENT';
 const asset=JSON.parse(cp.execFileSync(process.execPath,[path.join(__dirname,'tests/agent.js')],{encoding:'utf8'}));
 save('agent',asset);A(asset.passed>=22);
 save('agent-demo',JSON.parse(cp.execFileSync(process.execPath,[path.join(__dirname,'tools/agent.js')],{encoding:'utf8'})));
 gate.stage='TRAIN';
 const fixture=JSON.parse(fs.readFileSync(path.join(__dirname,'fixtures/sample.json')));
 const data=JSON.parse(fs.readFileSync(src)),built=stats.build(data);
 save('candidate',built);
 gate.stage='EVALUATE';
 const evaluation=stats.evaluate(data,built.shard);save('metrics',evaluation);
 for(const [kind,m] of Object.entries(evaluation.metrics)){
  if(m.ranked.recall3<Math.max(m.base.recall3,m.history.recall3))gate.reasons.push(kind+' regression');
  if(m.suggestions.wrong)gate.reasons.push(kind+' wrong suggestion');
 }
 if(data.previous){
  const prev=stats.evaluate(data,data.previous);save('previous',prev);
  const diff=[];
  for(const [k,v] of Object.entries(evaluation.metrics)){
   const b=prev.metrics[k];
   if(v.ranked.recall3<b.ranked.recall3||v.suggestions.wrong>b.suggestions.wrong)gate.reasons.push(k+' prior version regression');
  }
  for(const k of new Set([...Object.keys(data.previous.entries),...Object.keys(built.shard.entries)])){
   const before=data.previous.entries[k]||[],after=built.shard.entries[k]||[];
   if(JSON.stringify(before)!==JSON.stringify(after))diff.push({key:JSON.parse(k),before,after});
  }
  save('changes',diff);
 }
 gate.stage='DETERMINISTIC';
 const flow=JSON.parse(cp.execFileSync(process.execPath,[path.join(__dirname,'tests/integration.js')],{encoding:'utf8'}));
 save('deterministic',flow);A(flow.passed>=29);
 save('downshift',require('./downshift')(data.calls|| (demo?require('./fixtures/calls.json'):[])));
 gate.stage='SEMANTIC';
 const semantic=JSON.parse(cp.execFileSync(process.execPath,[path.join(__dirname,'tests/semantic.js')],{encoding:'utf8'}));
 save('semantic',semantic);A(semantic.passed>=27);
 const ideas=require('./mine')(data.questions||(demo?require('./fixtures/questions.json'):[]));
 save('suggestions',ideas);
 if(demo)A.deepEqual(ideas.map(x=>x.action),['REVIEW_ALIAS','CHECK_CONFLICT']);
 gate.stage='GRAPH';
 const g=JSON.parse(cp.execFileSync(process.execPath,[path.join(__dirname,'tests/graph.js')],{encoding:'utf8'}));
 save('graph',g);save('evaluation-input',g.examples);
 A(g.passed>=31&&g.metrics.complete===1&&!g.metrics.wrong);
 if(!demo&&data.graphCases){
  const x=require('./tools/grade').batch(data.graphCases);save('import-graph',x);
  if(x.wrong||x.complete<1)gate.reasons.push('graph mismatch');
 }
 gate.stage='COMPAT';
 for(const name of ['atlas3','demo']){
  const text=cp.execFileSync(process.execPath,[path.join(__dirname,'tests',name+'.js')],{encoding:'utf8'});
  const report=JSON.parse(text); save(name==='demo'?'paths31':'contracts30',report);
 }
 gate.stage='FLOW';
 const shard=demo?built.shard:stats.build(fixture).shard;
 const sim=simulate(shard,fault);save('flow',sim);
 if(!sim.ok)gate.reasons.push('flow mismatch');
 if(!demo)gate.reasons.push('custom data evaluated at span level only; business replay adapter required');
 if(!gate.reasons.length)gate.status='DEMO_PASS';
}catch(e){gate.reasons.push(e.message);}
save('gate',gate);console.log(gate);if(gate.reasons.length)process.exitCode=1;

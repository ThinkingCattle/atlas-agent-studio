import fs from 'node:fs';
const read=f=>JSON.parse(fs.readFileSync('results/'+f+'.json','utf8'));
const {full,short,adaptive}=read('replay'), risk=read('risk');
const r=read('audit.recall');
const clean=s=>String(s).replaceAll('|','·').replaceAll('\n',' / ');
const plan=p=>[p.measure,p.operation,p.month].join(' / ');
let md='# Atlas | English case review\n\nThese 12 known paraphrases are a diagnostic set. Strict success requires the correct measure, operation, period and evidence-backed answer. Each case uses the same synthetic enterprise and the 2026-12-18 snapshot. The guard is a later intervention. It does not alter historical scores.\n\n';
md+='|Case|47 cards|8 cards|Selective rewrite|Later guard on 8 cards|\n|---|---|---|---|---|\n';
for(const [i,v] of short.data.entries()){
 const grade=x=>x.strict?'Pass':x.resultMatch?'Right answer, wrong plan':x.answer.status==='COMPLETE'?'Wrong answer':'Stopped';
 md+='|'+[v.id,...[full,short,adaptive].map(a=>grade(a.data[i])),risk.guarded[i].decision].join('|')+'|\n';
}
for(const [i,v] of short.data.entries()){
 md+='\n## '+v.id+'. '+v.question+'\n\n';
 md+='**Reference**  '+v.reference.message+'\n\n';
 md+='**Ranked candidates**  '+r[i].shortlist.join(', ')+'. Relative gap '+r[i].gap+'.\n\n';
 md+='|Run|Plan|Answer|Engine|Model tokens|Model seconds|\n|---|---|---|---|---:|---:|\n';
 md+='|Reference|'+plan(v.expectedPlan)+'|'+clean(v.reference.message)+'| | | |\n';
 for(const [label,x] of [['All 47',full.data[i]],['Shortlist',v],['Selective rewrite',adaptive.data[i]]]){
  if(label==='Selective rewrite'&&!x.hint)continue;
  md+='|'+[label,plan(x.plan),clean(x.answer.message||x.answer.code),x.trace?.receipts[0].route??'Stopped',x.tokens,(x.modelMs/1000).toFixed(2)].join('|')+'|\n';
 }
 if(adaptive.data[i].hint)md+='\nExperimental retrieval hint — '+clean(adaptive.data[i].hint)+'.\n';
 if(v.trace.receipts[0].sampleOnly.length)md+='\nThe fixture relies on observed relationship cardinalities for '+v.trace.receipts[0].sampleOnly.join(', ')+'. These need explicit review before deployment.\n';
}
fs.writeFileSync('Case-Review.md',md);

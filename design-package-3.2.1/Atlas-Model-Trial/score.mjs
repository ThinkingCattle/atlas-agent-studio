// Run only after the model has written one immutable result per question.
// No model or network calls here. The engine never loads this evaluator.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {isDeepStrictEqual as same} from 'node:util';
import {createHash} from 'node:crypto';
const hash=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const load=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const input=load('inputs.json'),refs=load('reference.json');
const metric='bill out tax paid refund open usage free avg netpaid bill usage'.split(' ');
const gold=refs.map((r,i)=>({...r,question:input[i].question,plan:{measure:metric[i],operation:i===10?'explain':i===11?'top_person':'value',month:i===10?'2026-12':'2026-11'}}));
assert.equal(gold.length,12);
const files=process.argv.slice(2);
if(!files.length)throw Error('Pass the names of completed .jsonl result files');
const reports=[];
for(const f of files){
 const cfg=load(f.replace(/\.jsonl$/,'.config.json'));
 assert.equal(cfg.questionHash,hash(input));
 assert.equal(cfg.signature,hash([cfg.system,cfg.schema,input]));
 const lines=fs.readFileSync(f,'utf8').trim().split('\n').map(JSON.parse);
 assert.equal(lines.length,input.length,'Incomplete run');
 const rows=lines.map((r,i)=>{
 const key=gold[i];assert.equal(r.id,key.id);assert.equal(r.question,key.question);assert.equal(r.model,cfg.model);
 const resultMatch=same(r.output,key.expected)&&!!r.evidence;
 const planMatch=same(r.plan,key.plan);
 return {...r,reference:key.expected,expectedPlan:key.plan,measureMatch:r.plan?.measure===key.plan.measure,operationMatch:r.plan?.operation===key.plan.operation,monthMatch:r.plan?.month===key.plan.month,planMatch,resultMatch,correct:resultMatch&&planMatch};
 });
 const count=pred=>rows.filter(pred).length;
 const total=k=>rows.reduce((n,v)=>n+(v.usage?.[k]||0),0);
 const times=rows.map(x=>x.ms).sort((a,b)=>a-b);
 const stats={model:cfg.model,set:cfg.questionHash,order:cfg.order,n:rows.length,measure:count(r=>r.measureMatch),operation:count(r=>r.operationMatch),month:count(r=>r.monthMatch),plan:count(r=>r.planMatch),output:count(r=>r.resultMatch),exact:count(r=>r.correct),wrongDirect:count(r=>!r.resultMatch&&r.output.status==='COMPLETE'),clarify:count(r=>r.output.status==='CLARIFY'),other:count(r=>!['CLARIFY','COMPLETE'].includes(r.output.status)),promptTokens:total('prompt_tokens'),generatedTokens:total('completion_tokens'),tokens:total('total_tokens'),p50ms:times[Math.ceil(rows.length*.50)-1],p95ms:times[Math.ceil(rows.length*.95)-1],firstMs:rows[0].ms};
 reports.push({stats,rows});
 console.log(stats);
}
const legacy={answers:gold.filter(r=>same(r.legacy,r.expected)).length,wrongDirect:gold.filter(r=>r.legacy.status==='COMPLETE'&&!same(r.legacy,r.expected)).length,clarify:gold.filter(r=>r.legacy.status==='CLARIFY').length};
const out=process.env.REPORT_NAME||'results';
assert(/^[a-z0-9_-]+$/.test(out));
fs.writeFileSync(out+'.json',JSON.stringify({legacy,reports},null,2)+'\n');
const md=s=>String(s).replaceAll('|',' · ').replaceAll('\n',' / ');
let text='# Atlas 语义规划实验\n\n';
text+='来自过拟合审计的 12 个英文口语改写。模型独立读取完整的 47 项英文指标表，判断指标、操作和月份。宿主只接受结构化结果，按授权的模拟企业和数据快照执行查询。每条单独请求，无历史消息，无示范答案。模型调用与评测分文件执行。\n\n';
text+='|模型|指标|操作|月份|整份计划|最终回答|错答|澄清|错误或其他停止|\n|---|---:|---:|---:|---:|---:|---:|---:|---:|\n';
text+='|旧版 0.6B 辅助流程（历史）|—|—|—|—|'+legacy.answers+'/12|'+legacy.wrongDirect+'|'+legacy.clarify+'|0|\n';
for(const {stats:s} of reports)text+='|'+[s.model,...[s.measure,s.operation,s.month,s.plan,s.output].map(x=>x+'/12'),s.wrongDirect,s.clarify,s.other].join('|')+'|\n';
text+='\n|模型|回报输入 token|生成 token|单题平均总 token|P50 秒|P95 秒|首题秒|\n|---|---:|---:|---:|---:|---:|---:|\n';
for(const {stats:s} of reports)text+='|'+[s.model,s.promptTokens,s.generatedTokens,(s.tokens/s.n).toFixed(1),...[s.p50ms,s.p95ms,s.firstMs].map(x=>(x/1000).toFixed(2))].join('|')+'|\n';
text+='\nP95 使用最近秩法，12 条时等于最大值。单题耗时含本地推理及数据查询，不含服务启动。模型服务缓存了公共前缀。输入 token 按接口回报汇总，不能直接推算云端费用。\n\n';
text+='## 解释边界\n\n旧版使用词典、正则和模型协助。此次直接让模型选计划，所有题目共享一份按 ID 字母排序的候选表和人工编写的英文指标说明。表中没有问题或答案映射。旧版与新实验的差异包含多项流程改动。两个新实验若使用同一签名，可直接比较两种模型配置，但量化方式和模型版本不同。测试题已公开，样本经过挑选，且提示说明是在已知问题背景下编写。结果仅说明这些表达在当前配置下的表现，不能外推客户准确率。\n\n';
text+='本实验只支持预先审核的企业级合成问题。未通过 Studio 全链路，未验证跨部门身份、对话、并发或生产数据。答复必须与事先准备的标准结果严格一致且有查询证据。澄清和接口失败均记为未通过。请勿把实验脚本接入面向客户的请求入口。\n\n';
for(const {stats,rows} of reports){
 text+='## '+stats.model+'\n\n|编号|英文原问|模型指标 / 操作 / 账期|实际返回|标准答案|结果|\n|---|---|---|---|---|---|\n';
 for(const r of rows)text+='|'+[r.id,r.question,r.plan?[r.plan.measure,r.plan.operation,r.plan.month].join(' / '):r.error,r.output.message??r.output.status,r.reference.message,r.correct?'通过':'未通过'].map(md).join('|')+'|\n';
 text+='\n';
}
fs.writeFileSync(out+'.md',text);

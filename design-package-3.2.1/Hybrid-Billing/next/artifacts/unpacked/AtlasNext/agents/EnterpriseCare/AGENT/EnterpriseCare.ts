const stage: string = event;
if (stage === 'beforeRun' && (typeof input !== 'string' || !input.trim())) throw Error('问题不能为空');
if (stage === 'beforeTool' && tool === 'atlas_query' && typeof input.query !== 'string') throw Error('缺少原始问题');
if ((stage === 'afterTool' && tool === 'atlas_query') || stage === 'afterRun') {
 if (!input || !input.status) throw Error('未收到终态');
 if (input.status === 'COMPLETE' && (!input.mode || !input.metric || !input.tree || !input.subject || !input.periods.length)) throw Error('缺少证据范围');
 if (input.status === 'COMPLETE' && (typeof input.verified !== 'number' || !input.message))throw Error('缺少执行证据');
 if (input.statementStatus==='PARTIAL' && (input.delta||input.buckets.some(function(b){return b.total!==undefined;})))throw Error('缺户不得合计');
 if (input.rows && input.limit && input.rows.length>input.limit) throw Error('超过排名上限');
 if (input.status !== 'COMPLETE' && (input.value != null || input.result != null || input.delta != null)) throw Error('非成功状态不得泄露金额');
}
return input;
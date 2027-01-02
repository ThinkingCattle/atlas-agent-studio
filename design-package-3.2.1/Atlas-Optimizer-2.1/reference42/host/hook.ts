// Trusted host only. Never merge tool arguments into Auth.
type Auth = {tenant:string; subject:string; department:string; read:boolean; deptRead:boolean;
 task:string; revision:number; scopeVersion:string; schema:string; timezone:string; ticket:string};
export function beforeTool(auth:Auth,args:{query:string},anchorMs:number){
 if(!auth.read || !Number.isSafeInteger(anchorMs) || !Number.isSafeInteger(auth.revision) ||
   ![auth.tenant,auth.subject,auth.department,auth.task,auth.scopeVersion,auth.schema,auth.timezone,auth.ticket].every(x=>typeof x==='string'&&x.trim()))throw Error('AUTH_CONTEXT');
 if(!args||Object.keys(args).length!==1||typeof args.query!=='string'||!args.query.trim()||args.query.length>1500)throw Error('INPUT');
 const parts=new Intl.DateTimeFormat('en-CA',{timeZone:auth.timezone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(anchorMs));
 const get=(key:string)=>parts.find(x=>x.type===key)!.value;
 const today=[get('year'),get('month'),get('day')].join('-');
 return {query:args.query.trim(),ctx:{...auth,anchorMs,today,currency:'CNY',calendar:'natural',rule:'approved-cny.v1'}};
}
export function afterTool(output:unknown,sealed:boolean){
 if(!sealed||!output||typeof output!=='object')throw Error('UNTRUSTED');
 const o=output as Record<string,unknown>;
 if(!['DENY','FAILED','REVIEW','CLARIFY','COMPLETE'].includes(String(o.status)))throw Error('STATE');
 const text=JSON.stringify(o);
 if(encodeURIComponent(text).replace(/%../g,'_').length>4096)throw Error('LIMIT');
 return JSON.parse(text);
}

// Reference boundary only. Private calls originate on the trusted host.
export interface Context {tenant:string; subject:string; read:boolean; ticket:string}
export interface Statement {text:string;params:Record<string,number|string>}
export interface Receipt {ticket:string;tenant:string;cap:string;complete:boolean;rows:Array<Record<string,string|number>>}
export interface LocalPort {
  preflight(ctx:Context,plan:unknown,cmd:Statement):boolean
  allow(ctx:Context,cap:string,ir:unknown):boolean
  read(ctx:Context,cap:string,request:Statement|{tenant:string}):Receipt
}
// On a node-based platform use these jobs across workflow steps, not promises in ES5.
export interface Job {
  traceId:string; jobId:string; taskRevision:number; planRef:string; cap:string;
  scopeVersion:string; schemaVersion:string; policyVersion:string; deadlineMs:number;
}
export interface CheckedReceipt extends Receipt {
  job:Job; complete:boolean; snapshot:string; expiresAt:number; grain:string; truncated:boolean;
}

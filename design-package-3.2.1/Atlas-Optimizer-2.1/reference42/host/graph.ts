// Private adapter spec. Not a driver. Never deserialize authorization from tool input.
export type Ctx={tenant:string;subject:string;department:string;ticket:string;task:string;revision:number;
 scopeVersion:string;schema:string;timezone:string;today:string;anchorMs:number;read:boolean;deptRead:boolean;currency:string;calendar:string};
export type Pool={entities:string[];attributes:string[];edges:string[];values:string[]};
export type Lookup={status:"LOOKUP";scope:string;ir:Record<string,unknown>};
export type Evidence={scope:string;version:string;snapshot:string;role:"orderSupplier";sameGrain:boolean;currentField:boolean;currentNode:boolean;enabled:string[];pool:Pool};
export type Job={status:"READ";version:string;scope:string;snapshot:string;path:string;cap:string;graph:Pool;ir:Record<string,unknown>;statement:{text:string;params:Record<string,string|number|string[]>}};
export type Receipt=Pick<Job,"scope"|"version"|"snapshot"|"cap">&{success:boolean;full:boolean;grain:"orderId";unit:"CNY_FEN";expires:number;rows:Array<{orderId:string;orderNo:string;supplierName:string;amountFen:number}>};
export interface PrivateGraphPort {
 lookupGraph(ctx:Ctx,q:Lookup):Evidence;
 permit(ctx:Ctx,job:Job):boolean;
 preflightJob(ctx:Ctx,job:Job):boolean;
 execute(ctx:Ctx,job:Job):Receipt;
 now():number;
}

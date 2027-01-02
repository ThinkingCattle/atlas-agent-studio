/* ES5 reference. Host callbacks are private. No user-supplied IR or Cypher. */
var Atlas3 = (function () {
    "use strict";
    function result(status, route, reason) {
        return {status:status, route:route, reason:reason};
    }
    function plan(q) {
        var m, ir = {schema:"po.v1", grain:"orderId", filters:[], relation:null, output:"orders"};
        function eq(k,v) {ir.filters.push([k,"EQ",v]);}
        if (q==="查询我的待审批订单") {
            eq("approver","SELF"); eq("approval","PENDING");
            return {route:"L1", template:"myPending.v1", ir:ir};
        }
        m=/^查询(我的待审批|已审批)(且未付款)?(?:且金额超过([1-9][0-9]{0,7})(万)?元)?的?采购订单(并返回供应商名称)?$/.exec(q);
        if(m) {
            if(m[1]==="我的待审批") {eq("approver","SELF");eq("approval","PENDING");}
            else {eq("approval","APPROVED");}
            if(m[2]) {eq("payment","UNPAID");}
            if(m[3]) {ir.filters.push(["amount","GT",Number(m[3])*(m[4]?10000:1)]);}
            if(m[5]) {ir.relation="order_supplier";ir.output="ordersWithSupplier";}
            return {route:"L2",ir:ir};
        }
        if(q==="按供应商统计已审批采购订单金额") {
            eq("approval","APPROVED");ir.relation="order_supplier";
            ir.output="sumCny";ir.grain="supplierId";
            return {route:"L3",metric:"approvedCny.v1",ir:ir};
        }
        if(q==="查询已审批且有逾期记录的采购订单") {
            eq("approval","APPROVED");ir.output="orderIds";
            return {route:"L4",ir:ir,other:"overdueOrderIds.v1",merge:"INTERSECT_DISTINCT_orderId"};
        }
        if(q==="查询有问题的订单")return result("CLARIFY","L5","请指定问题类型，例如付款逾期或交付逾期。");
        return result("REVIEW","L5","UNSUPPORTED_EXPRESSION");
    }
    function compile(ir,c) {
        var match="MATCH (o:PurchaseOrder)", w=["o.tenantId = $tenant"], p={tenant:c.tenant,cap:101};
        var fields={approval:"approvalStatus",payment:"paymentStatus",approver:"approverId",amount:"amountCny"};
        var ret="o.id AS orderId, o.amountCny AS amountCny ORDER BY orderId";
        if(ir.relation==="order_supplier"){
            match+="-[:BELONGS_TO]->(s:Supplier)";w.push("s.tenantId = $tenant");
        }
        ir.filters.forEach(function(f,i){
            var key="v"+i;
            if(!Object.prototype.hasOwnProperty.call(fields,f[0])||f[1]!== (f[0]==="amount"?"GT":"EQ"))throw Error("FILTER");
            w.push("o."+fields[f[0]]+(f[1]==="GT"?" > $":" = $")+key);
            p[key]=f[0]==="approver"?c.subject:f[2];
        });
        if(ir.output==="ordersWithSupplier")ret="o.id AS orderId, o.amountCny AS amountCny, s.name AS supplierName ORDER BY orderId";
        if(ir.output==="sumCny")ret="s.id AS supplierId, sum(o.amountCny) AS sumCny ORDER BY supplierId";
        if(ir.output==="orderIds")ret="DISTINCT o.id AS orderId ORDER BY orderId";
        return {text:match+" WHERE "+w.join(" AND ")+" RETURN "+ret+" LIMIT $cap",params:p};
    }
    function valid(rows,kind){
        var seen=Object.create(null),id=kind==="sumCny"?"supplierId":"orderId";
        var keys={orders:"amountCny,orderId",ordersWithSupplier:"amountCny,orderId,supplierName",orderIds:"orderId",sumCny:"sumCny,supplierId"};
        return Array.isArray(rows)&&rows.length<=100&&rows.every(function(x){
            if(!x||Object.keys(x).sort().join(",")!==keys[kind]||typeof x[id]!=="string"||!x[id]||seen[x[id]])return false;
            seen[x[id]]=true;
            return Object.keys(x).every(function(k){
                return k==="amountCny"||k==="sumCny"?typeof x[k]==="number"&&isFinite(x[k]):typeof x[k]==="string";
            });
        });
    }
    function run(query,c,host) {
        var t,cmd,rows,other,ids,route="ENTRY";
        if(!c||c.read!==true||!c.tenant||!c.subject||!c.ticket)return result("DENY",route,"SCOPE");
        if(typeof query!=="string"||query.length>1500)return result("REVIEW",route,"INPUT");
        if(/删除|修改|取消|新增/.test(query))return result("DENY",route,"READ_ONLY");
        t=plan(query.trim());if(t.status)return t;
        route=t.route;
        function checked(cap,request,kind) {
            var r;
            if(host.allow(c,cap,t.ir)!==true)throw Error("DENY");
            r=host.read(c,cap,request);
            if(!r||r.ticket!==c.ticket||r.cap!==cap||r.complete!==true||r.tenant!==c.tenant||!valid(r.rows,kind))throw Error("RECEIPT");
            return r.rows;
        }
        try{
            cmd=compile(t.ir,c);
            if(host.preflight(c,t,cmd)!==true)return result("REVIEW",route,"PREFLIGHT");
            rows=checked("graph.po.v1",cmd,t.ir.output);
            if(t.other){
                other=checked(t.other,{tenant:c.tenant},"orderIds");
                ids=Object.create(null);other.forEach(function(r){ids[r.orderId]=true;});
                rows=rows.filter(function(r){return ids[r.orderId]===true;});
            }
            return {status:"COMPLETE",route:route,grain:t.ir.grain,count:rows.length,rows:rows};
        } catch(e){
            if(e.message==="DENY")return result("DENY",route,"CAPABILITY");
            return result(e.message==="RECEIPT"?"REVIEW":"FAILED",route,e.message==="RECEIPT"?"RECEIPT":"HOST_ERROR");
        }
    }
    return {run:run};
}());
if(typeof module!=="undefined"&&module.exports)module.exports=Atlas3;

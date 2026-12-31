/* ES5. Offline advice only. Inputs are validated, normalized read contracts from the host. */
var PathAdvisor = (function () {
    "use strict";
    function map(){return Object.create(null);}
    function key(o){
        if(Array.isArray(o))return "["+o.map(key).join(",")+"]";
        if(o&&typeof o==="object")return "{"+Object.keys(o).sort().map(function(k){return JSON.stringify(k)+":"+key(o[k]);}).join(",")+"}";
        return JSON.stringify(o);
    }
    function requireFields(o,s){
        s.split(" ").forEach(function(k){if(!o||typeof o[k]!=="string"||!o[k].trim())throw Error("Missing "+k);});
    }
    function task(x){
        requireFields(x,"goal grain projection logic timeRule metric role orderRule policy schema");
        return key(x);
    }
    function scope(x){
        requireFields(x,"tenant permission state scale freshness version");
        return key(x);
    }
    function compare(rows,gold,ordered){
        if(!Array.isArray(rows)||!Array.isArray(gold))return false;
        function normalized(a){var b=a.map(key);return key(ordered?b:b.sort());}
        return normalized(rows)===normalized(gold);
    }
    function discover(history){
        var all=map();
        history.forEach(function(h){
            if(h.confirmed!==true)return;
            requireFields(h,"path trace");
            var k=task(h.contract),f=all[k]||(all[k]={contract:h.contract,paths:map(),segments:map()});
            var s=scope(h.context),seg=f.segments[s]||(f.segments[s]={context:h.context,paths:map()});
            f.paths[h.path]=1;
            (seg.paths[h.path]||(seg.paths[h.path]=map()))[h.trace]=1;
        });
        return Object.keys(all).map(function(k){
            var f=all[k],paths=Object.keys(f.paths).sort();
            return {contract:f.contract,paths:paths,multiple:paths.length>1,segments:Object.keys(f.segments).map(function(i){
                var z=f.segments[i],counts=map(),a=Object.keys(z.paths);
                a.forEach(function(p){counts[p]=Object.keys(z.paths[p]).length;});
                return {context:z.context,traces:counts,missing:paths.filter(function(p){return a.indexOf(p)<0;})};
            })};
        });
    }
    function evaluate(f,cases,minCases,tolerance){
        if(!(minCases>=1&&minCases%1===0&&tolerance>=0&&tolerance<1))throw Error("Config");
        var k=task(f.contract),paths=f.paths;
        if(!f.multiple)return {decision:"SINGLE"};
        var segments=f.segments.map(function(seg){
            var seen=map(),s=scope(seg.context);
            var batch=cases.filter(function(c){return task(c.contract)===k&&scope(c.context)===s;});
            batch.forEach(function(c){
                requireFields(c,"id inputRef snapshot");
                var id=key([c.inputRef,c.snapshot]);
                if(seen[id]||c.reviewed!==true||!Array.isArray(c.gold)||typeof c.ordered!=="boolean")throw Error("Invalid or duplicate benchmark");
                seen[id]=true;
            });
            var stats=paths.map(function(p){
                var ms=[],bad=0,missing=0,blocked=0;
                batch.forEach(function(c){
                    var r=c.runs&&c.runs[p];
                    if(!r||r.inputRef!==c.inputRef||r.snapshot!==c.snapshot||r.path!==p){missing++;return;}
                    if(r.eligible===false){blocked++;return;}
                    if(r.eligible!==true||r.authorized!==true||r.status!=="COMPLETE"||r.full!==true||
                      !compare(r.rows,c.gold,c.ordered)||typeof r.ms!=="number"||!isFinite(r.ms)||r.ms<=0){bad++;return;}
                    ms.push(r.ms);
                });
                ms.sort(function(a,b){return a-b;});
                return {path:p,missing:missing,blocked:blocked,bad:bad,valid:ms.length,
                    p95:ms.length?ms[Math.ceil(ms.length*0.95)-1]:null,
                    ok:ms.length===batch.length&&batch.length>=minCases};
            });
            var valid=stats.filter(function(a){return a.ok;}).sort(function(a,b){return a.p95-b.p95;});
            var best=valid[0],ready=batch.length>=minCases&&!stats.some(function(a){return a.missing;});
            return {context:seg.context,n:batch.length,stats:stats,ready:ready,best:best?best.path:null,
                allowed:valid.filter(function(a){return a.p95<=best.p95*(1+tolerance);}).map(function(a){return a.path;})};
        });
        var candidates=paths.filter(function(p){return segments.every(function(z){return z.allowed.indexOf(p)>=0;});});
        function regret(p){
            return Math.max.apply(null,segments.map(function(z){
                function time(q){return z.stats.filter(function(a){return a.path===q;})[0].p95;}
                return time(p)/time(z.best)-1;
            }));
        }
        candidates.sort(function(a,b){return regret(a)-regret(b);});
        var d=segments.some(function(z){return !z.ready;})?"MORE_REPLAY":segments.some(function(z){return !z.best;})?"REVIEW":candidates.length?"UNIFY_CANDIDATE":"SPLIT";
        return {decision:d,primary:d==="UNIFY_CANDIDATE"?candidates[0]:null,segments:segments};
    }
    return {discover:discover,evaluate:evaluate};
}());
if(typeof module!=="undefined"&&module.exports)module.exports=PathAdvisor;

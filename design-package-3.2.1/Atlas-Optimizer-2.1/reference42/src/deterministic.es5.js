var Deterministic=(function(){
 "use strict";
 function requireOk(ok,msg){if(!ok)throw Error(msg);}
 function pad(x){return (x<10?"0":"")+x;}
 function date(y,m,d){return new Date(Date.UTC(y,m,d)).toISOString().slice(0,10);}
 function parts(s){
  requireOk(typeof s==="string"&&/^[1-9]\d{3}-\d\d-\d\d$/.test(s),"DATE");
  var p=s.split("-").map(Number);p[1]--;
  requireOk(date(p[0],p[1],p[2])===s,"DATE");return p;
 }
 function period(today,name){
  var p=parts(today),y=p[0],m=p[1],d=p[2],q=Math.floor(m/3)*3,
      w=(new Date(Date.UTC(y,m,d)).getUTCDay()+6)%7,a,b;
  if(name==="今天"||name==="昨天"||name==="最近7天"){
   a=date(y,m,d-(name==="昨天"?1:name==="最近7天"?6:0));b=date(y,m,d+(name==="昨天"?0:1));
  }else if(name==="本周"||name==="上周"){
   d-=w+(name==="上周"?7:0);a=date(y,m,d);b=date(y,m,d+7);
  }else if(name==="本月"||name==="上个月"||name==="上月"){
   if(name!=="本月")m--;a=date(y,m,1);b=date(y,m+1,1);
  }else if(name==="本季度"||name==="上季度"){
   if(name==="上季度")q-=3;a=date(y,q,1);b=date(y,q+3,1);
  }else if(name==="今年"||name==="去年"){
   if(name==="去年")y--;a=date(y,0,1);b=date(y+1,0,1);
  }else throw Error("PERIOD");
  return {start:a,endExclusive:b};
 }
 function peer(r){
  function back(s){var p=parts(s);requireOk(p[2]===1,"FULL_MONTHS_ONLY");return date(p[0]-1,p[1],1);}
  return {start:back(r.start),endExclusive:back(r.endExclusive)};
 }
 function previousWorkday(s,calendar){
  var p=parts(s),i,x;
  for(i=1;i<=31;i++){
   x=date(p[0],p[1],p[2]-i);
   requireOk(calendar&&(calendar[x]===true||calendar[x]===false),"CALENDAR_GAP");
   if(calendar[x])return x;
  }throw Error("CALENDAR_LIMIT");
 }
 // Max 899,999,999,999 cents per operand. x10000 and rounding remain exact.
 function amount(text){
  var m=typeof text==="string"&&/^(0|[1-9]\d{0,10})(?:\.(\d+))?(亿|万)?元?$/.exec(text);
  requireOk(m,"AMOUNT");
  var n=m[3]==="亿"?10:m[3]==="万"?6:2,f=m[2]||"";
  requireOk(f.length<=n,"PRECISION");
  var value=Number(m[1]+(f+"0000000000").slice(0,n));
  return check(value);
 }
 function check(x){requireOk(typeof x==="number"&&Math.floor(x)===x&&Math.abs(x)<900000000000,"RANGE");return x;}
 function fixed(x){var n=Math.abs(check(x));return (x<0?"-":"")+Math.floor(n/100)+"."+pad(n%100);}
 function round(n,d){
  var a=Math.abs(n),r=a%d;
  return (n<0?-1:1)*((a-r)/d+(r*2>=d?1:0));
 }
 function calc(op,values){
  requireOk(Array.isArray(values)&&values.length>0&&values.length<=1000,"INPUT");
  var a=values.map(check),v,unit="CNY";
  if(op==="SUM"||op==="AVG") {
   v=a.reduce(function(x,y){return check(x+y);},0);if(op==="AVG")v=round(v,a.length);
  }else{
   requireOk(a.length===2,"ARITY");
   if(op==="SUB")v=check(a[0]-a[1]);
   else{
    requireOk(op==="RATIO"||op==="GROWTH_RATE","FORMULA");
    requireOk(a[1]>0,"NONPOSITIVE_BASE");
    unit="PERCENT";v=round(check(op==="RATIO"?a[0]:a[0]-a[1])*10000,a[1]);
   }
  }
  return {unit:unit,value:fixed(v)};
 }
 return {period:period,peer:peer,previousWorkday:previousWorkday,amount:amount,fixed:fixed,calc:calc};
}());
if(typeof module!=="undefined"&&module.exports)module.exports=Deterministic;

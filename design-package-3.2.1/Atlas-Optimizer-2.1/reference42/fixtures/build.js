const fs=require("fs"),history=[],cases=[];
function h(term,kind,id,scene,parent,n,rejected=[]){
 for(let i=0;i<n;i++)history.push({trace:"h"+history.length,split:"train",confirmed:true,day:"2026-12-01",term,kind,id,scene,parent,rejected});
}
h("采购单","entity","PO","采购","",4,["PR"]);
h("采购单","entity","PR","申请","",7,["PO"]);
h("总额","attr","PO.amount","采购","PO",5,["PO.paid"]);
h("总额","attr","PO.paid","付款","PO",8,["PO.amount"]);
h("单子","entity","PO","采购","",2);
h("时间","attr","PO.created","采购","PO",4,["PO.paidAt"]);
h("时间","attr","PO.paidAt","采购","PO",4,["PO.created"]);
h("订单","entity","PO","采购","",3);
h("订单","entity","PR","采购","",3);
history.push(history[0],{...history[1],trace:"unreviewed",confirmed:false},{...history[1],trace:"expired",day:"2024-01-01"});
function t(term,kind,scene,parent,allowed,gold,base=[]){cases.push({trace:'t'+cases.length,term,kind,scene,parent,allowed,gold,base});}
t("采购单","entity","采购","",["PO","PR"],"PO",["PR"]);
t("采购单","entity","申请","",["PO","PR"],"PR");
t("总额","attr","采购","PO",["PO.amount","PO.paid"],"PO.amount",["PO.paid"]);
t("总额","attr","付款","PO",["PO.amount","PO.paid"],"PO.paid");
t("单子","entity","采购","",["PO","PR"],"PO");
t("时间","attr","采购","PO",["PO.created","PO.paidAt"],"PO.paidAt");
t("订单","entity","采购","",["PO","PR"],"PR");
t("交付日","attr","采购","PO",["PO.delivery"],"PO.delivery",["PO.delivery"]);
fs.writeFileSync(__dirname+'/sample.json',JSON.stringify({tenant:"demo",schema:"po.v1",asOf:"2026-12-24",history,cases},null,2));
const sample=JSON.parse(fs.readFileSync(__dirname+'/sample.json'));
sample.previous=require('../stats').build({...sample,history:history.slice(0,11)}).shard;
fs.writeFileSync(__dirname+'/sample.json',JSON.stringify(sample,null,2));

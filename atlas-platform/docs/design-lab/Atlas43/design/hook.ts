// 演示 Hook 由 Studio 包装成函数，只检查输入形态。鉴权和轮次一致性必须由可信宿主负责。
const current: string = String(event)
if (current === "beforeRun") {
  if(typeof input!=="string" || !input.trim() || input.length>1500) throw Error("原问为空或过长")
}
if(current==="beforeTool" && /^atlas_(query|plan|catalog)$/.test(tool)){
  if(!input || typeof input.query!=="string" || !input.query.trim() || input.query.length>1500)throw Error("参数缺少原问")
}
if(current==="afterTool" && /^atlas_(query|plan|catalog)$/.test(tool)){
  const valid: boolean = tool==="atlas_catalog" && input.status==="CATALOG" || /^(COMPLETE|REVIEW|DENY|CLARIFY|FAILED)$/.test(input.status)
  if(!valid || encodeURIComponent(JSON.stringify(input)).replace(/%../g,"_").length>4096)throw Error("输出无法交付")
}
return input

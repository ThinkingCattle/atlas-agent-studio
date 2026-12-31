// Atlas 给 Hook 函数体提供 event、input、tool。没有跨请求可变状态。
const name: string = String(event)
const check = (s: unknown): string => {
 if(typeof s!=="string" || s.length>160 || /[\u0000-\u001f]/.test(s.trim()))return "输入格式无效"
 return s.trim()
}
if(name==='beforeRun')return check(input)
if(name==='beforeTool'&&tool==='enterpriseCare')return {query:check(input?.query)}
if(name==='afterRun'){
 const text: string=String(input).trim()
 if(!/^【合成演示 · (OK|PARTIAL|REVIEW|CLARIFY|DENIED|UNAVAILABLE)】/.test(text)||text.length>8000)return '【合成演示 · REVIEW】输出格式异常，请复核。'
 return text
}
return input

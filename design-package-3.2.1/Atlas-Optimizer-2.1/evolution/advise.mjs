import {classify,load,rows,put} from './transfer.mjs'
import {validate} from '../core/portable/adapter.mjs'
import {methods,validKey} from '../core/portable/catalog.mjs'
import assert from 'node:assert/strict'
const [source,packPath,out,projectionPath]=process.argv.slice(2)
const local=load(new URL('./playbook.json',import.meta.url))
const pack=validate(load(packPath))
const counts=new Map()
for(const r of rows(source)){
 const k=classify(r)
 if(k==='OK'||k==='CONTRACT')continue
 counts.set(k,(counts.get(k)||0)+1)
}
if(projectionPath)counts.set('EXTRA_COLUMN',load(projectionPath).withExtra)
const groups=[]
for(const [issue,observations] of counts){
 const rule=local.rules.find(r=>r.issue===issue)
 if(!rule){groups.push({issue,observations,action:'MANUAL_REVIEW'});continue}
 assert(validKey(methods,rule.method))
 const evidence=pack.cards.filter(c=>c.method===rule.method).map(c=>({task:c.task,verdict:c.verdict,fixes:c.fixes,losses:c.losses}))
 groups.push({...rule,observations,evidence,action:'REPLAY_LOCALLY'})
}
put(out,{schema:'atlas.triage.v1',deploy:false,groups})

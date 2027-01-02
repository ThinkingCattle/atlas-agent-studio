const fs=require('node:fs'),a=require('../tests/optimizer.es5.js');
const x=JSON.parse(fs.readFileSync(process.argv[2],'utf8'));
const families=a.discover(x.history);
if(!families.length)throw Error('no reviewed task');
const n=x.minCases??30,t=x.tolerance??0.1;
if(!Number.isInteger(n)||n<1||!Number.isFinite(t)||t<0)throw Error('threshold');
console.log(JSON.stringify(families.map(f=>({contract:f.contract,report:a.evaluate(f,x.cases,n,t)})),null,2));

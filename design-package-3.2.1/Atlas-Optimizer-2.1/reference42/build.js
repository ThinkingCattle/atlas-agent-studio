const fs=require('node:fs'),p=require('node:path');
const src=['atlas','dict','deterministic','workflow'].map(n=>fs.readFileSync(p.join(__dirname,'src',n+'.es5.js'),'utf8').replace(/^if\(typeof module.*$/gm,'')).join('\n');
fs.writeFileSync(p.join(__dirname,'dist/atlas32.es5.js'),src);
fs.writeFileSync(p.join(__dirname,'dist/atlas40.es5.js'),src+'\n'+fs.readFileSync(p.join(__dirname,'src/semantic.es5.js'),'utf8'));
fs.writeFileSync(p.join(__dirname,'dist/atlas41.es5.js'),fs.readFileSync(p.join(__dirname,'dist/atlas40.es5.js'),'utf8')+'\n'+fs.readFileSync(p.join(__dirname,'src/graph.es5.js'),'utf8'));
fs.writeFileSync(p.join(__dirname,'dist/atlas42.es5.js'),fs.readFileSync(p.join(__dirname,'dist/atlas41.es5.js'),'utf8')+'\n'+fs.readFileSync(p.join(__dirname,'src/agent-guard.es5.js'),'utf8'));

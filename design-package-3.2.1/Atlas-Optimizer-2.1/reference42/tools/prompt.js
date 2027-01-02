// Usage: node tools/prompt.js plan payables
const {assemble}=require('./agent');
console.log(JSON.stringify(assemble(process.argv.slice(2)),null,2));

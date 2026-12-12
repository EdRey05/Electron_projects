const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const nodes={};
const element=id=>nodes[id]??={value:'0',checked:true,addEventListener(){},click(){this.onclick()}};
const ctx=vm.createContext({document:{getElementById:element},window:{addEventListener(){}}});
const run=code=>vm.runInContext(code,ctx);
for(const f of ['core.js','viewer.js'])run(fs.readFileSync(f,'utf8'));
ctx.sample={name:'test',sequence:'A',ploc:[1],channels:{A:[0,2,0],C:[0,2,0],G:[0,2,0],T:[0,2,0],extra:[]}};
assert.equal(run('cols=[[0]];visibleTrace(bundle(sample),0,0,1,24).peak'),2);
for(const qv of [['30'],[31,42],[-1],[1.2]]) {
  ctx.sample.qv=qv;
  assert.throws(()=>run('bundle(sample)'),/quality/);
}
for(const qv of [[],[null],[30]]) {
  ctx.sample.qv=qv;
  assert.equal(run('bundle(sample).q.length'),qv.length);
}
assert.throws(()=>run('qualityVector([1],2)'),/quality/);
run('cols=[[0],[-1],[1]];ordered=[{seq:"AA"}];draw=()=>{}');
element('jump').value='2';element('go').onclick();
assert.equal(element('scroll').value,2);
for(const value of ['1.5','0','3','']){
  element('jump').value=value;element('jump').onkeydown({key:'Enter'});
  assert.equal(element('scroll').value,2);
}
run('reads=[100,4000,4000].map(n=>({seq:"A".repeat(n)}));ordered=reads;cols=columns(ordered,true);render=()=>{}');
element('reference').value='1';element('reference').onchange();
assert.equal(run('cols.length'),4000);
assert.equal(element('reference').value,'0');
assert.equal(element('scroll').value,2);
assert.match(element('status').textContent,/limit/);
console.log('Viewer regression checks passed');

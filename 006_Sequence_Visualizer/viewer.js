const el=id=>document.getElementById(id);
const inks={A:'#00835f',C:'#245fba',G:'#282e37',T:'#ce394b'};
let reads=[],ordered=[],cols=[],panels=[];
function bundle(t){
  const {name,sequence:seq,ploc:pos,qv:q,channels}=t;
  if(typeof name!=='string'||typeof seq!=='string'||!seq.length||!Array.isArray(pos)||pos.length!==seq.length||!Array.isArray(q)||!channels)throw Error('Invalid review trace');
  const length=channels.A?.length;
  if(!length||Object.keys(inks).some(b=>!Array.isArray(channels[b])||channels[b].length!==length||!channels[b].every(Number.isFinite))||pos.some((v,i)=>!Number.isInteger(v)||v<0||v>=length||(i&&v<=pos[i-1])))throw Error('Invalid review trace samples or coordinates');
  return {name,seq:seq.toUpperCase(),pos,q,channels};
}
el('files').onchange=async event=>{
  const input=event.target;input.disabled=true;
  try{
    const added=[];
    for(const f of input.files){
      if(f.name.toLowerCase().endsWith('.json')){
        const data=JSON.parse(await f.text());
        if(data.format!=='peak-tracer-review-v1'||!Array.isArray(data.traces))throw Error('Unknown review bundle');
        added.push(...data.traces.map(bundle));
      }else added.push(parseAbi(await f.arrayBuffer(),f.name));
    }
    if(reads.length+added.length>5)throw Error('Open up to five traces. Clear the current comparison to start another.');
    reads.push(...added);refresh();
  }catch(e){el('status').textContent=e.message}
  finally{input.value='';input.disabled=false}
};
function refresh(){
  const select=el('reference'),previous=select.value;
  select.replaceChildren(...reads.map((r,i)=>new Option(r.name,String(i))));
  select.value=previous&&Number(previous)<reads.length?previous:'0';
  for(const id of ['controls','key'])el(id).classList.toggle('hidden',!reads.length);
  el('status').textContent=reads.length+' trace(s) loaded. Add files to compare, or choose a different reference.';
  rebuild();
}
function rebuild(){
  el('panels').replaceChildren();panels=[];cols=[];if(!reads.length)return;
  const ref=Number(el('reference').value);
  ordered=[reads[ref],...reads.filter((_,i)=>i!==ref)];
  try{cols=columns(ordered,el('aligned').checked)}catch(e){el('status').textContent=e.message;el('metrics').textContent='';return}
  for(const [i,r] of ordered.entries()){
    const section=document.createElement('section'),h=document.createElement('h2'),canvas=document.createElement('canvas');
    h.textContent=(i===0?'Reference · ':'')+r.name;
    canvas.setAttribute('aria-label',r.name+' chromatogram');
    section.append(h,canvas);el('panels').append(section);panels.push(canvas);
  }
  el('scroll').value=0;metrics();draw();
}
function metrics(){
  const lines=[];
  if(el('aligned').checked){
    const last=Math.min(1000,ordered[0].seq.length);
    const lo=cols.findIndex(c=>c[0]===99),hi=cols.findIndex(c=>c[0]===last-1);
    if(lo>=0)for(let j=1;j<ordered.length;j++){
      let match=0,sub=0,ins=0,del=0,amb=0;
      for(const c of cols.slice(lo,hi+1)){
        const a=ordered[0].seq[c[0]],b=ordered[j].seq[c[j]];
        if(!a&&!b)continue;
        if(!a)ins++;else if(!b)del++;else if(!'ACGT'.includes(a)||!'ACGT'.includes(b))amb++;else if(a===b)match++;else sub++;
      }
      const total=match+sub+ins+del+amb;
      lines.push(ordered[j].name+' · bp 100–'+last+' · '+(100*match/total).toFixed(2)+'% agreement · '+match+' matches, '+sub+' substitutions, '+ins+' insertions, '+del+' deletions, '+amb+' ambiguous');
    }
  }
  el('metrics').textContent=lines.join('\n');
}
function draw(){
  if(!cols.length)return;
  const step=Number(el('zoom').value),width=panels[0].clientWidth,visible=Math.max(1,Math.floor(width/step)),slider=el('scroll');
  slider.max=Math.max(0,cols.length-visible);
  const start=Number(slider.value),end=Math.min(cols.length,start+visible),dpi=devicePixelRatio||1;
  const refs=cols.slice(start,end).map(c=>c[0]).filter(x=>x>=0);
  el('range').textContent='Columns '+(start+1)+'–'+end+' of '+cols.length+(refs.length?' · reference bp '+(refs[0]+1)+'–'+(refs.at(-1)+1):' · insertion');
  for(const [j,canvas] of panels.entries()){
    const r=ordered[j],ctx=canvas.getContext('2d');canvas.width=Math.round(width*dpi);canvas.height=Math.round(152*dpi);ctx.scale(dpi,dpi);
    let peak=1;const cells=[];
    for(let i=start;i<end;i++){
      const k=cols[i][j],x=(i-start)*step;
      if(k<0){ctx.fillStyle='#eef1f3';ctx.fillRect(x,0,step,148);cells.push(null);continue}
      const center=r.pos[k],lo=k?(r.pos[k-1]+center)/2:Math.max(0,center-(r.pos[1]-center||2)/2);
      const hi=k+1<r.pos.length?(center+r.pos[k+1])/2:Math.min(r.channels.A.length-1,center+(center-r.pos[k-1]||2)/2);
      cells.push({k,x,lo,hi,center});
      for(const signal of Object.values(r.channels))for(let s=Math.floor(lo);s<=Math.ceil(hi);s++)peak=Math.max(peak,signal[s]);
    }
    for(const [base,color] of Object.entries(inks)){
      ctx.beginPath();ctx.strokeStyle=color;ctx.lineWidth=1.6;
      for(const cell of cells){
        if(!cell)continue;
        const {x,lo,hi,center}=cell,y=r.channels[base];
        for(let dx=0;dx<=step;dx++){
          const t=dx/step,s=t<=.5?lo+(center-lo)*2*t:center+(hi-center)*(2*t-1),left=Math.floor(s),f=s-left;
          const intensity=y[left]*(1-f)+(y[Math.min(left+1,y.length-1)]||0)*f;
          ctx[dx?'lineTo':'moveTo'](x+dx,100-84*Math.max(0,intensity)/peak);
        }
      }
      ctx.stroke();
    }
    ctx.textAlign='center';
    for(const cell of cells){
      if(!cell)continue;
      const {k,x}=cell,q=r.q[k],base=r.seq[k],mid=x+step/2;
      ctx.fillStyle=!Number.isFinite(q)?'#e1e6e8':q>=30?'#b8efed':q>=20?'#fff0ab':q>=10?'#ffd5aa':'#ffc9d4';
      ctx.fillRect(x+1,103,step-2,42);ctx.fillStyle=inks[base]||'#4a5360';ctx.font='bold 14px monospace';ctx.fillText(base,mid,119);
      ctx.fillStyle='#334751';ctx.font='11px monospace';ctx.fillText(q??'–',mid,137);
      if((k+1)%10===0){ctx.font='10px monospace';ctx.fillText(k+1,mid,12)}
    }
  }
}
el('clear').onclick=()=>{reads=[];refresh()};el('aligned').onchange=rebuild;el('reference').onchange=rebuild;
el('zoom').onchange=draw;el('scroll').oninput=draw;
el('go').onclick=()=>{const k=Math.max(1,Math.min(ordered[0].seq.length,Number(el('jump').value)||1))-1;el('scroll').value=cols.findIndex(c=>c[0]===k);draw()};
el('jump').onkeydown=e=>{if(e.key==='Enter')el('go').click()};
el('panels').addEventListener('wheel',e=>{if(!e.shiftKey&&!e.deltaX)return;e.preventDefault();el('scroll').value=Number(el('scroll').value)+Math.sign(e.deltaX||e.deltaY)*3;draw()},{passive:false});
window.addEventListener('resize',draw);

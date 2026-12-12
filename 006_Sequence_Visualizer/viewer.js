const el = id => document.getElementById(id);
const inks = {A:'#00835f', C:'#245fba', G:'#282e37', T:'#ce394b'};
const palette = ['#242528','#0072b2','#a3428e','#00815f','#cd4c00'];
let appliedAlignment = true;
let reads = [], visualOrder = [], ordered = [], cols = [];
let charts = new Map(), selected = new Set(), dragged = null, loadId = 0;
function bundle(t){
  const {name,sequence:seq,ploc:pos,qv:q,channels}=t;
  if(typeof name!=='string'||typeof seq!=='string'||!seq.length||!Array.isArray(pos)||pos.length!==seq.length||!channels)throw Error('Invalid review trace');
  const length=channels.A?.length;
  if(!length||Object.keys(inks).some(b=>!Array.isArray(channels[b])||channels[b].length!==length||!channels[b].every(Number.isFinite))||pos.some((v,i)=>!Number.isInteger(v)||v<0||v>=length||(i&&v<=pos[i-1])))throw Error('Invalid review trace samples or coordinates');
  return {name,seq:seq.toUpperCase(),pos,q:qualityVector(q,seq.length),
    channels:Object.fromEntries(Object.keys(inks).map(key=>[key,channels[key]]))};
}

async function openFiles(event, append) {
  const input = event.target;
  const files = Array.from(input.files);
  if (!files.length) return;
  const generation = ++loadId;
  try {
    const added = [];
    for (const file of files) {
      if (file.name.toLowerCase().endsWith('.json')) {
        const data = JSON.parse(await file.text());
        if (data.format !== 'peak-tracer-review-v1' || !Array.isArray(data.traces))
          throw Error('Unknown review bundle');
        added.push(...data.traces.map(bundle));
      } else {
        added.push(parseAbi(await file.arrayBuffer(),file.name));
      }
    }
    if (generation !== loadId) return;
    const next = append ? reads.concat(added) : added;
    if (!added.length || next.length > 5) throw Error('Choose one to five traces for a comparison.');
    const ref = append ? reference() : added[0];
    const order = [ref,...next.filter(read => read !== ref)];
    const nextCols = columns(order,el('aligned').checked);
    reads = next;
    visualOrder = append ? visualOrder.concat(added) : added.slice();
    if (!append) selected.clear();
    el('reference').replaceChildren(...reads.map((read,i) => new Option(read.name,String(i))));
    el('reference').value = String(reads.indexOf(ref));
    ordered = order;
    cols = nextCols;
    appliedAlignment = el('aligned').checked;
    if (!append) { el('scroll').value = 0; el('jump').value = 1; }
    render();
  } catch (error) {
    if (generation === loadId) el('status').textContent = error.message;
  } finally { input.value = ''; }
}
function reference() { return reads[Number(el('reference').value)]; }
function realign() {
  const ref = reference();
  if (!ref) return;
  const candidate = [ref,...reads.filter(read => read !== ref)];
  try {
    const next = columns(candidate,el('aligned').checked);
    ordered = candidate;
    cols = next;
    appliedAlignment = el('aligned').checked;
  } catch (error) {
    el('reference').value = String(reads.indexOf(ordered[0]));
    el('aligned').checked = appliedAlignment;
    el('status').textContent = error.message;
    return;
  }
  el('scroll').value = 0;
  el('jump').value = 1;
  render();
}
function moveRead(from, to) {
  const origin = visualOrder.indexOf(from), destination = visualOrder.indexOf(to);
  if (origin < 0 || destination < 0 || origin === destination) return;
  visualOrder.splice(origin,1);
  visualOrder.splice(destination,0,from);
  el('panels').replaceChildren(...visualOrder.map(read => charts.get(read).parentNode));
  overlayOptions();
  metrics();
}
function makePanel(read) {
  const card = document.createElement('section'), head = document.createElement('div');
  const title = document.createElement('h2'), handle = document.createElement('button');
  const canvas = document.createElement('canvas');
  title.textContent = (read === reference() ? 'Reference · ' : '') + read.name;
  card.classList.toggle('reference',read === reference());
  head.className = 'read-heading';
  handle.className = 'handle';
  handle.textContent = '☰';
  handle.draggable = true;
  handle.title = 'Drag to reorder, or use the up and down arrow keys';
  handle.setAttribute('aria-label','Reorder '+read.name);
  handle.ondragstart = event => {
    dragged = read;
    event.dataTransfer.setData('text/plain',String(reads.indexOf(read)));
    event.dataTransfer.effectAllowed = 'move';
    card.classList.add('dragging');
  };
  handle.ondragend = () => {
    dragged = null;
    for (const node of el('panels').children) node.classList.remove('dragging','drop-target');
  };
  card.ondragover = event => {
    if (dragged && dragged !== read) {
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      card.classList.add('drop-target');
    }
  };
  card.ondragleave = event => {
    if (!card.contains(event.relatedTarget)) card.classList.remove('drop-target');
  };
  card.ondrop = event => {
    event.preventDefault();
    moveRead(dragged,read);
    dragged = null;
    for (const node of el('panels').children) node.classList.remove('dragging','drop-target');
  };
  handle.onkeydown = event => {
    if (!['ArrowUp','ArrowDown'].includes(event.key)) return;
    event.preventDefault();
    moveRead(read,visualOrder[visualOrder.indexOf(read)+(event.key === 'ArrowUp' ? -1 : 1)]);
    handle.focus();
  };
  canvas.setAttribute('aria-label',read.name+' chromatogram');
  head.append(handle,title); card.append(head,canvas); charts.set(read,canvas);
  return card;
}
function overlayLegend() {
  const labels = visualOrder.filter(read => selected.has(read)).map(read => {
    const label = document.createElement('span'), dot = document.createElement('span');
    dot.className = 'swatch'; dot.style.backgroundColor = palette[reads.indexOf(read)];
    label.append(dot,document.createTextNode(' '+read.name+'  '));
    return label;
  });
  el('overlay-legend').replaceChildren(...labels);
}
function overlayOptions() {
  overlayLegend();
  const options = visualOrder.map(read => {
    const label = document.createElement('label'), box = document.createElement('input');
    const swatch = document.createElement('span');
    box.type = 'checkbox'; box.checked = selected.has(read);
    swatch.className = 'swatch'; swatch.style.backgroundColor = palette[reads.indexOf(read)];
    box.onchange = () => {
      if (box.checked) selected.add(read); else selected.delete(read);
      overlayLegend();
      draw();
    };
    label.append(box,swatch,document.createTextNode(read.name));
    return label;
  });
  el('overlay-options').replaceChildren(...options);
}
function render() {
  for (const id of ['controls','key','overlay']) el(id).classList.toggle('hidden',!reads.length);
  el('clear').hidden = !reads.length;
  el('add').hidden = !reads.length || reads.length >= 5;
  charts = new Map();
  el('panels').replaceChildren(...visualOrder.map(makePanel));
  el('status').textContent = reads.length
    ? reads.length+' traces loaded. Open comparison replaces these reads.'
    : 'Open one to five AB1 files, or a Peak Tracer review bundle.';
  overlayOptions(); metrics(); draw();
}
function dataRow(values) {
  const row = document.createElement('tr');
  values.forEach((value, index) => {
    const cell = document.createElement(index ? 'td' : 'th');
    if (!index) cell.scope = 'row';
    cell.textContent = value;
    row.append(cell);
  });
  return row;
}

function metrics() {
  const qualityRows = visualOrder.map(read => {
    const bins = [0, 0, 0, 0, 0];
    for (let i = 0; i < read.seq.length; i++) {
      const q = read.q[i];
      bins[!Number.isFinite(q) ? 4 : q < 10 ? 0 : q < 20 ? 1 : q < 30 ? 2 : 3]++;
    }
    return dataRow([read.name, ...bins]);
  });
  el('quality').tBodies[0].replaceChildren(...qualityRows);
  const target = el('metrics');
  target.replaceChildren();
  if (!cols.length || !el('aligned').checked || ordered.length < 2) return;
  const last = Math.min(1000, ordered[0].seq.length);
  const lo = cols.findIndex(c => c[0] === 99);
  const hi = cols.findIndex(c => c[0] === last - 1);
  if (lo < 0 || hi < lo) return;
  const heading = document.createElement('h3');
  heading.textContent = 'Base agreement with ' + ordered[0].name + ' · bp 100–' + last;
  const wrap = document.createElement('div');
  wrap.className = 'table-scroll';
  const table = document.createElement('table');
  const head = table.createTHead().insertRow();
  for (const text of ['Read', 'Agreement', 'Matches', 'Substitutions', 'Insertions', 'Deletions', 'Ambiguous']) {
    const th = document.createElement('th');
    th.scope = 'col';
    th.textContent = text;
    head.append(th);
  }
  const body = table.createTBody();
  for (let j = 1; j < ordered.length; j++) {
    let match = 0, sub = 0, ins = 0, del = 0, amb = 0;
    for (let i = lo; i <= hi; i++) {
      const c = cols[i], a = ordered[0].seq[c[0]], b = ordered[j].seq[c[j]];
      if (!a && !b) continue;
      if (!a) ins++;
      else if (!b) del++;
      else if (!'ACGT'.includes(a) || !'ACGT'.includes(b)) amb++;
      else if (a === b) match++;
      else sub++;
    }
    const total = match + sub + ins + del + amb;
    body.append(dataRow([ordered[j].name, (100 * match / total).toFixed(2) + '%', match, sub, ins, del, amb]));
  }
  wrap.append(table);
  target.append(heading, wrap);
}
function visibleTrace(read,index,start,end,step) {
  const cells = [];
  let peak = 1;
  const limit = read.channels.A.length-1;
  for (let i=start;i<end;i++) {
    const k = cols[i][index];
    if (k<0) { cells.push(null); continue; }
    const center = read.pos[k], prev = read.pos[k-1], next = read.pos[k+1];
    const lo = Math.max(0,prev === undefined ? center-((next ?? center+2)-center)/2 : (prev+center)/2);
    const hi = Math.min(limit,next === undefined ? center+(center-(prev ?? center-2))/2 : (center+next)/2);
    cells.push({k,center,lo,hi,x:(i-start)*step});
    for (const channel of Object.values(read.channels))
      for (let s=Math.floor(lo);s<=Math.ceil(hi);s++) peak = Math.max(peak,channel[s]);
  }
  return {read,cells,peak};
}
function context(canvas,width) {
  const dpi = window.devicePixelRatio || 1;
  canvas.width = Math.round(width*dpi);
  canvas.height = Math.round(152*dpi);
  const ctx = canvas.getContext('2d');
  ctx.scale(dpi,dpi);
  return ctx;
}
function wave(ctx,trace,step,peak,color) {
  const {read,cells} = trace;
  for (const [base,ink] of Object.entries(inks)) {
    ctx.beginPath(); ctx.strokeStyle = color || ink; ctx.lineWidth = color ? 2.3 : 1.6;
    for (const cell of cells) {
      if (!cell) continue;
      const {x,lo,hi,center} = cell, signal = read.channels[base];
      for (let dx=0;dx<=step;dx++) {
        const t=dx/step, s=t<=.5 ? lo+(center-lo)*2*t : center+(hi-center)*(2*t-1);
        const left=Math.floor(s), f=s-left;
        const value=signal[left]*(1-f)+signal[Math.min(left+1,signal.length-1)]*f;
        const y=color ? 144-132*Math.max(0,value)/peak : 100-84*Math.max(0,value)/peak;
        if (dx) ctx.lineTo(x+dx,y); else ctx.moveTo(x,y);
      }
    }
    ctx.stroke();
  }
}
function draw() {
  if (!cols.length) {
    el('overlay-plot').classList.add('hidden');
    el('overlay-status').textContent = '';
    el('range').textContent = '';
    return;
  }
  const step = Number(el('zoom').value), width = charts.get(ordered[0]).clientWidth;
  const visible = Math.max(1,Math.floor(width/step)), slider = el('scroll');
  slider.max = Math.max(0,cols.length-visible);
  const start = Number(slider.value), end = Math.min(cols.length,start+visible);
  slider.style.setProperty('--progress', (Number(slider.max) ? 100 * start / Number(slider.max) : 0) + '%');
  const refs = cols.slice(start,end).map(c=>c[0]).filter(x=>x>=0);
  el('range').textContent = 'Columns '+(start+1)+'–'+end+' of '+cols.length+
    (refs.length ? ' · reference bp '+(refs[0]+1)+'–'+(refs.at(-1)+1) : ' · insertion');
  const traces = ordered.map((read,i) => visibleTrace(read,i,start,end,step));
  for (const trace of traces) {
    const {read,cells,peak} = trace, ctx = context(charts.get(read),width);
    ctx.textAlign = 'center';
    for (const [i,cell] of cells.entries()) {
      if (!cell) {
        ctx.fillStyle='#eef1f3'; ctx.fillRect(i*step,0,step,148); continue;
      }
      const {k,x} = cell, q = read.q[k], base = read.seq[k], mid = x+step/2;
      ctx.fillStyle=!Number.isFinite(q)?'#e1e6e8':q>=30?'#b8efed':q>=20?'#fff0ab':q>=10?'#ffd5aa':'#ffc9d4';
      ctx.fillRect(x+1,103,step-2,42); ctx.fillStyle=inks[base]||'#4a5360';
      ctx.font='bold 14px monospace'; ctx.fillText(base,mid,119);
      ctx.fillStyle='#334751'; ctx.font='11px monospace'; ctx.fillText(q??'–',mid,137);
      if ((k+1)%10===0) { ctx.font='10px monospace'; ctx.fillText(k+1,mid,12); }
    }
    wave(ctx,trace,step,peak);
  }
  const layers = traces.filter(trace => selected.has(trace.read)), canvas = el('overlay-plot');
  canvas.classList.toggle('hidden',!layers.length);
  const max = Math.max(1,...layers.map(trace=>trace.peak));
  el('overlay-status').textContent = layers.length
    ? 'One color per read · shared visible intensity range 0–'+max
    : 'Select reads to compare their peak shapes and intensities.';
  if (layers.length) {
    const ctx = context(canvas,width);
    ctx.globalAlpha = 0.88;
    for (const trace of layers) wave(ctx,trace,step,max,palette[reads.indexOf(trace.read)]);
  }
}
el('files').onchange = event => openFiles(event,false);
el('extra').onchange = event => openFiles(event,true);
el('add').onclick = () => el('extra').click();
el('clear').onclick = () => {
  ++loadId;
  reads=[]; visualOrder=[]; ordered=[]; cols=[]; selected.clear();
  el('reference').replaceChildren(); render();
};
el('aligned').onchange = realign;
el('reference').onchange = realign;
el('zoom').onchange = draw;
el('scroll').oninput = draw;
el('start').onclick = () => { el('scroll').value = 0; draw(); };
el('end').onclick = () => { el('scroll').value = el('scroll').max; draw(); };
el('go').onclick = () => {
  if (!cols.length) return;
  const base=Number(el('jump').value);
  if (!Number.isInteger(base) || base < 1 || base > ordered[0].seq.length) {
    el('status').textContent='Enter a whole base number from 1 to '+ordered[0].seq.length;
    return;
  }
  const index=cols.findIndex(c=>c[0]===base-1);
  if (index < 0) return;
  el('status').textContent='Reference base '+base;
  el('scroll').value=index; draw();
};
el('jump').onkeydown = event => { if (event.key === 'Enter') el('go').click(); };
function pan(event) {
  if (!event.shiftKey && !event.deltaX) return;
  event.preventDefault();
  el('scroll').value=Number(el('scroll').value)+Math.sign(event.deltaX||event.deltaY)*3;
  draw();
}
for (const id of ['panels','overlay']) el(id).addEventListener('wheel',pan,{passive:false});
window.addEventListener('resize',draw);



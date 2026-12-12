function qualityVector(q, length) {
  if (q == null || (Array.isArray(q) && !q.length)) return [];
  if (!Array.isArray(q) || q.length !== length ||
      q.some(v => v !== null && (!Number.isInteger(v) || v < 0 || v > 255))) {
    throw Error('Expected one numeric quality or null per call');
  }
  return q;
}
/* Local ABIF reader and reference-coordinate alignment. */
function parseAbi(buffer, name) {
  const view = new DataView(buffer), bytes = new Uint8Array(buffer);
  const str = (i,n) => String.fromCharCode(...bytes.subarray(i,i+n));
  const u32 = i => view.getUint32(i);
  if (str(0,4) !== 'ABIF') throw Error('Expected an ABIF chromatogram');
  const tags = new Map(), count = u32(18), directory = u32(26);
  if (directory + count*28 > bytes.length) throw Error('Truncated ABIF directory');
  for(let i=0;i<count;i++) {
    const e=directory+28*i, size=u32(e+16), offset=size<=4?e+20:u32(e+20);
    if(offset+size>bytes.length) throw Error('Invalid tag offset');
    tags.set(str(e,4)+u32(e+4), {offset,size,width:view.getUint16(e+10),count:u32(e+12)});
  }
  function values(key,signed=false) {
    const t=tags.get(key);
    if(!t) throw Error('Missing '+key);
    if(t.count*t.width>t.size || ![1,2,4].includes(t.width)) throw Error('Invalid '+key);
    return Array.from({length:t.count},(_,i)=>{
      const k=t.offset+t.width*i;
      if(t.width===1)return bytes[k];
      if(t.width===2)return signed?view.getInt16(k):view.getUint16(k);
      return signed?view.getInt32(k):u32(k);
    });
  }
  const version=tags.has('PBAS2')?2:1;
  const seq=String.fromCharCode(...values('PBAS'+version)).replace(/\0+$/,'').toUpperCase();
  const pos=values('PLOC'+version), q=tags.has('PCON'+version)?values('PCON'+version):[];
  const order=String.fromCharCode(...values('FWO_1')), channels={};
  if([...order].sort().join('')!=='ACGT')throw Error('Unsupported dye order');
  for(let i=0;i<4;i++)channels[order[i]]=values('DATA'+(9+i),true);
  const length=channels.A.length;
  if(!seq.length||seq.length!==pos.length||pos.some((x,i)=>x>=length||(i&&x<=pos[i-1]))||Object.values(channels).some(y=>y.length!==length))throw Error('Inconsistent peak coordinates or channels');
  return {name,seq,pos,q:qualityVector(q,seq.length),channels};
}

// Global alignment with linear gap cost. Store one byte of traceback per cell.
function align(ref,query) {
  const n=ref.length,m=query.length,w=m+1;
  if((n+1)*w>16000000)throw Error('Alignment exceeds the 16 million cell limit');
  const path=new Uint8Array((n+1)*w);
  let prev=Int32Array.from({length:w},(_,j)=>-3*j),curr=new Int32Array(w);
  for(let i=1;i<=n;i++){
    curr[0]=-3*i;
    for(let j=1;j<=m;j++){
      const diag=prev[j-1]+(ref[i-1]===query[j-1]&&'ACGT'.includes(ref[i-1])?2:-2);
      const up=prev[j]-3,left=curr[j-1]-3;
      const best=Math.max(diag,up,left);
      curr[j]=best;path[i*w+j]=best===diag?0:best===up?1:2;
    }
    [prev,curr]=[curr,prev];
  }
  const at=Array(n).fill(-1),ins=Array.from({length:n+1},()=>[]);
  let i=n,j=m;
  while(i||j){
    const d=!i?2:!j?1:path[i*w+j];
    if(d===0)at[--i]=--j;
    else if(d===1)i--;
    else ins[i].push(--j);
  }
  ins.forEach(a=>a.reverse());return {at,ins};
}
function columns(reads,aligned) {
  if(!aligned)return Array.from({length:Math.max(...reads.map(r=>r.seq.length))},(_,i)=>reads.map(r=>i<r.seq.length?i:-1));
  const ref=reads[0].seq, pairs=reads.slice(1).map(r=>align(ref,r.seq)), out=[];
  for(let i=0;i<=ref.length;i++){
    const count=Math.max(0,...pairs.map(p=>p.ins[i].length));
    for(let j=0;j<count;j++)out.push([-1,...pairs.map(p=>p.ins[i][j]??-1)]);
    if(i<ref.length)out.push([i,...pairs.map(p=>p.at[i])]);
  }
  return out;
}
if(typeof module!=='undefined')module.exports={parseAbi,align,columns};

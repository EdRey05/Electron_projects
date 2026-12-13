const fs = require('node:fs');
const path = require('node:path');
function safeName(name) {
  if (typeof name !== 'string' || !name.trim() || /^\.partial-/i.test(name) || name.length > 150 || /[<>:"/\\|?*\x00-\x1f]/.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(name)) throw Error('Choose a valid Windows filename.');
  return name.toLowerCase().endsWith('.mp4') ? name : name + '.mp4';
}
function entry(root, name) {
  if (path.basename(name) !== name || !name.toLowerCase().endsWith('.mp4')) throw Error('Choose a recording from the gallery.');
  const file = path.join(root, name);
  if (!fs.lstatSync(file).isFile() || fs.lstatSync(file).isSymbolicLink()) throw Error('Not a regular recording.');
  return file;
}
function list(root) {
  return fs.readdirSync(root, {withFileTypes:true}).filter(e=>e.isFile() && /\.mp4$/i.test(e.name) && !e.name.startsWith('.partial-')).map(e=>{
    const s=fs.statSync(path.join(root,e.name)); return {name:e.name,bytes:s.size,modified:s.mtimeMs};
  }).sort((a,b)=>b.modified-a.modified);
}
function reserve(root,name) {const file=path.join(root,safeName(name)); const fd=fs.openSync(file,'wx'); fs.closeSync(fd); return file;}
function region(value, bounds) {
  const r={}; for(const k of ['x','y','width','height']) {r[k]=Number(value[k]);if(!Number.isInteger(r[k]))throw Error('Region coordinates must be whole pixels.');}
  if(r.width<64||r.height<64||r.x<0||r.y<0||r.x+r.width>bounds.width||r.y+r.height>bounds.height)throw Error('Region must fit inside the selected monitor (minimum 64 × 64).');
  return r;
}
module.exports={safeName,entry,list,reserve,region};

module.exports.windowInput = id => {
  const match = /^window:([1-9]\d*):\d+$/.exec(id);
  if (!match) throw Error('Select a window with a valid handle.');
  return 'hwnd=' + match[1];
};

const {contextBridge,ipcRenderer}=require('electron');
const methods=['info','sources','microphones','list','start','stop','preview','folder','reveal','rename','delete','transfer','trim','engine'];
const api=Object.fromEntries(methods.map(name=>[name,async arg=>{const r=await ipcRenderer.invoke(name,arg);if(!r.ok)throw Error(r.error);return r.value;}]));
api.onState=fn=>{const listener=(_,s)=>fn(s);ipcRenderer.on('state',listener);return()=>ipcRenderer.removeListener('state',listener);};
contextBridge.exposeInMainWorld('api',api);

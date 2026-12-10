const {app,BrowserWindow,ipcMain,desktopCapturer,screen,globalShortcut,shell,dialog} = require('electron');
const fs=require('node:fs'), path=require('node:path'), {spawn}=require('node:child_process'),{pathToFileURL}=require('node:url');
const lib=require('./library.cjs');
require(app.isPackaged?path.join(process.resourcesPath,'build-common/runtime.cjs'):path.join(__dirname,'../../build-tools/runtime.cjs')).configure(app);
let win,root,child,state={phase:'idle'},closing=false,operation=false,stopTimer,startPending=false;
const ffmpeg=()=>path.join(app.isPackaged?process.resourcesPath:path.join(__dirname,'..'),'tools','ffmpeg.exe');
function emit(extra={}) {state={...state,...extra};if(win&&!win.isDestroyed())win.webContents.send('state',state);}
function idle(){if(child||operation||state.phase==='countdown')throw Error('Finish the current recording or export first.');}
function run(args){return new Promise((resolve,reject)=>{let output='';const p=spawn(ffmpeg(),args,{windowsHide:true});for(const stream of [p.stderr,p.stdout])stream.on('data',d=>{output=(output+d).slice(-12000);});p.on('error',reject);p.on('close',code=>code===0?resolve(output):reject(Error(output.slice(-1800)||'FFmpeg failed.')));});}
async function sources(){const displays=screen.getAllDisplays();return (await desktopCapturer.getSources({types:['screen','window'],thumbnailSize:{width:320,height:180},fetchWindowIcons:false})).filter(s=>!s.name.startsWith('Demo Recorder')).map(s=>{const d=displays.find(d=>String(d.id)===s.display_id);const origin=d?screen.dipToScreenPoint({x:d.bounds.x,y:d.bounds.y}):null;return {id:s.id,name:s.name,thumbnail:s.thumbnail.toDataURL(),display:d?{x:origin.x,y:origin.y,width:Math.floor(d.size.width*d.scaleFactor/2)*2,height:Math.floor(d.size.height*d.scaleFactor/2)*2}:null};});}
async function start(options){
  idle(); const src=(await sources()).find(s=>s.id===options.source);if(!src)throw Error('Choose an available screen or window.');
  const quality={small:{crf:'28',width:1280},balanced:{crf:'23',width:1920},sharp:{crf:'18',width:1920}}[options.quality];if(!quality)throw Error('Choose a quality preset.');
  if(options.region){if(!src.display)throw Error('Custom regions require a monitor source.');lib.region(options.region,src.display);}
  if(options.microphone && !(await microphones()).includes(options.microphone))throw Error('Microphone is no longer available.');
  const file=lib.reserve(root,options.name||('Recording '+new Date().toISOString().replace(/[:.]/g,'-')));
  const partial=path.join(root,'.partial-'+path.basename(file));
  let args=['-hide_banner','-y','-f','gdigrab','-framerate','30','-draw_mouse',options.cursor===false?'0':'1'];
  if(src.display){let r={x:0,y:0,...src.display};r.x=0;r.y=0;if(options.region)r=lib.region(options.region,src.display);args.push('-offset_x',String(src.display.x+r.x),'-offset_y',String(src.display.y+r.y),'-video_size',`${r.width}x${r.height}`,'-i','desktop');}
  else {if(options.region){fs.unlinkSync(file);throw Error('Custom regions require a monitor source.');}args.push('-i','title='+src.name);}
  if(options.microphone)args.push('-f','dshow','-i','audio='+options.microphone);
  args.push('-vf',`scale=w='min(${quality.width},iw)':h=-2:force_original_aspect_ratio=decrease,pad=ceil(iw/2)*2:ceil(ih/2)*2`,'-c:v','libx264','-preset','veryfast','-crf',quality.crf,'-pix_fmt','yuv420p');
  if(options.microphone)args.push('-c:a','aac','-b:a','128k');
  args.push('-movflags','+faststart',partial);
  emit({phase:'countdown',countdown:3,error:null,completed:null});
  for(let i=3;i>0;i--){emit({countdown:i});await new Promise(r=>setTimeout(r,1000));}
  if(!win.isDestroyed())win.minimize();
  try {child=spawn(ffmpeg(),args,{windowsHide:true});}catch(e){fs.unlinkSync(file);emit({phase:'idle',error:e.message});throw e;}
  child.stdin.on('error',()=>{});
  let error='',frames=false;emit({phase:'recording',started:Date.now(),name:path.basename(file),countdown:null});
  child.stderr.on('data',d=>{error=(error+d).slice(-5000);if(/frame=\s*[1-9]/.test(error))frames=true;});
  child.on('error',e=>{error=e.message;});
  child.on('close',code=>{clearTimeout(stopTimer);child=null;let issue=null;
    if(code===0 && fs.existsSync(partial) && fs.statSync(partial).size>1000){fs.renameSync(partial,file);}else{issue='Recording failed. '+error.slice(-900);if(fs.existsSync(partial))fs.unlinkSync(partial);if(fs.existsSync(file))fs.unlinkSync(file);}
    emit({phase:'idle',error:issue,completed:issue?null:path.basename(file),frames});if(closing){app.quit();return;}win.restore();win.show();win.focus();
  });return true;
}
function stop(){if(state.phase==='recording'&&child){emit({phase:'saving'});child.stdin.write('q');stopTimer=setTimeout(()=>{if(child)child.kill();},20000);}return true;}
function microphones(){return new Promise(resolve=>{let s='';const p=spawn(ffmpeg(),['-hide_banner','-list_devices','true','-f','dshow','-i','dummy'],{windowsHide:true});p.stderr.on('data',d=>s+=d);p.on('error',()=>resolve([]));p.on('close',()=>resolve([...s.matchAll(/"([^"]+)" \(audio\)/g)].map(m=>m[1])));});}
function handle(name,fn){ipcMain.handle(name,async(_,arg)=>{try{return {ok:true,value:await fn(arg)};}catch(e){return {ok:false,error:e.message};}});}
app.whenReady().then(()=>{
  root=path.join(app.isPackaged?(process.env.PORTABLE_EXECUTABLE_DIR||path.dirname(app.getPath('exe'))):path.join(__dirname,'..'),'recordings');fs.mkdirSync(root,{recursive:true});
  win=new BrowserWindow({width:1440,height:960,minWidth:1000,minHeight:700,autoHideMenuBar:true,backgroundColor:'#29333e',webPreferences:{preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
  win.webContents.setWindowOpenHandler(()=>({action:'deny'}));win.webContents.on('will-navigate',e=>e.preventDefault());win.maximize();win.loadFile(path.join(__dirname,'../index.html'));
  const hotkey=globalShortcut.register('CommandOrControl+Shift+F9',stop);
  handle('info',()=>({root,version:app.getVersion(),state,hotkey}));handle('sources',sources);handle('microphones',microphones);handle('list',()=>lib.list(root).filter(e=>e.bytes>0&&(e.name!==state.name||state.phase==='idle')));handle('start',async options=>{if(startPending)throw Error('Recording is already starting.');startPending=true;try{return await start(options);}finally{startPending=false;}});handle('stop',stop);
  handle('preview',name=>pathToFileURL(lib.entry(root,name)).href);handle('folder',()=>shell.openPath(root));handle('reveal',name=>shell.showItemInFolder(lib.entry(root,name)));
  handle('rename',({name,next})=>{idle();const src=lib.entry(root,name),dest=path.join(root,lib.safeName(next));if(src===dest)return path.basename(dest);fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL);try{fs.unlinkSync(src);}catch(e){fs.unlinkSync(dest);throw e;}return path.basename(dest);});
  handle('delete',async name=>{idle();const src=lib.entry(root,name);const choice=await dialog.showMessageBox(win,{type:'warning',buttons:['Cancel','Move to Recycle Bin'],defaultId:0,cancelId:0,message:'Remove '+name+'?',detail:'The recording will be moved to the Windows Recycle Bin.'});if(choice.response===1){await shell.trashItem(src);return true;}return false;});
  handle('transfer',async({name,move})=>{idle();const src=lib.entry(root,name);const pick=await dialog.showOpenDialog(win,{properties:['openDirectory'],title:move?'Move recording to…':'Copy recording to…'});if(pick.canceled)return false;const dest=path.join(pick.filePaths[0],name);fs.copyFileSync(src,dest,fs.constants.COPYFILE_EXCL);if(move)fs.unlinkSync(src);return true;});
  handle('trim',async({name,start,end})=>{idle();const src=lib.entry(root,name);start=Number(start);end=Number(end);if(!Number.isFinite(start)||!Number.isFinite(end)||start<0||end<=start)throw Error('Choose a valid start and end time in seconds.');const dest=lib.reserve(root,path.basename(name,'.mp4')+' trimmed '+Date.now()+'.mp4'),partial=path.join(root,'.partial-'+path.basename(dest));operation=true;emit({phase:'exporting',error:null,completed:null});try{await run(['-hide_banner','-y','-ss',String(start),'-i',src,'-t',String(end-start),'-c:v','libx264','-preset','veryfast','-crf','23','-c:a','aac','-movflags','+faststart',partial]);fs.renameSync(partial,dest);return path.basename(dest);}catch(e){if(fs.existsSync(partial))fs.unlinkSync(partial);if(fs.existsSync(dest))fs.unlinkSync(dest);throw e;}finally{operation=false;emit({phase:'idle'});}});
  // Export tooling info for offline tests without permitting arbitrary command execution.
  handle('engine',()=>run(['-version']));
  win.on('close',e=>{if(child||operation||state.phase==='countdown'){e.preventDefault();if(operation||state.phase==='countdown'){dialog.showMessageBox(win,{message:'Please wait for the countdown or export to finish.'});return;}closing=true;stop();}});
});
app.on('will-quit',()=>globalShortcut.unregisterAll());app.on('window-all-closed',()=>app.quit());

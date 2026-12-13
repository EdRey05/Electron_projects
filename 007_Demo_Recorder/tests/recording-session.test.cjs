const {test}=require('node:test');
const assert=require('node:assert/strict');
const {EventEmitter}=require('node:events');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {RecordingSession}=require('../electron/recording-session.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms));

function fixture(options={}) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'capture-session-'));
  const file=path.join(root,'Test.mp4');fs.writeFileSync(file,'');
  const children=[],states=[],commands=[];let result;
  const session=new RecordingSession({executable:'ffmpeg.exe',file,args:['-f','gdigrab'],retryMs:5,maxRetries:2,
    notify:s=>states.push(s),finished:r=>{result=r;},
    spawnProcess:(_,args)=>{
      const c=new EventEmitter();c.stderr=new EventEmitter();c.stdin=new EventEmitter();
      c.stdin.write=()=>setImmediate(()=>c.emit('close',0));c.kill=()=>c.emit('close',1);
      c.output=args.at(-1);c.args=args;children.push(c);return c;
    },run:async args=>{commands.push(args);if(args.includes('concat'))fs.writeFileSync(args.at(-1),'finalized recording');},...options});
  function footage(c){fs.writeFileSync(c.output,Buffer.alloc(2000));c.stderr.emit('data','frame=   60');}
  return {root,file,session,children,states,commands,footage,get result(){return result;},clean(){fs.rmSync(root,{recursive:true,force:true});}};
}

test('unexpected clean EOF reacquires capture without completing or restoring the app',async()=>{
  const f=fixture();try{
    f.session.start();f.footage(f.children[0]);f.children[0].emit('close',0);
    assert.equal(f.result,undefined);assert.equal(f.states.at(-1).phase,'recovering');
    await wait(15);assert.equal(f.children.length,2);f.footage(f.children[1]);
    f.session.stop();await wait(20);
    assert.equal(f.result.completed,'Test.mp4');assert.equal(f.result.interruptions,1);
    assert.equal(f.commands.filter(a=>a.includes('concat')).length,1);
    assert.ok(f.children[0].args.includes('+frag_keyframe+empty_moov+default_base_moof'));
    assert.equal(fs.existsSync(f.session.directory),false);
  }finally{f.clean();}
});

test('Stop while waiting cancels retry and saves the existing footage once',async()=>{
  const f=fixture({retryMs:50});try{
    f.session.start();f.footage(f.children[0]);f.children[0].emit('close',1);
    f.session.stop();f.session.stop();await wait(65);
    assert.equal(f.children.length,1);assert.equal(f.result.completed,'Test.mp4');
    assert.equal(f.commands.filter(a=>a.includes('concat')).length,1);
  }finally{f.clean();}
});

test('disk/write failures do not loop and retain readable footage',async()=>{
  const f=fixture();try{
    f.session.start();f.footage(f.children[0]);f.children[0].stderr.emit('data','Error writing: No space left on device');f.children[0].emit('close',1);await wait(15);
    assert.equal(f.children.length,1);assert.equal(f.result.completed,'Test.mp4');assert.ok(f.result.warning);
  }finally{f.clean();}
});

test('unavailable source retries are bounded and no empty MP4 is published',async()=>{
  const f=fixture({maxRetries:1});try{
    f.session.start();f.children[0].emit('close',1);await wait(15);f.children[1].emit('close',1);await wait(15);
    assert.equal(f.result.completed,null);assert.ok(f.result.error);assert.equal(fs.existsSync(f.file),false);
  }finally{f.clean();}
});

test('failed remux preserves source fragments for manual recovery',async()=>{
  const f=fixture({run:async args=>{if(args.includes('concat'))throw Error('Write failed');}});try{
    f.session.start();f.footage(f.children[0]);f.session.stop();await wait(20);
    assert.equal(f.result.completed,null);assert.ok(fs.existsSync(f.children[0].output));assert.match(f.result.error,/Recovery files/);
  }finally{f.clean();}
});

test('partial recovery retains ordered originals and warns',async()=>{
 const f=fixture();try{
  const a=path.join(f.session.directory,'a.mp4'),b=path.join(f.session.directory,'b.mp4');
  for(const p of [a,b])fs.writeFileSync(p,'mock');
  f.session.parts=[a,b];
  const run=f.session.run;
  f.session.run=async args=>{if(args.includes(b))throw Error('busy');return run(args)};
  await f.session.finalize();
  assert.match(f.result.warning,/Incomplete/);
  assert.ok(fs.existsSync(b));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(f.session.directory,'order.json'))),['a.mp4','b.mp4']);
 }finally{f.clean()}
});
test('closed window does not launch a different capture',async()=>{
 const f=fixture({checkSource:async()=>false});try{await f.session.launch();assert.equal(f.children.length,0);assert.ok(f.result.error)}finally{f.clean()}
});
test('reserved gallery prefix and distinct window handles',()=>{
 const lib=require('../electron/library.cjs');
 assert.throws(()=>lib.safeName('.partial-test'));
 assert.equal(lib.windowInput('window:123:0'),'hwnd=123');
 assert.throws(()=>lib.windowInput('screen:123:0'));
});

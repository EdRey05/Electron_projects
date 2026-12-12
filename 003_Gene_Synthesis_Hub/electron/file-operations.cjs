const fs=require('node:fs');
const fsp=require('node:fs/promises');
const path=require('node:path');
const {createHash}=require('node:crypto');
async function digest(file) {
  const hash=createHash('sha256');
  for await(const chunk of fs.createReadStream(file))hash.update(chunk);
  return hash.digest('hex');
}
async function verifiedCopy(source,dest) {
  if(path.resolve(source).toLowerCase()===path.resolve(dest).toLowerCase())throw new Error('Source and destination must differ.');
  const before=await fsp.stat(source);
  if(!before.isFile())throw new Error('Source must be a regular file.');
  await fsp.mkdir(path.dirname(dest),{recursive:true});
  try {await fsp.copyFile(source,dest,fs.constants.COPYFILE_EXCL);}
  catch(error) {
    if(error.code!=='EEXIST')throw error;
    if(await digest(source)===await digest(dest)) {
      const after=await fsp.stat(source);
      if(before.size!==after.size||before.mtimeMs!==after.mtimeMs)throw new Error('Source changed while verifying an existing copy; both files were retained.');
      return {unchanged:true};
    }
    throw new Error('Destination contains a different file; both originals were preserved.');
  }
  const [a,b]=await Promise.all([digest(source),digest(dest)]);
  const after=await fsp.stat(source);
  if(a!==b || before.size!==after.size || before.mtimeMs!==after.mtimeMs)throw new Error('File changed or verification failed. Source and copied destination were retained for review.');
  return {unchanged:false};
}
async function verifiedMove(source,dest,expected) {
  async function check() {
    if (!expected) return;
    const st=await fsp.lstat(source);
    if (!st.isFile() || st.size!==expected.size || st.mtimeMs!==expected.mtime)
      throw Error('Source changed since preview. Scan again.');
  }
  await check();
  const result=await verifiedCopy(source,dest);
  // An existing identical destination is preserved too; no replacement needed.
  await check();
  await fsp.unlink(source);
  return result;
}
module.exports={verifiedCopy,verifiedMove};

/** Publish new files only. Never replace an earlier pair or remove a competing writer's file. */
module.exports.saveForms = async function saveForms(files) {
  const created = [];
  try {
    for (const {filePath,bytes} of files) {
      const handle = await fsp.open(filePath,'wx');
      created.push(filePath);
      try { await handle.writeFile(Buffer.from(bytes)); await handle.sync(); }
      finally { await handle.close(); }
    }
  } catch (error) {
    const failed = [];
    for (const file of created) {
      try { await fsp.unlink(file); } catch { failed.push(file); }
    }
    if (failed.length) throw Error('Incomplete output. Check ' + failed.join(', '));
    if (error.code==='EEXIST') throw Error('Output already exists. Choose a fresh folder or move the old files first.');
    throw error;
  }
};

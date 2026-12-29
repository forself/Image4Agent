import {paths} from './features.mjs';
import {extras} from './editor-assets.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import JSZip from 'jszip';

if(process.argv.includes('--publish-files')){
  const vendor=JSON.parse(fs.readFileSync('vendor/model4agent/sources.json'));
  assert(!/^0+$/.test(vendor.revision),'Run npm run vendor:vision after Model4Agent is committed');
}
const zip=new JSZip();
const files=[...paths,...extras,'index.html','assets/studio.js','assets/studio.css','assets/share.png','vision/accelerator.js','vendor/model4agent/sources.json','README.md','LICENSE','NOTICE.txt','bricks.lock.json',...fs.readdirSync('licenses').sort().map(n=>'licenses/'+n)];
const lock=JSON.parse(fs.readFileSync('bricks.lock.json'));
assert.deepEqual([...files].sort(),[...Object.keys(lock.files),'README.md','LICENSE','bricks.lock.json'].sort());
const hash=b=>createHash('sha256').update(b).digest('hex');
for(const name of files){
  const data=fs.readFileSync(name);
  if(lock.files[name])assert.equal(hash(data),lock.files[name],name);
  zip.file(name,data,{date:new Date('2026-01-01T00:00:00Z'),createFolders:false});
}
const content=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',compressionOptions:{level:9}});
const copy=await JSZip.loadAsync(content,{checkCRC32:true});
for(const name of files)assert.deepEqual(await copy.file(name).async('nodebuffer'),fs.readFileSync(name));
fs.mkdirSync('dist',{recursive:true});
fs.writeFileSync('dist/Image4Agent.zip',content);
fs.writeFileSync('dist/Image4Agent.zip.sha256',hash(content)+'  Image4Agent.zip\n');
console.log('Image4Agent.zip',content.length,hash(content));
if(process.argv.includes('--publish-files')){
  fs.mkdirSync('downloads',{recursive:true});
  for(const file of ['Image4Agent.zip','Image4Agent.zip.sha256'])fs.copyFileSync('dist/'+file,'downloads/'+file);
}

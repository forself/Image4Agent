import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {gunzipSync} from 'node:zlib';
import {execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';

const root='vendor/model4agent/', upstream='../Model4Agent/', lock=root+'sources.json';
const bytes=file=>fs.readFileSync(file);
const json=file=>JSON.parse(bytes(file));
const sha=(b,enc='hex')=>createHash('sha256').update(b).digest(enc);
const git=(...args)=>execFileSync('git',['-C',upstream,...args],{encoding:'utf8'}).trim();
const refresh=process.argv.includes('--refresh'),compare=process.argv.includes('--upstream');
export const accelerator='vision/accelerator.js';
export const runtimeNotices=['ort-MIT.txt','ort-ThirdPartyNotices.txt','emscripten.txt','llvm.txt',
  'musl-COPYRIGHT.txt','detect-browser.txt','wasm-feature-detect-LICENSE.txt','unicode.txt',
  'licenses-LICENSE-jsonhpp.txt','licenses-LICENSE-shaderc.txt'];
export const names=['vision/vision.js','vision-panel.js','vision-panel.css','vision/NOTICES.md',
  'vision/licenses/BiRefNet-MIT.txt','LICENSE',accelerator,...runtimeNotices.map(name=>'model-notices/'+name)];
// The offline application needs the accelerator and runtime licenses as separate files.
// Store these at their final paths, with no second copy inside the client bundle.
export const local=name=>name===accelerator?name:name.startsWith('model-notices/')?
  'licenses/'+name.slice('model-notices/'.length):root+name;
const revision=refresh?git('rev-parse','HEAD'):json(lock).revision;
assert.match(revision,/^[a-f0-9]{40}$/);
const out={project:'https://github.com/forself/Model4Agent',version:'1.7.2',revision,files:{},notices:{}};
if(refresh||compare){
  assert.equal(json(upstream+'package.json').version,out.version);
  const inputs=[...names,'model-notices/sources.json','model-notices/origins.json'];
  assert.equal(git('status','--porcelain','--','package.json',...inputs),'','Commit the Model4Agent sources before pinning');
  if(compare){
    // Other model families may advance after this client's release. Verify
    // the exact pinned sources and reject any drift in all consumed files.
    git('merge-base','--is-ancestor',revision,'HEAD');
    assert.equal(JSON.parse(git('show',revision+':package.json')).version,out.version);
    assert.equal(git('diff','--name-only',revision,'HEAD','--',...inputs),'','Model4Agent vision files changed');
  }
  const records={...json(upstream+'model-notices/origins.json'),...json(upstream+'model-notices/sources.json')};
  for(const name of runtimeNotices)out.notices[name]=records[name];
}else out.notices=json(lock).notices;
assert.deepEqual(Object.keys(out.notices).sort(),[...runtimeNotices].sort());
for(const name of names){
  const file=local(name);
  if(refresh){
    fs.mkdirSync(file.slice(0,file.lastIndexOf('/')),{recursive:true});
    fs.copyFileSync(upstream+name,file);
  }
  out.files[name]=sha(bytes(file));
  if(compare)assert.equal(sha(bytes(upstream+name)),out.files[name],file);
}
for(const name of runtimeNotices){
  assert.match(out.notices[name].source,/^https:\/\//,name);
  assert.equal(out.notices[name].sha256,out.files['model-notices/'+name],name);
}
const client=bytes(local('vision/vision.js')).toString();
assert(client.includes(accelerator),'Expected a relative accelerator URL');
export const gpu=JSON.parse(client.split('/* BEGIN GPU */')[1].split('/* END GPU */')[0]);
const data=bytes(accelerator);
assert.equal(gpu.integrity,'sha256-'+sha(data,'base64'));
const payload=/^document\.currentScript\.m4aParts=(\[.*\]);$/.exec(data.toString().trim());
assert(payload,'Unexpected WebGPU loader format');
const compressed=JSON.parse(payload[1]);
assert.equal(compressed.length,2);
assert.deepEqual(compressed.map(s=>sha(gunzipSync(Buffer.from(s,'base64')))),gpu.hashes);
assert.equal(gpu.hashes[1],'ca319e9539cd0f1e291cf56074760121eaf39650f5dbf84b6e52c07f4b2944ec','ONNX Runtime Web 1.31.1');
if(refresh)fs.writeFileSync(lock,JSON.stringify(out,null,2)+'\n');
else assert.deepEqual(json(lock),out);
console.log('Verified Model4Agent '+out.version+' client, catalog, controls, accelerator and notices.');

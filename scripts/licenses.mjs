import assert from 'node:assert/strict';
import {archiveNotices,validateExtras,extras} from './editor-assets.mjs';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import JSZip from 'jszip';
import {accelerator,runtimeNotices,gpu} from './vendor-vision.mjs';

const data=file=>fs.readFileSync(file);
const text=file=>data(file).toString().replaceAll('\r\n','\n').trim();
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const notice=text('NOTICE.txt');
const lock=JSON.parse(text('bricks.lock.json'));
validateExtras();
assert.equal(text('licenses/ZIP-components.txt').trim(),archiveNotices().trim());
for(const path of extras)assert.equal(lock.files[path],hash(data(path)),path);
for(const p of ['vendor/image-docs/NOTICES.zh-TW.md','vendor/image-docs/NOTICES.en.md','vendor/inpaint/NOTICES.md','licenses/ZIP-components.txt'])assert(notice.includes(text(p).trim()),p);
const origins=[
  ['LICENSE','LICENSE','Copyright (c) 2026 Image4Agent contributors'],
  ['licenses/Model4Agent-MIT.txt','vendor/model4agent/LICENSE','MIT License'],
  ['licenses/BiRefNet-MIT.txt','vendor/model4agent/vision/licenses/BiRefNet-MIT.txt','Copyright (c) 2024 ZhengPeng'],
  ['licenses/Bricks4Agent-MIT.txt','../Bricks4Agent/LICENSE','Copyright (c) 2026 Bricks4Agent contributors'],
  ['licenses/Apache-2.0.txt','../Bricks4Agent/licenses/Apache-2.0.txt','Version 2.0, January 2004'],
  ['licenses/Instrument-Sans-OFL.txt','node_modules/@fontsource-variable/instrument-sans/LICENSE','SIL OPEN FONT LICENSE Version 1.1'],
  ['licenses/esbuild-MIT.txt','node_modules/esbuild/LICENSE.md','Evan Wallace']
];
const pkg=JSON.parse(text('package.json'));
assert.equal(pkg.license,'MIT');
assert.equal(JSON.parse(text('package-lock.json')).packages[''].version,pkg.version);
assert(notice.startsWith('Image4Agent '+pkg.version+'\n'));
// The Bricks link renders the version and the local notice as one focus stop.
assert(text('index.html').includes('<div id="credits" data-version="'+pkg.version+'"></div>'));
assert(text('assets/studio.js').includes('./NOTICE.txt'));
assert(text('README.md').includes('Bricks4Agent/blob/'+lock.pin+'/LICENSE'));
assert.deepEqual(fs.readdirSync('licenses').sort(),[...origins.slice(1).map(row=>row[0].slice('licenses/'.length)),...runtimeNotices,'ZIP-components.txt'].sort());
for(const name of runtimeNotices){
  const file='licenses/'+name;
  assert.equal(lock.files[file],hash(data(file)),file);
  assert(notice.includes(text(file).replace(/[ \t]+$/gm,'')),file+' must have its full text in NOTICE.txt');
}
for(const phrase of ['顯示卡加速','GPU acceleration','WebGPU','ONNX Runtime Web 1.31.1','ort-MIT.txt','ort-ThirdPartyNotices.txt','BiRefNet-MIT.txt','vision/accelerator.js'])assert(text('src/notices.txt').includes(phrase),phrase);
assert.equal(lock.files[accelerator],hash(data(accelerator)));
assert(!text('index.html').includes(accelerator));
assert(text('assets/vision.js').includes(gpu.integrity));
for(const [file,source,phrase] of origins) {
  assert.equal(text(file),text(source),file);
  assert(text(file).includes(phrase),phrase);
  assert(notice.includes(text(file)),file+' must have its full text in NOTICE.txt');
}
for(const phrase of ['元件與授權','Components and licenses','ImageViewport 比較畫布','Splitter 分隔線','including ImageViewport and Splitter','Canvas Path2D','圖示','字型','Original Image4Agent','Bricks4Agent/tree/'+lock.pin,'esbuild','Instrument Sans','Apache License 2.0'])assert(notice.includes(phrase),phrase);
assert(!notice.includes('{{'));
assert(notice.includes(text('vendor/model4agent/vision/NOTICES.md')));
for(const name of ['MODNet','U²-NetP','BiRefNet Lite 512','waifu2x','PP-MattingV2','PP-Matting','Swin-UNet Photo','ONNX Runtime Web'])assert(notice.includes(name),name);
assert.equal(hash(data('vendor/model4agent/vision/licenses/BiRefNet-MIT.txt')),'92a7089e0915fc32bc40067560b398f1e6a7a5958abd7d04eda393629a5acefb');
const vendor = JSON.parse(text('vendor/model4agent/sources.json'));
assert(notice.includes('Model4Agent '+vendor.version));
assert(text('README.md').includes('Model4Agent '+vendor.version));
await import('../vendor/model4agent/vision/vision.js');
assert.deepEqual(globalThis.Model4AgentVision.catalog.filter(m=>m.kind==='object').map(m=>m.id),
  ['u2netp','birefnet-lite-512'],'Keep U²-NetP as the default object model');
for (const model of globalThis.Model4AgentVision.catalog) {
  assert(text('README.md').includes(']('+model.url+')'),model.id+' download missing');
  assert(text('assets/vision.js').includes(model.sha256),model.id+' missing from offline build');
}
assert(!lock.sources.some(p=>/vendor\/|refresource\/|RegionMap\//.test(p)));
const font=data('node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2');
assert(text('assets/studio.css').includes(font.toString('base64')));
// Only the three inert link-preview declarations may contain an absolute URL.
const site='https://bricks4agent.japaneast.cloudapp.azure.com/Image4Agent/';
let local=text('index.html');
for(const [attr,path] of [['property="og:url"',''],['property="og:image"','assets/share.png'],['name="twitter:image"','assets/share.png']]){
  const meta='<meta '+attr+' content="'+site+path+'">';
  assert(local.includes(meta),meta);
  local=local.replace(meta,'');
}
assert(!/https?:\/\//i.test(local));
assert.equal(hash(data('assets/share.png')),lock.files['assets/share.png']);
if(process.argv.includes('--zip')){
 const archive=data('dist/Image4Agent.zip');
 const zip=await JSZip.loadAsync(archive,{checkCRC32:true});
 const members=[...new Set([...Object.keys(lock.files),'README.md','LICENSE','bricks.lock.json'])].sort();
 assert.deepEqual(Object.keys(zip.files).sort(),members);
 for(const name of members)assert.deepEqual(await zip.file(name).async('nodebuffer'),data(name),name);
 for(const folder of ['downloads','dist']){
   assert.equal(hash(data(folder+'/Image4Agent.zip')),hash(archive));
   assert.equal(text(folder+'/Image4Agent.zip.sha256'),hash(archive)+'  Image4Agent.zip');
 }
 console.log('Verified all '+members.length+' ZIP entries, CRC, SHA-256 and public copies.');
}
console.log('Verified MIT, Bricks4Agent MIT, Apache 2.0, Instrument Sans OFL, esbuild MIT, Model4Agent, ONNX Runtime Web and bilingual notices.');

import {buildFeatures,isShared} from './features.mjs';
import {validateExtras,extras,archiveNotices,included} from './editor-assets.mjs';
import {accelerator,gpu,runtimeNotices} from './vendor-vision.mjs';
import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {build,version} from 'esbuild';
import assert from 'node:assert/strict';

const repo=path.resolve('../Bricks4Agent');
const kit=path.join(repo,'packages/javascript/browser/ui_components');
const pin='2bef9ef7704204e2c35806ceb61dc7a335a6a668';
const hash=b=>createHash('sha256').update(b).digest('hex');
const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8'}).trim();
const read=p=>fs.readFileSync(p);
const files={};
function write(file,bytes){
  files[file]=hash(bytes);
  if(process.argv.includes('--check'))assert.equal(hash(read(file)),files[file],file);
  else {fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);}
}
// Neighbouring projects can pin a different checkout. Compare every emitted
// module and stylesheet against the exact upstream revision used by this build.
assert.equal(git('rev-parse',pin+'^{commit}'),pin);
assert.equal(git('status','--porcelain','--',kit,'LICENSE','licenses'),'');
for(const file of fs.readdirSync('src')){
  const src=read('src/'+file).toString();
  assert(!/<svg|<style|\.innerHTML|eval\(|\sstyle=|\son\w+=["']|javascript:|\bfetch\(|XMLHttpRequest/i.test(src),file);
  // Only a bounded numeric splitter width may cross sessions. Keep the
  // existing ban on any other synchronous storage access in app sources.
  const audited=file==='panel.js'?src.replace(/localStorage\.(?:getItem\(key\)|removeItem\(key\)|setItem\(key,String\(value\)\))/g,''):src;
  assert(!/localStorage/i.test(audited),file);
  if(file==='panel.js')assert(src.includes("const key='Image4Agent.panelWidth';")&&src.includes('if(sensitive())return;'));
  if(file!=='project.js')assert(!/indexedDB/i.test(src),file);
  if(file.endsWith('.css'))assert(!/[:\s,(]#[\da-f]{3,8}\b(?!\s*[{,])|rgba?\(/i.test(src),'Use theme tokens');
  if(file.endsWith('.js'))assert(!/createElement\(['"](input|select|button|dialog|textarea)['"]\)/i.test(src),file);
}
validateExtras();
const config={write:false,bundle:true,minify:true,logLevel:'error',
  target:'es2022',charset:'utf8',format:'iife',metafile:true,legalComments:'inline',
  define:{'import.meta.url':'document.baseURI'}};
const {manifest,bundles}=await buildFeatures(config,write);
const output=await build({...config,entryPoints:['src/main.js'],
  define:{...config.define,__FEATURE_FILES__:JSON.stringify(manifest)},plugins:[{name:'bricks',setup(ctx){
    ctx.onResolve({filter:/^bricks$/},()=>({path:path.join(kit,'index.js')}));
    ctx.onResolve({filter:/^\.\.?\//},args=>{
      if(!args.resolveDir.startsWith(kit))return;
      const file=path.resolve(args.resolveDir,args.path.split('?')[0]);
      assert(file.startsWith(kit+path.sep));
      return {path:file,sideEffects:file.endsWith('locale.js')};
    });
  }}]});
const sources=Object.keys(Object.values(output.metafile.outputs)[0].inputs).filter(p=>p.includes('ui_components/')).sort();
for(const name of ['ImageViewport','Splitter','BasicButton','Icon','FileInput','Link','Slider','Checkbox','NumberInput','NativeDialog','Dropdown','TextInput','Progress','ColorPicker','TextArea','i18n/index'])
  assert(sources.some(p=>p.endsWith('/'+name+'.js')),name);
const consumed=[...sources.map(s=>path.relative(repo,path.resolve(s))),...['palette.css','theme.css','common/BasicButton/BasicButton.theme.css','common/ImageViewport/ImageViewport.css','common/Splitter/Splitter.css'].map(s=>path.relative(repo,path.join(kit,s))),'LICENSE','licenses/Apache-2.0.txt'];
assert.equal(git('ls-files','--',...consumed).split('\n').length,consumed.length);
assert.equal(git('diff','--name-only',pin,'--',...consumed), '','Local Bricks4Agent files differ from the pinned revision');
const client=output.outputFiles[0].contents;
const contains=(bundle,pin)=>Buffer.from(bundle.outputFiles[0].contents).includes(pin);
for(const pin of [gpu.integrity,...gpu.hashes])assert(contains(bundles.vision,pin),'Missing WebGPU integrity pin');
for(const {path,integrity} of Object.values(manifest))assert(contains(output,path)&&contains(output,integrity),path);
assert(client.length<350*1024,'Startup script exceeds the 350 KiB budget');
console.log('assets/studio.js',client.length,'bytes at startup');
write('assets/studio.js',client);
for(const file of [...extras,accelerator,'vendor/model4agent/sources.json'])files[file]=hash(read(file));
const css=['palette.css','theme.css','common/BasicButton/BasicButton.theme.css','common/ImageViewport/ImageViewport.css','common/Splitter/Splitter.css'].map(p=>read(path.join(kit,p)).toString().replace("@import './palette.css';",'')).join('\n');
const face='node_modules/@fontsource-variable/instrument-sans/';
const font=read(face+'files/instrument-sans-latin-wght-normal.woff2');
const composed=css+'\n'+read('vendor/model4agent/vision-panel.css').toString()+'\n'+['studio','adjust','layout','vision','editor','mobile','workspace'].map(p=>read('src/'+p+'.css').toString()).join('\n').replace('FONT_SOURCE','data:font/woff2;base64,'+font.toString('base64'));
const styles=await build({stdin:{contents:composed,loader:'css'},write:false,minify:true,charset:'utf8'});
write('assets/studio.css',styles.outputFiles[0].contents);
const appVersion=JSON.parse(read('package.json')).version;
const share=read('assets/share.png');
assert.equal(share.toString('ascii',1,4),'PNG');
assert.deepEqual([share.readUInt32BE(16),share.readUInt32BE(20)],[1200,630]);
files['assets/share.png']=hash(share);
const theme=css.match(/--cl-teal-800:\s*(#[a-f\d]{6})/i)[1];
write('index.html',read('src/index.html').toString().replace('{{VERSION}}',appVersion).replace('{{THEME_COLOR}}',theme));
// Fail on new dependencies until their redistribution requirements have been reviewed.
const outputs=[output,...Object.values(bundles)].flatMap(b=>Object.values(b.metafile.outputs));
const emitted=new Set(outputs.flatMap(o=>Object.keys(o.inputs)));
for(const file of Object.keys(outputs[0].inputs))assert(!file.startsWith('vendor/')&&!file.startsWith('node_modules/')&&!['src/editor.js','src/editor-ai.js','src/vision.js','src/documents.js'].includes(file),'Unexpected eager dependency '+file);
for(const file of emitted){
  if(isShared(file)||['<define:__PACK_INFO__>','<define:__FEATURE_FILES__>'].includes(file))continue;
  if([...included,'vendor/model4agent/vision/vision.js','vendor/model4agent/vision-panel.js'].includes(file))continue;
  assert((file.startsWith('src/')||file.startsWith('../Bricks4Agent/packages/javascript/browser/ui_components/'))&&!/\/(?:vendor|refresource|RegionMap)\//.test(file),file);
}
for(const file of [...included,'vendor/model4agent/vision/vision.js','vendor/model4agent/vision-panel.js']){
  assert(outputs.some(out=>out.inputs[file]?.bytesInOutput>0), 'Missing upstream module '+file);
}
const original=file=>read(file).toString().replaceAll('\r\n','\n').trim()+'\n';
const texts=[original('LICENSE')];
for(const [name,file] of [
  ['Model4Agent-MIT','vendor/model4agent/LICENSE'],
  ['BiRefNet-MIT','vendor/model4agent/vision/licenses/BiRefNet-MIT.txt'],
  ['Bricks4Agent-MIT',path.join(repo,'LICENSE')],
  ['Apache-2.0',path.join(repo,'licenses/Apache-2.0.txt')],
  ['Instrument-Sans-OFL',face+'LICENSE'],
  ['esbuild-MIT','node_modules/esbuild/LICENSE.md']
]){
  const license=original(file);
  texts.push(license);
  write('licenses/'+name+'.txt',license);
}
for(const name of runtimeNotices){
  const file='licenses/'+name;
  files[file]=hash(read(file));
  texts.push(original(file).replace(/[ \t]+$/gm,''));
}
const zipTerms=archiveNotices();
write('licenses/ZIP-components.txt',zipTerms);texts.push(zipTerms);
const notice=original('src/notices.txt').replace('{{VERSION}}',appVersion).replace('{{BRICKS_PIN}}',pin);
write('NOTICE.txt',[notice,original('vendor/image-docs/NOTICES.zh-TW.md'),original('vendor/image-docs/NOTICES.en.md'),original('vendor/inpaint/NOTICES.md'),...extras.filter(n=>n.includes('/licenses/')&&!n.includes('/source/')).map(original),original('vendor/model4agent/vision/NOTICES.md'),...texts].join('\n'));
write('bricks.lock.json',JSON.stringify({pin,version,sources,files},null,2)+'\n');
console.log('Bricks4Agent',pin,'·',sources.length,'modules ·',Object.keys(files).length,'assets');

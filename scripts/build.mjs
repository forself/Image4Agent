import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {build,version} from 'esbuild';
import assert from 'node:assert/strict';

const repo=path.resolve('../Bricks4Agent');
const kit=path.join(repo,'packages/javascript/browser/ui_components');
const pin='0420b3d591e5db1d57f0452f74f56726f21326d0';
const hash=b=>createHash('sha256').update(b).digest('hex');
const git=(...args)=>execFileSync('git',['-C',repo,...args],{encoding:'utf8'}).trim();
const read=p=>fs.readFileSync(p);
const files={};
function write(file,bytes){
  files[file]=hash(bytes);
  if(process.argv.includes('--check'))assert.equal(hash(read(file)),files[file],file);
  else {fs.mkdirSync(path.dirname(file),{recursive:true});fs.writeFileSync(file,bytes);}
}
assert.equal(git('rev-parse','HEAD'),pin);
assert.equal(git('status','--porcelain','--',kit),'');
for(const file of fs.readdirSync('src')){
  const src=read('src/'+file).toString();
  assert(!/<svg|<style|\.innerHTML|eval\(|\sstyle=|\son\w+=["']|javascript:|\bfetch\(|XMLHttpRequest|localStorage|indexedDB/i.test(src),file);
  if(file.endsWith('.css'))assert(!/[:\s,(]#[\da-f]{3,8}\b(?!\s*[{,])|rgba?\(/i.test(src),'Use theme tokens');
  if(file.endsWith('.js'))assert(!/createElement\(['"](input|select|button|dialog|textarea)['"]\)/i.test(src),file);
}
const output=await build({entryPoints:['src/main.js'],write:false,bundle:true,minify:true,logLevel:'error',
  target:'es2022',charset:'utf8',format:'iife',metafile:true,legalComments:'inline',
  define:{'import.meta.url':'document.baseURI'},plugins:[{name:'bricks',setup(ctx){
    ctx.onResolve({filter:/^bricks$/},()=>({path:path.join(kit,'index.js')}));
    ctx.onResolve({filter:/^\.\.?\//},args=>{
      if(!args.resolveDir.startsWith(kit))return;
      const file=path.resolve(args.resolveDir,args.path.split('?')[0]);
      assert(file.startsWith(kit+path.sep));
      return {path:file,sideEffects:file.endsWith('locale.js')};
    });
  }}]});
const sources=Object.keys(Object.values(output.metafile.outputs)[0].inputs).filter(p=>p.includes('ui_components/')).sort();
for(const name of ['BasicButton','Icon','FileInput','Link','Slider','Checkbox','NumberInput','NativeDialog','Dropdown','i18n/index'])
  assert(sources.some(p=>p.endsWith('/'+name+'.js')),name);
write('assets/studio.js',output.outputFiles[0].contents);
const css=['palette.css','theme.css','common/BasicButton/BasicButton.theme.css'].map(p=>read(path.join(kit,p)).toString().replace("@import './palette.css';",'')).join('\n');
const face='node_modules/@fontsource-variable/instrument-sans/';
const font=read(face+'files/instrument-sans-latin-wght-normal.woff2');
const composed=css+'\n'+read('src/studio.css').toString().replace('FONT_SOURCE','data:font/woff2;base64,'+font.toString('base64'));
const styles=await build({stdin:{contents:composed,loader:'css'},write:false,minify:true,charset:'utf8'});
write('assets/studio.css',styles.outputFiles[0].contents);
write('index.html',read('src/index.html'));
write('NOTICE.txt',['src/notices.txt','LICENSE','licenses/Apache-2.0.txt',face+'LICENSE','node_modules/esbuild/LICENSE.md'].map(p=>read(p).toString().trim()).join('\n\n')+'\n');
write('bricks.lock.json',JSON.stringify({pin,version,sources,files},null,2)+'\n');
console.log('Bricks4Agent',pin,'·',sources.length,'modules ·',Object.keys(files).length,'assets');

import fs from 'node:fs';
import {build} from 'esbuild';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

const entries={drawing:'editor',documents:'documents',vision:'vision'};
export const paths=Object.keys(entries).map(key=>'assets/'+key+'.js');
const virtual={
  bricks:'BasicButton FileInput Progress Link Locale Slider ColorPicker Checkbox Dropdown TextArea TextInput NumberInput Icon',
  engine:'decode render',ui:'$ button dialog message dispose label mount',i18n:'t',features:'loadFeature'
};
// Feature bundles receive the existing widget instances and language registry.
// Classic scripts also work in browsers blocking ESM imports on file URLs.
const shared={name:'shared',setup(ctx){
  ctx.onResolve({filter:/^(bricks|\.\/(features|engine|ui|i18n)\.js)$/},args=>{
    if(!args.importer.replaceAll('\\','/').includes('/src/'))return;
    return {path:args.path.replace('./','').replace('.js',''),namespace:'shared'};
  });
  ctx.onLoad({filter:/.*/,namespace:'shared'},({path})=>{
    const keys=virtual[path].split(' ').join(',');
    return {contents:'export const {'+keys+'}=imageShared.'+path+';'};
  });
}};
export const isShared=file=>file.startsWith('shared:')&&Object.hasOwn(virtual,file.slice(7));
const catalog=(file,re)=>JSON.parse(fs.readFileSync('vendor/'+file,'utf8').match(re)[1]);
function packInfo(){
  // Keep only the public picker fields. The runtime verifies the complete pins.
  const docs=catalog('image-docs/index.js',/^const catalog=(.*);$/m);
  const model=catalog('inpaint/inpaint.js',/\/\* BEGIN PIN \*\/([\s\S]+?)\/\* END PIN \*\//);
  const vision=catalog('model4agent/vision/vision.js',/\/\* BEGIN PACKS \*\/([\s\S]+?)\/\* END PACKS \*\//);
  const info=({id,name,archive,bytes,url})=>({id,name,archive,bytes,url});
  for(const key of ['print','handwriting','glm','translation'])assert(docs[key]?.bytes&&docs[key]?.url,key);
  return {packs:Object.fromEntries(Object.entries(docs).map(([k,v])=>[k,info(v)])),
    objects:vision.filter(p=>p.kind==='object').map(info),model:info(model)};
}
export async function buildFeatures(config,write){
 const manifest={},bundles={};
 for(const [name,entry] of Object.entries(entries)){
  const result=await build({...config,entryPoints:['src/'+entry+'.js'],plugins:[shared],
    define:{...config.define,__PACK_INFO__:JSON.stringify(packInfo())},
    globalName:'imageTool',banner:{js:'document.currentScript.installFeature=function(imageShared){'},
    footer:{js:'return imageTool;};'}});
  const path='assets/'+name+'.js',bytes=result.outputFiles[0].contents;
  const integrity='sha256-'+createHash('sha256').update(bytes).digest('base64');
  manifest[name]={path,integrity};
  bundles[name]=result;
  write(path,bytes);
  console.log(path,bytes.length,'bytes on demand');
 }
 return {manifest,bundles};
}

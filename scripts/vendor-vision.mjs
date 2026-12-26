import fs from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const root='vendor/model4agent/', upstream='../Model4Agent/';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
export const names=['vision/vision.js','vision-panel.js','vision-panel.css','vision/NOTICES.md','vision/licenses/BiRefNet-MIT.txt','LICENSE'];
const refresh=process.argv.includes('--refresh');
const out={project:'https://github.com/forself/Model4Agent',version:'1.5.0',files:{}};
if(refresh)assert.equal(JSON.parse(fs.readFileSync(upstream+'package.json')).version,out.version);
for(const name of names){
  const file=root+name;
  if(refresh){
    fs.mkdirSync(file.slice(0,file.lastIndexOf('/')),{recursive:true});
    fs.copyFileSync(upstream+name,file);
  }
  const bytes=fs.readFileSync(file);
  out.files[name]=sha(bytes);
  if(process.argv.includes('--upstream'))assert.equal(sha(fs.readFileSync(upstream+name)),out.files[name],file);
}
const lock=root+'sources.json';
if(refresh)fs.writeFileSync(lock,JSON.stringify(out,null,2)+'\n');
else assert.deepEqual(JSON.parse(fs.readFileSync(lock)),out);
console.log('Verified Model4Agent '+out.version+' client, catalog, controls and notices.');

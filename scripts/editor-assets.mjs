import fs from 'node:fs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const sha=path=>createHash('sha256').update(fs.readFileSync(path)).digest('hex');
export const docPin=JSON.parse(fs.readFileSync('vendor/image-docs/sources.json'));
export const ocr='vision/ocr-accelerator.js';
export const extras=[ocr,'vendor/image-docs/sources.json',...Object.keys(docPin.files).map(n=>'vendor/image-docs/'+n),'vendor/inpaint/NOTICES.md','vendor/inpaint/LICENSE','vendor/inpaint/inpaint.js'];
export const included=['node_modules/jszip/dist/jszip.min.js','vendor/inpaint/inpaint.js','vendor/image-docs/index.js'];
export const modules=['jszip','core-util-is','immediate','inherits','isarray','lie','pako','process-nextick-args','readable-stream','safe-buffer','setimmediate','string_decoder','util-deprecate'];
export function archiveNotices(){
 return modules.map(id=>{
  const folder='node_modules/'+id+'/';
  const name=id==='isarray'?'README.md':fs.readdirSync(folder).find(n=>/^license(?:\.|$)/i.test(n));
  const meta=JSON.parse(fs.readFileSync(folder+'package.json'));
  const license=fs.readFileSync(folder+name,'utf8');
  assert(/copyright/i.test(license),id);
  return id+' '+meta.version+'\n'+license.trim();
 }).join('\n\n');
}
export function validateExtras(){
 assert.equal(docPin.version,'1.8.0');
 assert.equal(sha(ocr),docPin.accelerator.sha256);
 for(const [n,h] of Object.entries(docPin.files)){
  assert(!n.includes('..')&&!n.startsWith('/'));
  assert.equal(sha('vendor/image-docs/'+n),h,n);
 }
 for(const n of ['NOTICES.zh-TW.md','NOTICES.en.md','licenses/source/translation-worker.js'])assert(docPin.files[n]);
 for(const n of ['inpaint.js','NOTICES.md','LICENSE'])if(fs.existsSync('../Model4Agent/inpaint/'+n))assert.equal(sha('vendor/inpaint/'+n),sha('../Model4Agent/inpaint/'+n),n);
}

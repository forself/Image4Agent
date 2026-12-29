// Produce the public tree only. Browsers restrict integrity attributes on file://.
import {paths} from './features.mjs';
import {docPin,ocr} from './editor-assets.mjs';
import fs from 'node:fs';
import {accelerator,gpu} from './vendor-vision.mjs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const dir='dist/web';
const sha=(b,enc='hex')=>createHash('sha256').update(b).digest(enc);
const integrity='sha256-'+sha(fs.readFileSync('assets/studio.js'),'base64');
const features=paths.map(f=>'sha256-'+sha(fs.readFileSync(f),'base64'));
const names=[...paths,ocr,'index.html','assets/studio.js','assets/studio.css','assets/share.png',accelerator,'LICENSE','NOTICE.txt','downloads/Image4Agent.zip','downloads/Image4Agent.zip.sha256'];
const files={};
for(const f of names){
  let buf=fs.readFileSync(f);
  if(f==='index.html'){
    const html=buf.toString();
    assert.equal(html.split('<script defer').length,2);
    buf=Buffer.from(html.replace('<script defer','<script integrity="'+integrity+'" defer'));
  }
  fs.mkdirSync(path.dirname(path.join(dir,f)),{recursive:true});
  fs.writeFileSync(path.join(dir,f),buf);
  files[f]=sha(buf);
}
const csp="default-src 'none'; script-src '"+integrity+"' '"+gpu.integrity+"' '"+docPin.accelerator.integrity+"' '"+features.join("' '")+"' 'wasm-unsafe-eval'; worker-src blob:; style-src 'self'; img-src 'self' blob: data:; font-src 'self' data:; connect-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'";
fs.writeFileSync('dist/web.json',JSON.stringify({features,ocrIntegrity:docPin.accelerator.integrity,integrity,acceleratorIntegrity:gpu.integrity,csp,files},null,2)+'\n');
console.log('Web: '+names.length+' public files. '+integrity);

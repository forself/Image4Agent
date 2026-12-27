// Keep the test allowlists independent of the deployed manifest. A new executable
// must be approved here and must be used only by the workflow that requested it.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';

export const startup={'index.html':'text/html','assets/studio.css':'text/css','assets/studio.js':'text/javascript'};
export const modules={drawing:'assets/drawing.js',documents:'assets/documents.js',vision:'assets/vision.js'};
export const assetsFor=(...paths)=>({...startup,...Object.fromEntries(paths.map(p=>[p,'text/javascript']))});
const digest=bytes=>'sha256-'+createHash('sha256').update(bytes).digest('base64');
const hashes=new Map();
function integrity(path){
  if(!hashes.has(path))hashes.set(path,digest(readFileSync(new URL('../'+path,import.meta.url))));
  return hashes.get(path);
}

export function assertScriptPolicy(csp){
  const directives=csp.split(';').map(s=>s.trim().split(/\s+/));
  const sources=directives.filter(([key])=>key==='script-src'||key==='script-src-elem');
  assert(sources.some(([key])=>key==='script-src'),'Missing script-src response policy');
  const files=['assets/studio.js','vision/accelerator.js','vision/ocr-accelerator.js',...Object.values(modules)];
  const expected=[...files.map(f=>"'"+integrity(f)+"'"),"'wasm-unsafe-eval'"];
  for(const [key,...values] of sources)assert.deepEqual(values,expected,key);
  assert.deepEqual(directives.find(([key])=>key==='worker-src'),['worker-src','blob:']);
  assert.deepEqual(directives.find(([key])=>key==='connect-src'),['connect-src',"'none'"]);
}

// Record before navigation. This also checks file:// scripts, where CSP and
// SRI cannot protect the local files and HTTP interception cannot see them.
export function watchModules(page,base){
  const known=new Map(Object.values(modules).map(path=>[new URL(path,base).href,path]));
  const loaded=[],checks=[];
  page.on('request',req=>{
    const path=known.get(req.url());
    if(path)loaded.push(path);
  });
  page.on('response',res=>{
    const path=known.get(res.url());
    if(!path)return;
    checks.push((async()=>{
      const data=res.url().startsWith('file:')?readFileSync(fileURLToPath(res.url())):await res.body();
      return digest(data);
    })().then(hash=>[path,hash],err=>[path,err.message]));
  });
  return async(...expected)=>{
    assert.deepEqual([...loaded].sort(),[...expected].sort(),'Unexpected feature script requests');
    const results=await Promise.all(checks);
    assert.deepEqual(results.map(([p])=>p).sort(),[...expected].sort(),'Missing feature script responses');
    for(const [path,hash] of results)assert.equal(hash,integrity(path),path);
  };
}

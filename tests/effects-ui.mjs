// Browser acceptance for Image4Agent layer styles, with a transparent fixture.
// node tests/effects-ui.mjs [--root DIR | --serve | --url HTTPS] [--channel msedge]
import {assetsFor,modules,watchModules} from './feature-assets.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

const str={type:'string'},flag={type:'boolean'};
const {values:args}=parseArgs({options:{url:str,channel:str,root:str,serve:flag,width:str,label:str,parallel:flag}});
const views=[[1440,900],[1024,768],[768,1024],[390,844]].filter(([w])=>!args.width||w===Number(args.width));
assert(views.length&&!(args.url&&(args.root||args.serve)));
const root=resolve(args.root||(args.serve?'dist/web':'.')),offline=!args.url&&!args.serve;
const manifest=offline?null:JSON.parse(await readFile('dist/web.json','utf8'));
const assets=assetsFor(modules.drawing);
const channel=args.channel||'chrome',hash=b=>createHash('sha256').update(b).digest('hex');
const label=args.label||(args.url?'azure':args.serve?'http':'zip');
const out='output/effects/'+label+'-'+channel;
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let srv;
try{
 let url;
 if(offline)url=pathToFileURL(resolve(root,'index.html'));
 else if(args.serve){
   srv=createServer(async(req,res)=>{
     const key=req.url==='/'?'index.html':req.url.slice(1);
     if(req.method!=='GET'||!Object.hasOwn(assets,key))return res.writeHead(404).end();
     try{
       const data=await readFile(resolve(root,key));
       res.writeHead(200,{'Content-Type':assets[key]+'; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':manifest.csp}).end(data);
     }catch{res.writeHead(404).end()}
   });
   srv.listen(0,'127.0.0.1');await once(srv,'listening');
   url=new URL('http://127.0.0.1:'+srv.address().port+'/');
 }else{
   url=new URL(args.url);
   assert(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&(url.pathname.endsWith('/')||url.pathname.endsWith('/index.html')));
 }
 if(args.parallel)await Promise.all(views.map(([w,h])=>run(url,w,h)));
 else for(const [w,h] of views)await run(url,w,h);
}finally{srv?.close();await browser.close()}

async function run(url,width,height){
 const touch=width<=1024,version=browser.version();
 const session=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,
   serviceWorkers:'block',acceptDownloads:true,offline});
 const page=await session.newPage(),verified=[],verifyModules=watchModules(page,url);
 const report={width,height,channel,touch,version,offline,steps:[],errors:[],network:[],hashes:{},passed:false};
 const requests=new Map(Object.keys(assets).map(k=>[new URL(k,url).href,k]));requests.set(url.href,'index.html');
 page.setDefaultTimeout(10000);
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('websocket',()=>report.errors.push('Unexpected WebSocket'));
 page.on('response',r=>{
   const key=requests.get(r.url());
   if(key)verified.push((async()=>{report.hashes[key]=hash(offline?await readFile(fileURLToPath(r.url())):await r.body())})().catch(()=>report.errors.push('Unreadable '+key)));
 });
 await session.route(/^https?:/i,r=>{
   const req=r.request(),target=req.url();
   if(!offline&&requests.has(target)&&req.method()==='GET'&&!req.postDataBuffer()){
     report.network.push(requests.get(target));return r.continue();
   }
   report.errors.push('Unexpected HTTP request');return r.abort();
 });
 await page.addInitScript(()=>{
   window.violations=[];
   document.addEventListener('securitypolicyviolation',e=>violations.push(e.effectiveDirective));
 });
 const $=id=>page.locator('#'+id),stage=$('edSurface');
 const click=target=>(typeof target==='string'?$(target):target)[touch?'tap':'click']();
 const step=name=>{report.steps.push(name);assert.deepEqual(report.errors,[])};
 const shot=name=>page.screenshot({path:out+'/'+width+'-'+name+'.png'});
 const picker=async(id,file)=>{
   const [p]=await Promise.all([page.waitForEvent('filechooser'),click(id)]);await p.setFiles(file);
 };
 const download=async id=>{
   const [d]=await Promise.all([page.waitForEvent('download'),click(id)]);
   const parts=[];for await(const chunk of await d.createReadStream())parts.push(chunk);
   return {name:d.suggestedFilename(),buffer:Buffer.concat(parts),mimeType:'application/octet-stream'};
 };
 const tab=async name=>{await click('edTab-'+name);await $('edPage-'+name).waitFor()};
 const select=async(id,value)=>{await click(id);await click(page.locator('[data-value="'+value+'"]:visible').first())};
 const slider=async(id,v)=>{await $(id).fill(String(v));assert.equal(await $(id).inputValue(),String(v))};
 const rgb=async(id,v)=>{
   const input=$(id).locator('input[type=text]');
   await input.fill(v);await input.blur();assert.equal((await input.inputValue()).toLowerCase(),v);
 };
 const at=(x,y)=>stage.evaluate((c,[u,v])=>[...c.getContext('2d').getImageData(u,v,1,1).data],[x,y]);
 const png=()=>stage.evaluate(c=>c.toDataURL());
 const properties=async()=>{if(!await $('edFX-gradient').isVisible())await click('edEffects');await $('edFX-gradient').waitFor()};
 const layout=async()=>{
   const overflow=await page.evaluate(()=>['edRoot','edInspector','edCommands'].filter(id=>{
     const el=document.getElementById(id);return el&&el.scrollWidth>el.clientWidth+2;
   }));
   assert.deepEqual(overflow,[]);
 };
 try{
   const result=await page.goto(url.href);
   if(!offline){
     assert.equal(result.status(),200);
     assert.equal(result.headers()['content-security-policy'],manifest.csp);
     assert.equal(await page.locator('script[src$="assets/studio.js"]').getAttribute('integrity'),manifest.integrity);
   }
   await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
   await verifyModules();
   await click('newDrawing');await $('edRoot').waitFor();await tab('layers');await click('edTool-hand');
   await page.waitForFunction(()=>document.getElementById('edSurface').width===1200);
   assert.deepEqual(await at(600,400),[0,0,0,0]);
   await layout();step('Open blank canvas');
   const fixture=await page.evaluate(()=>{
     const c=document.createElement('canvas');c.width=800;c.height=480;
     const g=c.getContext('2d');g.fillStyle='green';g.fillRect(64,64,672,352);
     g.clearRect(364,184,72,112);
     return c.toDataURL().split(',')[1];
   });
   await picker('edAddImage',{name:'frame.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});
   await page.waitForFunction(()=>document.getElementById('edLayerList').textContent.includes('frame.png'));
   await click('edTool-hand');
   assert.deepEqual(await at(600,400),[0,0,0,0]);assert.deepEqual(await at(400,400),[0,128,0,255]);
   await click('edAddGradient');await properties();
   await rgb('edFX-gradientStart','#ff0000');await rgb('edFX-gradientEnd','#0000ff');
   const left=await at(10,400),right=await at(1190,400);
   assert(left[0]>246&&right[2]>246);step('Linear gradient and color pickers');
   await slider('edFX-gradientAngle',90);
   assert((await at(600,10))[0]>246&&(await at(600,790))[2]>246);
   await slider('edFX-gradientOpacity',40);
   const partial=await at(600,10);assert(partial[0]<220);
   await slider('edFX-gradientOpacity',100);
   await select('edFX-gradient','radial');assert((await at(600,400))[0]>250);
   assert(!(await $('edFX-gradientAngle').isVisible()),'angle only applies to the linear gradient');
   await layout();step('Angle, strength and radial fill');
   await click('edFX-clipped');
   assert.deepEqual(await at(600,400),[0,0,0,0]);assert.deepEqual(await at(100,300),[0,0,0,0]);
   const fill=await at(400,400);assert(fill[0]>155&&fill[2]>75&&fill[3]===255);
   await click('edUndo');assert((await at(600,400))[0]>250);
   await click('edRedo');assert.deepEqual(await at(600,400),[0,0,0,0]);
   await shot('clipping');step('Clip to visible pixels and undo/redo');
   await select('edBlend','multiply');assert.deepEqual(await at(400,400),[0,0,0,255]);
   await select('edBlend','source-over');
   await click(page.locator('#edLayerList [data-layer]').filter({hasText:'frame.png'}));await properties();
   await slider('edFX-outlineSize',8);await rgb('edFX-outlineColor','#0000ff');
   assert.deepEqual(await at(260,400),[0,0,255,255]);assert.deepEqual(await at(254,400),[0,0,0,0]);
   await click('edFX-shadow');
   await rgb('edFX-shadowColor','#00ff00');
   await slider('edFX-shadowX',30);await slider('edFX-shadowY',0);
   await slider('edFX-shadowBlur',0);await slider('edFX-shadowOpacity',50);
   const shadow=await at(960,400);
   assert(shadow[1]===255&&Math.abs(shadow[3]-128)<=1);
   await slider('edFX-shadowBlur',8);await layout();await shot('styles');step('Blend, stroke and shadow controls');
   const before=await png(),downloaded=await download('edPNG');
   assert(downloaded.name.endsWith('.png'));
   const same=await stage.evaluate(async(c,base64)=>{
     const raw=Uint8Array.from(atob(base64),v=>v.charCodeAt(0));
     const bitmap=await createImageBitmap(new Blob([raw],{type:'image/png'}));
     const target=document.createElement('canvas');target.width=bitmap.width;target.height=bitmap.height;
     target.getContext('2d').drawImage(bitmap,0,0);bitmap.close();
     const data=el=>el.getContext('2d').getImageData(0,0,el.width,el.height).data;
     const a=data(c),b=data(target);
     return a.length===b.length&&a.every((v,i)=>b[i]===v);
   },downloaded.buffer.toString('base64'));
   assert(same,'PNG pixels differ from editor');report.png=hash(downloaded.buffer);step('Exact PNG preview');
   await tab('project');
   const file=await download('edSave');assert(file.name.endsWith('.i4a'));
   const doc=JSON.parse(file.buffer.toString('utf8')).document;
   assert(doc.layers.some(l=>l.gradient==='radial'&&l.clipped&&l.gradientOpacity===1));
   assert(doc.layers.some(l=>l.shadow&&l.shadowOpacity===.5&&l.outlineSize===8));
   await picker('edLoad',file);await $('edPage-layers').waitFor();await click('edTool-hand');
   assert.equal(hash(await png()),hash(before));step('Reopen styled .i4a');
   assert.deepEqual(await page.evaluate(()=>violations),[]);
   await Promise.all(verified);
   for(const key of Object.keys(assets)){
     const digest=offline?hash(await readFile(resolve(root,key))):manifest.files[key];
     assert.equal(report.hashes[key],digest,key);
   }
   await verifyModules(modules.drawing);
   assert.deepEqual([...report.network].sort(),offline?[]:Object.keys(assets).sort());
   step('Asset hashes, CSP and no unexpected requests');
   report.passed=true;console.log(channel,label,width,report.steps.length,'checks PASS',report.png.slice(0,12));
 }catch(e){
   report.errors.push(e.message);await shot('failure').catch(()=>{});throw e;
 }finally{
   await writeFile(out+'/'+width+'.json',JSON.stringify(report,null,2));
   await session.close();
 }
}

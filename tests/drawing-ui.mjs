// End-to-end workspace, gestures, palm rejection and pen pressure with real desktop pointer and touch events.
// --root <unpacked ZIP> | --root dist/web --serve | --url https://.../Image4Agent/
import {mobileActions} from './mobile-actions.mjs';
import {assetsFor,modules,watchModules} from './feature-assets.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {parseArgs} from 'node:util';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';

const str={type:'string'},yes={type:'boolean'};
const {values:a}=parseArgs({options:{url:str,root:str,serve:yes,parallel:yes,channel:str,label:str,width:str}});
assert(!(a.url&&(a.root||a.serve)));
const browser=await chromium.launch({channel:a.channel||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
const root=resolve(a.root||(a.serve?'dist/web':'.')),release=a.url||a.serve;
const files=assetsFor(modules.drawing);
const hash=data=>createHash('sha256').update(data).digest('hex');
const manifest=release?JSON.parse(await readFile('dist/web.json','utf8')):null;
const mode=a.label||(a.url?'azure':a.serve?'sri':'zip');
const sizes=[[1440,900],[1024,768],[820,1180],[768,1024],[390,844],[320,680],[720,360]].filter(([w])=>!a.width||+a.width===w);
assert(sizes.length&&/^[a-z0-9_-]+$/i.test(mode));
let server,target;
try{
 if(a.url){
  target=new URL(a.url);
  assert(target.protocol==='https:'&&target.pathname.endsWith('/')&&!target.username&&!target.password&&!target.search&&!target.hash);
 }else if(a.serve){
  server=createServer(async(req,res)=>{
   const f=req.url==='/'?'index.html':req.url.slice(1);
   if(req.method!=='GET'||!Object.hasOwn(files,f))return res.writeHead(404).end();
   const bytes=await readFile(resolve(root,f));
   res.writeHead(200,{'Content-Security-Policy':manifest.csp,'Content-Type':files[f]+';charset=utf-8'});res.end(bytes);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  target=new URL('http://127.0.0.1:'+server.address().port+'/');
 }else target=pathToFileURL(resolve(root,'index.html'));
 if(a.parallel){
  const jobs=await Promise.allSettled(sizes.map(([w,h])=>run(w,h)));
  for(const job of jobs)if(job.status==='rejected')throw job.reason;
 }else for(const [w,h] of sizes)await run(w,h);
}finally{server?.close();await browser.close()}

async function run(width,height){
 const touch=width<1000,offline=target.protocol==='file:';
 const dir=resolve('output/drawing-ui',mode+'-'+width);
 await mkdir(dir,{recursive:true});
 const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:true,offline,acceptDownloads:true,serviceWorkers:'block'});
 const page=await context.newPage(),cdp=await context.newCDPSession(page);
 const report={mode,width,height,touch,offline,version:browser.version(),steps:[],errors:[],network:[],passed:false};
 const allowed=new Map(Object.keys(files).map(f=>[new URL(f==='index.html'?'':f,target).href,f]));
 const http=[],verifyModules=watchModules(page,target);
 page.setDefaultTimeout(9000);
 page.on('pageerror',e=>report.errors.push(e.message));
 page.on('websocket',()=>report.errors.push('unexpected socket'));
 page.on('request',req=>{if(/^https?:/i.test(req.url()))report.network.push(new URL(req.url()).pathname)});
 page.on('response',res=>{if(allowed.has(res.url())&&!offline)http.push(res)});
 await context.route(/^https?:/i,route=>{
  const req=route.request();
  if(!offline&&allowed.has(req.url())&&req.method()==='GET')return route.continue();
  report.errors.push('unexpected request '+new URL(req.url()).pathname);return route.abort();
 });
 const $=id=>page.locator('#'+id),canvas=$('edSurface');
 const shot=name=>page.screenshot({path:resolve(dir,name+'.png')});
 const step=name=>{assert.deepEqual(report.errors,[]);report.steps.push(name)};
 const settle=async()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
 async function click(id){
  const b=$(id);
  await b.scrollIntoViewIfNeeded();await settle();
  if(touch)await b.tap();else await b.click();
 }
const touchSend=(type,points)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(([x,y],i)=>({x,y,id:i+1}))});
 const pen=(type,x,y,force=.7)=>cdp.send('Input.dispatchMouseEvent',{type,x,y,button:'left',pointerType:'pen',buttons:type==='mouseReleased'?0:1,force,clickCount:1});
 const bounds=async()=>{const b=await canvas.boundingBox();return {x:b.x+b.width/2,y:b.y+b.height/2,b}};
 const digest=async()=>hash(await canvas.evaluate(c=>c.toDataURL()));
 const layers=()=>page.locator('#edLayerList [data-layer]').count();
 const touchStroke=async(x,y)=>{
  await touchSend('touchStart',[[x-34,y]]);await touchSend('touchMove',[[x,y]]);await page.waitForTimeout(90);
  await touchSend('touchEnd',[]);await settle();
 };
 try{
  const res=await page.goto(target.href);
  await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  if(!offline){
   assert.equal(res.headers()['content-security-policy'],manifest.csp);
   assert.equal(http.length,3);
   for(const r of http)assert.equal(hash(await r.body()),manifest.files[allowed.get(r.url())]);
  }
  const sample=await page.evaluate(()=>{const c=document.createElement('canvas');c.width=122;c.height=85;return c.toDataURL().split(',')[1]});
  await page.locator('#open input[type=file]').setInputFiles({name:'keep-me.png',mimeType:'image/png',buffer:Buffer.from(sample,'base64')});
  await page.waitForFunction(()=>document.querySelector('#source').textContent==='keep-me.png');
  await verifyModules();
  await click('newDrawing');await canvas.waitFor();await settle();
  const issues=await page.evaluate(()=>{
   const root=document.querySelector('#edRoot'),v=root.getBoundingClientRect();
   const fail=['edRoot','edMain','edTop','edRail','edTabs','edInspector','edBar'].filter(id=>{const el=document.getElementById(id);return el.scrollWidth-el.clientWidth>2});
   if(v.height<window.innerHeight-3||v.width<window.innerWidth-3)fail.push('incomplete');
   return fail;
  });assert.deepEqual(issues,[]);
  assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]),[1200,800]);
  await shot('drawing');step('direct full workspace and controls');
  const empty=await digest(),orig=await bounds(),{x,y}=orig;
  assert(orig.b.height>65);
  await touchSend('touchStart',[[x-36,y],[x+36,y]]);
  await touchSend('touchMove',[[x-45,y-24],[x+57,y+36]]);
  await touchSend('touchMove',[[x-49,y-30],[x+71,y+44]]);
  await touchSend('touchEnd',[]);await settle();
  const [factor,angle]=await $('edStack').evaluate(el=>[+el.dataset.zoom,+el.dataset.rotation]);
  assert(factor>1.6&&angle>20&&angle<46,JSON.stringify([factor,angle]));
  assert((await bounds()).x>x+4);
  assert.equal(await digest(),empty);assert(await $('edUndo').isDisabled());
  await shot('gesture');step('two finger pan pinch rotate, no residual ink or history');

  const [tx,ty]=await $('edStack').evaluate(el=>{
   const b=el.getBoundingClientRect(),a=Number(el.dataset.rotation)*Math.PI/180;
   return [b.x+b.width/2+el.clientWidth*.085*Math.cos(a),b.y+b.height/2+el.clientWidth*.085*Math.sin(a)];
  });
  await page.mouse.click(tx,ty);await settle();
  assert(await canvas.evaluate(c=>c.getContext('2d').getImageData(695,393,16,16).data.some(v=>v)));
  const rotatedMark=await digest();
  await click('edFit');await settle();assert.equal(await digest(),rotatedMark);
  await click('edUndo');assert.equal(await digest(),empty);
  await click('edRotateView');assert.equal(+await $('edStack').getAttribute('data-rotation'),90);
  await click('edFit');
  await click('edCompact');assert(!await $('edSidebar').isVisible());
  await click('edCompact');assert(await $('edSidebar').isVisible());
  step('inverse pointer coordinates, fit, rotation and folding');
  await click('edPenOnly');await touchStroke(x,y);assert.equal(await digest(),empty);
  await pen('mousePressed',x-33,y,.18);
  await touchSend('touchStart',[[x,y+30]]);
  await touchSend('touchEnd',[]);
  await pen('mouseMoved',x,y,.55);await pen('mouseMoved',x+33,y,.98);
  await pen('mouseReleased',x+33,y,0);await settle();
  assert.notEqual(await digest(),empty);
  const paint=await canvas.evaluate(c=>{
   const g=c.getContext('2d');
   const counts=[];for(let x=0;x<c.width;x++){
    let count=0;const p=g.getImageData(x,0,1,c.height).data;
    for(let i=3;i<p.length;i+=4)if(p[i]>100)count++;
    if(count)counts.push(count);
   }
   const a=counts[Math.floor(counts.length/5)],b=counts[Math.floor(counts.length*.8)];
   return {small:a,large:b}
  });
  assert(paint.large>paint.small,JSON.stringify(paint));report.pressure=paint;
  await click('edUndo');assert.equal(await digest(),empty);
  await click('edPenOnly');
  await page.waitForTimeout(570);await touchStroke(x,y);assert.notEqual(await digest(),empty);
  step('pen pressure, pen-only, palm rejection and touch re-enable');
  await click('edApply');await $('edRoot').waitFor({state:'hidden'});
  await page.waitForFunction(()=>document.querySelector('#source').textContent==='繪圖-1.png');
  assert.equal(await page.locator('#queue .entry').count(),2);
  await mobileActions(page,click).tool('openEditor');await canvas.waitFor();
  await click('edTab-layers');assert.equal(await layers(),1);
  await click('edClose');await $('edRoot').waitFor({state:'hidden'});
  const original=page.locator('#queue .entry .pick').first();
  assert.match(await original.getAttribute('aria-label'),/keep-me\.png/);
  await original.click();await page.waitForFunction(()=>document.querySelector('#source').textContent==='keep-me.png');
  step('new document preserves original queue, editable on reopen');
  await click('newDrawing');await click('edTab-project');
  for(const [id,n] of [['edNewWidth',600],['edNewHeight',400]]){
   await $(id).fill(String(n));await $(id).press('Tab');
  }
  await click('edNew');await settle();assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]),[600,400]);
  step('custom blank canvas');
  await verifyModules(modules.drawing);
  assert.equal(report.network.length,offline?0:Object.keys(files).length);
  await page.goto('about:blank');
  await page.goto(target.href+'#draw');await canvas.waitFor();await settle();
  assert.deepEqual(await canvas.evaluate(c=>[c.width,c.height]),[1200,800]);
  await verifyModules(modules.drawing,modules.drawing);
  assert.equal(report.network.length,offline?0:2*Object.keys(files).length);step('direct #draw entry');
  report.passed=true;
  console.log(mode,width,height,report.steps.length,'PASS');
 }catch(e){
  report.errors.push(String(e));await shot('failure');console.error(width,e.message.slice(0,200));throw e;
 }finally{
  await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2));await context.close();
 }
}

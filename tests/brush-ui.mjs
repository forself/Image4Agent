// End-to-end painting and selection with real desktop pointer and touch events.
// --root <unpacked ZIP> | --root dist/web --serve | --url https://.../Image4Agent/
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
const sizes=[[1440,900],[768,1024],[390,844]].filter(([w])=>!a.width||+a.width===w);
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
 const dir=resolve('output/brush-ui',mode+'-'+width);
 await mkdir(dir,{recursive:true});
 const context=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,offline,acceptDownloads:true,serviceWorkers:'block'});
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
 async function slider(id,value){
  await $(id).scrollIntoViewIfNeeded();await settle();
  await $(id).fill(String(value));await $(id).blur();
  assert.equal(await $(id).inputValue(),String(value));
 }
 async function path(points){
  const b=await canvas.boundingBox();
  assert(b?.width>90&&b.height>60);
  for(const [i,[x,y]] of points.entries()){
   const p={x:b.x+x*b.width,y:b.y+y*b.height};
   if(touch){
    if(i)await page.waitForTimeout(30);
    await cdp.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{...p,id:1}]});
   }else{
    await page.mouse.move(p.x,p.y,{steps:i?4:1});
    if(!i)await page.mouse.down();
   }
  }
  if(touch){
   await page.waitForTimeout(75);
   await cdp.send('Input.dispatchTouchEvent',{type:'touchEnd',touchPoints:[]});
   await page.waitForTimeout(100);
  }else await page.mouse.up();
  await settle();
 }
 async function png(name){
   const [d]=await Promise.all([page.waitForEvent('download'),click('edPNG')]);
   const bytes=await readFile(await d.path());
   assert(d.suggestedFilename().endsWith('.png'));
   const sample=await page.evaluate(async data=>{
     const b=new Uint8Array(Array.from(atob(data),s=>s.charCodeAt(0)));
     const image=await createImageBitmap(new Blob([b],{type:'image/png'}));
     const {width:w,height:h}=image;
     const c=Object.assign(document.createElement('canvas'),{width:w,height:h});
     const g=c.getContext('2d');g.drawImage(image,0,0);image.close();
     const alpha=(x,y)=>g.getImageData(Math.floor(x*w),Math.floor(y*h),1,1).data[3];
     const a=g.getImageData(0,Math.floor(.3*h),w,1).data;
     let fractional=0;
     for(let k=3;k<a.length;k+=4)if(a[k]&&a[k]<255)fractional++;
     return {w,h,inner:alpha(.295,.30),outer:alpha(.8,.75),fractional,far:alpha(.89,.30)};
   },bytes.toString('base64'));
   assert.deepEqual([sample.w,sample.h],[1200,800]);
   report[name]={...sample,sha256:hash(bytes)};
   return sample;
 }
 try{
  const res=await page.goto(target.href);
  await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  if(manifest){
   assert.equal(res.headers()['content-security-policy'],manifest.csp);
   assert.equal(await page.locator('script[src$="assets/studio.js"]').getAttribute('integrity'),manifest.integrity);
   for(const r of http)assert.equal(hash(await r.body()),manifest.files[allowed.get(r.url())]);
  }
  await verifyModules();
  await click('newDrawing');await canvas.waitFor({state:'visible'});
  await page.waitForFunction(()=>document.querySelector('#edSurface').width===1200);
  await settle();
  const pixels=async()=>canvas.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(x=>x));
  assert.equal(await pixels(),false);
  step('direct blank 1200 × 800 canvas');
  const row=[],names=['round','watercolor','oil','spray','chalk'];
  for(const [i,name] of names.entries()){
    await click('edBrushKind-'+name);
    await slider('edBrush',56);
    await slider('edSmooth',68);
    const y=.12+i*.19;
    await path([[.12,y],[.22,y-.017],[.40,y+.026],[.59,y-.012],[.72,y],[.84,y]]);
    const values=await canvas.evaluate((c,mid)=>{
     const pix=c.getContext('2d').getImageData(0,Math.round(c.height*mid)-66,c.width,132).data;
     const alpha=pix.filter((_,j)=>j%4===3);
     return {painted:alpha.filter(Boolean).length,variety:new Set(alpha).size};
    },y);
    assert(values.painted>1400&&values.variety>6,JSON.stringify([name,values]));
    row.push({name,...values});
  }
  assert.equal(new Set(row.map(r=>r.painted)).size,5);
  report.brushes=row;
  await shot('tips');
  step('round, watercolor, oil, spray and chalk, smoothing, pressure-ready brush size');
  for(const name of names)await click('edUndo');
  assert.equal(await pixels(),false);
  await click('edRedo');assert.equal(await pixels(),true);await click('edUndo');
  step('stroke undo and redo');
  await click('edTool-lasso');
  await path([[.2,.2],[.80,.2],[.2,.85],[.2,.2]]);
  await shot('lasso');
  await slider('edFeather',42);await click('edFeatherApply');
  await click('edTool-fill');await path([[.295,.30]]);
  const selected=await png('feathered');
  assert(selected.inner===255&&selected.outer===0&&selected.fractional>40,JSON.stringify(selected));
  step('lasso and feathered bucket, guide-free PNG');
  await click('edUndo');await click('edInvertSelection');
  await click('edTool-fill');await path([[.8,.75]]);
  const inverted=await png('inverted');
  assert(inverted.inner===0&&inverted.outer===255&&inverted.fractional>40,JSON.stringify(inverted));
  step('invert and masked fill');
  await click('edClearSelection');await click('edUndo');
  assert.equal(await pixels(),false);
  await click('edBrushKind-round');await slider('edBrush',95);
  await path([[.18,.30],[.40,.30]]);
  await path([[.72,.30],[.95,.30]]);
  await click('edTool-wand');await path([[.295,.30]]);
  await shot('wand');
  await click('edTool-eraser');await slider('edBrush',155);
  await path([[.12,.30],[.94,.30]]);
  const erased=await png('erased');
  assert(erased.inner===0&&erased.far===255,JSON.stringify(erased));
  await click('edClearSelection');
  const clean=await png('clean');
  assert.deepEqual(clean,erased);
  assert.equal(report.clean.sha256,report.erased.sha256,'selection guides changed the export');
  step('contiguous magic wand masks eraser, unselected pixels unchanged');
  await verifyModules(modules.drawing);
  assert.equal(report.network.length,offline?0:Object.keys(files).length);
  report.passed=true;
  console.log(mode,width,report.steps.length,'stages PASS');
 }catch(e){
  report.status=await $('edStatus').textContent().catch(()=>'');
  report.errors.push(e.message);await shot('failure');throw e;
 }finally{
  await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2));
  await context.close();
 }
}

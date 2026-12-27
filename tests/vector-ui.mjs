// Browser exercise of the actual packaged UI. New desktop or touch profile per width.
// node tests/vector-ui.mjs --root output/... | --serve | --url https://.../
import {assetsFor,modules,watchModules} from './feature-assets.mjs';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
const str={type:'string'},flag={type:'boolean'};
const {values:args}=parseArgs({options:{root:str,url:str,serve:flag,width:str,channel:str,label:str}});
assert([args.root,args.serve,args.url].filter(Boolean).length<=1);
const browser=await chromium.launch({channel:args.channel||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
const offline=!args.url&&!args.serve,home=resolve(args.root||'.');
const manifest=offline?null:JSON.parse(await readFile('dist/web.json','utf8'));
const allowed=assetsFor(modules.drawing);
const hash=data=>createHash('sha256').update(data).digest('hex');
const dirs='output/vector-ui/'+(args.label||(offline?'zip':args.url?'azure':'http'));
let server;
try{
 let target;
 if(args.serve){
  server=createServer(async(req,res)=>{
   const key=req.url==='/'?'index.html':req.url.slice(1);
   if(!Object.hasOwn(allowed,key))return res.writeHead(404).end();
   const headers={'Content-Type':allowed[key]+';charset=utf-8','Cache-Control':'no-store'};
   if(key==='index.html')headers['Content-Security-Policy']=manifest.csp;
   res.writeHead(200,headers).end(await readFile(resolve('dist/web',key)));
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  target=new URL('http://127.0.0.1:'+server.address().port+'/');
 }else if(args.url){
  target=new URL(args.url);
  assert(target.protocol==='https:'&&target.pathname.endsWith('/')&&!target.search&&!target.hash&&!target.username&&!target.password);
 }else target=pathToFileURL(resolve(home,'index.html'));
 const cases=[[1440,900],[768,1024],[390,844]].filter(([w])=>!args.width||String(w)===args.width);
 assert(cases.length);
 const results=await Promise.allSettled(cases.map(([w,h])=>run(target,w,h)));
 for(const r of results)if(r.status==='rejected')throw r.reason;
}finally{server?.close();await browser.close()}

async function run(url,width,height){
 const touch=width<=768,dir=dirs+'-'+width;
 await mkdir(dir,{recursive:true});
 const p=await browser.newPage({viewport:{width,height},isMobile:touch,hasTouch:touch,offline,acceptDownloads:true});
 p.setDefaultTimeout(12000);
 const cdp=await p.context().newCDPSession(p);
 const report={width,height,offline,touch,steps:[],requests:[],errors:[],assets:{},passed:false};
 const allowedMap=new Map(Object.keys(allowed).map(f=>[new URL(f==='index.html'?'':f,url).href,f]));
 const assets=[],verifyModules=watchModules(p,url);
 p.on('pageerror',err=>report.errors.push(err.message));
 p.on('websocket',()=>report.errors.push('Unexpected web socket'));
 p.on('response',response=>{
  const f=allowedMap.get(response.url());if(!f)return;
  assets.push(response.body().then(b=>report.assets[f]=hash(b)).catch(err=>report.errors.push(err.message)));
 });
 await p.route(/^https?:/i,r=>{
  const req=r.request();report.requests.push(req.url());
  if(!offline&&req.method()==='GET'&&!req.postDataBuffer()&&allowedMap.has(req.url()))return r.continue();
  report.errors.push('Unexpected request '+req.url());return r.abort();
 });
 const $=id=>p.locator('#'+id);
 const click=id=>$(id)[touch?'tap':'click']();
 const status=()=> $('edStatus').textContent();
 const wait=async target=>p.waitForFunction(text=>document.querySelector('#edStatus').textContent.includes(text),target);
 const stage=label=>{assert.deepEqual(report.errors,[]);report.steps.push(label)};
 const snap=key=>p.screenshot({path:dir+'/'+key+'.png'});
 async function move(x,y,u=x,v=y){
  const b=await $('edSurface').boundingBox();assert(b&&b.width>140&&b.height>90);
  const pt=(x,y)=>({x:b.x+x*b.width,y:b.y+y*b.height});
  const from=pt(x,y),to=pt(u,v);
  if(touch){
   const send=(type,pos)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pos?[{...pos,id:1}]:[]});
   await send('touchStart',from);
   if(x!==u||y!==v){
    await p.waitForTimeout(60);await send('touchMove',to);await p.waitForTimeout(90);
   }
   await send('touchEnd');await p.waitForTimeout(110);
  }else{
   await p.mouse.move(from.x,from.y);await p.mouse.down();
   if(x!==u||y!==v)await p.mouse.move(to.x,to.y,{steps:5});
   await p.mouse.up();
  }
 }
 async function svg(){
  const filePromise=p.waitForEvent('download');await click('edExportSVG');
  const file=await filePromise;
  assert(file.suggestedFilename().endsWith('.svg'));
  const raw=await readFile(await file.path(),'utf8');
  assert(!raw.includes('script'));assert(raw.includes('viewBox="0 0 1200 800"'));
  return raw;
 }
 try{
  const res=await p.goto(url.href);
  if(!offline)assert.equal(res.headers()['content-security-policy'],manifest.csp);
  await p.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  await verifyModules();
  await click('newDrawing');await $('edRoot').waitFor();
  assert.equal(await $('edSurface').evaluate(c=>c.width+' '+c.height),'1200 800');
  await click('edQuick-pen');
  assert.equal(await $('edTool-pen').getAttribute('aria-pressed'),'true');
  stage('New drawing and pen shortcut');
  await move(.16,.5);await move(.48,.5,.48,.22);await move(.84,.5);
  await click('edPenFinish');await wait('控制柄');
  assert.equal(await $('edTool-node').getAttribute('aria-pressed'),'true');
  await snap('handles');
  const raw=await svg();assert.equal((raw.match(/<path\b/g)||[]).length,1);
  assert.equal((raw.match(/\bC /g)||[]).length,2);assert(!raw.includes('<image'));
  stage('Drag to draw a cubic and export editable SVG');
  await move(.48,.5,.48,.63);const changed=await svg();assert.notEqual(changed,raw);
  await move(.48,.35,.58,.20);const edited=await svg();assert.notEqual(edited,changed);
  await click('edUndo');assert.equal(await svg(),changed);
  await click('edRedo');assert.equal(await svg(),edited);
  stage('Move node and handle, undo and redo');
  await click('edTool-node');
  await move(.48,.63);
  await click('edNodeToggle');await wait('已收回');
  await click('edNodeToggle');await wait('已延伸');
  await click('edNodeRemove');await wait('已刪除');
  assert.equal(((await svg()).match(/\bC /g)||[]).length,1);
  await move(.4,.5);await wait('已插入');
  assert.equal(((await svg()).match(/\bC /g)||[]).length,2);
  stage('Toggle cusp, delete and split a segment');
  await click('edTool-pen');await move(.21,.25);await move(.40,.25);await move(.36,.40);await click('edPenClosed');
  const closed=await svg();assert(closed.includes(' Z'));
  assert.equal((closed.match(/<path\b/g)||[]).length,2);
  stage('Close second path');
  const choose=body=>$('edImportSVGFile').setInputFiles({name:'vector.svg',mimeType:'image/svg+xml',buffer:Buffer.from(body)});
  await choose('<svg xmlns="http://www.w3.org/2000/svg"><image href="https://example.invalid/file.png"/></svg>');
  await wait('不支援');assert.equal(await svg(),closed);
  stage('Reject external image, no changes');
  await choose(closed);await wait('已匯入');
  assert.equal(await $('edTab-layers').getAttribute('aria-pressed'),'true');
  await snap('imported');
  await click('edTab-paint');const round=await svg();
  assert.equal((round.match(/<path\b/g)||[]).length,4);
  await click('edUndo');assert.equal(await svg(),closed);
  stage('Reimport SVG layers as one undo action');
  await Promise.all(assets);
  for(const key of Object.keys(allowed)){
   const expected=offline?hash(await readFile(resolve(home,key))):manifest.files[key];
   assert.equal(report.assets[key],expected,key);
  }
  await verifyModules(modules.drawing);
  assert.equal(report.requests.length,offline?0:Object.keys(allowed).length);stage('Complete static assets and no unexpected transfers');
  await writeFile(dir+'/example.svg',closed);
  report.passed=true;
  console.log(width,report.steps.length,'vector editor checks PASS');
 }catch(err){
  console.error(width,'after',report.steps,await status().catch(()=>''),err.message);await snap('failure');throw err;
 }finally{await writeFile(dir+'/report.json',JSON.stringify(report,null,2));await p.close()}
}

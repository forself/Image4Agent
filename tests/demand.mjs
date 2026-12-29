// node tests/demand.mjs --root <unpacked ZIP> | --serve --root dist/web | --url https://.../Image4Agent/
// Network-free file tests use a temporary copy. Only the local rehearsal simulates a bad HTTP response.
import {mobileActions} from './mobile-actions.mjs';
import {strict as assert} from 'node:assert';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,mkdtemp,readFile,rm,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {dirname,resolve,sep} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

const string={type:'string'},flag={type:'boolean'};
const {values:args}=parseArgs({options:{url:string,serve:flag,root:string,label:string,channel:string,parallel:flag,width:string}});
assert(!(args.url&&(args.serve||args.root)));
const offline=!args.serve&&!args.url;
const label=args.label||(offline?'zip':args.url?'azure':'sri');
const sizes=[[1440,900],[768,1024],[390,844]].filter(([w])=>!args.width||+args.width===w);
assert(sizes.length&&/^[a-z0-9_-]+$/i.test(label));
const output=resolve('output/demand',label),root=resolve(args.root||(offline?'.':'dist/web'));
const manifest=JSON.parse(await readFile(offline?'bricks.lock.json':'dist/web.json','utf8'));
const initial=['index.html','assets/studio.css','assets/studio.js'];
const drawing='assets/drawing.js',vision='assets/vision.js',docs='assets/documents.js';
const assets=[...initial,drawing,vision,docs];
const digest=(buf,encoding='hex')=>createHash('sha256').update(buf).digest(encoding);
const bytes={},integrity={};
for(const name of assets){
 const data=bytes[name]=await readFile(resolve(root,name));
 assert.equal(digest(data),manifest.files[name],name);
 integrity[name]='sha256-'+digest(data,'base64');
 if(!offline&&name.endsWith('.js'))assert(manifest.csp.includes("'"+integrity[name]+"'"),'Missing CSP pin '+name);
}
await mkdir(output,{recursive:true});
let server,base;
const browser=await chromium.launch({channel:args.channel||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
try{
 if(args.serve){
  server=createServer((req,res)=>{
   const name=req.url==='/'?'index.html':req.url.slice(1);
   if(req.method!=='GET'||!assets.includes(name))return res.writeHead(404).end();
   const mime=name==='index.html'?'text/html':name.endsWith('.css')?'text/css':'text/javascript';
   res.writeHead(200,{'Content-Type':mime+'; charset=utf-8','Content-Security-Policy':manifest.csp,'Cache-Control':'no-store'}).end(bytes[name]);
  });
  server.listen(0,'127.0.0.1');await once(server,'listening');
  base=new URL('http://127.0.0.1:'+server.address().port+'/');
 }else if(args.url){
  base=new URL(args.url);
  assert(base.protocol==='https:'&&base.pathname.endsWith('/')&&!base.search&&!base.hash&&!base.username&&!base.password);
 }
 if(args.parallel){
  const jobs=await Promise.allSettled(sizes.map(size=>run(...size)));
  for(const job of jobs)if(job.status==='rejected')throw job.reason;
 }else for(const size of sizes)await run(...size);
}finally{
 server?.close();await browser.close();
}

async function run(width,height){
 const touch=width<1000,dir=resolve(output,String(width));
 await mkdir(dir,{recursive:true});
 const report={label,width,height,touch,offline,browser:browser.version(),steps:[],sessions:[],errors:[],passed:false,
  sha256:Object.fromEntries(assets.map(file=>[file,digest(bytes[file])])),
  startupScriptBytes:bytes['assets/studio.js'].length,lazyScriptBytes:bytes[drawing].length+bytes[vision].length+bytes[docs].length};
 const temp=offline?await mkdtemp(resolve(dir,'離線 測試 ')):null;
 const target=offline?pathToFileURL(resolve(temp,'index.html')):base;
 try{
  if(offline){
   assert.match(decodeURIComponent(target.pathname),/離線 測試 /);
   await mkdir(resolve(temp,'assets'));
   for(const file of assets)await writeFile(resolve(temp,file),bytes[file]);
  }
  await session('home');
  await session('deep-link');
  await session('vision-only');
  if(!args.url)await session(offline?'missing':'integrity');
  assert.deepEqual(report.errors,[]);
  report.passed=true;
  console.log(label,width,height,report.steps.length,'PASS');
 }catch(e){
  report.errors.push(e.stack);throw e;
 }finally{
  if(temp){assert(dirname(temp)===dir&&temp.startsWith(dir+sep+'離線 測試 '));await rm(temp,{recursive:true,force:true})}
  await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
 }

 async function session(name){
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,serviceWorkers:'block',offline});
  const page=await ctx.newPage(),deep=name==='deep-link',retry=name==='missing'||name==='integrity';
  const row={name,requests:[],http:[],verified:[],expectedErrors:[]};report.sessions.push(row);
  const paths=new Map(assets.map(file=>[file==='index.html'?target.href:new URL(file,target).href,file]));
  const files=request=>paths.get(request.url().split('#')[0]);
  const blocked=new Set(),jobs=[];
  let fail=retry;
  page.setDefaultTimeout(args.url?30000:12000);
  page.on('pageerror',err=>report.errors.push(err.message));
  page.on('websocket',()=>report.errors.push('Unexpected websocket'));
  page.on('console',msg=>{
   if(msg.type()!=='error')return;
   const text=msg.text();
   if(retry&&(/ERR_FILE_NOT_FOUND/.test(text)&&offline||/valid digest|integrity attribute/i.test(text)&&!offline))row.expectedErrors.push(text);
   else report.errors.push(text);
  });
  page.on('request',req=>{
   const file=files(req);
   if(/^https?:/i.test(req.url()))row.http.push(file||'unexpected');
   if(!file||req.method()!=='GET'||req.redirectedFrom())report.errors.push('Unexpected request '+new URL(req.url()).pathname);
   row.requests.push(file);
   if(fail&&file===drawing)blocked.add(req);
  });
  page.on('requestfailed',req=>{if(!blocked.has(req))report.errors.push('Request failed '+files(req))});
  page.on('response',res=>{
   const file=files(res.request());
   if(!file||blocked.has(res.request()))return;
   jobs.push(res.body().then(data=>{
    assert.equal(res.status(),200,file);assert.equal(digest(data),manifest.files[file],file);
    row.verified.push(file);
   }).catch(e=>report.errors.push('Hash verification failed '+file+' '+e.message)));
  });
  await ctx.route(/^https?:/i,route=>{
   const req=route.request(),file=files(req);
   if(offline||!file||req.method()!=='GET'||req.redirectedFrom())return route.abort();
   if(args.serve&&fail&&file===drawing){
    // Append a harmless marker to a local response, leaving the trusted file and its SRI untouched.
    return route.fulfill({contentType:'text/javascript',body:Buffer.concat([bytes[file],Buffer.from('\n;window.tamperedModuleExecuted=true;')])});
   }
   return route.continue();
  });
  const element=id=>page.locator('#'+id);
  const click=async id=>{const b=element(id);await b.scrollIntoViewIfNeeded();if(touch)await b.tap();else await b.click()};
  const openDrawing=async()=>{
   await element('edSurface').waitFor();
   assert.deepEqual(await element('edSurface').evaluate(c=>[c.width,c.height]),[1200,800]);
  };
  const closeDrawing=async()=>{await click('edClose');await element('edRoot').waitFor({state:'hidden'})};
  const openVision=async()=>{
   await mobileActions(page,click).tool('openCutout');await element('labCanvas').waitFor();
   await page.waitForFunction(()=>document.getElementById('labCanvas').width>300);
   await click('labClose');await element('imageLab').waitFor({state:'hidden'});
  };
  const step=async(title,...lazy)=>{
   await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
   await Promise.all(jobs);
   assert.deepEqual(row.requests.slice(0,3).sort(),[...initial].sort(),title);
   assert.deepEqual(row.requests.slice(3),lazy,title);
   assert.deepEqual(row.http,offline?[]:row.requests,title);
   const expected=[...initial,...lazy];
   if(blocked.size)expected.splice(expected.indexOf(drawing),1);
   assert.deepEqual([...row.verified].sort(),expected.sort(),title);
   assert.deepEqual(report.errors,[],title);report.steps.push(title);
  };
  try{
   const res=await page.goto(target.href+(deep?'#draw':''));
   await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
   if(!offline)assert.equal(res.headers()['content-security-policy'],manifest.csp);
   await page.waitForLoadState('networkidle');
   assert.equal(await page.locator('link[rel~="preload"][as="script"],link[rel~="modulepreload"],link[rel~="prefetch"]').count(),0);
   if(deep){
    await openDrawing();await step('#draw loads only drawing',drawing);
   }else if(retry){
    if(offline)await rm(resolve(temp,drawing));
    await click('newDrawing');await element('ok').waitFor();
    assert.equal(await element('edSurface').isVisible(),false);
    assert.match(await element('details').innerText(),/無法載入繪圖工作區/);
    assert.equal(await page.evaluate(()=>Boolean(window.tamperedModuleExecuted)),false);
    assert.equal(blocked.size,1);
    assert(row.expectedErrors.some(t=>offline?/ERR_FILE_NOT_FOUND/.test(t):/valid digest|integrity attribute/i.test(t)),row.expectedErrors.join('\n'));
    await step(offline?'Missing file reported':'Invalid SRI blocked',drawing);
    await click('ok');await element('ok').waitFor({state:'hidden'});
    fail=false;
    if(offline)await writeFile(resolve(temp,drawing),bytes[drawing]);
    await click('newDrawing');await openDrawing();
    await step('Retry succeeds in the same document',drawing,drawing);
   }else if(name==='vision-only'){
    await openVision();await step('Cutout without drawing or documents',vision);
   }else{
    await step('Default page has exactly three files, no preload');
    await click('newDrawing');await openDrawing();await step('Drawing on first use',drawing);
    await closeDrawing();await click('newDrawing');await openDrawing();await step('Drawing reused',drawing);
    await click('edTab-ocr');await element('edRecognize').waitFor();
    await step('OCR tab does not fetch document engine',drawing);
    await click('edTab-repair');await element('edPatch').waitFor();
    await step('Repair tab does not fetch vision or document engines',drawing);
    await closeDrawing();await openVision();await step('Cutout on first use',drawing,vision);
    await openVision();await step('Cutout reused',drawing,vision);
   }
  }catch(e){
   await page.screenshot({path:resolve(dir,name+'-failure.png')}).catch(()=>{});throw e;
  }finally{await ctx.close()}
 }
}

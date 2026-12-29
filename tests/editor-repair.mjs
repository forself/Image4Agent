// Real Image4Agent editor operations with synthetic input and local packs.
// node tests/editor-repair.mjs [--root DIR | --http | --url https://.../]
// --gpu requires the automatic backend to use physical WebGPU for the three
// main viewports. A separate browser without GPU must always retry on CPU.
import {mobileActions} from './mobile-actions.mjs';
import {startup,modules,watchModules} from './feature-assets.mjs';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
import '../vendor/inpaint/inpaint.js';
import '../vendor/model4agent/vision/vision.js';

const project=fileURLToPath(new URL('../',import.meta.url));
process.chdir(project);
const {values:{url,root,http,gpu,channel='chrome',pack,object}}=parseArgs({options:{
  url:{type:'string'},root:{type:'string'},http:{type:'boolean'},gpu:{type:'boolean'},
  channel:{type:'string'},pack:{type:'string'},object:{type:'string'}
}});
assert(!url||(!root&&!http));
const entry=globalThis.Model4AgentInpaint.catalog[0];
const zip=resolve(pack||'../Model4Agent/dist/'+entry.archive);
const objectModel=globalThis.Model4AgentVision.catalog.find(m=>m.id==='u2netp');
const objectZip=resolve(object||'../Model4Agent/dist/vision/'+objectModel.archive);
const mode=url?'azure':http?'http':root?'zip':'file';
const out='output/editor-repair/'+mode+'-'+channel;
await mkdir(out,{recursive:true});
const filenames=[...Object.keys(startup),modules.drawing,modules.vision,'vision/accelerator.js'];
let target,server;
if(url){
  const u=new URL(url);assert(u.protocol==='https:'&&!u.search&&!u.hash&&!u.username&&!u.password);
  assert(u.pathname.endsWith('/')||u.pathname.endsWith('/index.html'));target=u.href;
}else if(http){
  const csp=JSON.parse(await readFile('dist/web.json')).csp;
  const files=new Map(await Promise.all(filenames.map(async f=>['/'+f,await readFile(resolve(root||'dist/web',f))])));
  server=createServer((req,res)=>{
    const f=req.url==='/'?'/index.html':req.url;
    if(!files.has(f)){res.writeHead(404);res.end();return}
    res.setHeader('Content-Type',f.endsWith('html')?'text/html;charset=utf-8':f.endsWith('css')?'text/css':'text/javascript');
    res.setHeader('Content-Security-Policy',csp);res.end(files.get(f));
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  target='http://127.0.0.1:'+server.address().port+'/';
}else target=pathToFileURL(resolve(root||'.','index.html')).href;
const offline=target.startsWith('file:');
const expected=new Set([target,...filenames.slice(1).map(name=>new URL(name,target).href)]);
const rows=[];
try {
  for(const disabled of [false,true]){
    const browser=await chromium.launch({channel,args:disabled?
      ['--disable-gpu','--disable-features=WebGPU','--disable-software-rasterizer']:[]});
    try{
      for(const [width,height] of disabled?[[390,844]]:[[1440,900],[768,1024],[390,844]]){
        const id=width+(disabled?'-forced-fallback':'');
        const report={id,channel,mode,width,height,disabled,requests:[],errors:[],checks:[]};
        rows.push(report);
        const touch=width<1000;
        const ctx=await browser.newContext({offline,viewport:{width,height},isMobile:touch,hasTouch:touch,
          serviceWorkers:'block',acceptDownloads:true});
        const p=await ctx.newPage(),verifyModules=watchModules(p,target);
        p.setDefaultTimeout(12000);
        const $=id=>p.locator('#'+id);
        const press=async id=>{
          const control=$(id);
          if(!touch)return control.click();
          // Let touch scrolling settle before tapping an offscreen button.
          await control.scrollIntoViewIfNeeded();
          await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
          await control.tap();
        };
        const shot=name=>p.screenshot({path:out+'/'+id+'-'+name+'.png'});
        const status=()=> $('edStatus').innerText();
        const mark=txt=>report.checks.push(txt);
        const waitText=async re=>{
          try{await $('edStatus').filter({hasText:re}).waitFor({state:'visible',timeout:18000})}
          catch(e){throw Error('Expected '+re+', received '+await status()+' '+e.message)}
        };
        await ctx.route(/^https?:/,route=>{
          const r=route.request();
          if(!offline&&r.method()==='GET'&&expected.has(r.url()))return route.continue();
          report.errors.push('unexpected '+r.method()+' '+new URL(r.url()).pathname);
          return route.abort();
        });
        p.on('request',r=>{if(/^https?:/.test(r.url()))report.requests.push(new URL(r.url()).pathname)});
        p.on('pageerror',e=>report.errors.push(e.message));
        p.on('response',r=>{if(r.status()>=400)report.errors.push(r.status()+' '+new URL(r.url()).pathname)});
        try{
          await p.goto(target);await p.waitForFunction(()=>document.documentElement.dataset.ready==='true');
          const fixture=await p.evaluate(()=>{
            const c=Object.assign(document.createElement('canvas'),{width:256,height:160}),g=c.getContext('2d');
            g.fillStyle='rgb(40,147,188)';g.fillRect(0,0,c.width,c.height);
            g.fillStyle='rgb(235,24,78)';g.fillRect(108,74,40,12);
            return c.toDataURL().split(',')[1];
          });
          const [chooser]=await Promise.all([p.waitForEvent('filechooser'),press('pickFiles')]);
          await chooser.setFiles({name:'repair-fixture.png',mimeType:'image/png',buffer:Buffer.from(fixture,'base64')});
          await p.waitForFunction(()=>document.querySelector('#preview').width===256&&document.documentElement.dataset.ready==='true');
          await verifyModules();
          await mobileActions(p,press).tool('openRepair');
          await $('edMask').waitFor({state:'visible'});
          const mask=$('edMask'),canvas=$('edSurface');
          const snap=()=>canvas.evaluate(async c=>{
            const g=c.getContext('2d'),data=g.getImageData(0,0,c.width,c.height).data;
            const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).join(',');
            return {width:c.width,height:c.height,center:[...g.getImageData(128,80,1,1).data],
              corner:[...g.getImageData(10,10,1,1).data],hash};
          });
          const count=()=>mask.evaluate(c=>c.getContext('2d').getImageData(0,0,c.width,c.height).data.filter((x,i)=>i%4===3&&x).length);
          const before=await snap();
          assert.deepEqual([before.width,before.height],[256,160]);
          assert.deepEqual(before.center,[235,24,78,255]);
          assert.deepEqual(before.corner,[40,147,188,255]);
          const downloadLink=$('edDownload-inpaint').locator('a');
          assert.equal(await downloadLink.getAttribute('href'),entry.url);
          assert.equal(await $('edDownload-'+objectModel.id).locator('a').getAttribute('href'),objectModel.url);
          const verifyLayout=async()=>{
            const overflow=await p.evaluate(()=>[document.documentElement,...document.querySelectorAll('#edRoot,#edCanvas,#edInspector,#edPage-repair,#edSidebar')]
              .filter(x=>x.clientWidth&&x.scrollWidth>x.clientWidth+1).map(x=>[x.id,x.scrollWidth,x.clientWidth]));
            assert.deepEqual(overflow,[]);
          };
          await verifyLayout();mark('editor, model URL and layout');
          const cdp=touch?await ctx.newCDPSession(p):null;
          const line=async (from=103,to=153)=>{
            const box=await mask.boundingBox();assert(box?.width>30);
            const pt=x=>({x:box.x+box.width*x/256,y:box.y+box.height/2});
            if(touch){
              const send=(type,point)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:point?[{id:3,...point}]:[]});
              // Emulate a drawn stroke. Sending every point in a single frame makes
              // Chromium classify it as a fling and consume the next tap.
              const pause=ms=>new Promise(done=>setTimeout(done,ms));
              await send('touchStart',pt(from));await pause(50);
              await send('touchMove',pt(Math.floor((from+to)/2)));await pause(50);
              await send('touchMove',pt(to));await pause(140);
              await send('touchEnd');await pause(280);
              // End the pointer-capture/scroll gesture before operating a native file dialog.
              await p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
            }else{
              await p.mouse.move(pt(from).x,pt(from).y);await p.mouse.down();
              await p.mouse.move(pt(to).x,pt(to).y,{steps:6});await p.mouse.up();
            }
          };
          await press('edPatch');await waitText(/塗抹/);
          await press('edMark');await line();const marked=await count();assert(marked>500);
          await press('edUnmark');await line(104,110);const erased=await count();assert(erased>0&&erased<marked);
          await press('edClearMask');assert.equal(await count(),0);
          await press('edMark');await line();assert((await count())>500);
          assert.equal((await snap()).hash,before.hash);
          await press('edInpaint');await waitText(/請先選擇/);await shot('mask');
          mark('draw, erase, clear, no ZIP');
          const save=async preview=>{
            const [download]=await Promise.all([p.waitForEvent('download'),press('edPNG')]);
            const bytes=await readFile(await download.path());
            assert.equal(bytes.toString('ascii',1,4),'PNG');
            const payload=await p.evaluate(async raw=>{
              const b=Uint8Array.from(atob(raw),ch=>ch.charCodeAt(0));
              const img=await createImageBitmap(new Blob([b],{type:'image/png'}));
              const c=new OffscreenCanvas(img.width,img.height),g=c.getContext('2d');
              g.drawImage(img,0,0);
              const data=g.getImageData(0,0,img.width,img.height).data;
              return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).join(',');
            },bytes.toString('base64'));
            assert.equal(payload,preview.hash,'PNG must match visible canvas');
          };
          const verifyRepair=async()=>{
            await waitText(/已加入修補圖層/);
            const current=await snap();
            assert.deepEqual(current.center,before.corner);
            assert.deepEqual(current.corner,before.corner);
            assert.notEqual(current.hash,before.hash);
            assert.equal(await count(),0);
            await save(current);
            await press('edUndo');assert.deepEqual(await snap(),before);
            await press('edRedo');assert.deepEqual(await snap(),current);
            await press('edUndo');assert.deepEqual(await snap(),before);
          };
          await press('edPatch');await verifyRepair();mark('quick repair, PNG, undo and redo');
          await verifyModules(modules.drawing);
          const raw=await readFile(zip);const bad=Buffer.from(raw);bad[1]^=1;
          const pickZip=async data=>{
            await $('edInpaintPack').scrollIntoViewIfNeeded();
            const [file]=await Promise.all([p.waitForEvent('filechooser'),press('edInpaintPack')]);
            assert.equal(await file.element().getAttribute('id'),'edInpaintPackFile');
            await file.setFiles(data);
          };
          await $('edInpaintPackFile').setInputFiles({name:'corrupt.zip',mimeType:'application/zip',buffer:bad});
          await waitText(/驗證完整/);
          await press('edMark');await line();
          await verifyModules(modules.drawing);
          await press('edInpaint');await waitText(/SHA-256|不相符|已損壞/);
          assert.equal((await snap()).hash,before.hash);assert((await count())>500);
          await verifyModules(modules.drawing,modules.vision);
          mark('reject corrupt model, preserve selection');
          await pickZip(zip);await waitText(/驗證完整/);await press('edInpaint');await waitText(/已加入修補圖層/);
          report.backend=await status();
          if(disabled)assert.match(report.backend,/CPU/);
          else if(gpu)assert.match(report.backend,/WebGPU/);
          else assert.match(report.backend,/WebGPU|CPU/);
          await verifyLayout();await shot('result');await verifyRepair();mark('local AI repair, PNG, undo and redo');
          assert.equal(report.requests.length,offline?0:filenames.length-1,'Unexpected download before choosing a segmentation model');
          // Use the model rather than brush drags to create a second repair mask.
          // A good foreground mask covers the colored object but excludes the far background.
          assert.equal(await count(),0);
          await press('edObjectMask');await waitText(/請先選擇物件去背模型/);
          assert.equal(await count(),0);
          await $('edObjectPackFile').setInputFiles(objectZip);
          await press('edObjectMask');
          await p.waitForFunction(()=>{
            const mask=document.querySelector('#edMask');
            return document.querySelector('#edProgress').hidden&&
              mask.getContext('2d').getImageData(128,80,1,1).data[3]>0;
          },undefined,{timeout:120000});
          report.objectBackend=await status();
          assert.match(report.objectBackend,/已自動標記主體/);
          assert.match(report.objectBackend,disabled?/CPU/:gpu?/WebGPU/:/WebGPU|CPU/);
          const coverage=await mask.evaluate(c=>{
            const data=c.getContext('2d').getImageData(0,0,c.width,c.height).data;
            let object=0,background=0,total=0;
            for(let y=0;y<c.height;y++)for(let x=0;x<c.width;x++){
              if(!data[4*(y*c.width+x)+3])continue;
              total++;
              if(x>=108&&x<148&&y>=74&&y<86)object++;
              if(x<8||y<8||x>=c.width-8||y>=c.height-8)background++;
            }
            return {object,background,total};
          });
          report.mask=coverage;
          assert(coverage.object>=40*12*.8,'Object mask misses the fixture');
          assert.equal(coverage.background,0,'Object mask includes far background');
          assert(coverage.total<256*160*.35,'Most of the background was incorrectly selected');
          assert.deepEqual(await snap(),before);
          await shot('automatic-mask');
          await press('edInpaint');await verifyRepair();
          assert.deepEqual(report.errors,[]);
          const extra=report.requests.filter(path=>path.endsWith('vision/accelerator.js')).length;
          if(offline||disabled)assert.equal(extra,0);
          else if(report.objectBackend.includes('WebGPU'))assert.equal(extra,1);
          else assert(extra<=1);
          await verifyModules(modules.drawing,modules.vision);
          assert.equal(report.requests.length,offline?0:filenames.length-1+extra);
          mark('local object model, automatic repair mask, AI removal and PNG');
          report.pass=true;console.log(mode,id,report.backend,'PASS');
        } catch(e){
          await shot('failure').catch(()=>{});
          console.error(mode,id,await status().catch(()=>''),report.errors);
          throw e;
        } finally{await ctx.close()}
      }
    }finally{await browser.close()}
  }
}finally{
  server?.close();
  await writeFile(out+'/results.json',JSON.stringify(rows,null,2)+'\n');
}

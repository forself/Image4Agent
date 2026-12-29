// Regression coverage limited to v0.8 workspace changes. No model downloads.
// node tests/viewport.mjs [--root <unpacked ZIP> | --serve --root dist/web | --url https://.../Image4Agent/] [--channel msedge] [--parallel] [--width 390]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
import {startup,assetsFor,modules,assertScriptPolicy} from './feature-assets.mjs';

const str={type:'string'},flag={type:'boolean'};
const {values:args}=parseArgs({options:{root:str,serve:flag,url:str,channel:str,width:str,parallel:flag}});
assert(!(args.url&&(args.serve||args.root)));
const offline=!args.serve&&!args.url,mode=offline?'zip':args.serve?'sri':'azure',channel=args.channel||'chrome';
const root=resolve(args.root||(offline?'.':'dist/web'));
const manifest=JSON.parse(await readFile(offline?'bricks.lock.json':'dist/web.json','utf8'));
const hash=data=>createHash('sha256').update(data).digest('hex');
const sizes=[[1440,900],[1024,768],[768,1024],[390,844],[320,568],[720,360]].filter(([w])=>!args.width||w===Number(args.width));
assert(sizes.length);
const files=new Map(),assets=assetsFor(modules.vision);
for(const name of Object.keys(assets)){
  const data=await readFile(resolve(root,name));
  assert.equal(hash(data),manifest.files[name],name);
  files.set(name,data);
}
if(!offline)assertScriptPolicy(manifest.csp);
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let target,server;
try{
  if(args.serve){
    server=createServer((req,res)=>{
      const path=req.url==='/'?'index.html':req.url.slice(1);
      if(req.method!=='GET'||!files.has(path))return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':assets[path],'Content-Security-Policy':manifest.csp,'Cache-Control':'no-store'}).end(files.get(path));
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    target=new URL('http://127.0.0.1:'+server.address().port+'/');
  }else if(offline)target=pathToFileURL(resolve(root,'index.html'));
  else{
    target=new URL(args.url);
    assert(target.protocol==='https:'&&target.pathname.endsWith('/')&&!target.search&&!target.hash&&!target.username&&!target.password);
  }
  if(args.parallel){
    const runs=await Promise.allSettled(sizes.map(size=>test(...size)));
    const errors=runs.filter(r=>r.status==='rejected').map(r=>r.reason);
    if(errors.length)throw new AggregateError(errors,'Viewport regression');
  }else for(const size of sizes)await test(...size);
}finally{
  server?.close();await browser.close();
}

async function test(width,height){
  const touch=width<=1024,compact=width<=900,dir=resolve('output/viewport-test',mode,String(width));
  await mkdir(dir,{recursive:true});
  const report={mode,width,height,touch,offline,channel,browser:browser.version(),passed:false,steps:[],errors:[],requests:[],verified:{}};
  const ctx=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,offline,serviceWorkers:'block',acceptDownloads:true});
  const page=await ctx.newPage(),cdp=touch?await ctx.newCDPSession(page):null,checks=[];
  page.setDefaultTimeout(args.url?30000:10000);
  const paths=new Map([...files.keys()].map(name=>[name==='index.html'?target.href:new URL(name,target).href,name]));
  const pathOf=req=>paths.get(req.url().split('#')[0]);
  const allowed=req=>pathOf(req)&&req.method()==='GET'&&!req.redirectedFrom();
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  page.on('websocket',()=>report.errors.push('Unexpected WebSocket'));
  page.on('request',req=>{
    report.requests.push(req.url());
    if(!allowed(req))report.errors.push('Unexpected request '+req.url());
  });
  page.on('response',res=>{
    const name=pathOf(res.request());
    if(!name)return;
    checks.push((async()=>{
      assert.equal(res.status(),200,name);
      const actual=hash(offline?files.get(name):await res.body());
      assert.equal(actual,manifest.files[name],name);
      report.verified[name]=actual;
    })().catch(e=>report.errors.push(e.message)));
  });
  await ctx.route(/^https?:/,route=>!offline&&allowed(route.request())?route.continue():route.abort());

  const el=id=>page.locator('#'+id);
  const view=page.locator('#stage .cl-image-viewport'),slider=view.locator('[role=slider]');
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const tap=async id=>{await (touch?el(id).tap():el(id).click());await frame();};
  const ready=async task=>{
    await page.waitForFunction(t=>document.documentElement.dataset.ready==='true'&&document.documentElement.dataset.task===t,task);
    await frame();
  };
  const shot=name=>page.screenshot({path:resolve(dir,name+'.png')});
  const step=title=>report.steps.push(title);
  const state=()=>view.evaluate(v=>({
    scale:+v.dataset.scale,fit:+v.dataset.fit,x:+v.dataset.panX,y:+v.dataset.panY
  }));
  const center=async node=>{
    const r=await node.boundingBox();
    assert(r&&r.width>0&&r.height>0,'Missing hit target');
    return {x:r.x+r.width/2,y:r.y+r.height/2};
  };
  const near=(actual,expected,epsilon=1)=>assert(Math.abs(actual-expected)<=epsilon,actual+' expected '+expected);
  async function bounds(){
    const data=await page.evaluate(()=>({
      scroll:document.documentElement.scrollWidth,width:innerWidth,
      overflow:[...document.querySelectorAll('dialog[open]')].some(d=>d.scrollWidth>d.clientWidth+1),
      small:[...document.querySelectorAll('#board button,#mobileDock button,#panelToggle')].filter(b=>{
        const r=b.getBoundingClientRect();return r.width&&r.height&&(r.width<44||r.height<44);
      }).map(b=>b.id)
    }));
    assert(data.width===width&&data.scroll<=width&&!data.overflow&&!data.small.length,JSON.stringify(data));
  }
  async function gesture(type,points=[]){
    await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:points.map(({x,y},id)=>({x,y,id}))});
  }
  async function drag({x,y},dx,dy=0){
    if(touch){
      await gesture('touchStart',[{x,y}]);
      for(let i=1;i<=6;i++)await gesture('touchMove',[{x:x+dx*i/6,y:y+dy*i/6}]);
      // End the drag at rest. Chromium consumes the next tap to stop a fling.
      await page.waitForTimeout(140);
      await gesture('touchEnd');
    }else{
      await page.mouse.move(x,y);await page.mouse.down();
      await page.mouse.move(x+dx,y+dy,{steps:8});await page.mouse.up();
    }
    await frame();
  }
  async function download(){
    const [f]=await Promise.all([page.waitForEvent('download'),tap('saveOne')]);
    assert.equal(await f.failure(),null);
    const data=await readFile(await f.path());
    assert.equal(data.readUInt16BE(0),0xffd8);
    const size=await page.evaluate(async b=>{
      const img=await createImageBitmap(new Blob([Uint8Array.from(atob(b),c=>c.charCodeAt(0))]));
      try{return [img.width,img.height];}finally{img.close();}
    },data.toString('base64'));
    return {name:f.suggestedFilename(),sha256:hash(data),bytes:data.length,size};
  }
  async function summary(w,h){
    if(!compact)return;
    const text=await el('dockSummary').innerText();
    assert(text.replace(/\s/g,'').includes(w+'×'+h),text);
    for(const id of ['change','after']){
      const value=await el(id).textContent();
      assert(value&&text.includes(value),JSON.stringify({text,value}));
    }
    const r=await el('dockSummary').boundingBox();
    assert(r&&r.x>=0&&r.y>=0&&r.x+r.width<=width+1&&r.y+r.height<=height+1,JSON.stringify(r));
    (report.summary??=[]).push(text);
  }
  async function sidebar(){
    const grip=page.locator('#panelGrip .cl-splitter'),size=async()=> (await el('settings').boundingBox()).width;
    const key='Image4Agent.panelWidth',saved=()=>page.evaluate(k=>localStorage.getItem(k),key);
    await grip.waitFor({state:'visible'});
    const initial=await size(),before=(await el('work').boundingBox()).width;
    await tap('panelToggle');
    assert(await page.locator('#edit #saveOne').isVisible(),'Download remains accessible while collapsed');
    assert.equal(await page.locator('.workgrid.collapsed').count(),1);
    assert(!await el('settings').isVisible());
    assert((await el('work').boundingBox()).width>before+100);
    await tap('panelToggle');
    near(await size(),initial);
    const grow=Number(await grip.getAttribute('aria-valuemax'))-initial>=25;
    const delta=grow?-50:50;
    await drag(await center(grip),delta);
    const changed=await size();
    assert((grow?changed-initial:initial-changed)>10,JSON.stringify({initial,changed}));
    near(Number(await grip.getAttribute('aria-valuenow')),changed);
    await bounds();await shot('panel');
    await grip.dblclick();await frame();near(await size(),initial);
    await grip.press(grow?'ArrowLeft':'ArrowRight');await frame();
    assert(Math.abs(await size()-initial)>1);
    await grip.press('Enter');await frame();near(await size(),initial);
    step('Sidebar collapse, pointer resize, double-click and keyboard reset');
    await drag(await center(grip),delta);
    const preference=await saved();
    assert(preference);
    await page.reload();await ready('demo');near(await size(),changed);
    await page.goto('about:blank');await page.goto(target.href+'#private');await ready('demo');
    near(await size(),initial);
    await drag(await center(grip),delta*0.4);
    const sensitive=await size();
    assert(Math.abs(sensitive-initial)>2);
    assert.equal(await saved(),preference);
    await grip.press('Enter');await frame();near(await size(),initial);
    assert.equal(await saved(),preference);
    report.panel={initial,changed,sensitive,preference};
    step('Saved width restored on reload, private mode ignores it and leaves it untouched');
  }
  async function compare(){
    await tap('see-compare');await slider.waitFor();
    assert.equal(await el('see-compare').getAttribute('aria-pressed'),'true');
    await tap('fullView');await page.locator('dialog[open] #preview').waitFor();
    await bounds();await shot('compare');
    const value=async()=>Number(await slider.getAttribute('aria-valuenow'));
    const start=await value();
    assert(start>=30&&start<=70,start);
    await drag(await center(slider),(await view.boundingBox()).width*.16);
    const moved=await value();
    assert(moved>start+4,JSON.stringify({start,moved}));
    await slider.press('ArrowLeft');await frame();assert(await value()<moved);
    report.compare={start,moved};
    step('Fullscreen compare, pointer wipe and keyboard control');
  }
  async function zoom(){
    const initial=await state();
    near(initial.scale,initial.fit,.001);
    const {x,y}=await center(view),r=await view.boundingBox();
    if(touch){
      const pair=k=>[{x:x-k,y},{x:x+k,y}];
      await gesture('touchStart',pair(22));
      for(let d=28;d<=64;d+=6)await gesture('touchMove',pair(d));
      await gesture('touchEnd');
    }else{
      await page.mouse.move(x,y);await page.mouse.wheel(0,-210);
      await page.waitForFunction(s=>Number(document.querySelector('#stage .cl-image-viewport').dataset.scale)>s,initial.scale);
    }
    await frame();
    const enlarged=await state();
    assert(enlarged.scale>initial.scale*1.05,JSON.stringify({initial,enlarged}));
    near(await page.evaluate(()=>visualViewport.scale),1,.01);
    await tap('zoomActual');
    const actual=await state();
    near(actual.scale,1,.001);
    assert.match(await el('zoomValue').innerText(),/100\s*%/);
    await tap('zoomIn');assert((await state()).scale>1);
    await tap('zoomOut');near((await state()).scale,1,.001);await tap('zoomIn');
    const anchor=await state();
    await drag({x:x-r.width*.18,y},32);
    const panned=await state();
    assert(panned.x>anchor.x+10,JSON.stringify({anchor,panned}));
    await tap('zoomFit');
    const fit=await state();near(fit.scale,fit.fit,.001);near(fit.x,0);near(fit.y,0);
    const dbl=async()=>{
      if(touch){
        for(let i=0;i<2;i++){
          await gesture('touchStart',[{x:x-r.width*.1,y}]);
          await gesture('touchEnd');
        }
      }else await page.mouse.dblclick(x-r.width*.1,y);
      await frame();
    };
    await dbl();assert((await state()).scale>fit.scale);
    await dbl();near((await state()).scale,fit.scale,.001);
    report.zoom={initial,enlarged,actual,panned,fit};
    step((touch?'Pinch':'Wheel')+' zoom, 100%, buttons, pan, fit and double-tap/click');
    await page.keyboard.press('Escape');await page.locator('dialog[open] #preview').waitFor({state:'hidden'});await frame();
    assert(await page.locator('#work #preview').isVisible());
    assert.equal(await page.evaluate(()=>document.activeElement.id),'fullView');
    await bounds();
    step('Escape restores the same workspace and fullscreen trigger focus');
  }
  async function importImage(buffer,name){
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),tap('pickFiles')]);
    await chooser.setFiles({name,mimeType:'image/png',buffer});
  }
  // A transparent PNG with colored edges is visually distinct from its white-matted JPEG.
  // Sample the actual comparison canvas on both sides as the handle travels over its center.
  async function proof(){
    const data=Buffer.from(await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=2200;c.height=1320;
      const g=c.getContext('2d');
      g.fillStyle='teal';g.fillRect(0,0,220,1320);
      g.fillStyle='coral';g.fillRect(1980,0,220,1320);
      return c.toDataURL().split(',')[1];
    }),'base64');
    await importImage(data,'透明圖.png');await ready('single');await priority('saveOne');
    await bounds();await summary(2200,1320);
    assert(!await el('saveAll').isVisible());
    const original=await download();assert.deepEqual(original.size,[2200,1320]);
    await tap('see-compare');
    await tap('fullView');await page.locator('dialog[open] #preview').waitFor();
    const pixel=()=>el('preview').evaluate(c=>Array.from(c.getContext('2d').getImageData(c.width>>1,c.height>>1,1,1).data));
    const move=async side=>{
      const r=await view.boundingBox(),centerPoint=await center(slider);
      await drag(centerPoint,r.x+r.width*side-centerPoint.x);
      return pixel();
    };
    const left=await move(.25),right=await move(.75);
    assert.deepEqual(left,[255,255,255,255]);assert.equal(right[3],0,JSON.stringify(right));
    report.pixel={left,right};await shot('wipe');
    await tap('zoomActual');await tap('fullView');
    await page.locator('dialog[open] #preview').waitFor({state:'hidden'});
    const after=await download();
    assert.deepEqual(after,original);report.download={original,after};
    step('Transparent source and opaque JPEG swap at center. Zoomed wipe leaves download bytes intact');
    await tap('rotate');await ready('single');await summary(1320,2200);
    assert.match(await el('dimensions').innerText(),/1320\s*×\s*2200/);
    await tap('see-compare');await tap('zoomFit');
    await slider.press('Home');
    for(let i=0;i<5;i++)await slider.press('PageUp');
    await frame();
    const rotated=await el('preview').evaluate(c=>{
      const at=(x,y)=>Array.from(c.getContext('2d').getImageData(c.width*x,c.height*y,1,1).data);
      return [.05,.5,.95].map(y=>[at(.25,y),at(.75,y)]);
    });
    const [top,mid,bottom]=rotated;
    for(const edge of [top,bottom])for(let i=0;i<4;i++)near(edge[0][i],edge[1][i],5);
    assert(top[0][1]>top[0][0]&&bottom[0][0]>bottom[0][1]&&mid[0][3]===0&&mid[1][3]===255,JSON.stringify(rotated));
    report.rotated=rotated;
    step('After a 90° turn, teal and coral edges line up and transparency is isolated');
    await importImage(data,'第二張含較長檔名的透明圖片.png');await ready('batch');await priority('saveAll');await bounds();
    assert(await el('saveAll').isEnabled()&&await el('saveAll').isVisible());
    assert.equal(await page.locator('#queue .pick').count(),2);
    await summary(2200,1320);await shot('batch');
    const [zip]=await Promise.all([page.waitForEvent('download'),tap('saveAll')]);
    assert.equal(await zip.failure(),null);
    assert.equal((await readFile(await zip.path())).readUInt32LE(0),0x04034b50);
    await ready('batch');
    const tasks=await page.evaluate(()=>window.observedTasks);
    for(const task of ['demo','busy','pending','single','batch'])assert(tasks.includes(task),task+' absent '+JSON.stringify(tasks));
    report.tasks=tasks;
    step('Single, rotation and batch context, output details and ZIP export');
  }
  // Apply the offline color key after a nontrivial crop and rotation. The
  // asymmetric color bands and transparent hole catch stale original pixels
  // and wrong translation, including the optional alpha trim offset.
  async function alignEdited(){
    const data=Buffer.from(await page.evaluate(()=>{
      const c=document.createElement('canvas'),g=c.getContext('2d');
      c.width=240;c.height=160;
      g.fillStyle='white';g.fillRect(0,0,240,160);
      g.fillStyle='teal';g.fillRect(66,25,110,100);
      g.fillStyle='coral';g.fillRect(132,25,44,100);
      g.fillStyle='white';g.fillRect(112,65,18,18);
      return c.toDataURL().split(',')[1];
    }),'base64');
    await importImage(data,'裁切與定位.png');await ready('batch');
    await tap('crop');await tap('ratio1');await tap('applyCrop');await ready('batch');
    await tap('rotate');await ready('batch');
    await tap(compact?'quickCutout':'openCutout');
    await el('labRun').waitFor();
    await tap('lab-key');
    assert.equal(await el('labButtons').getAttribute('data-phase'),'preview');
    await tap('labRun');await page.locator('#labApply:enabled').waitFor();
    assert.equal(await el('labButtons').getAttribute('data-phase'),'apply');
    await page.locator('#labTrim .checkbox').click();await tap('labApply');
    await page.locator('dialog[open] #imageLab').waitFor({state:'hidden'});
    await ready('batch');await summary(100,110);
    assert.match(await el('dimensions').innerText(),/100\s*×\s*110/);
    await tap('see-original');
    await page.waitForFunction(()=>document.getElementById('dimensions').textContent.startsWith('240 × 160'));
    await tap('see-compare');await slider.waitFor();
    const scan=async key=>{
      await slider.press(key);
      return el('preview').evaluate(c=>{
        const g=c.getContext('2d');
        return [.1,.5,.9].map(y=>Array.from(g.getImageData(c.width*.5,c.height*y,1,1).data));
      });
    };
    const before=await scan('End'),after=await scan('Home');
    assert.deepEqual(before[0],[0,128,128,255]);
    assert.deepEqual(before[2],[255,127,80,255]);
    assert.deepEqual(before[0],after[0]);assert.deepEqual(before[2],after[2]);
    assert.equal(before[1][3],255);assert.equal(after[1][3],0);
    report.cutout={before,after};
    step('Crop, rotate, color key, apply, trim and compare with the imported original');
  }
  async function priority(primary){
    await page.mouse.move(0,0);
    const colors=await page.evaluate(async()=>{
      const buttons=['pickFiles','saveOne','saveAll'].map(s=>document.getElementById(s)).filter(b=>b.offsetWidth);
      await Promise.allSettled(buttons.flatMap(b=>b.getAnimations()).map(a=>a.finished));
      return Object.fromEntries(buttons.map(b=>[b.id,getComputedStyle(b).backgroundColor]));
    });
    assert(colors[primary]&&colors[primary]!=='rgba(0, 0, 0, 0)',JSON.stringify(colors));
    for(const [id,value] of Object.entries(colors))if(id!==primary)assert.notEqual(value,colors[primary],JSON.stringify(colors));
    (report.colors??={})[primary]=colors;
  }
  try{
    await page.addInitScript(()=>{
      window.observedTasks=[];
      new MutationObserver(records=>{
        for(const r of records){
          if(r.oldValue)window.observedTasks.push(r.oldValue);
        }
        window.observedTasks.push(document.documentElement.dataset.task);
      }).observe(document,{subtree:true,attributes:true,attributeFilter:['data-task'],attributeOldValue:true});
    });
    const res=await page.goto(target.href+(compact?'#private':''));
    if(!offline){
      assert.equal(res.headers()['content-security-policy'],manifest.csp);
      assert.equal(await page.locator('script[src$="studio.js"]').getAttribute('integrity'),manifest.integrity);
    }
    await ready('demo');await page.evaluate(()=>document.fonts.ready);
    await bounds();await summary(1440,900);await priority('pickFiles');await shot('home');
    report.spacing=await page.evaluate(()=>{
      const box=s=>document.querySelector(s).getBoundingClientRect();
      return {gap:box('#stage').top-box('.fileInfo').bottom,
        bottom:document.documentElement.scrollHeight-(box('#credits a').bottom+scrollY)};
    });
    if(!compact)assert(report.spacing.bottom>=23,JSON.stringify(report.spacing));
    if(width===390)assert(report.spacing.gap>=23,JSON.stringify(report.spacing));
    step('Responsive layout, touch targets, spacing, initial action and dock summary');
    if(!compact)await sidebar();
    await compare();await zoom();await proof();
    assert.deepEqual(Object.keys(report.verified).sort(),Object.keys(startup).sort());
    const cutout=[1440,768,390].includes(width);
    if(cutout)await alignEdited();
    await Promise.all(checks);
    assert.deepEqual(Object.keys(report.verified).sort(),Object.keys(cutout?assets:startup).sort());
    if(offline)assert(report.requests.every(url=>url.startsWith('file:')));
    assert.equal(new URL(page.url()).hash,'#private');
    assert.deepEqual(report.errors,[]);
    step('Only verified requested assets, private fragment preserved, no browser errors');
    report.passed=true;
    console.log(mode,width,height,report.steps.length,'PASS');
  }catch(e){
    report.errors.push(e.stack);
    await shot('failure').catch(()=>{});
    throw new Error(mode+' '+width+' after '+report.steps.at(-1),{cause:e});
  }finally{
    await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
    await ctx.close();
  }
}

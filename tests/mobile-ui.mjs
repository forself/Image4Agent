// node tests/mobile-ui.mjs [--root <extracted ZIP> | --serve --root dist/web | --url https://.../Image4Agent/] [--parallel] [--channel msedge]
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import JSZip from 'jszip';
import {chromium} from 'playwright';
import {assetsFor,modules,watchModules,assertScriptPolicy} from './feature-assets.mjs';

const str={type:'string'},flag={type:'boolean'};
const {values:args}=parseArgs({options:{root:str,serve:flag,url:str,channel:str,width:str,parallel:flag}});
assert(!(args.url&&(args.serve||args.root)));
const offline=!args.serve&&!args.url,label=offline?'zip':args.serve?'sri':'azure';
const root=resolve(args.root||(offline?'.':'dist/web'));
const manifest=JSON.parse(await readFile(offline?'bricks.lock.json':'dist/web.json','utf8'));
const sizes=[[1440,900],[1024,768],[820,1180],[768,1024],[390,844],[320,568],[720,360]]
  .filter(([w])=>!args.width||w===Number(args.width));
assert(sizes.length);
const types={...assetsFor(modules.drawing,modules.vision),'assets/share.png':'image/png'};
const bytes=new Map(),hash=data=>createHash('sha256').update(data).digest('hex');
for(const name of Object.keys(types)){
  const data=await readFile(resolve(root,name));
  assert.equal(hash(data),manifest.files[name],name);
  bytes.set(name,data);
}
if(!offline)assertScriptPolicy(manifest.csp);
const browser=await chromium.launch({channel:args.channel||'chrome',ignoreDefaultArgs:['--allow-file-access-from-files']});
let target,server;
try{
  if(args.serve){
    server=createServer((req,res)=>{
      const path=req.url==='/'?'index.html':req.url.slice(1);
      if(req.method!=='GET'||!bytes.has(path))return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':types[path],'Content-Security-Policy':manifest.csp,'Cache-Control':'no-store'}).end(bytes.get(path));
    });
    server.listen(0,'127.0.0.1');await once(server,'listening');
    target=new URL('http://127.0.0.1:'+server.address().port+'/');
  }else if(offline)target=pathToFileURL(resolve(root,'index.html'));
  else{
    target=new URL(args.url);
    assert(target.protocol==='https:'&&target.pathname.endsWith('/')&&!target.search&&!target.hash&&!target.username&&!target.password);
  }
  // A social crawler can fetch the image. The app itself must not fetch it on startup.
  const card=bytes.get('assets/share.png');
  assert.deepEqual([card.readUInt32BE(16),card.readUInt32BE(20)],[1200,630]);
  if(!offline){
    const res=await fetch(new URL('assets/share.png',target),{redirect:'error'});
    assert.equal(res.status,200);assert.match(res.headers.get('content-type'),/^image\/png\b/);
    assert.equal(hash(Buffer.from(await res.arrayBuffer())),hash(card));
  }
  if(args.parallel){
    const runs=await Promise.allSettled(sizes.map(size=>test(...size)));
    const errors=runs.filter(r=>r.status==='rejected').map(r=>r.reason);
    if(errors.length)throw new AggregateError(errors,'Mobile regression');
  }else for(const size of sizes)await test(...size);
}finally{
  server?.close();await browser.close();
}

async function test(width,height){
  const dir=resolve('output/mobile-ui',label,String(width)),touch=width<=900;
  await mkdir(dir,{recursive:true});
  const report={label,width,height,touch,offline,browser:browser.version(),steps:[],errors:[],requests:[],http:[],passed:false};
  const ctx=await browser.newContext({viewport:{width,height},hasTouch:touch,isMobile:touch,offline,serviceWorkers:'block',acceptDownloads:true});
  const page=await ctx.newPage(),checkModules=watchModules(page,target);
  page.setDefaultTimeout(args.url?30000:10000);
  const paths=new Map([...bytes.keys()].filter(p=>!p.endsWith('.png')).map(p=>[p==='index.html'?target.href:new URL(p,target).href,p]));
  const jobs=[];
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  page.on('websocket',()=>report.errors.push('Unexpected WebSocket'));
  page.on('request',r=>{
    if(/^https?:/.test(r.url()))report.http.push(r.url());
    if(!paths.has(r.url())||r.method()!=='GET'||r.redirectedFrom())report.errors.push('Unexpected request '+r.url());
    report.requests.push(paths.get(r.url()));
  });
  page.on('response',r=>{
    const path=paths.get(r.url());
    if(!offline&&path)jobs.push(r.body().then(data=>assert.equal(hash(data),manifest.files[path],path)).catch(e=>report.errors.push(e.message)));
  });
  report.startupScriptDelayMs=args.serve?400:0;
  await ctx.route(/^https?:/,async route=>{
    const req=route.request();
    if(offline||!paths.has(req.url())||req.method()!=='GET'||req.redirectedFrom())return route.abort();
    // Exercise the CSS-only first paint in the local rehearsal without throttling the public site.
    if(args.serve&&paths.get(req.url())==='assets/studio.js')await delay(report.startupScriptDelayMs);
    return route.continue();
  });
  const el=id=>page.locator('#'+id);
  const tap=async id=>{
    const b=el(id);
    await b.evaluate(node=>node.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
    if(touch)await b.tap();else await b.click();
  };
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  const shot=name=>page.screenshot({path:resolve(dir,name+'.png')});
  const step=title=>report.steps.push(title);
  const visible=async(id,yes=true)=>el(id).waitFor({state:yes?'visible':'hidden'});
  const pressed=async id=>assert.equal(await el(id).getAttribute('aria-pressed'),'true',id);
  const noOverflow=async()=>{
    await frame();
    const sizes=await page.evaluate(()=>[document.documentElement.scrollWidth,document.documentElement.clientWidth,innerWidth]);
    assert(sizes[0]<=sizes[1]&&sizes[2]===page.viewportSize().width,'Unexpected viewport widths '+sizes);
  };
  async function panels(name=''){
    for(const [panel,opener] of [['toolSheet','openTools'],['settings','openSettings']]){
      await visible(panel,name===panel);
      assert.equal(await el(opener).getAttribute('aria-expanded'),String(panel===name),opener);
      assert.equal(await el(opener).getAttribute('aria-controls'),panel,opener);
    }
    await noOverflow();
  }
  async function dock(many=false,bottom=0){
    const ids=['openTools','openSettings','saveOne',...(many?['saveAll']:[])];
    await visible('saveAll',many);
    await noOverflow();
    // A Bricks button scales briefly on press. Measure its actual resting hit target.
    await el('mobileDock').evaluate(bar=>Promise.allSettled([...bar.querySelectorAll('button')]
      .flatMap(b=>b.getAnimations()).filter(a=>Number.isFinite(a.effect.getTiming().iterations)).map(a=>a.finished)));
    const measurements=await el('mobileDock').evaluate((bar,ids)=>{
      const rect=bar.getBoundingClientRect();
      return {position:getComputedStyle(bar).position,top:rect.top,bottom:innerHeight-rect.bottom,buttons:ids.map(id=>{
        const b=bar.querySelector('#'+id),r=b.getBoundingClientRect();
        return {id,x:r.x,y:r.y,w:r.width,h:r.height,gap:innerHeight-r.bottom,inside:r.top>=0&&r.left>=0&&r.right<=innerWidth,
          hit:b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)),bricks:b.classList.contains('basic-btn--css')};
      })};
    },ids);
    assert.equal(measurements.position,'fixed');
    assert(Math.abs(measurements.bottom)<=1);
    for(const b of measurements.buttons)assert(b.inside&&b.hit&&b.bricks&&b.w>=44&&b.h>=44&&b.gap>=bottom-1,JSON.stringify(b));
    return measurements;
  }
  async function sameDock(reference,many=false){
    const next=await dock(many);
    for(const b of next.buttons){
      const initial=reference.buttons.find(item=>item.id===b.id);
      for(const key of ['x','y','w','h'])assert(Math.abs(initial[key]-b[key])<=1,
        b.id+' moved on panel switch '+key+' '+initial[key]+' -> '+b[key]);
    }
  }
  async function add(name,w,h,color,count){
    const data=await page.evaluate(({w,h,color})=>{
      const c=document.createElement('canvas'),g=c.getContext('2d');
      c.width=w;c.height=h;g.fillStyle=color;g.fillRect(0,0,w,h);return c.toDataURL().split(',')[1];
    },{w,h,color});
    const [file]=await Promise.all([page.waitForEvent('filechooser'),tap('pickFiles')]);
    await file.setFiles({name:name+'.png',mimeType:'image/png',buffer:Buffer.from(data,'base64')});
    await page.waitForFunction(({count,w,h})=>{
      const img=document.getElementById('preview');
      return document.querySelectorAll('#queue .pick').length===count&&img.width===w&&img.height===h;
    },{count,w,h});
    await ready();
  }
  async function download(id,name){
    const [file]=await Promise.all([page.waitForEvent('download'),tap(id)]);
    assert.equal(file.suggestedFilename(),name);
    assert.equal(await file.failure(),null);
    return readFile(await file.path());
  }
  async function png(data,expected){
    assert.equal(data.toString('ascii',1,4),'PNG');
    const actual=await page.evaluate(async bytes=>{
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(bytes)]));
      const g=document.createElement('canvas').getContext('2d');
      g.drawImage(bitmap,0,0);
      const result=[bitmap.width,bitmap.height,...g.getImageData(0,0,1,1).data];
      bitmap.close();return result;
    },[...data]);
    assert.deepEqual(actual,expected);
  }
  async function openFeature(id,panel,close,tab){
    if(touch&&!id.startsWith('quick')){await tap('openTools');await panels('toolSheet')}
    await tap(id);await visible(panel);
    if(touch)await panels();
    if(tab)await pressed('edTab-'+tab);
    await tap(close);await visible(panel,false);
    step(id+' opens '+(tab||panel)+' without a second panel');
  }
  async function resize(w,h,small){
    await page.setViewportSize({width:w,height:h});
    await visible('openSettings',small);await visible('settings',!small);
    await noOverflow();
    if(small){await panels();await dock(true)}
    else{await visible('openEditor');await visible('saveAll');await visible('adjustVisual')}
    await pressed('fmt-png');
    for(const id of ['saveOne','saveAll','openEditor','adjustOutput','settings'])assert.equal(await el(id).count(),1,id);
    step('Responsive transition '+w+'x'+h);
  }
  try{
    await page.addInitScript(()=>{
      window.shifts=[];
      new PerformanceObserver(list=>{
        for(const e of list.getEntries())if(!e.hadRecentInput)window.shifts.push({value:e.value,at:e.startTime,
          elements:e.sources.map(s=>s.node?.id||s.node?.nodeName)});
      }).observe({type:'layout-shift',buffered:true});
    });
    const res=await page.goto(target.href);
    if(!offline){
      assert.equal(res.headers()['content-security-policy'],manifest.csp);
      assert.equal(await page.locator('script[src$="studio.js"]').getAttribute('integrity'),manifest.integrity);
    }
    await ready();await page.evaluate(()=>document.fonts.ready);await page.waitForLoadState('networkidle');
    await noOverflow();await shot('home');
    report.shifts=await page.evaluate(()=>window.shifts);
    report.cls=report.shifts.reduce((n,e)=>n+e.value,0);
    assert.equal(report.cls,0,'Startup layout shift '+JSON.stringify(report.shifts));
    assert.deepEqual(report.requests.slice().sort(),['assets/studio.css','assets/studio.js','index.html']);
    await checkModules();
    step('Three startup files, zero initial layout shifts');
    report.share=await page.locator('meta[property="og:image"]').getAttribute('content');
    assert.equal(report.share,'https://bricks4agent.japaneast.cloudapp.azure.com/Image4Agent/assets/share.png');
    assert.equal(await page.locator('meta[name="twitter:image"]').getAttribute('content'),report.share);
    step('Share image metadata and 1200x630 PNG');
    report.layout=await page.evaluate(()=>{
      const get=s=>document.querySelector(s),rect=s=>get(s).getBoundingClientRect(),font=s=>parseFloat(getComputedStyle(get(s)).fontSize);
      const icons=[...document.querySelectorAll('#studio .basic-btn__icon')].flatMap(i=>{
        const button=i.closest('button'),box=i.getBoundingClientRect(),label=button.querySelector('.basic-btn__label')?.getBoundingClientRect();
        if(!box.width||!label?.width)return [];
        // Stacked shortcuts must share a horizontal centre, inline icons a vertical one.
        const centre=r=>getComputedStyle(button).flexDirection.startsWith('column')?r.x+r.width/2:r.y+r.height/2;
        return [[button.id,Math.abs(centre(box)-centre(label))]];
      });
      return {heading:font('h1'),queue:font('#total'),icons,gap:rect('#view').left-rect('#kind').right,
        padding:rect('#view').top-rect('#board').top,below:rect('#stage').top-rect('#view').bottom};
    });
    const {heading,queue,icons,gap,padding,below}=report.layout;
    assert(heading>queue&&gap>=4&&padding>=4&&below>=4,JSON.stringify(report.layout));
    assert(icons.length&&icons.every(([,offset])=>offset<=2),JSON.stringify(icons));
    for(const id of ['stitch','split','see-original','see-output'])await visible(id);
    step('Heading hierarchy, icon centres, preview spacing and layout actions');
    await visible('openTools',touch);await visible('openSettings',touch);
    if(touch){
      await panels();report.single=await dock();
      await tap('openTools');await panels('toolSheet');await sameDock(report.single);await shot('tools');
      const ids=await page.locator('#toolSheet :is(#visionTools,#adjustTools) button').evaluateAll(bs=>bs.map(b=>b.id).sort());
      assert.deepEqual(ids,['adjustOutput','adjustVisual','aiRestore','openCutout','openEditor','openEnhance','openOCR','openRepair']);
      await tap('openSettings');await panels('settings');await sameDock(report.single);await shot('settings');
      await tap('openTools');await panels('toolSheet');await tap('closeTools');await panels();
      for(const trigger of ['openSettings','openTools']){
        await tap(trigger);await page.keyboard.press('Escape');await panels();
        assert.equal(await page.evaluate(()=>document.activeElement.id),trigger);
      }
      step('Exclusive panels, both transitions, close and Escape');
    }else{
      for(const id of ['settings','adjustVisual','openOCR','saveOne'])await visible(id);
      step('Desktop settings and tools remain directly accessible');
    }
    await add('first',96,64,'red',1);
    if(touch)await tap('openSettings');
    await tap('fmt-png');await ready();
    const red=[96,64,255,0,0,255],blue=[64,80,0,0,255,255];
    if(touch){
      await panels('settings');await sameDock(report.single);
      await png(await download('saveOne','first-edited.png'),red);
      await panels('settings');await sameDock(report.single);
      step('Single download from open settings with a stable dock');
      await tap('closeSettings');await panels();
      await tap('openSettings');await panels('settings');await pressed('fmt-png');
      await tap('closeSettings');await panels();await dock();
      step('Format retained across close and reopen');
    }
    await png(await download('saveOne','first-edited.png'),red);
    step('Quick single download with verified pixels');
    await add('second',80,64,'blue',2);
    await tap('rotate');await ready();
    await tap('see-original');await pressed('see-original');
    assert.deepEqual(await el('preview').evaluate(c=>[c.width,c.height]),[80,64]);
    await tap('see-output');await pressed('see-output');
    assert.deepEqual(await el('preview').evaluate(c=>[c.width,c.height]),[64,80]);
    if(touch){
      const cdp=await ctx.newCDPSession(page);
      await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{bottom:24}});
      report.batch=await dock(true,24);
      await page.evaluate(()=>scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
      const bottomDock=await dock(true,24);
      assert.equal(bottomDock.top,report.batch.top,'Dock moved with the document');
      for(const id of ['queue','credits']){
        const b=await el(id).boundingBox();
        assert(b.y+b.height<=bottomDock.top+1,id+' obscured at scroll end');
      }
      await shot('batch-safe-area');
      await cdp.send('Emulation.setSafeAreaInsetsOverride',{insets:{}});
      await dock(true);
      step('Fixed dock, reachable queue and footer, 24px safe area');
    }
    await png(await download('saveOne','second-edited.png'),blue);
    const zip=await JSZip.loadAsync(await download('saveAll','Image4Agent-images.zip'),{checkCRC32:true});
    assert.deepEqual(Object.keys(zip.files).sort(),['first-edited.png','second-edited.png']);
    await png(await zip.file('first-edited.png').async('nodebuffer'),red);
    await png(await zip.file('second-edited.png').async('nodebuffer'),blue);
    if(touch){
      const prior=await dock(true);
      await tap('openSettings');await panels('settings');await sameDock(prior,true);
      await tap('openTools');await panels('toolSheet');await sameDock(prior,true);
      await png(await download('saveOne','second-edited.png'),blue);
      const fromPanel=await JSZip.loadAsync(await download('saveAll','Image4Agent-images.zip'),{checkCRC32:true});
      assert.deepEqual(Object.keys(fromPanel.files).sort(),Object.keys(zip.files).sort());
      for(const name of Object.keys(zip.files))assert.deepEqual(await fromPanel.file(name).async('nodebuffer'),await zip.file(name).async('nodebuffer'));
      await panels('toolSheet');await sameDock(prior,true);
      await tap('openTools');await panels();await sameDock(prior,true);
      step('Open sheet current and ZIP downloads with stable control positions');
    }
    await checkModules();
    step('Rotated preview, current image, both ZIP entries and CRC without extra modules');
    for(const id of ['adjustVisual','adjustOutput',...(touch?['quickTone']:[])])await openFeature(id,'adjustPanel','adjustCancel');
    await checkModules();
    for(const [id,tab] of [['openEditor','paint'],['openOCR','ocr'],['openRepair','repair'],...(touch?[['quickEditor','paint'],['quickOCR','ocr']]:[])]){
      await openFeature(id,'edSurface','edClose',tab);
      await checkModules(modules.drawing);
    }
    for(const id of ['openCutout','openEnhance',...(touch?['quickCutout']:[])]){
      await openFeature(id,'labCanvas','labClose');
      await checkModules(modules.drawing,modules.vision);
    }
    step('Drawing and vision loaded once on demand, no document engine loaded');
    if(touch)await tap('openSettings');
    else await resize(900,850,true);
    await resize(901,850,false);
    await resize(960,500,true);
    await tap('openTools');await resize(961,500,false);
    await resize(width,height,touch);await ready();
    await png(await download('saveOne','second-edited.png'),blue);
    step('Selected output, rotation and controls survive breakpoint changes');
    await Promise.all(jobs);
    if(offline)assert.deepEqual(report.http,[]);
    assert.deepEqual(report.errors,[]);
    report.passed=true;
    console.log(label,width,height,report.steps.length,'PASS');
  }catch(e){
    report.errors.push(e.stack);
    await shot('failure').catch(()=>{});
    throw new Error(label+' '+width+' after '+report.steps.at(-1),{cause:e});
  }finally{
    await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2)+'\n');
    await ctx.close();
  }
}

// Exercise only the workspace, its skip link, toolbar, panels and sample output.
// node tests/workspace-ui.mjs [--root <unpacked ZIP> | --serve --root dist/web | --url https://.../Image4Agent/] [--parallel] [--channel msedge]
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
const offline=!args.url&&!args.serve,mode=offline?'zip':args.serve?'sri':'azure';
const {version}=JSON.parse(await readFile(new URL('../package.json',import.meta.url),'utf8'));
const root=resolve(args.root||(offline?'.':'dist/web'));
const manifest=JSON.parse(await readFile(offline?'bricks.lock.json':'dist/web.json','utf8'));
const sizes=[[1440,900],[1024,768],[768,1024],[390,844],[320,568],[720,360]]
  .filter(([w])=>!args.width||w===Number(args.width));
assert(sizes.length);
const hash=b=>createHash('sha256').update(b).digest('hex');
const files=new Map(),types=assetsFor(modules.drawing);
for(const file of Object.keys(types)){
  const data=await readFile(resolve(root,file));
  assert.equal(hash(data),manifest.files[file],file);
  files.set(file,data);
}
if(!offline)assertScriptPolicy(manifest.csp);
const channel=args.channel||'chrome';
const browser=await chromium.launch({channel,ignoreDefaultArgs:['--allow-file-access-from-files']});
let target,server;
try{
  if(args.serve){
    server=createServer((req,res)=>{
      const name=req.url==='/'?'index.html':req.url.slice(1);
      if(req.method!=='GET'||!files.has(name))return res.writeHead(404).end();
      res.writeHead(200,{'Content-Type':types[name],'Content-Security-Policy':manifest.csp,'Cache-Control':'no-store'}).end(files.get(name));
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
    if(errors.length)throw new AggregateError(errors,'Workspace regression');
  }else for(const size of sizes)await test(...size);
}finally{
  server?.close();await browser.close();
}

async function test(width,height){
  const compact=width<=900,dir=resolve('output/workspace-ui',mode,String(width));
  await mkdir(dir,{recursive:true});
  const report={mode,width,height,compact,offline,channel,browser:browser.version(),passed:false,steps:[],errors:[],requests:[],sha256:{}};
  const ctx=await browser.newContext({viewport:{width,height},isMobile:compact,hasTouch:compact,offline,serviceWorkers:'block',acceptDownloads:true});
  const page=await ctx.newPage(),checks=[];
  page.setDefaultTimeout(args.url?30000:12000);
  const paths=new Map([...files.keys()].map(name=>[name==='index.html'?target.href:new URL(name,target).href,name]));
  const nameOf=req=>paths.get(req.url().split('#')[0]);
  const allow=req=>nameOf(req)&&req.method()==='GET'&&!req.redirectedFrom();
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')report.errors.push(m.text())});
  page.on('websocket',()=>report.errors.push('Unexpected WebSocket'));
  page.on('request',req=>{
    report.requests.push(req.url());
    if(!allow(req))report.errors.push('Unexpected request '+req.url());
  });
  page.on('response',res=>{
    const name=nameOf(res.request());
    if(!name)return;
    checks.push((async()=>{
      assert.equal(res.status(),200,name);
      const actual=hash(offline?files.get(name):await res.body());
      assert.equal(actual,manifest.files[name],name);
      report.sha256[name]=actual;
    })().catch(e=>report.errors.push(e.message)));
  });
  await ctx.route(/^https?:/,route=>!offline&&allow(route.request())?route.continue():route.abort());

  const el=id=>page.locator('#'+id);
  const tap=id=>compact?el(id).tap():el(id).click();
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const shot=name=>page.screenshot({path:resolve(dir,name+'.png')});
  const step=title=>report.steps.push(title);
  async function focused(selector){
    assert.equal(await page.evaluate(s=>document.activeElement.matches(s),selector),true,'Expected focus on '+selector);
    assert.equal(new URL(page.url()).hash,'#private');
  }
  async function bounds(){
    await frame();
    const [inner,client,scroll,dialogOverflow]=await page.evaluate(()=>[
      innerWidth,document.documentElement.clientWidth,document.documentElement.scrollWidth,
      [...document.querySelectorAll('dialog[open]')].some(d=>d.scrollWidth>d.clientWidth)
    ]);
    assert(inner===width&&scroll<=client&&!dialogOverflow,JSON.stringify({width,inner,client,scroll,dialogOverflow}));
  }
  async function downloadLayout(){
    // Compare the resting document coordinates, independent of hover and automatic scrolling.
    await page.mouse.move(0,0);
    await frame();
    return page.evaluate(async()=>{
      const nodes=[document.getElementById('saveOne'),document.getElementById('credits')];
      await Promise.allSettled(nodes.flatMap(node=>node.getAnimations()).map(a=>a.finished));
      return Object.fromEntries(nodes.map(node=>{
        const r=node.getBoundingClientRect();
        return [node.id,{x:r.left+scrollX,y:r.top+scrollY}];
      }));
    });
  }
  async function preview(label){
    await ready();
    await bounds();
    for(const id of ['source','dimensions','preview'])assert(await el(id).isVisible(),id+' hidden');
    assert.equal(await el('preview').getAttribute('aria-describedby'),'dimensions');
    const m=await page.evaluate(()=>{
      const box=id=>{
        const node=document.getElementById(id),r=node.getBoundingClientRect();
        return {x:r.left,y:r.top,w:r.width,h:r.height,text:node.textContent};
      };
      return {image:box('preview'),source:box('source'),dimensions:box('dimensions')};
    });
    assert.equal(m.source.text,'山湖日出.png');
    assert.match(m.dimensions.text,/1440\s*×\s*900/);
    for(const b of Object.values(m))assert(b.w>0&&b.h>0&&b.x>=0&&b.x+b.w<=width+1,JSON.stringify(m));
    for(const b of [m.source,m.dimensions])assert(b.y+b.h<=m.image.y+1,'Metadata should precede the canvas '+JSON.stringify(m));
    (report.previews??={})[label]=m;
  }
  async function panel(key,close){
    const trigger='open'+key,dismiss='close'+key;
    await tap(trigger);
    await el(dismiss).waitFor({state:'visible'});
    assert.equal(await el(trigger).getAttribute('aria-expanded'),'true');
    await focused('#'+dismiss);await bounds();
    if(key==='Settings'){
      await tap('fmt-png');await ready();
      assert.equal(await el('fmt-png').getAttribute('aria-pressed'),'true');
    }
    if(close==='escape')await page.keyboard.press('Escape');
    else await tap(dismiss);
    await el(dismiss).waitFor({state:'hidden'});
    assert.equal(await el(trigger).getAttribute('aria-expanded'),'false');
    await focused('#'+trigger);
  }
  try{
    await page.addInitScript(()=>{
      window.startupShifts=[];
      new PerformanceObserver(list=>{
        for(const e of list.getEntries())if(!e.hadRecentInput)window.startupShifts.push({
          value:e.value,at:e.startTime,nodes:e.sources.map(s=>s.node?.id||s.node?.nodeName)
        });
      }).observe({type:'layout-shift',buffered:true});
    });
    const res=await page.goto(target.href+'#private');
    if(!offline){
      assert.equal(res.headers()['content-security-policy'],manifest.csp);
      assert.equal(await page.locator('script[src$="studio.js"]').getAttribute('integrity'),manifest.integrity);
    }
    await ready();await page.evaluate(()=>document.fonts.ready);await page.waitForLoadState('networkidle');
    await bounds();await shot('home');
    report.shifts=await page.evaluate(()=>window.startupShifts);
    report.cls=report.shifts.reduce((n,e)=>n+e.value,0);
    assert.equal(report.cls,0,'Initial layout shift '+JSON.stringify(report.shifts));
    assert.equal(await page.getByRole('heading',{level:1,name:/Image4Agent.*圖片工具箱/}).count(),1);
    await preview('initial');
    if(width===390){
      const buttons=page.locator('#pickFiles,#newDrawing,#quickTools button');
      report.buttonHeights=await buttons.evaluateAll(list=>Object.fromEntries(list.map(b=>[b.id,b.getBoundingClientRect().height])));
      assert.deepEqual(Object.values(report.buttonHeights),Array(6).fill(52));
    }
    step('Heading, toolbar, preview, zero CLS and no horizontal overflow');

    await page.keyboard.press('Tab');await focused('#skip a');
    const skip=await page.locator('#skip a').boundingBox();
    assert(skip&&skip.y>=0&&skip.x>=0&&skip.x+skip.width<=width&&skip.y+skip.height<=height);
    await page.keyboard.press('Enter');await frame();await focused('#studio');
    await page.keyboard.press('Tab');await focused('#pickFiles');
    step('First Tab, skip to main, next Tab to picker, private fragment retained');

    for(const variant of ['original','output']){
      await tap('see-'+variant);
      assert.equal(await el('see-'+variant).getAttribute('aria-pressed'),'true');
      await preview(variant);
    }
    step('Original and output views retain source name and dimensions');
    if(compact){
      await panel('Tools','button');
      await panel('Settings','escape');
      step('Touch tools, settings, close button, Escape and focus restoration');
    }else{
      assert(await el('settings').isVisible());
      await tap('fmt-png');
      assert.equal(await el('fmt-png').getAttribute('aria-pressed'),'true');
      step('Direct sidebar output settings');
    }
    await preview('png');
    const before=compact?null:await downloadLayout();
    const [download]=await Promise.all([page.waitForEvent('download'),tap('saveOne')]);
    const status=page.locator(compact?'#mobileDock #status':'footer #status');
    await status.waitFor({state:'visible'});
    report.notice=await status.innerText();
    assert(report.notice.includes(download.suggestedFilename()),report.notice);
    if(!compact){
      report.layout={before,after:await downloadLayout()};
      assert.deepEqual(report.layout.after,before,'Export moved the button or footer link');
    }
    const link=page.locator('#credits a');
    assert.equal(await link.getAttribute('href'),'./NOTICE.txt');
    report.credits=(await link.innerText()).replace(/\s+/g,' ');
    assert(report.credits.includes('元件與授權')&&report.credits.includes('Image4Agent · '+version),report.credits);
    step('Download notice, stable placement and versioned licence link');
    assert.equal(await download.failure(),null);
    const data=await readFile(await download.path());
    assert.equal(data.subarray(0,8).toString('hex'),'89504e470d0a1a0a');
    assert.deepEqual([data.readUInt32BE(16),data.readUInt32BE(20)],[1440,900]);
    report.download={name:download.suggestedFilename(),bytes:data.length,sha256:hash(data)};
    assert.equal(report.download.name,'山湖日出-edited.png');
    step('PNG export, filename and original dimensions');

    await page.evaluate(()=>scrollTo({top:document.documentElement.scrollHeight,behavior:'instant'}));
    await bounds();
    report.bottom=await page.evaluate(()=>{
      const dock=document.getElementById('mobileDock');
      const limit=dock.offsetHeight?dock.getBoundingClientRect().top:innerHeight;
      const controls=['#queue .pick','#credits a'].map(selector=>{
        const el=document.querySelector(selector),r=el.getBoundingClientRect();
        return {selector,top:r.top,bottom:r.bottom,hit:el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2))};
      });
      return {limit,controls};
    });
    for(const b of report.bottom.controls)assert(b.top>=0&&b.bottom<=report.bottom.limit+1&&b.hit,JSON.stringify(report.bottom));
    step('Queue and licence link reachable at scroll end');
    // Use the in-memory export above for both inputs. No user's image is read.
    const [picker]=await Promise.all([page.waitForEvent('filechooser'),tap('pickFiles')]);
    await picker.setFiles(['one.png','two.png'].map(name=>({name,mimeType:'image/png',buffer:data})));
    await el('saveAll').waitFor({state:'visible'});
    await page.waitForFunction(()=>document.querySelectorAll('#queue .pick').length===2&&!document.querySelector('#saveAll').disabled);
    await bounds();
    const [first,second]=compact?['saveOne','saveAll']:['saveAll','saveOne'];
    assert.deepEqual(await page.locator('#downloads button').evaluateAll(nodes=>nodes.map(node=>node.id)),[first,second]);
    const a=await el(first).boundingBox(),b=await el(second).boundingBox();
    assert(compact?a.x+a.width<=b.x+1:a.y+a.height<=b.y+1,JSON.stringify({first,a,second,b}));
    if(compact)assert.equal(await page.getByRole('button',{name:/單張/}).and(el('saveOne')).count(),1);
    await el(first).focus();await page.keyboard.press('Tab');await focused('#'+second);
    step('Batch download labels, visual order and Tab order');

    assert.equal(report.requests.length,3);
    const expected=Object.keys(startup);
    if(width===390){
      await tap('newDrawing');await el('edSurface').waitFor();
      await tap('edTab-project');
      await page.getByText(/敏感模式已啟用.*停用自動儲存/).waitFor();
      for(const id of ['edAuto','edRecover','edPrivate']){
        assert.equal(await el(id).count(),1);
        assert.equal(await el(id).isVisible(),false);
      }
      assert.equal(await el('edAuto').locator('input').isChecked(),false);
      expected.push(modules.drawing);
      step('Private mode still disables autosave and recovery after keyboard navigation');
    }
    await Promise.all(checks);
    assert.equal(report.requests.length,expected.length);
    assert.deepEqual(Object.keys(report.sha256).sort(),expected.sort());
    if(offline)assert(report.requests.every(url=>url.startsWith('file:')));
    assert.equal(new URL(page.url()).hash,'#private');
    assert.deepEqual(report.errors,[]);
    step('Only required assets with verified hashes, no page errors, private mode preserved');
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

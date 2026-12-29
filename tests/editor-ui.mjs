// Real controls, real file downloads and a fresh browser profile per run.
// Default: file:// + loopback. --root DIR [--serve] or --url https://.../
// Fixtures are generated locally and never sent to a server.
import {mobileActions} from './mobile-actions.mjs';
import {assetsFor,modules,watchModules} from './feature-assets.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

const str={type:'string'},flag={type:'boolean'};
const {values:args}=parseArgs({options:{url:str,root:str,serve:flag,width:str,parallel:flag,channel:str,label:str}});
assert(!(args.url&&(args.root||args.serve)));
const root=resolve(args.root||'.'),views=[[1366,900],[768,1024],[390,844]].filter(([w])=>!args.width||w===+args.width);
assert(views.length);
const release=args.url||root===resolve('dist/web');
const manifest=release?JSON.parse(await readFile(resolve('dist/web.json'),'utf8')):null;
const browser=await chromium.launch({channel:args.channel||'chrome'});
const files=assetsFor(modules.drawing);
const digest=data=>createHash('sha256').update(data).digest('hex');
let server;
try{
  if(args.url){
    const url=new URL(args.url);
    assert(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash);
    assert(url.pathname.endsWith('/')||url.pathname.endsWith('/index.html'));
    await suite(url);
  }else{
    if(!args.serve)await suite(pathToFileURL(resolve(root,'index.html')));
    if(args.serve||!args.root){
      server=createServer(async(req,res)=>{
        const name=req.url==='/'?'index.html':req.url.slice(1);
        if(req.method!=='GET'||!Object.hasOwn(files,name))return res.writeHead(404).end();
        try{
          const data=await readFile(resolve(root,name));
          res.writeHead(200,{'Content-Type':files[name]+'; charset=utf-8','Cache-Control':'no-store',
            ...(manifest?{'Content-Security-Policy':manifest.csp}:{})}).end(data);
        }catch{res.writeHead(500).end()}
      });
      server.listen(0,'127.0.0.1');await once(server,'listening');
      await suite(new URL('http://127.0.0.1:'+server.address().port+'/'));
    }
  }
}finally{server?.close();await browser.close()}

async function suite(url){
  if(args.parallel){
    const results=await Promise.allSettled(views.map(([w,h])=>exercise(url,w,h)));
    const failed=results.find(x=>x.status==='rejected');if(failed)throw failed.reason;
  }else for(const [w,h] of views)await exercise(url,w,h);
}
async function exercise(url,width,height){
  const offline=url.protocol==='file:',touch=width<1000;
  const label=args.label||url.protocol.slice(0,-1);assert(/^[a-z0-9_-]+$/i.test(label));
  const dir=resolve('output/editor-ui',label+'-'+width);
  await mkdir(dir,{recursive:true});
  const report={width,height,touch,offline,version:browser.version(),steps:[],errors:[],network:[],passed:false};
  const context=await browser.newContext({offline,viewport:{width,height},isMobile:touch,hasTouch:touch,
    serviceWorkers:'block',acceptDownloads:true});
  const page=await context.newPage(),verifyModules=watchModules(page,url);
  page.setDefaultTimeout(16000);
  const cdp=await context.newCDPSession(page);
  page.on('pageerror',e=>report.errors.push(e.message));
  page.on('websocket',()=>report.errors.push('WebSocket'));
  const allowed=new Set([url.href,...Object.keys(files).map(f=>new URL(f,url).href)]);
  await context.route(/^https?:/i,route=>{
    const req=route.request(),u=new URL(req.url());u.hash='';
    if(!offline&&req.method()==='GET'&&!req.postDataBuffer()&&allowed.has(u.href)){
      report.network.push(u.pathname);return route.continue();
    }
    report.errors.push('Unexpected request '+req.method()+' '+u.pathname);return route.abort();
  });
  // Observe native IndexedDB calls without implementing a substitute store.
  await page.addInitScript(()=>{
    window.draftAccess=[];
    for(const method of ['put','get','delete']){
      const original=IDBObjectStore.prototype[method];
      IDBObjectStore.prototype[method]=function(...args){
        if(this.name==='projects')window.draftAccess.push(method);
        return original.apply(this,args);
      };
    }
  });
  const $=id=>page.locator('#'+id);
  const click=target=>(typeof target==='string'?$(target):target)[touch?'tap':'click']();
  const stage=msg=>{report.steps.push(msg);assert.deepEqual(report.errors,[])};
  const tab=async name=>{
    await click('edTab-'+name);await $('edPage-'+name).waitFor();
    const issues=await page.evaluate(()=>['edRoot','edTabs','edInspector','edCommands'].filter(id=>{
      const el=document.getElementById(id);return el.scrollWidth>el.clientWidth+2;
    }));
    assert.deepEqual(issues,[],name+' layout '+issues.join(','));
  };
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  const open=async()=>{
    await ready();await mobileActions(page,click).tool('openEditor');await $('edRoot').waitFor();
    await page.waitForFunction(()=>document.getElementById('edSurface').clientWidth>10);
  };
  const status=async text=>page.waitForFunction(t=>document.getElementById('edStatus').textContent.includes(t),text);
  const count=async()=>parseInt(await $('edCount').textContent(),10);
  const drag=async(x,y,u=x,v=y)=>{
    const b=await $('edSurface').boundingBox();assert(b&&b.width>80&&b.height>60);
    const pt=(x,y)=>({x:b.x+x*b.width,y:b.y+y*b.height});
    const from=pt(x,y),to=pt(u,v);
    if(touch){
      const send=(type,p)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{...p,id:1}]:[]});
      await send('touchStart',from);
      if(x!==u||y!==v){
        // Pace synthetic touch movement like a real drag. Instant swipes cause
        // Chromium to suppress the following tap as a fling stop.
        await page.waitForTimeout(55);await send('touchMove',to);await page.waitForTimeout(85);
      }
      await send('touchEnd');
      await page.waitForTimeout(120);
    }else{
      await page.mouse.move(from.x,from.y);await page.mouse.down();
      if(x!==u||y!==v)await page.mouse.move(to.x,to.y,{steps:4});
      await page.mouse.up();
    }
  };
  const download=async id=>{
    const pending=page.waitForEvent('download');await click(id);
    const file=await pending,stream=await file.createReadStream(),parts=[];
    for await(const p of stream)parts.push(p);
    return {name:file.suggestedFilename(),buffer:Buffer.concat(parts),mimeType:'application/octet-stream'};
  };
  const choose=async(id,file)=>{
    const pending=page.waitForEvent('filechooser');await click(id);const picker=await pending;await picker.setFiles(file);
  };
  const edit=async name=>{await $('edEditText').fill(name);await $('edEditText').blur()};
  const marked=page.locator('#edLayerList [data-marked="true"]');
  const password='試作-Alpha-7';
  const phrase='繁中編輯・Layer';
  const shot=async name=>page.screenshot({path:resolve(dir,name+'.png')});
  try{
    const loaded=await page.goto(url.href);await ready();
    if(manifest){
      assert.equal(loaded.headers()['content-security-policy'],manifest.csp,'CSP mismatch');
      const sri=await page.locator('script[src$="assets/studio.js"]').getAttribute('integrity');
      assert.equal(sri,manifest.integrity,'script integrity mismatch');report.sri=sri;
    }
    const bytes=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=320;c.height=200;
      const g=c.getContext('2d');
      g.fillStyle='white';g.fillRect(0,0,320,200);g.fillStyle='red';g.fillRect(210,0,110,200);
      return c.toDataURL().split(',')[1];
    });
    const source={name:'sample.png',mimeType:'image/png',buffer:Buffer.from(bytes,'base64')};
    await page.locator('#open input[type=file]').setInputFiles(source);
    await page.waitForFunction(()=>document.getElementById('source').textContent==='sample.png');
    await verifyModules();
    await open();await tab('paint');await shot('paint');
    assert.equal(await count(),1);
    const initial=digest(await $('edSurface').evaluate(c=>c.toDataURL()));
    await tab('layers');await click('edGrid');await click('edAddAdjustment');
    assert.equal(await count(),2);
    const moveSlider=async id=>{
      const r=$(id);
      await r.press('Home');await r.press('PageUp');await r.press('PageUp');
    };
    await moveSlider('ed-brightness');assert.equal(await $('ed-brightness').inputValue(),'50');
    await tab('paint');await moveSlider('edBrush');await click('edTool-mask');await drag(.25,.4);
    await tab('layers');await click('edTool-move');await drag(.5,.5,.595,.59);
    assert.deepEqual([await $('ed-x').inputValue(),await $('ed-y').inputValue()],['32','16']);
    await shot('moved-mask-grid');
    const adjusted=await download('edPNG');
    report.adjusted=await page.evaluate(async text=>{
      const bitmap=await createImageBitmap(new Blob([Uint8Array.from(atob(text),c=>c.charCodeAt(0))],{type:'image/png'}));
      const c=document.createElement('canvas');c.width=bitmap.width;c.height=bitmap.height;
      const g=c.getContext('2d');g.drawImage(bitmap,0,0);bitmap.close();
      return [[80,80],[112,96],[21,40],[251,70]].map(([x,y])=>[...g.getImageData(x,y,1,1).data]);
    },adjusted.buffer.toString('base64'));
    for(const [i,expected] of [[128,128,128,255],[255,255,255,255],[255,255,255,255],[128,0,0,255]].entries()){
      assert(report.adjusted[i].every((v,k)=>Math.abs(v-expected[k])<=1),'mask or adjustment at '+i);
    }
    await click('edGrid');await shot('moved-mask');await click('edDelete');assert.equal(await count(),1);
    await tab('paint');
    const before=digest(await $('edSurface').evaluate(c=>c.toDataURL()));assert.equal(before,initial);
    stage('adjustment layer, grid snapping, moved mask and PNG samples');
    await click('edHighlighter');await drag(.1,.14,.6,.14);assert.equal(await count(),2);
    const stroke=digest(await $('edSurface').evaluate(c=>c.toDataURL()));assert.notEqual(stroke,before);
    await click('edUndo');await page.waitForFunction(()=>document.getElementById('edCount').textContent.startsWith('1 '));assert.equal(digest(await $('edSurface').evaluate(c=>c.toDataURL())),before);
    await click('edRedo');await page.waitForFunction(()=>document.getElementById('edCount').textContent.startsWith('2 '));assert.equal(digest(await $('edSurface').evaluate(c=>c.toDataURL())),stroke);
    await click('edPencil');stage('draw, undo and redo');
    for(const tool of ['line','arrow','rect','ellipse']){
      const n=await count();await click('edTool-'+tool);await drag(.14,.25,.44,.58);assert.equal(await count(),n+1,tool);
    }
    await click('edTool-polygon');await drag(.7,.2);await drag(.9,.2);await drag(.8,.52);await click('edFinishPolygon');
    assert.equal(await count(),7);await status('多邊形');
    await click('edTool-picker');await drag(.85,.85);await status('已取色');
    await click('edTool-cloneSource');await drag(.82,.85);
    assert.equal(await $('edTool-clone').getAttribute('aria-pressed'),'true');
    await drag(.2,.7,.45,.7);assert.equal(await count(),8);
    for(const op of ['eraser','fill','mosaic','blur','mask','reveal']){
      await click('edTool-'+op);await drag(.65,.27,.69,.44);
    }
    stage('shapes, polygon, colour, clone, eraser, bucket, blur, mosaic, masks');
    await tab('layers');await click('edInvert');await click('edClearLayerMask');
    await choose('edAddImage',source);await page.waitForFunction(()=>parseInt(document.getElementById('edCount').textContent)===9);
    await click('edVisible');await click('edVisible');await click('edLock');await click('edLock');
    await click('edDown');await click('edUp');await click('edDuplicate');assert.equal(await count(),10);
    await click('edDelete');assert.equal(await count(),9);await click('edDelete');assert.equal(await count(),8);
    await click('edAddText');await edit(phrase);assert.equal(await count(),9);
    await click('edBold');await click('edItalic');
    await click('edMarkLayer');assert.equal(await marked.count(),1);
    await click(page.locator('#edLayerList [data-layer]').nth(1));await click('edMarkLayer');
    assert.equal(await marked.count(),2);await click('edGroup');
    assert.equal(await marked.count(),0);
    assert.equal(await page.locator('#edLayerList [data-layer]').filter({hasText:'群組'}).count(),2);
    await click(page.locator('#edLayerList [data-layer]').first());
    assert.equal(await $('edEditText').inputValue(),phrase);
    await $('ed-x').fill('30');await $('ed-x').blur();
    await $('ed-rotation').fill('15');await $('ed-rotation').blur();
    await shot('layers');stage('images, reordering, lock, text editing, grouping, transforms');
    const png=await download('edPNG');
    assert.deepEqual([png.buffer.readUInt32BE(16),png.buffer.readUInt32BE(20)],[320,200]);
    report.png=digest(png.buffer);
    await tab('project');
    const plain=await download('edSave');assert.match(plain.name,/\.i4a$/i);
    const record=JSON.parse(plain.buffer.toString());
    assert.equal(record.format,'Image4Agent');
    const layers=record.document.layers,text=layers.at(-1);
    assert.deepEqual(layers.map(l=>l.type),['image','paint','line','arrow','rect','ellipse','polygon','paint','text']);
    assert.equal(layers[6].points.length,3);
    assert(text.group&&text.group===layers.at(-2).group&&text.bold&&text.italic);
    assert.deepEqual([text.text,text.x,text.rotation],[phrase,30,15]);
    await choose('edLoad',plain);await status('已載入');
    assert.equal(await $('edEditText').inputValue(),phrase);
    assert.equal(digest((await download('edPNG')).buffer),report.png,'plain .i4a PNG roundtrip');
    await tab('project');await $('edPassword').fill(password);const encrypted=await download('edSave');
    assert.equal(encrypted.buffer.subarray(0,8).toString(),'I4A1GCM\n');
    assert(!encrypted.buffer.includes(Buffer.from(phrase)));await shot('project');
    await $('edPassword').fill('wrong');await choose('edLoad',encrypted);await status('密碼');
    assert.equal(await count(),9);
    await $('edPassword').fill(password);await choose('edLoad',encrypted);
    await status('已載入');assert.equal(await $('edEditText').inputValue(),phrase);
    assert.equal(digest((await download('edPNG')).buffer),report.png,'PNG roundtrip');
    stage('plain and encrypted .i4a, password rejection, exported PNG equality');

    const edited='草稿・'+width;
    await edit(edited);await tab('project');await click('edAuto');await status('加密草稿已儲存');
    assert((await page.evaluate(()=>draftAccess)).includes('put'));
    await verifyModules(modules.drawing);
    await page.reload();await open();await tab('project');await $('edPassword').fill(password);
    await click('edRecover');await status('已載入');
    assert.equal(await $('edEditText').inputValue(),edited);
    assert.deepEqual(await page.evaluate(()=>draftAccess),['get']);
    stage('encrypted autosave, reload, draft recovery');
    await tab('project');await click('edAuto');await click('edPrivate');
    await page.waitForFunction(()=>location.hash==='#private');
    for(const id of ['edAuto','edRecover','edRemoveDraft','edPrivate'])assert(!(await $(id).isVisible()),id);
    await shot('private');
    for(const pane of ['ocr','repair']){
      await tab(pane);
      assert((await $('edPage-'+pane).locator('a[href]').count())>0,pane+' expects model links');
      assert.equal(await $('edPage-'+pane).locator('a[href]:visible').count(),0,pane+' links exposed');
    }
    await tab('layers');await edit('不留草稿');await page.waitForTimeout(1150);
    assert.deepEqual(await page.evaluate(()=>draftAccess),['get']);
    await click('edApply');await $('edRoot').waitFor({state:'hidden'});
    await open();await tab('layers');assert.equal(await $('edEditText').inputValue(),'不留草稿');
    await tab('project');assert(!(await $('edAuto').isVisible()));
    await verifyModules(modules.drawing,modules.drawing);
    await page.reload();await open();await tab('project');
    assert(!(await $('edRecover').isVisible()));assert.deepEqual(await page.evaluate(()=>draftAccess),[]);
    stage('sensitive mode, pending timer cancelled, model links hidden, apply and reopen');
    await page.goto(url.href);await page.reload();await open();await tab('project');
    await $('edPassword').fill(password);await click('edRecover');await status('已載入');
    assert.equal(await $('edEditText').inputValue(),edited,'protected edit must not overwrite last saved draft');
    await tab('project');await click('edRemoveDraft');await click('ok');await page.getByText('草稿已刪除。',{exact:true}).first().waitFor();
    assert.deepEqual(await page.evaluate(()=>draftAccess),['get','delete']);
    stage('prior draft preserved and user-initiated deletion');
    await verifyModules(...Array(4).fill(modules.drawing));
    assert(offline?!report.network.length:report.network.length>=Object.keys(files).length);
    report.passed=true;
    console.log(label,width,'PASS',report.steps.length,'stages',report.png.slice(0,12));
  }catch(error){
    report.failure=error.message;await shot('failed').catch(()=>{});
    console.error(label,width,'failed after',report.steps.at(-1),await $('edStatus').textContent({timeout:500}).catch(()=>''));
    throw error;
  }finally{
    await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2)+'\n');await context.close();
  }
}

// Full editor flow with real packs and synthetic inputs. No network model download.
import {mobileActions} from './mobile-actions.mjs';
import {assetsFor,modules,watchModules} from './feature-assets.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {createHash} from 'node:crypto';
import {resolve} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {parseArgs} from 'node:util';
import {once} from 'node:events';

const str={type:'string'},flag={type:'boolean'};
const {values:args}=parseArgs({options:{url:str,root:str,width:str,parallel:flag,channel:str,label:str,
 'sri-local':flag,'use-adapter-luid':str,'require-gpu':flag,'pdf-packs':str,'model-packs':str,'device':str}});
const base=fileURLToPath(new URL('../',import.meta.url)),device=args.device||'gpu';
const {packs}=JSON.parse(await readFile(resolve(base,'vendor/image-docs/sources.json'),'utf8'));
const policy=args.root?null:JSON.parse(await readFile(resolve(base,'dist/web.json'),'utf8'));
const views=[[1366,900],[768,1024],[390,844]].filter(([w])=>!args.width||w===+args.width);
assert(views.length&&[args.url,args.root,args['sri-local']].filter(Boolean).length<=1);
assert(!args['use-adapter-luid']||/^\d+,\d+$/.test(args['use-adapter-luid']));
assert(['cpu','gpu','auto'].includes(device));
const launchArgs=args['use-adapter-luid']?['--use-adapter-luid='+args['use-adapter-luid']]:[];
const browser=await chromium.launch({channel:args.channel||'chrome',args:launchArgs,ignoreDefaultArgs:['--allow-file-access-from-files']});
const files=assetsFor(modules.drawing,modules.documents,'vision/ocr-accelerator.js');
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
let server;
try{
  if(args.url){
    const url=new URL(args.url);
    assert(url.protocol==='https:'&&!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname.endsWith('/'));
    await suite(url);
  }else{
    if(!args['sri-local'])await suite(pathToFileURL(resolve(args.root||base,'index.html')));
    if(!args.root){
      server=createServer(async(req,res)=>{
        const name=req.url==='/'?'index.html':req.url.slice(1);
        if(req.method!=='GET'||!Object.hasOwn(files,name))return res.writeHead(404).end();
        try{
          const bytes=await readFile(resolve(base,'dist/web',name));
          assert.equal(hash(bytes),policy.files[name]);
          res.writeHead(200,{'Content-Type':files[name]+'; charset=utf-8','Content-Security-Policy':policy.csp,'Cache-Control':'no-store'}).end(bytes);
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
  const dir=resolve(base,'output/editor-docs',label+'-'+width);
  await mkdir(dir,{recursive:true});
  const report={width,height,touch,offline,device,version:browser.version(),steps:[],errors:[],network:[],hashes:{},passed:false};
  const context=await browser.newContext({offline,viewport:{width,height},isMobile:touch,hasTouch:touch,
    locale:'zh-TW',serviceWorkers:'block',acceptDownloads:true});
  const page=await context.newPage(),verifyModules=watchModules(page,url);
  page.setDefaultTimeout(14000);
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
  await page.addInitScript(()=>{
    window.policyViolations=[];
    document.addEventListener('securitypolicyviolation',e=>policyViolations.push(e.effectiveDirective));
  });
  const $=id=>page.locator('#'+id);
  const click=target=>(typeof target==='string'?$(target):target)[touch?'tap':'click']();
  const note=(name,extra={})=>{report.steps.push({name,...extra});console.log(label,width,name,extra.status||'');assert.deepEqual(report.errors,[])};
  const pick=async(id,value)=>{
    await click(id);
    await click(page.locator('[data-value="'+value+'"]:visible').first());
  };
  const load=async kind=>{
    const id=kind==='translation'?'edTranslationPack':'edOCRPack';
    const path=resolve(kind==='print'?args['model-packs']||resolve(base,'../Model4Agent/dist'):args['pdf-packs']||resolve(base,'../Pdf4Agent/dist'),packs[kind].name);
    const [dialog]=await Promise.all([page.waitForEvent('filechooser'),click(id)]);
    await dialog.setFiles(path);
    assert.match(await $('edStatus').textContent(),/完整的模型 ZIP/);
  };
  const run=async(id,success,abort=false)=>{
    const start=performance.now();
    await click(id);
    if(abort)await click('edAbort');
    await page.waitForFunction(()=>document.querySelector('#edProgress').hidden,null,{timeout:180000});
    const status=await $('edStatus').textContent();
    assert.match(status,success);
    return {status,ms:Math.round(performance.now()-start)};
  };
  const count=async()=>parseInt(await $('edCount').textContent(),10);
  const result=$('edTranscript');
  try{
    const verification=[];
    page.on('response',reply=>{
      const name=reply.url()===url.href?'index.html':Object.keys(files).find(f=>new URL(f,url).href===reply.url());
      if(!name)return;
      verification.push((async()=>{
        const data=offline?await readFile(fileURLToPath(reply.url())):await reply.body();
        report.hashes[name]=hash(data);
      })().catch(()=>report.errors.push('Could not verify '+name)));
    });
    const response=await page.goto(url.href);
    if(!offline){
      assert.equal(response.status(),200);
      assert.equal(await response.headerValue('content-security-policy'),policy.csp);
      assert(policy.csp.includes(policy.ocrIntegrity));
    }
    await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
    const png=await page.evaluate(()=>{
      const c=document.createElement('canvas');c.width=348;c.height=135;
      const g=c.getContext('2d');g.fillStyle='white';g.fillRect(0,0,c.width,c.height);
      g.font='bold 60px sans-serif';g.fillStyle='black';g.fillText('2026',32,84);
      return c.toDataURL().split(',')[1];
    });
    await page.locator('#open input[type=file]').setInputFiles(['synthetic.png','second.png'].map(name=>({
      name,mimeType:'image/png',buffer:Buffer.from(png,'base64')
    })));
    await page.waitForFunction(()=>document.querySelector('#source').textContent==='synthetic.png');
    await verifyModules();
    await mobileActions(page,click).tool('openEditor');await $('edRoot').waitFor();await click('edTab-ocr');await $('edPage-ocr').waitFor();
    const issues=await page.evaluate(()=>['edRoot','edTabs','edInspector','edCommands'].filter(id=>{
      const el=document.getElementById(id);return el.scrollWidth>el.clientWidth+2;
    }));
    assert.deepEqual(issues,[]);
    await pick('edDevice',device);
    await verifyModules(modules.drawing);
    note('layout and device');
    await load('translation');
    const samples={'zh-Hant':'今天的天氣很好。',en:'The weather is nice today.',ja:'今日は天気がいいです。'};
    const tests={'zh-Hant':/天氣|天气/,en:/weather/i,ja:/天気/};
    await result.fill(samples.en);
    await verifyModules(modules.drawing);
    note('abort',await run('edTranslate',/已取消作業/,true));
    assert.equal(await result.inputValue(),samples.en);
    for(const source of Object.keys(samples))for(const target of Object.keys(samples)){
      if(source===target)continue;
      await pick('edFrom',source);await pick('edTo',target);
      await result.fill(Array(6).fill(samples[source]).join('\n'));
      const record=await run('edTranslate',/譯文已更新/);
      const lines=(await result.inputValue()).split('\n');
      assert.equal(lines.length,6);
      for(const line of lines)assert.match(line,tests[target]);
      if(device==='cpu')assert.match(record.status,/CPU/);
      if(args['require-gpu'])assert.match(record.status,/WebGPU/);
      note(source+' → '+target,{...record,line:lines[0]});
    }
    for(const kind of ['print','handwriting','glm']){
      await pick('edOCRMode',kind);
      await load(kind);
      for(const lang of (kind==='print'?['eng','chi_tra','jpn']:[''])){
        if(lang)await pick('edOCRLanguage',lang);
        const record=await run('edRecognize',/已辨識/);
        const text=await result.inputValue();
        assert.match(text.replace(/\s/g,''),/2026/);
        if(kind==='print'||device==='cpu')assert.match(record.status,/CPU/);
        else if(args['require-gpu'])assert.match(record.status,/WebGPU/);
        const marks=page.locator('#edMarks button');assert.equal(await marks.count(),1);
        const point=await marks.first().boundingBox(),surface=await $('edSurface').boundingBox();
        assert(point.width>0&&point.height>0&&point.x>=surface.x-1&&point.y>=surface.y-1&&point.x+point.width<=surface.x+surface.width+1&&point.y+point.height<=surface.y+surface.height+1);
        note(lang?kind+' '+lang:kind,{...record,text});
        if(lang==='eng'){
          const [batch,status]=await Promise.all([page.waitForEvent('download'),run('edBatchOCR',/批次完成 2 張/)]);
          const rows=JSON.parse(await readFile(await batch.path(),'utf8'));
          assert.deepEqual(rows.map(row=>row.name),['synthetic.png','second.png']);
          for(const row of rows)assert.match(row.blocks.map(b=>b.text).join('').replace(/\s/g,''),/2026/);
          note('batch OCR and JSON',status);
        }
      }
    }
    await click(page.locator('#edMarks button').first());
    assert.equal(await result.evaluate(t=>t.value.slice(t.selectionStart,t.selectionEnd)),await result.inputValue());
    const [download]=await Promise.all([page.waitForEvent('download'),click('edExport-json')]);
    const json=JSON.parse(await readFile(await download.path(),'utf8'));
    assert.equal(json.width,348);assert.equal(json.height,135);assert.equal(json.blocks.length,1);
    assert.equal(json.blocks[0].box.length,4);note('locate and export',json.blocks[0]);
    const before=hash(await $('edSurface').evaluate(c=>c.toDataURL()));
    for(const action of ['edTextLayers','edReplace']){
      await result.fill('2047');await click(action);await $('edPage-layers').waitFor();
      assert.equal(await count(),action==='edTextLayers'?2:3);
      await click('edTab-ocr'); // Hide transform outlines before comparing canvas pixels.
      assert.notEqual(hash(await $('edSurface').evaluate(c=>c.toDataURL())),before);
      await click('edUndo');assert.equal(await count(),1);
      assert.equal(hash(await $('edSurface').evaluate(c=>c.toDataURL())),before);
      note(action+' and undo');
    }
    await verifyModules(modules.drawing,modules.documents);
    await Promise.all(verification);
    const expected=Object.keys(files).filter(f=>!f.startsWith('vision/')||args['require-gpu']);
    for(const name of expected){
      assert(report.hashes[name],name);
      if(!offline)assert.equal(report.hashes[name],policy.files[name],name);
    }
    assert.deepEqual(await page.evaluate(()=>policyViolations),[]);
    assert.deepEqual(report.errors,[]);
    if(offline)assert.deepEqual(report.network,[]);
    report.passed=true;
  }catch(e){
    report.errors.push(e.message);
    console.error(label,width,'FAILED',e.message.slice(0,450));
    await page.screenshot({path:resolve(dir,'failure.png')}).catch(()=>{});
    throw e;
  }finally{
    await writeFile(resolve(dir,'report.json'),JSON.stringify(report,null,2));
    await context.close();
  }
}

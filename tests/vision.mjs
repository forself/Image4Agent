import {mobileActions} from './mobile-actions.mjs';
import {assertScriptPolicy,modules,watchModules} from './feature-assets.mjs';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

// --portrait optionally supplies a local 512 × 512 NASA astronaut fixture for
// checking actual head, background and accessory coverage in the two PP masks.
const {values:{root,url,portrait,width:onlyWidth,packages,'objects-only':objectsOnly,'modes-only':modesOnly,'require-gpu':strictGPU,'cpu-device':cpuDevice,photo,'sri-local':rehearsal,'use-adapter-luid':adapter}}=parseArgs({options:{
  root:{type:'string'},url:{type:'string'},portrait:{type:'string'},width:{type:'string'},packages:{type:'string'},
  'use-adapter-luid':{type:'string'},
  'modes-only':{type:'boolean'},'require-gpu':{type:'boolean'},'cpu-device':{type:'boolean'},
  'objects-only':{type:'boolean'},photo:{type:'string'},'sri-local':{type:'boolean'}
}});
assert([root,url,rehearsal].filter(Boolean).length<=1,'Choose only one of --root, --url and --sri-local');
assert(!(modesOnly&&objectsOnly));
assert(!(strictGPU&&cpuDevice));
assert(!adapter||(!cpuDevice&&/^\d+,\d+$/.test(adapter)),'Expected an adapter LUID pair');
assert(!photo||objectsOnly,'--photo requires --objects-only');
const project=fileURLToPath(new URL('../',import.meta.url));
const accelerator='vision/accelerator.js';
const sriOf=async path=>'sha256-'+createHash('sha256').update(await readFile(resolve(project,path))).digest('base64');
const studioIntegrity=await sriOf('assets/studio.js');
const packs=packages?resolve(packages):fileURLToPath(new URL('../../Model4Agent/dist/vision/',import.meta.url));
const names=await readdir(packs);
const policy=rehearsal?JSON.parse(await readFile(resolve(project,'dist/web.json'),'utf8')):null;
const expectedVersion=JSON.parse(await readFile(resolve(project,'package.json'),'utf8')).version;
const server=rehearsal?createServer(async(req,res)=>{
  const type={'/':'text/html','/assets/studio.js':'text/javascript','/assets/studio.css':'text/css',['/'+modules.vision]:'text/javascript',['/'+accelerator]:'text/javascript'}[req.url];
  if(!type||req.method!=='GET')return res.writeHead(404).end();
  try{
    const file=req.url==='/'?'index.html':req.url.slice(1);
    const body=await readFile(resolve(project,'dist/web',file));
    if(file==='index.html')res.setHeader('Content-Security-Policy',policy.csp);
    res.writeHead(200,{'Content-Type':type,'Cache-Control':'no-store'}).end(body);
  }catch{res.writeHead(500).end();}
}):null;
if(server)await new Promise((ok,fail)=>server.once('error',fail).listen(0,'127.0.0.1',ok));
const online=url||rehearsal;
const target=server?new URL('http://127.0.0.1:'+server.address().port+'/'):url?new URL(url):pathToFileURL(resolve(root||project,'index.html'));
if(url){
  assert(!root&&target.protocol==='https:'&&!target.search&&!target.hash&&!target.username&&!target.password);
  assert(target.pathname.endsWith('/')||target.pathname.endsWith('/index.html'));
}
const out=resolve(project,'output/playwright/'+(modesOnly?'modes-':objectsOnly?'objects-':'vision-')+(url?'web':rehearsal?'sri':root?'zip':'file'));
await mkdir(out,{recursive:true});
const browser=await chromium.launch({
  ...(process.env.CHROMIUM_SHELL?{executablePath:process.env.CHROMIUM_SHELL}:{channel:'msedge'}),
  args:cpuDevice?['--disable-gpu']:adapter?['--use-adapter-luid='+adapter]:[]
});
try{
  const views=[[1366,900],[768,1024],[390,844],[320,740],[1440,900]];
  const chosen=onlyWidth?views.filter(([width])=>String(width)===onlyWidth):views.slice(0,3);
  assert(chosen.length,'Unknown viewport width');
  for(const [width,height] of chosen)await exercise(width,height);
}finally{server?.close();await browser.close();}

async function exercise(width,height){
  const touch=width<1000;
  const page=await browser.newPage({viewport:{width,height},offline:!online,isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  const verifyModules=watchModules(page,target);
  let loadedAccelerator=false;
  const acceleratorURL=new URL(accelerator,target).href;
  page.on('request',r=>{if(r.url()===acceleratorURL)loadedAccelerator=true;});
  const errors=[],allowed=[target.href,...['assets/studio.js','assets/studio.css',modules.vision,accelerator].map(p=>new URL(p,target).href)];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  // Chromium reports the native ORT stderr stream as console.error. Record
  // only the two known provider-placement warnings as diagnostics.
  const placementWarnings=new Set();
  page.on('console',m=>{
    if(m.type()!=='error')return;
    const msg=m.text().replace(/\x1b\[[0-9;]*m/g,'').trim();
    const placement=/^(?:\d{4}-\d{2}-\d{2} \d\d:\d\d:\d\d\.\d+ )?\[W:onnxruntime:, session_state\.cc:\d+ VerifyEachNodeIsAssignedToAnEp\] (Some nodes were not assigned to the preferred execution providers which may or may not have an negative impact on performance\. e\.g\. ORT explicitly assigns shape related ops to CPU to improve perf\.|Rerunning with verbose output on a non-minimal build will show node assignments\.)$/;
    const warning=msg.match(placement);
    if(!warning){errors.push(msg);return;}
    if(!placementWarnings.has(warning[1]))console.warn(width,'ORT placement',warning[1]);
    placementWarnings.add(warning[1]);
  });
  await page.context().route(/^https?:/,route=>{
    const req=route.request();
    if(online&&req.method()==='GET'&&!req.redirectedFrom()&&allowed.includes(req.url()))return route.continue();
    errors.push(req.url());return route.abort();
  });
  const shot=name=>page.screenshot({path:resolve(out,width+'-'+name+'.png')});
  const press=el=>el[touch?'tap':'click']();
  const click=id=>press(page.locator('#'+id));
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  const lab=page.locator('#labCanvas');
  const status=()=>page.textContent('#labStatus');
  const upload=async(id,files)=>{
    const [chooser]=await Promise.all([page.waitForEvent('filechooser'),click(id)]);
    await chooser.setFiles(files);
  };
  const mobile=mobileActions(page,click);
  const open=async id=>{
    await mobile.tool(id);
    await page.locator('#labRun:enabled').waitFor();
    await verifyModules(modules.vision);
    await page.waitForFunction(()=>document.querySelector('#labCanvas').width>1);
    await check();
  };
  const exit=async()=>{
    await page.locator('#imageLab').waitFor({state:'hidden'});await ready();
  };
  async function check(){
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],#imageLab,.lab-stage,.vp,#vpBackend,.lab-end')]
      .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth])),[]);
    assert.deepEqual(errors,[]);
  }
  const panel=page.locator('.vp');
  const selected=()=>panel.getAttribute('data-selected-id');
  async function choose(id){
    if(await selected()===id)return;
    await press(page.locator('#vpModel .dropdown__selector'));
    await press(page.locator('#vpModel [data-value="'+id+'"]'));
    assert.equal(await selected(),id);
    await check();
  }
  async function load(kind,id,mode='auto'){
    assert.equal(await panel.getAttribute('data-mode'),mode);
    assert.equal(await page.locator('#vpBackend').getAttribute('data-bricks-mounted'),'Dropdown');
    await choose(id);
    const file=await page.locator('.vp-details p').textContent();
    const archive=names.find(name=>name.endsWith('.zip')&&file.startsWith(name+' ·'));
    assert(archive,'No local ZIP for '+file);
    assert(archive.startsWith('Model4Agent-'+id+'-'));
    const link=page.locator('#vp-download-'+id);
    assert(await link.isVisible());
    assert((await link.getAttribute('href')).endsWith('/'+archive));
    await upload('vpLoad',resolve(packs,archive));
    await page.locator('.vp[aria-busy=false]').waitFor({timeout:120000});
    assert.equal(await page.locator('.vp').getAttribute('data-active'),kind,await page.textContent('#vpStatus'));
    assert.equal(await page.locator('.vp').getAttribute('data-selected'),kind);
    assert.equal(await selected(),id);
    assert.equal(await panel.getAttribute('data-active-id'),id);
    assert.equal(await page.locator('#vpProgress').evaluate(e=>e.value),100);
    assert.match(await page.textContent('#vpStatus'),/已載入/);
    const backend=await panel.getAttribute('data-backend');
    assert(['cpu','webgpu'].includes(backend));
    if(backend==='webgpu')assert(loadedAccelerator);
    if(cpuDevice||mode==='cpu'||mode==='auto'&&id==='modnet')assert.equal(backend,'cpu');
    assert((await page.textContent('#vpBackendStatus')).includes(backend==='webgpu'?'WebGPU':'CPU'));
  }
  async function verifySwitch(from,to){
    await choose(to);
    assert.equal(await lab.getAttribute('data-result'),'false');
    assert(await page.isDisabled('#labApply'));assert(await page.isDisabled('#labAll'));
    assert(await page.locator('#labBrush').isHidden());
    assert(await page.locator('#labCompare').isHidden());
    await click('labRun');
    await page.locator('#labStatus[data-error=true]').waitFor();
    assert(await page.isDisabled('#labApply'));
    await choose(from);
    assert.equal(await panel.getAttribute('data-active-id'),from);
    assert(await page.isDisabled('#labApply'));
  }
  // Compare decoded pixels, including alpha. Hash the complete preview so
  // different denoisers cannot pass by producing the same original image.
  async function sample(id='labCanvas'){
    return page.locator('#'+id).evaluate(async c=>{
      const {width:w,height:h}=c,data=c.getContext('2d').getImageData(0,0,w,h).data;
      const center=4*(Math.floor(h/2)*w+Math.floor(w/2));
      let min=255,max=0;
      for(let i=3;i<data.length;i+=4){min=Math.min(min,data[i]);max=Math.max(max,data[i]);}
      const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',data))).join(',');
      const alpha=new Uint8Array(w*h);
      for(let i=0;i<alpha.length;i++)alpha[i]=data[4*i+3];
      const mask=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',alpha)),x=>x.toString(16).padStart(2,'0')).join('');
      return {size:[w,h],corner:[...data.slice(0,4)],center:[...data.slice(center,center+4)],min,max,hash,mask};
    });
  }
  async function run(w,h){
    await click('labRun');
    await page.locator('#labRun:enabled').waitFor({timeout:120000});
    assert.equal(await lab.getAttribute('data-result'),'true',await status());
    const result=await sample();
    if(await panel.getAttribute('data-active-id')){
      const engine=await page.evaluate(()=>globalThis.Model4AgentVision.backend);
      assert.equal(await panel.getAttribute('data-backend'),engine);
      const mode=await panel.getAttribute('data-mode'),id=await panel.getAttribute('data-active-id');
      if(cpuDevice||mode==='cpu'||mode==='auto'&&id==='modnet')assert.equal(engine,'cpu');
      else if(strictGPU)assert.equal(engine,'webgpu',await panel.getAttribute('data-fallback'));
      assert((await page.textContent('#labHint')).includes(engine==='webgpu'?'WebGPU':'CPU'));
      assert.match(await page.textContent('#vpBackendStatus'),/推論/);
    }
    assert.deepEqual(result.size,[w,h]);
    const visible=await lab.evaluate(c=>{
      const image=c.getBoundingClientRect(),dialog=c.closest('dialog').getBoundingClientRect();
      const actions=document.querySelector('#imageLab .lab-end').getBoundingClientRect();
      const viewport=c.closest('dialog');
      if (viewport.scrollHeight-viewport.clientHeight-viewport.scrollTop>32 && dialog.bottom-actions.bottom>1.5) return false;
      return image.top>=dialog.top-1&&image.bottom<=actions.top+1;
    });
    assert(visible,'result must be visible above the sticky action bar');
    await check();
    return result;
  }
  async function background(n){
    const combo=page.locator('#labBgChoice [role=combobox]');
    await combo.press('Enter');await combo.press('Home');
    for(let i=0;i<n;i++)await combo.press('ArrowDown');
    await combo.press('Enter');
  }
  async function stroke(){
    await lab.evaluate(c=>c.scrollIntoView({block:'center'}));
    const box=await lab.boundingBox();
    const y=box.y+box.height/2,x=box.x+box.width/2;
    if(touch){
      const cdp=await page.context().newCDPSession(page);
      for(const [type,dx] of [['touchStart',-12],['touchMove',0],['touchMove',12],['touchEnd']]){
        await cdp.send('Input.dispatchTouchEvent',{type,touchPoints:dx===undefined?[]:[{x:x+dx,y,id:1}]});
      }
      await cdp.detach();
    }else{
      await page.mouse.move(x-12,y);await page.mouse.down();await page.mouse.move(x+12,y,{steps:4});await page.mouse.up();
    }
    await page.evaluate(()=>new Promise(requestAnimationFrame));
  }
  async function restore(expected){
    await mobile.tool('aiRestore');
    if(await page.locator('#message').isVisible())await click('ok');
    // Ensure the action itself was hidden, not merely its containing sheet.
    await page.waitForFunction(()=>document.querySelector('#aiRestore')?.hidden===true);
    await page.locator('#aiRestore').waitFor({state:'hidden'});await ready();
    assert.equal((await sample('preview')).hash,expected);
  }
  async function pick(index){
    await press(page.locator('.pick').nth(index));await ready();
  }
  async function exerciseModes(input){
    await upload('pickFiles',[input]);await page.locator('.entry .remove').waitFor();await ready();
    const original=await sample('preview');
    await open('openCutout');
    assert.equal(await panel.getAttribute('data-mode'),'auto');
    assert.equal(await selected(),'u2netp');
    let baseline;
    for(const mode of ['cpu','auto','gpu']){
      await press(page.locator('#vpBackend .dropdown__selector'));
      await press(page.locator('#vpBackend [data-value="'+mode+'"]'));
      assert.equal(await panel.getAttribute('data-mode'),mode);
      assert.equal(await panel.getAttribute('data-active-id'),'');
      assert.equal(await lab.getAttribute('data-result'),'false');
      assert(await page.isDisabled('#labApply'));assert(await page.isDisabled('#labAll'));
      assert(await page.locator('#vpBackendStatus').isHidden());
      await load('object','u2netp',mode);
      const result=await run(...original.size);
      const engine=await panel.getAttribute('data-backend'),why=await panel.getAttribute('data-fallback');
      assert(result.min<10&&result.max>240);
      if(mode==='cpu'){
        baseline=result.mask;
        assert(!loadedAccelerator,'CPU-only must not read the WebGPU engine');
        assert.equal(why,'');
      }
      if(engine==='cpu'){
        assert.equal(result.mask,baseline,'CPU retry must reproduce the original mask');
        if(mode!=='cpu')assert(why,'Expected a fallback reason');
      }else{
        assert(loadedAccelerator);assert.equal(why,'');
      }
      console.log(width,target.protocol,mode,engine,why,'preview and mode switch PASS');
    }
    await click('vpUnload');assert.equal(await panel.getAttribute('data-active-id'),'');
    await click('labClose');await exit();await check();
  }
  async function exerciseObjects(input){
    const primary='u2netp',precision='birefnet-lite-512';
    const report={width,height,touch,protocol:target.protocol,browser:browser.version(),version:expectedVersion,runs:[]};
    await upload('pickFiles',[input]);await page.locator('.entry .remove').waitFor();await ready();
    const original=await sample('preview');
    assert(Math.max(...original.size)<=1120,'Use a test photo up to 1120px so preview and export dimensions match');
    for(const id of [primary,precision]){
      await open('openCutout');
      assert.equal(await selected(),primary,'U²-NetP must be the initial object model');
      if(id===precision){
        const old=await run(...original.size);
        assert.equal(old.mask,report.runs[0].mask);
        await verifySwitch(primary,precision);
      }
      const started=Date.now();
      await load('object',id);
      const loaded=Date.now();
      assert.equal(await page.locator('#vpModel').getAttribute('data-bricks-mounted'),'Dropdown');
      assert.equal(await page.locator('#vpLoad').getAttribute('data-bricks-mounted'),'BasicButton');
      assert.equal(await page.locator('.vp a:visible').count(),1);
      const result=await run(...original.size);
      assert(result.min<10&&result.max>240,'invalid object alpha range for '+id);
      assert.notEqual(result.mask,original.mask);
      assert.equal(await page.locator('#vpProgress').evaluate(e=>e.value),100);
      await shot(id);
      const row={id,backend:await panel.getAttribute('data-backend'),fallback:await panel.getAttribute('data-fallback'),size:result.size,mask:result.mask,min:result.min,max:result.max,loadMs:loaded-started,previewMs:Date.now()-loaded};
      report.runs.push(row);
      await click('labApply');await exit();
      assert.equal((await sample('preview')).hash,result.hash,'applied image must match preview');
      const [download]=await Promise.all([page.waitForEvent('download'),click('saveOne')]);
      const png=await readFile(await download.path());
      assert.equal(png.toString('ascii',1,4),'PNG');
      const saved=await page.evaluate(async encoded=>{
        const image=await createImageBitmap(new Blob([Uint8Array.from(atob(encoded),c=>c.charCodeAt(0))]));
        const w=image.width,h=image.height,ctx=new OffscreenCanvas(w,h).getContext('2d');
        ctx.drawImage(image,0,0);image.close();
        const rgba=ctx.getImageData(0,0,w,h).data,alpha=new Uint8Array(w*h);
        for(let i=0;i<alpha.length;i++)alpha[i]=rgba[4*i+3];
        const mask=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',alpha)),x=>x.toString(16).padStart(2,'0')).join('');
        return {size:[w,h],mask};
      },png.toString('base64'));
      assert.deepEqual(saved,{size:result.size,mask:result.mask},'exported PNG alpha must match preview');
      await restore(original.hash);await check();
      console.log(width,id,'real ZIP, preview, apply, PNG alpha, restore PASS',row);
    }
    assert.notEqual(report.runs[0].mask,report.runs[1].mask);
    await open('openCutout');assert.equal(await selected(),precision,'keep selected model on reopen');
    await load('object',primary);
    assert.equal((await run(...original.size)).mask,report.runs[0].mask,'switching back changed U²-NetP output');
    await click('vpUnload');assert.equal(await panel.getAttribute('data-active-id'),'');
    assert(await page.isDisabled('#labApply'));await click('labClose');await exit();await check();
    await writeFile(resolve(out,width+'-objects.json'),JSON.stringify({...report,placementWarnings:[...placementWarnings],errors},null,2)+'\n');
    console.log(width,target.protocol,'object models, switching, unload, privacy PASS');
  }
  try{
    const response=await page.goto(target.href);await ready();
    assert((await page.textContent('footer')).includes('Image4Agent · '+expectedVersion),'Unexpected Image4Agent release');
    await verifyModules();
    assert(!loadedAccelerator,'Keep the accelerator out of startup');
    if(online){
      const sri=await page.locator('script[src="./assets/studio.js"]').getAttribute('integrity');
      assert.equal(sri,studioIntegrity);
      const csp=response.headers()['content-security-policy'];
      assertScriptPolicy(csp);
    }
    await mobile.setting('fmt-png');await ready();
    // Synthetic silhouettes and deterministic grain only. No external images.
    const fixtures=await page.evaluate(()=>[[152,160],[49,43],[16,16]].map(([w,h],i)=>{
      const c=document.createElement('canvas');c.width=w;c.height=h;
      const g=c.getContext('2d'),im=g.createImageData(w,h);
      for(let y=0;y<h;y++)for(let x=0;x<w;x++){
        const dx=x/w-.5,dy=y/h-.38;
        const head=(dx/.19)**2+(dy/.28)**2<1,body=(dx/.31)**2+((dy-.68)/.45)**2<1;
        const eye=Math.abs(Math.abs(dx)-.09)<.03&&Math.abs(dy)<.025;
        const color=body?[35,130,190]:!head?[255,255,255]:dy<-.16||eye?[11,8,2]:[209,140,93];
        const noise=(x*71+y*7+x*y*17)%31;
        im.data.set(i===2?[12,54,210,255]:[...color.map(v=>v+noise),255],4*(y*w+x));
      }
      if(!i)im.data[4*(h/2*w+w/2)+3]=128; // A source pixel must retain its original partial opacity.
      g.putImageData(im,0,0);return c.toDataURL().split(',')[1];
    }));
    const files=fixtures.map((s,i)=>({name:'fixture-'+i+'.png',mimeType:'image/png',buffer:Buffer.from(s,'base64')}));
    if(modesOnly)return await exerciseModes(files[0]);
    if(objectsOnly)return await exerciseObjects(photo?resolve(photo):files[0]);
    await upload('pickFiles',files.slice(0,2));
    await page.waitForFunction(()=>document.querySelectorAll('.pick').length===2);await ready();
    const original=await sample('preview');assert.deepEqual(original.size,[152,160]);
    await pick(1);const second=await sample('preview');await pick(0);
    await open('openCutout');
    await upload('vpLoad',{name:'wrong.zip',mimeType:'application/zip',buffer:Buffer.from('invalid ZIP')});
    await page.locator('#vpStatus[data-error=true]').waitFor();
    assert.equal(await page.locator('.vp').getAttribute('data-active'),'');
    await click('labRun');await page.locator('#labStatus[data-error=true]').waitFor();
    assert(await page.isDisabled('#labApply'));
    await click('lab-key');
    const keyed=await run(152,160);
    assert.equal(keyed.corner[3],0);assert.equal(keyed.center[3],128);
    await page.locator('#labCompare input').press('Home');assert.equal((await sample()).corner[3],255);
    await page.locator('#labCompare input').press('End');assert.equal((await sample()).hash,keyed.hash);
    await click('lab-erase');await page.locator('#lab-erase[aria-pressed=true]').waitFor();
    await stroke();assert.equal((await sample()).center[3],0);
    await click('lab-recover');await page.locator('#lab-recover[aria-pressed=true]').waitFor();
    await stroke();assert.deepEqual((await sample()).center,keyed.center);
    await click('labClear');assert.equal((await sample()).hash,keyed.hash);
    const soft=page.locator('#labSoft input'),edge=page.locator('#labEdge input');
    await soft.press('ArrowRight');assert.notEqual((await sample()).hash,keyed.hash);
    await soft.press('Home');await edge.press('PageUp');assert.notEqual((await sample()).hash,keyed.hash);
    await edge.press('PageDown');assert.equal((await sample()).hash,keyed.hash);
    await background(1);await page.fill('#labColors input[type=text]','#0080ff');
    assert.deepEqual((await sample()).corner,[0,128,255,255]);
    await background(2);assert((await sample()).corner[3]>0);
    await background(3);await upload('labPick',files[2]);
    await page.waitForFunction(()=>document.querySelector('#labCanvas').getContext('2d').getImageData(0,0,1,1).data[2]===210);
    assert.deepEqual((await sample()).corner,[12,54,210,255]);
    await background(0);assert.equal((await sample()).hash,keyed.hash);
    await lab.evaluate(c=>c.scrollIntoView({block:'center'}));
    await check();await shot('brush');await click('labApply');await exit();
    assert.equal((await sample('preview')).hash,keyed.hash);
    const [file]=await Promise.all([page.waitForEvent('download'),click('saveOne')]);
    const bytes=await readFile(await file.path());
    assert.equal(bytes.toString('ascii',1,4),'PNG');
    const corner=await page.evaluate(async b64=>{
      const bmp=await createImageBitmap(new Blob([Uint8Array.from(atob(b64),c=>c.charCodeAt(0))]));
      const ctx=new OffscreenCanvas(1,1).getContext('2d');
      ctx.drawImage(bmp,0,0);bmp.close();return ctx.getImageData(0,0,1,1).data[3];
    },bytes.toString('base64'));
    assert.equal(corner,0);await restore(original.hash);
    await open('openCutout');await click('lab-key');await run(152,160);
    await press(page.locator('#labTrim .checkbox'));await click('labApply');await exit();
    const trimmed=await sample('preview');assert(trimmed.size[0]<152&&trimmed.size[1]<160);
    await restore(original.hash);
    console.log(width,'invalid ZIP, key, compare, erase/recover, background, PNG, restore PASS');

    assert(!loadedAccelerator,'Key-based editing and invalid ZIPs must not load the accelerator');
    const masks=new Set();
    for(const id of ['u2netp','birefnet-lite-512','modnet','ppmatting-v2','ppmatting']){
      if(id==='modnet'&&portrait){
        await upload('pickFiles',resolve(portrait));
        await page.waitForFunction(()=>document.querySelectorAll('.pick').length===3);await ready();
        assert.deepEqual((await sample('preview')).size,[512,512]);
      }
      const kind=['u2netp','birefnet-lite-512'].includes(id)?'object':'portrait',photo=portrait&&kind==='portrait';
      const before=await sample('preview');
      await open('openCutout');await click('vp-'+kind);await load(kind,id);
      if(id==='ppmatting-v2'||id==='u2netp'){
        await run(...before.size);
        await verifySwitch(id,id==='u2netp'?'birefnet-lite-512':'ppmatting');
      }
      const result=await run(...before.size);
      if(await page.isChecked('#labTrim input'))await press(page.locator('#labTrim .checkbox'));
      if(photo||!id.startsWith('ppmatting')){
        assert(result.min<result.max&&result.max>5,'empty '+id+' mask');
        masks.add(result.hash);
      }
      if(photo&&id.startsWith('ppmatting')){
        const roi=await lab.evaluate(c=>{
          const average=(x,y,w,h)=>{
            const d=c.getContext('2d').getImageData(x,y,w,h).data;
            let sum=0;
            for(let i=3;i<d.length;i+=4)sum+=d[i];
            return Math.round(100*sum/(255*w*h));
          };
          return {face:average(195,78,58,72),badge:average(281,346,33,24),helmet:average(345,385,120,105),wall:average(308,24,53,147)};
        });
        assert(roi.face>90&&roi.badge>90&&roi.helmet>85&&roi.wall<10,JSON.stringify(roi));
        console.log(width,id,'alpha %',roi);
      }
      await shot(id);await click('labApply');await exit();
      assert.equal((await sample('preview')).hash,result.hash,id+' applied mask');
      await restore(before.hash);
      console.log(width,id,'mask, commit, restore PASS');
    }
    assert.equal(masks.size,portrait?5:3);
    if(portrait){
      await press(page.locator('.entry .remove').nth(2));await ready();await pick(0);
      assert.equal((await sample('preview')).hash,original.hash);
    }

    const outputs=new Set();
    for(const id of ['waifu2x','swin-photo']){
      await open('openEnhance');await load('enhance',id);await click('lab-twice');
      assert.equal(await page.textContent('#labAmount'),'100%');
      await press(page.locator('#labArea .checkbox'));
      await lab.evaluate(c=>c.scrollIntoView({block:'center'}));
      await lab[touch?'tap':'click']({position:{x:14,y:18}});
      await run(256,256);assert(await page.isDisabled('#labApply'));assert(await page.isDisabled('#labAll'));
      await press(page.locator('#labArea .checkbox'));
      const doubled=await run(304,320);assert.equal(doubled.max,255);assert(doubled.min<255,'source alpha was flattened');
      outputs.add(doubled.hash);
      await click('labAll');await click('ok');await exit();
      assert.equal((await sample('preview')).hash,doubled.hash);await restore(original.hash);
      await pick(1);assert.deepEqual((await sample('preview')).size,[98,86]);await restore(second.hash);
      await open('openEnhance');assert.equal(await selected(),id,'preserve selected model on reopen');
      await click('lab-four');const big=await run(196,172);
      outputs.add(big.hash);
      assert.equal(big.max,255);await shot(id+'-four');
      await click('lab-photos');const photos=await sample('labCanvas');
      assert.equal(await page.textContent('#labAmount'),'65%');
      await click('lab-docs');const docs=await sample('labCanvas');
      assert.equal(await page.textContent('#labAmount'),'35%');
      assert.notEqual(photos.hash,big.hash);assert.notEqual(photos.hash,docs.hash);
      await page.locator('#labStrength input').press('ArrowRight');
      assert.equal(await page.textContent('#labAmount'),'36%');
      assert.equal(await page.locator('#labProfile [aria-pressed=true]').count(),0);
      await click('lab-artwork');assert.equal((await sample('labCanvas')).hash,big.hash);
      assert.equal(await selected(),id,'mixing must not change models');
      if(id==='swin-photo')await verifySwitch(id,'waifu2x');
      await click('lab-denoise');
      const levels=new Set();
      for(const name of ['mild','normal','strong']){
        await click('lab-'+name);
        const clean=await run(49,43);assert.notEqual(clean.hash,second.hash);levels.add(clean.hash);
        outputs.add(clean.hash);
      }
      assert.equal(levels.size,3);await click('labClose');await exit();
      await pick(0);await open('openEnhance');await click('lab-four');await click('labRun');
      await click('labCancel');
      await page.waitForFunction(()=>document.querySelector('#labStatus').textContent.includes('已取消'));
      assert.equal(await panel.getAttribute('data-active-id'),'');
      assert(await page.isDisabled('#labApply'));await click('labClose');await exit();
      assert.equal((await sample('preview')).hash,original.hash);await check();
      console.log(width,target.protocol,id,'partial, 2x batch, 4x, 3 denoise levels, cancel, no extra requests PASS');
    }
    assert.equal(outputs.size,10,'enhancement models must produce distinct results');
    console.log(width,target.protocol,'seven model archives, same-category switches, output and privacy PASS');
  }catch(error){
    await shot('failure');
    console.error(width,errors,await page.locator('#vpStatus,#labStatus,#labHint').allTextContents());
    throw error;
  }finally{await page.close();}
}

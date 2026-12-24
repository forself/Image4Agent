import assert from 'node:assert/strict';
import {mkdir,readFile,readdir} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';

const {values:{root,url}}=parseArgs({options:{root:{type:'string'},url:{type:'string'}}});
const project=fileURLToPath(new URL('../',import.meta.url));
const packs=fileURLToPath(new URL('../../Model4Agent/dist/vision/',import.meta.url));
const names=await readdir(packs);
const target=url?new URL(url):pathToFileURL(resolve(root||project,'index.html'));
if(url){
  assert(!root&&target.protocol==='https:'&&!target.search&&!target.hash&&!target.username&&!target.password);
  assert(target.pathname.endsWith('/')||target.pathname.endsWith('/index.html'));
}
const out=resolve(project,'output/playwright/vision-'+(url?'web':root?'zip':'file'));
await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.CHROMIUM_SHELL?
  {executablePath:process.env.CHROMIUM_SHELL}:{channel:'msedge'});
try{
  for(const [width,height] of [[1440,900],[768,1024],[390,844]])await exercise(width,height);
}finally{await browser.close();}

async function exercise(width,height){
  const touch=width<1000;
  const page=await browser.newPage({viewport:{width,height},offline:!url,isMobile:touch,hasTouch:touch,serviceWorkers:'block'});
  const errors=[],allowed=[target.href,...['assets/studio.js','assets/studio.css'].map(p=>new URL(p,target).href)];
  page.setDefaultTimeout(15000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  await page.route(/^https?:/,route=>{
    const req=route.request();
    if(url&&req.method()==='GET'&&allowed.includes(req.url()))return route.continue();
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
  const open=async id=>{
    await click(id);
    await page.locator('#labRun:enabled').waitFor();
    await page.waitForFunction(()=>document.querySelector('#labCanvas').width>1);
    await check();
  };
  const exit=async()=>{
    await page.locator('#imageLab').waitFor({state:'hidden'});await ready();
  };
  async function check(){
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],#imageLab,.lab-stage')]
      .filter(e=>e.clientWidth&&e.scrollWidth>e.clientWidth+1).map(e=>[e.id||e.className,e.scrollWidth,e.clientWidth])),[]);
    assert.deepEqual(errors,[]);
  }
  async function load(kind){
    const file=await page.locator('.vp-details p').textContent();
    const archive=names.find(name=>name.endsWith('.zip')&&file.startsWith(name+' ·'));
    assert(archive,'No local ZIP for '+file);
    await upload('vpLoad',resolve(packs,archive));
    await page.locator('.vp[aria-busy=false]').waitFor();
    assert.equal(await page.locator('.vp').getAttribute('data-active'),kind,await page.textContent('#vpStatus'));
    assert.equal(await page.locator('.vp').getAttribute('data-selected'),kind);
    assert.equal(await page.locator('#vpProgress').evaluate(e=>e.value),100);
    assert.match(await page.textContent('#vpStatus'),/已載入/);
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
      return {size:[w,h],corner:[...data.slice(0,4)],center:[...data.slice(center,center+4)],min,max,hash};
    });
  }
  async function run(w,h){
    await click('labRun');
    await page.locator('#labRun:enabled').waitFor({timeout:120000});
    assert.equal(await lab.getAttribute('data-result'),'true',await status());
    const result=await sample();
    assert.deepEqual(result.size,[w,h]);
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
    await click('aiRestore');
    if(await page.locator('#message').isVisible())await click('ok');
    await page.locator('#aiRestore').waitFor({state:'hidden'});await ready();
    assert.equal((await sample('preview')).hash,expected);
  }
  async function pick(index){
    await press(page.locator('.pick').nth(index));await ready();
  }
  try{
    await page.goto(target.href);await ready();await click('fmt-png');await ready();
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
    await click('lab-erase');await stroke();assert.equal((await sample()).center[3],0);
    await click('lab-recover');await stroke();assert.deepEqual((await sample()).center,keyed.center);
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

    const masks=new Set();
    for(const kind of ['object','portrait']){
      await open('openCutout');await click('vp-'+kind);await load(kind);
      const result=await run(152,160);
      if(await page.isChecked('#labTrim input'))await press(page.locator('#labTrim .checkbox'));
      assert(result.min<result.max&&result.max>5,'empty '+kind+' mask');masks.add(result.hash);
      await shot(kind);await click('labApply');await exit();
      assert.equal((await sample('preview')).hash,result.hash);
      await restore(original.hash);
    }
    assert.equal(masks.size,2);
    console.log(width,'object + portrait masks, commit, restore PASS');

    await open('openEnhance');await load('enhance');await press(page.locator('#labArea .checkbox'));
    await lab.evaluate(c=>c.scrollIntoView({block:'center'}));
    await lab[touch?'tap':'click']({position:{x:14,y:18}});
    await run(256,256);assert(await page.isDisabled('#labApply'));assert(await page.isDisabled('#labAll'));
    await press(page.locator('#labArea .checkbox'));
    const doubled=await run(304,320);assert.equal(doubled.max,255);
    await click('labAll');await click('ok');await exit();
    assert.equal((await sample('preview')).hash,doubled.hash);await restore(original.hash);
    await pick(1);assert.deepEqual((await sample('preview')).size,[98,86]);await restore(second.hash);
    await open('openEnhance');await click('lab-four');const big=await run(196,172);
    assert.equal(big.max,255);await shot('four');
    await click('lab-photos');const photos=await sample('labCanvas');
    await click('lab-docs');const docs=await sample('labCanvas');
    assert.notEqual(photos.hash,big.hash);assert.notEqual(photos.hash,docs.hash);
    await click('lab-artwork');assert.equal((await sample('labCanvas')).hash,big.hash);
    await click('lab-denoise');
    const levels=new Set();
    for(const name of ['mild','normal','strong']){
      await click('lab-'+name);
      const clean=await run(49,43);assert.notEqual(clean.hash,second.hash);levels.add(clean.hash);
    }
    assert.equal(levels.size,3);await click('labClose');await exit();
    await pick(0);await open('openEnhance');await click('lab-four');await click('labRun');
    await click('labCancel');
    await page.waitForFunction(()=>document.querySelector('#labStatus').textContent.includes('已取消'));
    assert.equal(await page.locator('.vp').getAttribute('data-active'),'');
    assert(await page.isDisabled('#labApply'));await click('labClose');await exit();
    assert.equal((await sample('preview')).hash,original.hash);await check();
    console.log(width,target.protocol,'partial, 2x batch, 4x, 3 denoise levels, cancel, no extra requests PASS');
  }catch(error){
    await shot('failure');
    console.error(width,errors,await page.locator('#vpStatus,#labStatus,#labHint').allTextContents());
    throw error;
  }finally{await page.close();}
}

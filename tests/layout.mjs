import {mobileActions} from './mobile-actions.mjs';
import assert from 'node:assert/strict';
import {mkdir,readFile} from 'node:fs/promises';
import {parseArgs} from 'node:util';
import JSZip from 'jszip';
import {chromium} from 'playwright';

import {pathToFileURL} from 'node:url';
import path from 'node:path';
const {values:{url,root}}=parseArgs({options:{url:{type:'string'},root:{type:'string'}}});
const target=url?new URL(url):root?pathToFileURL(path.resolve(root,'index.html')):new URL('../index.html',import.meta.url);
if(url){
  assert.equal(target.protocol,'https:');
  assert(!target.username&&!target.password&&!target.hash&&!target.search);
  assert(target.pathname.endsWith('/')||target.pathname.endsWith('/index.html'));
}
await mkdir('output/playwright',{recursive:true});
const browser=await chromium.launch(process.env.CHROMIUM_SHELL?
  {executablePath:process.env.CHROMIUM_SHELL}:{channel:'msedge'});
try{
  for(const [width,height] of [[1440,900],[768,1024],[390,844],[320,700]]){
    const touch=width<1000;
    const page=await browser.newPage({viewport:{width,height},offline:!url,isMobile:touch,hasTouch:touch});
    page.setDefaultTimeout(10000);
    const errors=[],allowed=[target.href,...['assets/studio.js','assets/studio.css'].map(p=>new URL(p,target).href)];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.route(/^https?:/,route=>{
      const req=route.request();
      if(url&&req.method()==='GET'&&allowed.includes(req.url()))return route.continue();
      errors.push(req.url());return route.abort();
    });
    const click=id=>page.locator('#'+id)[touch?'tap':'click']();
    const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
    const info=()=>page.textContent('#layoutInfo');
    const close=async()=>{
      await click('layoutClose');await page.locator('#layoutEditor').waitFor({state:'detached'});
    };
    async function check(){
      assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],#layoutEditor')]
        .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>[e.id,e.scrollWidth,e.clientWidth])),[]);
    }
    async function save(id='layoutSave'){
      const [file]=await Promise.all([page.waitForEvent('download'),click(id)]);
      return readFile(await file.path());
    }
    async function pixels(bytes,w,h,points){
      const values=await page.evaluate(async({base64,points})=>{
        const png=Uint8Array.from(atob(base64),c=>c.charCodeAt(0));
        const bitmap=await createImageBitmap(new Blob([png],{type:'image/png'}));
        const {width,height}=bitmap,ctx=new OffscreenCanvas(width,height).getContext('2d');
        ctx.drawImage(bitmap,0,0);bitmap.close();
        return [width,height,...points.map(([x,y])=>[...ctx.getImageData(x,y,1,1).data])];
      },{base64:bytes.toString('base64'),points});
      assert.deepEqual(values,[w,h,...points.map(([, ,color])=>color)]);
    }
    const red=[255,0,0,255],green=[0,255,0,255],blue=[0,0,255,255],black=[0,0,0,255],
      clear=[0,0,0,0],white=[255,255,255,255],yellow=[255,255,0,255];
    await page.goto(target.href);await ready();await check();
    await click('stitch');await page.locator('#message').waitFor();await click('ok');
    await mobileActions(page,click).setting('fmt-png');await ready();
    // No files leave the tab. The first image contains an off-centre white
    // vertical gutter and a transparent horizontal one.
    await page.evaluate(async()=>{
      const dt=new DataTransfer();
      for(const [i,[w,h]] of [[120,80],[30,40],[50,30]].entries()){
        const c=document.createElement('canvas');c.width=w;c.height=h;
        const g=c.getContext('2d');
        if(!i){
          for(const [x,y,color] of [[0,0,'red'],[45,0,'lime'],[0,35,'blue'],[45,35,'yellow']]){
            g.fillStyle=color;g.fillRect(x,y,x?75:35,y?45:25);
          }
          g.fillStyle='white';g.fillRect(35,0,10,25);g.fillRect(35,35,10,45);
        }else{g.fillStyle=i===1?'lime':'blue';g.fillRect(0,0,w,h);}
        dt.items.add(new File([await new Promise(r=>c.toBlob(r))],i+'.png',{type:'image/png'}));
      }
      window.dispatchEvent(new DragEvent('drop',{dataTransfer:dt}));
    });
    await page.waitForFunction(()=>document.querySelectorAll('.pick').length===3);await ready();await check();
    await click('stitch');await page.locator('#layout-gap').waitFor();await check();
    await page.fill('#layout-gap','16384');assert(await page.isDisabled('#layoutSave'));
    await page.fill('#layout-gap','4');
    await pixels(await save(),208,80,[[0,0,red],[121,0,white],[125,21,green],[158,25,blue]]);
    await click('layout-vertical');await click('layout-ink');
    await pixels(await save(),120,158,[[0,83,black],[46,84,green],[35,128,blue]]);
    await click('layout-grid');await click('layout-transparent');await check();
    await page.fill('#layout-columns','0');assert(await page.isDisabled('#layoutSave'));
    await page.fill('#layout-columns','2');
    await pixels(await save(),154,114,[[0,0,red],[121,30,clear],[124,20,green],[35,84,blue],[153,113,clear]]);
    await page.screenshot({path:'output/playwright/layout-grid-'+width+'.png'});await close();

    await click('split');await page.locator('#layoutDetect').waitFor();await check();
    assert(await page.isDisabled('#layoutZip'));
    await click('layoutDetect');assert.match(await info(),/1 \/ 4 片 · 40 × 30/);
    const zip=await JSZip.loadAsync(await save('layoutZip'),{checkCRC32:true});
    assert.equal(Object.keys(zip.files).length,4);
    for(const [i,[w,h,col]] of [[40,30,red],[80,30,green],[40,50,blue],[80,50,yellow]].entries()){
      const png=await zip.file('Image4Agent-00'+(i+1)+'.png').async('nodebuffer');
      await pixels(png,w,h,[[10,10,col],i===0?[39,29,clear]:[6,6,col]]);
    }
    const canvas=page.locator('#layoutPreview');
    const point=async(x,y)=>{
      const box=await canvas.boundingBox();
      return [box.x+x*box.width,box.y+y*box.height];
    };
    const mark=async(x,y)=>{
      const xy=await point(x,y);
      if(touch)await page.touchscreen.tap(...xy);else await page.mouse.click(...xy);
    };
    await click('layout-pick');await mark(.8,.8);
    assert.match(await info(),/4 \/ 4 片 · 80 × 50/);
    await pixels(await save(),80,50,[[0,0,clear],[6,6,yellow]]);
    await canvas.press('ArrowLeft');assert.match(await info(),/3 \/ 4/);
    await click('layoutClear');await click('layout-x');await mark(.25,.5);
    assert.match(await info(),/1 \/ 2 片 · 30 × 80/);
    const [sx,sy]=await point(.25,.5),[tx,ty]=await point(.5,.5);
    if(touch){
      const session=await page.context().newCDPSession(page);
      for(const [type,x,y] of [['touchStart',sx,sy],['touchMove',tx,ty],['touchEnd']]){
        await session.send('Input.dispatchTouchEvent',{type,touchPoints:x?[{x,y,id:1}]:[]});
      }
      await session.detach();
    }else{
      await page.mouse.move(sx,sy);await page.mouse.down();await page.mouse.move(tx,ty);await page.mouse.up();
    }
    await page.waitForFunction(()=>document.querySelector('#layoutInfo').textContent.includes('60 × 80'));
    await canvas.press('ArrowRight');assert.match(await info(),/61 × 80/);
    await click('layout-y');await mark(.7,.5);assert.match(await info(),/61 × 40/);
    await click('layoutRemove');assert.match(await info(),/61 × 80/);
    await click('layout-x');await canvas.press('Delete');assert(await page.isDisabled('#layoutSave'));
    await canvas.press('Enter');assert.match(await info(),/60 × 80/);
    await page.fill('#layout-columns','11');await page.fill('#layout-rows','10');await click('layoutEqual');
    assert.match(await page.textContent('#layoutStatus'),/100/);assert.match(await info(),/60 × 80/);
    await page.fill('#layout-columns','3');await page.fill('#layout-rows','3');await click('layoutEqual');
    assert.match(await info(),/1 \/ 9 片 · 40 × 27/);await check();
    await page.screenshot({path:'output/playwright/layout-split-'+width+'.png'});await close();
    await click('rotate');await ready();await click('split');await click('layoutDetect');
    assert.match(await info(),/1 \/ 4 片 · 50 × 40/);
    await pixels(await save(),50,40,[[5,5,blue]]);
    await page.keyboard.press('Escape');await page.locator('#layoutEditor').waitFor({state:'detached'});
    await page.locator('.pick').nth(1)[touch?'tap':'click']();await ready();
    await click('split');await click('layoutEqual');await click('layoutDetect');
    assert.match(await page.textContent('#layoutStatus'),/未找到/);assert.match(await info(),/15 × 40/);
    await close();assert.deepEqual(errors,[]);
    console.log(width,target.protocol,'stitch, split, PNG pixels, ZIP CRC, drag, keyboard, bounds, reread PASS');
    await page.close();
  }
}finally{await browser.close();}

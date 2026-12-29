import {mobileActions} from './mobile-actions.mjs';
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {pathToFileURL} from 'node:url';
import {mkdir} from 'node:fs/promises';
import {createZip} from '../src/archive.js';

await assert.rejects(createZip([{name:'test.png',blob:new Blob(['a'])}],()=>true),{name:'AbortError'});
await mkdir('output/playwright',{recursive:true});
const browser=await chromium.launch({channel:'msedge'});
try{
  const page=await browser.newPage({isMobile:true,hasTouch:true,viewport:{width:320,height:740},offline:true});
  page.setDefaultTimeout(6000);
  const errors=[],remote=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
  page.on('request',r=>{if(/^https?:/.test(r.url()))remote.push(r.url());});
  const tap=id=>page.locator('#'+id).tap();
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  const px=async k=>Number(await page.inputValue('#pixel-'+k));
  const size=()=>page.locator('#preview').evaluate(el=>[el.width,el.height]);
  const enter=async(id,value)=>{
    await page.fill('#'+id,String(value));await page.press('#'+id,'Enter');
  };
  const layout=async()=>assert.deepEqual(await page.evaluate(()=>[
    document.documentElement.scrollWidth-innerWidth,
    ...[...document.querySelectorAll('dialog[open]')].map(n=>Math.max(0,n.scrollWidth-n.clientWidth))
  ]).then(ns=>ns.filter(Boolean)),[]);
  await page.goto(pathToFileURL('index.html').href);await ready();await layout();
  await page.screenshot({path:'output/playwright/narrow.png',fullPage:true});
  const cdp=await page.context().newCDPSession(page);
  async function drag(sx,sy,tx,ty){
    const box=await page.locator('#selection').boundingBox();
    const touch=(type,x,y)=>cdp.send('Input.dispatchTouchEvent',{type,
      touchPoints:type==='touchEnd'?[]:[{x:box.x+x*box.width,y:box.y+y*box.height,id:1}]});
    await touch('touchStart',sx,sy);
    for(let i=1;i<=5;i++)await touch('touchMove',sx+(tx-sx)*i/5,sy+(ty-sy)*i/5);
    await touch('touchEnd');
    await page.evaluate(()=>new Promise(requestAnimationFrame));
  }
  await tap('crop');await layout();
  await drag(.012,.02,.25,.2);
  const width=await px('w'),height=await px('h');
  assert(Math.abs(width-1080)<14 && Math.abs(height-720)<14,'corner touch drag '+width+'x'+height);
  await drag(.60,.6,.5,.5);
  assert(Math.abs(await px('x')-216)<20 && Math.abs(await px('y')-90)<20);
  await page.screenshot({path:'output/playwright/touch.png'});
  await tap('applyCrop');await ready();assert.deepEqual(await size(),[width,height]);
  await tap('rotate');await ready();assert.deepEqual(await size(),[height,width]);
  await tap('crop');assert.equal(await px('w'),height);assert.equal(await px('h'),width);
  await tap('full');await enter('pixel-w',411);await enter('pixel-h',223);
  await enter('pixel-x',77);await enter('pixel-y',118);
  await page.locator('#selection').press('ArrowRight');
  assert.equal(await px('x'),78);
  await tap('applyCrop');await ready();assert.deepEqual(await size(),[411,223]);
  await tap('crop');assert.equal(await px('x'),78);assert.equal(await px('y'),118);
  await tap('full');await tap('closeCrop');assert.deepEqual(await size(),[411,223]);
  await tap('revert');await ready();assert.deepEqual(await size(),[1440,900]);
  async function insert(type,count=1){
    await page.evaluate(async({type,count})=>{
      const board=document.createElement('canvas');
      board.width=180;board.height=110;
      const file=await new Promise(r=>board.toBlob(r));
      const dt=new DataTransfer();
      for(let i=0;i<count;i++)dt.items.add(new File([file],type+'-圖片長檔名'.repeat(16)+'.png',{type:'image/png'}));
      window.dispatchEvent(type==='paste'?new ClipboardEvent('paste',{clipboardData:dt}):new DragEvent('drop',{dataTransfer:dt}));
    },{type,count});
  }
  await insert('paste');await page.waitForFunction(()=>document.querySelector('#source').textContent.startsWith('paste'));
  await ready();assert.deepEqual(await size(),[180,110]);
  await insert('drop');await page.waitForFunction(()=>document.querySelectorAll('.pick').length===2);await ready();await layout();
  await page.setViewportSize({width:740,height:320});
  // Observe the landscape layout before flipping back. innerWidth can change
  // before the browser delivers a resize observation for the thumbnail strip.
  await page.waitForFunction(()=>innerWidth===740&&document.querySelector('#queue').clientWidth>320&&
    document.querySelector('.pick[aria-pressed=true]').getBoundingClientRect().right<=740);
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
  await page.setViewportSize({width:320,height:740});
  await page.waitForFunction(()=>innerWidth===320);
  await page.waitForFunction(()=>document.querySelector('.pick[aria-pressed=true]').getBoundingClientRect().right<=320);
  await page.screenshot({path:'output/playwright/long-names.png'});
  const layoutMetrics=await page.evaluate(()=>Object.fromEntries(['#queue','.pick[aria-pressed=true]','#board','#preview','#source','#dimensions','#view','#saveOne'].map(sel=>{
    const el=document.querySelector(sel),r=el.getBoundingClientRect();
    return [sel,[r.left,r.right,r.width,r.height,el.scrollLeft,el.scrollWidth]];
  })));
  for(const [selector,[left,right,w,h]] of Object.entries(layoutMetrics)){
    assert(left>=0&&right<=320&&w>0&&h>0,selector+' clipped '+JSON.stringify(layoutMetrics));
  }
  const mobile=mobileActions(page,tap);
  await mobile.openSettings();
  const mode=async index=>{
    const combo=page.locator('#mode [role=combobox]');
    await combo.press('Enter');await combo.press('Home');
    for(let i=0;i<index;i++)await combo.press('ArrowDown');
    await combo.press('Enter');await ready();
  };
  await mode(3);await page.fill('#width input','90');await page.fill('#height input','90');await ready();
  assert.deepEqual(await size(),[90,55]);
  await mode(4);await ready();assert.deepEqual(await size(),[90,90]);
  for(const draft of ['', '321abc', '-1', '333.3', '16385']){
    await page.fill('#height input',draft);
    await page.press('#height input','Enter');
    await page.press('#height input','ArrowUp');
    await page.press('#height input','Tab');
    await page.waitForFunction(()=>document.documentElement.dataset.ready==='error');
    assert.equal(await page.inputValue('#height input'),draft);
    assert(await page.isDisabled('#saveAll'));assert(await page.isDisabled('#saveOne'));
  }
  await page.fill('#height input','120');await ready();assert.deepEqual(await size(),[90,120]);
  await page.press('#height input','ArrowDown');await ready();assert.deepEqual(await size(),[90,119]);
  await page.fill('#width input','73');await page.press('#width input','ArrowUp');await ready();
  assert.deepEqual(await size(),[74,119]);
  await tap('resetSettings');await ready();assert.deepEqual(await size(),[180,110]);
  await mobile.closeSettings();
  await insert('drop',80);
  await page.evaluate(()=>document.querySelector('#abort').click());
  await page.locator('#task').waitFor({state:'hidden'});
  assert.equal(await page.locator('.pick').count(),2);
  assert.deepEqual(errors,[]);assert.deepEqual(remote,[]);
  console.log('Edge 320px offline: touch drag, move, exact crop, rotation, keyboard, paste, drop, long names, resize modes, validation, cancel PASS');
}finally{await browser.close();}

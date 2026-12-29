// Delay script execution until the empty shell has actually been painted.
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {pathToFileURL} from 'node:url';
const {values}=parseArgs({options:{root:{type:'string',default:'.'},channel:{type:'string',default:'chrome'}}});
const entry=pathToFileURL(resolve(values.root,'index.html')).href;
const sizes=[[320,568],[360,720],[390,844],[430,932],[568,320],[571,340],[600,390],
  [670,375],[720,360],[740,320],[768,1024],[820,1180],[852,393],[900,960],
  [901,800],[960,500],[961,501],[1024,768],[1366,768],[1440,900]];
const browser=await chromium.launch({channel:values.channel});
const results=[];
async function check([width,height]){
  const ctx=await browser.newContext({viewport:{width,height},offline:true,hasTouch:width<=960,isMobile:width<=960});
  try{
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('request',r=>{if(!r.url().startsWith('file:'))errors.push(r.url());});
    await page.addInitScript(()=>{
      window.shifts=[];
      new PerformanceObserver(list=>{
        for(const e of list.getEntries())window.shifts.push({cls:e.value,nodes:e.sources.map(s=>s.node?.id||s.node?.nodeName)});
      }).observe({type:'layout-shift',buffered:true});
    });
    // Hold only the script. Keep the real HTML, external stylesheet, font and JS.
    let release;
    const hold=new Promise(done=>{release=done});
    await page.route('**/assets/studio.js',async route=>{await hold;await route.continue()});
    await page.goto(entry,{waitUntil:'commit'});
    const frame=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(()=>r()))));
    await page.locator('#board').waitFor();
    await frame();
    assert.equal(await page.locator('#pickFiles').count(),0);
    release();
    await page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
    await page.evaluate(()=>document.fonts.ready);
    await frame();
    const data=await page.evaluate(()=>{
      const small=[...document.querySelectorAll('header button,main button')].filter(el=>{
        const {width:w,height:h}=el.getBoundingClientRect();
        return w&&h&&(h<44||w<44);
      }).map(el=>el.id);
      return {shifts:window.shifts,small,overflow:document.documentElement.scrollWidth-innerWidth};
    });
    results.push({width,height,...data,errors});
    if(data.shifts.length||data.small.length||data.overflow||errors.length)console.log(width,height,JSON.stringify(data),errors);
  }finally{await ctx.close()}
}
try{
  for(let i=0;i<sizes.length;i+=4)await Promise.all(sizes.slice(i,i+4).map(check));
}finally{await browser.close()}
await fs.mkdir('output',{recursive:true});
await fs.writeFile('output/startup-'+values.channel+'.json',JSON.stringify(results,null,2));
for(const x of results){
  assert.deepEqual(x.shifts,[],String(x.width));
  assert.deepEqual(x.errors,[]);
  assert.deepEqual(x.small,[],String(x.width));
  assert.equal(x.overflow,0);
}
console.log(values.channel,results.length,'delayed starts PASS');

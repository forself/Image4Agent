import {mobileActions} from './mobile-actions.mjs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {chromium} from 'playwright';
import JSZip from 'jszip';

const {values:{url,root}}=parseArgs({options:{url:{type:'string'},root:{type:'string'}}});
assert(!(url&&root),'Use --url or --root');
const target=url||pathToFileURL(resolve(root||'.','index.html')).href;
const channel=process.env.BROWSER_CHANNEL||'chrome';
const browser=await chromium.launch({channel});
async function exercise([width,height]){
  const touch=width<=900;
  const page=await browser.newPage({offline:target.startsWith('file:'),viewport:{width,height},isMobile:touch,hasTouch:touch});
  page.setDefaultTimeout(15000);
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url())&&new URL(r.url()).origin!==new URL(target).origin)errors.push(r.url());});
  const click=id=>touch?page.locator('#'+id).tap():page.locator('#'+id).click();
  const mobile=mobileActions(page,click);
  const fill=(id,value)=>page.fill('#adjust-'+id,String(value));
  const ready=()=>page.waitForFunction(()=>document.documentElement.dataset.ready==='true');
  async function apply(){
    await click('adjustApply');await page.locator('#adjustPanel').waitFor({state:'hidden'});await ready();
  }
  async function download(id='saveOne'){
    const pending=page.waitForEvent('download');await click(id);
    const file=await pending,stream=await file.createReadStream(),parts=[];
    for await(const part of stream)parts.push(part);
    return {name:file.suggestedFilename(),data:Buffer.concat(parts)};
  }
  const sample=(x,y)=>page.locator('#preview').evaluate((c,[x,y])=>[...c.getContext('2d').getImageData(x,y,1,1).data],[x,y]);
  const fits=async()=>{
    assert.deepEqual(await page.evaluate(()=>[document.documentElement,...document.querySelectorAll('dialog[open],.adjust-fields')]
      .filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className)),[]);
  };
  await page.goto(target);await ready();
  const files=await page.evaluate(()=>{
    const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d');
    canvas.width=240;canvas.height=160;
    ['red','lime','blue','black'].forEach((colour,i)=>{
      ctx.fillStyle=colour;ctx.fillRect(i%2*120,Math.floor(i/2)*80,120,80);
    });
    ctx.fillStyle='gray';ctx.fillRect(35,30,20,20);
    const colour=canvas.toDataURL(),jpeg=canvas.toDataURL('image/jpeg',.95);
    canvas.width=canvas.height=32;ctx.fillStyle='white';ctx.fillRect(0,0,32,32);
    const logo=canvas.toDataURL();
    canvas.width=canvas.height=320;
    const pixels=ctx.createImageData(320,320);let seed=123;
    for(let i=0;i<pixels.data.length;i++){
      seed=Math.imul(1664525,seed)+1013904223|0;
      pixels.data[i]=i%4===3?255:seed>>>24;
    }
    ctx.putImageData(pixels,0,0);
    return {colour,jpeg,logo,noise:canvas.toDataURL()};
  });
  const bytes=k=>Buffer.from(files[k].split(',')[1],'base64');
  const file=(name,buffer,mimeType='image/png')=>({name,buffer,mimeType});
  const jpeg=bytes('jpeg');
  // JPEG APP1 containing a standard, little-endian TIFF Make tag.
  const tag=Buffer.from([255,225,0,42,69,120,105,102,0,0,73,73,42,0,8,0,0,0,1,0,
    15,1,2,0,8,0,0,0,26,0,0,0,0,0,0,0,...Buffer.from('TESTCAM\0')]);
  const tagged=Buffer.concat([jpeg.subarray(0,2),tag,jpeg.subarray(2)]);
  const add=async(list,expected)=>{
    await page.locator('#open input[type=file]').setInputFiles(list);
    await page.waitForFunction(expected=>document.getElementById('source').textContent===expected,expected);await ready();
  };
  await add([file('sample.jpg',tagged,'image/jpeg')],'sample.jpg');
  await mobile.tool('adjustOutput');await click('adjust-meta');
  await page.getByText('TESTCAM',{exact:true}).waitFor();await apply();
  const clean=await download();
  assert(!clean.data.includes('TESTCAM')&&!clean.data.includes('Exif\0\0'));
  await add([file('四角.png',bytes('colour'))],'四角.png');
  await mobile.setting('fmt-png');await ready();
  await mobile.tool('adjustVisual');await fits();
  await fill('exposure',-1);await ready();assert.deepEqual(await sample(45,40),[92,92,92,255]);
  await fill('exposure',1);await ready();assert.deepEqual(await sample(45,40),[176,176,176,255]);
  await fill('exposure',0);await fill('temperature',100);await ready();
  const warm=await sample(45,40);assert(warm[0]>128&&warm[1]===128&&warm[2]<128);
  await fill('temperature',-100);await ready();
  assert.deepEqual(await sample(45,40),[warm[2],128,warm[0],255]);
  await click('adjustReset');await ready();assert.deepEqual(await sample(45,40),[128,128,128,255]);
  await click('adjust-horizontal');await ready();
  assert.deepEqual(await sample(15,10),[0,255,0,255]);
  await click('adjust-vertical');await ready();assert.deepEqual(await sample(15,10),[0,0,0,255]);
  await fill('saturation',0);await ready();
  assert.deepEqual(await sample(210,140),[54,54,54,255]);
  await fill('brightness',50);await ready();assert.deepEqual(await sample(210,140),[27,27,27,255]);
  await fill('contrast',0);await ready();assert.deepEqual(await sample(210,140),[128,128,128,255]);
  await click('adjustCancel');await page.locator('#adjustPanel').waitFor({state:'hidden'});await ready();
  assert.deepEqual(await sample(15,10),[255,0,0,255]);
  await mobile.tool('adjustVisual');await click('adjust-mark');await click('adjust-mark-text');
  assert(await page.isDisabled('#adjustApply'));
  await fill('water','Image');await fill('alpha',100);await ready();
  assert(await page.locator('#preview').evaluate(c=>c.getContext('2d').getImageData(160,115,80,45).data.some((v,i)=>i%4===0&&v>100)));
  await click('adjust-mark-image');
  await page.locator('#adjust-file').setInputFiles(file('logo.png',bytes('logo')));
  await page.getByText('logo.png',{exact:true}).waitFor();await ready();
  assert.deepEqual(await sample(200,120),[255,255,255,255]);
  await click('adjust-place-tl');await fill('alpha',50);await ready();
  assert.deepEqual(await sample(200,120),[0,0,0,255]);
  const blended=await sample(30,30);assert(blended[0]===255&&Math.abs(blended[1]-128)<=1);
  await click('adjust-place-repeat');await fill('alpha',100);await ready();
  assert.deepEqual(await sample(60,80),[255,255,255,255]);assert.deepEqual(await sample(180,80),[255,255,255,255]);
  await apply();
  await mobile.tool('adjustOutput');await click('adjust-capped');
  assert(await page.isDisabled('#adjustApply'));assert.match(await page.innerText('#adjustProblem'),/PNG/);
  await click('adjustReset');await apply();await mobile.setting('resetSettings');await ready();
  await add([file('noise.png',bytes('noise'))],'noise.png');
  for(const fmt of ['jpeg','webp']){
    await mobile.setting('fmt-'+fmt);await ready();
    assert((await download()).data.length>24*1024);
    await mobile.tool('adjustOutput');await click('adjust-capped');await fill('limit',1);
    await page.waitForFunction(()=>document.documentElement.dataset.ready==='error');
    assert.match(await page.innerText('#problem'),/1 KiB/);
    assert(await page.isDisabled('#saveAll')&&await page.isDisabled('#saveOne'));
    await fill('limit',24);await ready();await apply();
    const result=await download();
    assert(result.data.length<=24*1024&&result.data.length>1024);
    assert.equal(result.data.toString('hex',0,2),fmt==='jpeg'?'ffd8':'5249');
    await mobile.setting('resetSettings');await ready();
  }
  await mobile.tool('adjustOutput');await click('adjust-rename');await click('adjust-named');
  await fill('pattern','../{n}');assert(await page.isDisabled('#adjustApply'));
  await fill('pattern','{date}-{n}');
  await fill('pattern','旅程-{n}-{name}');await fill('digits',4);await fill('start',7);await apply();
  assert.equal((await download()).name,'旅程-0009-noise.jpg');
  const zip=await JSZip.loadAsync((await download('saveAll')).data,{checkCRC32:true});
  assert.deepEqual(Object.keys(zip.files),['旅程-0007-sample.jpg','旅程-0008-四角.jpg','旅程-0009-noise.jpg']);
  assert(!(await zip.files['旅程-0007-sample.jpg'].async('nodebuffer')).includes('TESTCAM'));
  await mobile.tool('adjustVisual');
  for(const tab of ['tone','mark','size','rename','meta']){
    await click('adjust-'+tab);
    if(tab==='mark'){await click('adjust-mark-text');await fill('water','繁中漢字');await ready();}
    await fits();
  }
  await page.keyboard.press('Escape');await page.locator('#adjustPanel').waitFor({state:'hidden'});await ready();
  assert.deepEqual(errors,[]);
  await page.close();
  console.log('Adjust OK',channel,target.startsWith('file:')?'offline':'online',width+'x'+height,'EXIF, flips, colour, exposure, warmth, stamps, size limits, names, ZIP');
}
try{
  await Promise.all([[1366,900],[768,1024],[320,740],[740,320]].map(exercise));
}finally{await browser.close();}

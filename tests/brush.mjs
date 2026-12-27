// Exercise the real document renderer using pressure, pointer and touch events.
// All test pixels are generated locally, with the browser offline.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const bundle=await build({entryPoints:['src/layers.js'],bundle:true,write:false,
  globalName:'Engine',format:'iife',target:'es2022'});
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
try{
 for(const [w,h] of [[1440,900],[768,1024],[390,844]])await test(w,h);
}finally{await browser.close()}

async function test(width,height){
 const touch=width<1000;
 const page=await browser.newPage({offline:true,hasTouch:touch,isMobile:touch,viewport:{width,height}});
 const session=await page.context().newCDPSession(page);
 const errors=[];
 page.on('request',r=>errors.push(r.url()));page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<meta name="viewport" content="width=device-width"><canvas></canvas>');
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 await page.evaluate(()=>{
   const board=document.querySelector('canvas');
   board.style.cssText='width:256px;height:192px;touch-action:none;--cl-teal-800:teal;--cl-paper:white';
   const e=Engine.createLayers(board);
   const a=(x,y,c=e.flatten())=>c.getContext('2d').getImageData(x,y,1,1).data[3];
   const alpha=(x,y,w,h,c=e.flatten())=>Array.from(c.getContext('2d').getImageData(x,y,w,h).data.filter((_,i)=>i%4===3));
   let n=0;
   const ok=(truth,msg)=>{if(!truth)throw Error(msg);n++};
   const eq=(l,r)=>ok(JSON.stringify(l)===JSON.stringify(r),JSON.stringify([l,r]));
   function fixture(){
     const c=Object.assign(document.createElement('canvas'),{width:128,height:96});
     const g=c.getContext('2d');
     g.fillStyle='#000000';g.fillRect(0,0,128,96);
     g.fillStyle='#222222';g.fillRect(0,0,52,96);g.fillRect(92,0,36,96);
     g.fillStyle='#222228';g.fillRect(24,0,6,96);
     return c;
   }
   Object.assign(window,{e,board,eq,ok,a,alpha,fixture,n:()=>n});
   e.blank(128,96);e.setTool('brush');
 });
 const box=await page.locator('canvas').boundingBox();
 const path=async(points,cancel=false)=>{
   let last;
   for(const [i,[x,y]] of points.entries()){
     last={x:box.x+2*x,y:box.y+2*y};
     if(touch)await session.send('Input.dispatchTouchEvent',{type:i?'touchMove':'touchStart',touchPoints:[{...last,id:1}]});
     else{await page.mouse.move(last.x,last.y);if(!i)await page.mouse.down()}
   }
   if(touch)await session.send('Input.dispatchTouchEvent',{type:cancel?'touchCancel':'touchEnd',touchPoints:[]});
   else{if(cancel)await page.evaluate(()=>e.cancel());await page.mouse.up()}
   assert.deepEqual(errors,[]);
 };
 const tool=name=>page.evaluate(k=>e.setTool(k),name);
 const patterns=[];
 for(const name of ['round','watercolor','oil','spray','chalk']){
   await page.evaluate(brushKind=>{
     e.blank(128,96);e.configure({size:22,opacity:.72,color:'#1188cc',brushKind,smoothing:0});
   },name);
   await path([[20,46],[50,46],[108,46]]);
   patterns.push(await page.evaluate(async name=>{
     const image=e.flatten(),b=alpha(15,32,94,28,image),stamp=image.toDataURL();
     ok(b.filter(Boolean).length>230,'empty '+name);
     ok(Math.max(...b)<=185,'opacity applied twice');
     eq(a(90,24,image),0);eq(a(22,70,image),0);
     ok(new Set(b).size>(name==='round'?2:20),'missing brush texture '+name);
     eq(board.toDataURL(),stamp);
     e.undo();eq(alpha(15,34,94,24).some(Boolean),false);
     e.redo();eq(e.flatten().toDataURL(),stamp);
     const project=e.serialize();await e.restore(project);
     eq(e.flatten().toDataURL(),stamp);
     return stamp;
   },name));
 }
 assert.equal(new Set(patterns).size,5);
 await page.evaluate(()=>{e.blank(128,96);e.configure({size:4,opacity:1,brushKind:'round',smoothing:100})});
 const zig=[[12,50],[16,47],[20,53],[24,47],[28,53],[32,47],[36,53],[40,47],[44,53],[48,47],[90,50]];
 await path(zig);
 const smoothed=await page.evaluate(()=>{
   ok(a(90,50)>220,'smoothed stroke must reach endpoint');
   const out=alpha(15,44,34,3).filter(Boolean).length;e.undo();e.configure({smoothing:0});return out;
 });
 await path(zig);
 assert(smoothed<await page.evaluate(()=>alpha(15,44,34,3).filter(Boolean).length));
 await page.evaluate(()=>{e.reset(fixture());e.configure({size:28,tolerance:0});e.setTool('wand')});
 await path([[10,22]]);
 await page.evaluate(()=>{
   eq([e.selection.x,e.selection.width],[0,24]);
   e.configure({tolerance:8});
 });
 await path([[10,22]]);
 await page.evaluate(()=>{
   eq([e.selection.x,e.selection.width],[0,52]);
   eq(e.selection.mask[30*128+99],0);
   e.featherSelection(8);
   const v=e.selection.mask;
   eq(v[30*128+40],255);eq(v[30*128+65],0);
   ok(v[30*128+51]>128&&v[30*128+52]<128&&v[30*128+52]>0,'feather boundary');
   e.featherSelection(8);eq(e.selection.mask[30*128+51],v[30*128+51]);
   e.invertSelection();eq(e.selection.mask[30*128+51]+v[30*128+51],255);
   e.invertSelection();e.setTool('eraser');
 });
 await path([[18,32],[30,32],[60,32],[115,32]]);
 await page.evaluate(()=>{
   eq(a(34,32),0);ok(a(51,32)>0&&a(51,32)<150,'feathered eraser');
   eq(a(88,32),255);e.undo();eq(a(34,32),255);
   e.featherSelection(0);eq(e.selection.width,52);
   e.blank(128,96);e.setTool('lasso');
 });
 const tri=[[12,12],[110,12],[12,80],[12,12]];
 await path(tri);
 await page.evaluate(()=>{
   eq(e.selection.mask[30*128+22],255);
   eq(e.selection.mask[64*128+92],0);
   ok(board.toDataURL()!==e.flatten().toDataURL(),'selection guide');
   e.setTool('brush');e.configure({size:30,opacity:.5});
 });
 await path([[9,38],[42,38],[28,38],[108,38]]);
 await page.evaluate(()=>{
   ok(Math.abs(a(30,38)-128)<=1,'opacity remains constant across flushes');
   eq(a(95,38),0);eq(a(6,38),0);
   e.undo();e.invertSelection();e.setTool('fill');e.configure({opacity:1});
 });
 await path([[102,44]]);
 await page.evaluate(()=>{
   eq(a(90,55),255);eq(a(22,30),0);e.undo();e.setTool('select');
 });
 await path([[48,0],[80,96]]);
 await page.evaluate(()=>{e.invertSelection();e.setTool('fill')});
 await path([[101,33]]);
 await page.evaluate(()=>{
   eq(a(100,33),255);eq(a(26,33),0);eq(a(60,33),0);
   e.undo();e.setTool('lasso');window.prior=e.selection;
 });
 await path(tri,true);
 await page.evaluate(()=>{
   ok(e.selection===prior,'cancel restores prior selection');
   e.clearSelection();eq(e.selection,null);
   e.reset(fixture());e.setTool('lasso');
 });
 await path(tri);
 await page.evaluate(()=>{e.update({flipX:true});e.setTool('mask')});
 await path([[8,41],[102,41]]);
 await page.evaluate(()=>{
   eq(a(30,41),0);eq(a(102,41),255);e.setTool('reveal');
 });
 await path([[8,41],[102,41]]);
 await page.evaluate(()=>{eq(a(30,41),255);e.clearSelection()});
 if(!touch){
  for(const brushKind of ['watercolor','oil','spray','chalk']){
   await page.evaluate(brushKind=>{e.blank(128,96);e.setTool('brush');e.configure({brushKind,size:30,pressure:true})},brushKind);
   for(const [x,force] of [[28,.25],[75,1]]){
    const pt={pointerType:'pen',x:box.x+2*x,y:box.y+76,button:'left',clickCount:1};
    await session.send('Input.dispatchMouseEvent',{...pt,type:'mousePressed',buttons:1,force});
    await session.send('Input.dispatchMouseEvent',{...pt,type:'mouseReleased',buttons:0});
   }
   await page.evaluate(()=>ok(alpha(50,15,50,50).filter(Boolean).length>alpha(3,15,50,50).filter(Boolean).length*2,'pressure controls radius'));
  }
 }
 assert.deepEqual(errors,[]);
 console.log(width,touch?'touch':'pen + mouse',await page.evaluate(()=>n()),'checks PASS');
 await page.close();
}

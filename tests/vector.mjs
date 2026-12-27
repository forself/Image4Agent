// Independent offline path geometry, pen event, SVG round-trip and rejection checks.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const js=(await build({stdin:{contents:"export * from './src/layers.js';export * from './src/vector.js';export {parsePath} from './src/vector-parse.js';",resolveDir:process.cwd()},
 bundle:true,write:false,format:'iife',globalName:'Vector',target:'es2022'})).outputFiles[0].text;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
try{
 for(const [width,height] of [[1440,900],[768,1024],[390,844]]){
  const touch=width<1000;
  const page=await browser.newPage({offline:true,viewport:{width,height},hasTouch:touch,isMobile:touch});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>requests.push(r.url()));
  await page.setContent('<meta name="viewport" content="width=device-width"><canvas style="width:320px;height:200px;touch-action:none;--cl-paper:white;--cl-teal-800:teal"></canvas>');
  await page.addScriptTag({content:js});
  await page.evaluate(()=>{
   let count=0,pen;
   const c=document.querySelector('canvas');
   const e=Vector.createLayers(c,{onGuides:g=>pen?.draw(g),onChange:(e,r)=>{if(r==='tool')pen.reset()}});
   const yes=(a,msg)=>{if(!a)throw Error(msg);count++};
   const status=[];
   pen=Vector.createPen(e,c,t=>status.push(t));
   Object.assign(window,{c,e,yes,pen,status,count:()=>count});
   e.blank(320,200);e.configure({color:'#ff0000',size:8,opacity:1});e.setTool('pen');
  });
  const box=await page.locator('canvas').boundingBox();
  const session=await page.context().newCDPSession(page);
  async function drag(x,y,u=x,v=y,cancel=false){
   if(touch){
    const event=(type,...pts)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:pts.map(([x,y])=>({x:box.x+x,y:box.y+y,id:1}))});
    await event('touchStart',[x,y]);
    if(x!==u||y!==v)await event('touchMove',[u,v]);
    await event(cancel?'touchCancel':'touchEnd');
   }else{
    await page.mouse.move(box.x+x,box.y+y);await page.mouse.down();
    if(x!==u||y!==v)await page.mouse.move(box.x+u,box.y+v,{steps:3});
    if(cancel)await page.evaluate(()=>pen.cancel());
    await page.mouse.up();
   }
  }
  await drag(20,90);await drag(100,90,105,40);await drag(185,90);await drag(260,90,288,50,true);
  await page.evaluate(()=>{
   yes(pen.finish(false),'pen finish');yes(e.tool==='node','select node');
   yes(e.active.type==='path'&&e.active.nodes.length===3,'drag cancel');
   const p=e.active.nodes[1];yes(p[3]>p[1]&&p[5]<p[1],'handle directions');
   window.pic=e.flatten().toDataURL();yes(pic!==c.toDataURL(),'guides separate');
  });
  await drag(100,90,100,112);
  await page.evaluate(()=>{
   yes(pic!==e.flatten().toDataURL(),'node edit');
   e.undo();yes(pic===e.flatten().toDataURL(),'undo edit');e.redo();
   window.now=e.flatten().toDataURL();
  });
  await drag(105,62,135,30);
  await page.evaluate(()=>{
   yes(now!==e.flatten().toDataURL(),'control handle');
   pen.toggle();const n=e.active.nodes[1];yes(n[1]===n[5]&&n[3]===n[1],'sharp');
   pen.toggle();yes(e.active.nodes[1][0]!==e.active.nodes[1][4],'smooth');
   pen.remove();yes(e.active.nodes.length===2,'delete');
  });
  await drag(94,90);
  await page.evaluate(async()=>{
   yes(e.active.nodes.length===3,'split segment');
   const project=e.serialize(),image=e.flatten().toDataURL();
   e.blank(80,60);await e.restore(project);
   yes(e.active.type==='path'&&e.flatten().toDataURL()===image,'project path and pixels');
   const corrupt=structuredClone(project);corrupt.layers.at(-1).nodes[0][3]=NaN;
   yes(await e.restore(corrupt).then(()=>false,()=>true),'reject invalid handle');
   yes(e.flatten().toDataURL()===image,'no mutation after invalid project');
   const exp=Vector.exportSVG(e);const text=await exp.blob.text();
   yes(text.includes('<path')&&text.includes('C')&&!text.includes('<image'),'path stays vector');
   e.blank(320,200);await Vector.importSVG(e,exp.blob);
   yes(e.active.type==='path'&&e.active.nodes.length===3,'SVG path round-trip');
   yes(e.flatten().toDataURL()===image,'SVG path pixels');
   e.blank(320,200);e.setTool('pen');e.configure({fill:true});
  });
  await drag(45,20);await drag(205,20);await drag(205,120);
  await drag(45,20,45,20,true);
  await page.evaluate(()=>yes(e.tool==='pen'&&e.layers.length===1,'cancelled touch must not finalize path'));
  await drag(45,20);
  const count=await page.evaluate(async()=>{
   const pixel=(x,y)=>Array.from(e.flatten().getContext('2d').getImageData(x,y,1,1).data);
   yes(e.active.type==='path'&&e.active.stops[0][1]&&e.active.fill,'closed path');
   yes(pixel(155,50)[0]===255,'filled');
   const file=s=>new Blob([s],{type:'image/svg+xml'});
   const wrap=(s,attrs='')=>file('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="200" '+attrs+'>'+s+'</svg>');
   e.blank(320,200);
   const svg=wrap('<g transform="translate(10 10)"><rect width="20" height="30" fill="navy"/><circle cx="65" cy="65" r="20" fill="#00ff00"/></g>'+
    '<path fill="red" fill-rule="evenodd" d="M200 120H300v65h-100z M210 130l70 0 0 35 -70 0z"/>'+
    '<path fill="none" stroke="blue" stroke-width="3" d="m100 50 q20 30 40 0 t40 0 c2 4 4 8 10 0s15 4 20 0a20 10 20 0 1 50 0"/>'+
    '<polygon points="20,140 40,110 60,140" fill="#ff00ff"/><polyline points="100,140 120,120 140,140" fill="none" stroke="darkblue"/>'+
    '<line x1="100" y1="180" x2="140" y2="180" stroke="red" /><text x="12" y="100" font-size="12">A&amp;B</text>');
   await Vector.importSVG(e,svg);
   yes(e.layers.length===9,'SVG element count');yes(e.active.type==='text'&&e.active.text==='A&B','escaped text');
   yes(pixel(15,15).join()==='0,0,128,255'&&pixel(75,75).join()==='0,255,0,255','translated rect + arc');
   yes(pixel(205,150)[0]===255&&pixel(245,150)[3]===0,'even-odd');
   yes(pixel(40,135)[2]===255&&pixel(120,180)[0]>0,'polygon, line');
   const project=e.serialize();
   e.undo();yes(e.layers.length===1,'atomic import undo');e.redo();yes(e.layers.length===9,'redo import');
   const exported=await Vector.exportSVG(e).blob.text();
   yes(exported.includes('A&amp;B')&&!exported.includes('<image'),'vector export safe');
   const orig=e.flatten();
   const x=document.createElement('canvas');x.width=320;x.height=200;
   const g=x.getContext('2d');g.fillStyle='purple';g.fillRect(2,2,8,8);e.add('paint',{},x);
   e.add('rect',{x:270,y:15,width:25,height:25,gradient:'linear',fill:true});
   e.add('text',{text:'不可外洩',visible:false});
   const exp=Vector.exportSVG(e);const markup=await exp.blob.text();
   yes(markup.includes('<image')&&markup.includes('data:image/png;base64,')&&markup.includes('<path')&&!markup.includes('不可外洩'),'raster fallback and hidden');
   e.blank(320,200);await Vector.importSVG(e,exp.blob);
   yes(e.layers.filter(l=>l.type==='image').length===2,'embedded PNGs');
   yes(pixel(5,5).join()==='128,0,128,255'&&pixel(280,25)[3]===255,'bitmap pixels');
   const before=e.serialize();
   for(const bad of [
    wrap('<script>alert(1)</script>'),wrap('<g onload="1"/>'),wrap('<foreignObject/>'),
    wrap('<image href="https://example.invalid/x.png"/>'),wrap('<use href="#a"/>'),
    wrap('<rect width="40" height="30" style="fill:url(https://example.invalid)"/>'),
    wrap('<path d="M 0 0 Z 1"/>'),wrap('<path d="M 0 0 C NaN NaN 2 2 3 3"/>'),
    wrap('<path d="M10 10'+' L1 2'.repeat(4096)+'"/>'),wrap('<rect width="15" height="10"/><ellipse rx="-3"/>'),
    file('<!DOCTYPE svg SYSTEM "https://example.invalid"><svg/>'),wrap('<rect width="3" height="4"/>','onload="1"')
   ]){
    yes(await Vector.importSVG(e,bad).then(()=>false,()=>true),'reject unsafe or invalid SVG');
    yes(JSON.stringify(e.serialize())===JSON.stringify(before),'no partial imports');
   }
   return window.count();
  });
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log(width,touch?'touch':'mouse',count,'offline vector and SVG checks PASS');
  await page.close();
 }
}finally{await browser.close()}

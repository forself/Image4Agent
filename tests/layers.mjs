// Browser integration for the source engine, independent of the studio UI.
// All fixtures are synthetic. No servers, model files or external fonts.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const js=(await build({entryPoints:['src/layers.js'],bundle:true,write:false,
  format:'iife',globalName:'Engine',target:'es2022'})).outputFiles[0].text;
const browser=await chromium.launch({channel:process.env.BROWSER_CHANNEL||'chrome'});
try{
  for(const [w,h] of [[1366,900],[768,1024],[390,844]])await run(w,h);
}finally{await browser.close()}

async function run(width,height){
  const touch=width<1000;
  const page=await browser.newPage({offline:true,viewport:{width,height},hasTouch:touch,isMobile:touch});
  const errors=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>requests.push(r.url()));
  await page.setContent('<meta name="viewport" content="width=device-width"><canvas></canvas>');
  await page.addScriptTag({content:js});
  await page.evaluate(()=>{
    const c=document.querySelector('canvas');
    // Simulate external zoom and pan. Document pixels must remain unchanged.
    c.style.cssText='width:240px;height:180px;transform:translate(17px,21px);touch-action:none';
    c.style.setProperty('--cl-paper','white');c.style.setProperty('--cl-teal-800','teal');
    const events=[],errors=[];
    const e=Engine.createLayers(c,{
      onChange:(editor,reason)=>{if(editor!==e)throw Error('Wrong editor');events.push(reason)},
      onError:err=>errors.push(err.message),onPick:v=>window.picked=v,
      onText:l=>window.edited=l.id,onPoint:p=>window.coords=p
    });
    let count=0;
    const yes=(v,msg='Unexpected value')=>{if(!v)throw Error(msg);count++};
    const pixel=(x,y,src=e.flatten())=>[...src.getContext('2d').getImageData(x,y,1,1).data];
    const equal=(actual,expected)=>yes(JSON.stringify(actual)===JSON.stringify(expected),
      JSON.stringify(actual)+' != '+JSON.stringify(expected));
    const area=(x,y,w,h,img)=>img.getContext('2d').getImageData(x,y,w,h).data.filter((v,i)=>i%4===3&&v>0).length;
    const fixture=()=>{
      const c=document.createElement('canvas');c.width=120;c.height=90;
      const g=c.getContext('2d');
      g.fillStyle='red';g.fillRect(0,0,60,90);g.fillStyle='blue';g.fillRect(60,0,60,90);return c;
    };
    Object.assign(window,{e,c,errors,events,yes,equal,pixel,area,fixture,checks:()=>count});
    e.blank(120,90);
    equal([c.width,c.height,e.layers.length,e.canUndo],[120,90,1,false]);
    equal(pixel(0,0),[0,0,0,0]);
    e.configure({color:'#ff0000',size:12,opacity:.5});
    e.setTool('brush');
  });
  const box=await page.locator('canvas').boundingBox();
  const session=await page.context().newCDPSession(page);
  const coords=(x,y)=>({x:box.x+x*2,y:box.y+y*2});
  const drag=async(x,y,u=x,v=y,cancel=false)=>{
    const from=coords(x,y),to=coords(u,v);
    if(touch){
      const send=(type,p)=>session.send('Input.dispatchTouchEvent',{type,touchPoints:p?[{...p,id:1}]:[]});
      await send('touchStart',from);
      if(x!==u||y!==v)await send('touchMove',to);
      await send(cancel?'touchCancel':'touchEnd');
    }else{
      await page.mouse.move(from.x,from.y);await page.mouse.down();
      if(x!==u||y!==v)await page.mouse.move(to.x,to.y,{steps:3});
      if(cancel)await page.evaluate(()=>e.cancel());
      await page.mouse.up();
    }
    assert.deepEqual(await page.evaluate(()=>errors),[]);
  };
  const tool=name=>page.evaluate(value=>e.setTool(value),name);
  await drag(15,20,85,20);
  await page.evaluate(()=>{
    const [r,g,b,a]=pixel(40,20);
    yes(r===255&&g===0&&b===0&&a>=127&&a<=128,'stroke must apply opacity once');
    equal([e.canUndo,e.canRedo],[true,false]);e.undo();equal(pixel(40,20)[3],0);
    e.redo();equal(pixel(40,20)[3],a);e.configure({opacity:1});
  });
  await drag(15,50,85,50,true);
  await page.evaluate(()=>equal(pixel(40,50)[3],0));
  await tool('eraser');await drag(45,20);
  await page.evaluate(()=>{
    equal(pixel(45,20)[3],0);yes(pixel(30,20)[3]>0);
    e.reset(fixture(),'底圖');equal(e.canUndo,false);
  });
  await tool('mask');await drag(20,20);
  await page.evaluate(()=>{
    yes(e.active.mask);equal(pixel(20,20)[3],0);equal(pixel(20,60)[3],255);
    e.invertMask();equal(pixel(20,20)[3],255);equal(pixel(20,60)[3],0);
    e.undo();equal(pixel(20,20)[3],0);
    e.clearMask();equal(e.active.mask,null);e.undo();
  });
  await tool('reveal');await drag(20,20);
  await page.evaluate(()=>equal(pixel(20,20),[255,0,0,255]));
  await tool('picker');await drag(90,30);
  await page.evaluate(()=>{
    equal(picked,'#0000ff');equal(e.options.color,picked);
    yes(Math.abs(coords.x-90)<=1&&Math.abs(coords.y-30)<=1);
    e.configure({color:'#00ff00',tolerance:0});
  });
  await tool('select');await drag(20,20,90,60);
  await tool('fill');await drag(30,30);
  await page.evaluate(()=>{
    equal(pixel(30,30),[0,255,0,255]);equal(pixel(10,30),[255,0,0,255]);
    equal(pixel(75,40),[0,0,255,255]);yes(e.selection);
    e.clearSelection();equal(e.selection,null);e.undo();equal(e.layers.length,1);
  });
  await tool('cloneSource');await drag(20,20);
  await page.evaluate(()=>{equal(e.tool,'clone');yes(e.cloneSource)});
  await drag(95,40,95,60);
  await page.evaluate(()=>{
    equal(pixel(95,45),[255,0,0,255]);equal(pixel(70,45),[0,0,255,255]);
    e.undo();e.configure({block:24,blur:5,size:20});
  });
  for(const op of ['mosaic','blur']){
    await tool(op);await drag(60,40);
    await page.evaluate(()=>{
      const p=pixel(59,40);yes(p[0]>40&&p[2]>40&&p[3]===255,'blended edge '+p);
      equal(pixel(59,5),[255,0,0,255]);e.undo();
    });
  }
  await page.evaluate(()=>{
    e.blank(120,90);e.configure({fill:true,color:'#00ff00',size:3,radius:8});
  });
  for(const op of ['rect','ellipse','line','arrow']){
    await tool(op);await drag(18,16,82,64);
    await page.evaluate(name=>{
      equal(e.active.type,name);yes(pixel(50,40)[1]>200,name+' centre');
      equal(pixel(5,5)[3],0);
      if(name==='rect')equal(pixel(19,17)[3],0);
      if(name==='arrow')yes(e.active.rotation>30&&e.active.rotation<45);
      e.undo();
    },op);
  }
  await tool('polygon');
  await drag(10,12);await drag(90,12);await drag(50,70);
  await page.evaluate(async()=>{
    yes(e.finishPolygon());equal(e.active.type,'polygon');equal(e.active.points.length,3);
    equal(pixel(50,24),[0,255,0,255]);equal(pixel(12,62)[3],0);
    const s=e.serialize();
    e.undo();equal(e.layers.length,1);await e.restore(s);
    equal(e.active.type,'polygon');equal(pixel(50,24),[0,255,0,255]);e.remove();
  });
  await drag(10,12);await drag(90,12);await drag(50,70);await drag(50,70);
  await page.evaluate(()=>{
    equal(e.active.type,'polygon');equal(e.layers.length,2);e.undo();
    e.configure({dashed:true,size:2,fill:false});
  });
  await tool('line');await drag(10,30,110,30);
  await page.evaluate(()=>{
    const n=area(8,30,104,1,e.flatten());
    yes(n>20&&n<97,'dash pattern '+n);
    e.undo();e.configure({text:'繁體中文',fontSize:14,bold:true});
  });
  await tool('text');await drag(8,12);
  await page.evaluate(()=>{
    equal(e.active.id,edited);equal(e.active.text,'繁體中文');
    const id=e.active.id;
    e.update({text:'AA\nBB',italic:true,align:'center'});
    equal(e.active.id,id);yes(e.active.height>30);
    yes(area(10,15,20,30,e.flatten())>10);equal(area(0,0,5,90,e.flatten()),0);
    e.undo();equal(e.active.text,'繁體中文');e.redo();
  });
  await drag(14,17);
  await page.evaluate(()=>{
    equal(e.layers.length,2);equal(e.active.text,'AA\nBB');
    e.blank(120,90);
    const a=e.add('rect',{x:20,y:20,width:20,height:20,fill:true});
    const b=e.add('rect',{x:60,y:20,width:20,height:20,fill:true});
    e.group([a.id,b.id]);yes(e.active.group);
  });
  await tool('move');await drag(30,30,40,40);
  await page.evaluate(()=>{
    yes(Math.abs(e.layers[1].x-30)<1);yes(Math.abs(e.layers[2].x-70)<1);
    equal(e.active.id,e.layers[1].id);e.undo();equal(e.layers[1].x,20);e.redo();
    e.ungroup();equal(e.layers[2].group,null);
  });
  await tool('scale');await drag(50,40,60,40);
  await page.evaluate(()=>yes(Math.abs(e.active.width-40)<2,'scale '+e.active.width));
  await tool('rotate');await drag(60,40,40,60);
  await page.evaluate(()=>{
    yes(Math.abs(e.active.rotation-90)<3,'rotation '+e.active.rotation);
    e.update({rotation:90,width:40,height:40,x:20,y:20});
    e.configure({size:8});
  });
  await tool('mask');await drag(32,28);
  await page.evaluate(()=>{
    equal(pixel(32,28)[3],0);equal(pixel(40,40)[3],255);
    e.update({rotation:0});equal(pixel(32,28)[3],255);equal(pixel(28,48)[3],0);
  });

  await page.evaluate(()=>{
    const base=e.reset(fixture(),'調色');
    e.configure({grid:true,gridSize:10,dashed:false,size:10,opacity:1});
    const layer=e.add('adjustment',{brightness:50});
    equal(layer.type,'adjustment');equal([layer.width,layer.height],[120,90]);
    yes(Math.abs(pixel(12,18)[0]-128)<=1);
    equal(pixel(12,18,e.layerCanvas(base.id))[0],255);
    e.update({opacity:.5});yes(Math.abs(pixel(12,18)[0]-192)<=2);
    e.update({opacity:1});e.reorder(layer.id,0);equal(pixel(12,18)[0],255);
    e.reorder(layer.id,1);yes(Math.abs(pixel(12,18)[0]-128)<=1);
    e.update({visible:false});equal(pixel(12,18)[0],255);e.update({visible:true});
  });
  await tool('mask');await drag(27,24);
  await page.evaluate(()=>{
    equal(pixel(27,24),[255,0,0,255]);yes(Math.abs(pixel(47,34)[0]-128)<=1);
  });
  await tool('move');await drag(15,12,33,24);
  await page.evaluate(async()=>{
    equal([e.active.x,e.active.y],[20,10]);
    equal(pixel(47,34),[255,0,0,255]);yes(Math.abs(pixel(27,24)[0]-128)<=1);
    equal(pixel(9,20),[255,0,0,255]);
    const png=e.flatten().toDataURL(),doc=e.serialize();
    e.undo();equal(pixel(27,24),[255,0,0,255]);e.redo();
    yes(e.flatten().toDataURL()===png,'redone adjustment mask');
    await e.restore(doc);yes(e.flatten().toDataURL()===png,'roundtrip masked adjustment');
    e.configure({grid:false});yes(e.flatten().toDataURL()===png,'no guides in export');
    const c=fixture(),g=c.getContext('2d');g.clearRect(0,0,120,90);g.globalAlpha=.5;
    g.fillStyle='red';g.fillRect(0,0,120,90);
    e.reset(c);e.add('adjustment',{brightness:50,opacity:.5});
    const [red,,,alpha]=pixel(35,20);yes(Math.abs(red-192)<4&&Math.abs(alpha-128)<2,'alpha preservation');
    e.reset(fixture(),'底層');e.configure({grid:true,gridSize:10,fill:true});
    e.add('image',{x:10,y:10,width:40,height:30,brightness:50},fixture());
  });
  await tool('mask');await drag(20,20);await tool('move');await drag(40,25,58,35);
  await page.evaluate(()=>{
    equal([e.active.x,e.active.y],[30,20]);
    equal(pixel(40,30),[255,0,0,255]);
    yes(Math.abs(pixel(34,26)[0]-128)<=1,'moved layer colour');
    equal(pixel(25,26),[255,0,0,255]);
  });
  await tool('rect');await drag(12,13,77,68);
  await page.evaluate(()=>{
    equal([e.active.x,e.active.y,e.active.width,e.active.height],[10,10,70,60]);
    e.configure({grid:false});
  });
  await page.evaluate(async()=>{
    const base=e.reset(fixture(),'背景');
    const image=e.layerCanvas(base.id);
    const l=e.add('image',{name:'copy',x:30,y:10,width:60,height:45},image);
    e.update({blend:'multiply'});equal(pixel(70,22),[0,0,255,255]);
    e.update({flipX:true});equal(pixel(70,22),[0,0,0,255]);
    e.update({visible:false});equal(pixel(70,22),[0,0,255,255]);
    e.update({visible:true});e.reorder(l.id,0);equal(pixel(70,22),[0,0,255,255]);
    e.select(base.id);e.update({brightness:50});yes(Math.abs(pixel(8,10)[0]-128)<=1);
    e.update({brightness:100,saturation:0});const [r,g,b]=pixel(8,10);
    yes(r===g&&g===b);e.undo();
    const dup=e.duplicate();yes(dup.id!==base.id);
    e.remove();equal(e.layers.length,2);e.undo();equal(e.layers.length,3);
    e.replace(fixture());yes(Math.abs(pixel(10,10)[0]-128)<=1);
    e.replace(fixture(),e.activeId,true);equal(pixel(10,10),[255,0,0,255]);
    e.update({locked:true});let locked=false;
    try{e.remove()}catch{locked=true}
    yes(locked);e.update({locked:false});
    const count=events.length;
    e.batch(()=>{
      e.add('text',{text:'東',x:1,y:1,width:26,height:27});
      e.add('text',{text:'西',x:45,y:20,width:25,height:22});
    });
    equal(events.length,count+1);equal(e.layers.length,5);e.undo();equal(e.layers.length,3);e.redo();
    try{e.batch(()=>{e.remove();e.add('unsupported')})}catch{}
    equal(e.layers.length,5);
    e.group(e.layers.slice(-2).map(l=>l.id));
    e.invertMask();yes(e.active.mask);
    const data=JSON.parse(JSON.stringify(e.serialize()));
    const png=e.flatten().toDataURL();
    e.blank(5,3);
    await e.restore(data);
    equal(e.active.id,data.activeId);equal(e.active.text,'西');
    equal(e.layers.length,5);equal(e.layers[3].group,e.active.group);
    equal([e.width,e.height,e.canUndo,e.canRedo],[120,90,false,false]);
    yes(e.flatten().toDataURL()===png,'lossless layer roundtrip');
    yes(e.active.mask);e.clearMask();e.update({text:'新'});
    equal(e.active.text,'新');equal(e.layers[3].text,'東');
    for(const invalid of [
      {...data,width:40000},{...data,version:2},{...data,layers:[data.layers[0],data.layers[0]]},
      {...data,layers:[{...data.layers[0],bitmap:'https://invalid.example/image.png'}]},
      {...data,layers:[{...data.layers[0],mask:'data:image/png;base64,AA=='}]}
    ]){
      let failed=false;try{await e.restore(invalid)}catch{failed=true}
      yes(failed);equal(e.active.text,'新');
    }
    e.blank(120,90);e.configure({opacity:1,size:20,pressure:true});
    e.setTool('brush');
  });
  if(!touch){
    for(const [x,force] of [[30,.2],[80,1]]){
      for(const type of ['mousePressed','mouseReleased'])await session.send('Input.dispatchMouseEvent',
        {type,...coords(x,30),button:'left',buttons:type==='mousePressed'?1:0,pointerType:'pen',force,clickCount:1});
    }
    await page.evaluate(()=>{
      yes(area(10,15,40,30,e.flatten())<50,'pen light');
      yes(area(60,15,40,30,e.flatten())>275,'pen firm');
    });
  }
  const n=await page.evaluate(()=>{
    equal(errors,[]);
    e.blank(120,90);e.add('paint');e.update({rotation:90});
    const before=e.flatten().toDataURL();e.setTool('move');
    yes(before===e.flatten().toDataURL(),'guides must not leak into export');
    e.destroy();equal([c.width,c.height],[1,1]);return checks();
  });
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('Layers',width,touch?'touch':'mouse + pen',n,'offline checks PASS');
  await page.close();
}

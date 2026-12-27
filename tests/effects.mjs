// Pixel assertions on the layer engine in ordinary file-independent browser contexts.
import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {chromium} from 'playwright';
import {build} from 'esbuild';

const code=(await build({entryPoints:['src/layers.js'],bundle:true,write:false,
  format:'iife',globalName:'Engine',target:'es2022'})).outputFiles[0].text;
const channel=process.env.BROWSER_CHANNEL||'chrome';
const report=[];
const browser=await chromium.launch({channel});
try{
 for(const [width,height] of [[1440,900],[768,1024],[390,844]]){
  const touch=width<1000;
  const c=await browser.newContext({viewport:{width,height},isMobile:touch,hasTouch:touch,offline:true});
  const p=await c.newPage(),errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>errors.push(r.url()));
  await p.setContent('<meta name="viewport" content="width=device-width"><canvas></canvas>');
  await p.addScriptTag({content:code});
  const result=await p.evaluate(async()=>{
    const surface=document.querySelector('canvas');
    const e=Engine.createLayers(surface),results=[];
    const yes=(condition,test,explain)=>{if(!condition)throw Error(test+' '+JSON.stringify(explain));results.push(test)};
    const sample=(x,y,src=e.flatten())=>Array.from(src.getContext('2d').getImageData(x,y,1,1).data);
    function pixel(name,x,y,expected,src,tolerance=2){
      const actual=sample(x,y,src);
      yes(actual.every((v,i)=>Math.abs(v-expected[i])<=tolerance),name,{x,y,expected,actual});
    }
    const equalPreview=label=>yes(surface.toDataURL()===e.flatten().toDataURL(),label);
    const bytes=()=>e.flatten().toDataURL();
    const rect=props=>e.add('rect',{x:20,y:20,width:40,height:40,fill:true,color:'#ff0000',...props});
    const gradient={gradient:'linear',gradientStart:'#ff0000',gradientEnd:'#0000ff',gradientAngle:0};
    const red=[255,0,0,255],blue=[0,0,255,255],green=[0,255,0,255],clear=[0,0,0,0];
    e.setTool('hand');e.blank(120,100);
    rect({outlineSize:4,outlineColor:'#0000ff',shadow:true,shadowColor:'#00ff00',shadowX:10,shadowY:0,shadowBlur:0,shadowOpacity:1});
    pixel('original preserved',35,35,red);pixel('outline width',16,36,blue);pixel('outline outer edge',15,36,clear);
    pixel('shadow displacement',72,36,green);pixel('shadow boundary',74,36,clear);
    pixel('outline precedes shadow',63,46,blue);pixel('isolated silhouette',72,36,green,e.layerCanvas());
    equalPreview('styled preview');
    e.update({opacity:.5});pixel('group opacity',30,40,[255,0,0,128]);pixel('shadow opacity',71,40,[0,255,0,128]);
    e.update({opacity:1,shadowOpacity:.5,outlineSize:0});pixel('adjust shadow',66,35,[0,255,0,128]);pixel('remove outline',18,35,clear);
    e.update({shadowBlur:7,shadowOpacity:1});yes(sample(72,36)[3]>0&&sample(72,36)[3]<200,'shadow blurred');
    e.undo();pixel('undo blur',72,36,clear);
    e.update({...gradient,shadow:false,color:'#00ff00'});
    pixel('left of gradient',20,40,[252,0,3,255]);pixel('right of gradient',59,40,[3,0,252,255]);
    pixel('outside gradient',62,40,clear);
    e.update({gradientOpacity:.5});pixel('gradient strength',20,40,[126,128,2,255]);
    e.update({gradientOpacity:1,gradientAngle:90});pixel('vertical gradient',40,20,[252,0,3,255]);
    e.update({rotation:90});pixel('rotated gradient',20,40,[3,0,252,255]);
    e.update({gradient:'radial',rotation:0});
    pixel('radial centre',40,40,[246,0,9,255]);pixel('radial edge',20,40,[6,0,249,255]);
    e.update({x:90,rotation:15});pixel('off-canvas crop',40,40,clear);
    yes(sample(108,40)[0]>200,'off-canvas gradient');
    e.undo();const before=bytes();e.invertMask();pixel('masked gradient',40,40,clear);
    e.invertMask();yes(bytes()===before,'mask restored');
    e.blank(120,100);const lower=rect({});
    const first=rect({clipped:true,color:'#00ff00',x:30,width:80,y:0,height:100});
    yes(e.hitTest({x:36,y:32})?.id===first.id&&e.hitTest({x:72,y:32})===null,'clip gesture targets visible base only');
    pixel('base visible',24,32,red);pixel('inside clipped',36,32,green);pixel('outside clipped',72,32,clear);
    pixel('isolated clip visible',54,34,green,e.layerCanvas());pixel('isolated clip masked',72,32,clear,e.layerCanvas());
    pixel('base isolated excludes clips',36,32,red,e.layerCanvas(lower.id));
    const top=rect({color:'#0000ff',clipped:true,y:36,width:80,x:0,height:20});
    pixel('second clip uses original base',24,40,blue);pixel('second clip blocked',64,40,clear);
    pixel('first clip untouched',36,30,green);
    e.update({visible:false},lower.id);pixel('hidden base',40,44,clear);e.undo();
    e.update({opacity:.5},lower.id);pixel('one opacity for multiple clips',40,44,[0,0,255,128]);
    pixel('isolated alpha',40,44,[0,0,255,128],e.layerCanvas());
    e.update({blend:'multiply'});pixel('multiply clipped',24,44,[0,0,0,128]);pixel('outside multiply',64,44,clear);
    e.update({blend:'screen'});pixel('screen clipped',24,44,[255,0,255,128]);
    e.update({blend:'source-over',opacity:.5});pixel('clip opacity',24,44,[128,0,128,128]);
    e.update({opacity:1},lower.id);e.update({opacity:1},top.id);e.update({clipped:false},top.id);
    pixel('unclip',64,44,blue);e.undo();pixel('undo unclip',64,44,clear);
    e.invertMask(lower.id);pixel('clip follows painted mask',40,44,clear);e.undo();
    e.update({x:55},lower.id);pixel('moved base clips at new x',40,44,clear);pixel('clip moved',66,44,blue);e.undo();
    e.update({outlineSize:3,outlineColor:'#ff0000',shadow:true,shadowBlur:2,shadowX:7},lower.id);
    e.update({...gradient,gradientAngle:120,gradientOpacity:.4},first.id);
    e.add('adjustment',{brightness:66});equalPreview('adjustment preview');
    yes(e.layerCanvas().toDataURL()===bytes(),'adjustment includes styles');
    const doc=JSON.parse(JSON.stringify(e.serialize())),image=bytes();
    e.blank(10,10);await e.restore(doc);yes(bytes()===image,'project styles and pixels');
    yes(e.layers[1].shadow&&e.layers[2].gradient==='linear'&&e.layers[2].clipped,'restored options');
    for(const [key,value] of Object.entries({clipped:1,gradient:'none;',shadow:'yes',outlineSize:'1',gradientEnd:'url(x)',shadowColor:'red',shadowOpacity:null})){
      const invalid=structuredClone(doc);invalid.layers[1][key]=value;
      let rejected=false;try{await e.restore(invalid)}catch{rejected=true}
      yes(rejected&&bytes()===image,'reject invalid '+key);
    }
    e.select(lower.id);e.update({outlineSize:999,shadowOpacity:9,shadowBlur:999,shadowX:-999});
    yes(e.active.outlineSize===64&&e.active.shadowOpacity===1&&e.active.shadowBlur===128&&e.active.shadowX===-256,'bounded values');
    e.update({locked:true});let rejected=false;
    try{e.update({gradient:'linear'})}catch{rejected=true}
    yes(rejected,'locked effects protected');e.undo();
    e.replace(e.layerCanvas(),lower.id,true);
    yes(!e.active.shadow&&!e.active.outlineSize&&!e.active.clipped&&e.active.gradient==='none','baked styles reset');
    e.blank(120,100);
    const tile=document.createElement('canvas');tile.width=60;tile.height=60;
    const g=tile.getContext('2d');g.fillStyle='red';g.globalAlpha=.5;g.fillRect(0,0,30,60);
    e.add('image',{x:16,y:18},tile);
    rect({clipped:true,color:'#0000ff',x:10,y:10,width:70,height:70});
    pixel('preserve soft alpha',35,35,[0,0,255,128]);pixel('transparent pixels excluded',50,35,clear);
    e.update({blend:'multiply'});pixel('soft alpha under multiply',35,35,[0,0,0,128]);pixel('multiply coverage',50,35,clear);
    e.update({blend:'screen'});pixel('soft alpha under screen',35,35,[255,0,255,128]);
    e.update({x:90});pixel('outside non-normal clip',35,35,[255,0,0,128]);
    e.blank(120,100);rect({});const legacy=e.serialize();
    for(const l of legacy.layers)for(const k of Object.keys(l))if(/^(outline|shadow|gradient|clipped)/.test(k))delete l[k];
    await e.restore(legacy);pixel('legacy project',35,35,red);
    yes(e.active.gradient==='none'&&!e.active.shadow&&!e.active.clipped,'legacy defaults');
    e.blank(120,100);
    e.add('ellipse',{x:20,y:20,width:50,height:35,fill:true,...gradient,shadow:true,outlineSize:2});
    pixel('transparent vector corners',20,20,clear,undefined,6);equalPreview('vector gradient preview');
    e.add('text',{x:4,y:0,text:'Aa',fontSize:24,...gradient,outlineSize:2,shadow:true});
    equalPreview('text gradient preview');
    e.destroy();
    return results;
  });
  assert.deepEqual(errors,[]);report.push({width,height,touch,checks:result});
  console.log(channel,width,result.length,'layer effect checks PASS');await c.close();
 }
}finally{
 await browser.close();await mkdir('output/effects',{recursive:true});
 await writeFile('output/effects/engine-'+channel+'.json',JSON.stringify(report,null,2));
}

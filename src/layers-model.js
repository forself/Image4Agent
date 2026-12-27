// Editable layer records. Geometry is in document pixels, with clockwise
// rotation around the centre. Raster and mask pixels remain in local space.
import {effectDefaults,effectValidators} from './effects.js';
import {validatePath,drawPath} from './vector-path.js';
import {decode} from './engine.js';
import {tone} from './layers-pixels.js';

export const shapes=['line','arrow','rect','ellipse'];
export const types=['paint','image','text','polygon','path','adjustment',...shapes];
export const blends=['source-over','multiply','screen','overlay','darken','lighten','color-dodge','color-burn',
  'hard-light','soft-light','difference','exclusion','hue','saturation','color','luminosity','lighter'];
export const clip=(v,min,max)=>Math.max(min,Math.min(max,v));
export const degrees=a=>(a%360+360)%360;
export const radians=a=>a*Math.PI/180;
export const ctx=c=>c.getContext('2d');
export function check(ok,message='圖層專案資料不完整或格式不正確。'){
  if(!ok)throw new Error(message);
}
export function dimensions(w,h){
  check([w,h].every(n=>Number.isInteger(n)&&n>0&&n<=16384)&&w*h<=32000000,
    '畫布長邊最多 16,384 像素，總像素最多 3,200 萬。');
}
export function surface(w,h){
  dimensions(w,h);
  return Object.assign(document.createElement('canvas'),{width:w,height:h});
}
export function copy(source,w=source.width,h=source.height){
  const c=surface(w,h);
  if(source instanceof ImageData)ctx(c).putImageData(source,0,0);
  else ctx(c).drawImage(source,0,0,w,h);
  return c;
}
const number=(v,a,b)=>{check(Number.isFinite(v));return clip(v,a,b)};
const string=(v,n)=>{check(typeof v==='string'&&v.length<=n);return v};
const one=(v,values)=>{check(values.includes(v));return v};
const bool=v=>{check(typeof v==='boolean');return v};
const hex=v=>{check(typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v));return v};
const family=v=>{check(!/[;{}()\\\r\n]/.test(string(v,120))&&v.trim());return v};
const validators={
  ...effectValidators,
  brushKind:v=>one(v,['round','watercolor','oil','spray','chalk']),smoothing:v=>Math.round(number(v,0,100)),
  x:v=>number(v,-65536,65536),y:v=>number(v,-65536,65536),
  width:v=>number(v,1,65536),height:v=>number(v,1,65536),
  rotation:v=>number(v,-3600000,3600000),name:v=>string(v,512),
  opacity:v=>number(v,0,1),visible:bool,locked:bool,
  blend:v=>one(v==='normal'?'source-over':v,blends),
  brightness:v=>number(v,0,500),contrast:v=>number(v,0,500),
  saturation:v=>number(v,0,500),hue:v=>number(v,-360,360),
  text:v=>string(v,32000),fontFamily:family,fontSize:v=>number(v,1,2048),bold:bool,italic:bool,
  align:v=>one(v,['left','center','right']),color:hex,fill:bool,
  size:v=>number(v,1,1024),flipX:bool,flipY:bool,
  grid:bool,gridSize:v=>Math.round(number(v,1,2048)),dashed:bool,radius:v=>number(v,0,8192),pressure:bool,block:v=>Math.round(number(v,2,512)),blur:v=>number(v,1,128),
  tolerance:v=>Math.round(number(v,0,255))
};
export function change(obj,props){
  const result={...obj};
  for(const [key,validate] of Object.entries(validators)){
    if(Object.hasOwn(obj,key)&&Object.hasOwn(props,key)&&props[key]!==undefined)result[key]=validate(props[key]);
  }
  return result;
}
export function defaults(){
  const ink=surface(1,1);
  return {brushKind:'round',smoothing:0,color:ctx(ink).fillStyle,grid:false,gridSize:16,size:12,opacity:1,pressure:true,dashed:false,radius:0,fill:false,block:12,blur:6,tolerance:24,
    text:'文字',fontFamily:'sans-serif',fontSize:36,bold:false,italic:false,align:'left'};
}
const familyName=f=>['sans-serif','serif','monospace','system-ui','cursive','fantasy'].includes(f)?f:
  '"'+f.replace(/["']/g,'')+'", sans-serif';
const font=l=>(l.italic?'italic ':'')+(l.bold?'bold ':'')+l.fontSize+'px '+familyName(l.fontFamily);
const rows=l=>l.text.split(/\r\n?|\n/);
export function textSize(l){
  const g=ctx(surface(1,1)),lines=rows(l);
  check(lines.length<=1024,'文字最多 1,024 行。');
  g.font=font(l);
  let w=1;
  for(const line of lines){
    const m=g.measureText(line);
    w=Math.max(w,m.width,m.actualBoundingBoxLeft+m.actualBoundingBoxRight||0);
  }
  return {width:Math.ceil(w+l.fontSize*.2),height:Math.ceil(lines.length*l.fontSize*1.3)};
}
export function record(id,type,props,options,bitmap=null){
  one(type,types);
  const {color,size,dashed,radius,fill,text,fontFamily,fontSize,bold,italic,align}=options;
  const layer=change({...effectDefaults(color),id,type,bitmap,mask:null,group:null,
    x:0,y:0,width:bitmap?.width||1,height:bitmap?.height||1,rotation:0,
    opacity:1,blend:'source-over',visible:true,locked:false,name:'',
    brightness:100,contrast:100,saturation:100,hue:0,flipX:false,flipY:false,
    ...(type==='text'?{color,text,fontFamily,fontSize,bold,italic,align}:{}),
    ...(shapes.includes(type)||type==='polygon'||type==='path'?{color,size,dashed,radius,fill}:{})
  },props);
  if(type==='path')Object.assign(layer,validatePath(props));
  if(type==='polygon'){
    check(Array.isArray(props.points)&&props.points.length>=3&&props.points.length<=4096,'請先點選至少三個頂點。');
    layer.points=props.points.map(p=>{
      check(Array.isArray(p)&&p.length===2&&p.every(n=>Number.isFinite(n)&&n>=0&&n<=1));
      return p.slice();
    });
  }
  if(type==='text'){
    const size=textSize(layer);
    for(const k of ['width','height'])if(props[k]==null)layer[k]=size[k];
  }
  return layer;
}
export function revise(layer,props){
  const l=change(layer,props);
  if(layer.type==='path'&&(props.nodes||'stops' in props||'evenOdd' in props))Object.assign(l,validatePath({...layer,...props}));
  // A font or content edit retains the current visual scale. An explicit
  // bounding box (e.g. from OCR) always wins over automatic text sizing.
  if(layer.type==='text'&&['text','fontFamily','fontSize','bold','italic'].some(k=>l[k]!==layer[k])){
    const before=textSize(layer),after=textSize(l);
    for(const k of ['width','height'])if(props[k]==null)l[k]=clip(layer[k]*after[k]/before[k],1,65536);
  }
  return l;
}

export const center=l=>({x:l.x+l.width/2,y:l.y+l.height/2});
export function rotate(p,c,angle){
  const a=radians(angle),x=p.x-c.x,y=p.y-c.y;
  return {x:c.x+x*Math.cos(a)-y*Math.sin(a),y:c.y+x*Math.sin(a)+y*Math.cos(a)};
}
export function local(l,p){
  const pt=rotate(p,center(l),-l.rotation);
  const x=(pt.x-l.x)/l.width,y=(pt.y-l.y)/l.height;
  return {x:l.flipX?1-x:x,y:l.flipY?1-y:y};
}
export function position(g,l){
  const c=center(l);
  g.translate(c.x,c.y);g.rotate(radians(l.rotation));
  g.scale(l.flipX?-1:1,l.flipY?-1:1);g.translate(-l.width/2,-l.height/2);
}
export function corners(l){
  const c=center(l);
  return [[0,0],[1,0],[1,1],[0,1]].map(([x,y])=>rotate({x:l.x+x*l.width,y:l.y+y*l.height},c,l.rotation));
}
export function bounds(layers){
  const pts=layers.flatMap(corners),xs=pts.map(p=>p.x),ys=pts.map(p=>p.y);
  const x=Math.min(...xs),y=Math.min(...ys);
  return {x,y,width:Math.max(...xs)-x,height:Math.max(...ys)-y};
}

function vector(g,l){
  if(l.type==='path')return drawPath(g,l);
  const w=l.width,h=l.height;
  g.fillStyle=g.strokeStyle=l.color;
  if(l.type==='text'){
    const lines=rows(l),box=textSize(l);
    g.font=font(l);g.textAlign=l.align;g.textBaseline='middle';
    const scale=h/box.height,span=w/scale,px=Math.min(span/4,l.fontSize*.1);
    const x=l.align==='center'?span/2:l.align==='right'?span-px:px;
    g.save();g.scale(scale,scale);
    for(const [i,s] of lines.entries())g.fillText(s,x,(i+.5)*l.fontSize*1.3,span-px*2);
    g.restore();
    return;
  }
  const line=l.type==='line'||l.type==='arrow';
  const size=Math.min(l.size,Math.min(w,h)),pad=l.fill?0:size/2;
  g.lineCap=g.lineJoin='round';
  if(l.dashed)g.setLineDash([size*3,size*2]);
  if(l.type==='polygon'){
    g.lineWidth=l.size;g.beginPath();
    for(const [i,[x,y]] of l.points.entries()){
      if(!i)g.moveTo(x*w,y*h);else g.lineTo(x*w,y*h);
    }
    g.closePath();if(l.fill)g.fill();else g.stroke();return;
  }
  if(line){
    const x=w-size/2,y=h/2;
    g.lineWidth=size;g.beginPath();g.moveTo(size/2,y);g.lineTo(x,y);g.stroke();
    if(l.type==='arrow'){
      const head=Math.min(h/2,w*.48,Math.max(5,l.size*2.6));
      g.beginPath();g.moveTo(w,y);g.lineTo(x-head,y-head);g.lineTo(x-head,y+head);g.closePath();g.fill();
    }
    return;
  }
  g.lineWidth=size;g.beginPath();
  if(l.type==='ellipse')g.ellipse(w/2,h/2,Math.max(0,w/2-pad),Math.max(0,h/2-pad),0,0,2*Math.PI);
  else if(l.radius&&g.roundRect)g.roundRect(pad,pad,w-pad*2,h-pad*2,Math.min(l.radius,w/2-pad,h/2-pad));
  else g.rect(pad,pad,w-pad*2,h-pad*2);
  if(l.fill)g.fill();else g.stroke();
}

export function resolution(l){
  if(l.bitmap)return {width:l.bitmap.width,height:l.bitmap.height};
  const k=Math.min(1,16384/l.width,16384/l.height,Math.sqrt(32000000/(l.width*l.height)));
  return {width:Math.max(1,Math.floor(l.width*k)),height:Math.max(1,Math.floor(l.height*k))};
}
function raster(l){
  const {width,height}=resolution(l);
  const image=surface(width,height),g=ctx(image);
  if(l.bitmap)g.drawImage(l.bitmap,0,0);
  else {g.save();g.scale(width/l.width,height/l.height);vector(g,l);g.restore()}
  if(l.mask){
    g.globalCompositeOperation='destination-in';g.drawImage(l.mask,0,0,width,height);
    g.globalCompositeOperation='source-over';
  }
  return image;
}
function filter(l){
  return 'brightness('+l.brightness+'%) contrast('+l.contrast+'%) saturate('+l.saturation+'%) hue-rotate('+l.hue+'deg)';
}

// Adjustment layers operate on the running composite, never its stored layers.
// Apply the same coverage to the old (out) and adjusted (in) pixels so a
// semi-transparent input stays semi-transparent under the normal blend mode.
function adjustment(g,l,adjust){
  if(!adjust&&l.blend==='source-over')return;
  const {width,height}=g.canvas;
  let filtered;
  if('filter' in g){
    filtered=surface(width,height);
    const f=ctx(filtered);
    if(adjust)f.filter=filter(l);
    f.drawImage(g.canvas,0,0);
  }else filtered=tone(g.canvas,l);
  const whole=!l.mask&&l.x===0&&l.y===0&&l.width===width&&l.height===height&&!l.rotation;
  if(whole&&l.blend==='source-over'&&l.opacity===1){
    g.clearRect(0,0,width,height);g.drawImage(filtered,0,0);return;
  }
  const coverage=surface(width,height),mask=ctx(coverage);
  mask.globalAlpha=l.opacity;position(mask,l);
  if(l.mask)mask.drawImage(l.mask,0,0,l.width,l.height);
  else mask.fillRect(0,0,l.width,l.height);
  const f=ctx(filtered);
  f.filter='none';f.globalCompositeOperation='destination-in';f.drawImage(coverage,0,0);
  if(l.blend==='source-over'){
    g.globalCompositeOperation='destination-out';g.drawImage(coverage,0,0);
    g.globalCompositeOperation='lighter';
  }else g.globalCompositeOperation=l.blend;
  g.drawImage(filtered,0,0);
}
export function draw(g,l,isolated=false){
  if(!isolated&&(!l.visible||!l.opacity))return;
  const adjust=l.brightness!==100||l.contrast!==100||l.saturation!==100||l.hue!==0;
  g.save();
  try{
    if(l.type==='adjustment'){adjustment(g,l,adjust);return}
    g.globalAlpha=l.opacity;
    if(!isolated)g.globalCompositeOperation=l.blend;
    position(g,l);
    let image=l.mask?raster(l):l.bitmap;
    if(adjust){
      if('filter' in g){
        g.filter=filter(l);
        if(!image)image=raster(l);
      }else image=tone(image||raster(l),l);
    }
    if(image)g.drawImage(image,0,0,l.width,l.height);
    else vector(g,l);
  }finally{g.restore()}
}
export function hit(l,p){
  if(!l.visible||!l.opacity)return false;
  const {x,y}=local(l,p);
  if(x<0||y<0||x>1||y>1)return false;
  const covers=c=>!c||ctx(c).getImageData(Math.min(c.width-1,Math.floor(x*c.width)),Math.min(c.height-1,Math.floor(y*c.height)),1,1).data[3]>0;
  if(!covers(l.mask)||!covers(l.bitmap))return false;
  if(l.type==='polygon'){
    let inside=false;
    for(let i=0,j=l.points.length-1;i<l.points.length;j=i++){
      const [a,b]=l.points[i],[c,d]=l.points[j];
      if((b>y)!==(d>y)&&x<(c-a)*(y-b)/(d-b)+a)inside=!inside;
    }
    return inside;
  }
  if(l.type==='ellipse')return (x-.5)**2+(y-.5)**2<=.25;
  return true;
}

export const maxLayers=256;
// Keep the project format independent of the encrypted outer container. Data
// URLs are strictly local PNG bytes, never passed to a URL/network loader.
const prefix='data:image/png;base64,';
export function encode(state,width,height){
  const png=c=>{
    if(!c)return null;
    const data=c.toDataURL('image/png');
    check(data.startsWith(prefix),'圖片太大，無法儲存圖層。');
    return data;
  };
  return {version:1,width,height,activeId:state.activeId,
    layers:state.layers.map(l=>({...l,bitmap:png(l.bitmap),mask:png(l.mask)}))};
}
export async function restoreRecord(data){
  check(data?.version===1&&Array.isArray(data.layers)&&data.layers.length<=maxLayers);
  dimensions(data.width,data.height);
  const ids=new Set(),layers=[],options=defaults();
  let pixels=0,bytes=0;
  async function read(png){
    check(typeof png==='string'&&png.startsWith(prefix+'iVBORw0KGgo')&&png.length<90000000);
    bytes+=png.length;check(bytes<=256*1024*1024,'圖層檔案超出可讀取容量。');
    const raw=atob(png.slice(prefix.length));
    const b=new Uint8Array(raw.length);
    for(let i=0;i<b.length;i++)b[i]=raw.charCodeAt(i);
    const view=new DataView(b.buffer);
    check(b.length>32);
    const w=view.getUint32(16),h=view.getUint32(20);
    dimensions(w,h);pixels+=w*h;
    check(pixels<=160000000,'圖層像素總數過大。');
    const bitmap=await decode(new Blob([b],{type:'image/png'}));
    try{return copy(bitmap)}finally{bitmap.close()}
  }
  for(const obj of data.layers){
    check(obj&&typeof obj.id==='string'&&/^l[1-9]\d{0,8}$/.test(obj.id)&&!ids.has(obj.id));
    ids.add(obj.id);
    one(obj.type,types);
    const raster=obj.type==='image'||obj.type==='paint';
    check(raster?typeof obj.bitmap==='string':obj.bitmap===null);
    const l=record(obj.id,obj.type,obj,options,raster?await read(obj.bitmap):null);
    if(obj.group!=null){
      check(typeof obj.group==='string'&&/^g[1-9]\d{0,8}$/.test(obj.group));l.group=obj.group;
    }
    if(obj.mask!=null)l.mask=await read(obj.mask);
    layers.push(l);
  }
  check(layers.length?ids.has(data.activeId):data.activeId==null);
  return {width:data.width,height:data.height,layers,activeId:data.activeId??null};
}

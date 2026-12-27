import {draw,surface,textSize} from './layers-model.js';
import {paintLayers,hasEffects} from './effects.js';
import {tracePath,mapNodes} from './vector-path.js';

const ns='http://www.w3.org/2000/svg';
const fmt=n=>Number(n.toFixed(5));
function node(parent,tag,attrs,text){
 const el=parent.ownerDocument.createElementNS(ns,tag);
 for(const [k,v] of Object.entries(attrs))if(v!=null)el.setAttribute(k,typeof v==='number'?fmt(v):v);
 if(text!=null)el.textContent=text.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g,'');
 parent.append(el);
 return el;
}
function geometry(l){
 const c=new DOMMatrix().translate(l.x+l.width/2,l.y+l.height/2).rotate(l.rotation)
  .scale(l.flipX?-1:1,l.flipY?-1:1).translate(-l.width/2,-l.height/2);
 return 'matrix('+[c.a,c.b,c.c,c.d,c.e,c.f].map(fmt).join(' ')+')';
}
function pathData(l){
 const parts=[];
 tracePath({
  moveTo:(x,y)=>parts.push('M',fmt(x),fmt(y)),
  bezierCurveTo:(...p)=>parts.push('C',...p.map(fmt)),closePath:()=>parts.push('Z')
 },mapNodes(l.nodes,(x,y)=>[x*l.width,y*l.height]),l.stops);
 return parts.join(' ');
}
function appendVector(root,l){
 const {width:w,height:h,color,opacity}=l;
 const base={transform:geometry(l),opacity};
 const size=['path','polygon'].includes(l.type)?l.size:Math.min(l.size,w,h);
 const pad=l.fill?0:size/2;
 const line={fill:'none',stroke:color,'stroke-width':size,'stroke-linecap':'round','stroke-linejoin':'round',
  'stroke-dasharray':l.dashed?fmt(size*3)+' '+fmt(size*2):null};
 const attrs={...base,...(l.fill?{fill:color}:line)};
 if(l.type==='path')node(root,'path',{...attrs,d:pathData(l),'fill-rule':l.evenOdd?'evenodd':'nonzero'});
 else if(l.type==='polygon')node(root,'polygon',{...attrs,points:l.points.map(([x,y])=>[fmt(x*w),fmt(y*h)].join(',')).join(' ')});
 else if(l.type==='rect')node(root,'rect',{...attrs,x:pad,y:pad,width:w-pad*2,height:h-pad*2,rx:Math.min(l.radius,w/2-pad,h/2-pad)});
 else if(l.type==='ellipse')node(root,'ellipse',{...attrs,cx:w/2,cy:h/2,rx:w/2-pad,ry:h/2-pad});
 else if(l.type==='line'||l.type==='arrow'){
  const x=w-size/2,y=h/2;
  node(root,'line',{...base,...line,x1:size/2,x2:x,y1:y,y2:y});
  if(l.type==='arrow'){
   const head=Math.min(h/2,w*.48,Math.max(5,l.size*2.6));
   node(root,'polygon',{...base,fill:color,points:[w,y,x-head,y-head,x-head,y+head].map(fmt).join(' ')});
  }
 }else if(l.type==='text'){
  const scale=h/textSize(l).height,span=w/scale,pad=Math.min(span/4,l.fontSize*.1);
  const align={left:'start',center:'middle',right:'end'}[l.align];
  const x=l.align==='center'?span/2:l.align==='right'?span-pad:pad;
  const g=surface(1,1).getContext('2d');
  g.font=(l.italic?'italic ':'')+(l.bold?'bold ':'')+l.fontSize+'px '+l.fontFamily;
  l.text.split(/\r\n?|\n/).forEach((s,i)=>{
   if(!s)return;
   const limit=span-pad*2;
   const fit=g.measureText(s).width>limit?{'textLength':limit,'lengthAdjust':'spacingAndGlyphs'}:{};
   node(root,'text',{...base,transform:base.transform+' scale('+scale+')',fill:color,x,y:(i+.5)*l.fontSize*1.3,
    'font-family':l.fontFamily,'font-size':l.fontSize,'font-weight':l.bold?'bold':'normal',
    'font-style':l.italic?'italic':'normal','dominant-baseline':'central','text-anchor':align,'white-space':'pre',...fit},s);
  });
 }
}
function empty(c){
 const g=c.getContext('2d');
 for(let y=0;y<c.height;y+=128){
  const data=g.getImageData(0,y,c.width,Math.min(128,c.height-y)).data;
  for(let i=3;i<data.length;i+=4)if(data[i])return false;
 }
 return true;
}
export function exportSVG(e){
 const root=document.implementation.createDocument(ns,'svg',null).documentElement;
 const {width,height,layers}=e;
 root.setAttribute('width',width);root.setAttribute('height',height);
 root.setAttribute('viewBox','0 0 '+width+' '+height);
 let merged=-1,bitmaps=0;
 function picture(f){
  // Only embed canvas-visible pixels. Hidden layers, masked-out pixels,
  // off-canvas bitmap areas, editor chrome and project data never leave here.
  const canvas=surface(width,height);
  try{
   f(canvas.getContext('2d'));
   if(empty(canvas))return;
   const href=canvas.toDataURL('image/png');
   if(!href.startsWith('data:image/png;base64,'))throw Error('圖片過大，請縮小後再匯出 SVG。');
   node(root,'image',{width,height,href});bitmaps++;
  }finally{canvas.width=canvas.height=1}
 }
 for(const [i,l] of layers.entries()){
  if(l.visible&&l.opacity&&(l.type==='adjustment'||l.blend!=='source-over'))merged=i;
 }
 if(merged>=0){
  while(layers[merged+1]?.clipped)merged++;
  picture(g=>paintLayers(g,layers.slice(0,merged+1),draw));
 }
 for(let i=merged+1;i<layers.length;){
  const l=layers[i];let end=i+1;
  while(layers[end]?.clipped)end++;
  if(l.visible&&l.opacity&&!l.clipped){
   if(l.bitmap||l.mask||hasEffects(l)||end>i+1||l.brightness!==100||l.contrast!==100||l.saturation!==100||l.hue!==0)
    picture(g=>paintLayers(g,layers.slice(i,end),draw));
   else appendVector(root,l);
  }
  i=end;
 }
 const blob=new Blob([new XMLSerializer().serializeToString(root)],{type:'image/svg+xml'});
 const notice=bitmaps?'已匯出 SVG，點陣、遮罩與相依特效已轉為內嵌 PNG。':'已匯出 SVG 向量圖。';
 return {blob,notice};
}

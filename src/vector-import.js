// Parse an inert XML document, then construct only whitelisted layer records.
// Never mount user elements or ask the browser to load an SVG or a URL.
import {decode} from './engine.js';
import {surface,textSize} from './layers-model.js';
import {fitPath,mapNodes,dot,maxNodes,requirePath as check} from './vector-path.js';
import {parsePath,transforms,numbers} from './vector-parse.js';
const bad='無法讀取 SVG，請檢查尺寸、座標與格式。';
const unsupported='SVG 含不支援的元件、外部資源、樣式或特效。請先轉為一般路徑。';
const attributes=new Set(('fill stroke stroke-width opacity fill-opacity stroke-opacity stroke-dasharray fill-rule '+
 'font-size font-family font-style font-weight text-anchor dominant-baseline color visibility display '+
 'stroke-linecap stroke-linejoin stroke-miterlimit white-space').split(' '));
const shapes=new Set(['g','path','polyline','polygon','line','rect','circle','ellipse','text','image']);
const str=(el,name,d='')=>el.getAttribute(name)??d;
const num=(v,d=0)=>{
 if(v==null||v==='')return d;
 check(typeof v==='number'||/^[-+]?(?:\d*\.\d+|\d+\.?)(?:[Ee][+-]?\d+)?(?:px)?$/.test(v.trim()),bad);
 const n=parseFloat(v);check(Number.isFinite(n)&&Math.abs(n)<=1e7,bad);return n;
};
const attr=(el,k,d)=>num(el.getAttribute(k),d);
const alpha=v=>{const a=num(v,1);check(a>=0&&a<=1,bad);return a};
function presentation(el,parent){
 const values={...parent};let opacity=1;
 function add(name,value){
  const k=name.toLowerCase();
  if(k==='opacity')opacity=alpha(value);
  else if(attributes.has(k))values[k]=value;
 }
 for(const a of el.attributes){
  const k=a.localName.toLowerCase(),v=a.value;
  if(k==='href'){
   check(el.localName==='image'&&v.startsWith('data:image/png;base64,'),unsupported);
   continue;
  }
  check(!k.startsWith('on')&&!['src','base','formaction','mask','filter','clip-path','class','transform-origin','pathlength','vector-effect'].includes(k)&&
   !/url\s*\(|@import|expression\s*\(|\\/i.test(v),unsupported);
  if(k!=='style')add(k,v);
 }
 for(const entry of str(el,'style').split(';'))if(entry.trim()){
  const pair=entry.split(':');check(pair.length===2,unsupported);
  const key=pair[0].trim().toLowerCase();check(attributes.has(key),unsupported);
  add(key,pair[1].trim());
 }
 values.opacity=parent.opacity*opacity;
 return values;
}
function color(s,g){
 check(typeof s==='string'&&s.length<=80&&/^(?:#[a-f0-9]{3,8}|[a-z]+|(?:rgb|hsl)a?\([\d.%+,\s/-]+\))$/i.test(s),unsupported);
 g.fillStyle='black';g.fillStyle=s;const a=g.fillStyle;
 g.fillStyle='white';g.fillStyle=s;check(g.fillStyle===a,bad);
 if(/^#[a-f\d]{6}$/i.test(a))return [a,1];
 g.clearRect(0,0,1,1);g.fillRect(0,0,1,1);
 const [r,b,c,d]=g.getImageData(0,0,1,1).data;
 return ['#'+[r,b,c].map(v=>v.toString(16).padStart(2,'0')).join(''),d/255];
}
function sourcePath(el){
 const tag=el.localName;
 if(tag==='path')return parsePath(str(el,'d'));
 const path=(nodes,closed)=>({nodes,stops:[[nodes.length,closed]]});
 if(tag==='line')return path([dot(attr(el,'x1'),attr(el,'y1')),dot(attr(el,'x2'),attr(el,'y2'))],false);
 if(tag==='polygon'||tag==='polyline'){
  const list=numbers(str(el,'points'),2*maxNodes);
  check(list.length>=4&&list.length%2===0,bad);
  const nodes=[];for(let i=0;i<list.length;i+=2)nodes.push(dot(list[i],list[i+1]));
  return path(nodes,tag==='polygon');
 }
 if(tag==='rect'){
  const x=attr(el,'x'),y=attr(el,'y'),w=attr(el,'width'),h=attr(el,'height');
  check(w>0&&h>0,bad);
  const u=Math.min(w/2,attr(el,'rx',attr(el,'ry'))),v=Math.min(h/2,attr(el,'ry',attr(el,'rx')));
  if(!u||!v)return path([dot(x,y),dot(x+w,y),dot(x+w,y+h),dot(x,y+h)],true);
  const a='A'+u+' '+v+' 0 0 1 ';
  return parsePath('M'+(x+u)+' '+y+'H'+(x+w-u)+a+(x+w)+' '+(y+v)+'V'+(y+h-v)+a+
   (x+w-u)+' '+(y+h)+'H'+(x+u)+a+x+' '+(y+h-v)+'V'+(y+v)+a+(x+u)+' '+y+'Z');
 }
 const x=attr(el,'cx'),y=attr(el,'cy'),a=attr(el,'rx',attr(el,'r')),b=attr(el,'ry',attr(el,'r'));
 check(a>0&&b>0,bad);
 return parsePath('M'+(x+a)+' '+y+'A'+a+' '+b+' 0 0 1 '+(x-a)+' '+y+'A'+a+' '+b+' 0 0 1 '+(x+a)+' '+y+'Z');
}
function frame(m,x,y,w,h){
 const a=Math.hypot(m.a,m.b),b=Math.hypot(m.c,m.d);
 check(a>0&&b>0&&Math.abs(m.a*m.c+m.b*m.d)<a*b*.0001,unsupported);
 const center=m.transformPoint({x:x+w/2,y:y+h/2});
 return {x:center.x-w*a/2,y:center.y-h*b/2,width:w*a,height:h*b,
  rotation:Math.atan2(m.b,m.a)*180/Math.PI,flipY:m.a*m.d<m.c*m.b};
}
const xmlns='http://www.w3.org/2000/svg';
export async function importSVG(e,file){
 check(file?.size&&file.size<=64*1024*1024,'SVG 檔案大小需介於 1 位元組至 64 MiB。');
 const xml=(await file.text()).trim().replace(/^<\?xml\s[^?>]*\?>/i,'');
 check(!/<!DOCTYPE|<!ENTITY|<\?|<!\[CDATA/i.test(xml),unsupported);
 const doc=new DOMParser().parseFromString(xml,'application/xml'),root=doc.documentElement;
 check(root?.localName==='svg'&&!doc.querySelector('parsererror'),bad);
 check(doc.getElementsByTagName('*').length<=2048,'SVG 元件數量過多，請先簡化。');
 const vb=numbers(str(root,'viewBox'),4);check([0,4].includes(vb.length),bad);
 const [ox,oy,w,h]=vb.length?vb:[0,0,attr(root,'width',e.width),attr(root,'height',e.height)];
 check(w>0&&h>0,bad);
 const scale=Math.min(1,e.width/w,e.height/h);
 const base=new DOMMatrix().translate((e.width-w*scale)/2,(e.height-h*scale)/2).scale(scale).translate(-ox,-oy);
 const palette=surface(1,1).getContext('2d',{willReadFrequently:true});
 const add=[],seen=[],warnings=new Set();let pixels=0,points=0;
 const enqueue=(type,props,image=null)=>{
  check(add.length+e.layers.length<256,'圖層過多，匯入後不可超過 256 層。');
  check([props.x,props.y,props.width,props.height].every(v=>Number.isFinite(v)&&Math.abs(v)<=65536),bad);
  add.push({type,props,image});
 };
 async function visit(el,parent,transform,depth){
  const tag=el.localName;
  check(depth<48&&(!el.namespaceURI||el.namespaceURI===xmlns),unsupported);
  if(['title','desc','metadata'].includes(tag)){check(!el.children.length,unsupported);return}
  check(el===root||shapes.has(tag),unsupported);
  const values=presentation(el,parent);
  const m=transform.multiply(transforms(str(el,'transform')));
  const hidden=values.display==='none'||values.visibility==='hidden'||!values.opacity;
  if(tag==='g'||el===root){
   for(const child of el.children)await visit(child,values,m,depth+1);
   return;
  }
  check(!el.children.length,unsupported);
  if(hidden)return;
  const name=str(el,'id').slice(0,120)||'SVG '+({image:'圖片',text:'文字'}[tag]||'路徑');
  if(tag==='image'){
   const href=str(el,'href',str(el,'xlink:href'));
   check(/^data:image\/png;base64,iVBORw0KGgo[A-Za-z0-9+/]+=*$/.test(href),unsupported);
   const raw=atob(href.slice(22));
   check(raw.length>32,bad);
   const data=Uint8Array.from(raw,c=>c.charCodeAt(0)),v=new DataView(data.buffer);
   pixels+=v.getUint32(16)*v.getUint32(20);check(pixels<=64000000,'SVG 內嵌圖片總像素過大。');
   const image=await decode(new Blob([data],{type:'image/png'}));seen.push(image);
   const w=attr(el,'width',image.width),h=attr(el,'height',image.height);check(w>0&&h>0,bad);
   enqueue('image',{...frame(m,attr(el,'x'),attr(el,'y'),w,h),name,opacity:values.opacity},image);
   return;
  }
  const path=tag==='text'?null:sourcePath(el);
  if(path){
   points+=path.nodes.length;check(points<=65536,'SVG 節點過多，請先簡化。');
   path.nodes=mapNodes(path.nodes,(x,y)=>[m.a*x+m.c*y+m.e,m.b*x+m.d*y+m.f]);
  }
  for(const fill of [true,false]){
   if(fill&&tag==='line')continue;
   const k=fill?'fill':'stroke',ink=values[k];
   if(ink==='none')continue;
   const [rgb,a]=color(ink==='currentColor'?values.color:ink,palette);
   const opacity=values.opacity*a*alpha(values[k+'-opacity']);
   if(!opacity)continue;
   if(tag==='text'){
    check(fill,unsupported);
    const text=el.textContent;if(!text)continue;
    const fontFamily=values['font-family']?.replace(/['"]/g,'')||'sans-serif';
    check(fontFamily.length<=120&&!/[;{}()\\\r\n]/.test(fontFamily)&&text.length<=32000,unsupported);
    const fontSize=num(values['font-size'],16);check(fontSize>0&&fontSize<=2048,bad);
    const align=({middle:'center',end:'right'})[values['text-anchor']]||'left';
    const props={name,text,fontFamily,fontSize,bold:values['font-weight']==='bold'||+values['font-weight']>=600,
     italic:values['font-style']==='italic',align,color:rgb,opacity};
    const box=textSize(props),pad=fontSize*.1;
    const width=el.hasAttribute('textLength')?attr(el,'textLength')+2*pad:box.width;
    const x=attr(el,'x')-(align==='center'?width/2:align==='right'?width-pad:pad);
    const y=attr(el,'y')-(['middle','central'].includes(values['dominant-baseline'])?box.height/2:fontSize);
    enqueue('text',{...props,...frame(m,x,y,width,box.height)});continue;
   }
   const size=fill?1:num(values['stroke-width'],1)*Math.sqrt(Math.abs(m.a*m.d-m.b*m.c));
   if(size<=0)continue;
   const dashed=!fill&&!!values['stroke-dasharray']&&values['stroke-dasharray']!=='none';
   if(size<1||size>1024||dashed||!fill&&values['stroke-linecap']!=='round')warnings.add('線寬、虛線及端點已依工具規格調整');
   const geom=fitPath(path.nodes,path.stops,fill?0:size/2);
   enqueue('path',{...geom,fill,dashed,name,color:rgb,opacity,size,evenOdd:values['fill-rule']==='evenodd'});
  }
 }
 try{
  await visit(root,{opacity:1,fill:'black',stroke:'none',color:'black'},base,0);
  check(add.length,'SVG 沒有可匯入的可見圖形。');
  e.batch(()=>{for(const {type,props,image} of add)e.add(type,props,image)});
  return ['已匯入 '+add.length+' 個 SVG 圖層',...warnings].join('。');
 }finally{for(const bitmap of seen)bitmap.close()}
}

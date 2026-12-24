import {$,number,button,dialog} from './ui.js';
import {t} from './i18n.js';

const clip=(v,a,b)=>Math.max(a,Math.min(b,v));
const full={x:0,y:0,w:1,h:1};
// Map the normalized source rectangle to/from the displayed clockwise orientation.
function rotate(rect,angle){
  let {x,y,w,h}=rect;
  for(let i=0;i<angle;i+=90)[x,y,w,h]=[1-y-h,x,h,w];
  return {x:Math.max(0,x),y:Math.max(0,y),w,h};
}
export function cropEditor(commit){
  const canvas=$('selection'), g=canvas.getContext('2d');
  const panel=dialog('cropper',t('crop'),()=>{bitmap=null;drag=null;canvas.width=canvas.height=1;});
  const fields={},presets=new Map();
  let bitmap,angle,W,H,r,ratio,drag;
  const dims=()=>({x:W,y:H,w:W,h:H});
  const shade=getComputedStyle(document.documentElement);
  const paint=name=>shade.getPropertyValue('--cl-'+name);
  function draw(){
    if(!bitmap) return;
    const {width:w,height:h}=canvas;
    g.clearRect(0,0,w,h);
    g.save();
    g.translate(w/2,h/2);
    g.rotate(angle*Math.PI/180);
    const [a,b]=angle%180?[h,w]:[w,h];
    g.drawImage(bitmap,-a/2,-b/2,a,b);
    g.restore();
    const unit=w/(canvas.getBoundingClientRect().width||w);
    const x=r.x/W*w,y=r.y/H*h,sw=r.w/W*w,sh=r.h/H*h;
    g.fillStyle=paint('bg-overlay');
    g.beginPath();g.rect(0,0,w,h);g.rect(x,y,sw,sh);g.fill('evenodd');
    g.strokeStyle=paint('paper');
    g.lineWidth=unit*1.5;
    g.strokeRect(x,y,sw,sh);
    g.lineWidth=unit;
    g.globalAlpha=.62;
    for(const i of [1/3,2/3]){
      g.beginPath();g.moveTo(x+sw*i,y);g.lineTo(x+sw*i,y+sh);
      g.moveTo(x,y+sh*i);g.lineTo(x+sw,y+sh*i);g.stroke();
    }
    g.globalAlpha=1;
    g.fillStyle=paint('paper');g.strokeStyle=paint('teal-800');g.lineWidth=2*unit;
    for(const px of [x,x+sw])for(const py of [y,y+sh]){
      g.beginPath();g.arc(px,py,7*unit,0,2*Math.PI);g.fill();g.stroke();
    }
    canvas.setAttribute('aria-label',t('rect',r));
    for(const [key,c] of Object.entries(fields))c.setValue(r[key]);
    for(const [k,c] of presets)c.element.setAttribute('aria-pressed',String(k===ratio));
  }
  function fit(w,h,maxW,maxH){
    if(ratio){
      w=Math.min(w,h*ratio,maxW,maxH*ratio);
      h=w/ratio;
    }
    return {w:clip(Math.round(w),1,maxW),h:clip(Math.round(h),1,maxH)};
  }
  function setRatio(k){
    ratio=k;
    if(k){
      const {w,h}=fit(W,H,W,H);
      r={x:Math.floor((W-w)/2),y:Math.floor((H-h)/2),w,h};
    }
    draw();
  }
  function change(k,value){
    if(!bitmap||!Number.isInteger(value))return draw();
    if(k==='x'||k==='y'){
      r[k]=clip(value,0,k==='x'?W-r.w:H-r.h);
    }else{
      const w=k==='w'?value:(ratio?value*ratio:r.w);
      const h=k==='h'?value:(ratio?value/ratio:r.h);
      Object.assign(r,fit(w,h,W-r.x,H-r.y));
    }
    draw();
  }
  for(const [i,[k,name]] of [[0,t('free')],[1,'1:1'],[4/3,'4:3'],[16/9,'16:9'],[3/4,'3:4']].entries()){
    presets.set(k,button('ratios','ratio'+i,name,()=>setRatio(k)));
  }
  for(const [key,id] of Object.entries({x:'left',y:'top',w:'cw',h:'ch'})){
    const host=document.createElement('div');
    host.textContent=t(id);
    $('pixels').append(host);
    fields[key]=number(host,t(id),1,['w','h'].includes(key)?1:0,v=>change(key,v));
    fields[key].input.id='pixel-'+key;
  }
  button('cropReset','full',t('full'),()=>{r={x:0,y:0,w:W,h:H};setRatio(0);},'refresh');
  button('confirmCrop','closeCrop',t('cancel'),()=>panel.close());
  button('confirmCrop','applyCrop',t('confirm'),()=>{
    const n={};
    for(const [k,d] of Object.entries(dims()))n[k]=r[k]/d;
    const crop=r.w===W&&r.h===H?null:rotate(n,360-angle);
    panel.close();
    commit(crop);
  },'check','primary');
  function point(e){
    const box=canvas.getBoundingClientRect();
    return {x:clip(Math.round((e.clientX-box.left)*W/box.width),0,W),
      y:clip(Math.round((e.clientY-box.top)*H/box.height),0,H),
      rx:22*W/box.width,ry:22*H/box.height};
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!e.isPrimary||e.button!==0)return;
    const {x,y,rx,ry}=point(e);
    const left=x<r.x+r.w/2,top=y<r.y+r.h/2;
    const corner=Math.abs(x-(left?r.x:r.x+r.w))<rx&&Math.abs(y-(top?r.y:r.y+r.h))<ry;
    const move=!corner&&x>=r.x&&x<=r.x+r.w&&y>=r.y&&y<=r.y+r.h;
    drag={id:e.pointerId,x,y,start:{...r},move,corner,left,top};
    canvas.setPointerCapture(e.pointerId);
  });
  canvas.addEventListener('pointermove',e=>{
    if(!drag||e.pointerId!==drag.id)return;
    const {x,y}=point(e),s=drag.start;
    if(drag.move){
      r.x=clip(s.x+x-drag.x,0,W-s.w);r.y=clip(s.y+y-drag.y,0,H-s.h);
    }else{
      const ax=drag.corner?s.x+(drag.left?s.w:0):drag.x;
      const ay=drag.corner?s.y+(drag.top?s.h:0):drag.y;
      const l=drag.corner?drag.left:x<ax, u=drag.corner?drag.top:y<ay;
      const {w,h}=fit(l?ax-x:x-ax,u?ay-y:y-ay,l?ax:W-ax,u?ay:H-ay);
      r={x:clip(l?ax-w:ax,0,W-1),y:clip(u?ay-h:ay,0,H-1),w,h};
    }
    draw();
  });
  canvas.addEventListener('lostpointercapture',()=>{drag=null;});
  canvas.addEventListener('keydown',e=>{
    const dir={ArrowLeft:[-1,0],ArrowRight:[1,0],ArrowUp:[0,-1],ArrowDown:[0,1]}[e.key];
    if(!dir)return;
    e.preventDefault();
    const step=e.shiftKey?10:1;
    r.x=clip(r.x+dir[0]*step,0,W-r.w);r.y=clip(r.y+dir[1]*step,0,H-r.h);
    draw();
  });
  return (source,item)=>{
    bitmap=source;angle=item.rotation;ratio=0;
    [W,H]=angle%180?[source.height,source.width]:[source.width,source.height];
    const scale=1500/Math.max(W,H);
    canvas.width=Math.max(1,Math.round(W*scale));
    canvas.height=Math.max(1,Math.round(H*scale));
    const n=rotate(item.crop||full,angle);
    const x=clip(Math.round(n.x*W),0,W-1),y=clip(Math.round(n.y*H),0,H-1);
    r={x,y,w:clip(Math.round((n.x+n.w)*W)-x,1,W-x),h:clip(Math.round((n.y+n.h)*H)-y,1,H-y)};
    panel.showModal();
    draw();
    canvas.focus();
  };
}

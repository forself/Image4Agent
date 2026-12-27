// Document-space selections use 1 byte per pixel, including feather coverage.
// The editor's rectangle API remains available as a tight crop for OCR.
import {ctx,check,clip,surface} from './layers-model.js';
import {contiguousMask} from './layers-pixels.js';

const cache=new WeakMap();

function fromMask(mask,w,h){
  let left=w,right=0,top=h,bottom=0;
  for(let y=0;y<h;y++){
    let x=0;
    const offset=y*w;
    while(x<w&&!mask[offset+x])x++;
    if(x===w)continue;
    left=Math.min(left,x);top=Math.min(top,y);bottom=y+1;
    x=w-1;
    while(x>=0&&!mask[offset+x])x--;
    right=Math.max(right,x+1);
  }
  return right>left?{x:left,y:top,width:right-left,height:bottom-top,mask}:null;
}
function bytes(area,w,h){
  if(area.mask)return area.mask.slice();
  const out=new Uint8Array(w*h);
  for(let y=area.y;y<area.y+area.height;y++){
    const start=y*w+area.x;
    out.fill(255,start,start+area.width);
  }
  return out;
}
export function wandSelection(canvas,p,tolerance){
  const {width:w,height:h}=canvas;
  const region=contiguousMask(canvas,p.x,p.y,tolerance);
  if(!region)return null;
  const {mask}=region;
  for(let i=0;i<mask.length;i++)mask[i]=mask[i]===2?255:0;
  return fromMask(mask,w,h);
}
export function lassoSelection(points,w,h){
  check(points?.length>=3,'請沿著要選取的範圍拖動畫筆。');
  const path=new Path2D();
  let x0=w,y0=h,x1=0,y1=0;
  for(const p of points){
    x0=Math.min(x0,p.x);y0=Math.min(y0,p.y);
    x1=Math.max(x1,p.x);y1=Math.max(y1,p.y);
    path.lineTo(p.x,p.y);
  }
  path.closePath();
  x0=clip(Math.floor(x0),0,w);x1=clip(Math.ceil(x1),0,w);
  y0=clip(Math.floor(y0),0,h);y1=clip(Math.ceil(y1),0,h);
  check(x1>x0&&y1>y0,'套索必須圈住畫布內的範圍。');
  const width=x1-x0,rows=Math.min(y1-y0,Math.ceil(524288/width));
  const mask=new Uint8Array(w*h),part=surface(width,rows),g=ctx(part);
  for(let row=y0;row<y1;row+=rows){
    g.setTransform(1,0,0,1,-x0,-row);
    g.clearRect(x0,row,width,rows);g.fill(path,'evenodd');
    const nr=Math.min(rows,y1-row),data=g.getImageData(0,0,width,nr).data;
    for(let y=0,i=3;y<nr;y++){
      for(let x=0,j=(row+y)*w+x0;x<width;x++,i+=4)mask[j++]=data[i];
    }
  }
  part.width=1;
  const result=fromMask(mask,w,h);
  check(result,'請圈選較大的範圍。');
  return result;
}

export function invertSelection(area,w,h){
  if(!area)return {x:0,y:0,width:w,height:h};
  const data=bytes(area,w,h);
  for(let i=0;i<data.length;i++)data[i]=255-data[i];
  const result=fromMask(data,w,h);
  if(result&&area.core){
    const core=invertSelection(area.core,w,h);
    if(core){result.core=core;result.feather=area.feather}
  }
  return result;
}

// Two sliding averages in each direction form a compact feather profile.
// Replicating the edges keeps a selection flush with the canvas perimeter.
function featherAxis(alpha,w,h,vertical,r){
  if(!r)return;
  const stride=vertical?w:1,length=vertical?h:w,lines=vertical?w:h;
  const buf=new Uint8Array(length),span=r*2+1;
  for(let line=0;line<lines;line++){
    const offset=vertical?line:line*w;
    for(let x=0,k=offset;x<length;x++,k+=stride)buf[x]=alpha[k];
    let sum=buf[0]*r;
    for(let x=0;x<=r;x++)sum+=buf[Math.min(length-1,x)];
    for(let x=0,k=offset;x<length;x++,k+=stride){
      alpha[k]=Math.round(sum/span);
      sum+=buf[Math.min(length-1,x+r+1)]-buf[Math.max(0,x-r)];
    }
  }
}
export function featherSelection(area,w,h,radius){
  check(area,'請先使用框選、套索或魔術棒選取範圍。');
  check(Number.isFinite(radius)&&radius>=0&&radius<=128,'羽化半徑須在 0 至 128 像素之間。');
  const core=area.core||area,r=Math.round(radius);
  if(!r)return core;
  if(area.feather===r)return area;
  const data=bytes(core,w,h);
  for(const v of [false,true])for(const part of [Math.ceil(r/2),Math.floor(r/2)])featherAxis(data,w,h,v,part);
  const result=fromMask(data,w,h);
  check(result,'選區過小，請減少羽化半徑。');
  return {...result,core,feather:r};
}

function previewMask(area,w,h,dark){
  // Bounds on the temporary preview and contour keep a noisy magic-wand
  // selection cheap to display. All edits still use the full-resolution mask.
  const step=Math.max(1,Math.ceil(Math.max(w,h)/1536));
  const cols=Math.ceil(w/step),rows=Math.ceil(h/step);
  const shade=surface(cols,rows),g=ctx(shade),rgba=g.createImageData(cols,rows);
  const {mask}=area,outline=new Path2D();
  let segments=0;
  function line(x,y,u,v){
    if(++segments>65000)return;
    outline.moveTo(x,y);outline.lineTo(Math.min(u,w),Math.min(v,h));
  }
  for(let y=0,j=3;y<h;y+=step){
    for(let x=0,i=y*w;x<w;x+=step,i+=step,j+=4){
      const on=mask[i]>=128;
      rgba.data[j]=255-mask[i];
      if(on!==(x>0&&mask[i-step]>=128))line(x,y,x,y+step);
      if(on!==(y>0&&mask[i-step*w]>=128))line(x,y,x+step,y);
      if(on&&x+step>=w)line(w,y,w,y+step);
      if(on&&y+step>=h)line(x,h,x+step,h);
    }
  }
  g.putImageData(rgba,0,0);
  g.globalCompositeOperation='source-in';g.fillStyle=dark;g.fillRect(0,0,cols,rows);
  const record={shade,outline:segments&&segments<=65000?outline:null,dark,step};
  cache.set(area,record);
  return record;
}
export function drawSelection(g,area,lasso,px,light,dark){
  if(!area&&!lasso?.length)return;
  g.save();
  let path=new Path2D();
  if(lasso?.length){
    for(const p of lasso)path.lineTo(p.x,p.y);
    if(lasso.length>2)path.closePath();
  }else{
    if(area.mask){
      const old=cache.get(area);
      const {shade,outline,step}=old?.dark===dark?old:previewMask(area,g.canvas.width,g.canvas.height,dark);
      g.globalAlpha=.16;g.drawImage(shade,0,0,shade.width*step,shade.height*step);g.globalAlpha=1;
      if(outline)path=outline;else path.rect(area.x,area.y,area.width,area.height);
    }else path.rect(area.x,area.y,area.width,area.height);
  }
  g.lineWidth=px*3;g.strokeStyle=light;g.stroke(path);
  g.lineWidth=px*1.4;g.setLineDash([px*5,px*4]);g.strokeStyle=dark;g.stroke(path);
  g.restore();
}

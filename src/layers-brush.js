import {surface,ctx,copy,resolution,position,check,clip} from './layers-model.js';
import {createDabs} from './brush-textures.js';
import {mosaic,blur,flood} from './layers-pixels.js';

// Masks use alpha, not luminance. Unpainted mask pixels initially reveal
// everything. Inverting twice therefore restores even fractional coverage.
export function maskFor(l,invert=false){
  const {width,height}=l.mask||resolution(l);
  const mask=surface(width,height),g=ctx(mask);
  if(!l.mask&&!invert||l.mask&&invert)g.fillRect(0,0,width,height);
  if(l.mask){
    if(invert)g.globalCompositeOperation='destination-out';
    g.drawImage(l.mask,0,0);
  }
  return mask;
}

// Draw in document space even for a rotated, scaled or mirrored target. A
// single opacity pass prevents seams where a translucent stroke overlaps.
export function beginStroke({tool,options,selection,clone,layer,width,height,flatten,start}){
  const hiding=tool==='mask'||(tool==='eraser'&&layer.type!=='paint');
  const key=hiding||tool==='reveal'?'mask':'bitmap';
  const original=key==='mask'?layer.mask||maskFor(layer):layer.bitmap;
  const target=copy(original),dst=ctx(target);
  const bucket=tool==='fill';
  const ink=bucket?flood(flatten(),start.x,start.y,options.tolerance,selection,options.color):surface(width,height);
  const g=selection?.mask?ink.getContext('2d',{willReadFrequently:true}):ctx(ink);
  dst.save();position(dst,layer);dst.scale(layer.width/target.width,layer.height/target.height);
  const inverse=dst.getTransform().inverse();
  dst.restore();
  const direct=inverse.isIdentity;
  // With ordinary untransformed paint layers, reuse a single 1 MiB strip.
  // Transformed layers need continuous samples at the strip boundaries.
  const masked=selection?.mask?surface(selection.width,direct?
    Math.min(selection.height,Math.ceil(262144/selection.width)):selection.height):null;
  // Only read back dirty strips. Never multiply the previous preview again:
  // feathered borders and translucent overlapping strokes keep their alpha.
  let left=width,top=height,right=0,bottom=0;
  function mark(p,r){
    if(!masked)return;
    left=Math.min(left,Math.floor(p.x-r-2));top=Math.min(top,Math.floor(p.y-r-2));
    right=Math.max(right,Math.ceil(p.x+r+2));bottom=Math.max(bottom,Math.ceil(p.y+r+2));
  }
  function maskInk(){
    const {x,y,width:w,height:h,mask}=selection;
    const l=bucket?x:Math.max(x,left),t=bucket?y:Math.max(y,top);
    const r=bucket?x+w:Math.min(x+w,right),b=bucket?y+h:Math.min(y+h,bottom);
    left=width;top=height;right=bottom=0;
    if(r<=l||b<=t)return;
    const rows=Math.min(masked.height,Math.ceil(262144/(r-l))),out=ctx(masked);
    for(let j=t;j<b;j+=rows){
      const img=g.getImageData(l,j,r-l,Math.min(rows,b-j));
      const a=img.data;
      for(let v=0,k=3;v<img.height;v++){
        for(let i=(j+v)*width+l,end=i+img.width;i<end;i++,k+=4)a[k]=Math.round(a[k]*mask[i]/255);
      }
      if(!direct){out.putImageData(img,l-x,j-y);continue}
      out.putImageData(img,0,0);
      dst.clearRect(l,j,img.width,img.height);
      dst.drawImage(original,l,j,img.width,img.height,l,j,img.width,img.height);
      dst.save();dst.globalAlpha=options.opacity;
      if(hiding||tool==='eraser')dst.globalCompositeOperation='destination-out';
      dst.drawImage(masked,0,0,img.width,img.height,l,j,img.width,img.height);dst.restore();
    }
  }
  if(selection){
    g.beginPath();g.rect(selection.x,selection.y,selection.width,selection.height);g.clip();
  }
  g.fillStyle=options.color;
  if(['clone','mosaic','blur'].includes(tool)){
    if(tool==='clone')check(clone,'請先點選仿製來源位置。');
    const sample=flatten();
    const texture=tool==='clone'?sample:tool==='mosaic'?mosaic(sample,options.block):blur(sample,options.blur);
    const pattern=g.createPattern(texture,'no-repeat');
    if(tool==='clone')pattern.setTransform(new DOMMatrix().translate(start.x-clone.x,start.y-clone.y));
    g.fillStyle=pattern;
  }
  const sample=tool==='brush'?createDabs(g,options,start):null;
  const smooth=(options.smoothing||0)*.0088;
  let last,raw,dirty=bucket;
  function stamp(p){
    raw=p;
    if(smooth&&last){
      const distance=Math.hypot(p.x-last.x,p.y-last.y);
      // Follow long moves promptly while filtering high frequency jitter.
      const lag=Math.min(smooth,Math.max(4,options.size*1.5)/(distance||1));
      p={...p,x:p.x+(last.x-p.x)*lag,y:p.y+(last.y-p.y)*lag};
    }
    paint(p);
  }
  function paint(p){
    if(bucket)return;
    const pressure=options.pressure&&p.pressure!=null?clip(p.pressure,.05,1):1;
    const r=Math.max(.5,options.size*pressure/2);
    mark(p,r);if(last)mark(last,last.r);
    if(sample){
      sample(last,p,r);
      last={x:p.x,y:p.y,r};dirty=true;
      return;
    }
    g.beginPath();
    if(last){
      const dx=p.x-last.x,dy=p.y-last.y,d=Math.hypot(dx,dy);
      if(d){
        const x=-dy/d,y=dx/d;
        g.moveTo(last.x+x*last.r,last.y+y*last.r);
        g.lineTo(p.x+x*r,p.y+y*r);
        g.lineTo(p.x-x*r,p.y-y*r);
        g.lineTo(last.x-x*last.r,last.y-y*last.r);
        g.closePath();g.fill();
      }
    }
    g.beginPath();g.arc(p.x,p.y,r,0,Math.PI*2);g.fill();
    last={x:p.x,y:p.y,r};dirty=true;
  }
  function flush(){
    if(!dirty)return;
    dirty=false;
    if(masked&&direct){maskInk();return}
    dst.clearRect(0,0,target.width,target.height);dst.drawImage(original,0,0);
    dst.save();dst.setTransform(inverse);dst.globalAlpha=options.opacity;
    if(hiding||tool==='eraser')dst.globalCompositeOperation='destination-out';
    if(masked){maskInk();dst.drawImage(masked,selection.x,selection.y)}
    else dst.drawImage(ink,0,0);
    dst.restore();
  }
  function finish(){
    if(smooth&&last&&raw&&(last.x!==raw.x||last.y!==raw.y))paint(raw);
    flush();
  }
  stamp(start);
  return {layer:{...layer,[key]:target},stamp,flush,finish};
}

import {surface,ctx,copy,resolution,position,check,clip} from './layers-model.js';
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
  const g=ctx(ink);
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
  // Cache the inverse canvas transform once for all updates to this stroke.
  dst.save();position(dst,layer);dst.scale(layer.width/target.width,layer.height/target.height);
  const inverse=dst.getTransform().inverse();
  dst.restore();
  let last,dirty=bucket;
  function stamp(p){
    if(bucket)return;
    const pressure=options.pressure&&p.pressure!=null?clip(p.pressure,.05,1):1;
    const r=Math.max(.5,options.size*pressure/2);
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
    dst.clearRect(0,0,target.width,target.height);dst.drawImage(original,0,0);
    dst.save();dst.setTransform(inverse);dst.globalAlpha=options.opacity;
    if(hiding||tool==='eraser')dst.globalCompositeOperation='destination-out';
    dst.drawImage(ink,0,0);dst.restore();
  }
  stamp(start);
  return {layer:{...layer,[key]:target},stamp,flush};
}

// Image4Agent · MIT. Non-destructive layer styles. The layer validator owns
// the serialized values. Scratch pixels are never attached to the project.
function checked(valid,value){
  if(!valid)throw Error('圖層效果參數不正確。');
  return value;
}
const real=(a,b)=>v=>checked(Number.isFinite(v),Math.min(b,Math.max(a,v)));
const flag=v=>checked(typeof v==='boolean',v);
const color=v=>checked(typeof v==='string'&&/^#[0-9a-f]{6}$/i.test(v),v);
export const effectValidators={
  clipped:flag,gradient:v=>checked(['none','linear','radial'].includes(v),v),
  gradientStart:color,gradientEnd:color,gradientAngle:real(0,360),gradientOpacity:real(0,1),
  outlineSize:v=>Math.round(real(0,64)(v)),outlineColor:color,
  shadow:flag,shadowColor:color,shadowOpacity:real(0,1),shadowBlur:real(0,128),
  shadowX:real(-256,256),shadowY:real(-256,256)
};
export function effectDefaults(ink){
  const rgb=color(ink).slice(1).match(/../g).map(c=>parseInt(c,16));
  const tint=rgb[0]*.299+rgb[1]*.587+rgb[2]*.114>170?0:255;
  const end='#'+rgb.map(n=>Math.round(.25*n+.75*tint).toString(16).padStart(2,'0')).join('');
  return {clipped:false,gradient:'none',gradientStart:ink,gradientEnd:end,gradientAngle:0,gradientOpacity:1,
    outlineSize:0,outlineColor:ink,shadow:false,shadowColor:ink,shadowOpacity:.45,shadowBlur:8,shadowX:4,shadowY:5};
}

const enabled=l=>l.gradient&&l.gradient!=='none'&&l.gradientOpacity>0;
const casts=l=>l.shadow&&l.shadowOpacity>0;
export const hasEffects=l=>!!(l.clipped||enabled(l)||l.outlineSize||casts(l));
const radians=a=>a*Math.PI/180;

// A large clipped layer must not catch move gestures through transparent
// portions of its base, including soft-edged raster masks and hidden bases.
export function clipHit(layers,i,p,hit){
  if(!layers[i].clipped)return true;
  while(i>0&&layers[i].clipped)i--;
  const base=layers[i];
  return !base.clipped&&base.type!=='adjustment'&&hit(base,p);
}
const ctx=c=>c.getContext('2d');
function scratch({width,height}){
  const c=document.createElement('canvas');
  c.width=width;c.height=height;return c;
}
function release(c){c.width=c.height=1}

// Limit intermediates to the visible footprint after rotation. A large
// document with many small stickers should not need one full buffer per layer.
function footprint({width:w,height:h},l){
  const a=radians(l.rotation),c=Math.abs(Math.cos(a)),s=Math.abs(Math.sin(a));
  const rx=(l.width*c+l.height*s)/2,ry=(l.width*s+l.height*c)/2;
  const x=l.x+l.width/2,y=l.y+l.height/2;
  const p=2+l.outlineSize+(casts(l)?Math.ceil(Math.max(Math.abs(l.shadowX),Math.abs(l.shadowY))+2*l.shadowBlur):0);
  const left=Math.max(0,Math.floor(x-rx)-p),top=Math.max(0,Math.floor(y-ry)-p);
  const right=Math.min(w,Math.ceil(x+rx)+p),bottom=Math.min(h,Math.ceil(y+ry)+p);
  if(right<=left||bottom<=top)return null;
  return {x:left,y:top,width:right-left,height:bottom-top};
}
function gradient(g,l){
  g.save();
  g.translate(l.x+l.width/2,l.y+l.height/2);
  g.rotate(radians(l.rotation));g.scale(l.flipX?-1:1,l.flipY?-1:1);
  let paint;
  if(l.gradient==='radial'){
    g.scale(l.width/2,l.height/2);
    paint=g.createRadialGradient(0,0,0,0,0,1);
  }else{
    const a=radians(l.gradientAngle),dx=Math.cos(a),dy=Math.sin(a);
    const half=(Math.abs(dx)*l.width+Math.abs(dy)*l.height)/2;
    paint=g.createLinearGradient(-dx*half,-dy*half,dx*half,dy*half);
  }
  paint.addColorStop(0,l.gradientStart);paint.addColorStop(1,l.gradientEnd);
  g.globalAlpha=l.gradientOpacity;
  g.globalCompositeOperation='source-atop';g.fillStyle=paint;
  const x=l.gradient==='radial'?1:l.width/2,y=l.gradient==='radial'?1:l.height/2;
  // Cover the whole layer including antialiasing at its edges. Source-atop
  // keeps the layer's transparency and painted mask exactly as drawn.
  g.fillRect(-x-2,-y-2,x*2+4,y*2+4);
  g.restore();
}
function image(box,l,draw){
  const c=scratch(box),g=ctx(c);
  g.save();g.translate(-box.x,-box.y);
  draw(g,{...l,opacity:1},true);
  if(enabled(l))gradient(g,l);
  g.restore();return c;
}

// Maximum alpha in a sliding window. Work is linear in pixels, independent
// of the outline width. Two passes avoid O(width * height * radius²).
function spread(source,start,step,n,output,offset,stride,radius,queue){
  let first=0,last=0,right=0;
  for(let i=0;i<n;i++){
    if(first<last&&queue[first]<i-radius)first++;
    const edge=Math.min(n-1,i+radius);
    while(right<=edge){
      const a=source[start+right*step];
      while(first<last&&a>=source[start+queue[last-1]*step])last--;
      queue[last++]=right++;
    }
    output[offset+i*stride]=source[start+queue[first]*step];
  }
}
function outline(c,l){
  const w=c.width,h=c.height,g=ctx(c),s=l.outlineSize;
  const rgb=l.outlineColor.slice(1).match(/../g).map(p=>parseInt(p,16));
  const pixels=g.getImageData(0,0,w,h),rgba=pixels.data;
  const queue=new Uint16Array(Math.max(w,h)),tmp=new Uint8Array(w*h),col=new Uint8Array(h);
  for(let y=0;y<h;y++)spread(rgba,y*w*4+3,4,w,tmp,y*w,1,s,queue);
  for(let x=0;x<w;x++){
    spread(tmp,x,w,h,col,0,1,s,queue);
    for(let y=0,i=x*4;y<h;y++,i+=w*4){
      const prev=rgba[i+3],alpha=col[y];if(prev===alpha)continue;
      const t=prev/alpha;
      for(let k=0;k<3;k++)rgba[i+k]=rgba[i+k]*t+rgb[k]*(1-t);
      rgba[i+3]=alpha;
    }
  }
  g.putImageData(pixels,0,0);
}
function finish(c,l){
  if(l.outlineSize)outline(c,l);
  if(!casts(l))return c;
  const dest=scratch(c),g=ctx(dest);
  g.shadowOffsetX=l.shadowX;g.shadowOffsetY=l.shadowY;g.shadowBlur=l.shadowBlur;
  g.shadowColor=l.shadowColor+Math.round(l.shadowOpacity*255).toString(16).padStart(2,'0');
  g.drawImage(c,0,0);release(c);return dest;
}
function place(g,buffer,x,y,l,operation){
  g.save();g.globalAlpha=l.opacity;g.globalCompositeOperation=operation;
  g.drawImage(buffer,x,y);g.restore();release(buffer);
}

// For non-normal blend modes, preserve the original coverage, blend colors
// on an opaque surface, then restore the alpha once, including soft edges.
function opaque(c){
  const g=ctx(c),mask=scratch(c);
  ctx(mask).drawImage(c,0,0);
  for(let y=0;y<c.height;y+=128){
    const block=g.getImageData(0,y,c.width,Math.min(128,c.height-y));
    for(let i=3;i<block.data.length;i+=4)block.data[i]=255;
    g.putImageData(block,0,y);
  }
  return mask;
}
function applyMask(c,mask,alpha=1){
  const g=ctx(c);g.save();
  g.globalAlpha=alpha;g.globalCompositeOperation='destination-in';g.drawImage(mask,0,0);
  g.restore();release(mask);
}
function group(g,layers,i,end,draw,isolated){
  const l=layers[i];
  if(!isolated&&(!l.visible||!l.opacity))return;
  if(l.type==='adjustment'||end===i+1&&!hasEffects(l)){
    draw(g,l,isolated);return;
  }
  const box=footprint(g.canvas,l);
  if(!box)return;
  const base=image(box,l,draw);
  let mask=null;
  for(let j=i+1;j<end;j++){
    const item=layers[j];if(!item.visible||!item.opacity||item.type==='adjustment')continue;
    if(item.blend!=='source-over'&&!mask)mask=opaque(base);
    const top=finish(image(box,item,draw),item);
    place(ctx(base),top,0,0,item,mask?item.blend:'source-atop');
  }
  if(mask)applyMask(base,mask);
  place(g,finish(base,l),box.x,box.y,l,isolated?'source-over':l.blend);
}
// The optional id requests an isolated preview. A clipped layer still uses
// its base alpha. An adjustment layer needs everything below it as input.
export function paintLayers(g,layers,draw,id=null){
  if(id!=null){
    const i=layers.findIndex(l=>l.id===id);if(i<0)return;
    const l=layers[i];
    if(l.type==='adjustment'){
      paintLayers(g,layers.slice(0,i),draw);draw(g,l,true);return;
    }
    if(!l.clipped){group(g,layers,i,i+1,draw,true);return}
    let j=i-1;
    while(j>=0&&layers[j].clipped)j--;
    const lower=layers[j];
    if(!lower?.visible||!lower.opacity||lower.type==='adjustment')return;
    const box=footprint(g.canvas,lower);if(!box)return;
    const top=finish(image(box,l,draw),l);
    applyMask(top,image(box,lower,draw),lower.opacity);
    place(g,top,box.x,box.y,l,'source-over');return;
  }
  for(let i=0;i<layers.length;){
    let end=i+1;
    while(end<layers.length&&layers[end].clipped)end++;
    // Orphan clipping layers have no coverage until moved above a base.
    if(!layers[i].clipped)group(g,layers,i,end,draw,false);
    i=end;
  }
}

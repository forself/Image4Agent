import {surface,ctx,clip} from './layers-model.js';

// Reuse a tiny set of pressure-scaled, procedurally generated brush tips.
// The same samples are used for the preview, the committed pixels and undo.
const spacing={watercolor:.36,oil:.28,spray:.29,chalk:.26};
function random(seed){
  return ()=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return seed/4294967296;
  };
}
function tip(kind,color,n,variant){
  const rand=random(73517+variant*89),c=surface(n,n),g=ctx(c);
  const img=g.createImageData(n,n),a=img.data;
  const rgb=Number.parseInt(color.slice(1),16);
  const red=rgb>>16,green=rgb>>8&255,blue=rgb&255;
  // Oil tips leave long bristle tracks aligned with the stroke.
  const bristle=Float32Array.from({length:n},()=>rand());
  for(let j=0,t=0;j<n;j++){
    const y=(j+.5)*2/n-1;
    for(let i=0;i<n;i++,t+=4){
      const x=(i+.5)*2/n-1,d=Math.hypot(x,y);
      if(d>=1)continue;
      let alpha=0,colour=1,shine=0;
      if(kind==='oil'){
        const f=bristle[j],end=Math.abs(x)*1.45+y*y;
        alpha=clip((1.04-end+f*.16)*8,0,.84)+.12*f;
        if(end>1.18||f<.055)alpha=0;
        colour=.82+.19*f;shine=f>.8?(f-.8)*.9:0;
      }else if(kind==='chalk'){
        const grain=rand();
        alpha=grain>.26+d*.38?(.12+.7*rand())*(1-d*.45):0;
        shine=.03*grain;
      }else if(kind==='spray'){
        if(rand()<.2*(1-d*d))alpha=.4+.6*rand();
      }else{
        // A diffuse wash, slightly irregular boundary and pooled pigment rim.
        const edge=d+.045*Math.sin(9*x+variant)*Math.cos(12*y+variant)+.04*rand();
        alpha=clip(1-edge,0,.3)*(.55+.32*rand())+.21*Math.exp(-480*(edge-.85)**2);
        colour=1-.18*d*d;
      }
      a[t]=red*colour+(255-red)*shine;
      a[t+1]=green*colour+(255-green)*shine;
      a[t+2]=blue*colour+(255-blue)*shine;
      a[t+3]=255*alpha;
    }
  }
  g.putImageData(img,0,0);
  return c;
}

export function createDabs(g,options,start){
  const kind=options.brushKind;
  if(!Object.hasOwn(spacing,kind))return null;
  const n=clip(Math.round(options.size*1.5),24,128);
  const tips=Array.from({length:4},(_,i)=>tip(kind,options.color,n,i));
  const rand=random(Math.round(start.x*403+start.y*997+options.size*23));
  let next=0;
  function dab(x,y,r,a){
    const c=tips[Math.floor(rand()*tips.length)];
    if(x+r<0||y+r<0||x-r>g.canvas.width||y-r>g.canvas.height)return;
    g.save();g.translate(x,y);g.rotate(kind==='oil'?a:rand()*Math.PI*2);
    g.drawImage(c,-r,-r,2*r,2*r);g.restore();
  }
  return function sample(prev,p,r){
    if(!prev){
      dab(p.x,p.y,r,0);next=Math.max(.66,r*spacing[kind]);return;
    }
    const dx=p.x-prev.x,dy=p.y-prev.y,length=Math.hypot(dx,dy);
    if(!length)return;
    const angle=Math.atan2(dy,dx);
    // Preserve spacing across pointer events, including coalesced pen samples.
    while(next<=length){
      const factor=next/length,rad=prev.r+(r-prev.r)*factor;
      dab(prev.x+dx*factor,prev.y+dy*factor,rad,angle);
      next+=Math.max(.66,rad*spacing[kind]);
    }
    next-=length;
  };
}

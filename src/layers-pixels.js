// Pixel operations always return a fresh document-sized surface. Keep readbacks
// in strips on large photos, so a brush preview needn't allocate another full RGBA copy.
const surface=(width,height)=>Object.assign(document.createElement('canvas'),{width,height});
const ctx=canvas=>canvas.getContext('2d');
const clamp=(x,lo,hi)=>Math.max(lo,Math.min(x,hi));
const rowsFor=width=>Math.max(1,Math.floor(524288/width));

export function contiguousMask(canvas,x,y,tolerance=0,selection=null){
  const {width,height}=canvas;
  const box=selection??{x:0,y:0,width,height};
  const left=Math.max(0,box.x),top=Math.max(0,box.y);
  const w=Math.min(width,box.x+box.width)-left,h=Math.min(height,box.y+box.height)-top;
  x=Math.floor(x)-left;y=Math.floor(y)-top;
  if(!(x>=0&&x<w&&y>=0&&y<h))return null;
  const src=ctx(canvas),rows=rowsFor(w),region=selection?.mask;
  const [r,g,b,a]=src.getImageData(left+x,top+y,1,1).data;
  const limit=clamp(tolerance,0,255),mask=new Uint8Array(w*h);
  for(let j=0;j<h;j+=rows){
    const data=src.getImageData(left,top+j,w,Math.min(rows,h-j)).data;
    for(let i=0,k=j*w;i<data.length;i+=4,k++){
      if(region&&!region[(top+Math.floor(k/w))*width+left+k%w])continue;
      if(Math.abs(data[i]-r)<=limit&&Math.abs(data[i+1]-g)<=limit&&
        Math.abs(data[i+2]-b)<=limit&&Math.abs(data[i+3]-a)<=limit)mask[k]=1;
    }
  }
  // Scan whole horizontal spans. Only seed the two adjacent rows, never diagonals.
  // 0 = excluded, 1 = candidate, 2 = reached.
  const stack=[y*w+x];
  while(stack.length){
    let i=stack.pop();
    if(mask[i]!==1)continue;
    const start=i-i%w,end=start+w;
    while(i>start&&mask[i-1]===1)i--;
    let above=false,below=false;
    for(;i<end&&mask[i]===1;i++){
      mask[i]=2;
      if(!above&&mask[i-w]===1)stack.push(i-w);
      if(!below&&mask[i+w]===1)stack.push(i+w);
      above=mask[i-w]===1;below=mask[i+w]===1;
    }
  }
  return {mask,w,h,left,top};
}

export function flood(canvas,x,y,tolerance=0,selection=null,color){
  const {width,height}=canvas,out=surface(width,height);
  const found=contiguousMask(canvas,x,y,tolerance,selection);
  if(!found)return out;
  const {mask,w,h,left,top}=found,dst=ctx(out),rows=rowsFor(w);
  const rgb=Number.parseInt(color.slice(1),16);
  for(let j=0;j<h;j+=rows){
    const part=dst.createImageData(w,Math.min(rows,h-j)),data=part.data;
    for(let i=0,k=j*w;i<data.length;i+=4,k++){
      if(mask[k]!==2)continue;
      data[i]=rgb>>16;data[i+1]=(rgb>>8)&255;data[i+2]=rgb&255;data[i+3]=255;
    }
    dst.putImageData(part,left,top+j);
  }
  return out;
}

export function mosaic(canvas,block){
  const {width:w,height:h}=canvas,out=surface(w,h),src=ctx(canvas),dst=ctx(out);
  const size=clamp(Math.round(block)||1,1,Math.max(w,h));
  const rows=Math.max(1,Math.floor(rowsFor(w)/size))*size;
  for(let top=0;top<h;top+=rows){
    const part=src.getImageData(0,top,w,Math.min(rows,h-top)),p=part.data;
    for(let y=0;y<part.height;y+=size)for(let x=0;x<w;x+=size){
      const right=Math.min(w,x+size),bottom=Math.min(part.height,y+size);
      let r=0,g=0,b=0,a=0;
      // Weight colours by coverage so transparent pixels don't darken an edge.
      for(let j=y;j<bottom;j++)for(let i=(j*w+x)*4;i<(j*w+right)*4;i+=4){
        const alpha=p[i+3];
        r+=p[i]*alpha;g+=p[i+1]*alpha;b+=p[i+2]*alpha;a+=alpha;
      }
      if(!a)continue;
      r/=a;g/=a;b/=a;a/=(right-x)*(bottom-y);
      for(let j=y;j<bottom;j++)for(let i=(j*w+x)*4;i<(j*w+right)*4;i+=4){
        p[i]=r;p[i+1]=g;p[i+2]=b;p[i+3]=a;
      }
    }
    dst.putImageData(part,0,top);
  }
  return out;
}

// Three sliding box filters approximate a Gaussian when the 2D context has no
// filter implementation. Each line uses premultiplied channels and repeated edges.
function box(src,dst,radius){
  const length=src.length,span=radius*2+1;
  for(let c=0;c<4;c++){
    let sum=src[c]*radius;
    for(let i=0;i<=radius;i++)sum+=src[Math.min(i*4,length-4)+c];
    for(let i=0;i<length;i+=4){
      dst[i+c]=sum/span;
      sum+=src[Math.min(i+4*(radius+1),length-4)+c]-src[Math.max(i-4*radius,0)+c];
    }
  }
}
function soften(src,dst,w,h,vertical,radius){
  const length=vertical?h:w,lines=vertical?w:h,chunk=rowsFor(length);
  const a=new Float32Array(length*4),b=new Float32Array(length*4);
  for(let n=0;n<lines;n+=chunk){
    const count=Math.min(chunk,lines-n),x=vertical?n:0,y=vertical?0:n;
    const part=src.getImageData(x,y,vertical?count:w,vertical?h:count),p=part.data;
    const step=vertical?count*4:4;
    for(let k=0;k<count;k++){
      const start=vertical?k*4:k*w*4;
      for(let j=0,i=start;j<a.length;j+=4,i+=step){
        const alpha=p[i+3];
        a[j]=p[i]*alpha;a[j+1]=p[i+1]*alpha;a[j+2]=p[i+2]*alpha;a[j+3]=alpha;
      }
      box(a,b,radius);box(b,a,radius-1);box(a,b,radius);
      for(let j=0,i=start;j<b.length;j+=4,i+=step){
        const alpha=b[j+3]||1;
        p[i]=b[j]/alpha;p[i+1]=b[j+1]/alpha;p[i+2]=b[j+2]/alpha;p[i+3]=b[j+3];
      }
    }
    dst.putImageData(part,x,y);
  }
}
export function blur(canvas,radius){
  const {width:w,height:h}=canvas,out=surface(w,h),dst=ctx(out);
  if(!(radius>0)){dst.drawImage(canvas,0,0);return out;}
  const r=clamp(Math.round(radius),1,Math.max(w,h)),pad=r*3;
  const pw=w+2*pad,ph=h+2*pad;
  if('filter' in dst&&pw*ph<=16000000&&Math.max(pw,ph)<=16384){
    // Replicate the outermost pixels before blurring to avoid a transparent rim.
    const padded=surface(pw,ph),g=ctx(padded);
    for(const [sx,sw,dx,dw] of [[0,1,0,pad],[0,w,pad,w],[w-1,1,pad+w,pad]]){
      for(const [sy,sh,dy,dh] of [[0,1,0,pad],[0,h,pad,h],[h-1,1,pad+h,pad]]){
        g.drawImage(canvas,sx,sy,sw,sh,dx,dy,dw,dh);
      }
    }
    dst.filter='blur('+r+'px)';
    dst.drawImage(padded,-pad,-pad);
    dst.filter='none';
    padded.width=padded.height=1;
  }else{
    soften(ctx(canvas),dst,w,h,false,r);
    soften(dst,dst,w,h,true,r);
  }
  return out;
}

// Match brightness(), contrast(), saturate() and hue-rotate() in sRGB.
export function tone(canvas,{brightness=100,contrast=100,saturation=100,hue=0}={}){
  const {width:w,height:h}=canvas,out=surface(w,h),src=ctx(canvas),dst=ctx(out);
  const rows=rowsFor(w),sat=saturation/100,angle=hue*Math.PI/180;
  const cos=Math.cos(angle),sin=Math.sin(angle);
  const table=Float64Array.from({length:256},(_,i)=>
    clamp((Math.min(255,i*brightness/100)-127.5)*contrast/100+127.5,0,255));
  for(let y=0;y<h;y+=rows){
    const part=src.getImageData(0,y,w,Math.min(rows,h-y)),p=part.data;
    for(let i=0;i<p.length;i+=4){
      let r=table[p[i]],g=table[p[i+1]],b=table[p[i+2]];
      const grey=(.213*r+.715*g+.072*b)*(1-sat);
      r=clamp(grey+r*sat,0,255);g=clamp(grey+g*sat,0,255);b=clamp(grey+b*sat,0,255);
      const l=.213*r+.715*g+.072*b;
      p[i]=l+cos*(r-l)+sin*(b-l);
      p[i+1]=l+cos*(g-l)+sin*(.143*r+.14*g-.283*b);
      p[i+2]=l+cos*(b-l)+sin*(l-r);
    }
    dst.putImageData(part,0,y);
  }
  return out;
}

// Fast, deterministic frontier fill for thin marks. Only selected pixels change.
export const surface=(width,height)=>Object.assign(document.createElement('canvas'),{width,height});
export function patch(input,mask){
 const {width:w,height:h}=input,out=surface(w,h),g=out.getContext('2d');
 g.drawImage(input,0,0);
 const image=g.getImageData(0,0,w,h),a=image.data,b=mask.getContext('2d').getImageData(0,0,w,h).data;
 const n=w*h,state=new Uint8Array(n);let total=0;
 for(let i=0;i<n;i++)if(b[i*4+3]){state[i]=1;total++}
 if(!total||total===n)throw Error('請標出要移除的區域，並保留部分背景。');
 const queue=new Uint32Array(total);let start=0,end=0;
 for(let i=0;i<n;i++)if(state[i]&&((i>=w&&!state[i-w])||(i+w<n&&!state[i+w])||(i%w&&!state[i-1])||(i%w!==w-1&&!state[i+1]))){
  state[i]=2;queue[end++]=i;
 }
 while(start<end){
  const last=end,first=start;
  for(;start<last;start++){
   const i=queue[start],x=i%w,y=Math.floor(i/w);
   let r=0,s=0,t=0,alpha=0,num=0;
   for(let v=Math.max(0,y-1);v<=Math.min(y+1,h-1);v++)for(let u=Math.max(0,x-1);u<=Math.min(x+1,w-1);u++){
    const j=v*w+u;
    if(state[j]===1){state[j]=2;queue[end++]=j}
    else if(!state[j]){const p=j*4;num++;r+=a[p];s+=a[p+1];t+=a[p+2];alpha+=a[p+3]}
   }
   const k=i*4;a[k]=r/num;a[k+1]=s/num;a[k+2]=t/num;a[k+3]=alpha/num;
  }
  for(let p=first;p<last;p++)state[queue[p]]=0;
 }
 g.putImageData(image,0,0);return out;
}
export function cut(input,region){
 if(!region?.width||!region.height)return input;
 const c=surface(Math.round(region.width),Math.round(region.height));
 c.getContext('2d').drawImage(input,-Math.round(region.x),-Math.round(region.y));return c;
}
export function patchLayer(before,after,mask){
 const c=surface(before.width,before.height),ctx=c.getContext('2d');
 ctx.drawImage(after,0,0);ctx.globalCompositeOperation='destination-in';ctx.drawImage(mask,0,0);return c;
}
export function blockMask(canvas,boxes){
 const c=surface(canvas.width,canvas.height),ctx=c.getContext('2d');
 for(const {box:[l,t,r,b]} of boxes)ctx.fillRect(l-1,t-1,r-l+2,b-t+2);
 return c;
}

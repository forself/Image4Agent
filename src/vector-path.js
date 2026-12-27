// Nodes are [anchor x,y, incoming x,y, outgoing x,y] in layer coordinates.
// A stop is the exclusive end of a subpath and a flag for its closing segment.
export const maxNodes=4096;
export const dot=(x,y)=>[x,y,x,y,x,y];
export function requirePath(ok,why='路徑節點或座標不正確。'){
 if(!ok)throw Error(why);
}
export function validatePath(props){
 const {nodes,stops,evenOdd=false}=props;
 requirePath(Array.isArray(nodes)&&nodes.length>=2&&nodes.length<=maxNodes&&typeof evenOdd==='boolean');
 requirePath(Array.isArray(stops)&&stops.length>0&&stops.length<=nodes.length/2);
 let first=0;
 for(const s of stops){
  requirePath(Array.isArray(s)&&s.length===2&&Number.isInteger(s[0])&&s[0]-first>=2&&typeof s[1]==='boolean');
  first=s[0];
 }
 requirePath(first===nodes.length);
 for(const p of nodes){
  requirePath(Array.isArray(p)&&p.length===6);
  for(const v of p)requirePath(Number.isFinite(v)&&Math.abs(v)<=65536);
 }
 return {nodes:nodes.map(p=>p.slice()),stops:stops.map(p=>p.slice()),evenOdd};
}
export function mapNodes(nodes,fn){
 return nodes.map(p=>{
  const out=[];
  for(let i=0;i<6;i+=2)out.push(...fn(p[i],p[i+1]));
  return out;
 });
}
export function fitPath(nodes,stops,pad=0){
 let l=Infinity,t=l,r=-l,b=-l;
 for(const n of nodes)for(let i=0;i<6;i+=2){
  l=Math.min(l,n[i]);r=Math.max(r,n[i]);t=Math.min(t,n[i+1]);b=Math.max(b,n[i+1]);
 }
 const x=l-pad,y=t-pad,width=Math.max(1,r-l+2*pad),height=Math.max(1,b-t+2*pad);
 requirePath([x,y,width,height].every(v=>Number.isFinite(v)&&Math.abs(v)<=65536),'路徑範圍超出畫布限制。');
 return {x,y,width,height,nodes:mapNodes(nodes,(a,b)=>[(a-x)/width,(b-y)/height]),stops};
}
export function tracePath(g,nodes,stops){
 let i=0;
 const curve=(a,b)=>g.bezierCurveTo(a[4],a[5],b[2],b[3],b[0],b[1]);
 for(const [end,closed] of stops){
  const start=nodes[i++];
  g.moveTo(start[0],start[1]);
  for(;i<end;i++)curve(nodes[i-1],nodes[i]);
  if(closed){curve(nodes[i-1],start);g.closePath()}
 }
}
export function drawPath(g,l){
 g.lineCap=g.lineJoin='round';
 g.lineWidth=l.size;
 if(l.dashed)g.setLineDash([l.size*3,l.size*2]);
 g.strokeStyle=g.fillStyle=l.color;
 g.beginPath();tracePath(g,mapNodes(l.nodes,(x,y)=>[x*l.width,y*l.height]),l.stops);
 if(l.fill)g.fill(l.evenOdd?'evenodd':'nonzero');else g.stroke();
}
// Subdivide a cubic without altering its curve, including the close segment.
export function splitCurve(path,{a,b,t}){
 const p=path.nodes[a],q=path.nodes[b];
 const mid=(u,v)=>[u[0]+(v[0]-u[0])*t,u[1]+(v[1]-u[1])*t];
 const left=mid(p,p.slice(4)),center=mid(p.slice(4),q.slice(2)),right=mid(q.slice(2),q);
 const i=mid(left,center),o=mid(center,right);
 p.splice(4,2,...left);q.splice(2,2,...right);
 path.nodes.splice(a+1,0,[...mid(i,o),...i,...o]);
 for(const s of path.stops)if(s[0]>a)s[0]++;
 return a+1;
}
export function nearestSegment(path,p,radius){
 let best=radius*radius,hit=null,start=0;
 function at(a,b,t){
  const m=1-t,n=m*m*t*3,k=m*t*t*3;
  const x=m*m*m*a[0]+n*a[4]+k*b[2]+t*t*t*b[0]-p.x;
  const y=m*m*m*a[1]+n*a[5]+k*b[3]+t*t*t*b[1]-p.y;
  return x*x+y*y;
 }
 for(const [end,closed] of path.stops){
  for(let a=start;a<end-(closed?0:1);a++){
   const b=a+1===end?start:a+1,u=path.nodes[a],v=path.nodes[b];
   if(p.x+radius<Math.min(u[0],u[4],v[2],v[0])||p.x-radius>Math.max(u[0],u[4],v[2],v[0])||
      p.y+radius<Math.min(u[1],u[5],v[3],v[1])||p.y-radius>Math.max(u[1],u[5],v[3],v[1]))continue;
   let distance=Infinity,step=0;
   for(let i=0;i<=20;i++){
    const d=at(u,v,i/20);if(d<distance){step=i;distance=d}
   }
   let l=Math.max(0,(step-1)/20),r=Math.min(1,(step+1)/20);
   for(let j=0;j<23;j++){
    const a=(l*2+r)/3,b=(l+r*2)/3;
    if(at(u,v,a)<at(u,v,b))r=b;else l=a;
   }
   const t=(l+r)/2,d=at(u,v,t);
   if(d<=best){best=d;hit={a,b,t}}
  }
  start=end;
 }
 return hit;
}

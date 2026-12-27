import {dot,maxNodes,requirePath} from './vector-path.js';

const number=/[+-]?(?:\d*\.\d+|\d+\.?)(?:[Ee][+-]?\d+)?/y;
const bad='SVG 路徑或座標格式不正確。';
const bound=v=>{requirePath(Number.isFinite(v)&&Math.abs(v)<=1e7,bad);return v};
function scanner(s){
 let i=0;
 const step=()=>{while(i<s.length&&/[\s,]/.test(s[i]))i++;return s[i]};
 function next(){
  step();number.lastIndex=i;
  const match=number.exec(s);requirePath(match,bad);i=number.lastIndex;
  return bound(Number(match[0]));
 }
 function flag(){requirePath(['0','1'].includes(step()),bad);return +s[i++]}
 return {next,step,flag,read:()=>s[i++]};
}
export function numbers(s,max=6){
 const {step,next}=scanner(s||''),values=[];
 while(step()){requirePath(values.length<max,bad);values.push(next())}
 return values;
}
export function transforms(s){
 const m=new DOMMatrix();
 let input=s?.trim()||'',count=0;
 while(input){
  const match=/^([A-Za-z]+)\s*\(([^()]*)\)\s*,?\s*/.exec(input);
  requirePath(match&&++count<=48,'SVG 變形格式不正確。');
  input=input.slice(match[0].length);
  const a=numbers(match[2]),n=a.length;
  if(match[1]==='matrix'&&n===6)m.multiplySelf(new DOMMatrix(a));
  else if(match[1]==='translate'&&(n===1||n===2))m.translateSelf(a[0],a[1]||0);
  else if(match[1]==='scale'&&(n===1||n===2))m.scaleSelf(a[0],a[1]??a[0]);
  else if(match[1]==='rotate'&&(n===1||n===3)){
   const [,x=0,y=0]=a;m.translateSelf(x,y).rotateSelf(a[0]).translateSelf(-x,-y);
  }else if(match[1]==='skewX'&&n===1)m.skewXSelf(a[0]);
  else if(match[1]==='skewY'&&n===1)m.skewYSelf(a[0]);
  else throw Error('SVG 含未支援的變形。');
 }
 for(const v of [m.a,m.b,m.c,m.d,m.e,m.f])bound(v);
 return m;
}
// Convert an endpoint-defined elliptical arc to cubic segments of <= 90°.
function arc(x,y,rx,ry,deg,large,sweep,endX,endY,line,cubic){
 if(endX===x&&endY===y)return;
 rx=Math.abs(rx);ry=Math.abs(ry);
 if(!rx||!ry){line(endX,endY);return}
 const r=deg*Math.PI/180,c=Math.cos(r),s=Math.sin(r);
 const ax=(c*(x-endX)+s*(y-endY))/2,ay=(-s*(x-endX)+c*(y-endY))/2;
 const gain=Math.max(1,Math.hypot(ax/rx,ay/ry));rx*=gain;ry*=gain;
 const u=ax/rx,v=ay/ry,k=(large===sweep?-1:1)*Math.sqrt(Math.max(0,1/(u*u+v*v)-1));
 const cx=v*k,cy=-u*k;
 const dx=(x+endX)/2+c*rx*cx-s*ry*cy,dy=(y+endY)/2+s*rx*cx+c*ry*cy;
 const first=Math.atan2(v-cy,u-cx),last=Math.atan2(-v-cy,-u-cx);
 let span=last-first;
 if(sweep&&span<0)span+=Math.PI*2;if(!sweep&&span>0)span-=Math.PI*2;
 const pieces=Math.max(1,Math.ceil(Math.abs(span)/(Math.PI/2))),delta=span/pieces;
 const alpha=4/3*Math.tan(delta/4);
 const p=(t,d)=>{
  const a=(Math.cos(t)-d*Math.sin(t))*rx,b=(Math.sin(t)+d*Math.cos(t))*ry;
  return [dx+a*c-b*s,dy+a*s+b*c];
 };
 for(let i=0;i<pieces;i++){
  const a=first+delta*i,b=a+delta;
  cubic(...p(a,alpha),...p(b,-alpha),...(i===pieces-1?[endX,endY]:p(b,0)));
 }
}
export function parsePath(d){
 requirePath(d&&d.length<=1024*1024,bad);
 const {step,next,flag,read}=scanner(d);
 const nodes=[],stops=[];
 let cmd='',x=0,y=0,start=0,prev='',control=null;
 function point(a,b){requirePath(nodes.length<maxNodes,'SVG 每條路徑最多 4,096 個節點。');nodes.push(dot(x=bound(a),y=bound(b)))}
 function cubic(x1,y1,x2,y2,a,b){
  const last=nodes.at(-1);last[4]=bound(x1);last[5]=bound(y1);
  point(a,b);const cur=nodes.at(-1);cur[2]=bound(x2);cur[3]=bound(y2);
 }
 function finish(closed){
  if(nodes.length===start)return;
  if(closed){
   const p=nodes[start],q=nodes.at(-1);
   if(nodes.length>start+2&&q[0]===p[0]&&q[1]===p[1]){
    p[2]=q[2];p[3]=q[3];nodes.pop();
   }
   x=p[0];y=p[1];
  }
  if(nodes.length-start<2)nodes.pop();else stops.push([nodes.length,closed]);
  start=nodes.length;
 }
 let c;
 while((c=step())){
  if(/[A-Za-z]/.test(c))cmd=read();
  const key=cmd.toUpperCase(),relative=cmd!==key;
  requirePath(cmd&&(!nodes.length&&!prev?key==='M':true),bad);
  const X=()=>next()+(relative?x:0),Y=()=>next()+(relative?y:0);
  if(key==='M'){
   finish(false);point(X(),Y());cmd=relative?'l':'L';
  }else if(key==='Z'){
   finish(true);cmd='';
  }else{
   if(start===nodes.length)point(x,y);
   if(key==='L')point(X(),Y());
   else if(key==='H')point(X(),y);
   else if(key==='V')point(x,Y());
   else if(key==='C'||key==='S'){
    const last=nodes.at(-1),reflect=prev==='C'||prev==='S';
    const u=key==='C'?X():reflect?2*x-last[2]:x,v=key==='C'?Y():reflect?2*y-last[3]:y;
    cubic(u,v,X(),Y(),X(),Y());
   }else if(key==='T'||key==='Q'){
    const reflect=prev==='T'||prev==='Q';
    const u=key==='Q'?X():reflect?2*x-control[0]:x,v=key==='Q'?Y():reflect?2*y-control[1]:y;
    const a=X(),b=Y();control=[u,v];
    cubic((x+2*u)/3,(y+2*v)/3,(a+2*u)/3,(b+2*v)/3,a,b);
   }else if(key==='A')arc(x,y,next(),next(),next(),flag(),flag(),X(),Y(),point,cubic);
   else throw Error('SVG 路徑指令不正確。');
  }
  prev=key;
 }
 finish(false);requirePath(stops.length,bad);return {nodes,stops};
}

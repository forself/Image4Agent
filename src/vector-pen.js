import {dot,fitPath,mapNodes,maxNodes,nearestSegment,splitCurve,tracePath,requirePath} from './vector-path.js';

function convert(l,nodes,local=false){
 const a=l.rotation*Math.PI/180,s=Math.sin(a),c=Math.cos(a),x=l.x+l.width/2,y=l.y+l.height/2;
 const w=l.width*(l.flipX?-1:1),h=l.height*(l.flipY?-1:1);
 return mapNodes(nodes,local?(u,v)=>[
  .5+((u-x)*c+(v-y)*s)/w,.5+((v-y)*c-(u-x)*s)/h
 ]:(u,v)=>[
  x+(u-.5)*w*c-(v-.5)*h*s,y+(v-.5)*h*c+(u-.5)*w*s
 ]);
}
const unpack=l=>({nodes:convert(l,l.nodes),stops:l.stops.map(s=>s.slice())});
const gap=(p,n,i=0)=>Math.hypot(p.x-n[i],p.y-n[i+1]);
const anchored=(n,i)=>n[0]===n[i]&&n[1]===n[i+1];
const available=l=>l?.type==='path'&&l.visible&&!l.locked;
export function createPen(e,board,status){
 let pending=[],drag=null,index=-1,target=null;
 const ratio=()=>e.ratio?.()||e.width/(board.getBoundingClientRect().width||e.width);
 const refresh=()=>e.refresh?e.refresh():e.render();
 const usable=()=>available(e.active)&&e.tool==='node';
 function cancel(){
  if(!drag)return;
  const {id,before}=drag;drag=null;
  if(board.hasPointerCapture(id))board.releasePointerCapture(id);
  if(before)pending=before;
  refresh();
 }
 function reset(){pending=[];target=null;index=-1;if(drag)drag.before=null;cancel();refresh()}
 function finish(closed=false){
  if(e.tool!=='pen'||pending.length<2){status('請先用鋼筆建立至少兩個節點。');return false}
  const {color,size,fill,dashed,opacity}=e.options;
  const useFill=closed&&fill;
  const geom=fitPath(pending,[[pending.length,!!closed]],useFill?0:size/2);
  e.add('path',{...geom,color,size,opacity,dashed,fill:useFill,name:closed?'封閉曲線':'貝茲曲線'});
  pending=[];drag=null;
  e.setTool('node');
  index=e.active.nodes.length-1;target=e.activeId;refresh();
  status('拖曳節點或控制柄。點選線段可插入節點。');return true;
 }
 function commit(path){
  const l=e.active;
  requirePath(usable()&&target===l.id,'請先選取未鎖定的路徑。');
  // Keep masked and grouped layers in their original local frame. Group
  // transforms and mask pixels must not move during a control point edit.
  if(l.group||l.mask||l.rotation||l.flipX||l.flipY){
   e.update({nodes:convert(l,path.nodes,true),stops:path.stops});
  }else e.update(fitPath(path.nodes,path.stops,l.fill?0:l.size/2));
 }
 function selected(){
  if(!usable()||e.activeId!==target||!e.active.nodes[index])return status('請在畫布上點選路徑的節點。');
  const path=unpack(e.active);
  let start=0;
  for(const [end,closed] of path.stops){
   if(index<end)return {path,start,end,closed};
   start=end;
  }
 }
 function remove(){
  if(e.tool==='pen'){pending.pop();refresh();return}
  const s=selected();if(!s)return;
  const {path,start,end}=s;
  if(end-start<=2)return status('每段路徑至少需要兩個節點，若要移除整條路徑請刪除圖層。');
  path.nodes.splice(index,1);for(const stop of path.stops)if(stop[0]>index)stop[0]--;
  index=Math.max(start,index-1);commit(path);status('已刪除節點。');
 }
 function toggle(){
  const s=selected();if(!s)return;
  const {path,start,end,closed}=s,n=path.nodes[index];
  const smooth=anchored(n,2)&&anchored(n,4);
  if(smooth){
   const a=path.nodes[index===start?(closed?end-1:start):index-1],b=path.nodes[index===end-1?(closed?start:end-1):index+1];
   const u=(b[0]-a[0])/4,v=(b[1]-a[1])/4;
   const dx=u||(!v?Math.max(ratio()*20,Math.abs(a[1]-n[1])/4):0);
   n.splice(2,4,n[0]-dx,n[1]-v,n[0]+dx,n[1]+v);
  }else path.nodes[index]=dot(n[0],n[1]);
  commit(path);status(smooth?'已延伸控制柄。':'已收回控制柄。');
 }
 function draw(g){
  if(e.tool!=='pen'&&!usable())return;
  const pen=e.tool==='pen',px=ratio(),theme=getComputedStyle(board);
  const dark=theme.getPropertyValue('--cl-teal-800').trim()||e.options.color;
  const light=theme.getPropertyValue('--cl-paper').trim()||g.fillStyle;
  const {nodes,stops}=pen?{nodes:pending,stops:[[pending.length,false]]}:drag?.path||unpack(e.active);
  if(!nodes.length)return;
  const active=pen?nodes.length-1:target===e.activeId?index:-1;
  g.save();
  g.lineCap=g.lineJoin='round';
  g.beginPath();tracePath(g,nodes,stops);
  if(pen||drag){
   const props=pen?e.options:e.active;
   g.lineWidth=props.size;g.strokeStyle=g.fillStyle=props.color;
   g.globalAlpha=props.opacity;
   if(props.dashed)g.setLineDash([props.size*3,props.size*2]);
   if(!pen&&props.fill)g.fill(props.evenOdd?'evenodd':'nonzero');else g.stroke();
   g.setLineDash([]);g.globalAlpha=1;
  }
  g.strokeStyle=light;g.lineWidth=px*2;g.stroke();
  g.strokeStyle=dark;g.lineWidth=px;g.stroke();
  const n=nodes[active];
  if(n){
   g.beginPath();g.moveTo(n[2],n[3]);g.lineTo(n[0],n[1]);g.lineTo(n[4],n[5]);
   g.strokeStyle=light;g.lineWidth=px*3;g.stroke();
   g.strokeStyle=dark;g.lineWidth=px*1.5;g.stroke();
   g.fillStyle=light;
   for(const i of [2,4])if(!anchored(n,i)){
    g.beginPath();g.arc(n[i],n[i+1],4.5*px,0,2*Math.PI);g.fill();g.stroke();
   }
  }
  g.lineWidth=px*1.5;
  nodes.forEach(([x,y],i)=>{
   g.fillStyle=i===active?dark:light;g.strokeStyle=i===active?light:dark;
   const half=px*(i===active?5:4);
   g.fillRect(x-half,y-half,2*half,2*half);g.strokeRect(x-half,y-half,2*half,2*half);
  });
  g.restore();
 }
 const snap=(p,handle=false)=>{
  const {grid,gridSize:s}=e.options;
  return !grid||handle?p:{x:Math.round(p.x/s)*s,y:Math.round(p.y/s)*s};
 };
 function down(ev){
  if(!['pen','node'].includes(e.tool)||ev.button!==0||ev.defaultPrevented)return;
  if(ev.isPrimary===false){if(ev.pointerType==='touch')cancel();return}
  if(drag)return;
  ev.preventDefault();board.focus({preventScroll:true});
  const raw=e.point(ev),p=snap(raw),radius=(ev.pointerType==='touch'?15:9)*ratio();
  const base={id:ev.pointerId,start:p};
  if(e.tool==='pen'){
   // Delay completion until release. A second finger can interrupt a pinch
   // even when the first touch lands exactly on the start or final anchor.
   const first=pending.length>=2&&gap(raw,pending[0])<=radius;
   if(first||pending.length>=2&&gap(raw,pending.at(-1))<=radius){
    drag={...base,finish:true,closed:first,raw,radius};board.setPointerCapture(ev.pointerId);return;
   }
   requirePath(pending.length<maxNodes,'每條路徑最多 4,096 個節點。');
   drag={...base,before:pending.slice()};pending.push(dot(p.x,p.y));
  }else{
   let pick=null;
   const candidates=[e.active,...e.layers.slice().reverse().filter(l=>l.id!==e.activeId)].filter(available);
   for(const l of candidates){
    const path=unpack(l);
    if(l.id===target&&path.nodes[index]){
     const n=path.nodes[index];
     for(const k of [2,4])if(!anchored(n,k)&&gap(raw,n,k)<=Math.min(radius,gap(raw,n)))pick={l,path,i:index,k};
    }
    if(!pick){
     let min=radius;
     path.nodes.forEach((n,i)=>{const d=gap(raw,n);if(d<=min){min=d;pick={l,path,i,k:0}}});
    }
    if(!pick){
     const nearest=nearestSegment(path,raw,Math.max(radius,l.fill?0:l.size/2));
     if(nearest){
      requirePath(path.nodes.length<maxNodes,'每條路徑最多 4,096 個節點。');
      pick={l,path,i:splitCurve(path,nearest),k:0,split:true};
     }
    }
    if(pick)break;
   }
   if(!pick){status('請點選路徑節點、控制柄或線段。鎖定的圖層需先解鎖。');return}
   const {l,i,k,path,split}=pick;
   e.select(l.id);target=l.id;index=i;
   drag={...base,start:snap(raw,k!==0),path,k,origin:path.nodes[i].slice(),split};
  }
  board.setPointerCapture(ev.pointerId);refresh();
 }
 function move(ev){
  if(!drag||drag.id!==ev.pointerId||drag.finish)return;
  const {start,k,origin,path}=drag;
  const p=snap(e.point(ev),!!k);
  const dx=p.x-start.x,dy=p.y-start.y;
  if(!path){
   const n=pending.at(-1);
   if(!n)return;
   const curve=Math.hypot(dx,dy)>2*ratio();
   n.splice(2,4,...(curve?[start.x-dx,start.y-dy,p.x,p.y]:[start.x,start.y,start.x,start.y]));
  }else{
   const n=path.nodes[index];
   if(k){n[k]=origin[k]+dx;n[k+1]=origin[k+1]+dy}
   else for(let i=0;i<6;i+=2){n[i]=origin[i]+dx;n[i+1]=origin[i+1]+dy}
   drag.moved=dx!==0||dy!==0;
  }
  refresh();
 }
 function up(ev){
  if(!drag||drag.id!==ev.pointerId)return;
  move(ev);const g=drag;drag=null;
  if(g.finish){
   if(gap(e.point(ev),[g.raw.x,g.raw.y])<=g.radius)finish(g.closed);
   return;
  }
  if(g.path&&(g.moved||g.split))commit(g.path);
  if(g.split)status('已插入節點。');
  refresh();
 }
 const lost=ev=>{if(drag?.id===ev.pointerId)cancel()};
 const handlers=[];
 for(const [name,fn] of Object.entries({pointerdown:down,pointermove:move,pointerup:up,pointercancel:lost,lostpointercapture:lost})){
  const listener=ev=>{try{fn(ev)}catch(err){cancel();refresh();status(err.message)}};
  board.addEventListener(name,listener);handlers.push([name,listener]);
 }
 return {draw,finish,remove,toggle,reset,cancel,destroy(){
  for(const [name,fn] of handlers)board.removeEventListener(name,fn);
  reset();
 }};
}

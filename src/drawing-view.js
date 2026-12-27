// View-only transformation. Document pixels, editable paths, OCR boxes and mask
// are in the same coordinate system. Never bake a pinch or rotation into PNG.
export function drawingView({viewport,stack,board,readout,engine,interrupt,report}){
 const touches=new Map(),ignored=new Set();
 let factor=1,angle=0,dx=0,dy=0,ratio=1,pinch=null,pan=null,pen=null,penOnly=false;
 let guardUntil=0,delayed=null,restoreTool=null,renderFrame;
 const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
 const wrap=a=>((a%360)+540)%360-180;
 const rotate=(x,y,deg)=>{
  const a=deg*Math.PI/180;
  return {x:x*Math.cos(a)-y*Math.sin(a),y:x*Math.sin(a)+y*Math.cos(a)};
 };
 function point(ev){
  const b=stack.getBoundingClientRect(),e=engine();
  const p=rotate(ev.clientX-b.left-b.width/2,ev.clientY-b.top-b.height/2,-angle);
  return {x:clamp(p.x*ratio+e.width/2,-65536,65536),y:clamp(p.y*ratio+e.height/2,-65536,65536),
   pressure:ev.pointerType==='pen'&&ev.pressure>0?ev.pressure:null};
 }
 function fit(reset=false){
  if(reset){factor=1;angle=dx=dy=0}
  const w=viewport.clientWidth,h=viewport.clientHeight,e=engine();
  if(!w||!h)return;
  const z=Math.min((w-32)/e.width,(h-32)/e.height)*factor;
  ratio=1/Math.max(.0001,z);
  const radius=Math.hypot(e.width,e.height)/ratio/2;
  dx=clamp(dx,-w/2-radius+24,w/2+radius-24);dy=clamp(dy,-h/2-radius+24,h/2+radius-24);
  stack.style.width=e.width/ratio+'px';stack.style.height=e.height/ratio+'px';
  stack.style.transform='translate(-50%, -50%) translate('+dx+'px,'+dy+'px) rotate('+angle+'deg)';
  readout.textContent=e.width+' × '+e.height+'  ·  '+Math.round(100*factor)+'%'+(Math.abs(angle)>.5?'  ·  '+Math.round(angle)+'°':'');
  stack.dataset.zoom=String(factor);stack.dataset.rotation=String(angle);
  cancelAnimationFrame(renderFrame);
  renderFrame=requestAnimationFrame(()=>{if(viewport.clientWidth)e.render()});
 }
 function change(ratio,delta=0,origin={x:0,y:0},target=origin){
  const next=clamp(factor*ratio,.15,24),z=next/factor;
  const p=rotate((dx-origin.x)*z,(dy-origin.y)*z,delta);
  factor=next;angle=wrap(angle+delta);dx=target.x+p.x;dy=target.y+p.y;fit();
 }
 function local(ev){
  const b=viewport.getBoundingClientRect();
  return {x:ev.clientX-b.left-b.width/2,y:ev.clientY-b.top-b.height/2};
 }
 function two(){
  const [a,b]=touches.values();
  return {x:(a.x+b.x)/2,y:(a.y+b.y)/2,d:Math.max(6,Math.hypot(b.x-a.x,b.y-a.y)),a:Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI};
 }
 const capture=id=>{try{viewport.setPointerCapture(id)}catch{}};
 const block=ev=>{ev.preventDefault();ev.stopImmediatePropagation()};
 function halt(){
  if(!pinch&&!pan)interrupt();
  delayed=pan=pinch=null;
  for(const id of touches.keys()){ignored.add(id);capture(id)}
 }
 function down(ev){
  const id=ev.pointerId,touch=ev.pointerType==='touch',e=engine();
  if(ev.pointerType==='pen'){
   if(touches.size)halt();
   pen=id;guardUntil=performance.now()+550;
   if(ev.button===5&&ev.target===board){restoreTool=e.tool;e.setTool('eraser')}
  }
  if(touch){
   if(pen!==null||performance.now()<guardUntil||(ev.width>48&&ev.height>48)){
    ignored.add(id);capture(id);block(ev);return;
   }
   touches.set(id,local(ev));
   if(touches.size>1){
    if(!pinch){halt();pinch=two()}else{ignored.add(id);capture(id)}
    block(ev);return;
   }
   if(penOnly&&e.tool!=='hand'){ignored.add(id);capture(id);block(ev);return}
   // Defer single-tap actions until a second finger can no longer cancel them.
   if(ev.target===board&&['text','picker','cloneSource','polygon'].includes(e.tool)){
    delayed=ev;capture(id);block(ev);return;
   }
  }
  if(ev.button===1||(e.tool==='hand'&&ev.target!==document.getElementById('edMask'))){
   pan={id,x:ev.clientX-dx,y:ev.clientY-dy};capture(id);block(ev);
  }
 }
 function move(ev){
  const id=ev.pointerId;
  if(ev.pointerType==='pen')guardUntil=performance.now()+350;
  if(touches.has(id)){
   touches.set(id,local(ev));
   if(pinch&&touches.size>=2){
    const p=two();
    change(p.d/pinch.d,wrap(p.a-pinch.a),pinch,p);pinch=p;
    block(ev);return;
   }
  }
  if(ignored.has(id)||delayed?.pointerId===id){block(ev);return}
  if(pan?.id===id){dx=ev.clientX-pan.x;dy=ev.clientY-pan.y;fit();block(ev)}
 }
 function end(ev){
  const id=ev.pointerId;
  if(pen===id){
   pen=null;guardUntil=performance.now()+450;
   if(restoreTool){const old=restoreTool;restoreTool=null;queueMicrotask(()=>engine().setTool(old))}
  }
  if(touches.delete(id)&&pinch)pinch=touches.size>=2?two():null;
  if(pan?.id===id){pan=null;block(ev);return}
  if(ignored.delete(id)){block(ev);return}
  if(delayed?.pointerId===id){
   delayed=null;
   if(ev.type==='pointerup')try{engine().tap(ev)}catch(err){report(err.message)}
   block(ev);
  }
 }
 for(const [event,fn] of Object.entries({pointerdown:down,pointermove:move,pointerup:end,pointercancel:end})){
  viewport.addEventListener(event,fn,{capture:true,passive:false});
 }
 viewport.addEventListener('wheel',ev=>{
  ev.preventDefault();
  if(ev.ctrlKey||ev.metaKey||!ev.shiftKey)change(Math.exp(-clamp(ev.deltaY,-240,240)*.002),0,local(ev));
  else{dx-=ev.deltaY;dy-=ev.deltaX;fit()}
 },{passive:false});
 function clear(){
  cancelAnimationFrame(renderFrame);touches.clear();ignored.clear();
  pinch=pan=delayed=pen=restoreTool=null;guardUntil=0;
 }
 return {fit,point,clear,ratio:()=>ratio,zoom:change,rotate:deg=>change(1,deg),
  onlyPen:b=>{penOnly=b;report(b?'已啟用手寫筆專用。雙指仍可移動、縮放與旋轉。':'單指可繪圖，雙指可移動、縮放與旋轉。')}};
}

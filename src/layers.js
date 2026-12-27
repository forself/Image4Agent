// The document contains only ordered layers and a stable active ID. Snapshots
// share immutable layer records. A stroke copies only its destination pixels.
import {shapes,blends,clip,ctx,check,dimensions,surface,copy,defaults,change,record,revise,
  draw,hit,position,center,bounds,rotate,maxLayers,encode,restoreRecord} from './layers-model.js';
import {beginStroke,maskFor} from './layers-brush.js';

import {paintLayers,effectDefaults,clipHit} from './effects.js';
import {lassoSelection,wandSelection,invertSelection,featherSelection,drawSelection} from './selection.js';
export {blends};
const transforms=['move','scale','rotate'];
const brushes=['brush','eraser','fill','clone','mosaic','blur','mask','reveal'];
const tools=[...transforms,...brushes,...shapes,'polygon','text','hand','picker','cloneSource','select','pen','node','lasso','wand'];
const groupOf=(s,l)=>l.group?s.layers.filter(p=>p.group===l.group):[l];
const find=(s,id=s.activeId)=>s.layers.find(l=>l.id===id);
const patch=(s,id,value)=>({...s,layers:s.layers.map(l=>l.id===id?value:l)});
const distance=(a,b)=>Math.hypot(a.x-b.x,a.y-b.y);
const angle=(p,c)=>Math.atan2(p.y-c.y,p.x-c.x)*180/Math.PI;
const delta=a=>((a+540)%360+360)%360-180;
const grouped=(s,id)=>s.layers.filter(l=>l.group===id).length>1;
function inserted(s,l,index){
  check(s.layers.length<maxLayers,'圖層過多，請先合併部分圖層。');
  const layers=s.layers.slice();
  layers.splice(index??layers.length,0,l);
  return {layers,activeId:l.id};
}
function unlock(l){
  check(l,'請先選取圖層。');
  check(!l.locked,'請先解除圖層鎖定。');
}
function writeable(l){
  unlock(l);check(l.visible,'請先顯示要編輯的圖層。');
}
function moved(l,pivot,scale,rotation,dx,dy){
  const c=rotate(center(l),pivot,rotation);
  const width=clip(l.width*scale,1,65536),height=clip(l.height*scale,1,65536);
  return {...l,width,height,rotation:delta(l.rotation+rotation),
    x:clip(pivot.x+(c.x-pivot.x)*scale+dx-width/2,-65536,65536),
    y:clip(pivot.y+(c.y-pivot.y)*scale+dy-height/2,-65536,65536)};
}
function shapeProps(tool,p,q,size,shift){
  const dx=q.x-p.x,dy=q.y-p.y;
  if(tool==='arrow'||tool==='line'){
    const width=Math.max(1,distance(p,q));
    const height=tool==='arrow'?Math.max(10,size*5.2):size;
    const rotation=shift?Math.round(angle(q,p)/15)*15:angle(q,p);
    const c=rotate({x:p.x+width/2,y:p.y},p,rotation);
    return {x:c.x-width/2,y:c.y-height/2,width,height,rotation};
  }
  const d=Math.max(1,Math.abs(dx),Math.abs(dy));
  const width=shift?d:Math.max(1,Math.abs(dx)),height=shift?d:Math.max(1,Math.abs(dy));
  return {x:p.x-(dx<0?width:0),y:p.y-(dy<0?height:0),width,height};
}
function area(a,b,w,h){
  const x=clip(Math.floor(Math.min(a.x,b.x)),0,w-1),y=clip(Math.floor(Math.min(a.y,b.y)),0,h-1);
  return {x,y,width:clip(Math.ceil(Math.max(a.x,b.x))-x,1,w-x),height:clip(Math.ceil(Math.max(a.y,b.y))-y,1,h-y)};
}

export function createLayers(canvas,hooks={}){
  const context=ctx(canvas);
  let width=1,height=1,state={layers:[],activeId:null},options=defaults(),tool='move';
  let selection=null,clone=null,seq=0,gesture=null,frame=0,batch=null,revision=0,disposed=false;
  const past=[],future=[];
  let polygon=[],lastTap=0;
  const active=()=>find(state)??null;
  const uid=prefix=>{
    let id;
    do{id=prefix+(++seq)}while(state.layers.some(l=>l.id===id||l.group===id));
    return id;
  };
  function composite(g){
    g.clearRect(0,0,width,height);
    paintLayers(g,state.layers,draw);
  }
  function flatten(){
    gesture?.stroke?.flush();
    const c=surface(width,height);
    composite(ctx(c));return c;
  }
  function layerCanvas(id=state.activeId){
    const l=find(state,id);check(l,'找不到所選圖層。');
    const c=surface(width,height);
    paintLayers(ctx(c),state.layers,draw,id);return c;
  }
  const ratio=()=>hooks.ratio?.()||width/(canvas.getBoundingClientRect().width||width);
  function guides(){
    hooks.onGuides?.(context,api);
    const l=active(),outline=transforms.includes(tool)&&l?.visible;
    if(polygon.length){
      const g=context;
      g.save();g.lineWidth=options.size;g.lineJoin='round';g.strokeStyle=g.fillStyle=options.color;
      g.globalAlpha=options.opacity;
      g.beginPath();
      polygon.forEach((p,i)=>i?g.lineTo(p.x,p.y):g.moveTo(p.x,p.y));
      if(polygon.length>=3&&options.fill){g.closePath();g.fill()}
      else{if(options.dashed)g.setLineDash([options.size*3,options.size*2]);g.stroke()}
      g.restore();
    }
    if(!options.grid&&!outline&&!polygon.length&&!selection&&!gesture?.lasso&&!(clone&&tool==='clone'))return;
    const px=ratio();
    const theme=getComputedStyle(canvas);
    const light=theme.getPropertyValue('--cl-paper'),dark=theme.getPropertyValue('--cl-teal-800');
    if(!light||!dark){
      if(polygon.length){
        context.save();context.fillStyle=options.color;
        for(const p of polygon){context.beginPath();context.arc(p.x,p.y,2*px,0,Math.PI*2);context.fill()}
        context.restore();
      }
      return;
    }
    const g=context;
    if(options.grid){
      // Preserve a legible grid when zoomed out by skipping minor divisions.
      const step=options.gridSize*Math.max(1,Math.ceil(6*px/options.gridSize));
      g.save();g.beginPath();
      for(let x=step;x<width;x+=step){g.moveTo(x,0);g.lineTo(x,height)}
      for(let y=step;y<height;y+=step){g.moveTo(0,y);g.lineTo(width,y)}
      g.globalAlpha=.32;g.lineWidth=px;g.strokeStyle=dark;g.stroke();
      g.setLineDash([3*px,3*px]);g.strokeStyle=light;g.stroke();g.restore();
    }
    g.save();g.beginPath();
    if(outline){
      g.save();position(g,l);g.rect(0,0,l.width,l.height);g.restore();
      if(l.group){
        const b=bounds(groupOf(state,l));g.rect(b.x,b.y,b.width,b.height);
      }
    }
    for(const p of polygon){
      g.moveTo(p.x+4*px,p.y);g.arc(p.x,p.y,4*px,0,Math.PI*2);
    }

    if(clone&&tool==='clone'){
      g.moveTo(clone.x-8*px,clone.y);g.lineTo(clone.x+8*px,clone.y);
      g.moveTo(clone.x,clone.y-8*px);g.lineTo(clone.x,clone.y+8*px);
    }
    g.lineWidth=px*1.5;g.strokeStyle=light;g.stroke();
    g.strokeStyle=dark;g.setLineDash([px*5,px*4]);g.stroke();g.restore();
    drawSelection(g,selection,gesture?.lasso,px,light,dark);
  }
  function render(){
    cancelAnimationFrame(frame);frame=0;
    if(disposed)return;
    if(canvas.width!==width)canvas.width=width;
    if(canvas.height!==height)canvas.height=height;
    gesture?.stroke?.flush();composite(context);guides();
  }
  function preview(){
    if(!frame)frame=requestAnimationFrame(()=>{
      try{render()}catch(error){failed(error)}
    });
  }
  function notify(reason){
    if(batch)return;
    render();hooks.onChange?.(api,reason);
  }
  function cancel(){
    if(polygon.length){polygon=[];lastTap=0;render()}
    if(!gesture)return;
    const g=gesture;
    gesture=null;state=g.before;selection=g.selection;
    if(canvas.hasPointerCapture(g.id))canvas.releasePointerCapture(g.id);
    render();
  }
  function failed(error){
    cancel();if(hooks.onError)hooks.onError(error);else throw error;
  }
  function budget(s,seen){
    let sum=0;
    for(const l of s.layers)for(const c of [l.bitmap,l.mask]){
      if(c&&!seen?.has(c)){sum+=c.width*c.height;seen?.add(c)}
    }
    return sum;
  }
  function commit(next,reason,before=state){
    if(before===next)return;
    check(!disposed);
    if(batch){state=next;return}
    check(budget(next)<=160000000,'圖層像素總數過大，請先縮小圖片或合併圖層。');
    state=next;revision++;past.push(before);future.length=0;
    const seen=new Set();budget(state,seen);
    let pixels=0;
    for(let i=past.length-1;i>=0;i--){
      pixels+=budget(past[i],seen);
      if(i!==past.length-1&&(pixels>32000000||past.length-i>60)){
        past.splice(0,i+1);break;
      }
    }
    notify(reason);
  }
  function transaction(fn){
    cancel();
    if(batch)return fn(api);
    batch=state;
    const before=state;
    let result,next;
    try{
      result=fn(api);
      check(!result?.then,'批次圖層操作必須同步完成。');next=state;
    }finally{batch=null;state=before}
    commit(next,'batch');return result;
  }
  function history(from,to,reason){
    check(!batch);cancel();if(!from.length)return false;
    to.push(state);state=from.pop();revision++;notify(reason);return true;
  }
  function open(next,w,h,reason){
    check(!batch&&!disposed);
    dimensions(w,h);cancel();
    width=w;height=h;state=next;revision++;
    past.length=future.length=0;clone=selection=null;
    notify(reason);return active();
  }
  function reset(source,name=''){
    const l=record(uid('l'),'image',{name},options,copy(source));
    return open({layers:[l],activeId:l.id},l.width,l.height,'reset');
  }
  function blank(w,h){
    const l=record(uid('l'),'paint',{},options,surface(w,h));
    return open({layers:[l],activeId:l.id},w,h,'reset');
  }
  async function restore(data){
    const started=revision;
    const doc=await restoreRecord(data);
    check(started===revision&&!disposed,'編輯內容已變更，請重新開啟專案。');
    return open({layers:doc.layers,activeId:doc.activeId},doc.width,doc.height,'restore');
  }
  function select(id){
    cancel();check(find(state,id),'找不到所選圖層。');
    if(id!==state.activeId){state={...state,activeId:id};notify('select')}
    return active();
  }
  function setTool(value){
    check(tools.includes(value),'不支援這項繪圖工具。');
    if(value!==tool){cancel();tool=value;notify('tool')}
  }
  function configure(props){
    options=change(options,props);
    if(polygon.length||props.grid!==undefined||props.gridSize!==undefined)render();
    return options;
  }
  function add(type,props={},source=null){
    cancel();
    let image=null;
    if(type==='image'){check(source,'請先選取圖片。');image=copy(source)}
    if(type==='paint')image=source?copy(source):surface(width,height);
    const l=record(uid('l'),type,type==='adjustment'?{width,height,...props}:props,options,image);
    commit(inserted(state,l),'add');return l;
  }
  function update(props,id=state.activeId){
    cancel();
    const l=find(state,id);check(l,'找不到所選圖層。');
    if(l.locked)check(Object.keys(props).every(k=>['locked','visible','name'].includes(k)),'請先解除圖層鎖定。');
    const next=revise(l,props);
    if(Object.keys(next).every(k=>l[k]===next[k]))return l;
    let out=patch(state,id,next);
    if(l.group&&['x','y','rotation','width','height'].some(k=>props[k]!=null&&l[k]!==next[k])){
      const c=center(l),to=center(next),dx=to.x-c.x,dy=to.y-c.y;
      const scale=props.width!=null?next.width/l.width:next.height/l.height;
      out.layers=out.layers.map(p=>{
        if(p.id===id||p.group!==l.group)return p;
        unlock(p);return moved(p,c,scale,next.rotation-l.rotation,dx,dy);
      });
    }
    commit(out,'update');return next;
  }
  function replace(source,id=state.activeId,whole=false){
    cancel();const l=find(state,id);unlock(l);
    const image=copy(source);
    const next=record(id,'image',whole?{...l,...effectDefaults(options.color),x:0,y:0,width,height,rotation:0,flipX:false,flipY:false,
      opacity:1,brightness:100,contrast:100,saturation:100,hue:0}:l,options,image);
    next.group=l.group;
    if(!whole)next.mask=l.mask;
    commit(patch(state,id,next),'replace');return next;
  }
  function tidy(s){
    return {...s,layers:s.layers.map(l=>l.group&&!grouped(s,l.group)?{...l,group:null}:l)};
  }
  function remove(id=state.activeId){
    cancel();const l=find(state,id);unlock(l);
    const i=state.layers.indexOf(l),layers=state.layers.filter(a=>a!==l);
    const activeId=id===state.activeId?(layers[Math.min(i,layers.length-1)]?.id??null):state.activeId;
    commit(tidy({layers,activeId}),'remove');return active();
  }
  function duplicate(id=state.activeId){
    cancel();const l=find(state,id);check(l,'請先選取圖層。');
    const next={...l,id:uid('l'),group:null,locked:false};
    commit(inserted(state,next,state.layers.indexOf(l)+1),'duplicate');return next;
  }
  function reorder(id,index){
    cancel();const l=find(state,id);unlock(l);check(Number.isInteger(index));
    const layers=state.layers.slice(),i=layers.indexOf(l);
    index=clip(index,0,layers.length-1);
    if(index===i)return;
    layers.splice(i,1);layers.splice(index,0,l);commit({...state,layers},'reorder');
  }
  function group(ids){
    cancel();const selected=new Set(ids);
    check(selected.size>=2,'請至少選取兩個圖層。');
    for(const id of selected)unlock(find(state,id));
    const group=uid('g');
    commit(tidy({...state,layers:state.layers.map(l=>selected.has(l.id)?{...l,group}:l)}),'group');
    return group;
  }
  function ungroup(id=state.activeId){
    cancel();const group=find(state,id)?.group||id;
    if(!group)return;
    const layers=state.layers.map(l=>l.group===group?{...l,group:null}:l);
    commit({...state,layers},'ungroup');
  }
  function editMask(id=state.activeId,invert=false){
    cancel();const l=find(state,id);unlock(l);
    if(!l.mask&&!invert)return;
    commit(patch(state,id,{...l,mask:invert?maskFor(l,true):null}),'mask');
  }
  function clearSelection(){cancel();selection=null;notify('selection')}

  function point(ev){
    if(hooks.point)return hooks.point(ev);
    const box=canvas.getBoundingClientRect();
    const x=(ev.clientX-box.left)*width/(box.width||width);
    const y=(ev.clientY-box.top)*height/(box.height||height);
    return {x:clip(x,-65536,65536),y:clip(y,-65536,65536),
      pressure:ev.pointerType==='pen'&&ev.pressure>0?ev.pressure:null};
  }
  function report(p){
    hooks.onPoint?.({x:clip(Math.floor(p.x),0,width-1),y:clip(Math.floor(p.y),0,height-1)});
  }
  function hitTest(p){
    for(let i=state.layers.length-1;i>=0;i--){
      const l=state.layers[i];
      if(l.type==='adjustment'&&l.id!==state.activeId)continue;
      if(hit(l,p)&&clipHit(state.layers,i,p,hit))return l;
    }
    return null;
  }
  function pick(p){
    const x=clip(Math.floor(p.x),0,width-1),y=clip(Math.floor(p.y),0,height-1);
    const rgb=ctx(flatten()).getImageData(x,y,1,1).data.subarray(0,3);
    const hex='#'+Array.from(rgb,c=>c.toString(16).padStart(2,'0')).join('');
    configure({color:hex});hooks.onPick?.(hex);notify('pick');return hex;
  }
  function textAt(p){
    const l=hitTest(p);
    if(l?.type==='text'){
      select(l.id);hooks.onText?.(l);return;
    }
    const next=add('text',{x:p.x,y:p.y,opacity:options.opacity,text:options.text||'文字'});
    hooks.onText?.(next);
  }
  function prepareBrush(g){
    let l=active();
    const direct=['mask','reveal','eraser'].includes(tool);
    if(direct||l?.type==='paint')writeable(l);
    else{
      l=record(uid('l'),'paint',{},options,surface(width,height));
      state=inserted(state,l);
    }
    g.stroke=beginStroke({tool,options,selection,clone,layer:l,width,height,flatten,start:g.start});
    state=patch(state,l.id,g.stroke.layer);
  }
  function finishPolygon(){
    if(polygon.length<3)return false;
    const xs=polygon.map(p=>p.x),ys=polygon.map(p=>p.y);
    const pad=options.fill?0:options.size/2;
    const x=Math.min(...xs)-pad,y=Math.min(...ys)-pad;
    const w=Math.max(1,Math.max(...xs)-x+pad),h=Math.max(1,Math.max(...ys)-y+pad);
    const points=polygon.map(p=>[(p.x-x)/w,(p.y-y)/h]);
    const l=record(uid('l'),'polygon',{points,x,y,width:w,height:h,opacity:options.opacity},options);
    const next=inserted(state,l);
    polygon=[];lastTap=0;
    commit(next,'draw');return true;
  }
  function vertex(p){
    const px=ratio(),now=performance.now();
    const n=polygon.length;
    if(n>=3&&distance(p,polygon[0])<6*px){finishPolygon();return}
    if(n&&distance(p,polygon[n-1])<3*px){
      if(n>=3&&now-lastTap<440)finishPolygon();
      return;
    }
    check(n<4096,'多邊形最多 4,096 個頂點。');
    polygon.push(p);lastTap=now;preview();
  }
  const snap=n=>Math.round(n/options.gridSize)*options.gridSize;
  const align=p=>options.grid&&([...shapes,'polygon','text','select'].includes(tool))
    ?{...p,x:snap(p.x),y:snap(p.y)}:p;
  function down(ev){
    if(disposed||batch||['pen','node','hand'].includes(tool)||ev.defaultPrevented||(ev.button!==0&&!(ev.pointerType==='pen'&&ev.button===5)))return;
    if(ev.isPrimary===false){
      if(ev.pointerType==='touch')cancel();
      return;
    }
    if(gesture)return;
    const p=align(point(ev));report(p);ev.preventDefault();
    canvas.focus({preventScroll:true});
    if(tool==='polygon'){vertex(p);return}
    if(tool==='picker'){pick(p);return}
    if(tool==='text'){textAt(p);return}
    if(tool==='cloneSource'||(tool==='clone'&&(!clone||ev.altKey))){
      clone={x:p.x,y:p.y};tool='clone';notify('clone');return;
    }
    if(tool==='move'){
      const l=hitTest(p);
      if(!l)return;
      if(l.id!==state.activeId)select(l.id);
      if(l.locked)return;
    }
    const g=gesture={id:ev.pointerId,start:p,last:p,before:state,selection};
    canvas.setPointerCapture(ev.pointerId);
    if(tool==='wand')selection=wandSelection(flatten(),p,options.tolerance);
    else if(tool==='lasso'){g.lasso=[p];selection=null}
    else if(tool==='select')selection=area(p,p,width,height);
    else if(transforms.includes(tool)){
      const l=active();writeable(l);
      g.members=groupOf(state,l);g.members.forEach(unlock);
      g.pivot=l.group?center(bounds(g.members)):center(l);
    }else if(shapes.includes(tool)){
      const props=shapeProps(tool,p,p,options.size,ev.shiftKey);
      const l=record(uid('l'),tool,{...props,opacity:options.opacity},options);
      state=inserted(state,l);
    }else prepareBrush(g);
    preview();
  }
  function dragTo(p,shift){
    p=align(p);
    const g=gesture;
    if(!g||!Number.isFinite(p.x)||!Number.isFinite(p.y))return;
    if(p.x===g.last.x&&p.y===g.last.y)return;
    g.last=p;
    if(g.stroke){g.stroke.stamp(p);return}
    if(tool==='wand')return;
    if(tool==='lasso'){if(g.lasso.length<8192)g.lasso.push(p);return}
    if(tool==='select'){selection=area(g.start,p,width,height);return}
    if(shapes.includes(tool)){
      const l=active();
      state=patch(state,l.id,{...l,...shapeProps(tool,g.start,p,l.size,shift)});return;
    }
    let dx=0,dy=0,scale=1,rotation=0;
    if(tool==='move'){
      dx=p.x-g.start.x;dy=p.y-g.start.y;
      if(options.grid){
        const l=find(g.before);
        dx=snap(l.x+dx)-l.x;dy=snap(l.y+dy)-l.y;
      }
      if(shift){if(Math.abs(dx)>Math.abs(dy))dy=0;else dx=0}
    }else if(tool==='scale'){
      const d=distance(g.start,g.pivot),b=bounds(g.members);
      scale=d>=2?distance(p,g.pivot)/d:1+(p.x-g.start.x+g.start.y-p.y)/Math.max(1,b.width,b.height);
      if(options.grid){
        const l=find(g.before);
        scale=Math.max(options.gridSize,snap(l.width*scale))/l.width;
      }
      scale=clip(scale,.001,1024);
    }else{
      rotation=delta(angle(p,g.pivot)-angle(g.start,g.pivot));
      if(shift)rotation=Math.round(rotation/15)*15;
    }
    const layers=g.before.layers.map(l=>g.members.includes(l)?moved(l,g.pivot,scale,rotation,dx,dy):l);
    state={...g.before,layers};
  }
  function move(ev){
    const p=point(ev);report(p);
    if(gesture?.id!==ev.pointerId)return;
    ev.preventDefault();
    if(gesture.stroke)for(const event of ev.getCoalescedEvents?.()||[])dragTo(point(event),event.shiftKey);
    dragTo(p,ev.shiftKey);preview();
  }
  function finish(ev){
    const g=gesture;
    if(g?.id!==ev.pointerId)return;
    dragTo(point(ev),ev.shiftKey);
    g.stroke?.finish();
    const next=state;
    if(['lasso','wand','select'].includes(tool)){
      if(tool==='lasso')selection=lassoSelection(g.lasso,width,height);
      gesture=null;notify('selection');return;
    }
    if(shapes.includes(tool)&&distance(g.start,g.last)<1){cancel();return}
    state=g.before;
    // Validate before releasing the pre-stroke snapshot. A failed edit must
    // leave the previously accepted document intact.
    gesture=null;
    try{commit(next,transforms.includes(tool)?'transform':'draw')}
    catch(error){render();throw error}
    if(next===g.before)render();
  }
  const lost=ev=>{if(gesture?.id===ev.pointerId)cancel()};
  const handlers=[];
  function listen(type,fn){
    const guarded=ev=>{try{fn(ev)}catch(error){failed(error)}};
    canvas.addEventListener(type,guarded);handlers.push([type,guarded]);
  }
  listen('pointerdown',down);listen('pointermove',move);listen('pointerup',finish);
  listen('pointercancel',lost);listen('lostpointercapture',lost);
  listen('dblclick',ev=>{
    if(tool==='polygon'){finishPolygon();return}
    if(tool!=='move')return;
    const l=hitTest(point(ev));if(l?.type==='text'){select(l.id);hooks.onText?.(l)}
  });
  function destroy(){
    if(disposed)return;
    disposed=true;revision++;
    for(const [type,fn] of handlers)canvas.removeEventListener(type,fn);
    cancelAnimationFrame(frame);gesture=clone=selection=null;
    past.length=future.length=0;state={layers:[],activeId:null};
    canvas.width=canvas.height=1;
  }
  const api={
    get width(){return width},get height(){return height},
    get layers(){return state.layers},get active(){return active()},get activeId(){return state.activeId},
    get options(){return options},get tool(){return tool},get selection(){return selection},
    get cloneSource(){return clone},get canUndo(){return !!past.length},get canRedo(){return !!future.length},
    reset,blank,select,setTool,configure,add,update,duplicate,replace,remove,reorder,group,ungroup,
    invertMask:id=>editMask(id,true),clearMask:id=>editMask(id,false),
    undo:()=>history(past,future,'undo'),redo:()=>history(future,past,'redo'),batch:transaction,
    serialize:()=>encode(gesture?.before||state,width,height),restore,
    tap:down,ratio,refresh:render,
    invertSelection(){cancel();selection=invertSelection(selection,width,height);notify('selection')},
    featherSelection(radius){cancel();selection=featherSelection(selection,width,height,radius);notify('selection')},
    render,flatten,layerCanvas,clearSelection,finishPolygon,cancel,destroy,point,pick,hitTest
  };
  return api;
}

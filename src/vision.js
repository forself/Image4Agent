import '../vendor/model4agent/vision/vision.js';
import '../vendor/model4agent/vision-panel.js';
import '../vendor/inpaint/inpaint.js';
import {sensitive} from './project.js';
import {BasicButton,FileInput,Progress,Link,Locale,Slider,ColorPicker,Checkbox,Dropdown} from 'bricks';
import {button,dialog,mount,$,message} from './ui.js';
import {decode,render} from './engine.js';
import {t} from './i18n.js';

const surface=(width,height)=>Object.assign(document.createElement('canvas'),{width,height});
const ctx=c=>c.getContext('2d',{willReadFrequently:true});
const pixels=c=>ctx(c).getImageData(0,0,c.width,c.height);
const release=c=>{if(c)c.width=c.height=1;};
function copy(source,max=Infinity){
  const k=Math.min(1,max/Math.max(source.width,source.height));
  const c=surface(Math.max(1,Math.round(source.width*k)),Math.max(1,Math.round(source.height*k)));
  ctx(c).drawImage(source,0,0,c.width,c.height);return c;
}
function keyed(input,color,tolerance){
  const key=parseInt(color.slice(1),16),d=input.data;
  for(let p=0;p<d.length;p+=4){
    const diff=Math.hypot(d[p]-(key>>16),d[p+1]-(key>>8&255),d[p+2]-(key&255));
    d[p+3]*=Math.max(0,Math.min(1,(diff-tolerance*3.9)/12));
  }
  return input;
}
function cover(c,source,blur=false){
  const g=ctx(c),w=c.width,h=c.height;
  const factor=Math.max(w/source.width,h/source.height)*(blur?1.15:1);
  g.save();if(blur)g.filter='blur('+Math.max(2,Math.round(Math.min(w,h)/48))+'px)';
  g.drawImage(source,(w-source.width*factor)/2,(h-source.height*factor)/2,source.width*factor,source.height*factor);g.restore();
}
// Blend in straight RGB while retaining the alpha reported by the model.
function blend(base,enhanced,amount){
  if(amount===100)return enhanced;
  const {width:w,height:h}=enhanced,canvas=surface(w,h),g=ctx(canvas);
  g.imageSmoothingQuality='high';g.drawImage(base,0,0,w,h);
  const original=pixels(canvas).data,image=pixels(enhanced),d=image.data;
  const ratio=amount/100;
  for(let i=0;i<d.length;i+=4)for(let j=i;j<i+3;j++)d[j]=original[j]+(d[j]-original[j])*ratio;
  g.putImageData(image,0,0);return canvas;
}
function trimmed(src){
  const {width:w,height:h}=src,d=pixels(src).data;
  let x0=w,y0=h,x1=-1,y1=-1;
  for(let y=0;y<h;y++)for(let x=0;x<w;x++){
    if(d[4*(y*w+x)+3]===0)continue;
    x0=Math.min(x0,x);x1=Math.max(x1,x);y0=Math.min(y0,y);y1=y;
  }
  if(x1<0)throw Error(t('emptyCut'));
  const c=surface(x1-x0+1,y1-y0+1);ctx(c).drawImage(src,-x0,-y0);
  c.trimOffset={x:x0,y:y0};return c;
}
// Work with coverage only. The original RGB pixels remain available for restore strokes.
function compose(base,mask,settings,full){
  const {width:w,height:h}=base,g=surface(w,h),p=ctx(g),factor=w/settings.originalWidth;
  if(settings.edge||settings.soft){
    p.filter='blur('+Math.max(.35,(settings.soft+Math.abs(settings.edge)*.65)*factor)+'px)';
    p.drawImage(mask,0,0,w,h);p.filter='none';
    if(settings.edge){
      const image=p.getImageData(0,0,w,h),d=image.data;
      for(let i=3;i<d.length;i+=4)d[i]=(d[i]-128)*1.8+128+settings.edge*16;
      p.putImageData(image,0,0);
    }
  }else p.drawImage(mask,0,0,w,h);
  p.globalCompositeOperation='source-in';p.drawImage(base,0,0,w,h);p.globalCompositeOperation='source-over';
  if(settings.bg!=='transparent'){
    p.globalCompositeOperation='destination-over';
    if(settings.bg==='solid'){p.fillStyle=settings.color;p.fillRect(0,0,w,h);}
    else if(settings.bg==='blur')cover(g,base,true);
    else if(settings.picture)cover(g,settings.picture);
    else if(full)throw Error(t('needBg'));
    p.globalCompositeOperation='source-over';
  }else if(settings.trim&&full){
    const out=trimmed(g);release(g);return out;
  }
  return g;
}
export const vision=globalThis.Model4AgentVision,repair=globalThis.Model4AgentInpaint;
export function imageLab({getActive,getItems,commit}){
  const show=(id,yes)=>{$(id).hidden=!yes;};
  const canvas=$('labCanvas'),status=$('labStatus');
  const report=(value,error=false)=>{status.textContent=value;status.dataset.error=String(error);};
  const lab=dialog('imageLab',t('ai'),clean,event=>{if(locked){event.preventDefault();stop();}});
  let locked=false,cancelled=false,enhance=false,method='model',ratio=2,level=2,partial=false;
  let base,working,output,mask,small,smallMask,modelPanel,sourceItem,ready=false,local=false;
  let strength=100,cutoutKind='object';
  let pen='browse',radius=16,portion=100,target=[.5,.5],key='#ffffff',tolerance=12;
  const settings={bg:'transparent',color:'#ffffff',soft:0,edge:0,trim:false,picture:null};
  const actions=[];
  function action(slot,id,key,fn,variant){
    const b=button(slot,id,t(key),fn,null,variant);actions.push(b);return b;
  }
  button('labDismiss','labClose',t('close'),()=>locked?stop():lab.close(),'close');
  const runBtn=action('labButtons','labRun','aiRun',()=>process(false),'primary');
  const apply=action('labButtons','labApply','applyAI',()=>process(true),'secondary');
  const multi=action('labButtons','labAll','batchAI',async()=>{
    if(await message(t('applyAsk'),t('applyDetail'),true))process(true,true);
  });
  const cancel=button('labButtons','labCancel',t('cancel'),stop);
  function choice(host,values,current,select){
    const list=values.map(([id,val])=>[action(host,'lab-'+id,id,()=>{select(val);sync();}),val]);
    function sync(){for(const [b,val] of list)b.element.setAttribute('aria-pressed',String(current()===val));}
    sync();return sync;
  }
  function slider(slot,min,max,value,change){
    const node=mount(new Slider({controlOnly:true,min,max,value,step:1,onInput:change}),slot);
    node.element.setAttribute('aria-label',$(slot).firstElementChild.textContent);
    return node;
  }
  const compare=slider('labCompare',0,100,100,v=>{portion=v;draw();});
  slider('labRadius',2,65,radius,v=>{radius=v;});
  slider('labSoft',0,16,0,v=>{settings.soft=v;draw();});
  slider('labEdge',-10,10,0,v=>{settings.edge=v;draw();});
  slider('labTolerance',0,100,tolerance,v=>{tolerance=v;invalidate();});
  const syncPen=choice('labPens',[['browse','browse'],['erase','erase'],['recover','recover']],()=>pen,v=>{
    pen=v;canvas.dataset.pen=String(v!=='browse');portion=100;compare.setValue(100);draw();
  });
  action('labPens','labClear','clearBrush',()=>{if(mask){ctx(mask).clearRect(0,0,mask.width,mask.height);ctx(mask).drawImage(output,0,0);updateMask();}});
  const syncMethod=choice('labMethod',[['model','model'],['key','key']],()=>method,v=>{method=v;invalidate();});
  const amount=slider('labStrength',0,100,strength,updateStrength);
  const profiles=choice('labProfile',[['artwork',100],['photos',65],['docs',35]],()=>strength,v=>{
    amount.setValue(v);updateStrength(v);
  });
  function updateStrength(v){
    strength=v;
    $('labAmount').textContent=v+'%';
    profiles();draw();
  }
  updateStrength(strength);
  choice('labScale',[['denoise',1],['twice',2],['four',4]],()=>ratio,v=>{ratio=v;invalidate();});
  choice('labLevel',[['mild',1],['normal',2],['strong',3]],()=>level,v=>{level=v;invalidate();});
  mount(new Checkbox({label:t('trim'),onChange:v=>{settings.trim=v;}}),'labTrim');
  mount(new Checkbox({label:t('area'),onChange:v=>{partial=v;invalidate();}}),'labArea');
  mount(new ColorPicker({value:key,label:t('pickColor'),onChange:v=>{key=v;invalidate();}}),'labKeyColor');
  mount(new ColorPicker({value:settings.color,label:t('bg'),onChange:v=>{settings.color=v;draw();}}),'labColors');
  const bgChoice=mount(new Dropdown({items:['transparent','solid','blur','photo'].map(value=>({value,label:t(value)})),
    value:settings.bg,onChange:v=>{settings.bg=v;sync();draw();}}),'labBgChoice');
  bgChoice.selector.setAttribute('aria-label',t('bg'));
  const bgFile=mount(new FileInput({accept:'image/jpeg,image/png,image/webp',multiple:false,onChange:async files=>{
    const file=files[0];bgFile.clear();if(!file)return;
    const item=sourceItem;
    try{
      const bitmap=await decode(file);
      if(item!==sourceItem||!lab.element.open){bitmap.close();return;}
      settings.picture?.close();settings.picture=bitmap;draw();
    }catch(e){report(e.message,true);}
  }}),'labUpload');
  bgFile.element.hidden=true;
  action('labUpload','labPick','chooseBg',()=>bgFile.element.click());
  function sync(){
    const busy=locked||modelPanel?.busy;
    show('labRemove',!enhance);show('labEnhance',enhance);show('labKey',method==='key');
    show('labLevel',ratio===1);show('labBrush',ready&&!enhance);
    show('labCompare',ready);show('labUpload',settings.bg==='photo');show('labColors',settings.bg==='solid');
    show('labTrim',settings.bg==='transparent');show('labAll',getItems().length>1);show('labCancel',locked);
    // During inference the panel manages its own lock, progress and cancel.
    // Keep the selection stable between images while the next source decodes.
    $('labPanel').inert=locked&&!modelPanel?.busy;
    for(const section of ['labRemove','labEnhance','labBrush','labCompare'])$(section).inert=busy;
    for(const b of actions)b.setDisabled(!!busy);
    runBtn.setDisabled(!!busy||!base);
    apply.setDisabled(!!busy||!ready||local);multi.setDisabled(!!busy||!ready||local);
    $('labButtons').dataset.phase=locked?'busy':ready&&!local?'apply':'preview';
    const timing=ready&&method==='model'&&modelPanel?.timing;
    $('labHint').textContent=(timing?timing+'　':'')+(ready?(local?t('partial'):enhance?t('changed'):t('maskHint')):base?t('local',{w:base.width,h:base.height}):'');
    canvas.dataset.pen=String(!busy&&ready&&!enhance&&pen!=='browse');
    canvas.dataset.result=String(ready);
  }
  function clearResult(){
    ready=false;local=false;pen='browse';syncPen();
    point=null;
    for(const x of [output,mask,smallMask])release(x);
    if(working&&working!==base)release(working);
    output=mask=smallMask=working=null;
  }
  function invalidate(){
    if(locked)return;
    clearResult();report('');sync();draw();
  }
  function modelState(){
    if(!modelPanel)return;
    // A rejected replacement ZIP, unload or cancelled batch can remove the
    // running model even if the selected category and model did not change.
    if(!locked&&ready&&method==='model'&&modelPanel.active!==modelPanel.selected){
      clearResult();draw();
    }
    sync();
  }
  function clean(){
    cancelled=true;modelPanel?.cancel();sourceItem=null;
    clearResult();release(base);release(small);base=small=null;
    settings.picture?.close();settings.picture=null;canvas.width=1;canvas.height=1;
    if(settings.bg==='photo'){settings.bg='transparent';bgChoice.setValue('transparent');}
  }
  function stop(){cancelled=true;modelPanel?.cancel();}
  function guard(){if(cancelled)throw new DOMException('Cancelled','AbortError');}
  function region(){
    const w=Math.min(128,base.width),h=Math.min(128,base.height);
    return [Math.min(base.width-w,Math.max(0,Math.round(target[0]*base.width-w/2))),
      Math.min(base.height-h,Math.max(0,Math.round(target[1]*base.height-h/2))),w,h];
  }
  function draw(){
    if(!small)return;
    const image=ready?output:small;
    const k=Math.min(1,1120/Math.max(image.width,image.height));
    const w=canvas.width=Math.max(1,Math.round(k*image.width)),h=canvas.height=Math.max(1,Math.round(k*image.height));
    const g=ctx(canvas);
    if(!ready){
      g.drawImage(small,0,0,w,h);
      if(enhance&&partial){
        const [x,y,rw,rh]=region();
        g.strokeStyle=getComputedStyle(document.documentElement).getPropertyValue('--cl-orange-300');
        g.lineWidth=3;g.strokeRect(x*w/base.width,y*h/base.height,rw*w/base.width,rh*h/base.height);
      }
      return;
    }
    let final=output;
    if(enhance&&strength!==100){
      const preview=copy(output,1120);final=blend(working,preview,strength);release(preview);
    }
    if(!enhance)final=compose(small,smallMask,{...settings,originalWidth:base.width},false);
    g.drawImage(final,0,0,w,h);
    if(final!==output)release(final);
    if(portion<100){
      const edge=Math.round(w*(100-portion)/100);
      g.save();g.beginPath();g.rect(0,0,edge,h);g.clip();g.clearRect(0,0,w,h);
      g.drawImage(working,0,0,w,h);g.restore();
      g.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--cl-teal-600');g.fillRect(edge-1,0,2,h);
    }
  }
  let point=null;
  function coords(e){
    const box=canvas.getBoundingClientRect();
    return [(e.clientX-box.left)/box.width,(e.clientY-box.top)/box.height];
  }
  function updateMask(){release(smallMask);smallMask=copy(mask,1120);draw();}
  function stroke(e){
    if(!point||!mask||locked||pen==='browse')return;
    const next=coords(e),g=ctx(mask),w=mask.width,h=mask.height;
    g.save();g.globalCompositeOperation=pen==='erase'?'destination-out':'source-over';
    g.lineWidth=2*radius*w/canvas.getBoundingClientRect().width;g.lineCap='round';
    g.beginPath();g.moveTo(point[0]*w,point[1]*h);g.lineTo(next[0]*w+.001,next[1]*h);g.stroke();g.restore();
    point=next;updateMask();
  }
  canvas.addEventListener('pointerdown',e=>{
    if(!base||locked||modelPanel?.busy)return;
    if(enhance&&partial){if(!ready)target=coords(e);invalidate();return;}
    if(!ready||!mask||pen==='browse')return;
    point=coords(e);canvas.setPointerCapture(e.pointerId);stroke(e);
  });
  canvas.addEventListener('pointermove',stroke);
  for(const event of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(event,()=>{point=null;});
  async function raw(item){
    const source=await decode(item.file);
    try{
      if(!item.crop&&!item.rotation)return copy(source);
      const {blob}=await render(source,{crop:item.crop,rotation:item.rotation,format:'png'});
      const image=await createImageBitmap(blob);
      try{return copy(image);}finally{image.close();}
    }finally{source.close();}
  }
  async function open(kind){
    if(locked||!getActive())return;
    sourceItem=getActive();cancelled=false;target=[.5,.5];
    if(!modelPanel){
      modelPanel=globalThis.Model4AgentVisionPanel.mount($('labPanel'),{
        ui:{BasicButton,FileInput,Progress,Link,Locale,Dropdown},privateSession:sensitive(),
        onChange:item=>{
          enhance=item.kind==='enhance';
          if(!enhance)cutoutKind=item.kind;
          method='model';syncMethod();invalidate();
        },
        onState:modelState
      });
    }
    modelPanel.select(kind==='object'?cutoutKind:kind);
    lab.showModal();lab.element.scrollTop=0;const item=sourceItem;
    try{
      const c=await raw(item);
      if(item!==sourceItem){release(c);return;}
      base=c;small=copy(c,1120);report(modelPanel.active===modelPanel.selected?'':t(enhance?'missing':'waiting'));
      sync();draw();
    }catch(e){report(e.message,true);}
  }
  async function transform(c){
    const scale=enhance?ratio:1;
    if(c.width*scale>16384||c.height*scale>16384||c.width*c.height*scale*scale>(enhance?16000000:32000000))throw Error(t('overAI'));
    const data=pixels(c);
    // Keep mask coverage separate from the original alpha. Apply source transparency once.
    if(!enhance)for(let a=3;a<data.data.length;a+=4)data.data[a]=255;
    if(!enhance&&method==='key')return keyed(data,key,tolerance);
    if(!modelPanel.active||modelPanel.active!==modelPanel.selected)throw Error(t('missing'));
    try{return await modelPanel.run(data,{task:enhance?ratio===1?'denoise':'upscale':'remove',scale,level});}
    catch(e){if(e.name==='AbortError')throw e;throw Error($('vpStatus').textContent||t('failed'));}
  }
  async function preview(){
    clearResult();sync();draw();report(t('pending'));working=base;local=enhance&&partial;
    if(local){
      const [x,y,w,h]=region();working=surface(w,h);ctx(working).drawImage(base,-x,-y);
    }
    const data=await transform(working);guard();
    output=surface(data.width,data.height);ctx(output).putImageData(data,0,0);
    if(!enhance){mask=copy(output);smallMask=copy(mask,1120);}
    ready=true;portion=100;compare.setValue(100);draw();report(data.width+' × '+data.height+' px');
    // On a phone the model picker and controls can be below the fold.
    lab.element.scrollTop=0;
  }
  async function save(all){
    const list=all?getItems().slice():[sourceItem];
    const replacements=new Map(),offsets=new Map();
    let total=0;
    for(const [index,item] of list.entries()){
      guard();report(t('aiBusy',{i:index+1,n:list.length}));
      const current=item===sourceItem;
      let input,final,effect;
      try{
        input=current?base:await raw(item);guard();
        if(current)effect=enhance?output:mask;
        else{
          const data=await transform(input);guard();effect=surface(data.width,data.height);ctx(effect).putImageData(data,0,0);
        }
        final=enhance?blend(input,effect,strength):compose(input,effect,{...settings,originalWidth:input.width},true);
        const blob=await new Promise(r=>final.toBlob(r,'image/png'));guard();
        if(!blob||blob.size>64*1048576)throw Error(t('failed'));
        total+=blob.size;if(total>512*1048576)throw Error(t('tooBig'));
        replacements.set(item,blob);
        if(final.trimOffset)offsets.set(item,final.trimOffset);
      }finally{
        if(!current){release(input);release(effect);}
        if(final!==effect)release(final);
      }
    }
    guard();await commit(replacements,!enhance&&settings.bg==='transparent',offsets);lab.close();
  }
  async function process(saveResult,all=false){
    if(locked||!base||modelPanel.busy)return;
    locked=true;cancelled=false;sync();
    try{if(saveResult)await save(all);else await preview();}
    catch(e){
      const stopped=cancelled||e.name==='AbortError';
      report(stopped?t('stopped'):e.message||t('failed'),!stopped);
    }
    finally{locked=false;modelState();}
  }
  addEventListener('pagehide',e=>{if(!e.persisted){clean();modelPanel?.destroy();}});
  return {open,releaseModel(){modelPanel?.destroy();modelPanel=null}};
}

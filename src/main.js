import {FileInput,Slider,Checkbox,Dropdown} from 'bricks';
import {$,mount,dispose,init,dialog,message,button,number,teardown} from './ui.js';
import {t} from './i18n.js';
import {decode,geometry,render} from './engine.js';
import {fileName,createZip} from './archive.js';
import {cropEditor} from './crop.js';
import {landscape} from './landscape.js';

import {adjustments,applyAdjust,encodeTarget} from './adjust.js';
import {loadFeature} from './features.js';
import {viewer,referenceFrame} from './viewer.js';
import {sidePanel} from './panel.js';
import {mobileWorkspace} from './mobile.js';
import {layoutTools} from './layout.js';

init();
const root=document.documentElement;
const defaults={format:'jpeg',quality:85,resize:'original',width:1280,height:960,allowUpscale:false};
const options={...defaults};
const MAX=512*1024*1024;
let items=[],active=null,source=null,result=null,view='output',revision=0,timer,readId=0;
let busy=false,aborted=false;
const put=(key,value)=>{$(key).textContent=value;};
const visible=(key,show)=>{$(key).hidden=!show;};
const status=text=>{put('status',text);$('status').title=text;};
const bytes=n=>n>1048575?(n/1048576).toFixed(2)+' MiB':n>1023?(n/1024).toFixed(1)+' KiB':n+' B';
const dims=o=>o.width+' × '+o.height+' px';
const settings=item=>({...options,crop:item.crop,rotation:item.rotation,adjust:adjust.settings(),applyAdjust,encodeTarget});
const outputName=(item,index)=>adjust.name(item,index,options.format)||fileName(item.file.name,options.format);
async function renderItem(item){
  if(item===active&&result)return result;
  const img=await decode(item.file);
  try{return await render(img,settings(item));}finally{img.close();}
}
const job=dialog('task','Image4Agent',null,e=>{e.preventDefault();aborted=true;});
button('stop','abort',t('cancel'),()=>{aborted=true;});
const picker=mount(new FileInput({multiple:true,accept:'image/png,image/jpeg,image/webp',onChange:files=>{
  const list=Array.from(files);picker.clear();addFiles(list);
}}),'open');
picker.element.hidden=true;
button('open','pickFiles',t('add'),()=>picker.element.click(),null,'primary');
const cropper=cropEditor(crop=>{active.crop=crop;edit();});
const cropBtn=button('edit','crop',t('crop'),()=>cropper(source,active),'trim');
const rotateBtn=button('edit','rotate',t('turn'),()=>{active.rotation=(active.rotation+90)%360;edit();},'turn-right');
const undo=button('edit','revert',t('revert'),()=>{active.rotation=0;active.crop=null;edit();},'refresh','icon');
const all=button('batch','applyAll',t('useAll'),async()=>{
  if(await message(t('askAll'),t('overwrite'),true)){
    for(const i of items){i.rotation=active.rotation;i.crop=active.crop;}
    highlights();status(t('done'));
  }
},'layers');
button('batch','clear',t('clear'),async()=>{
  if(!await message(t('askClear'),t('lose'),true))return;
  items=[];reset();await demo().catch(problem);
},'delete');
const proof=viewer();
let imported,referenceLoad,shownResult;
const viewTitle=k=>t(k==='compare'?'wipe':k);
const comparisons=new Map(['original','output','compare'].map(k=>[k,button('view','see-'+k,viewTitle(k),()=>chooseView(k))]));
const formats=new Map(['jpeg','png','webp'].map((k,i)=>[k,button('formats','fmt-'+k,['JPG','PNG','WebP'][i],()=>{
  options.format=k;refresh();edit();
})]));
const quality=mount(new Slider({controlOnly:true,min:1,max:100,value:options.quality,step:1,onInput:v=>{
  options.quality=v;put('qualityValue',v+'%');edit(120);
}}),'range');
quality.element.id='qualityRange';quality.element.setAttribute('aria-labelledby','qualityLabel');
const modes={original:'same',width:'byWidth',height:'byHeight',fit:'fit',exact:'exact'};
const sizing=mount(new Dropdown({items:Object.entries(modes).map(([value,k])=>({value,label:t(k)})),
  value:'original',onChange:value=>{options.resize=value;refresh();edit();}}),'mode');
sizing.selector.setAttribute('aria-labelledby','sizeLabel');
const numbers={};
for(const key of ['width','height']){
  const update=()=>{
    const draft=numbers[key].input.value;
    const next=/^\d+$/.test(draft)?Number(draft):0;
    if(options[key]!==next){ options[key]=next;edit(140); }
  };
  const n=numbers[key]=number(key,t(key),options[key],1,update);
  n.input.addEventListener('input',update);
  n.input.addEventListener('blur',update);
}
const bigger=mount(new Checkbox({label:t('allow'),onChange:b=>{options.allowUpscale=b;edit();}}),'upscale');
button('reset','resetSettings',t('reset'),reset,'refresh');
const bulk=button('downloads','saveAll',t('saveAll',{n:0}),batch,'download','primary');
const one=button('downloads','saveOne',t('download'),()=>{
  if(result)download(result.blob,outputName(active,items.indexOf(active)));
},null,'primary');
const adjust=adjustments({getActive:()=>active,getFormat:()=>options.format,edit,message});
let editor,lab,launchId=0;
const sharedActions={getActive:()=>active,getItems:()=>items,commit:applyImages};
async function launch(kind,blank=false){
  if(busy||document.querySelector('dialog[open]')||(!blank&&!source))return;
  const drawing=!['object','enhance'].includes(kind);
  const id=++launchId,item=active;
  const current=()=>id===launchId&&(blank||item===active)&&!busy&&!document.querySelector('dialog[open]');
  const group=$(blank?'drawingEntry':'visionTools');
  group.setAttribute('aria-busy','true');
  if(!blank)$('quickTools').setAttribute('aria-busy','true');
  const hint=drawing?'正在載入繪圖工作區…':'正在載入影像處理工具…';
  const announce=setTimeout(()=>{if(current())status(hint)},120);
  try{
    const tools=await loadFeature(drawing?'drawing':'vision');
    if(!current())return;
    if(drawing){
      editor??=tools.layerEditor({...sharedActions,appendDrawing,download,releaseModel:()=>lab?.releaseModel()});
      await editor.open(kind,blank);
    }else{
      lab??=tools.imageLab(sharedActions);
      await lab.open(kind);
    }
  }catch(error){
    if(current())await message('工具載入失敗',error.message);
  }finally{
    clearTimeout(announce);
    if(id===launchId){
      for(const el of [$('drawingEntry'),$('visionTools'),$('quickTools')])el.removeAttribute('aria-busy');
      if($('status').textContent===hint)status('');
    }
  }
}
const newDrawing=()=>launch('paint',true);
button('drawingEntry','newDrawing','新增繪圖',newDrawing,null,'secondary');
const tools=[
  button('creative','openEditor','繪圖與圖層',()=>launch('paint'),null,'secondary'),
  button('creative','openOCR','辨識文字（OCR）',()=>launch('ocr'),null,'secondary'),
  button('retouch','openRepair','移除物件',()=>launch('repair'),null,'secondary'),
  button('retouch','openCutout',t('cutout'),()=>launch('object')),
  button('retouch','openEnhance',t('enhance'),()=>launch('enhance'))
];
const restoreBtn=button('retouch','aiRestore',t('restore'),restoreSource,'refresh');
async function appendDrawing(blob){
  const keep=items.filter(i=>!i.demo);
  if(keep.length>=100||keep.reduce((sum,i)=>sum+i.file.size,blob.size)>MAX)throw Error(t('limit'));
  let n=1;
  while(keep.some(i=>i.file.name==='繪圖-'+n+'.png'))n++;
  const file=new File([blob],'繪圖-'+n+'.png',{type:'image/png'}),bitmap=await decode(file);
  const item=previewItem(file,bitmap);items=keep.concat(item);readId++;
  options.format='png';refresh();rebuild();await select(item,bitmap);
}
async function applyImages(changes,transparent,offsets){
  const next=[];
  let size=0,selected;
  for(const item of items){
    const blob=changes.get(item);
    let entry=item;
    if(blob){
      const file=new File([blob],item.file.name,{type:blob.type,lastModified:item.file.lastModified});
      const image=await decode(file);
      try{
        entry=previewItem(file,image,item.demo);
        entry.original=item.original||item.file;
        entry.frame=referenceFrame(item,image,offsets?.get(item));
      }finally{image.close();}
    }
    size+=entry.file.size;
    if(size>MAX)throw Error(t('tooBig'));
    next.push(entry);if(item===active)selected=entry;
  }
  items=next;
  if(transparent&&options.format==='jpeg'){options.format='png';refresh();}
  rebuild();await select(selected);
}
async function restoreSource(){
  const item=active;if(!item?.original)return;
  const file=item.original,bitmap=await decode(file);
  if(item!==active||!items.includes(item)){bitmap.close();return;}
  if(items.reduce((n,i)=>n+(i===item?file:i.file).size,0)>MAX){bitmap.close();message(t('restore'),t('tooBig'));return;}
  const replaced=previewItem(file,bitmap,item.demo);
  items[items.indexOf(item)]=replaced;rebuild();await select(replaced,bitmap);
}
layoutTools({getItems:()=>items,getActive:()=>active,renderItem,download,message});
const mobile=mobileWorkspace({launch,one,bulk,refresh:highlights,sizing});
sidePanel(mobile.compact,sizing);
function reset(){
  adjust.reset();
  Object.assign(options,defaults);
  for(const k of ['width','height'])numbers[k].setValue(options[k]);
  bigger.setChecked(false);sizing.setValue('original');quality.setValue(options.quality);
  refresh();edit();
}
function refresh(){
  const mode=options.resize;
  for(const [k,b] of formats)b.element.setAttribute('aria-pressed',String(k===options.format));
  put('formatHelp',t(options.format));visible('quality',options.format!=='png');
  put('qualityValue',options.quality+'%');
  visible('lengths',mode!=='original');visible('width',mode!=='height');visible('height',mode!=='width');
  visible('upscale',!['original','exact'].includes(mode));put('sizeHelp',t(mode==='exact'?'distort':'shared'));
}
function highlights(){
  for(const item of items){
    item.ui?.element.setAttribute('aria-pressed',String(item===active));
    if(item.ui)item.ui.element.dataset.edited=String(!!(item.crop||item.rotation||item.original));
  }
  for(const tool of tools)tool.setDisabled(!source);
  restoreBtn.element.hidden=!active?.original;
  const many=items.length>1;
  put('total',t('total',{n:items.length}));
  visible('clear',!!items.length&&!active?.demo);
  visible('applyAll',many);visible('saveAll',many);
  const task=busy?'busy':!$('problem').hidden?'error':!result?'pending':many?'batch':active.demo?'demo':'single';
  root.dataset.task=task;
  $('downloads').setAttribute('aria-busy',String(task==='pending'||busy));
  mobile.update(items.length,options.format,!!source,result,task);
  $('downloads').classList.toggle('many',many);
  cropBtn.setDisabled(!source);rotateBtn.setDisabled(!source);
  undo.setDisabled(!(active?.crop||active?.rotation));all.setDisabled(!source);
  one.setDisabled(!result);bulk.setDisabled(!result);
  for(const [k,b] of comparisons){
    b.setDisabled(k==='original'?!source:!result);
    b.element.setAttribute('aria-pressed',String(k===view));
  }
}
function draw(canvas,bitmap,bound=1800){
  const scale=Math.min(1,bound/Math.max(bitmap.width,bitmap.height));
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const g=canvas.getContext('2d');
  g.imageSmoothingQuality='high';g.drawImage(bitmap,0,0,canvas.width,canvas.height);
}
// The viewport owns no image buffers. Keep the last decoded result while
// rendering so a slider adjustment never flashes a blank frame.
function forgetPreview(){
  $('view').removeAttribute('aria-busy');
  proof.clear();
  shownResult?.close();shownResult=null;
  imported?.close();imported=referenceLoad=null;
}
function chooseView(key){
  view=key;
  if(active.original&&key!=='output'&&!imported){
    highlights();
    if(referenceLoad)return;
    const item=active;
    const loading=referenceLoad=decode(item.original);
    $('view').setAttribute('aria-busy','true');
    status(t('readOriginal'));
    loading.then(bitmap=>{
      if(referenceLoad!==loading||item!==active||view==='output'){bitmap.close();return;}
      imported=bitmap;
      show();
    }).catch(error=>{
      if(referenceLoad===loading&&view!=='output'){
        view='output';show();status(error.message);
      }
    }).finally(()=>{
      if(referenceLoad!==loading)return;
      referenceLoad=null;
      $('view').removeAttribute('aria-busy');
      if($('status').textContent===t('readOriginal'))status('');
    });
    return;
  }
  show();
}
function show(){
  const base=active.original?imported:source;
  const ref=view==='original'?base:result?.preview;
  if(ref&&(view!=='compare'||base)){
    proof.show(ref,active,view==='compare'?base:null);
    if(view==='output'){imported?.close();imported=null;}
    $('preview').setAttribute('aria-label',active.file.name+' · '+viewTitle(view));
    put('dimensions',dims(ref));
  }
  highlights();
}
function invalidate(){
  ++revision;clearTimeout(timer);
  result=null;root.dataset.ready='false';
  visible('problem',false);put('change','');put('target',t('pending'));
  put('after','…');status('');highlights();
}
function problem(error){
  put('problem',error.message);visible('problem',true);put('target',t('err'));put('after','—');
  result=null;view='output';
  forgetPreview();put('dimensions','');
  root.dataset.ready='error';
  highlights();
}
function edit(delay=0){
  if(view!=='compare')view='output';
  invalidate();
  if(!source||!active)return;
  const id=revision,bitmap=source,opts=settings(active);
  timer=setTimeout(async()=>{
    try{
      for(const k of ['width','height']){
        if(!$(k).hidden&&!$('lengths').hidden&&!(options[k]>=1&&options[k]<=16384))throw new Error(t('enterSize'));
      }
      geometry(bitmap,opts);
      const out=await render(bitmap,opts);
      if(id!==revision)return;
      const image=await createImageBitmap(out.blob);
      if(id!==revision){image.close();return;}
      const previous=shownResult;
      shownResult=image;
      result={...out,preview:image};
      const percent=Math.round(100*(1-out.blob.size/active.file.size));
      put('change',t(percent===0?'sameSize':percent>0?'less':'more',{n:Math.abs(percent)}));
      $('change').classList.toggle('larger',percent<0);
      put('after',bytes(out.blob.size));put('target',dims(out)+' · '+formats.get(opts.format).element.title);
      try{
        if(view!=='output'&&active.original&&!imported)proof.show(image,active);
        show();root.dataset.ready='true';
      }finally{previous?.close();}
    }catch(e){if(id===revision)problem(e);}
  },delay);
}
function previewItem(file,bitmap,demo=false){
  const thumb=document.createElement('canvas');draw(thumb,bitmap,144);thumb.setAttribute('aria-hidden','true');
  return {file,thumb,demo,width:bitmap.width,height:bitmap.height,rotation:0,crop:null};
}
const queueControls=[];
function rebuild(){
  for(const c of queueControls)dispose(c);
  queueControls.length=0;$('queue').replaceChildren();
  for(const i of items){
    const host=document.createElement('div');host.className='entry';$('queue').append(host);
    const pick=i.ui=button(host,'',i.file.name,()=>select(i));
    pick.element.classList.add('pick');pick.element.setAttribute('aria-label',t('select',{name:i.file.name}));
    pick.element.prepend(i.thumb);
    const sub=document.createElement('small');sub.textContent=dims(i)+' · '+bytes(i.file.size);
    pick.element.querySelector('.basic-btn__label').append(sub);
    queueControls.push(pick);
    if(!i.demo){
      const remove=button(host,'',t('remove',{name:i.file.name}),()=>removeItem(i),'close','icon');
      remove.element.classList.add('remove');queueControls.push(remove);
    }
  }
}
function removeItem(i){
  const k=items.indexOf(i);
  items.splice(k,1);
  if(!items.length){demo().catch(problem);return;}
  rebuild();
  if(i===active)select(items[Math.min(k,items.length-1)]);
  else{caption();highlights();}
}
function caption(){
  put('kind',active.demo?t('demo'):t('file',{i:items.indexOf(active)+1,n:items.length}));
  put('source',active.file.name);$('source').title=active.file.name;
  put('inputBytes',bytes(active.file.size));
}
function scrollToCurrent(){
  const entry=active?.ui?.element?.parentElement, rail=$('queue');
  if(!entry||!rail.contains(entry))return;
  const edge=entry.offsetLeft-4;
  if(edge<rail.scrollLeft || edge+entry.offsetWidth+8>rail.scrollLeft+rail.clientWidth){
    rail.scrollLeft=edge;
  }
}
const railObserver=new ResizeObserver(scrollToCurrent);
railObserver.observe($('queue'));
async function select(item,decoded){
  const id=++readId;
  source?.close();source=null;active=item;view='output';invalidate();
  forgetPreview();put('dimensions','');caption();
  scrollToCurrent();
  try{
    const image=decoded||await decode(item.file);
    if(id!==readId){image.close();return;}
    source=image;
    proof.show(source,item);put('dimensions',dims(source));
    edit();
  }catch(e){if(id===readId)problem(e);}
}
async function demo(){
  const id=++readId;
  source?.close();source=null;active=null;rebuild();invalidate();
  const canvas=landscape(document.createElement('canvas'));
  forgetPreview();proof.show(canvas);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve));
  if(readId!==id)return;
  const item=previewItem(new File([blob],t('demoName'),{type:'image/png'}),canvas,true);
  const image=await createImageBitmap(canvas);
  if(readId!==id){image.close();return;}
  items=[item];rebuild();await select(item,image);
}
function startJob(title){
  busy=true;aborted=false;put('job',t(title));put('progress','');highlights();job.showModal();
}
function progress(i,n,file){put('progress',t('progress',{i:i+1,n,name:file.name}));}
function finish(){
  job.close();busy=false;highlights();
  // Closing the modal can restore focus (and scroll) to the previous thumbnail.
  requestAnimationFrame(scrollToCurrent);
  if(aborted)status(t('stopped'));
}
async function addFiles(files){
  if(!files.length||busy||document.querySelector('dialog[open]'))return;
  startJob('working');
  const keep=items.filter(i=>!i.demo);
  const incoming=[],errors=[];
  let first;
  let size=keep.reduce((n,i)=>n+i.file.size,0);
  try{
    for(const [index,file] of files.entries()){
      if(aborted)break;
      progress(index,files.length,file);
      if(keep.length+incoming.length>=100||size+file.size>MAX){errors.push(t('limit'));break;}
      let image;
      try{
        image=await decode(file);
        incoming.push(previewItem(file,image));size+=file.size;
        if(files.length===1){first=image;image=null;}
      }catch(e){errors.push(file.name+' — '+e.message);}
      finally{image?.close();}
    }
    if(!aborted&&incoming.length){
      items=keep.concat(incoming);rebuild();await select(incoming[0],first);first=null;
    }
  }finally{first?.close();finish();}
  if(errors.length&&!aborted)message(t('openError'),errors.join('\n'));
}
function download(blob,name){
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');a.href=url;a.download=name;
  try{a.click();status(t('complete',{name}));}finally{setTimeout(()=>URL.revokeObjectURL(url),30_000);}
}
async function batch(){
  if(busy||!result)return;
  startJob('building');
  let error='',current='',size=0;
  try{
    const entries=[];
    for(const [index,i] of items.entries()){
      if(aborted)return;
      current=i.file.name;progress(index,items.length,i.file);
      const bitmap=i===active?source:await decode(i.file);
      try{
        const {blob}=i===active?result:await render(bitmap,settings(i));
        size+=blob.size;if(size>MAX)throw new Error(t('tooBig'));
        entries.push({name:outputName(i,index),blob});
      }finally{if(bitmap!==source)bitmap.close();}
    }
    if(aborted)return;
    put('progress',t('packing',{n:entries.length}));
    const archive=await createZip(entries,()=>aborted);
    if(!aborted)download(archive,'Image4Agent-images.zip');
  }catch(e){error=current+' — '+e.message;}
  finally{finish();}
  if(error&&!aborted)message(t('noExport'),error);
}
window.addEventListener('dragover',e=>{
  if(!e.dataTransfer.types.includes('Files'))return;
  e.preventDefault();
  if(!busy&&!document.querySelector('dialog[open]'))visible('drag',true);
});
window.addEventListener('dragleave',e=>{if(!e.relatedTarget)visible('drag',false);});
window.addEventListener('drop',e=>{
  e.preventDefault();visible('drag',false);
  if(e.dataTransfer.files.length)addFiles([...e.dataTransfer.files]);
});
window.addEventListener('paste',e=>{
  const list=[...e.clipboardData.files];
  if(list.length){e.preventDefault();addFiles(list);}
});
window.addEventListener('pagehide',e=>{
  if(e.persisted)return;
  ++readId;++revision;clearTimeout(timer);
  railObserver.disconnect();forgetPreview();source?.close();teardown();
});
refresh();demo().catch(problem);
if(/^#(?:private[&/])?draw$/.test(location.hash))newDrawing();

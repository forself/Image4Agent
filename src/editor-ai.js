import {loadFeature} from './features.js';
import {Progress} from 'bricks';
import {$,mount,dispose,message} from './ui.js';
import {node,row,hint,head,choice,action,link,file,textField,range,check} from './editor-controls.js';
import {patch,surface,blockMask,cut,patchLayer} from './repair.js';
import {sensitive} from './project.js';

const labels={print:'印刷文字',handwriting:'PP-OCRv6 手寫',glm:'GLM-OCR 手寫'};
const langs={eng:'英文',chi_tra:'繁體中文',jpn:'日文'},directions={'zh-Hant':'繁體中文',en:'英文',ja:'日文'};
const desc={pack:'模型 ZIP 不符或已損壞，請依目前選項重新載入。',empty:'找不到文字，請調整選區。',language:'請選擇語言。',limit:'影像或文字過大，請縮小辨識範圍。',mode:'請選擇辨識方式。',engine:'無法啟動引擎，請檢查離線包。'};
const size=p=>p.bytes<1048576?Math.ceil(p.bytes/1024)+' KiB':(p.bytes/1048576).toFixed(1)+' MiB';
const language={chi_tra:'zh-Hant',eng:'en',jpn:'ja'};
export function imageAI({e,pages,openTab,status,run,download,items,readItem,basename,protect,releaseModel}){
 const {packs,model,objects}=__PACK_INFO__;
 async function runtime(name,signal){
  signal.throwIfAborted();
  status(name==='documents'?'正在載入辨識與翻譯工具…':'正在載入影像處理工具…');
  const tools=await loadFeature(name);
  signal.throwIfAborted();
  return tools;
 }
 const oc=pages.ocr,fix=pages.repair,mask=$('edMask'),marks=$('edMarks');
 let backend='auto',mode='print',lang='chi_tra',source='zh-Hant',target='en',files={},controller,boxes=[],markers=[],snapshot='',manual=false,drawSize=28,erase=false,painting=false,prev,masked=false;
 const pref=node(oc,'div');pref.id='edPreference';
 const device=choice(pref,'edDevice','運算模式', {auto:'自動',gpu:'優先 WebGPU',cpu:'僅 CPU'},backend,v=>{backend=v});
 const progress=mount(new Progress({controlOnly:true,max:100,value:0}),'edProgress');
 const stageTxt={verify:'驗證模型',load:'載入模型',init:'啟動引擎',recognize:'辨識文字',translate:'翻譯文字','resource-retry':'重新載入資源',run:'處理影像',gpu:'啟動 WebGPU',model:'載入模型',webgpu:'啟動 WebGPU',cpu:'CPU 運算',runtime:'載入執行環境'};
 action($('edProgress'),'edAbort','取消作業',()=>controller?.abort());
 const links=[];
 function packageLink(host,id,p){
  const block=node(host,'div','ed-pack');block.id=id;
  const l=link(block,'下載 '+(p.name||p.archive)+' · '+size(p),p.url);
  links.push(l.element);return block;
 }
 function privacy(){for(const el of links)el.hidden=sensitive()}
 const filenames=new Map();
 function chooseFile(host,id,text,key,info){
  const group=row(host),label=hint(host,'尚未選取 ZIP');
  file(group,id,text,'.zip,application/zip',f=>{
   const k=key(),p=info();if(f.size!==p.bytes){delete files[k];label.textContent='容量不符，請選擇 '+(p.archive||p.name);return}
   files[k]=f;label.textContent=f.name;status('執行時會驗證完整的模型 ZIP。');
  });filenames.set(id,label);
 }
 async function process(title,fn){
  if(controller)return;
  controller=new AbortController();const {signal}=controller;
  let summary='',last=0;
  $('edProgress').hidden=false;protect(true);progress.setValue(0);
  const onProgress=(x,stage)=>{if(signal.aborted)return;const pct=Math.min(100,Math.max(0,Math.round((Number(x)||0)*100)));progress.setValue(pct);if(pct!==last)status(title+' · '+(stageTxt[stage]||'處理中')+' '+pct+'%');last=pct};
  const onBackend=data=>{if(data?.backend)summary=(data.backend==='webgpu'?'WebGPU':'CPU')+(data.reason?' · '+data.reason:'')};
  try{const msg=await fn({signal,onProgress,onBackend,backend});signal.throwIfAborted();status([msg||'處理完成',summary].filter(Boolean).join(' · '))}
  catch(err){status(signal.aborted?'已取消作業':desc[err.message]||err.message||'處理失敗，請重新載入模型。')}
  finally{controller=null;protect(false);$('edProgress').hidden=true}
 }
 head(oc,'圖片文字辨識');
 hint(oc,'直接辨識整張，或先在畫布拖出範圍。選配模型 ZIP 不需解壓。');
 const opts=row(oc),ocrLinks={};
 choice(opts,'edOCRMode','辨識模型',labels,mode,v=>{mode=v;refreshOCR()});
 const languageControl=choice(opts,'edOCRLanguage','印刷語言',langs,lang,v=>{lang=v;from.setValue(language[lang]);source=language[lang]});
 for(const k of Object.keys(labels))ocrLinks[k]=packageLink(oc,'edDownload-'+k,packs[k]);
 const warning=hint(oc,'GLM-OCR 下載與辨識時間較長，需較高效能及記憶體。繁中手寫建議先用 PP。');
 chooseFile(oc,'edOCRPack','選擇 OCR 模型 ZIP',()=>mode,()=>packs[mode]);
 function refreshOCR(){
  for(const k in ocrLinks)ocrLinks[k].hidden=k!==mode;
  warning.hidden=mode!=='glm';languageControl.setDisabled(mode!=='print');
  filenames.get('edOCRPack').textContent=files[mode]?.name||'尚未選取 ZIP';
 }
 refreshOCR();
 const region=row(oc);
 action(region,'edRegion','框選範圍',()=>{hideMarkers();e.setTool('select');status('在畫布上拖曳框選文字。')});
 action(region,'edAllRegion','清除選區',()=>{e.clearSelection();status('辨識整張圖片')});
 const go=row(oc);action(go,'edRecognize','辨識文字',()=>recognize(false),'primary');
 action(go,'edBatchOCR','批次辨識',()=>recognize(true),'secondary');
 const transcript=textField(oc,'edTranscript','辨識結果 · 每行對應一個文字區塊',5);
 const report=hint(oc,'可編輯上方文字，或點畫布上的文字框定位。');
 const outputs=row(oc);
 action(outputs,'edCopy','複製',()=>run(async()=>{await navigator.clipboard.writeText(transcript.value);status('已複製文字')}));
 for(const ext of ['txt','json'])action(outputs,'edExport-'+ext,ext.toUpperCase(),()=>exportText(ext));
 function exportText(ext){
  const json=ext==='json';const text=json?JSON.stringify({width:e.width,height:e.height,blocks:entries()},null,2):transcript.value;
  download(new Blob([text],{type:json?'application/json':'text/plain;charset=utf-8'}),basename()+'-ocr.'+ext);
 }
 function hideMarkers(){markers.forEach(dispose);markers=[];marks.replaceChildren()}
 function showMarkers(){
  hideMarkers();if(oc.hidden)return;
  for(const [i,b] of boxes.slice(0,180).entries()){
   const [x,y,r,bottom]=b.box;
   const btn=action(marks,null,'',()=>{
    const parts=transcript.value.split('\n'),start=parts.slice(0,i).reduce((n,s)=>n+s.length+1,0);
    transcript.focus();transcript.setSelectionRange(start,start+(parts[i]?.length||0));
   });
   markers.push(btn);const el=btn.element;
   el.title=b.text;el.setAttribute('aria-label','文字區塊 '+(i+1));
   for(const [key,val] of Object.entries({left:x/e.width,top:y/e.height,width:(r-x)/e.width,height:(bottom-y)/e.height}))el.style[key]=val*100+'%';
  }
 }
 function entries(){
  const lines=transcript.value.replace(/\r/g,'').split('\n');
  if(!transcript.value.trim())throw Error('請先辨識或輸入文字。');
  if(boxes.length&&lines.length!==boxes.length)throw Error('請維持 '+boxes.length+' 行，讓每一行對應原來的區塊。');
  return lines.map((text,i)=>({...boxes[i],text}));
 }
 function recognize(batch){
  if(!files[mode])return status('請先選擇 '+packs[mode].name);
  if(batch&&items().length<2)return status('批次模式需要至少兩張圖片。');
  process(batch?'批次辨識':'文字辨識',async options=>{
   const {docs}=await runtime('documents',options.signal);
   const infer=async c=>docs.ocr(c,{...options,pack:files[mode],mode,language:lang});
   if(batch){
    const data=[];
    for(const item of items()){options.signal.throwIfAborted();const c=await readItem(item);
     try{const result=await infer(c);data.push({name:item.file.name,width:c.width,height:c.height,blocks:result})}finally{c.width=1}
    }
    options.signal.throwIfAborted();
    download(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),'Image4Agent-ocr.json');
    return '批次完成 '+data.length+' 張，已匯出 JSON';
   }
   const sel=e.selection,rect=sel?.width&&sel.height?{x:sel.x,y:sel.y,width:sel.width,height:sel.height}:null;
   const lines=await infer(cut(e.flatten(),rect));options.signal.throwIfAborted();
   if(!lines.length)throw Error('empty');
   boxes=lines.map(b=>({...b,text:b.text.replace(/[\r\n]+/g,' '),box:b.box.map((n,i)=>Math.round(n+(i%2?rect?.y||0:rect?.x||0)))}));
   transcript.value=snapshot=boxes.map(b=>b.text).join('\n');
   report.textContent=boxes.length+' 行，可點畫布上的文字框選取文字。';
   source=mode==='print'?language[lang]:'zh-Hant';from.setValue(source);if(source===target){target=source==='en'?'zh-Hant':'en';to.setValue(target)}
   showMarkers();return '已辨識 '+boxes.length+' 行';
  });
 }
 head(oc,'翻譯與文字置換');
 const pair=row(oc),from=choice(pair,'edFrom','原文',directions,source,v=>{source=v}),to=choice(pair,'edTo','譯文',directions,target,v=>{target=v});
 hint(oc,'中日互譯會經由英文中介。翻譯會更新上方文字，原圖仍然保留。');
 packageLink(oc,'edDownload-translation',packs.translation);
 chooseFile(oc,'edTranslationPack','選擇翻譯模型 ZIP',()=> 'translation',()=>packs.translation);
 const translation=row(oc);
 action(translation,'edTranslate','翻譯文字',()=>{
  if(source===target)return status('請選擇不同的語言。');
  if(!files.translation)return status('請先選擇翻譯模型 ZIP。');
  process('翻譯',async o=>{
   const texts=entries().map(b=>b.text);
   const {docs}=await runtime('documents',o.signal);
   const result=await docs.translate(texts,{source,target,pack:files.translation,...o});
   o.signal.throwIfAborted();
   if(!result?.length||result.length!==texts.length)throw Error('譯文區塊數量不符，已保留原文。');
   transcript.value=result.map(s=>s.replace(/[\r\n]+/g,' ')).join('\n');return '譯文已更新，可手動校對';
  });
 },'primary');
 action(translation,'edSource','還原原文',()=>{transcript.value=snapshot});
 const insert=row(oc);
 action(insert,'edTextLayers','轉為文字圖層',()=>run(()=>addText(false)),'secondary');
 action(insert,'edReplace','修補並置換原文',()=>run(()=>addText(true)),'primary');
 hint(oc,'置換會依文字框修補背景，建議先檢查分行及範圍。可用復原撤回。');
 function addText(remove){
  const lines=entries();if(!boxes.length&&remove)throw Error('置換原文前請先辨識文字位置。');
  const flat=e.flatten();let replacement;
  if(remove){
   const mask=blockMask(flat,lines);replacement=patchLayer(flat,patch(flat,mask),mask);
  }
  const g=flat.getContext('2d');
  const layers=lines.filter(l=>l.text.trim()).map(({text,box},i)=>{
   const [x,y,r,b]=box||[10,10+i*38,e.width-10,42+i*38],width=Math.max(1,r-x),height=Math.max(1,b-y);
   g.font='100px sans-serif';
   const fontSize=Math.max(1,Math.floor(Math.min(height*.86,width*100/Math.max(1,g.measureText(text).width))));
   const color=getComputedStyle(document.documentElement).getPropertyValue('--cl-ink').trim();
   return {name:text.slice(0,32),text,x,y,width,height,fontSize,fontFamily:'sans-serif',color:color||e.options.color};
  });
  if(!layers.length||e.layers.length+layers.length+Number(remove)>256)throw Error('請縮小範圍並保留至少一行文字，圖層總數不可超過 256。');
  e.batch(()=>{if(replacement)e.add('image',{name:'原文背景修補'},replacement);for(const layer of layers)e.add('text',layer)});
  openTab('layers');status('已加入 '+layers.length+' 個可編輯文字圖層。');
 }
 head(fix,'移除物件');
 hint(fix,'塗抹要移除的位置。快速修補適用於細線和污點，複雜背景可改用模型。');
 const pens=row(fix);
 action(pens,'edMark','標記範圍',()=>drawTool(false));
 action(pens,'edUnmark','擦除標記',()=>drawTool(true));
 action(pens,'edClearMask','清除',clearMask);
 range(fix,'edMaskSize','筆刷大小',1,250,drawSize,n=>drawSize=n);
 action(fix,'edPatch','快速修補 · 免模型',()=>repairNow(false),'secondary');
 head(fix,'Model4Agent Inpaint');
 packageLink(fix,'edDownload-inpaint',{...model,name:model.archive});
 chooseFile(fix,'edInpaintPack','選擇修補模型 ZIP',()=> 'inpaint',()=>model);
 action(fix,'edInpaint','智慧修補',()=>repairNow(true),'primary');
 hint(fix,'模型會推測遮住的背景，無法找回真實細節。結果置於獨立圖層，可關閉或還原。');
 head(fix,'自動標記主體');
 hint(fix,'選擇 U²-NetP 或 BiRefNet Lite 512。自動標記會取代現有範圍，可再用筆刷微調。');
 for(const p of objects)packageLink(fix,'edDownload-'+p.id,{...p,name:p.archive});
 const selectedPack=hint(fix,'尚未選取 ZIP');
 file(fix,'edObjectPack','選擇物件去背 ZIP','.zip,application/zip',f=>{
  files.object=objects.some(p=>p.bytes===f.size)?f:null;
  selectedPack.textContent=files.object?f.name:'請選擇上述任一去背模型。';
 });
 action(fix,'edObjectMask','自動標記主體',()=>{
  if(!files.object)return status('請先選擇物件去背模型 ZIP。');
  process('標記主體',async({signal,onProgress,onBackend,backend})=>{
   const {vision}=await runtime('vision',signal);
   releaseModel();
   const options={signal,backend,onProgress:(p,s)=>onProgress(p/100,s)};
   try{
    await vision.load(files.object,options);
    const flat=e.flatten(),g=flat.getContext('2d'),pixels=g.getImageData(0,0,e.width,e.height);
    const result=await vision.run(pixels,{...options,task:'remove'});
    signal.throwIfAborted();
    const a=result.data;
    let count=0;
    for(let i=3;i<a.length;i+=4){a[i]=a[i]>=128?255:0;if(a[i])count++}
    if(!count||count===e.width*e.height)throw Error('無法區分主體與背景，請手動標記。');
    clearMask();const ctx=mask.getContext('2d');
    ctx.putImageData(result,0,0);ctx.globalCompositeOperation='source-in';
    ctx.fillStyle=getComputedStyle(document.documentElement).getPropertyValue('--cl-teal-800').trim();
    ctx.fillRect(0,0,e.width,e.height);ctx.globalCompositeOperation='source-over';masked=true;
    onBackend({backend:vision.backend,reason:vision.fallback});
    return '已自動標記主體。可微調範圍，再按快速或智慧修補';
   }finally{vision.unload()}
  });
 },'secondary');
 function drawTool(value){
  erase=value;
  $('edMark').setAttribute('aria-pressed',String(!erase));
  $('edUnmark').setAttribute('aria-pressed',String(erase));
 }
 let backup;
 function interrupt(){
  if(painting&&backup){const g=mask.getContext('2d');g.clearRect(0,0,e.width,e.height);if(backup.image)g.drawImage(backup.image,0,0);masked=backup.masked}
  painting=false;backup=null;
 }
 function clearMask(){backup=null;mask.width=e.width;mask.height=e.height;masked=false;painting=false}
 mask.addEventListener('pointerdown',ev=>{
  if(controller||ev.button!==0)return;
  if(ev.pointerType==='touch'){
   backup={masked};
   if(masked){backup.image=surface(e.width,e.height);backup.image.getContext('2d').drawImage(mask,0,0)}
  }
  painting=true;mask.setPointerCapture(ev.pointerId);prev=null;paint(ev);
 });
 function paint(ev){
  if(!painting||!mask.hasPointerCapture(ev.pointerId))return;
  const {x,y}=e.point(ev);
  const g=mask.getContext('2d');g.globalCompositeOperation=erase?'destination-out':'source-over';
  g.strokeStyle=getComputedStyle(document.documentElement).getPropertyValue('--cl-teal-800').trim();g.lineWidth=drawSize;g.lineCap='round';
  g.beginPath();g.moveTo(prev?.x??x,prev?.y??y);g.lineTo(x+.001,y);g.stroke();prev={x,y};masked=true;
 }
 mask.addEventListener('pointermove',paint);
 mask.addEventListener('lostpointercapture',()=>{backup=null;painting=false});
 function repairNow(ai){
  if(!masked)return status('請先塗抹要移除的位置。');
  if(ai&&!files.inpaint)return status('請先選擇 '+model.archive);
  process('背景修補',async ({signal,onProgress,onBackend,backend})=>{
   const base=e.flatten();let result;
   if(ai){
    const {repair}=await runtime('vision',signal);
    const options={backend,signal,onProgress:(p,s)=>onProgress(p/100,s)};
    try{
     await repair.load(files.inpaint,options);result=await repair.run(base,mask,options);
     onBackend({backend:repair.backend,reason:repair.fallback});
    }finally{repair.unload()}
   }else result=patch(base,mask);
   signal.throwIfAborted();e.add('image',{name:ai?'智慧修補':'快速修補'},patchLayer(base,result,mask));clearMask();return '已加入修補圖層';
  });
 }
 function enter(tab){
  privacy();hideMarkers();mask.hidden=tab!=='repair';
  if(tab==='repair'){fix.prepend(pref);if(mask.width!==e.width||mask.height!==e.height)clearMask();drawTool(false);e.setTool('hand')}
  if(tab==='ocr'){oc.prepend(pref);e.setTool('select');showMarkers()}
 }
 function reset(){controller?.abort();boxes=[];snapshot=transcript.value='';hideMarkers();clearMask()}
 return {enter,reset,privacy,interrupt,stop(){controller?.abort()},get busy(){return Boolean(controller)}};
}

import {drawingView} from './drawing-view.js';
import {brushPanel,advancedTools,layerEffects,toolRail} from './drawing-tools.js';
import {createPen} from './vector.js';
import {$,button,dialog,message,dispose,label} from './ui.js';
import {node,head,hint,action,field,row,numeric,range,choice,color,check,file,textField} from './editor-controls.js';
import {createLayers} from './layers.js';
import {decode,render} from './engine.js';
import {sensitive,encodeProject,readProject,draft,stopDraft} from './project.js';
import {imageAI} from './editor-ai.js';

const toolNames={path:'向量路徑',pen:'鋼筆',node:'節點',lasso:'套索',wand:'魔術棒',move:'移動',scale:'縮放',rotate:'旋轉',brush:'畫筆',eraser:'橡皮擦',text:'文字',line:'直線',arrow:'箭頭',rect:'矩形',ellipse:'橢圓',polygon:'多邊形',picker:'取色',fill:'油漆桶',cloneSource:'仿製取樣',clone:'仿製印章',mosaic:'馬賽克',blur:'局部模糊',mask:'遮罩隱藏',reveal:'遮罩顯示',hand:'平移',select:'框選'};
const blends={'source-over':'正常',multiply:'色彩增值',screen:'濾色',overlay:'覆蓋',darken:'變暗',lighten:'變亮','soft-light':'柔光','hard-light':'實光',difference:'差異',exclusion:'排除',hue:'色相',saturation:'飽和度',color:'顏色',luminosity:'明度',lighter:'加亮','color-burn':'加深顏色','color-dodge':'加亮顏色'};
const fonts={'sans-serif':'無襯線','serif':'襯線','monospace':'等寬',cursive:'手寫體','Microsoft JhengHei':'微軟正黑體','Noto Sans CJK TC':'思源黑體'};
const sections={paint:'繪圖',layers:'圖層',ocr:'辨識與翻譯',repair:'物件移除',project:'專案'};
const contentChanges=new Set('reset restore add update remove duplicate reorder mask group ungroup undo redo draw transform replace batch'.split(' '));
const makeBlob=c=>new Promise((resolve,reject)=>c.toBlob(b=>b?resolve(b):reject(Error('無法編碼圖片。')),'image/png'));
const cname=()=>getComputedStyle(document.documentElement).getPropertyValue('--cl-teal-800').trim();
export function layerEditor({getActive,getItems,commit,appendDrawing,download,releaseModel}){
 const shell=dialog('edRoot','繪圖工作區',cleanup,ev=>{ev.preventDefault();close()});
 const board=$('edSurface'),viewport=$('edViewport'),stack=$('edStack');
 const status=text=>{$('edStatus').textContent=text};
 const stored=new WeakMap(),pages={},tabs={},tools={},groupSelection=new Set();
 let activeTab='paint',item=null,dirty=false,busy=false,opening=false,fresh=false,pen,autosave=false,timer,token=0,ai,latest=0,ready=false;
 const basename=()=>fresh?'繪圖':item?.file.name.replace(/\.[^.]+$/,'')||'Image4Agent';
 const run=async fn=>{try{return await fn()}catch(err){status(err.message||'操作失敗，請重試。')}};
 function protect(value){
  busy=value;for(const id of ['edCanvas','edSidebar','edTop','edRail'])$(id).inert=value;
 }
 const view=drawingView({viewport,stack,board,readout:$('edSize'),engine:()=>e,report:status,
  interrupt:()=>{e.cancel();pen?.cancel();ai?.interrupt()}});
 const e=createLayers(board,{point:view.point,ratio:view.ratio,onGuides:g=>pen?.draw(g),onChange:changed,onError:err=>status(err.message),onPick:v=>{ink.setValue(v);e.configure({color:v});status('已取色 '+v)},onText:l=>{openTab('layers');editText.focus();editText.select()}});
 pen=createPen(e,board,status);
 const {fit,zoom}=view;
 function cleanup(){
  view.clear();e.cancel();pen.reset();
  $('edRoot').classList.remove('ed-compact');
  ready=false;ai.stop();clearTimeout(timer);groupSelection.clear();
  secret.value='';autosave=false;auto.setChecked(false);
  ai.reset();item=null;dirty=false;draftNotice.textContent='';stopDraft();
 }
 async function close(){
  if(busy)return;
  if(dirty&&!await message('放棄尚未套用的修改？','請先套用到圖片清單或下載 .i4a 專案，才能保留圖層。',true))return;
  shell.close();
 }
 new ResizeObserver(()=>{if(ready)fit()}).observe(viewport);
 function openTab(tab){
  activeTab=tab;setCompact(false);
  for(const [k,page] of Object.entries(pages)){
   page.hidden=tab!==k;tabs[k].element.setAttribute('aria-pressed',String(tab===k));
  }
  if(tab==='layers'||tab==='project')e.setTool('move');
  if(tab==='paint'&&['move','scale','rotate','select','hand'].includes(e.tool))e.setTool('brush');
  ai?.enter(tab);$('edInspector').scrollTop=0;
  if(ready)sync();
 }
 function tool(k){
  e.setTool(k);status(({pen:'點選建立節點，拖曳拉出曲線。點起點可閉合。',node:'拖曳錨點或控制柄，點曲線可新增節點。',lasso:'沿著輪廓拖曳，放開即可選取。',wand:'點選相近的連續色塊，可調整填色容差。',polygon:'逐一點選頂點，雙擊末點或按「完成多邊形」收尾。',cloneSource:'點選來源，再到其他位置繪製。',mask:'在圖層上塗抹以隱藏，原始像素保留。',reveal:'塗抹以還原遮罩。',text:'點一下畫布加入文字，雙擊文字可修改。',hand:'拖曳畫布平移檢視。',move:'選取圖層後拖曳，亦可用方向鍵移動。'})[k]||toolNames[k]);
  syncTools();
 }
 function syncTools(){
  rail(e.tool);brushState();
  for(const [name,btn] of Object.entries(tools))btn.element.setAttribute('aria-pressed',String(name===e.tool));
  finishShape.element.hidden=e.tool!=='polygon';
  stack.dataset.tool=e.tool; $('edToolName').textContent=toolNames[e.tool]||'編輯';
 }
 const rail=toolRail(openTab,tool);
 function setCompact(hide){
  $('edRoot').classList.toggle('ed-compact',hide);
  label(compact,hide?'展開':'收合');
  compact.element.setAttribute('aria-expanded',String(!hide));
 }
 function changed(engine,reason){
  if(!ready)return;
  if(['tool','restore','reset','undo','redo'].includes(reason))pen.reset();
  if(contentChanges.has(reason)){dirty=true;latest++;schedule()}
  if(reason==='tool'||reason==='pick'||reason==='clone')syncTools();
  else sync();
 }
 const newDrawing=()=>open('paint',true);
 button('drawingEntry','newDrawing','新增繪圖',newDrawing,'edit','secondary');
 const start=action($('visionTools'),'openEditor','繪圖與圖層',()=>open('paint'),'secondary');
 const textStart=action($('visionTools'),'openOCR','圖片 OCR',()=>open('ocr'),'secondary');
 const fixStart=action($('visionTools'),'openRepair','移除物件',()=>open('repair'),'secondary');
 const commands=$('edCommands');
 const undo=action(commands,'edUndo','復原',()=>e.undo());
 const redo=action(commands,'edRedo','重做',()=>e.redo());
 action(commands,'edClose','關閉',close);
 action(commands,'edApply','套用圖片',()=>run(async()=>{
  if((!item&&!fresh)||busy)return;
  protect(true);
  try{
   const data=await e.serialize(),flat=e.flatten(),blob=await makeBlob(flat);
   if(fresh){await appendDrawing(blob);stored.set(getActive(),data);dirty=false;shell.close();return}
   if(item!==getActive())throw Error('圖片已切換，請重新開啟編輯器。');
   let transparent=false;
   const pixels=flat.getContext('2d').getImageData(0,0,flat.width,flat.height).data;
   for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255){transparent=true;break}
   await commit(new Map([[item,blob]]),transparent);
   stored.set(getActive(),data);dirty=false;shell.close();
  }finally{protect(false)}
 }),'primary');
 for(const [k,name] of Object.entries(sections)){
  const page=pages[k]=node($('edInspector'),'section','ed-page');page.id='edPage-'+k;page.hidden=true;
  tabs[k]=action($('edTabs'),'edTab-'+k,name,()=>openTab(k));
 }
 const toolbar=$('edBar');
 const compact=action(toolbar,'edCompact','收合',()=>setCompact(!$('edRoot').classList.contains('ed-compact')));
 compact.element.setAttribute('aria-controls','edSidebar');
 const orient=action(toolbar,'edRotateView','轉向',()=>view.rotate(90));
 orient.element.title='順時針旋轉檢視 90°，不改變輸出';
 for(const [id,text,fn] of [['edMinus','−',()=>zoom(.8)],['edFit','符合畫面',()=>fit(true)],['edPlus','＋',()=>zoom(1.25)]])action(toolbar,id,text,fn);
 const hand=tools.hand=action(toolbar,'edTool-hand','平移',()=>{if(['repair','ocr'].includes(activeTab))openTab('layers');tool('hand')});
 action(toolbar,'edPNG','匯出 PNG',()=>run(async()=>download(await makeBlob(e.flatten()),basename()+'-layers.png')));
 const paint=pages.paint,layers=pages.layers,project=pages.project;
 const drawTools=(p,list)=>{
  const box=node(p,'div','ed-grid');
  for(const id of list)tools[id]=action(box,'edTool-'+id,toolNames[id],()=>tool(id));
 };
 head(paint,'筆刷');
 const brushState=brushPanel(paint,e,kind=>{e.configure({brushKind:kind});tool('brush')});
 const presets=row(paint);
 const finishShape=action(presets,'edFinishPolygon','完成多邊形',()=>run(()=>status(e.finishPolygon()?'已加入多邊形。':'請先點選至少三個頂點。')),'secondary');
 action(presets,'edPencil','鉛筆',()=>preset(2,100));
 action(presets,'edHighlighter','螢光筆',()=>preset(32,35));
 action(presets,'edNewPaint','新增繪圖層',()=>run(()=>{e.add('paint',{name:'繪圖'});tool('brush')}));
 function preset(size,opacity){e.configure({brushKind:'round',size,opacity:opacity/100});radius.set(size);strength.set(opacity);tool('brush')}
 const ink=color(paint,'edInk','繪圖顏色',cname(),v=>e.configure({color:v}));
 const radius=range(paint,'edBrush','筆刷大小',1,180,12,size=>e.configure({size}));
 const strength=range(paint,'edStrength','不透明度 %',1,100,100,v=>e.configure({opacity:v/100}));
 range(paint,'edSmooth','筆觸平滑',0,100,0,v=>e.configure({smoothing:v}));
 const flags=row(paint);
 for(const [k,text,d] of [['pressure','感壓',true],['fill','實心',false],['dashed','虛線',false]])check(flags,'edFlag-'+k,text,v=>e.configure({[k]:v}),d);
 check(flags,'edPenOnly','僅用手寫筆繪圖',view.onlyPen);
 head(paint,'繪圖工具').id='edShapeBox';
 drawTools(paint,['brush','eraser','picker','line','arrow','rect','ellipse','polygon','text','fill','cloneSource','clone','mosaic','blur','mask','reveal']);
 for(const [k,title,min,max,n] of [['radius','圓角',0,120,0],['tolerance','填色容差',0,255,24],['block','馬賽克大小',2,100,12],['blur','模糊半徑',1,50,6]])range(paint,'edOpt-'+k,title,min,max,n,v=>e.configure({[k]:v}));
 hint(paint,'新增文字後，切到圖層調整字型與位置。仿製請先點選取樣位置，再於畫布塗抹。');
 advancedTools({paint,e,pen,run,status,drawTools,download,basename,protect,openTab});
 hint(paint,'雙指可平移、縮放或旋轉檢視。手寫筆靠近時暫停觸控繪製，避免掌緣誤觸。');
 drawTools(layers,['move','scale','rotate']);
 const grid=row(layers);
 check(grid,'edGrid','網格吸附',v=>e.configure({grid:v}));
 numeric(grid,'edGridSize','間距（像素）',e.options.gridSize,gridSize=>e.configure({gridSize}),1,2048);
 const layerAdd=row(layers);
 action(layerAdd,'edAddAdjustment','新增調整圖層',()=>run(()=>{
  e.add('adjustment',{name:'調整圖層'});
  status('請使用下方「圖層調色」調整下層影像。可用遮罩限定範圍。');
 }));
 action(layerAdd,'edAddText','新增文字',()=>run(()=>{
  e.add('text',{text:'文字',name:'文字',x:Math.round(e.width*.12),y:Math.round(e.height*.15),fontSize:Math.max(12,Math.round(e.width/16)),color:e.options.color});
  editText.focus();editText.select();
 }),'secondary');
 async function addBitmap(f,replace){
  const im=await decode(f);
  try{
   if(replace)e.replace(im,e.activeId);
   else{
    const s=Math.min(1,e.width/im.width,e.height/im.height);
    e.add('image',{width:im.width*s,height:im.height*s,x:(e.width-im.width*s)/2,y:(e.height-im.height*s)/2,name:f.name},im);
   }
  }finally{im.close()}
 }
 file(layerAdd,'edAddImage','加入圖片','image/jpeg,image/png,image/webp',f=>run(()=>addBitmap(f,false)));
 const list=node(layers,'div','ed-layers');list.id='edLayerList';
 let cards=[],listKey='';
 function layerList(){
  const key=JSON.stringify(e.layers.map(l=>[l.id,l.name,l.visible,l.locked,l.group]));
  if(key!==listKey){
   listKey=key;cards.forEach(([b])=>dispose(b));cards=[];list.replaceChildren();
   for(const id of groupSelection)if(!e.layers.some(l=>l.id===id))groupSelection.delete(id);
   for(const l of [...e.layers].reverse()){
    const btn=action(list,null,(l.visible?'':'隱藏 · ')+(l.locked?'鎖定 · ':'')+(l.group?'群組 · ':'')+(l.name||({paint:'繪圖',image:'圖片',adjustment:'調整圖層'})[l.type]||toolNames[l.type]||'圖層'),()=>e.select(l.id));
    cards.push([btn,l.id]);
   }
  }
  for(const [b,id] of cards){
   b.element.dataset.layer=id;b.element.setAttribute('aria-pressed',String(id===e.activeId));b.element.dataset.marked=String(groupSelection.has(id));
  }
 }
 const detail=node(layers,'div','ed-page');
 const act=row(detail);
 function layerAction(id,title,fn){return action(act,'ed'+id,title,()=>run(()=>fn(e.active)))}
 const vis=layerAction('Visible','隱藏',l=>e.update({visible:!l.visible}));
 const lock=layerAction('Lock','鎖定',l=>e.update({locked:!l.locked}));
 layerAction('Up','上移',l=>e.reorder(l.id,Math.min(e.layers.length-1,e.layers.indexOf(l)+1)));
 layerAction('Down','下移',l=>e.reorder(l.id,Math.max(0,e.layers.indexOf(l)-1)));
 layerAction('Duplicate','複製',l=>e.duplicate(l.id));
 layerAction('Delete','刪除',l=>e.remove(l.id));
 const textPanel=node(detail,'div','ed-page'),editText=textField(textPanel,'edEditText','圖層文字',3);
 editText.addEventListener('input',()=>run(()=>{if(e.active?.type==='text')e.update({text:editText.value,name:editText.value.slice(0,32)||'文字'})}));
 const modify=(k,v)=>{if(ready&&e.active&&e.active[k]!==v)run(()=>e.update({[k]:v}))};
 const syncEffects=layerEffects({e,layers,detail,modify,run,status});
 const formatRow=row(textPanel);
 const font=choice(formatRow,'edFont','字型',fonts,'sans-serif',v=>modify('fontFamily',v));
 const fontSize=numeric(formatRow,'edFontSize','字級',36,v=>modify('fontSize',v),1,2048);
 const typestyle=row(textPanel);
 const bold=check(typestyle,'edBold','粗體',v=>modify('bold',v)),italic=check(typestyle,'edItalic','斜體',v=>modify('italic',v));
 const align=choice(textPanel,'edAlign','對齊',{left:'靠左',center:'置中',right:'靠右'},'left',v=>modify('align',v));
 const shapeColor=color(detail,'edLayerColor','文字或形狀顏色',cname(),v=>modify('color',v));
 const opacity=range(detail,'edOpacity','圖層不透明度 %',0,100,100,v=>modify('opacity',v/100));
 const blend=choice(detail,'edBlend','混合模式',blends,'source-over',v=>modify('blend',v));
 const fields={},xy=row(detail);
 for(const [k,title,min,max] of [['x','X',-65536,65536],['y','Y',-65536,65536],['width','寬度',1,65536],['height','高度',1,65536],['rotation','角度',-360,360]])fields[k]=numeric(xy,'ed-'+k,title,Math.max(min,1),v=>modify(k,v),min,max);
 const groupRow=row(detail);
 action(groupRow,'edMarkLayer','標記群組成員',()=>{const id=e.activeId;if(groupSelection.has(id))groupSelection.delete(id);else groupSelection.add(id);layerList();status('已標記 '+groupSelection.size+' 個圖層')});
 action(groupRow,'edGroup','群組',()=>run(()=>{if(groupSelection.size<2)throw Error('請先標記兩個以上的圖層。');e.group([...groupSelection]);groupSelection.clear();layerList()}));
 action(groupRow,'edUngroup','解散群組',()=>run(()=>e.ungroup(e.activeId)));
 file(groupRow,'edSwap','置換圖片','image/jpeg,image/png,image/webp',f=>run(()=>addBitmap(f,true)));
 action(groupRow,'edClearLayerMask','清除遮罩',()=>run(()=>e.clearMask(e.activeId)));
 action(groupRow,'edInvert','反轉遮罩',()=>run(()=>e.invertMask(e.activeId)));
 const adjust={};
 head(detail,'圖層調色');
 for(const [k,title] of [['brightness','亮度'],['contrast','對比'],['saturation','飽和度'],['hue','色相']])adjust[k]=range(detail,'ed-'+k,title,k==='hue'?-180:0,k==='hue'?180:250,k==='hue'?0:100,v=>modify(k,v));
 function sync(){
  syncTools();undo.setDisabled(!e.canUndo);redo.setDisabled(!e.canRedo);
  $('edCount').textContent=e.layers.length+' 層';
  if(activeTab!=='layers')return;
  layerList();const l=e.active;detail.hidden=!l;if(!l)return;
  syncEffects(l);
  label(vis,l.visible?'隱藏':'顯示');label(lock,l.locked?'解除鎖定':'鎖定');
  textPanel.hidden=l.type!=='text';shapeColor.element.hidden=!l.color;
  if(l.color)shapeColor.setValue(l.color);
  if(l.type==='text'){
   if(editText!==document.activeElement)editText.value=l.text;
   font.setValue(l.fontFamily);fontSize.setValue(l.fontSize);bold.setChecked(l.bold);italic.setChecked(l.italic);align.setValue(l.align);
  }
  for(const [k,n] of Object.entries(fields))if(n.input!==document.activeElement)n.setValue(Math.round(l[k]));
  for(const [k,n] of Object.entries(adjust))n.set(l[k]);
  opacity.set(l.opacity*100);blend.setValue(l.blend);
 }
 head(project,'專案檔案');
 hint(project,'下載 .i4a 可保留每個圖層。密碼留空時不加密，輸入後以 AES-GCM 儲存。開啟加密檔前請先輸入相同密碼，遺失無法復原。');
 const secret=textField(project,'edPassword','專案密碼（選填）',0,true);
 const saves=row(project);
 action(saves,'edSave','下載專案',()=>run(async()=>{
  protect(true);try{
   const blob=await encodeProject(await e.serialize(),secret.value);
   download(blob,basename()+'.i4a');dirty=false;status(secret.value?'已下載加密專案':'已下載未加密專案');
  }finally{protect(false)}
 }),'primary');
 async function replaceDoc(fn){
  if(dirty&&!await message('取代目前的編輯內容？','尚未儲存的修改會被取代。',true))return;
  protect(true);
  try{
   await fn();fresh=true;documentName();ai.reset();fit(true);openTab('layers');sync();dirty=true;status('已載入圖層，可繼續編輯。');return true;
  }finally{protect(false)}
 }
 const loadDoc=f=>replaceDoc(async()=>e.restore(await readProject(f,secret.value)));
 file(saves,'edLoad','開啟專案','.i4a',f=>run(()=>loadDoc(f)));
 const drafts=node(project,'div','ed-page');
 head(drafts,'本機草稿');
 hint(drafts,'開啟後在此瀏覽器保留最近一份草稿，修改時覆蓋。密碼設定也適用於草稿。清除網站資料會移除草稿。');
 const auto=check(drafts,'edAuto','自動儲存到此瀏覽器',v=>{autosave=v;if(v)schedule();else{clearTimeout(timer);token++;stopDraft()}});
 const draftRow=row(drafts),draftNotice=hint(drafts,'');
 action(draftRow,'edRecover','復原草稿',()=>run(async()=>{
  const f=await draft('get');if(!f)throw Error('此瀏覽器沒有可復原的草稿。');await loadDoc(f);
 }));
 action(draftRow,'edRemoveDraft','刪除草稿',()=>run(async()=>{
  if(!await message('刪除本機草稿？','刪除後無法復原。',true))return;
  autosave=false;auto.setChecked(false);clearTimeout(timer);token++;stopDraft();await draft('delete');draftNotice.textContent='草稿已刪除。';
 }));
 const privateNote=hint(project,'敏感模式已啟用，停用自動儲存、草稿讀取及模型下載連結。');
 const privacy=action(project,'edPrivate','進入敏感模式',()=>{location.hash='private';lockPrivacy()});
 function lockPrivacy(){
  drafts.hidden=sensitive();privateNote.hidden=!sensitive();privacy.element.hidden=sensitive();
  if(sensitive()){clearTimeout(timer);token++;stopDraft();autosave=false;auto.setChecked(false);ai?.privacy()}
 }
 window.addEventListener('hashchange',lockPrivacy);
 secret.addEventListener('input',()=>{if(autosave){stopDraft();schedule()}});
 function schedule(){
  clearTimeout(timer);const id=++token;
  if(sensitive()||!autosave||!ready)return;
  draftNotice.textContent='準備儲存…';
  timer=setTimeout(()=>run(async()=>{
   try{
    const blob=await encodeProject(await e.serialize(),secret.value);
    if(id!==token||!ready||!autosave||sensitive())return;
    await draft('put',blob);
    if(id===token&&!sensitive()){draftNotice.textContent=(secret.value?'加密':'未加密')+'草稿已儲存';status(draftNotice.textContent)}
   }catch{if(id===token)status('無法自動儲存，請下載專案。')}
  }),900);
 }
 const newSize=row(project);let w=1200,h=800;
 numeric(newSize,'edNewWidth','畫布寬度',w,n=>w=n);numeric(newSize,'edNewHeight','畫布高度',h,n=>h=n);
 action(project,'edNew','建立空白畫布',()=>run(async()=>{if(await replaceDoc(()=>e.blank(w,h))){openTab('paint');tool('brush');dirty=false;status('透明畫布已建立，可開始繪圖。')}}),'secondary');
 hint(project,'按「套用圖片」將編輯結果帶回清單，再套用主畫面的尺寸、調色及輸出設定。結束工作前請下載專案。');
 async function readItem(i){
  const bitmap=await decode(i.file);
  try{
   const result=await render(bitmap,{crop:i.crop,rotation:i.rotation,format:'png'});
   const src=await createImageBitmap(result.blob),out=Object.assign(document.createElement('canvas'),{width:src.width,height:src.height});
   out.getContext('2d').drawImage(src,0,0);src.close();return out;
  }finally{bitmap.close()}
 }
 ai=imageAI({e,pages,openTab,status,run,download,items:getItems,readItem,basename,protect,releaseModel});
 shell.element.addEventListener('keydown',ev=>{
  if(busy||ev.target.closest('input,textarea,[role="combobox"]'))return;
  if((ev.ctrlKey||ev.metaKey)&&['z','y'].includes(ev.key.toLowerCase())){
   ev.preventDefault();if(ev.shiftKey||ev.key.toLowerCase()==='y')e.redo();else e.undo();
  }
  if(e.active&&ev.target===board&&ev.key.startsWith('Arrow')){
   ev.preventDefault();const step=ev.shiftKey?10:1;
   run(()=>e.update({x:e.active.x+step*((ev.key==='ArrowRight')-(ev.key==='ArrowLeft')),y:e.active.y+step*((ev.key==='ArrowDown')-(ev.key==='ArrowUp'))}));
  }
 });
 function documentName(){
  $('edDocument').textContent=fresh?'未命名繪圖':item.file.name;
  label({element:$('edApply')},fresh?'加入清單':'套用圖片');
 }
 async function open(tab,blank=false){
  if(opening||busy||ready||(!blank&&!getActive()))return;opening=true;
  await run(async()=>{
   item=getActive();fresh=blank;ready=false;
   try{
    const data=stored.get(item);
    if(blank)e.blank(1200,800);else if(data&&!item.crop&&!item.rotation)await e.restore(data);else e.reset(await readItem(item),item.file.name);
    if(!blank&&item!==getActive())return;
    documentName();pen.reset();e.setTool('brush');ai.reset();e.configure({color:ink.getValue()});ready=true;dirty=false;lockPrivacy();shell.showModal();openTab(tab);fit(true);sync();
    status(blank?'在透明畫布開始繪圖。到「專案」可自訂畫布大小。':'編輯原尺寸圖片，套用後會保留共用輸出設定。');
   }catch(err){if(shell.element.open)shell.close();await message('無法開啟編輯器',err.message)}
  });
  opening=false;
 }
 return {newDrawing,update(active){for(const b of [start,textStart,fixStart])b.setDisabled(!active)}};
}

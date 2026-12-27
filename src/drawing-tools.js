import {Icon} from 'bricks';
import {$,button} from './ui.js';
import {node,row,head,hint,action,choice,color,range,check,file} from './editor-controls.js';
import {importSVG,exportSVG} from './vector.js';
import {beginStroke} from './layers-brush.js';
import {record,surface} from './layers-model.js';

// Small path glyphs for the drawing commands, rendered by Bricks4Agent Icon.
const glyphs={
 eraser:'M3 13 13 3Q14 2 15 3L22 10 13 19H22V21H8L3 16Q2 14 3 13ZM5 14 10 19H11L15 15 9 10Z',
 pen:'M2 22 5 9 15 5 19 9 15 19ZM6 19 13 17 16 10 14 8 7 11 5 18 9 14A2 2 0 1 1 10 15ZM15 3 18 0 24 6 21 9Z',
 move:'M12 1 8 5H11V11H5V8L1 12 5 16V13H11V19H8L12 23 16 19H13V13H19V16L23 12 19 8V11H13V5H16Z',
 picker:'M2 22 4 16 12 8 10 6 12 4 14 6 18 2Q19 1 21 3T22 6L18 10 20 12 18 14 16 12 8 20ZM6 18 7 18 15 11 13 9 6 17Z',
 lasso:'M10 16C-1 15-1 3 12 3S27 15 15 17L15 15C24 13 23 5 12 5S2 14 10 14C14 12 17 17 13 19Q13 21 17 21V23Q12 23 11 19C7 19 7 15 10 14ZM10 17Q11 18 12 17T10 17Z'
};
const commands=[
 ['move','移動','draw-move','layers'],['brush','畫筆','edit'],['eraser','橡皮擦','draw-eraser'],
 ['picker','取色','draw-picker'],['rect','形狀','check-box-outline-blank'],['pen','鋼筆','draw-pen'],
 ['text','文字','title'],['lasso','選取','draw-lasso'],['hand','平移','touch-app']
];
export function toolRail(openTab,tool){
 for(const [name,path] of Object.entries(glyphs))Icon.register('draw-'+name,path);
 const map=new Map();
 for(const [id,title,icon,tab] of commands){
  const b=button('edRail','edQuick-'+id,title,()=>{
   openTab(tab||'paint');tool(id);
   const anchor=$(id==='lasso'?'edSelectBox':id==='rect'?'edShapeBox':id==='pen'?'edPathBox':'edInspector');
   if(anchor&&anchor.id!=='edInspector')$('edInspector').scrollTop=anchor.getBoundingClientRect().top-$('edInspector').getBoundingClientRect().top+$('edInspector').scrollTop-12;
  },icon);map.set(id,b);
 }
 return name=>{
  const k=['line','arrow','rect','ellipse','polygon'].includes(name)?'rect':['lasso','wand','select'].includes(name)?'lasso':name==='node'?'pen':name;
  for(const [id,b] of map)b.element.setAttribute('aria-pressed',String(id===k));
 };
}
const brushLabels={round:'圓頭',watercolor:'水彩',oil:'油畫',spray:'噴槍',chalk:'粉筆'};
function sample(kind,host,opts){
 const width=100,height=40,c=surface(width,height),start={x:10,y:25,pressure:.33};
 const options={...opts,brushKind:kind,size:kind==='round'?12:22,pressure:true,smoothing:0};
 const stroke=beginStroke({tool:'brush',options,width,height,layer:record('l1','paint',{},options,c),start});
 for(let x=11;x<=90;x++)stroke.stamp({x,y:20+Math.sin(x*.085+1.7)*8,pressure:.3+.7*Math.sin((x-10)*Math.PI/80)});
 stroke.finish();const preview=stroke.layer.bitmap;preview.setAttribute('aria-hidden','true');host.prepend(preview);
}
export function brushPanel(host,e,select){
 const list=node(host,'div','ed-brushes'),buttons={};
 for(const [kind,name] of Object.entries(brushLabels)){
  const btn=buttons[kind]=action(list,'edBrushKind-'+kind,name,()=>{select(kind);sync()});
  sample(kind,btn.element,e.options);
 }
 function sync(){for(const [id,b] of Object.entries(buttons))b.element.setAttribute('aria-pressed',String(id===e.options.brushKind))}
 sync();return sync;
}
export function advancedTools({paint,e,pen,run,status,drawTools,download,basename,protect,openTab}){
 head(paint,'路徑與節點').id='edPathBox';
 drawTools(paint,['pen','node']);
 const actions=row(paint);
 for(const [key,title,fn] of [
  ['PenFinish','完成路徑',()=>pen.finish(false)],['PenClosed','閉合路徑',()=>pen.finish(true)],
  ['PenReset','取消路徑',()=>pen.reset()],['NodeToggle','尖角或平滑',()=>pen.toggle()],['NodeRemove','刪除節點',()=>pen.remove()]
 ])action(actions,'ed'+key,title,()=>run(fn));
 hint(paint,'鋼筆按下後拖曳可拉出曲線。用節點工具拖動錨點與控制柄，點曲線可插入節點。');
 const io=row(paint);
 file(io,'edImportSVG','匯入 SVG','.svg,image/svg+xml',f=>run(async()=>{
  protect(true);try{const result=await importSVG(e,f);openTab('layers');status(result)}finally{protect(false)}
 }));
 action(io,'edExportSVG','匯出 SVG',()=>run(async()=>{
  const {blob,notice}=await exportSVG(e);download(blob,basename()+'.svg');status(notice||'已匯出 SVG');
 }),'secondary');
 head(paint,'選取範圍').id='edSelectBox';
 drawTools(paint,['select','lasso','wand']);
 const feather=range(paint,'edFeather','羽化半徑（像素）',0,128,4,()=>{});
 const selections=row(paint);
 for(const [key,title,fn] of [['FeatherApply','套用羽化',()=>e.featherSelection(feather.read())],['InvertSelection','反向選取',()=>e.invertSelection()],['ClearSelection','取消選取',()=>e.clearSelection()]]){
  action(selections,'ed'+key,title,()=>run(()=>{fn();status(title)}));
 }
 hint(paint,'選區限制筆刷、橡皮擦與填色。魔術棒依照填色容差選取相連區域。OCR 使用選區的外接矩形。');
}
export function layerEffects({e,layers,detail,modify,run,status}){
 const controls={},opts=node(detail,'div','ed-page');opts.id='edFX';opts.hidden=true;
 const toggle=action(detail,'edEffects','圖層效果',()=>show(opts.hidden),'secondary');
 opts.before(toggle.element);
 function show(on){
  opts.hidden=!on;toggle.element.setAttribute('aria-expanded',String(on));
  if(on)toggle.element.scrollIntoView({block:'nearest'});
 }
 toggle.element.setAttribute('aria-controls',opts.id);show(false);
 const id=k=>'edFX-'+k;
 const addColor=(k,title)=>{const c=color(opts,id(k),title,e.options.color,v=>modify(k,v));controls[k]=v=>c.setValue(v)};
 const addCheck=(k,title)=>{
  const c=check(opts,id(k),title,v=>{
   if(k==='clipped'&&v){
    const idx=e.layers.indexOf(e.active),base=e.layers.slice(0,idx).reverse().find(l=>!l.clipped);
    if(!base||base.type==='adjustment'||!base.visible){c.setChecked(false);status('下方需要可見的內容圖層，才能建立剪裁遮罩。');return}
   }
   modify(k,v);
  });controls[k]=v=>c.setChecked(v);
 };
 const addSlider=(k,title,min,max,scale=1)=>{
  const c=range(opts,id(k),title,min,max,0,v=>modify(k,v/scale));controls[k]=v=>c.set(Math.round(v*scale));
 };
 addCheck('clipped','剪裁至下方圖層');
 const gradient=choice(opts,id('gradient'),'漸層覆蓋',{none:'關閉',linear:'線性',radial:'放射狀'},'none',v=>modify('gradient',v));
 controls.gradient=v=>gradient.setValue(v);
 addColor('gradientStart','起始色');addColor('gradientEnd','結束色');
 addSlider('gradientAngle','漸層角度',0,360);addSlider('gradientOpacity','漸層不透明度 %',0,100,100);
 head(opts,'外框與陰影');
 addSlider('outlineSize','外框寬度',0,64);addColor('outlineColor','外框顏色');
 addCheck('shadow','投影');addColor('shadowColor','陰影顏色');
 addSlider('shadowOpacity','陰影不透明度 %',0,100,100);addSlider('shadowBlur','陰影模糊',0,128);
 addSlider('shadowX','水平位移',-256,256);addSlider('shadowY','垂直位移',-256,256);
 const add=action(layers,'edAddGradient','新增漸層',()=>run(()=>{
  e.add('rect',{fill:true,radius:0,width:e.width,height:e.height,gradient:'linear',name:'漸層填色'});
  show(true);status('已新增漸層填色圖層，可調整顏色、角度與透明度。');
 }));
 $('edAddAdjustment').parentElement.append(add.element);
 return l=>{
  toggle.element.hidden=!l||l.type==='adjustment';
  if(toggle.element.hidden){show(false);return}
  $('edFX-gradientAngle').closest('.ed-field').hidden=l.gradient!=='linear';
  for(const [key,set] of Object.entries(controls))set(l[key]);
 };
}

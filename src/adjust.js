import {Locale,Slider,Checkbox,NumberInput,TextInput,FileInput} from 'bricks';
import {$,button,mount,dialog} from './ui.js';
import {decode} from './engine.js';
import {fileName} from './archive.js';

Locale.register('zh-TW','adjust',{
  visual:'調色與浮水印',output:'設定容量、檔名與 EXIF',title:'進階設定',all:'套用至清單中的所有圖片',
  tone:'調色',mark:'浮水印',size:'容量',rename:'命名',meta:'EXIF',cancel:'取消',apply:'套用',reset:'重設本頁',
  horizontal:'水平翻轉',vertical:'垂直翻轉',brightness:'亮度',contrast:'對比',saturation:'飽和度',
  temperature:'色溫（冷 ↔ 暖）',exposure:'曝光',
  off:'關閉',text:'文字',image:'圖片',water:'浮水印內容',waterHint:'輸入文字',pick:'選擇浮水印圖片',
  noImage:'請選擇 JPG、PNG 或 WebP 圖片。',noText:'請輸入浮水印文字。',loading:'讀取中…',
  alpha:'不透明度',scale:'大小',place:'位置',tl:'左上',tc:'上方',tr:'右上',ml:'靠左',mc:'置中',mr:'靠右',
  bl:'左下',bc:'下方',br:'右下',repeat:'平鋪',ink:'黑字',paper:'白字',colour:'文字顏色',
  capped:'限制每張圖片的檔案大小',limit:'上限 (KiB)',limitHelp:'從主畫面的壓縮品質逐步降低，保留原本設定的尺寸。1 KiB = 1,024 位元組。',
  unsupported:'PNG 使用無損編碼。請關閉容量限制，或在主畫面選用 JPG、WebP。',invalidLimit:'上限請輸入 1 至 65,536 的整數。',
  cannot:'無法壓縮至 {n} KiB 以內。請提高上限或縮小圖片尺寸。',error:'瀏覽器無法輸出此格式，請縮小圖片或更換格式。',
  named:'自訂下載檔名',pattern:'檔名格式',nameHint:'用 {name} 表示原檔名，{n} 表示流水號，{date} 表示檔案修改日期。副檔名會自動加上。',
  nameError:'請保留 {name} 或 {n}，並移除路徑和無效字元。',start:'起始編號',digits:'最少位數',example:'檔名預覽',order:'依圖片清單順序編號。ZIP 中重複的名稱會自動加上序號。',
  badIndex:'起始編號請輸入 0 至 999,999 的整數，位數限 1 至 8。',
  preview:'輸出預覽',empty:'找不到可顯示的 EXIF 資訊。',invalid:'無法讀取這張圖片的 EXIF。',clean:'下載時自動清除 EXIF',
  privacy:'以下只顯示目前原圖的資訊。輸出時會重新編碼，移除原始拍攝資訊、位置與縮圖。原檔不會被修改。',
  make:'製造商',model:'相機型號',software:'軟體',orientation:'方向代碼',date:'修改時間',taken:'拍攝時間',author:'作者',gps:'定位資訊',found:'含 GPS 標記',iso:'ISO',lens:'鏡頭',active:'已設定'
});
const t=(key,values)=>Locale.t('adjust.'+key,values);
const defaults={
  horizontal:false,vertical:false,brightness:100,contrast:100,saturation:100,temperature:0,exposure:0,
  mark:'off',water:'',colour:'paper',alpha:60,scale:25,place:'br',stamp:null,stampName:'',
  capped:false,limit:200,named:false,pattern:'{name}-{n}',start:1,digits:3
};

function sizeError(s,mime){
  if(!s.capped)return '';
  if(!['image/jpeg','image/webp'].includes(mime))return t('unsupported');
  return Number.isInteger(s.limit)&&s.limit>0&&s.limit<=65536?'':t('invalidLimit');
}
export async function encodeTarget(canvas,mime,quality,s={}){
  if(!s.capped)return null;
  const problem=sizeError(s,mime);
  if(problem)throw new Error(problem);
  const limit=s.limit*1024;
  async function encode(percent){
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,mime,percent/100));
    if(!blob?.size||blob.type!==mime)throw new Error(t('error'));
    return blob;
  }
  // Store the exact bytes we tested. Encoder output size is not strictly monotonic.
  let high=Math.min(100,Math.max(1,Math.round(quality*100)));
  let best=await encode(high);
  if(best.size<=limit)return best;
  if(high>1)best=await encode(1);
  if(best.size>limit)throw new Error(t('cannot',{n:s.limit}));
  let low=1;
  while(low+1<high){
    const mid=Math.floor((low+high)/2);
    const candidate=await encode(mid);
    if(candidate.size<=limit){best=candidate;low=mid;}
    else high=mid;
  }
  return best;
}

// Exposure stops multiply linear light. Warmth biases red and blue in opposite
// directions, keeping green fixed. Build once per render rather than per pixel.
function tonalCurve(stops){
  const gain=2**stops;
  return Float32Array.from({length:256},(_,i)=>{
    const v=i/255,linear=(v<=.04045?v/12.92:((v+.055)/1.055)**2.4)*gain;
    return 255*(linear<=.0031308?12.92*linear:1.055*linear**(1/2.4)-.055);
  });
}
function tint(ctx,w,h,s){
  const b=s.brightness/100,c=s.contrast/100,sat=s.saturation/100;
  if(b===1&&c===1&&sat===1&&!s.temperature&&!s.exposure)return;
  const warmth=s.temperature/200;
  const red=tonalCurve(s.exposure+warmth),green=tonalCurve(s.exposure),blue=tonalCurve(s.exposure-warmth);
  // Bounded strips keep the working set small even on large photos.
  const rows=Math.max(1,Math.floor(524288/w));
  for(let y=0;y<h;y+=rows){
    const part=ctx.getImageData(0,y,w,Math.min(rows,h-y)),p=part.data;
    for(let i=0;i<p.length;i+=4){
      const r=red[p[i]],g=green[p[i+1]],blueValue=blue[p[i+2]];
      const grey=(.2126*r+.7152*g+.0722*blueValue)*(1-sat);
      p[i]=((grey+r*sat)*b-127.5)*c+127.5;
      p[i+1]=((grey+g*sat)*b-127.5)*c+127.5;
      p[i+2]=((grey+blueValue*sat)*b-127.5)*c+127.5;
    }
    ctx.putImageData(part,0,y);
  }
}
function watermark(ctx,w,h,s){
  const text=s.mark==='text',img=s.stamp;
  if(text&&!s.water.trim())throw new Error(t('noText'));
  if(!text&&!img)throw new Error(t('noImage'));
  const palette=getComputedStyle(document.documentElement);
  const paint=k=>palette.getPropertyValue('--cl-'+k).trim();
  const font='600 100px '+paint('font-family');
  ctx.font=font;
  const iw=text?Math.max(1,ctx.measureText(s.water).width):img.width,ih=text?120:img.height;
  const scale=Math.min(w*s.scale/100/iw,h*(s.place==='repeat'?.4:.85)/ih);
  const width=iw*scale,height=ih*scale;
  ctx.globalAlpha=s.alpha/100;
  ctx.textBaseline='middle';
  ctx.textAlign='center';
  ctx.fillStyle=paint(s.colour);
  ctx.strokeStyle=paint(s.colour==='paper'?'ink':'paper');
  ctx.lineWidth=3;
  ctx.lineJoin='round';
  const draw=(x,y)=>{
    if(text){
      ctx.save();ctx.translate(x,y);ctx.scale(scale,scale);
      ctx.strokeText(s.water,0,0);ctx.fillText(s.water,0,0);
      ctx.restore();
    }else ctx.drawImage(img,x-width/2,y-height/2,width,height);
  };
  if(s.place==='repeat'){
    // Bound work for extremely wide, tall or nearly transparent logos.
    const cols=Math.min(16,Math.max(1,Math.floor(w/(width*1.35))));
    const rows=Math.min(24,Math.max(1,Math.floor(h/(height*1.75))));
    for(let j=0;j<rows;j++)for(let i=0;i<cols;i++)draw((i+.5)*w/cols,(j+.5)*h/rows);
  }else{
    const pad=Math.min(w,h)*.035;
    const pos=(key,length,size)=>key==='c'||key==='m'?length/2:
      key==='t'||key==='l'?pad+size/2:length-pad-size/2;
    draw(pos(s.place[1],w,width),pos(s.place[0],h,height));
  }
}
export async function applyAdjust(canvas,settings={}){
  const s={...defaults,...settings};
  const {width:w,height:h}=canvas,ctx=canvas.getContext('2d');
  ctx.save();
  try{
    ctx.resetTransform();
    if(s.horizontal||s.vertical){
      ctx.setTransform(s.horizontal?-1:1,0,0,s.vertical?-1:1,s.horizontal?w:0,s.vertical?h:0);
      ctx.globalCompositeOperation='copy';
      ctx.drawImage(canvas,0,0);
      ctx.globalCompositeOperation='source-over';ctx.resetTransform();
    }
    tint(ctx,w,h,s);
    if(s.mark!=='off')watermark(ctx,w,h,s);
  }finally{ctx.restore();}
}

function nameError(s){
  if(!s.named)return '';
  if(!/\{(?:name|n)\}/.test(s.pattern)||/[\\/:*?"<>|\x00-\x1f{}]/.test(s.pattern.replace(/\{(?:name|n|date)\}/g,'')))return t('nameError');
  return Number.isInteger(s.start)&&s.start>=0&&s.start<=999999&&Number.isInteger(s.digits)&&s.digits>=1&&s.digits<=8?'':t('badIndex');
}
function outputName(s,item,index,format){
  if(!s.named)return null;
  const problem=nameError(s);
  if(problem)throw new Error(problem);
  const original=item.file.name.split(/[\\/]/).pop().replace(/\.[^.]+$/u,'');
  const serial=String(index+s.start).padStart(s.digits,'0');
  const when=new Date(item.file.lastModified);
  const date=[when.getFullYear(),String(when.getMonth()+1).padStart(2,'0'),String(when.getDate()).padStart(2,'0')].join('');
  const stem=s.pattern.replace(/\{(name|n|date)\}/g,(_,key)=>key==='name'?original:key==='date'?date:serial);
  // Reuse the archive's Windows safety checks and UTF-8 byte limit.
  return fileName(stem+'.tmp',format).replace(/-edited(?=\.[^.]+$)/,'');
}

// Return only the EXIF payload, never parse a TIFF offset outside its container.
function exifSegment(view){
  const bytes=new Uint8Array(view.buffer),length=bytes.length;
  const tag=i=>String.fromCharCode(...bytes.subarray(i,i+4));
  const extract=(i,n)=>{
    if(n<0||i+n>length)throw new RangeError();
    const prefix=tag(i)==='Exif'&&view.getUint16(i+4)===0?6:0;
    return new DataView(view.buffer,i+prefix,n-prefix);
  };
  if(view.getUint16(0)===0xffd8){
    let i=2;
    while(i+4<=length&&bytes[i]===255){
      while(bytes[i]===255)i++;
      const marker=bytes[i++];
      if(marker===0xda||marker===0xd9)break;
      const n=view.getUint16(i);
      if(n<2||i+n>length)throw new RangeError();
      if(marker===0xe1&&n>=8&&tag(i+2)==='Exif')return extract(i+2,n-2);
      i+=n;
    }
  }else{
    const webp=tag(0)==='RIFF'&&tag(8)==='WEBP';
    if(!webp&&tag(1)!=='PNG\r')return;
    for(let i=webp?12:8;i+8<=length;){
      const n=view.getUint32(i+(webp?4:0),webp);
      if(tag(i+(webp?0:4))===(webp?'EXIF':'eXIf'))return extract(i+8,n);
      i+=n+(webp?8+(n&1):12);
    }
  }
}
async function readExif(file){
  const v=exifSegment(new DataView(await file.arrayBuffer())),rows=[];
  if(!v)return rows;
  const le=v.getUint16(0)===0x4949,u16=i=>v.getUint16(i,le),u32=i=>v.getUint32(i,le);
  if((!le&&u16(0)!==0x4d4d)||u16(2)!==42)throw new RangeError();
  const tags={271:'make',272:'model',274:'orientation',305:'software',306:'date',315:'author',34855:'iso',36867:'taken',42036:'lens'};
  const seen=new Set();
  function directory(offset,root){
    const count=u16(offset);
    if(count>1024||offset+2+12*count>v.byteLength)throw new RangeError();
    for(let i=offset+2;i<offset+2+12*count;i+=12){
      const id=u16(i),type=u16(i+2),len=u32(i+4),key=tags[id];
      if(root&&id===34665&&type===4&&len===1){directory(u32(i+8),false);continue;}
      if(root&&id===34853&&type===4&&len===1&&u32(i+8))rows.push([t('gps'),t('found')]);
      if(!key||seen.has(key)||!len)continue;
      let value='';
      if(type===2){
        const at=len<=4?i+8:u32(i+8);
        if(at+len>v.byteLength)throw new RangeError();
        value=new TextDecoder().decode(new Uint8Array(v.buffer,v.byteOffset+at,Math.min(len,180)))
          .split('\0')[0].replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/gu,'').trim();
      }else if(type===3&&len===1)value=String(u16(i+8));
      if(value){rows.push([t(key),value]);seen.add(key);}
    }
  }
  directory(u32(4),true);
  return rows;
}

function add(parent,tag,cls='',text=''){
  const node=document.createElement(tag);
  if(cls)node.className=cls;
  if(text)node.textContent=text;
  parent.append(node);
  return node;
}
const groups={
  tone:['brightness','contrast','saturation','horizontal','vertical','temperature','exposure'],
  mark:['mark','water','colour','alpha','scale','place','stamp','stampName'],
  size:['capped','limit'],rename:['named','pattern','start','digits'],meta:[]
};
export function adjustments({getActive,getFormat,edit,message}){
  let s={...defaults},saved=null,tab='tone',readId=0,logoId=0,loading=false;
  const host=add($('dialogs'),'div');
  host.id='adjustPanel';
  const panel=dialog(host.id,t('title'),null,event=>{event.preventDefault();finish(false);});
  const head=add(host,'div','bar');
  add(head,'h2','',t('title'));
  const resetPage=button(head,'adjustReset',t('reset'),()=>{
    if(tab==='mark'){++logoId;loading=false;if(s.stamp!==saved.stamp)s.stamp?.close();}
    for(const k of groups[tab])s[k]=defaults[k];
    sync();changed();
  },'refresh');
  const tabs=add(host,'div','seg');
  tabs.setAttribute('role','group');tabs.setAttribute('aria-label',t('title'));
  const body=add(host,'div','adjust-body');
  const figure=add(body,'div','adjust-figure');
  const preview=add(figure,'canvas');
  preview.id='adjustPreview';preview.setAttribute('aria-label',t('preview'));
  const status=add(figure,'div','hint');
  status.setAttribute('role','status');
  const fields=add(body,'div','adjust-fields'),pages={},nav={},syncers=[];
  for(const key of Object.keys(groups)){
    nav[key]=button(tabs,'adjust-'+key,t(key),()=>select(key));
    pages[key]=add(fields,'section','adjust-page');
    pages[key].setAttribute('aria-label',t(key));
  }
  function check(parent,k){
    const box=mount(new Checkbox({label:t(k),checked:s[k],onChange:v=>{s[k]=v;changed();}}),parent);
    box.element.id='adjust-'+k;
    syncers.push(()=>box.setChecked(s[k]));
  }
  function slider(parent,k,min,max,step=1,unit='%'){
    const row=add(parent,'div','adjust-slide'),name=add(row,'div','bar');
    add(name,'span','',t(k));
    const out=add(name,'output');
    const control=mount(new Slider({label:t(k),controlOnly:true,min,max,value:s[k],step,onInput:v=>{
      s[k]=v;out.value=v+unit;changed();
    }}),row);
    control.input.id='adjust-'+k;out.htmlFor.add(control.input.id);
    syncers.push(()=>{control.setValue(s[k]);out.value=s[k]+unit;});
  }
  function text(parent,k,maxLength){
    const box=mount(new TextInput({label:t(k),autocomplete:'off',value:s[k],maxLength,
      placeholder:k==='water'?t('waterHint'):'',enableSecurity:false,onChange:v=>{s[k]=v;changed();}}),parent);
    box.input.id='adjust-'+k;box.input.setAttribute('aria-label',t(k));
    syncers.push(()=>box.setValue(s[k]));
  }
  function integer(parent,k,min,max){
    const item=add(parent,'div','adjust-integer');
    add(item,'span','',t(k));
    const read=()=>{
      const raw=box.input.value;
      const value=/^\d+$/.test(raw)?Number(raw):NaN;
      if(!Object.is(value,s[k])){s[k]=value;changed();}
    };
    const box=mount(new NumberInput({min,max,value:s[k],preserveInvalidDraft:true,showButtons:false,onChange:read}),item);
    box.input.id='adjust-'+k;box.input.setAttribute('aria-label',t(k));
    box.input.addEventListener('input',read);
    box.input.addEventListener('blur',read);
    box.input.addEventListener('keydown',e=>{
      if(e.key!=='ArrowUp'&&e.key!=='ArrowDown')return;
      if(s[k]>=min&&s[k]<=max)box.setValue(s[k]);else e.stopImmediatePropagation();
    },true);
    syncers.push(()=>box.setValue(s[k]));
  }
  function choice(parent,k,keys){
    const row=add(parent,'div',k==='place'?'adjust-grid':'seg');
    row.setAttribute('role','group');row.setAttribute('aria-label',t(k));
    for(const value of keys){
      const b=button(row,'adjust-'+k+'-'+value,t(value),()=>{s[k]=value;changed();});
      const update=()=>b.element.setAttribute('aria-pressed',String(s[k]===value));
      syncers.push(update);choiceUpdates.push(update);
    }
  }
  const choiceUpdates=[];
  const flips=add(pages.tone,'div','adjust-pair');
  for(const k of ['horizontal','vertical'])check(flips,k);
  slider(pages.tone,'exposure',-3,3,.1,' EV');
  slider(pages.tone,'temperature',-100,100,1,'');
  for(const k of ['brightness','contrast','saturation'])slider(pages.tone,k,0,200);
  choice(pages.mark,'mark',['off','text','image']);
  const textBox=add(pages.mark,'div','adjust-stack');
  text(textBox,'water',120);
  choice(textBox,'colour',['paper','ink']);
  const logoBox=add(pages.mark,'div','adjust-stack');
  const picker=mount(new FileInput({accept:'image/png,image/jpeg,image/webp',onChange:async files=>{
    const file=files[0];picker.clear();
    if(!file)return;
    const id=++logoId;loading=true;display();
    try{
      const bitmap=await decode(file);
      if(id!==logoId||!saved){bitmap.close();return;}
      if(s.stamp!==saved.stamp)s.stamp?.close();
      s.stamp=bitmap;s.stampName=file.name;
    }catch(e){if(id===logoId)message(t('pick'),e.message);}
    finally{if(id===logoId){loading=false;changed();}}
  }}),logoBox);
  picker.element.hidden=true;picker.element.id='adjust-file';
  button(logoBox,'adjust-pick',t('pick'),()=>picker.element.click(),'add');
  const fileLabel=add(logoBox,'div','hint');
  const layout=add(pages.mark,'div','adjust-stack');
  slider(layout,'alpha',1,100);
  slider(layout,'scale',5,85);
  add(layout,'h3','',t('place'));
  choice(layout,'place',['tl','tc','tr','ml','mc','mr','bl','bc','br','repeat']);
  check(pages.size,'capped');
  const limit=add(pages.size,'div','adjust-stack');
  integer(limit,'limit',1,65536);
  add(pages.size,'div','hint',t('limitHelp'));
  const png=add(pages.size,'div','hint',t('unsupported'));
  check(pages.rename,'named');
  const rename=add(pages.rename,'div','adjust-stack');
  text(rename,'pattern',80);
  add(rename,'div','hint',t('nameHint'));
  const sequence=add(rename,'div','adjust-pair');
  integer(sequence,'start',0,999999);
  integer(sequence,'digits',1,8);
  add(rename,'h3','',t('example'));
  const sample=add(rename,'div','adjust-value');
  add(rename,'div','hint',t('order'));
  add(pages.meta,'h3','',t('clean'));
  add(pages.meta,'div','hint',t('privacy'));
  const metadata=add(pages.meta,'dl','adjust-meta');
  metadata.id='adjust-meta-list';
  const warning=add(host,'div','adjust-warning');
  warning.id='adjustProblem';warning.setAttribute('role','alert');
  const foot=add(host,'div','adjust-foot');
  const scope=add(foot,'div','hint',t('all'));
  const actions=add(foot,'div','tools');
  button(actions,'adjustCancel',t('cancel'),()=>finish(false));
  const apply=button(actions,'adjustApply',t('apply'),()=>finish(true),null,'primary');
  const visual=button('adjustTools','adjustVisual',t('visual'),()=>open('tone'));
  const output=button('adjustTools','adjustOutput',t('output'),()=>open('size'));
  const observer=new MutationObserver(()=>{if(saved)refreshPreview();});
  function sync(){for(const fn of syncers)fn();}
  function display(){
    for(const fn of choiceUpdates)fn();
    layout.hidden=s.mark==='off';logoBox.hidden=s.mark!=='image';textBox.hidden=s.mark!=='text';
    fileLabel.textContent=loading?t('loading'):s.stampName;
    limit.hidden=!s.capped;png.hidden=getFormat()!=='png'||s.capped;
    rename.hidden=!s.named;
    const index=Math.max(0,[...$('queue').querySelectorAll('.pick')].indexOf(getActive()?.ui?.element));
    sample.textContent=s.named&&!nameError(s)&&getActive()?outputName(s,getActive(),index,getFormat()):'';
    const problem=sizeError(s,'image/'+getFormat())||nameError(s)||
      (s.mark==='text'&&!s.water.trim()?t('noText'):s.mark==='image'&&!s.stamp&&!loading?t('noImage'):'');
    warning.textContent=problem;warning.hidden=!problem;
    apply.setDisabled(!!problem||loading);
  }
  function refreshPreview(){
    const state=document.documentElement.dataset.ready,src=$('preview');
    preview.hidden=state!=='true'||src.hidden;
    if(!preview.hidden){
      const scale=Math.min(1,800/src.width,800/src.height);
      preview.width=Math.max(1,Math.round(src.width*scale));preview.height=Math.max(1,Math.round(src.height*scale));
      preview.getContext('2d').drawImage(src,0,0,preview.width,preview.height);
    }
    status.textContent=state==='error'?$('problem').textContent:
      state==='true'?[$('dimensions').textContent,$('after').textContent].filter(Boolean).join(' · '):t('loading');
  }
  function changed(){
    display();
    if(tab!=='rename')edit(160);
  }
  function indicate(){
    for(const [b,on] of [[visual,s.mark!=='off'||groups.tone.some(k=>s[k]!==defaults[k])],[output,s.capped||s.named]]){
      b.element.dataset.active=String(on);
      b.element.title=on?t('active'):'';
    }
  }
  async function inspect(){
    const id=++readId,item=getActive();
    if(!item)return;
    metadata.textContent=t('loading');
    try{
      const rows=await readExif(item.file);
      if(id!==readId)return;
      metadata.textContent=rows.length?'':t('empty');
      for(const [k,value] of rows){add(metadata,'dt','',k);add(metadata,'dd','',value);}
    }catch{if(id===readId)metadata.textContent=t('invalid');}
  }
  function select(key){
    tab=key;
    for(const [k,b] of Object.entries(nav)){
      pages[k].hidden=k!==key;
      b.element.setAttribute('aria-pressed',String(k===key));
    }
    resetPage.element.hidden=scope.hidden=key==='meta';
    fields.scrollTop=0;
    if(key==='meta')inspect();
  }
  function open(key){
    if(!getActive()||saved)return;
    saved={...s};
    panel.element.returnValue='';
    sync();select(key);display();
    observer.observe(document.documentElement,{attributes:true,attributeFilter:['data-ready']});
    if($('see-original')?.getAttribute('aria-pressed')==='true')edit();
    refreshPreview();
    panel.showModal();
    nav[key].element.focus();
  }
  function release(){
    observer.disconnect();++readId;++logoId;loading=false;
    metadata.replaceChildren();preview.width=preview.height=1;
  }
  function finish(commit){
    if(!saved)return;
    release();
    const discarded=commit?saved:s;
    if(!commit)s=saved;
    if(discarded.stamp!==s.stamp)discarded.stamp?.close();
    saved=null;indicate();
    if(!commit)edit();
    panel.close();
  }
  function reset(){
    release();
    s.stamp?.close();
    if(saved?.stamp&&saved.stamp!==s.stamp)saved.stamp.close();
    saved=null;s={...defaults};sync();indicate();display();
    if(panel.element.open)panel.close();
  }
  indicate();
  return {reset,settings:()=>({...s}),name:(item,index,format)=>outputName(s,item,index,format)};
}

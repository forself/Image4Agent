import {Locale, NumberInput} from 'bricks';
import {button, dialog, dispose, mount} from './ui.js';
import {t} from './i18n.js';
import {createZip} from './archive.js';
import {geometry} from './engine.js';

Locale.register('zh-TW','layout',{
  stitch:'拼接',split:'分割',joinTitle:'拼接圖片',cutTitle:'分割圖片',
  needTwo:'請先加入至少兩張圖片，將依清單順序拼接。',wait:'請等候輸出預覽完成，並確認尺寸設定正確。',
  joinHint:'依清單順序置中排列，沿用輸出預覽，另存為 PNG。',cutHint:'點圖加線，拖曳或用方向鍵移動。切換「選片」可單獨下載。',
  direction:'排列方向',horizontal:'水平',vertical:'垂直',grid:'格狀',gap:'間距 (px)',columns:'欄數',rows:'列數',
  bg:'底色',paper:'白色',ink:'黑色',transparent:'透明',save:'下載 PNG',savePiece:'下載選片',saveAll:'全部 ZIP',
  manual:'畫布操作',x:'直線',y:'橫線',pick:'選片',remove:'刪除線',clear:'清除線',detect:'偵測空白',equal:'等分',
  noSpace:'未找到貫穿圖片的白色或透明間隔，請手動加線。',found:'已在間隔中央加入 {n} 條線，可拖曳修正。',
  limit:'最多分成 100 片，欄數及列數不得超過圖片的寬度與高度。',position:'{axis} {value} px',
  pieces:'第 {i} / {n} 片',ready:'請先加線或等分圖片。',joined:'共 {n} 張',small:'圖片太小，無法分割。',
  invalid:'請輸入 {min} 至 {max} 的整數。',smaller:'請縮小間距或回到輸出設定調整圖片尺寸。',
  keyboard:'按 Enter 加線，用方向鍵移動，Delete 刪除。「選片」可用方向鍵選取。',
  prepare:'正在處理第 {i} / {n} 張…',failure:'無法建立圖片，請縮小尺寸後再試。',saved:'已建立 {name}'
});
const tr=(k,args)=>Locale.t('layout.'+k,args);
const palette=getComputedStyle(document.documentElement);
const color=k=>palette.getPropertyValue('--cl-'+k).trim();
const clamp=(n,a,b)=>Math.max(a,Math.min(n,b));
const dims=({width,height})=>width+' × '+height+' px';
const maxPieces=100;
function node(parent,tag,id,text){
  const el=document.createElement(tag);
  if(id)el.id=id;
  if(text)el.textContent=text;
  parent?.append(el);
  return el;
}
function context(canvas,width,height){
  canvas.width=width;canvas.height=height;
  const ctx=canvas.getContext('2d');
  if(!ctx)throw new Error(tr('failure'));
  return ctx;
}
function scaled(canvas,source,bound){
  const k=bound/Math.max(source.width,source.height);
  return context(canvas,Math.max(1,Math.round(source.width*k)),Math.max(1,Math.round(source.height*k)));
}
function release(canvas){canvas.width=canvas.height=1;}
async function png(canvas){
  const blob=await new Promise(done=>canvas.toBlob(done,'image/png'));
  if(!blob?.size)throw new Error(tr('failure'));
  return blob;
}

// Keep each source at its rendered resolution. A row/column only needs the
// height/width of its largest occupant, even when the last row is incomplete.
function placement(images,cols,gap){
  const widths=Array(cols).fill(0),heights=Array(Math.ceil(images.length/cols)).fill(0);
  images.forEach(({width,height},i)=>{
    const c=i%cols,r=Math.floor(i/cols);
    widths[c]=Math.max(widths[c],width);
    heights[r]=Math.max(heights[r],height);
  });
  function track(sizes){
    let end=0;
    const starts=sizes.map(size=>{const start=end;end+=size+gap;return start;});
    return {starts,length:end-gap};
  }
  const x=track(widths),y=track(heights);
  const cells=images.map(({width,height},i)=>{
    const c=i%cols,r=Math.floor(i/cols);
    return {x:x.starts[c]+Math.floor((widths[c]-width)/2),
      y:y.starts[r]+Math.floor((heights[r]-height)/2),width,height};
  });
  return {width:x.length,height:y.length,cells};
}
function paint(ctx,box,bg){
  const {width,height}=ctx.canvas;
  if(bg!=='transparent'){ctx.fillStyle=color(bg);ctx.fillRect(0,0,width,height);}
  ctx.scale(width/box.width,height/box.height);
  ctx.imageSmoothingQuality='high';
}
function place(ctx,img,{x,y,width,height}){ctx.drawImage(img,x,y,width,height);}

// Sample the clean preview, never the painted guides. Count non-white pixels
// after compositing on white, so transparent margins and JPEG noise are safe.
function gaps(image,source){
  const {width:w,height:h}=image;
  const pixels=image.getContext('2d').getImageData(0,0,w,h).data;
  const x=new Uint16Array(w),y=new Uint16Array(h);
  for(let j=0,i=0;j<h;j++)for(let k=0;k<w;k++,i+=4){
    if((255-Math.min(pixels[i],pixels[i+1],pixels[i+2]))*pixels[i+3]>18*255){x[k]++;y[j]++;}
  }
  function runs(bins,cross,size){
    const cuts=[],len=bins.length,blank=n=>n<=cross*.005;
    const min=Math.max(2,Math.ceil(len*.004));
    let start=-1;
    for(let i=0;i<len;i++){
      if(blank(bins[i])){if(start<0)start=i;continue;}
      // Ignore outer margins and tiny text gaps. Both sides must have ink.
      if(start>0&&i-start>=min)cuts.push(Math.round((start+i)*size/(2*len)));
      start=-1;
    }
    return cuts;
  }
  return {x:runs(x,h,source.width),y:runs(y,w,source.height)};
}
function pieces({x,y},{width,height}){
  const X=[0,...x,width],Y=[0,...y,height],out=[];
  for(let r=1;r<Y.length;r++)for(let c=1;c<X.length;c++)out.push({
    x:X[c-1],y:Y[r-1],width:X[c]-X[c-1],height:Y[r]-Y[r-1]
  });
  return out;
}

export function layoutTools({getItems,getActive,renderItem,download,message}){
  button('layoutTools','stitch',tr('stitch'),()=>open(true));
  button('layoutTools','split',tr('split'),()=>open(false));
  let current;
  function open(join){
    if(current)return;
    const title=tr(join?'joinTitle':'cutTitle');
    const list=join?[...getItems()]:[getActive()];
    if(join&&list.length<2)return message(title,tr('needTwo'));
    if(!list[0]||document.documentElement.dataset.ready!=='true')return message(title,tr('wait'));

    // One session owns all bitmaps and Bricks controls. Closing the dialog also
    // cancels outstanding asynchronous work before it can trigger a download.
    const widgets=[],images=[];
    const root=node(document.body,'div','layoutEditor');
    const panel=current=dialog(root.id,title,()=>{
      for(const image of images)release(image.preview);
      images.length=0;
      release(canvas);
      for(const widget of widgets)dispose(widget);
      dispose(panel);
      current=null;
    });
    const cancelled=()=>!panel.element.open;
    const head=node(root,'div','layoutHead');
    node(head,'h2',null,title);
    const info=node(head,'span','layoutInfo');
    function action(host,id,name,fn,primary=false){
      const b=button(host,id,name,fn,primary?'download':null,primary?'primary':'text');
      widgets.push(b);
      return b;
    }
    action(head,'layoutClose',t('close'),()=>panel.close());
    const controls=node(root,'div','layoutControls');
    const stage=node(controls,'div','layoutStage');
    const canvas=node(stage,'canvas','layoutPreview');
    const options=node(controls,'div','layoutOptions');
    node(options,'p','layoutHint',tr(join?'joinHint':'cutHint')).className='hint';
    const status=node(root,'div','layoutStatus');
    status.setAttribute('role','status');
    const actions=node(root,'div','layoutActions');
    const report=(text,error=false)=>{status.textContent=text;status.dataset.error=String(error);};
    const progress=(i,n)=>report(tr('prepare',{i:i+1,n}));
    function segment(host,id,labels,initial,change){
      const group=node(host,'div','layout-'+id);
      group.className='seg';group.setAttribute('role','group');group.setAttribute('aria-label',tr(id));
      const choices=new Map();
      const set=key=>{
        for(const [k,b] of choices)b.element.setAttribute('aria-pressed',String(key===k));
        if(change)change(key);
      };
      for(const k of labels)choices.set(k,action(group,'layout-'+k,tr(k),()=>set(k)));
      for(const [k,b] of choices)b.element.setAttribute('aria-pressed',String(initial===k));
      return choices;
    }
    function field(host,key,value,min,max,onChange){
      const wrap=node(host,'div',null,tr(key));
      const widget=mount(new NumberInput({value,min,max,showButtons:false,preserveInvalidDraft:true,onChange}),wrap);
      widgets.push(widget);
      const input=widget.input;
      input.id='layout-'+key;input.setAttribute('aria-label',tr(key));input.autocomplete='off';
      const read=()=>{
        const v=/^\d+$/.test(input.value)?Number(input.value):NaN;
        if(!(v>=min&&v<=max))throw new Error(tr('invalid',{min,max}));
        return v;
      };
      if(onChange)input.addEventListener('input',onChange);
      input.addEventListener('keydown',e=>{
        if(!['ArrowUp','ArrowDown'].includes(e.key))return;
        try{widget.setValue(read());}catch{e.stopImmediatePropagation();}
      },true);
      return {read,wrap};
    }
    async function exportFile(name,create){
      if(controls.inert)return;
      controls.inert=actions.inert=true;
      report(t('pending'));
      try{
        const blob=await create();
        if(!cancelled()){download(blob,name);report(tr('saved',{name}));}
      }catch(e){if(!cancelled())report(e.message||tr('failure'),true);}
      finally{controls.inert=actions.inert=false;}
    }

    async function prepare(){
      controls.hidden=actions.hidden=true;
      panel.showModal();
      let bytes=0;
      // Sequential decode and bounded previews avoid retaining a bitmap for
      // every full-size source. Only one source is decoded at export time.
      const bound=join?Math.min(1500,Math.floor(2400/Math.sqrt(list.length))):1800;
      for(const [i,item] of list.entries()){
        progress(i,list.length);
        const src=await renderItem(item);
        if(cancelled())return;
        bytes+=src.blob.size;
        if(bytes>512*1024*1024)throw new Error(t('tooBig'));
        if(!join&&Math.max(src.width,src.height)<2)throw new Error(tr('small'));
        const bitmap=await createImageBitmap(src.blob);
        try{
          if(cancelled())return;
          const preview=node(null,'canvas');
          const ctx=scaled(preview,src,Math.min(bound,Math.max(src.width,src.height)));
          ctx.imageSmoothingQuality='high';ctx.drawImage(bitmap,0,0,preview.width,preview.height);
          images.push({...src,preview});
        }finally{bitmap.close();}
      }
      controls.hidden=actions.hidden=false;
      report('');
      if(join)stitch();else split(images[0]);
    }
    prepare().catch(e=>{if(!cancelled()){controls.hidden=actions.hidden=true;report(e.message||tr('failure'),true);}});

    function stitch(){
      let direction='horizontal',bg='paper',box;
      canvas.setAttribute('role','img');
      segment(options,'direction',['horizontal','vertical','grid'],direction,k=>{direction=k;draw();});
      const fields=node(options,'div','layoutFields');
      const gap=field(fields,'gap',0,0,16384,draw);
      const cols=field(fields,'columns',Math.ceil(Math.sqrt(images.length)),1,images.length,draw);
      const fill=node(options,'div','layoutFill');
      node(fill,'h3',null,tr('bg'));
      segment(fill,'bg',['paper','ink','transparent'],bg,k=>{bg=k;draw();});
      const save=action(actions,'layoutSave',tr('save'),()=>exportFile('Image4Agent-'+direction+'.png',compose),true);
      function draw(){
        cols.wrap.hidden=direction!=='grid';
        try{
          const count=direction==='grid'?cols.read():direction==='vertical'?1:images.length;
          box=placement(images,count,gap.read());
          geometry(box);
          const ctx=scaled(canvas,box,1600);
          paint(ctx,box,bg);
          images.forEach(({preview},i)=>place(ctx,preview,box.cells[i]));
          info.textContent=tr('joined',{n:images.length})+' · '+dims(box);
          canvas.setAttribute('aria-label',tr(direction)+' · '+info.textContent);
          report('');save.setDisabled(false);canvas.hidden=false;
        }catch(e){
          canvas.hidden=true;info.textContent='';save.setDisabled(true);
          report(e.message+' '+tr('smaller'),true);
        }
      }
      async function compose(){
        const out=node(null,'canvas');
        try{
          const ctx=context(out,box.width,box.height);
          paint(ctx,box,bg);
          for(const [i,image] of images.entries()){
            progress(i,images.length);
            const bitmap=await createImageBitmap(image.blob);
            try{if(cancelled())return;place(ctx,bitmap,box.cells[i]);}finally{bitmap.close();}
          }
          return await png(out);
        }finally{release(out);}
      }
      draw();
    }

    function split(src){
      const {width,height,preview}=src;
      const length={x:width,y:height};
      let mode=width>1?'x':'y',cuts={x:[],y:[]},active=-1,selected=0,parts,drag;
      const axes=segment(options,'manual',['x','y','pick'],mode,k=>{mode=k;active=cuts[k]?.length?0:-1;draw();});
      for(const k of ['x','y'])axes.get(k).setDisabled(length[k]<2);
      const tools=node(options,'div','layoutLines');
      const remove=action(tools,'layoutRemove',tr('remove'),erase);
      const clear=action(tools,'layoutClear',tr('clear'),()=>replace({x:[],y:[]}));
      action(tools,'layoutDetect',tr('detect'),()=>{
        const next=gaps(preview,src),n=next.x.length+next.y.length;
        if(!n)return report(tr('noSpace'));
        replace(next,tr('found',{n}));
      });
      const fields=node(options,'div','layoutFields');
      const cols=field(fields,'columns',width>1?2:1,1,Math.min(width,maxPieces));
      const rows=field(fields,'rows',width>1?1:2,1,Math.min(height,maxPieces));
      action(fields,'layoutEqual',tr('equal'),()=>{
        const divide=(n,size)=>Array.from({length:n-1},(_,i)=>Math.round((i+1)*size/n));
        try{replace({x:divide(cols.read(),width),y:divide(rows.read(),height)});}
        catch(e){report(e.message,true);}
      });
      const file=i=>'Image4Agent-'+String(i+1).padStart(3,'0')+'.png';
      const save=action(actions,'layoutSave',tr('savePiece'),()=>exportFile(file(selected),()=>slice(false)));
      const zip=action(actions,'layoutZip',tr('saveAll'),()=>exportFile('Image4Agent-split.zip',()=>slice(true)),true);
      canvas.tabIndex=0;
      canvas.setAttribute('aria-describedby','layoutHint');
      const ctx=scaled(canvas,src,1600);
      function replace(next,text=''){
        if((next.x.length+1)*(next.y.length+1)>maxPieces)return report(tr('limit'),true);
        cuts=next;selected=0;active=cuts[mode]?.length?0:-1;draw();report(text);
      }
      function erase(){
        if(active<0)return;
        cuts[mode].splice(active,1);active=-1;draw();
      }
      function draw(){
        parts=pieces(cuts,src);
        selected=Math.min(selected,parts.length-1);
        const part=parts[selected],n=parts.length;
        const kx=canvas.width/width,ky=canvas.height/height;
        const unit=canvas.width/(canvas.getBoundingClientRect().width||canvas.width);
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(preview,0,0,canvas.width,canvas.height);
        if(n>1){
          ctx.strokeStyle=color('teal-300');ctx.lineWidth=3*unit;
          ctx.strokeRect(part.x*kx,part.y*ky,part.width*kx,part.height*ky);
        }
        for(const k of ['x','y'])cuts[k].forEach((v,i)=>{
          const hot=mode===k&&active===i;
          const x=k==='x'?v*kx:0,y=k==='y'?v*ky:0;
          ctx.beginPath();ctx.moveTo(x,y);
          ctx.lineTo(k==='x'?x:canvas.width,k==='y'?y:canvas.height);
          ctx.strokeStyle=color('blue-grey-900');ctx.lineWidth=4*unit;ctx.stroke();
          ctx.strokeStyle=color(hot?'orange-400':'paper');ctx.lineWidth=2*unit;ctx.stroke();
          if(hot){
            ctx.fillStyle=ctx.strokeStyle;ctx.beginPath();ctx.arc(x||canvas.width/2,y||canvas.height/2,6*unit,0,Math.PI*2);ctx.fill();
          }
        });
        save.setDisabled(n===1);zip.setDisabled(n===1);clear.setDisabled(n===1);remove.setDisabled(active<0);
        info.textContent=(n>1?tr('pieces',{i:selected+1,n})+' · ':'')+dims(part);
        const line=active<0?'':tr('position',{axis:tr(mode),value:cuts[mode][active]});
        report(n===1?tr('ready'):line);
        canvas.setAttribute('aria-label',info.textContent+' '+line+' '+tr('keyboard'));
      }
      function point(e){
        const r=canvas.getBoundingClientRect();
        return {x:(e.clientX-r.left)*width/r.width,y:(e.clientY-r.top)*height/r.height,
          radius:mode==='x'?width/r.width*14:height/r.height*14};
      }
      function add(v){
        if((cuts[mode].length+2)*(cuts[mode==='x'?'y':'x'].length+1)>maxPieces)return report(tr('limit'),true);
        const at=clamp(Math.round(v),1,length[mode]-1);
        const lines=cuts[mode];
        if(!lines.includes(at))lines.push(at);
        lines.sort((a,b)=>a-b);active=lines.indexOf(at);draw();
      }
      function move(v){
        const lines=cuts[mode];
        lines[active]=clamp(Math.round(v),(lines[active-1]||0)+1,(lines[active+1]||length[mode])-1);
        draw();
      }
      canvas.addEventListener('pointerdown',e=>{
        if(!e.isPrimary||e.button!==0||controls.inert)return;
        const p=point(e);
        if(mode==='pick'){
          const i=parts.findIndex(a=>p.x<a.x+a.width&&p.y<a.y+a.height);
          if(i>=0){selected=i;draw();}
          return;
        }
        let radius=p.radius;active=-1;
        cuts[mode].forEach((v,i)=>{
          if(Math.abs(v-p[mode])<radius){active=i;radius=Math.abs(v-p[mode]);}
        });
        if(active<0)add(p[mode]);else draw();
        if(active<0)return;
        drag={id:e.pointerId,offset:cuts[mode][active]-p[mode]};
        canvas.setPointerCapture(e.pointerId);
      });
      canvas.addEventListener('pointermove',e=>{
        if(e.pointerId===drag?.id&&active>=0)move(point(e)[mode]+drag.offset);
      });
      canvas.addEventListener('lostpointercapture',()=>{drag=null;});
      canvas.addEventListener('keydown',e=>{
        if(controls.inert)return;
        const n={ArrowLeft:-1,ArrowRight:1,ArrowUp:-1,ArrowDown:1}[e.key];
        if(n){
          if(mode==='pick'){
            const step=e.key==='ArrowUp'||e.key==='ArrowDown'?cuts.x.length+1:1;
            selected=clamp(selected+n*step,0,parts.length-1);draw();
          }else if(active>=0)move(cuts[mode][active]+n*(e.shiftKey?10:1));
        }else if(e.key==='Delete'||e.key==='Backspace')erase();
        else if(e.key==='Enter'&&mode!=='pick'){
          const edges=[0,...cuts[mode],length[mode]];
          let at=0,size=0;
          for(let i=1;i<edges.length;i++)if(edges[i]-edges[i-1]>size){
            size=edges[i]-edges[i-1];at=edges[i]-size/2;
          }
          if(size>1)add(at);
        }else return;
        e.preventDefault();
      });
      async function slice(all){
        const bitmap=await createImageBitmap(src.blob);
        const out=node(null,'canvas'),entries=[];
        try{
          const targets=all?parts:[parts[selected]];
          for(const [i,part] of targets.entries()){
            if(cancelled())return;
            progress(i,targets.length);
            const {x,y,width:w,height:h}=part;
            context(out,w,h).drawImage(bitmap,x,y,w,h,0,0,w,h);
            const blob=await png(out);
            if(!all)return blob;
            entries.push({name:file(i),blob});
          }
        }finally{bitmap.close();release(out);}
        return createZip(entries,cancelled);
      }
      draw();
    }
  }
}

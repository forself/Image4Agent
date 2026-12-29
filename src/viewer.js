import {ImageViewport} from 'bricks';
import {$,button,dialog,icon,mount} from './ui.js';
import {t} from './i18n.js';
import {plan} from './engine.js';

// Map the imported pixels to the edited image, then to the output. Keep only
// a small affine transform across successive edits, never a chain of bitmaps.
export function referenceFrame(item,size,trim){
  const {sx,sy,rotation,width,height}=plan(item,item);
  const turn=new DOMMatrix().translate(rotation===90||rotation===180?width:0,
    rotation>=180?height:0).rotate(rotation).translate(-sx,-sy);
  const resize=trim?new DOMMatrix().translate(-trim.x,-trim.y):
    new DOMMatrix().scale(size.width/width,size.height/height);
  return resize.multiply(turn).multiply(item.frame||new DOMMatrix());
}

export function viewer(){
  const board=$('board'),surface=$('preview'),actions=[];
  let image,original,mapping,dirty=true;
  const fullscreen=dialog('fullPreview',t('expandView'),()=>{
    if(fullscreen.element.open)return;
    $('work').querySelector('.editbar').after(board);
    expand(false);
    full.focus({preventScroll:true});
  });
  fullscreen.element.classList.add('image-focus');
  function expand(open){
    const name=t(open?'closeView':'expandView');
    glyph.setName(open?'close':'fullscreen');
    full.title=name;full.setAttribute('aria-label',name);
    full.setAttribute('aria-pressed',String(open));
    viewport.refresh();
  }
  const viewport=mount(new ImageViewport({
    surface,nativeFitLimit:1800,label:t('preview'),compareLabel:t('divider'),
    beforeLabel:t('original'),afterLabel:t('outLabel'),
    onDraw({context,before}){
      if(!image)return;
      context.imageSmoothingQuality='high';
      if(before&&original){
        context.save();
        context.transform(mapping.a,mapping.b,mapping.c,mapping.d,mapping.e,mapping.f);
        context.drawImage(original,0,0);
        context.restore();
      }else context.drawImage(image,0,0);
    },
    onViewChange({scale,fit}){
      const value=scale*100;
      $('zoomValue').textContent=(value<10?value.toFixed(1):Math.round(value))+'%';
      $('zoomActual')?.setAttribute('aria-pressed',String(Math.abs(scale-1)<.00001));
      $('zoomFit')?.setAttribute('aria-pressed',String(Math.abs(scale-fit)<.00001));
    }
  }),'stage');
  function tool(host,id,key,action,icon){
    const b=button(host,id,t(key),action,icon,icon?'icon':'text');
    actions.push(b);return b.element;
  }
  $('zoomSteps').prepend(tool('zoomSteps','zoomOut','zoomOut',()=>viewport.zoomBy(.8),'zoom-out'));
  tool('zoomSteps','zoomIn','zoomIn',()=>viewport.zoomBy(1.25),'zoom-in');
  tool('viewScale','zoomActual','actual',()=>viewport.actualSize()).title='100% · 原始像素';
  tool('viewScale','zoomFit','fitView',()=>viewport.fit());
  const expandButton=button('viewExpand','fullView',t('expandView'),()=>{
    if(fullscreen.element.open){fullscreen.close();return;}
    $('fullPreview').append(board);fullscreen.showModal();expand(true);
    full.focus({preventScroll:true});
  },null,'icon');
  actions.push(expandButton);
  const full=expandButton.element,glyph=icon('fullView','fullscreen');
  full.setAttribute('aria-haspopup','dialog');
  full.setAttribute('aria-pressed','false');
  function clear(){
    dirty=true;image=original=mapping=null;
    viewport.update({width:0,height:0,compare:false});
    for(const action of actions)action.setDisabled(action.element!==full||!fullscreen.element.open);
    $('zoomValue').textContent='—';
    surface.hidden=true;
  }
  function show(bitmap,item,before){
    original=before;image=bitmap;
    mapping=before?referenceFrame(item,bitmap):null;
    surface.hidden=false;
    for(const action of actions)action.setDisabled(false);
    viewport.update({width:bitmap.width,height:bitmap.height,compare:!!before,reset:dirty});
    dirty=false;
  }
  return {show,clear};
}

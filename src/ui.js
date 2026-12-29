import {BasicButton, NativeDialog, NumberInput, Icon, Link} from 'bricks';
import {t} from './i18n.js';

export const $=id=>document.getElementById(id);
const controls=new Set();
export function mount(widget,host) {
  widget.mount(typeof host==='string'?$(host):host);
  controls.add(widget);
  return widget;
}
export function dispose(widget) { controls.delete(widget); widget.destroy(); }
export function teardown() { for(const widget of controls) dispose(widget); }
export function label(button,name) {
  const element=button.element;
  element.setAttribute('aria-label',name);
  element.title=name;
  const span=element.querySelector('.basic-btn__label');
  if(span) span.textContent=name;
}
export function button(host,id,text,action,icon,variant='text'){
  const b=mount(new BasicButton({type:'custom',styleMode:'stylesheet',variant,
    showIcon:!!icon,icon,customLabel:text,onClick:action}),host);
  if(id) b.element.id=id;
  return b;
}
export function number(host,text,value,min,change){
  const liveSize=host==='width'||host==='height',max=16384;
  const n=mount(new NumberInput({min,max,showButtons:false,value,onChange:change,
    preserveInvalidDraft:liveSize}),host);
  n.input.inputMode='numeric';
  n.input.setAttribute('aria-label',text);
  n.input.autocomplete='off';
  // NumberInput steps from its last committed value. Adopt the visible size first.
  if(liveSize)n.input.addEventListener('keydown',event=>{
    if(event.key!=='ArrowUp'&&event.key!=='ArrowDown')return;
    const draft=n.input.value;
    if(event.isComposing||!/^\d+$/.test(draft)||Number(draft)<min||Number(draft)>max){
      event.stopImmediatePropagation();
      return;
    }
    n.setValue(Number(draft));
  },true);
  return n;
}
export function icon(host,name,size=18){
  const i=mount(new Icon({name,size}),host);
  i.element.setAttribute('aria-hidden','true');
  $(host).prepend(i.element);
  return i;
}
export function dialog(content,title,onClose,onCancel) {
  return mount(new NativeDialog({content:$(content),label:title,onClose,onCancel}),document.body);
}
export function init() {
  for(const e of document.querySelectorAll('[data-t]'))e.textContent=t(e.dataset.t);
  // The fragment may carry #private. A normal anchor jump would discard it.
  mount(new Link({text:t('skip'),href:'#studio',onClick:event=>{
    event.preventDefault();
    const workspace=$('studio');
    workspace.focus({preventScroll:true});
    workspace.scrollIntoView({block:'start'});
  }}),'skip');
  const build='Image4Agent · '+$('credits').dataset.version;
  mount(new Link({text:build+' · '+t('notices'),href:'./NOTICE.txt'}),'credits');
  icon('privacy','lock',16);
  icon('before','arrow-forward',18);
  Icon.register('trim','M5 2h2v15h15v2H5zM2 5h2v2H2zM9 5h10v10h-2V7H9zM17 20h2v2h-2z');
  Icon.register('turn-right','M12 1l5 4-5 4V6a6 6 0 1 0 6 6h2A8 8 0 1 1 12 4z');
  const guide=dialog('guide',t('guide'));
  button('help','guideBtn',t('guide'),()=>guide.showModal(),'help');
  button('dismiss','dismissHelp',t('close'),()=>guide.close(),null,'primary');
  const mark=$('mark').getContext('2d');
  const palette=getComputedStyle(document.documentElement);
  const tone=name=>palette.getPropertyValue('--cl-'+name);
  mark.beginPath();mark.roundRect(1,1,70,70,18);mark.fillStyle=tone('teal-800');mark.fill();
  mark.beginPath();mark.arc(49,21,8,0,2*Math.PI);mark.fillStyle=tone('orange-200');mark.fill();
  mark.beginPath();mark.moveTo(9,54);mark.lineTo(27,23);mark.lineTo(43,48);mark.lineTo(51,37);mark.lineTo(63,54);
  mark.fillStyle=tone('paper');mark.fill();
}
let resolveMessage;
const note=dialog('message','Image4Agent',value=>resolveMessage?.(value==='ok'));
const ok=button('choices','ok',t('ok'),()=>note.close('ok'),null,'primary');
const cancel=button('choices','cancel',t('cancel'),()=>note.close('cancel'));
$('choices').prepend(cancel.element);
export function message(title,details,confirm=false){
  if(note.element.open)return Promise.resolve(false);
  $('title').textContent=title;
  $('details').textContent=details;
  cancel.element.hidden=!confirm;
  label(ok,confirm?t('ok'):t('close'));
  note.element.returnValue='';
  note.showModal();
  return new Promise(resolve=>{resolveMessage=resolve;});
}

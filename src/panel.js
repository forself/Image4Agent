import {Splitter} from 'bricks';
import {button,mount,$} from './ui.js';
import {t} from './i18n.js';
import {sensitive} from './project.js';

// This one integer is the only persistent workspace setting. Storage can be
// unavailable for file: URLs, and private mode never accesses it.
const key='Image4Agent.panelWidth';
function preference(value){
  if(sensitive())return;
  try{
    if(value===null)localStorage.removeItem(key);
    else if(value===undefined){
      const width=Number(localStorage.getItem(key));
      if(Number.isInteger(width)&&width>=292&&width<=540)return width;
    }else if(Number.isInteger(value)&&value>=292&&value<=540){
      localStorage.setItem(key,String(value));
    }
  }catch{/* The current tab still supports adjustment and reset. */}
}
export function sidePanel(compact,sizing){
  const grid=document.querySelector('.workgrid');
  let saved=preference(),collapsed=false;
  const toggle=button('edit','panelToggle',t('hidePanel'),()=>{
    sizing.close();
    collapsed=!collapsed;
    layout();
  },'chevron-right','icon').element;
  toggle.setAttribute('aria-controls','settings');
  const apply=width=>grid.style.setProperty('--side-width',width+'px');
  const split=mount(new Splitter({
    label:t('panelWidth'),controls:'settings',side:'right',onInput:apply,
    onChange:(width,reason)=>{
      saved=reason==='reset'?null:width;
      preference(saved);
    }
  }),'panelGrip');
  function layout(){
    const hidden=collapsed&&!compact.matches;
    grid.classList.toggle('collapsed',hidden);
    if(hidden&&!$('edit').contains($('downloads')))toggle.before($('downloads'));
    else if(!hidden&&!compact.matches&&$('edit').contains($('downloads')))$('settings').append($('downloads'));
    toggle.setAttribute('aria-expanded',String(!hidden));
    toggle.title=t(hidden?'showPanel':'hidePanel');
    toggle.setAttribute('aria-label',toggle.title);
    if(compact.matches||hidden){
      split.setDisabled(true);return;
    }
    const width=grid.clientWidth;
    const min=292,max=Math.min(540,Math.max(min,width-546));
    const standard=innerWidth<=1120?300:Math.round((width-48)/3);
    split.setOptions({min,max,defaultValue:standard,value:saved??standard,disabled:false});
    apply(split.getValue());
  }
  const observer=new ResizeObserver(layout);
  observer.observe(grid);compact.addEventListener('change',layout);
  window.addEventListener('hashchange',()=>{saved=preference();layout();});
  window.addEventListener('pagehide',event=>{if(!event.persisted)observer.disconnect();});
  layout();
}

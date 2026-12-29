import {$,button,dialog,label} from './ui.js';
import {t} from './i18n.js';

// Move the existing controls at the breakpoint. There is only one output state,
// one set of shortcuts into the lazy modules, and one download per action.
export function mobileWorkspace({launch,one,bulk,refresh,sizing}){
  const compact=matchMedia('(max-width:900px), (max-width:960px) and (max-height:500px)');
  const dock=$('mobileDock'), drawer=$('drawer'), tools=$('toolSheet'), settings=$('settings');
  const panel=dialog('drawer',t('advanced'),null,e=>{e.preventDefault();collapse();});
  const sheet=panel.element;
  sheet.classList.add('mobile-drawer');
  const openers=new Map(),dismiss=new Map();
  let current=null;
  for(const [section,id,key,icon,title,host] of [
    [tools,'Tools','tools','menu','advanced','toolsDismiss'],
    [settings,'Settings','options','settings','settings','settingsDismiss']
  ]){
    const trigger=button('dockSwitches','open'+id,t(key),()=>toggle(section),icon).element;
    trigger.setAttribute('aria-controls',section.id);
    trigger.setAttribute('aria-haspopup','dialog');
    trigger.setAttribute('aria-expanded','false');
    trigger.setAttribute('aria-label',t(title));
    trigger.title=t(title);
    openers.set(section,trigger);
    dismiss.set(section,button(host,'close'+id,t('collapse')+t(title),collapse,'chevron-down','icon').element);
  }
  const shortcuts=[
    button('quickTools','quickEditor',t('paint'),()=>launch('paint'),'edit'),
    button('quickTools','quickOCR',t('ocr'),()=>launch('ocr'),'format-size'),
    button('quickTools','quickTone',t('tone'),()=>$('adjustVisual').click(),'filter'),
    button('quickTools','quickCutout',t('cut'),()=>launch('object'),'layers')
  ];
  function collapse(){
    if(!current)return;
    const trigger=openers.get(current);
    sizing.close();
    current.hidden=true;
    current=null;
    trigger.setAttribute('aria-expanded','false');
    panel.close();
    $('dockHome').append(dock);
    trigger.focus({preventScroll:true});
  }
  function toggle(section){
    if(current===section)return collapse();
    sizing.close();
    current=section;
    for(const [el,trigger] of openers){
      el.hidden=el!==current;
      trigger.setAttribute('aria-expanded',String(el===current));
    }
    sheet.setAttribute('aria-label',t(section===tools?'advanced':'settings'));
    if(!sheet.open){
      drawer.append(dock);
      panel.showModal();
    }
    drawer.scrollTop=0;
    dismiss.get(section).focus({preventScroll:true});
  }
  // Release the top layer before the selected editor takes keyboard focus.
  tools.addEventListener('click',event=>{
    if(event.target.closest('#visionTools button,#adjustTools button'))collapse();
  },true);
  sheet.addEventListener('click',event=>{
    if(event.target===sheet&&event.clientY<sheet.getBoundingClientRect().top)collapse();
  });
  function layout(){
    collapse();
    settings.hidden=false;
    if(compact.matches){
      settings.hidden=true;
      drawer.append(settings);
      tools.insertBefore($('visionTools'),$('adjustGroup'));
      $('adjustGroup').append($('adjustTools'));
      // Keep keyboard traversal in the same order as the visible actions.
      $('downloads').append(bulk.element);
      dock.append($('downloads'),$('status'));
    }else{
      document.querySelector('.workgrid').append(settings);
      settings.insertBefore($('adjustTools'),settings.querySelector('.result'));
      $('downloads').prepend(bulk.element);
      settings.append($('downloads'));
      $('credits').after($('status'));
      $('work').insertBefore($('visionTools'),$('quickTools'));
    }
  }
  if(compact.matches)layout();
  compact.addEventListener('change',()=>{layout();refresh();});
  function caption(widget,text,full=text){
    label(widget,text);
    widget.element.title=full;
    widget.element.setAttribute('aria-label',full);
  }
  function update(n,format,enabled,result,task){
    const many=n>1,all=t('saveAll',{n}),single=t(many?'saveOne':'download');
    const ext={jpeg:'JPG',png:'PNG',webp:'WebP'}[format];
    for(const item of shortcuts)item.setDisabled(!enabled);
    if(compact.matches){
      caption(bulk,t('archive'),all);
      caption(one,many?t('single'):t('saveFormat',{format:ext}),many?t('saveSingle'):t('saveFormat',{format:ext}));
    }else{
      caption(bulk,all);caption(one,single);
    }
    $('dockError').textContent=$('problem').hidden?'':$('problem').textContent;
    const summary=$('dockSummary');
    summary.textContent=result?[
      (many?t('thisOutput')+' ':'')+result.width+' × '+result.height+' px',
      $('after').textContent,$('change').textContent
    ].join('  ·  '):t(task==='error'?'err':'pending');
    summary.classList.toggle('larger',$('change').classList.contains('larger'));
  }
  return {update,compact};
}

import {Dropdown,Slider,Checkbox,ColorPicker,FileInput,TextArea,TextInput,NumberInput,Link} from 'bricks';
import {mount,button} from './ui.js';
export const node=(host,tag='div',className='',text='')=>{
 const el=document.createElement(tag);el.className=className;el.textContent=text;host.append(el);return el;
};
export const row=host=>node(host,'div','ed-row');
export const hint=(host,msg)=>node(host,'p','hint',msg);
export const head=(host,msg)=>node(host,'h3','ed-heading',msg);
export const action=(host,id,name,fn,variant='text')=>button(host,id,name,fn,null,variant);
export function field(host,name){
 const slot=node(host,'div','ed-field');
 if(name)node(slot,'span','hint',name);return slot;
}
export function choice(host,id,title,choices,value,change){
 const box=field(host,title);
 const control=mount(new Dropdown({value,items:Object.entries(choices).map(([value,label])=>({value,label})),onChange:change}),box);
 control.selector.id=id;control.selector.setAttribute('aria-label',title);return control;
}
export function range(host,id,title,min,max,value,fn){
 const box=field(host,title),out=node(box.firstElementChild,'output','',String(value));
 const s=mount(new Slider({controlOnly:true,min,max,value,step:1,onInput:v=>{out.textContent=v;fn(+v)}}),box);
 s.input.id=id;s.input.setAttribute('aria-label',title);
 return {set(v){s.setValue(v);out.textContent=v},read:()=>Number(s.getValue())};
}
export function check(host,id,label,onChange,checked=false){
 const b=mount(new Checkbox({label,checked,onChange}),host);
 b.element.id=id;return b;
}
export function numeric(host,id,title,value,change,min=1,max=16384){
 const s=mount(new NumberInput({min,max,value,showButtons:false,onChange:v=>{if(Number.isFinite(+v))change(+v)}}),field(host,title));
 s.input.setAttribute('aria-label',title);s.input.id=id;s.input.inputMode='numeric';return s;
}
export function textField(host,id,label,rows=2,pass=false){
 const props={label,enableSecurity:false,autocomplete:pass?'new-password':'off',maxLength:pass?1024:rows?200000:160,rows,sizing:'fixed',sizingToggle:false};
 const s=mount(rows?new TextArea(props):new TextInput({...props,type:pass?'password':'text'}),field(host,''));
 const t=rows?s.textarea:s.input;t.setAttribute('aria-label',label);t.id=id;return t;
}
export function color(host,id,label,value,onChange){
 const b=mount(new ColorPicker({label,value,onChange}),host);b.element.id=id;return b;
}
export function file(host,id,title,accept,callback){
 const input=mount(new FileInput({accept,multiple:false,onChange:files=>{
  const f=files?.[0];input.clear();if(f)callback(f);
 }}),host);
 input.element.hidden=true;input.element.id=id+'File';return action(host,id,title,()=>input.element.click(),'secondary');
}
export function link(host,text,href){
 const a=mount(new Link({text,href}),host);
 const el=a.element.matches('a')?a.element:a.element.querySelector('a');
 if(el){el.target='_blank';el.rel='noopener noreferrer'}return a;
}

import {BasicButton,FileInput,Progress,Link,Locale,Slider,ColorPicker,Checkbox,Dropdown,TextArea,TextInput,NumberInput,Icon} from 'bricks';
import * as ui from './ui.js';
import {t} from './i18n.js';
import {decode,render} from './engine.js';

// The build pins the three independent classic scripts. Passing the existing
// components into their factories keeps one Bricks registry and one modal stack.
const manifest=__FEATURE_FILES__;
const shared=Object.freeze({
  bricks:{BasicButton,FileInput,Progress,Link,Locale,Slider,ColorPicker,Checkbox,Dropdown,TextArea,TextInput,NumberInput,Icon},
  ui,i18n:{t},engine:{decode,render},features:{loadFeature}
});
const pending=new Map();
const titles={drawing:'繪圖工作區',documents:'辨識與翻譯',vision:'影像處理'};
export function loadFeature(name){
  if(pending.has(name))return pending.get(name);
  const {path,integrity}=manifest[name];
  const request=new Promise((resolve,reject)=>{
    const script=document.createElement('script');
    script.src=new URL(path,document.baseURI).href;
    if(location.protocol!=='file:')script.integrity=integrity;
    const timeout=setTimeout(fail,30000);
    function clean(){
      clearTimeout(timeout);
      script.onload=script.onerror=null;
      delete script.installFeature;
      script.remove();
    }
    function fail(){
      clean();
      const tip=location.protocol==='file:'?'請將整個 ZIP 解壓到同一資料夾後再試。':'請檢查連線或重新整理頁面後再試。';
      reject(Error('無法載入'+titles[name]+'。'+tip));
    }
    script.onload=()=>{
      try{const feature=script.installFeature(shared);clean();resolve(feature)}
      catch{fail()}
    };
    script.onerror=fail;
    document.head.append(script);
  });
  pending.set(name,request);
  request.catch(()=>pending.delete(name));
  return request;
}

// Image4Agent · MIT. .i4a v1, UTF-8 JSON or a password-protected AES-GCM envelope.
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
const magic=encoder.encode('I4A1GCM\n');
const limit=256*1024*1024;
const fail=()=>{throw Error('無法開啟專案，請檢查密碼、格式及檔案是否完整。')};
async function key(password,salt,usage){
 const base=await crypto.subtle.importKey('raw',encoder.encode(password),'PBKDF2',false,['deriveKey']);
 return crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt,iterations:600000},base,{name:'AES-GCM',length:256},false,[usage]);
}
function check(p){
 if(p?.version!==1||!Array.isArray(p.layers)||p.layers.length>256||!Number.isInteger(p.width)||!Number.isInteger(p.height)||Math.min(p.width,p.height)<1||Math.max(p.width,p.height)>16384||p.width*p.height>32e6)fail();
 let pixels=0;
 for(const l of p.layers){
  for(const value of [l?.bitmap,l?.mask])if(value!=null){
   if(typeof value!=='string'||!/^data:image\/png;base64,iVBORw0KGgo/.test(value))fail();
   const bytes=Uint8Array.from(atob(value.slice(22,54)),c=>c.charCodeAt(0));
   const v=new DataView(bytes.buffer),w=v.getUint32(16),h=v.getUint32(20);
   if(!w||!h||Math.max(w,h)>16384||w*h>32e6||(pixels+=w*h)>160e6)fail();
  }
 }
 return p;
}
export async function encodeProject(data,password=''){
 const payload=encoder.encode(JSON.stringify({format:'Image4Agent',version:1,document:check(data)}));
 if(payload.length+52>limit)throw Error('專案已超過 256 MiB，請先合併圖層或縮小圖片。');
 if(!password)return new Blob([payload],{type:'application/octet-stream'});
 const salt=crypto.getRandomValues(new Uint8Array(16)),iv=crypto.getRandomValues(new Uint8Array(12));
 const ciphertext=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:magic},await key(password,salt,'encrypt'),payload);
 return new Blob([magic,salt,iv,ciphertext],{type:'application/octet-stream'});
}
export async function readProject(file,password=''){
 if(!file?.size||file.size>limit)fail();
 let data=new Uint8Array(await file.arrayBuffer());
 if(magic.every((b,i)=>data[i]===b)){
  if(!password)throw Error('此專案已加密。請先輸入專案密碼，再重新開啟。');
  try{
   data=await crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(24,36),additionalData:magic},await key(password,data.slice(8,24),'decrypt'),data.slice(36));
  }catch{fail()}
 }
 let doc;
 try{doc=JSON.parse(decoder.decode(data));}catch{fail()}
 if(doc?.format!=='Image4Agent'||doc.version!==1)fail();
 return check(doc.document);
}
export const sensitive=()=>/^#private(?:$|[?&/])/i.test(location.hash);
let db,active,clock=0,chain=Promise.resolve();
function open(){
 if(!db)db=new Promise((resolve,reject)=>{
  const req=indexedDB.open('Image4Agent-local-drafts',1);
  req.onupgradeneeded=()=>req.result.createObjectStore('projects');
  req.onerror=()=>reject(req.error);
  req.onsuccess=()=>resolve(req.result);
 });
 return db;
}
export function stopDraft(){
 ++clock;
 try{active?.abort()}catch{}
}
window.addEventListener('hashchange',()=>{if(sensitive())stopDraft()});
export function draft(op,blob){
 const ticket=clock;
 if(sensitive())return Promise.reject(Error('敏感模式停用草稿。'));
 const task=async()=>{
  const store=await open();
  if(ticket!==clock||sensitive())return;
  return new Promise((resolve,reject)=>{
   const tx=active=store.transaction('projects',op==='get'?'readonly':'readwrite');
   const target=tx.objectStore('projects');
   const req=op==='put'?target.put(blob,'last'):op==='delete'?target.delete('last'):target.get('last');
   tx.oncomplete=()=>{active=null;resolve(req.result)};
   tx.onabort=tx.onerror=()=>{active=null;reject(Error('本機草稿存取失敗，請改用下載專案。'))};
  });
 };
 const out=chain.then(task,task);chain=out.catch(()=>{});return out;
}

(async()=>{
 'use strict';
 const files=document.currentScript.dataset.scripts.split(',');
 const id='show-20261215-v2',sw=navigator.serviceWorker, bytes=new TextEncoder();
 document.body.hidden=true;
 const d=document.createElement('dialog');
 d.style.cssText='background:#310c0e;color:#ffedca;max-width:92vw;border:1px solid #c49b67;padding:2.4em;text-align:center;border-radius:22px;box-shadow:0 20px 80px #0006;font:18px system-ui';
 d.innerHTML='<form><h2 style="font-size:1.6em;margin:0 0 18px">聖誕估歌祭</h2><label>主持密碼 · Host passphrase<br><input style="margin:18px auto;padding:10px;border-radius:8px" type="password" required autocomplete="current-password"></label><br><button style="background:#efcc8e;color:#441a12;padding:12px 40px;border-radius:10px;font-size:1em">進入 · Enter</button><p role="status" style="font-size:.85em;margin-top:16px"></p></form>';
 document.body.append(d);
 const msg=s=>d.querySelector('p').textContent=s;
 const show=()=>{document.body.hidden=false;d.showModal();d.querySelector('input').focus()};
 d.addEventListener('cancel',e=>e.preventDefault());
 let key;
 const params=new URLSearchParams(location.search),useOriginals=params.get('originals')==='1';
 const bank=useOriginals?'original.bin':'bank.bin';
 const folder=document.createElement('input');
 folder.type='file';folder.webkitdirectory=true;folder.multiple=true;folder.hidden=true;
 let shared=null;
 if(useOriginals&&params.get('view')==='player'){
  try{shared=window.opener?.festivalOriginalFiles}catch{}
 }
 if(useOriginals&&!shared){
  const tip=document.createElement('p');tip.textContent='請選擇完整遊戲包內的 site/preview-assets 資料夾。所有檔案只在本機讀取。';
  tip.style.cssText='max-width:380px;font-size:15px;margin:14px auto';
  const cancel=document.createElement('a');cancel.textContent='改用網上片段';cancel.href='prototype.html?view=host';cancel.style.color='inherit';
  d.append(tip,folder,document.createElement('br'),cancel);
  folder.hidden=false;folder.style.maxWidth='75vw';
  folder.onchange=()=>{if(sessionStorage.getItem(id))tryPass(sessionStorage.getItem(id))};
 }
 function attachFiles(data){
  if(shared){window.festivalOriginalFiles=shared;return}
  const wanted=data.assets,files=new Map();
  for(const file of folder.files){
   const path=file.webkitRelativePath,idx=path.indexOf('preview-assets/');
   if(idx<0)continue;
   const name=path.slice(idx);
   if(Object.hasOwn(wanted,name)&&file.size===wanted[name])files.set(name,file);
  }
  if(files.size!==Object.keys(wanted).length)throw Error('找到 '+files.size+' / '+Object.keys(wanted).length+' 個原檔，請重新選擇完整 preview-assets 資料夾。');
  window.festivalOriginalFiles=files;
 }
 navigator.serviceWorker?.addEventListener('message',e=>{
  if(e.data?.type==='original-file')e.ports[0]?.postMessage(window.festivalOriginalFiles?.get(e.data.name)||null)
 });
 
 async function load(pass){
  const master=await crypto.subtle.importKey('raw',bytes.encode(pass),'PBKDF2',false,['deriveKey']);
  const wrappingKey=await crypto.subtle.deriveKey({name:'PBKDF2',hash:'SHA-256',salt:bytes.encode('gingerbread-20261215-show'),iterations:310000},master,{name:'AES-GCM',length:256},false,['decrypt']);
  const response=await fetch(bank+'?v=final41',{cache:'no-store'});if(!response.ok)throw Error('題庫未能載入，請檢查網絡。');
  const raw=await response.arrayBuffer();
  const data=await crypto.subtle.decrypt({name:'AES-GCM',iv:raw.slice(0,12),additionalData:bytes.encode(bank)},wrappingKey,raw.slice(12));
  key=await crypto.subtle.importKey('raw',data.slice(0,32),'AES-GCM',false,['decrypt']);
  window.SONG_FESTIVAL_CURRENT=JSON.parse(new TextDecoder().decode(data.slice(32)));
  if(useOriginals)attachFiles(window.SONG_FESTIVAL_CURRENT);
  if(!sw)throw Error('請用 Chrome 或 Edge 開啟。');
  sw.addEventListener('message',e=>{if(e.data==='festival-key')e.ports[0]?.postMessage(key)});
  await sw.register('./stage-worker.js',{scope:'./'});
  await sw.ready;
  if(!sw.controller)await new Promise((ok,no)=>{const timer=setTimeout(()=>no(Error('請重新載入頁面。')),9000);sw.addEventListener('controllerchange',()=>{clearTimeout(timer);ok()},{once:true})});
  sessionStorage.setItem(id,pass);
  for(const src of files)await new Promise((ok,no)=>{const tag=document.createElement('script');tag.onload=ok;tag.onerror=()=>no(Error('載入失敗，請重新整理。'));tag.src=src;document.body.append(tag)});
  d.close();d.remove();document.body.hidden=false;
 }
 async function tryPass(pass){
  msg('載入中…');d.querySelector('button').disabled=true;
  try{await load(pass.trim())}catch(e){if(e.name==='OperationError'){sessionStorage.removeItem(id);d.querySelector('form').hidden=false;}if(!d.open)show();msg(e.name==='OperationError'?'密碼不符，請再試。':e.message);d.querySelector('button').disabled=false}
 }
 d.querySelector('form').onsubmit=e=>{e.preventDefault();tryPass(d.querySelector('input').value)};
 sessionStorage.removeItem('show-20261215');
 const saved=sessionStorage.getItem(id);
 if(saved&&useOriginals&&!shared){
  d.querySelector('form').hidden=true;
  d.querySelector('input').value='';
  d.append(d.querySelector('[role=status]'));show();
 }else if(saved)await tryPass(saved);else show();
})();

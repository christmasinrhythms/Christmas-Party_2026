self.oninstall=e=>e.waitUntil(self.skipWaiting());
self.onactivate=e=>e.waitUntil(self.clients.claim());
const pending=new Map();
async function decrypt(clientId,name){
 const client=await clients.get(clientId);if(!client)throw Error('No player');
 const ch=new MessageChannel();
 const getKey=new Promise((ok,no)=>{const timer=setTimeout(no,8000);ch.port1.onmessage=e=>{clearTimeout(timer);ch.port1.close();ok(e.data)}});
 client.postMessage('festival-key',[ch.port2]);
 const key=await getKey;
 const resp=await fetch(name+'.bin');if(!resp.ok)throw Error('Missing file');
 const data=await resp.arrayBuffer();
 return crypto.subtle.decrypt({name:'AES-GCM',iv:data.slice(0,12),additionalData:new TextEncoder().encode(name+'.bin')},key,data.slice(12))
}
async function original(e,name){
 const client=await clients.get(e.clientId);
 if(!client)return new Response(null,{status:403});
 const pipe=new MessageChannel();
 const answer=new Promise(ok=>{const t=setTimeout(()=>ok(null),6000);pipe.port1.onmessage=msg=>{clearTimeout(t);ok(msg.data)}});
 client.postMessage({type:'original-file',name:decodeURIComponent(name)},[pipe.port2]);
 const file=await answer;pipe.port1.close();
 if(!file)return new Response(null,{status:404});
 const headers={'Cache-Control':'no-store','Accept-Ranges':'bytes','Content-Type':file.type||'application/octet-stream'};
 const range=/^bytes=(\d+)-(\d*)$/.exec(e.request.headers.get('Range')||'');
 if(!range){headers['Content-Length']=String(file.size);return new Response(file,{headers})}
 const start=Number(range[1]),end=range[2]?Math.min(file.size-1,Number(range[2])):file.size-1;
 if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+file.size}});
 headers['Content-Range']='bytes '+start+'-'+end+'/'+file.size;
 headers['Content-Length']=String(end-start+1);
 return new Response(file.slice(start,end+1),{headers,status:206})
}
self.onfetch=e=>{
 const name=e.request.url.slice(self.registration.scope.length);
 if(e.request.url.startsWith(self.registration.scope)&&name.startsWith('preview-assets/')&&name!=='preview-assets/festival-stage.webp'){
  e.respondWith(original(e,name));return
 }
 if(!e.request.url.startsWith(self.registration.scope)||!/^media\/[\w.-]+$/.test(name)||name.endsWith('.bin'))return;
 e.respondWith((async()=>{
  const id=e.clientId+':'+name;
  if(!pending.has(id)){
   const p=decrypt(e.clientId,name);pending.set(id,p);
   p.then(()=>setTimeout(()=>pending.delete(id),25000),()=>pending.delete(id));
   if(pending.size>20)pending.delete(pending.keys().next().value)
  }
  const data=await pending.get(id);
  const type={mp4:'video/mp4',mp3:'audio/mpeg',webp:'image/webp',png:'image/png',jpeg:'image/jpeg',jpg:'image/jpeg',gif:'image/gif'}[name.split('.').pop().toLowerCase()];
  const headers={'Content-Type':type,'Cache-Control':'no-store','Accept-Ranges':'bytes'};
  const len=data.byteLength,range=/^bytes=(\d+)-(\d*)$/.exec(e.request.headers.get('Range')||'');
  if(!range)return new Response(data,{headers});
  const first=Number(range[1]),last=range[2]?Math.min(len-1,Number(range[2])):len-1;
  if(first>last)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+len}});
  headers['Content-Range']='bytes '+first+'-'+last+'/'+len;
  headers['Content-Length']=String(last-first+1);
  return new Response(data.slice(first,last+1),{headers,status:206});
 })().catch(()=>new Response(null,{status:403})))
};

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
self.onfetch=e=>{
 const name=e.request.url.slice(self.registration.scope.length);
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

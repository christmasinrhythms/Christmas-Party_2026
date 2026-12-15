(()=>{
const actions=['next','back','hint','answer','replay','pause','home','start','prev','reveal-and-play','reveal-toggle','cue-skip','stop-replay','next-round','correct','wrong'];
let current='',connection;
window.showStatus=v=>{current=v;if(connection?.open)connection.send({status:v})};
async function qr(box,link){
 if(!window.qrcode)await new Promise((ok,no)=>{const script=document.createElement('script');script.src="qr.js";script.onload=ok;script.onerror=no;document.head.append(script)});
 const q=qrcode(0,'M');q.addData(link);q.make();
 const im=new Image();im.alt='手機掃碼配對';im.src=q.createDataURL(5,20);im.style='display:block;margin:12px auto;width:min(210px,47vw,29vh);height:auto;image-rendering:pixelated';box.prepend(im)
}
function load(){return new Promise((ok,fail)=>{if(window.Peer)return ok();const js=document.createElement('script');js.src='peerjs.min.js';js.onload=ok;js.onerror=fail;document.head.append(js)})}
window.installRemote=(node,command,mode='stage')=>{
 node.innerHTML='<button class="connect">配對手機遙控 · Pair remote</button><div class="connection"></div>';
 const btn=node.querySelector('button'),box=node.querySelector('.connection');
 let peer,attempt=0;
 if(location.hostname==='127.0.0.1'&&location.port!=='8791'){
  const lan=document.createElement('button');lan.className='localPair';lan.textContent='同一 Wi-Fi 掃碼遙控';lan.style='margin:5px';node.prepend(lan);
  let token='';
  const api=async(method,k)=>{const res=await fetch('/pair/'+method,{method:'POST',headers:{'X-Festival':'desk','X-Pair':k||''}});if(!res.ok)throw Error();return res.text()};
  function reset(){token='';btn.hidden=false;lan.textContent='同一 Wi-Fi 掃碼遙控';box.replaceChildren()}
  lan.onclick=async()=>{
   if(token){api('stop',token).catch(()=>{});reset();return}
   lan.disabled=true;
   try{
    const link=await api('start')+'/'+mode,k=link.split('/').at(-2);
    token=k;btn.hidden=true;lan.disabled=false;lan.textContent='停止配對 · Disconnect';
    box.innerHTML='<small>只限可信任的 Wi-Fi。請用主持手機掃碼，再關閉選單。</small><input readonly aria-label="場內遙控連結">';
    box.querySelector('input').value=link;qr(box,link).catch(()=>{});
    while(token===k){const a=await api('poll',k);if(token===k&&actions.includes(a))command(a)}
   }catch{if(token||!btn.hidden){reset();box.textContent='請連接 Wi-Fi 並使用 Mac 或 Windows 啟動器。'}}
   finally{lan.disabled=false}
  };
  const observe=new MutationObserver(()=>{lan.disabled=false;lan.hidden=!!peer});
  observe.observe(box,{childList:true});
  window.addEventListener('pagehide',()=>{if(token)fetch('/pair/stop',{method:'POST',keepalive:true,headers:{'X-Festival':'desk','X-Pair':token}}).catch(()=>{})})
 }

 btn.onclick=async()=>{
  if(peer){attempt++;connection?.close();peer.destroy();peer=null;connection=null;box.textContent='';btn.textContent='配對手機遙控 · Pair remote';return}
  btn.disabled=true;box.textContent='建立連線中…';const id=++attempt;
  try{
   await load();
   const secret=crypto.randomUUID(),label='carol-'+crypto.randomUUID();
   peer=new Peer(label,{debug:0});
   btn.disabled=false;btn.textContent='停止配對 · Disconnect';
   peer.on('open',()=>{
    if(id!==attempt)return;
    const u=new URL(location.protocol==='https:'?'remote.html':'https://christmasinrhythms.github.io/Christmas-Party_2026/carol/remote.html',location.href);
    u.hash=[label,secret,mode].join('/');
    box.innerHTML='<p>只將此臨時連結傳給主持。請保持本頁開啟。</p><input aria-label="遙控連結" readonly><button>複製連結 · Copy link</button><small>等待手機連線</small>';
    const input=box.querySelector('input');input.value=u.href;qr(box,u.href).catch(()=>{});
    box.querySelector('button').onclick=async e=>{input.select();try{await navigator.clipboard.writeText(u.href);e.target.textContent='已複製'}catch{input.focus();input.select()}};
   });
   peer.on('connection',c=>{
    let allowed=false;
    c.on('data',data=>{
     if(id!==attempt)return;
     if(!allowed){
      if(data?.key!==secret||connection?.open){c.close();return}
      allowed=true;connection=c;c.send({status:current||'已配對'});box.querySelector('small').textContent='已配對 · Connected';return;
     }
     if(connection===c && actions.includes(data))command(data);
    });
    c.on('close',()=>{if(connection===c&&attempt===id){connection=null;box.querySelector('small').textContent='已斷線，請重新開啟遙控連結'}});
   });
   peer.on('error',()=>{if(attempt===id&&!connection?.open)box.textContent='未能連線，請檢查網絡或使用本機按鍵。'});
  }catch{btn.disabled=false;box.textContent='未能配對，請使用本機按鍵。'}
 };
};
if(document.getElementById('remote')){
 const [id,key,mode]=location.hash.slice(1).split('/'),message=document.getElementById('state');
 const actions=mode==='stage'?[['next','下一步 →'],['back','← 上一步'],['replay','重播'],['pause','暫停／繼續'],['hint','提示'],['answer','開估']]:[['start','開始／繼續'],['pause','暫停'],['prev','上一題'],['next','下一題'],['replay','重播'],['cue-skip','停止出題音訊'],['hint','提示'],['reveal-and-play','開估＋MV'],['reveal-toggle','播放／暫停 MV'],['next-round','下一回合']];
 actions.push(['correct','👏 答對'],['wrong','✕ 答錯']);
 const pad=document.getElementById('pad');const fail=()=>{message.textContent='連線中斷，請重新整理或再次配對。';pad.replaceChildren()};
 if(id==='lan'&&key){
  const send=async a=>{const res=await fetch('/cmd',{method:'POST',headers:{'X-Pair':key,'X-Action':a}});if(!res.ok)throw Error()};
  send('ping').then(()=>{
   message.textContent='已連接 · Wi-Fi';
   for(const [cmd,title] of actions){const b=document.createElement('button');b.textContent=title;b.onclick=async()=>{b.disabled=true;try{await send(cmd);message.textContent='已傳送 · '+title}catch{fail()}finally{b.disabled=false}};pad.append(b)}
  }).catch(fail);
  return
 }
 if(!key||!id?.startsWith('carol-'))return fail();
 setTimeout(()=>{if(!pad.children.length)message.textContent='未能直接連線。請改用啟動器的 Wi-Fi 掃碼遙控。'},14000);

 load().then(()=>{
  const peer=new Peer('phone-'+crypto.randomUUID());peer.on('error',fail);
  peer.on('open',()=>{const c=peer.connect(id,{reliable:true});c.on('open',()=>c.send({key}));c.on('error',fail);c.on('close',fail);
   c.on('data',d=>{if(!d?.status)return;message.textContent=d.status;
    if(pad.children.length)return;
    for(const [command,title] of actions){const b=document.createElement('button');b.textContent=title;b.onclick=()=>{if(c.open)c.send(command);else fail()};pad.append(b)}
   });
  });
 }).catch(fail);
}
})();

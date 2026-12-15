(()=>{
const connect=document.createElement('button');connect.innerHTML='<span class="ui-label"><span class="ui-zh">場務</span><span class="ui-en">Show</span></span>';connect.type='button';
document.querySelector('header nav').append(connect);
const d=document.createElement('dialog');d.id='remoteDialog';
d.innerHTML='<form method="dialog"><button style="float:right">×</button></form><h2>場務控制 · Show controls</h2><p><a href="start.html">簡易放映 · One-key show ↗</a></p><div id="deskPair"></div><p>請先在主持台按開始，啟用聲音。手機遙控需連接網絡。</p>';
document.body.append(d);
const style=document.createElement('style');style.textContent='#remoteDialog{width:min(490px,94vw);padding:24px;background:#fff9ed;color:#341a1a;border:1px solid #cd9964;border-radius:18px}#remoteDialog::backdrop{background:#1f0819aa}#remoteDialog p{line-height:1.6;margin:18px 0}#remoteDialog a{color:#881c26;font-weight:bold}#remoteDialog input{width:100%;margin:8px 0}#remoteDialog small{display:block;padding:10px 0}';document.head.append(style);
connect.onclick=()=>d.showModal();
window.installRemote(document.getElementById('deskPair'),action=>{const b=document.querySelector('.host-dock [data-action="'+action+'"],.desk-heading [data-action="'+action+'"]');if(b&&!b.disabled&&!b.hidden)b.click()},'desk');
})();

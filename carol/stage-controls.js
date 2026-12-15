(()=>{
const connect=document.createElement('button');connect.innerHTML='<span class="ui-label"><span class="ui-zh">場務</span><span class="ui-en">Show</span></span>';connect.type='button';
document.querySelector('header nav').append(connect);
const d=document.createElement('dialog');d.id='remoteDialog';
d.innerHTML='<form method="dialog"><button style="float:right">×</button></form><h2>場務控制 · Show controls</h2><p id="fileMode"></p><p><button id="switchFiles"></button></p><div id="deskPair"></div><p>請先在主持台按開始，啟用聲音。手機遙控需連接網絡。</p>';
document.body.append(d);
const style=document.createElement('style');style.textContent='#remoteDialog{width:min(490px,94vw);padding:24px;background:#fff9ed;color:#341a1a;border:1px solid #cd9964;border-radius:18px}#remoteDialog::backdrop{background:#1f0819aa}#remoteDialog p{line-height:1.6;margin:18px 0}#remoteDialog a{color:#881c26;font-weight:bold}#remoteDialog input{width:100%;margin:8px 0}#remoteDialog small{display:block;padding:10px 0}';document.head.append(style);
const originals=!!window.festivalOriginalFiles;
document.getElementById('fileMode').textContent=originals?'已連接完整原檔，可調整全曲及 MV 起止時間。':'現正使用網上片段。要調整全曲，請先儲存修改，再選擇離線包內的 site/preview-assets 資料夾。原檔只在此瀏覽器讀取，兩種模式分開儲存。';
const change=document.getElementById('switchFiles');
change.textContent=originals?'切換至網上片段 · Online clips':'連接完整原檔 · Full tracks';
change.onclick=()=>{
 if(!confirm('切換媒體會重開主持台，未儲存的修改及即場分數會消失。繼續？'))return;
 const u=new URL(location.href);u.searchParams.set('view','host');
 if(originals)u.searchParams.delete('originals');else u.searchParams.set('originals','1');
 location.assign(u);
};
connect.onclick=()=>d.showModal();
window.installRemote(document.getElementById('deskPair'),action=>{const b=document.querySelector('.host-dock [data-action="'+action+'"],.desk-heading [data-action="'+action+'"]');if(b&&!b.disabled&&!b.hidden)b.click()},'desk');
})();

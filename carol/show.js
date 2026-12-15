(async()=>{
'use strict';
const $=id=>document.getElementById(id), deck=$('deck'), cue=$('cue'), movie=$('movie'), tools=$('tools');
const bank=window.SONG_FESTIVAL_CURRENT, text=s=>String(s||'').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
let items=bank.questions, rounds=bank.finalRounds, r=0, n=0, phase=-1, messageId, generation=0, last=-1000, active, stopAt=0, begin=0;
try{
 const saved=await loadFestivalOrder();
 if(saved?.revision===bank.revision && saved.rounds?.length && saved.questions?.length){items=saved.questions;rounds=saved.rounds}
}catch{}
const lookup=new Map(items.map(q=>[q.id,q])),used=new Set(rounds.flatMap(x=>x.questions));
rounds=[...rounds,{title:'後備題',questions:items.filter(q=>q.roundPool==='reserve'&&!used.has(q.id)).map(q=>q.id)}].map(x=>({...x,rows:x.questions.map(id=>lookup.get(id)).filter(Boolean)})).filter(x=>x.rows.length);
if(!rounds.length){deck.textContent='請先在主持台確認出題次序。';return}
const question=()=>rounds[r].rows[n],hint=q=>q.hint||q.hintImage, hasCue=q=>q.audio&&q.cluePlayback!=='optional';
function note(s){clearTimeout(messageId);$('alert').textContent=s;if(s)messageId=setTimeout(()=>note(''),3000)}
function end(){generation++;active=null;cue.pause();movie.pause();movie.hidden=true;note('')}
function play(media,path,from,to){
 const g=++generation; active=media;begin=Number(from)||0;stopAt=Number(to)||Infinity;
 if(media.getAttribute('src')!==path)media.src=path;
 media.currentTime=begin;
 media.play().catch(e=>{if(g===generation&&e.name!=='AbortError')note('按 R 重播 · Retry playback')});
}
function replay(){
 const q=question();if(phase===2&&q.revealVideo){movie.hidden=false;play(movie,q.revealVideo,q.revealIn,q.revealOut)}
 else if((phase===0||phase===1)&&hasCue(q))play(cue,q.audio,q.start,Number(q.start||0)+Number(q.clip||0));
}
function boundary(){
 if(active===cue && (cue.ended || cue.currentTime>=stopAt)){cue.currentTime=begin;cue.play().catch(()=>note('按 R 重播'))}
 if(active===movie && movie.currentTime>=stopAt && !movie.paused)movie.pause();
}
for(const m of [cue,movie]){m.addEventListener('timeupdate',boundary);m.addEventListener('ended',boundary);m.addEventListener('error',()=>{if(active===m)note('媒體未能播放，按 R 重試')})}
setInterval(boundary,45);
const button=(cmd,title,css='')=>'<button class="'+css+'" data-cmd="'+cmd+'">'+title+'</button>';
function home(){
 deck.className='';
 deck.innerHTML='<section class="menu"><div class="kicker">Christmas in Rhythms</div><h1>聖誕估歌祭</h1><div class="pick">'+rounds.map((o,i)=>'<button data-cmd="round-'+i+'" aria-pressed="'+(r===i)+'">'+text(o.title)+'<small>'+o.rows.length+' 題</small></button>').join('')+'</div><div class="row">'+button('next','開始放映　→<small>Start show</small>','primary')+'</div><p>按 → 依次顯示題目、提示、開估　 ·　按 M 打開控制選單<br>← 上一步　 R 重播　 S 暫停　 F 全螢幕</p><div class="row"><a href="prototype.html?view=host">完整主持台 · Host desk ↗</a>'+button('tools','場務控制')+'</div></section>';
}
function fit(){
 const box=deck.querySelector('.scene'),h=box?.querySelector('h2');if(!h)return;
 let size=parseFloat(getComputedStyle(h).fontSize);
 while(size>16&&(box.scrollHeight>box.clientHeight+2||box.scrollWidth>box.clientWidth+2||h.scrollWidth>h.clientWidth+2||h.parentElement.scrollHeight>box.clientHeight+2))h.style.fontSize=--size+'px';
}
function draw(previous){
 const q=question(),o=rounds[r],cont=(previous===0&&phase===1||previous===1&&phase===0)&&active===cue;
 if(!cont)end();
 window.showStatus?.(o.title+' · '+(n+1)+' / '+o.rows.length+' · '+['準備','題目','提示','開估','回合結束'][phase+1]);
 if(phase===-1)return home();
 if(phase===3){
  deck.className='';
  deck.innerHTML='<section class="menu"><div class="kicker">'+text(o.title)+'</div><h1>本輪完結</h1><div class="row">'+button('home','返回首頁')+button('next',r+1<rounds.length?'進入'+text(rounds[r+1].title)+' →':'返回選單','primary')+'</div></section>';return;
 }
 const fmt={Music:'聽歌估歌名',Lyric:'接唱下一句',Emoji:'Emoji 估歌',Image:'睇圖估歌'};
 let title=[fmt[q.format]||'題目','提示','開估'][phase], body='',cls='';
 if(phase===0){
  const visual=q.emoji||q.image;
  body='<h2 class="'+(visual?'compact':'')+'">'+text(q.prompt)+'</h2>';
  if(q.image)body+='<img alt="題目" src="'+text(q.image)+'">';
  else if(q.emoji)body+='<div class="emoji '+(q.emoji.length>12?'long':'')+'">'+text(q.emoji).replace(/ +/g,'\n')+'</div>';
  else if(hasCue(q))body+='<div class="wave" aria-hidden="true">'+Array.from({length:31},(_,i)=>'<i style="--h:'+(18+80*Math.abs(Math.sin(i*13.29)*Math.sin(i*.3)))+'%;--delay:-'+i*.137+'s"></i>').join('')+'</div>';
 }else if(phase===1){
  if(q.hintImage&&q.hint)cls='duet';
  if(q.hintImage)body+='<img alt="提示" src="'+text(q.hintImage)+'">';
  if(q.hint)body+='<h2>'+text(q.hint)+'</h2>';
 }else{
  cls=q.revealVideo?'answer':'';
  let a=q.answer||q.song,artist=q.format==='Lyric'?'':q.artist;
  if(artist&&a.includes(artist)&&a.includes(q.song))a=q.song;
  body='<div><h2>'+text(a)+'</h2>'+(artist?'<p>'+text(artist)+'</p>':'')+'</div>';
  if(q.answerImage&&!q.revealVideo)body+='<img alt="答案" src="'+text(q.answerImage)+'">';
 }
 deck.className='playing';deck.innerHTML='<div class="badge">'+text(o.title)+'　 /　'+String(n+1).padStart(2,'0')+'　 ·　'+text(title)+'</div><section class="scene '+cls+'">'+body+'</section>';
 deck.querySelector('img')?.addEventListener('load',fit);
 fit();if(!cont)replay();
}
function fullscreen(){if(document.fullscreenElement)document.exitFullscreen();else document.documentElement.requestFullscreen?.().catch(()=>note('請用瀏覽器全螢幕模式'))}
function menu(){
 $('commands').innerHTML=button('back','← 上一步')+button('next','下一步 →','primary')+button('hint','提示')+button('answer','開估')+button('replay','重播')+button('pause','暫停／繼續')+button('full','全螢幕')+button('home','返回選單')+
 '<select aria-label="跳到題目" id="jump">'+rounds.map((o,i)=>'<optgroup label="'+text(o.title)+'">'+o.rows.map((q,j)=>'<option value="'+i+'-'+j+'" '+(r===i&&n===j?'selected':'')+'>'+text(o.title)+' · '+(j+1)+'</option>').join('')+'</optgroup>').join('')+'</select>'+button('jump','直接出題');
 tools.showModal();
}
function command(c){
 const prev=phase,q=question();
 if(c==='tools')return menu();
 if(c==='full')return fullscreen();
 if(c==='replay')return replay();
 if(c==='pause'){if(!active)return;if(active.paused){if(active.currentTime>=stopAt||active.ended)replay();else active.play().catch(()=>note('按 R 重播'))}else active.pause();deck.querySelector('.wave')?.classList.toggle('paused',active.paused);return}
 if(c==='home')phase=-1;
 else if(c.startsWith('round-')){r=+c.slice(6);n=0;phase=-1}
 else if(c==='jump'){[r,n]=$('jump').value.split('-').map(Number);phase=0;end()}
 else if(c==='hint'&&phase===0&&hint(q))phase=1;
 else if(c==='answer'&&(phase===0||phase===1))phase=2;
 else if(c==='next'){
  if(phase<0){n=0;phase=0;fullscreenStart()}
  else if(phase===0)phase=hint(q)?1:2;
  else if(phase===1)phase=2;
  else if(phase===2){if(n+1<rounds[r].rows.length){n++;phase=0}else phase=3}
  else if(r+1<rounds.length){r++;n=0;phase=-1}else{r=0;n=0;phase=-1}
 }else if(c==='back'){
  if(phase===0&&n>0){n--;phase=2}
  else if(phase===2&&!hint(q))phase=0;else phase=Math.max(-1,phase-1)
 }else return;
 draw(prev);
}
function fullscreenStart(){if(navigator.userActivation?.isActive&&!document.fullscreenElement)fullscreen()}
document.addEventListener('click',e=>{
 const b=e.target.closest('[data-cmd]');
 if(b){if(tools.open)tools.close();b.blur();command(b.dataset.cmd);return}
 if(deck.contains(e.target)&&phase>=0&&phase<=2&&performance.now()-last>280){last=performance.now();command('next')}
});
document.addEventListener('keydown',e=>{
 if(e.repeat||e.metaKey||e.altKey||e.ctrlKey||tools.open)return;
 const c={ArrowRight:'next',PageDown:'next',' ':'next',Enter:'next',ArrowLeft:'back',PageUp:'back',Backspace:'back',r:'replay',s:'pause',a:'answer',h:'hint',m:'tools',f:'full'}[e.key.length===1?e.key.toLowerCase():e.key];
 if(!c)return;if((e.key==='Enter'||e.key===' ')&&e.target.closest('button,a'))return;
 e.preventDefault();command(c)
});
window.addEventListener('resize',()=>{deck.querySelector('h2')?.style.removeProperty('font-size');fit()});
window.installRemote?.($('pair'),command);
draw();
})();

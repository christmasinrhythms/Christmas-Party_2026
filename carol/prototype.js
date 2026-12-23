/* Host desk and projection share public question state over BroadcastChannel. */
(() => {
'use strict';
const $=s=>document.querySelector(s), esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const bi=window.festivalLabel=(zh,en)=>`<span class="ui-label"><span class="ui-zh">${esc(zh)}</span> <span class="ui-en" lang="en">${esc(en)}</span></span>`;
const plain=window.festivalText=(zh,en)=>zh+' · '+en;
const questionCount=count=>bi(count+' 題',count===1?'1 question':count+' questions');
const params=new URLSearchParams(location.search);let view=params.get('view')||'host',variant=params.get('variant')||'A',editing=null,mediaEditor=null,deadline=null,toastTimer,playerConnection=false;
const labels={A:'A · 主持工作桌',B:'B · 導覽側欄',C:'C · 專注單欄'};if(!labels[variant])variant='A';if(!['host','library','plan','player'].includes(view))view='library';
const live=typeof window.createLiveDesk==='function';
if(live) view=params.get('view')==='player'?'player':'host';
const rules=window.festivalRules;
const sounds={correct:new Audio('correct.wav?v=hall2'),wrong:new Audio('wrong.wav?v=hall2')};
function effect(key){
  for(const f of Object.values(sounds)) f.pause();
  const f=sounds[key];f.currentTime=0;f.volume=1;
  f.play().catch(()=>toast('請按聲效鍵重試'));
}
let introToken=0;
async function launchRound(){
  const run=roundRun(), token=++introToken;
  hideScores();
  session.phase='intro';
  for(const part of ['Round '+(planner.rounds().findIndex(x=>x.id===session.roundId)+1),3,2,1]){
    session.count=part;render();emit();
    await new Promise(resolve=>setTimeout(resolve,1000));
    if(token!==introToken||session.phase!=='intro'||roundRun()!==run)return;
  }
  run.started=true;session.phase='ready';return startQuestion();
}
const currentBank=window.SONG_FESTIVAL_CURRENT;
const MIN_MUSIC_CLIP_SECONDS=30;
const isMusicQuestion=item=>item?.format==='Music';
const hasLiveClue=item=>Boolean(item?.audio&&item.cluePlayback!=='optional');
function minimumClueLength(item){
  if(!isMusicQuestion(item)) return .1;
  const range=item.finalClueRange;
  if(range&&item.audio===range.audio&&Math.abs(item.start-range.start)<.01&&Math.abs(item.clip-range.length)<.01) return range.length;
  return MIN_MUSIC_CLIP_SECONDS;
}
const clueLength=item=>Math.max(minimumClueLength(item),mediaPosition(item?.clip)||15);
let questions=[
{id:'demo-a',song:'原創示範旋律',artist:'本機示範音檔',category:'示範 genre A',format:'音訊線索示範',prompt:'聽聽這段旋律，這裡會顯示你輸入的問題。',answer:'原創示範旋律',aliases:'示範旋律',hint:'此題用來試播音訊；不是大會正式題目。',audio:'preview-assets/demo.wav',audioName:'demo.wav',start:0,clip:8,note:'可在題庫修改歌名、問題、答案與音檔。'},
{id:'demo-b',song:'示範歌曲 B',artist:'由你輸入',category:'示範 genre A',format:'文字線索示範',prompt:'這裡可輸入歌詞缺字、歌名問題、圖片描述或其他自訂線索。',answer:'由大會選定的答案',aliases:'可接受答案另名',hint:'提示亦可完全自訂。',audio:'',audioName:'',start:0,clip:15,note:'文字題不會強制播放音訊。'},
{id:'demo-c',song:'示範歌曲 C',artist:'由你輸入',category:'示範 genre B',format:'自訂呈現方式',prompt:'在此預覽不同題型的呈現；不代表已決定任何遊戲分類。',answer:'示範答案 C',aliases:'',hint:'',audio:'',audioName:'',start:0,clip:15,note:'可改成任何大會最終選定的玩法。'}];
if(window.SONG_FESTIVAL_BANK?.questions?.length)questions=window.SONG_FESTIVAL_BANK.questions.map(x=>({...x}));
if(currentBank?.questions?.length){
  const oldAssets=new Map(questions.map(item=>[item.id,item]));
  questions=currentBank.questions.map(item=>({...oldAssets.get(item.id),...item}));
}
const newTeams=()=>Array.from({length:12},(_,i)=>({name:`第 ${i+1} 隊`,genre:'',score:0}));
let session={roundId:'',finalists:[],winners:[],finalScores:{},index:0,phase:'ready',
  remaining:rules.QUESTION_SECONDS,duration:rules.QUESTION_SECONDS,showHint:false,hintDue:false,
  locked:false,scoresPublic:false,teams:newTeams(),delta:1,history:[],submissions:[],decider:null};
const roundRuns=new Map();
let cueToken=0;
let snapshot=null;const audio=new Audio();audio.id='hostAudio';audio.hidden=true;document.body.append(audio);audio.preload='metadata';
const revealVideo=document.createElement('video');
revealVideo.id='hostRevealVideo';
revealVideo.hidden=true;
revealVideo.playsInline=true;
revealVideo.preload='metadata';
document.body.append(revealVideo);
let revealTransport=null;
let revealCompleted=false;
let clueSegment=null;
const channelName=[live?'song-festival-live':'song-festival-mv',currentBank?.revision,params.has('review')?'review':''].filter(Boolean).join(':');
const channel='BroadcastChannel'in window?new BroadcastChannel(channelName):null;
const planner = createFestivalPlanner({
  questions:()=>questions,
  drawFields:()=>bankFilterFields.filter(([key])=>['format','category','songLanguages'].includes(key)),
  fieldValues:bankFieldValues, optionLabel:bankOptionLabel,
  esc, render, toast,
  editQuestion:openPlanQuestion,
  confirmOrder() {
    selectInitialRound();
    resetQuestion();
    navigate('host');
    toast(plain('出題次序已確認，主持台已載入。','Order confirmed. Host desk ready.'));
  }
});
function currentRound(){return planner.rounds().find(round=>round.id===session.roundId);}
function nextRound(){
  const rounds=planner.rounds(), current=rounds.findIndex(round=>round.id===session.roundId);
  return current<0?null:rounds.slice(current+1).find(round=>planner.queue(round.id).length)||null;
}
function roundRun() {
  if(!roundRuns.has(session.roundId)){
    roundRuns.set(session.roundId,{deadline:null,remaining:rules.roundSeconds(planner.rounds().findIndex(r=>r.id===session.roundId)),deciderUsed:false});
  }
  return roundRuns.get(session.roundId);
}
function roundRemaining() {
  const run=roundRun();
  return run.deadline===null?run.remaining:Math.max(0,(run.deadline-Date.now())/1000);
}
function stopRound(){
  const run=roundRun();
  run.remaining=roundRemaining();
  run.deadline=null;
}
function formatClock(seconds){
  const whole=Math.ceil(seconds);
  return `${Math.floor(whole/60)}:${String(whole%60).padStart(2,'0')}`;
}
function advancing(){return isFinal()?session.winners:session.finalists;}
function advancingTarget(){return isFinal()?3:6;}
function beginRound(){
  const run=roundRun();
  if(!currentRound()||session.phase==='finished'||run.deadline!==null||run.remaining<=0) return;
  run.deadline=Date.now()+run.remaining*1000;
}
function canDecide(){
  return !!currentRound()&&roundRemaining()===0&&!roundRun().deciderUsed&&
    advancing().length<advancingTarget()&&['ready','revealed'].includes(session.phase)&&
    questions.some(item=>item.roundPool==='reserve');
}
function beginDecider(){
  if(!canDecide()) return;
  const used=new Set([...planner.rounds().flatMap(round=>round.questions), ...[...roundRuns.values()].map(run=>run.deciderId)]);
  const candidates=questions.filter(item=>item.roundPool==='reserve'&&!used.has(String(item.id))&&rules.isPlayable(item));
  if(!candidates.length) return toast(plain('沒有未用的後備題。','No unused reserve questions.'));
  const item=rules.randomOrder(candidates)[0];
  const run=roundRun();
  run.deciderUsed=true;
  run.deciderId=String(item.id);
  session.decider=questions.indexOf(item);
  session.index=session.decider;
  resetQuestion();
}

function isFinal(){return currentRound()?.kind==='final';}
function queueIndices(){return planner.queue(session.roundId);}
function indices(){
  return session.decider===null?queueIndices():[...queueIndices(),session.decider];
}
function selectInitialRound(){
  const rounds=planner.rounds();
  session.roundId=(rounds.find(round=>planner.queue(round.id).length)||rounds[0])?.id||'';
  session.decider=null;
  session.index=indices()[0]??-1;
}
function enterRound(id){
  if(!planner.rounds().some(round=>round.id===id)||session.phase==='finished') return;
  stopRound();
  $('#roundNotice')?.remove();
  session.roundId=id;
  const run=roundRun();
  const decider=questions.findIndex(item=>String(item.id)===run.deciderId);
  session.decider=decider<0?null:decider;
  session.index=indices()[0]??-1;
  resetQuestion(run.closed?'round-ended':'ready');
}
function playingTeams(){
  if(live) return desk.teams();
  const round=currentRound();
  if(!round) return [];
  return session.teams.map((team,index)=>({...team,i:index,score:isFinal()?(session.finalScores[index]||0):team.score}))
    .filter(team=>isFinal()?session.finalists.includes(team.i):!round.genre||!team.genre||team.genre===round.genre);
}
const q=()=>questions[session.index];const active=()=>view==='player'&&snapshot?snapshot:publicState();
function revealCredits(item){
  const answer=item?.answer||'';
  const artist=item?.format==='Lyric'?'':item?.artist||'';
  if(!artist||!item?.song) return {answer,artist};
  const signature=value=>value.normalize('NFKC').toLowerCase().replace(/[\p{P}\s]/gu,'');
  const parts=answer.split(/\s+[–—-]\s+|\s*｜\s*/);
  if(parts.length===2){
    const title=parts.findIndex(part=>signature(part)===signature(item.song));
    if(title>=0){
      const writtenCredit=signature(parts[1-title]);
      const separateCredit=signature(artist);
      if(writtenCredit&&separateCredit&&(writtenCredit.includes(separateCredit)||separateCredit.includes(writtenCredit))){
        return {answer:parts[title],artist};
      }
    }
  }
  return {answer,artist};
}
function publicState(){
  const item=q();
  const started=!['intro','ready','round-ended','finished'].includes(session.phase);
  const revealed=session.phase==='revealed';
  const round=currentRound();
  return {
    roundPosition:round?planner.rounds().indexOf(round)+1:0,roundTitle:round?.title||'',
    genre:round?.genre||'',

    index:Math.max(0,indices().indexOf(session.index)),total:indices().length,
    phase:session.phase,count:session.count,remaining:Math.ceil(session.remaining),duration:session.duration,
    isDecider:session.decider===session.index, hintsAvailable:!!(item?.hint||item?.hintImage), hintDue:session.hintDue,
    prompt:started?item?.prompt||'':'',category:item?.category||'未分類',
    format:(item?.format||'自訂呈現').replace('（待上載片段）',''),
    image:started?item?.image||'':'',emoji:started?item?.emoji||'':'',
    hint:started&&session.showHint&&!revealed?item?.hint||'':'',
    hintImage:started&&session.showHint&&!revealed?item?.hintImage||'':'',
    ...(revealed?revealCredits(item):{answer:'',artist:''}),answerImage:revealed?item?.answerImage||'':'',
    reveal:revealed?revealTransport:null,
    locked:session.locked,scoresPublic:session.scoresPublic&&['round-ended','finished'].includes(session.phase),
    teams:session.scoresPublic?playingTeams().map(t=>({...t})):[],status:'same-browser-preview'
  };
}
// Keep score updates separate from the question and its playing video.
let scoreOpen=false;
function scoreButton(){
  return `<button data-action="score-overlay" aria-pressed="${scoreOpen}"><kbd>Z</kbd> <span>${scoreOpen?'收起分數':'顯示分數'}</span></button>`;
}
function syncScores(){
  const teams=scoreOpen?playingTeams().map(({name,score})=>({name,score})):[];
  if(!teams.length)scoreOpen=false;
  const button=$('[data-action="score-overlay"]');
  if(button){
    button.setAttribute('aria-pressed',String(scoreOpen));
    button.querySelector('span').textContent=scoreOpen?'收起分數':'顯示分數';
  }
  channel?.postMessage({type:'score-overlay',title:currentRound()?.title,teams});
}
function hideScores(){
  if(scoreOpen){scoreOpen=false;syncScores();}
}
function toggleScores(){
  if(view!=='host'||$('dialog[open]'))return;
  if(session.scoresPublic)return $('[data-action="scoreboard"]')?.click();
  if(!scoreOpen&&!playingTeams().length)return toast('本輪未有參賽隊伍');
  scoreOpen=!scoreOpen;
  syncScores();
}
function displayScores({teams,title}){
  let overlay=$('#stageScores');
  if(!teams?.length){overlay?.remove();return;}
  if(!overlay){
    overlay=document.createElement('aside');
    overlay.id='stageScores';
    overlay.setAttribute('aria-label','本輪分數');
    document.body.append(overlay);
  }
  const sorted=[...teams].sort((a,b)=>b.score-a.score);
  overlay.innerHTML=`<section><header>${esc(title)}<b>本輪分數</b></header>
    <ol>${sorted.map((t,i)=>`<li><small>${sorted.findIndex(x=>x.score===t.score)+1}</small><span>${esc(t.name)}</span><strong>${esc(t.score)}</strong></li>`).join('')}</ol></section>`;
}
document.addEventListener('keydown',e=>{
  if((e.code!=='KeyZ'&&e.key.toLowerCase()!=='z')||e.repeat||e.isComposing||e.ctrlKey||e.metaKey||e.altKey||
    !['host','player'].includes(view)||e.target.closest('input,textarea,select,[contenteditable="true"],dialog'))return;
  e.preventDefault();
  if(view==='host')toggleScores();
  else channel?.postMessage({type:'toggle-scores'});
});
function emit(){if(view==='host'){if(scoreOpen)syncScores();const s=publicState();window.showStatus?.(s.roundTitle+' · '+(s.index+1)+' / '+s.total+' · '+({ready:'準備',cue:'播放中',playing:'作答',revealed:'開估','round-ended':'本輪完結',paused:'暫停',ended:'時間到'}[s.phase]||s.phase));}if(view!=='player')channel?.postMessage({type:'state',state:publicState()});}
function displayClock(remaining){
  const clock=$('#clock');
  if(!clock) return;
  clock.innerHTML=clockDigits(Math.ceil(remaining));
  clock.classList.toggle('urgent',remaining<=5);
}
channel?.addEventListener('message',({data})=>{
  if(data.type==='request'&&view==='host'){emit();if(!scoreOpen)syncScores();}
  if(data.type==='toggle-scores'&&view==='host')toggleScores();
  if(data.type==='score-overlay'&&view==='player')displayScores(data);
  if(data.type==='clock'&&view==='player'&&snapshot?.phase==='playing'){
    snapshot.remaining=data.remaining;
    displayClock(data.remaining);
  }
  if(data.type==='state'&&view==='player'){
    snapshot=data.state;
    playerConnection=true;
    render();
  }
  if(data.type==='answer'&&view!=='player'&&!session.locked&&session.phase==='playing'){
    session.submissions.push({...data.answer,index:session.index});
    if(view==='host')renderSubmissions();
    toast(plain('收到玩家預覽答案','Test answer received.'));
  }
});
function toast(s){clearTimeout(toastTimer);const el=$('#toast');el.classList.remove('show');const inline=$('#planFeedback');if(inline){inline.textContent=s;toastTimer=setTimeout(()=>inline.textContent='',4500);return}el.textContent=s;el.classList.add('show');toastTimer=setTimeout(()=>el.classList.remove('show'),3200)}
function url(v){const u=new URL(location.href);u.searchParams.set('view',v);u.searchParams.set('variant',variant);return u}
function navigate(v){if(view!==v){hideScores();$('#stageScores')?.remove();$('#roundNotice')?.remove();}if(session.phase==='intro'&&v!=='host')resetQuestion();if(view==='plan'&&v!=='plan')planner.cancelDraw();if(view!==v)window.scrollTo(0,0);if(view==='library'&&v!=='library')stopAudio();if(v==='library'||v==='plan'){pauseQuestion();stopRound();revealVideo.pause();}if(view!=='player')emit();view=v;history.replaceState({},'',url(v));if(v==='player'){snapshot=null;channel?.postMessage({type:'request'})}render()}
function intro(title,caption,description,actions='') {
  return `<section class="intro"><div><h1>${bi(title,caption)}</h1><p class="subtle ui-copy">${description}</p></div><div class="actions">${actions}</div></section>`;
}
function field(id,zh,en,value='',type='text',extra='') {
  return `<label for="${id}">${bi(zh,en)}<input id="${id}" name="${id}" type="${type}" value="${esc(value)}" ${extra}></label>`;
}
function savedRevealLabel(item) {
  const timestamp=seconds=>{
    const tenths=Math.round(mediaPosition(seconds)*10);
    return `${Math.floor(tenths/600)}:${String(Math.floor(tenths/10)%60).padStart(2,'0')}.${tenths%10}`;
  };
  const range=item.revealOut==null?timestamp(item.revealIn):`${timestamp(item.revealIn)} – ${timestamp(item.revealOut)}`;
  return bi(`已套用 ${range}`,`Current range ${range}`);
}
let bankQuery='';
const editedTimeFormat=new Intl.DateTimeFormat('sv-SE',{
  timeZone:'Asia/Hong_Kong',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',
});
function questionEditedLabel(editedAt) {
  if(!editedAt) return '';
  const time=new Date(editedAt);
  if(Number.isNaN(time.valueOf())) return '';
  const dateTime=editedTimeFormat.format(time).replace(' ',' - ');
  return `<time class="question-edited" datetime="${esc(time.toISOString())}">${bi('修改時間','Edited')} ${esc(dateTime)}</time>`;
}
const questionRowIcons={
  edit:'<path d="M12 20h8M4 20l4-.8L20 7l-3-3L5 16zM15 6l3 3"/>',
  copy:'<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  delete:'<path d="M4 7h16M9 7V5h6v2m3 0-.7 12a1 1 0 0 1-1 1H7.7a1 1 0 0 1-1-1L6 7m4 4v5m4-5v5"/>',
};
const questionTypeLabels={
  Music:['聽歌估歌','Guess the song'],Lyric:['接唱下一句','Next lyric'],Emoji:['Emoji 估歌','Emoji clue'],
  Image:['睇圖估歌','Image clue'],Word:['文字題','Word clue'],Trivia:['音樂問答','Trivia'],
};
const questionBankTypeLabels={
  Music:'Music 聽歌',Lyric:'Lyrics 歌詞',Emoji:'Emoji',Image:'Image 圖片',Word:'Text 文字',Trivia:'Trivia 問答',
};
const songLanguageLabels={
  yue:['粵語','Cantonese'],cmn:['國語','Mandarin'],en:['英語','English'],ja:['日語','Japanese'],
  ko:['韓語','Korean'],th:['泰語','Thai'],es:['西班牙語','Spanish'],
  instrumental:['純音樂','Instrumental'],other:['其他語言','Other'],
};
const bankFilterFields=[
  ['artist','歌手','Artist','未填歌手'],
  ['category','曲風','Genre','未分類'],
  ['format','題型','Type','Word'],
  ['difficulty','難度','Difficulty','Medium'],
  ['songLanguages','歌曲語言','Song language','und'],
];
const bankFilters={};
const bankCollator=new Intl.Collator(['zh-HK','en'],{numeric:true});
function bankFieldValues(item,key,fallback) {
  if(key==='songLanguages') return Array.isArray(item.songLanguages)&&item.songLanguages.length?item.songLanguages:[fallback];
  return [item[key]||fallback];
}
function bankOptionLabel(key,value) {
  if(key==='format'&&Object.hasOwn(questionBankTypeLabels,value)) return questionBankTypeLabels[value];
  if(key==='songLanguages'){
    if(value==='und') return plain('未設定','Unspecified');
    if(Object.hasOwn(songLanguageLabels,value)) return plain(...songLanguageLabels[value]);
  }
  return value;
}
function bankFilterMarkup() {
  return `<div class="bank-filters" role="group" aria-label="題目篩選 · Filter questions">
    ${bankFilterFields.map(([key,zh,en,fallback])=>{
      const values=[...new Set(questions.flatMap(item=>bankFieldValues(item,key,fallback)))];
      const options=values.map(value=>({value,label:bankOptionLabel(key,value)})).sort((a,b)=>bankCollator.compare(a.label,b.label));
      return `<label>${bi(zh,en)}<select data-bank-filter="${key}" aria-controls="questionList">
        <option value="">全部 · All</option>
        ${options.map(({value,label})=>`<option value="${esc(value)}" ${bankFilters[key]===value?'selected':''}>${esc(label)}</option>`).join('')}
      </select></label>`;
    }).join('')}
  </div>`;
}
function songLanguageField(id,zh,en,selected='') {
  const choices={...songLanguageLabels};
  if(id==='secondSongLanguage') delete choices.instrumental;
  if(selected&&!Object.hasOwn(choices,selected)) choices[selected]=[selected,selected];
  return `<label for="${id}">${bi(zh,en)}<select id="${id}">
    <option value="">未設定 · Unspecified</option>
    ${Object.entries(choices).map(([value,names])=>`<option value="${esc(value)}" ${selected===value?'selected':''}>${esc(plain(...names))}</option>`).join('')}
  </select></label>`;
}
function questionRowButton(action,entry,title,zh,en) {
  const accessible=plain(`${zh} ${title}`,`${en} ${title}`);
  return `<button type="button" data-${action}="${esc(entry.id)}" aria-label="${esc(accessible)}"
    title="${esc(plain(zh,en))}" ${action==='edit'&&entry.id===editing?'aria-current="true"':''}>
    <svg aria-hidden="true" focusable="false" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${questionRowIcons[action]}</svg>
  </button>`;
}
function library() {
  const item=questions.find(question=>question.id===editing)||{};
  const questionRows=questions.map((entry,index)=>{
    const title=entry.song||entry.answer;
    const type=entry.format||'Word';
    const typeLabels=Object.hasOwn(questionTypeLabels,type)?questionTypeLabels[type]:[];
    const knownType=Object.hasOwn(questionBankTypeLabels,type);
    const bankType=knownType?questionBankTypeLabels[type]:type;
    const customHue=knownType?'':`style="--custom-type-hue:${Array.from(type).reduce((hue,character)=>(hue*31+character.codePointAt(0))%360,0)}"`;
    const languages=bankFieldValues(entry,'songLanguages',null).filter(Boolean)
      .map(value=>Object.hasOwn(songLanguageLabels,value)?songLanguageLabels[value]:[value]);
    const searchable=[title,entry.artist,entry.category,type,bankType,...typeLabels,...languages.flat(),entry.difficulty,entry.prompt].join(' ').normalize('NFKC').toLowerCase();
    return `<article class="sample-row${entry.id===editing?' active':''}" data-bank-id="${esc(entry.id)}" data-bank-find="${esc(searchable)}">
      <span class="number">${String(index+1).padStart(2,'0')}</span>
      <div class="question-title">
        <h3>${esc(title)}</h3>${entry.artist?`<span class="question-artist">${esc(entry.artist)}</span>`:''}
      </div>
      <div class="row-buttons">
        ${questionRowButton('edit',entry,title,'編輯','Edit')}
        ${questionRowButton('copy',entry,title,'複製','Copy')}
        ${questionRowButton('delete',entry,title,'刪除','Delete')}
      </div>
      <div class="sample-content">
        <span class="question-type-badge" data-type="${esc(type.toLowerCase())}" ${customHue}>${esc(bankType)}</span>
        <p class="question-meta">${esc(entry.category||'未分類')} <span aria-hidden="true">·</span> ${esc(entry.difficulty||'Medium')}${languages.length?` <span aria-hidden="true">·</span> ${esc(languages.map(([zh])=>zh).join('＋'))}`:''}</p>
        ${questionEditedLabel(entry.editedAt)}
      </div>
    </article>`;
  }).join('');
  return intro('題庫','Question bank',bi('搜尋或編輯題目，再到編排頁設定出題順序。','Find or edit questions, then set the running order.'),`
    <button data-action="import">${bi('匯入題庫','Import bank')}</button>
    <button data-action="export">${bi('匯出備份','Export backup')}</button>
    <button class="primary" data-action="plan">${bi('前往編排','Set running order')} →</button>
    <input hidden id="importFile" type="file" accept=".json">`)+`
    <div class="library-layout">
      <section class="panel bank-questions">
        <div class="panel-heading"><h2>${bi('題目清單','Questions')}</h2><span class="badge" id="bankCount" role="status">${questionCount(questions.length)}</span></div>
        ${questions.length?`<label class="bank-search" for="bankSearch">${bi('搜尋題目','Search questions')}<input id="bankSearch" type="search" placeholder="歌名或關鍵字" value="${esc(bankQuery)}" aria-controls="questionList"></label>${bankFilterMarkup()}`:''}
        <div id="questionList" tabindex="0" role="region" aria-label="題目清單 · Questions">${questionRows||`<p class="empty ui-copy">${bi('在編輯區加入第一道題目。','Add your first question in the editor.')}</p>`}
        <div id="bankNoMatches" class="empty ui-copy" hidden><p>${bi('找不到符合條件的題目。','No matching questions.')}</p><button type="button" id="clearBankFilters">${bi('清除搜尋和篩選','Clear search and filters')}</button></div></div>
        <p class="footnote ui-copy">${bi('在編排頁按「確認出題」以更新主持台題序。','Confirm the order to update the host queue.')}</p>
      </section>
      ${questionEditor(item)}
    </div>`;
}
function questionEditor(item,inPlan=false) {
  const editing=Boolean(item.id);
  const save=editing?bi('儲存修改','Save changes'):bi('加入題庫','Add question');
  const cancel=inPlan?'data-close-question-editor':'data-action="cancel-edit"';
  return `<section class="panel bank-editor">
        <div class="panel-heading">
          <h2 id="questionEditorHeading">${editing?bi('編輯題目','Edit question'):bi('新增題目','New question')}</h2>
          ${editing?'<a class="reveal-editor-jump" href="#revealEditor">'+bi('調校開估 MV','Set reveal playback')+' ↓</a>':''}
          <button type="submit" form="questionForm" class="primary">${save}</button>
          ${inPlan?`<button type="button" data-close-question-editor aria-label="${esc(plain('關閉題目編輯','Close question editor'))}">×</button><p class="plan-question-feedback" role="status" hidden></p>`:''}
        </div>
        <form id="questionForm">
          <h3 class="library-section-title">${bi('歌曲資料','Song details')}</h3>
          <div class="grid2">
            ${field('song','歌曲名稱','Song title',item.song||'')}
            ${field('artist','歌手／來源','Artist / source',item.artist||'')}
            ${songLanguageField('songLanguage','歌曲語言','Song language',item.songLanguages?.[0])}
            ${songLanguageField('secondSongLanguage','第二語言（可選）','Additional language',item.songLanguages?.[1])}
            ${field('category','曲風','Genre',item.category||'分類待定')}
            <label for="format">${bi('題型','Question type')}<select id="format" name="format">
              ${[...new Set(['Music','Lyric','Emoji','Image','Trivia','Word',item.format].filter(Boolean))].map(type=>
                `<option value="${esc(type)}" ${type===(item.format||'Music')?'selected':''}>${esc(type)}</option>`).join('')}
            </select></label>
            <label for="difficulty">${bi('難度','Difficulty')}<select id="difficulty" name="difficulty">
              ${[['Easy','容易'],['Medium','中等'],['Hard','困難']].map(([level,zh])=>
                `<option value="${level}" ${level===(item.difficulty||'Medium')?'selected':''}>${zh} · ${level}</option>`).join('')}
            </select></label>
          </div>
          <h3 class="library-section-title">${bi('題目與答案','Question and answer')}</h3>
          <div class="grid2">
            ${field('answer','正確答案','Correct answer',item.answer||'','text','required')}
            ${field('aliases','可接受別名','Accepted aliases',item.aliases||'')}
          </div>
          <label for="prompt">${bi('題目文字','Question text')}
            <textarea id="prompt" aria-describedby="question-media-help">${esc(item.prompt||'')}</textarea>
            <span id="question-media-help">${bi('可輸入文字、上載圖片，或同時使用。','Add text, an image, or both.')}</span>
          </label>
          ${field('emoji','Emoji 線索（適用於 Emoji 題型）','Emoji clue (Emoji questions)',item.emoji||'')}
          ${festivalImageField('image','題目圖片','Question image')}
          <h3 class="library-section-title">${bi('提示','Hint')}</h3>
          ${field('hint','提示文字','Hint text',item.hint||'')}
          ${festivalImageField('hintImage','提示圖片','Hint image')}
          <div class="audio-fields">
            <label for="audioFile">${bi('出題音訊','Clue audio')}<input id="audioFile" type="file" accept=".mp3,.wav,.m4a,.aac,.ogg,.flac"></label>
            <p id="musicClipHelp" class="media-meta" ${!item.format||isMusicQuestion(item)?'':'hidden'}>${minimumClueLength(item)<MIN_MUSIC_CLIP_SECONDS&&isMusicQuestion(item)?
              bi(`正式題序選段為 ${item.clip} 秒。重新選段時最少 30 秒。`,`The confirmed cue is ${item.clip} seconds. Select at least 30 seconds for a new cue.`):
              bi('請選用歌曲原聲，播放範圍最少 30 秒。','Use the original recording and select at least 30 seconds.')}</p>
            ${item.cluePlayback==='optional'?`<p class="media-meta">${bi('備用原聲可在這裡試播。圖片或 Emoji 題會直接開始作答。','Preview the optional recording here. Image and Emoji questions start with the answer timer.')}</p>`:''}
            <div class="media-meta" id="mediaMeta"></div>
            ${festivalTimeline('audio')}
          </div>
          <div class="audio-fields reveal-editor" id="revealEditor">
            <label for="revealFile">${bi('開估 MV（可選）','Reveal MV (optional)')}
              <input id="revealFile" type="file" accept="video/mp4,video/webm,.mp4,.webm">
            </label>
            <div class="youtube-source">
              ${field('youtubeUrl','或貼上 YouTube 連結','Or paste a YouTube link',item.revealSourceUrl||'','text','inputmode="url" placeholder="https://youtu.be/…"')}
              <button type="button" id="downloadReveal">${bi('下載影片','Download video')}</button>
            </div>
            <div id="onlineRevealStartField" ${item.revealVideo?'hidden':''}>${field('onlineRevealStart','網上影片開估起點（秒）','Online reveal start (sec)',item.revealIn??item.revealStartOriginal??0,'number','min="0" step="any"')}</div>
            <div class="media-meta" id="revealMeta" role="status"></div>
            ${editing&&item.revealVideo?`<div class="reveal-position" data-reveal-position><span id="savedRevealPosition" role="status">${savedRevealLabel(item)}</span><button type="button" id="saveRevealPosition">${bi('儲存播放位置','Save playback range')}</button></div>`:''}
            ${festivalTimeline('reveal')}
          </div>
          <h3 class="library-section-title">${bi('開估輔助圖片','Reveal answer image')}</h3>
          ${festivalImageField('answerImage','答案圖片','Answer image')}
          <label for="note" style="margin-top:18px">${bi('主持備註（僅主持可見）','Private host notes')}
            <textarea id="note">${esc(item.note||'')}</textarea>
          </label>
          <div class="actions"><button type="submit" class="primary">${save}</button>${editing?`<button type="button" ${cancel}>${bi('取消編輯','Cancel')}</button>`:''}</div>
        </form>
      </section>`;
}
function openPlanQuestion(id) {
  const item=questions.find(question=>String(question.id)===id);
  if(!item) return;
  const dialog=document.createElement('dialog');
  dialog.className='plan-question-dialog';
  dialog.setAttribute('aria-labelledby','questionEditorHeading');
  dialog.innerHTML=questionEditor(item,true);
  document.body.append(dialog);
  const form=dialog.querySelector('#questionForm');
  let saved=false;
  const announce=message=>{
    const status=dialog.querySelector('.plan-question-feedback');
    status.textContent=message;
    status.hidden=false;
  };
  const editor=bindQuestionForm(form,item,()=>{
    saved=true;
    dialog.close();
  },announce);
  for(const button of dialog.querySelectorAll('[data-close-question-editor]')){
    button.onclick=()=>{if(!editor.saving) dialog.close();};
  }
  dialog.addEventListener('cancel',event=>{if(editor.saving) event.preventDefault();});
  dialog.addEventListener('close',()=>{
    editor.pause();
    dialog.remove();
    if(saved){
      planner.refresh();
      toast(plain('題目已儲存。','Question saved.'));
    }
    const trigger=[...document.querySelectorAll('[data-plan-question]')].find(button=>button.dataset.planQuestion===id&&!button.closest('[hidden]'));
    (trigger||document.querySelector('#planSearch'))?.focus({preventScroll:true});
  },{once:true});
  dialog.showModal();
  form.querySelector('#song').focus({preventScroll:true});
}
const phases={
  ready:['等待開始','Ready'],
  cue:['正在播放題目','Playing the clue'],
  'cue-paused':['題目音訊已暫停','Clue paused'],
  playing:['作答進行中','Answer now'],
  paused:['主持已暫停','Paused'],
  revealed:['答案已公開','Answer revealed'],
  ended:['時間到 · 等待主持開估','Time’s up · waiting for reveal']
};
const canShowHint=()=>['cue','cue-paused','playing','paused','ended'].includes(session.phase);
function questionMarkup(state){
  const prompt=String(state.prompt||'').split(/\n+/).map(line=>line.trim()).filter(Boolean).join('\n');
  const short=prompt.length<=24;
  const format=String(state.format).toLowerCase();
  if(format==='emoji'){
    const emojiPrefix=/^([\s\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\uFE0F\u200D+=×＋➡-]+)([\s\S]*)$/u;
    const split=state.emoji?[null,state.emoji,prompt]:prompt.match(emojiPrefix);
    if(split&&/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(split[1])){
      const symbols=split[1].trim();
      const count=[...new Intl.Segmenter('zh-Hant',{granularity:'grapheme'}).segment(symbols)].filter(({segment})=>segment.trim()).length;
      return `<div class="emoji-clue" data-emoji-count="${count>8?'many':count>5?'some':'few'}">${esc(symbols)}</div>${split[2].trim()?`<p class="clue emoji-caption">${esc(split[2].trim())}</p>`:''}`;
    }
  }
  return `<p class="clue" ${short?'data-copy="short"':prompt.length>72?'data-copy="long"':''}>${esc(prompt)}</p>`;
}
function stage(state,player=false) {
  const {phase}=state;
  if(phase==='intro')return `<section class="round-card" data-phase="intro" role="status"><strong>${esc(state.count)}</strong></section>`;
  if(player&&state.scoresPublic)return `<section class="results-board">${[...state.teams].sort((a,b)=>b.score-a.score).map(t=>`<div><span>${esc(t.name)}</span><b>${t.score}</b></div>`).join('')}</section>`;
  if(phase==='finished'||phase==='round-ended'){
    const heading=phase==='finished'?bi('遊戲完結','Game complete'):bi('本回合完結','Round complete');
    return `<section class="stage" data-phase="${phase}"><div class="question-display"><h2>${heading}</h2></div></section>`;
  }
  const status=bi(...(phases[phase]||phases.ready));
  const heading={
    ready:bi('準備出題','Get ready'),
    revealed:bi('答案揭曉','Answer revealed'),
    paused:bi('暫停','Paused'),
    ended:bi('時間到','Time’s up')
  }[phase]||'';
  const showVideo=player&&state.reveal?.src;
  const remoteVideo=showVideo&&state.reveal.kind==='youtube';
  const imageLayout=[state.image?'data-question-image':'',state.answerImage?'data-answer-image':''].join(' ');
  const progress=state.isDecider?bi('定勝負','Sudden death'):
    state.total?bi(`第 ${state.index+1} 題`,`Question ${state.index+1}`):'';
  const image=state.image?`<img class="clue-image" src="${esc(state.image)}" alt="本題圖片線索 · Image clue">`:'';
  const waiting=player&&phase==='ended'?`<div class="stage-wait" role="status"><strong>${bi('時間到','Time’s up')}</strong><span>${bi('等待主持開估','Wait for the host to reveal')}</span></div>`:'';
  const hint=state.hint||state.hintImage?`<div class="stage-hint preview-note" role="status">
      <div class="hint-body">
        <div class="hint-label">${bi('提示','Hint')}</div>
        ${state.hint?`<div class="hint-copy">${esc(state.hint).replace("Kiri T 翻唱（原唱：彭羚），4 個字","Kiri T 翻唱<br>（原唱：彭羚）<br>4 個字")}</div>`:''}
      </div>
      ${state.hintImage?`<img class="hint-image" src="${esc(state.hintImage)}" alt="提示圖片 · Hint image">`:''}
    </div>`:'';
  return `<section class="stage" data-phase="${esc(phase)}" data-format="${esc(String(state.format).toLowerCase())}" ${showVideo?'data-has-mv':''} ${imageLayout}>
    <div class="stage-top">
      <span class="stage-type">${player?biQuestionType(state.format):esc(state.category+' / '+state.format)}</span>
      ${player?`<div class="stage-timing"><span class="stage-phase">${status}</span>`:''}
      <span class="clock${state.remaining<=5?' urgent':''}" id="clock">${clockDigits(state.remaining)}</span>${player?'</div>':''}
    </div>
    ${player?'<div class="stage-content">':''}
    ${player?`<div class="question-display">
      ${phase==='ready'?`<h2>${heading}</h2>`:`${image}${questionMarkup(state)}`}
    </div>${waiting}`:`<h2>${heading}</h2>${image}${questionMarkup(state)}`}
    ${hint}
    ${phase==='revealed'?`
      ${showVideo?remoteVideo?`<iframe id="stageRevealFrame" src="${esc(state.reveal.src)}" allow="autoplay; encrypted-media; fullscreen" referrerpolicy="strict-origin-when-cross-origin" title="開估 MV · Reveal MV"></iframe>`:'<video id="stageRevealVideo" muted playsinline aria-label="開估 MV · Reveal MV"></video>':''}
      <div class="answer-reveal"><small>${bi('答案','Answer')}</small><span class="answer-copy">${esc(state.answer)}</span>${state.artist?`<span class="answer-artist muted">${esc(state.artist).replace("翻唱（原唱：","翻唱<br>（原唱：")}</span>`:''}
      ${state.answerImage?`<img class="answer-image" src="${esc(state.answerImage)}" alt="答案圖片 · Answer image">`:''}
      </div>`:''}
    ${player?'</div>':''}
    <div class="state">${progress}${!player&&phase!=='revealed'?`<span id="phaseText">${status}</span>`:''}
    ${!player&&state.locked?`<span>${bi('提交已鎖定','Answers locked')}</span>`:''}</div>
  </section>`;
}
function biQuestionType(format){
  return Object.hasOwn(questionTypeLabels,format)?bi(...questionTypeLabels[format]):esc(format);
}
function clockDigits(seconds) {
  return `${seconds}<small><span>秒</span><span lang="en">SEC</span></small>`;
}
function scores(){
  const teams=playingTeams();
  const title=isFinal()?bi('晉級隊伍','Finalists'):bi('參賽隊伍','Teams');
  const advancingLabel=isFinal()?bi('勝出','Winners'):bi('晉級','Qualified');
  return `<section class="panel scores"><div class="panel-heading"><h3>${title}</h3>
    <span class="advance-count">${advancingLabel} ${advancing().length}/${advancingTarget()}</span></div>
    <div class="team-list">${teams.map(t=>`<div class="team"><span class="team-name">${esc(t.name)}</span>
      <button data-score="${t.i}" data-sign="-1" aria-label="${esc(plain(t.name+'減分','Deduct points from '+t.name))}">−</button>
      <strong>${t.score}</strong><button data-score="${t.i}" data-sign="1" aria-label="${esc(plain(t.name+'加分','Add points to '+t.name))}">＋</button>
      <button data-promote="${t.i}" aria-pressed="${advancing().includes(t.i)}">${advancing().includes(t.i)?bi('已選 ✓','Selected'):isFinal()?bi('標記勝出','Mark winner'):bi('標記晉級','Qualify')}</button></div>`).join('')||
       `<p class="muted ui-copy">${isFinal()?bi('請先在第一輪標記晉級隊伍。','Mark qualifiers in Round 1.'):bi('未設定本場隊伍。','No teams assigned to this round.')}</p>`}</div>
    <div class="score-options">
    <label class="score-step">${bi('每次調整分數','Points per click')}<input id="delta" type="number" min="1" max="1000" value="${session.delta}"></label>
    <button data-action="undo">↶ ${bi('撤銷調分','Undo score')}</button>

    ${scoreButton()}
    <button data-action="team-edit">${bi('編輯隊伍','Edit teams')}</button></div></section>`;
}
function host() {
  if (!questions.length) return intro('題庫是空的','Empty question bank',bi('新增一道題目即可開始。','Add a question to get started.'),`<button class="primary" data-action="library">${bi('前往題庫','Open bank')} →</button>`);
  if(['round-ended','finished'].includes(session.phase)){
    return `${roundControls()}<div class="desk-grid"><div class="desk-current">${stage(publicState())}</div>${scores()}</div>`;
  }
  const list = indices();
  if (!list.includes(session.index)) session.index=list[0]??-1;
  const item = q();
  if(!item) return roundControls()+`<section class="panel desk-empty"><h2>${currentRound()?bi('這一場尚未排題','No questions in this round'):bi('先確認出題次序','Confirm the running order')}</h2><p class="ui-copy">${bi('到編排頁選題、排序及確認。','Select, arrange and confirm questions in the running order.')}</p><button class="primary" data-action="plan">${bi('前往編排','Set running order')} →</button></section>`;

  return `${roundControls()}
    ${hostDock()}
    <div class="desk-grid">
      <div class="desk-current">
        <h2 class="desk-preview-label">${bi('投影預覽','Stage preview')}</h2>
        ${stage(publicState())}
        <section class="panel host-key"><div class="panel-heading"><h2>${bi('主持答案','Host answer')}</h2><span class="badge">${bi('僅主持可見','Private')}</span></div>
          <b class="private-answer">${esc(item.answer)}</b>
          ${item.aliases ? `<p>${bi('接受別名','Aliases')}　${esc(item.aliases)}</p>` : ''}
          ${item.hint||item.hintImage?`<p class="private-hint">${bi('主持提示','Host hint')}　${esc(item.hint||'')}</p>`:''}
          ${item.hintImage?`<img class="host-hint-image" src="${esc(item.hintImage)}" alt="主持提示圖片 · Host hint image">`:''}
          ${session.hintDue&&!session.showHint?`<div class="hint-callout" role="status">${item.hint||item.hintImage?bi('已過 10 秒，可給提示','10 seconds elapsed · Give the hint'):bi('已過 10 秒，此題可口頭提示','10 seconds elapsed · Give a verbal hint')}</div>`:''}
          ${session.phase==='ended'?`<div class="end-callout" role="status">${bi('時間到，請主持開估','Time’s up · Reveal when ready')}</div>`:''}
          ${session.phase==='revealed'&&!item.revealVideo&&revealWatchUrl(item)?`<p><a class="reveal-fallback" href="${esc(revealWatchUrl(item))}" target="_blank" rel="noopener noreferrer">${bi('另開開估影片','Open reveal video')} ↗</a></p>`:''}
          <p id="audioStatus" aria-live="polite">${mediaStatusLabel()}</p>
          <details ${session.detailsOpen ? 'open' : ''} id="questionOptions"><summary>${bi('題目設定及備註','Settings and notes')}</summary>
            <div class="actions"><button data-action="reset-question">${bi('重設本題','Reset question')}</button></div>
            <p class="host-notes">${item.note?esc(item.note):bi('沒有備註','No notes')}</p>
            ${item.sourceMediaUrl ? `<a href="${esc(item.sourceMediaUrl)}" target="_blank" rel="noopener noreferrer">${bi('來源影片','Source video')} ↗</a>` : ''}
          </details>
        </section>
      </div>
      <aside class="panel desk-queue"><div class="panel-heading"><h2>${bi('題目順序','Queue')}</h2><span class="badge">${questionCount(list.length)}</span></div>
        <div class="desk-queue-list">${list.map((index, position) => {
          const entry = questions[index];
          return `<button class="queue-item${index === session.index ? ' active' : ''}" data-select="${index}" data-question-id="${esc(entry.id)}" aria-current="${index === session.index ? 'step' : 'false'}"><em>${String(position+1).padStart(2,'0')}</em><span><b>${esc(entry.song || entry.answer)}</b><small>${biQuestionType(entry.format)}</small></span></button>`;
        }).join('')}</div>
      </aside>
      ${scores()}
    </div>`;
}
function hostDock() {
  if(session.phase==='intro')return '<div class="host-dock" data-phase="intro"><button data-action="reset-question">取消倒數 · Cancel</button></div>';
  const list = indices();
  const pos = list.indexOf(session.index);
  const inProgress=['playing','cue'].includes(session.phase);
  const canStart = pos >= 0 && !['playing','cue','revealed','ended'].includes(session.phase);
  const main = !roundRun().started?bi('開始回合','Start round'):inProgress?bi('暫停','Pause'):
    ['paused','cue-paused'].includes(session.phase)?bi('繼續出題','Resume'):
    hasLiveClue(q())?bi('播放題目','Play clue'):bi('開始作答','Start answering');
  const canReveal=!['ready','revealed'].includes(session.phase)&&pos>=0;
  const cueActive=['cue','cue-paused'].includes(session.phase);
  const canReplay=pos>=0&&Boolean(q()?.audio)&&(roundRun().started||hasLiveClue(q()));
  const replayLabel=q()?.cluePlayback==='optional'?bi('重播原聲','Replay recording'):bi('重播出題片段','Replay clue');
  return `<div class="host-dock" data-phase="${esc(session.phase)}" role="group" aria-label="主持控制 · Host controls">
    <div class="dock-nav" aria-label="換題 · Question navigation">
      <button class="previous-question" data-action="prev" ${pos<=0?'disabled':''}>← ${bi('上一題','Previous')} <kbd>P</kbd></button>
      <span class="dock-question-position">${pos+1} / ${list.length}</span>
      <button class="next-question" data-action="next" ${pos<0||pos>=list.length-1?'disabled':''}>${bi('下一題','Next')} → <kbd>N</kbd></button>
    </div>
    <div class="dock-play">
      <button class="primary" data-action="${inProgress?'pause':'start'}" ${!canStart&&!inProgress?'disabled':''}>${main} <kbd>Space</kbd></button>
      ${cueActive?`<button class="stop-clue" data-action="cue-skip">${bi('停播並開始作答','Stop & start timer')} <kbd>S</kbd></button>`:
        `<button class="stop-clue" data-action="stop-replay" ${audio.paused?'hidden':''}>${bi('停止重播','Stop replay')} <kbd>S</kbd></button>`}
      <button data-action="replay" ${canReplay?'':'disabled'}>${replayLabel} <kbd>R</kbd></button>
      ${q()?.hint||q()?.hintImage?`<button class="${session.hintDue&&!session.showHint?'hint-ready':''}" data-action="hint" aria-pressed="${session.showHint}" ${canShowHint()?'':'disabled'}>${session.showHint?bi('隱藏提示','Hide hint'):bi('顯示提示','Show hint')} <kbd>H</kbd></button>`:''}
    </div>
    <div class="dock-effects">
      <button data-action="correct" title="只播放掌聲 · Applause">👏 答對 <kbd>C</kbd></button>
      <button data-action="wrong" title="答錯聲效 · Buzzer">✕ 答錯 <kbd>X</kbd></button>
    </div>
    <div class="dock-reveal">
      <button class="pink" data-action="reveal-and-play" ${canReveal?'':'disabled'}>${q()?.revealVideo||revealWatchUrl(q())?bi('開估＋MV','Reveal + MV'):bi('開估','Reveal')} <kbd>A</kbd></button>
      ${q()?.revealVideo ? `<button data-action="reveal-toggle" ${session.phase!=='revealed'?'disabled':''}>${mvToggleLabel(!revealVideo.paused)} <kbd>M</kbd></button>` : ''}
    </div>
  </div>`;
}
function player(){
  const state=active();
  return `<div class="screen-shell">
    <div class="screen-brand"><b>聖誕估歌祭</b><span class="screen-round">
      ${state.roundTitle?esc(state.roundTitle):''}
    </span></div>
    ${stage(state,true)}

    <div class="screen-controls">${state.phase==='revealed'&&state.reveal?.kind==='youtube'?
      `<a href="${esc(state.reveal.watch)}" target="_blank" rel="noopener noreferrer">↗ ${bi('另開影片','Open video')}</a>`:''}<button data-action="host">${bi('主持預覽','Host preview')}</button><button data-action="fullscreen">⛶ ${bi('全螢幕','Full screen')}</button></div>
  </div>`;
}
function notifyRoundTime(){
  // Do not re-render the stage, steal keyboard focus or touch the question clock.
  const pause=$('[data-action="round-pause"]');
  if(pause){
    pause.disabled=true;
    pause.innerHTML=bi('時間到','Time up');
    if(canDecide()&&!$('[data-action="decider"]'))pause.insertAdjacentHTML('afterend',deciderButton());
  }
  $('#roundNotice')?.remove();
  const notice=document.createElement('div');
  notice.id='roundNotice';
  notice.setAttribute('role','status');
  notice.textContent=(currentRound()?.title||'本輪')+' 時間到 · 可繼續出題';
  document.body.append(notice);
  setTimeout(()=>notice.remove(),5000);
}
function deciderButton(){
  return `<button class="primary" data-action="decider">${bi('加一題定勝負','Sudden death')}</button>`;
}
function roundControls() {
  const rounds=planner.rounds();
  const active=currentRound();
  const finished=session.phase==='finished';
  const ended=session.phase==='round-ended';
  const following=nextRound();
  const remaining=roundRemaining();
  return `<section class="desk-heading">
    <h1>${bi('主持台','Host desk')}</h1>
    ${rounds.length?`<div class="desk-round">
      <label class="genre-label">${bi('場次','Round')}<select id="roundSelect" ${finished?'disabled':''}>
        ${rounds.map((round,index)=>`<option value="${esc(round.id)}" ${round.id===session.roundId?'selected':''}>${index+1}. ${esc(round.title)}</option>`).join('')}
      </select></label>
      ${active?.genre?`<span class="muted round-genre">${bi('曲風','Genre')} · ${esc(active.genre)}</span>`:''}
    </div>`:''}
    ${active&&!finished&&!ended?`<div class="round-timer">
      <span>${bi('回合倒數','Round time')}</span><strong id="roundClock">${formatClock(remaining)}</strong>
      <button data-action="round-pause" ${remaining===0||session.phase==='intro'?'disabled':''}>${remaining===0?bi('時間到','Time up'):roundRun().deadline!==null?bi('暫停回合','Pause round'):bi('開始回合','Start round')}</button>
      ${canDecide()?deciderButton():''}
      ${remaining===0?`<span class="round-done">${bi('可繼續出題','Keep playing')}</span>`:''}
    </div>`:''}
    ${finished||ended?`<button class="primary" data-action="scoreboard" ${playingTeams().length?'':'disabled'}>${session.scoresPublic?bi('收起分數','Hide scores'):bi('確認並展示分數','Confirm scores')}</button>`:''}
    <button class="open-stage"  data-action="open-player">↗ ${bi('開啟大螢幕','Open stage')}</button>
    ${active&&!finished&&!ended?`<button class="finish-game" data-action="finish-round">${bi('完結本回合','End round')}</button>`:''}
    ${ended?`<div class="round-transition">
      <button data-action="reopen-round">${bi('返回本回合','Return to round')}</button>
      ${following?`<button class="primary" data-action="next-round">${bi('下一回合','Next round')} →</button>`:
        `<button class="finish-game" data-action="finish-game">${bi('完結遊戲','End game')}</button>`}
    </div>`:''}
  </section>`;
}
function render() {
  const previous = document.activeElement;
  const key = previous?.dataset.action;
  const index = previous?.dataset.select;
  const selector = previous?.id ? document.getElementById(previous.id)?.id : '';
  const label = previous?.getAttribute('aria-label');
  const promote = previous?.dataset.promote;
  document.body.className = `layout-${variant} view-${view}${view==='player'?' stage-screen':''}`;
  document.querySelectorAll('[data-view]').forEach(button => {
    if (button.dataset.view===view) button.setAttribute('aria-current','page');
    else button.removeAttribute('aria-current');
  });
  $('#layoutName').textContent=labels[variant];
  const previousVideo=$('#stageRevealVideo');
  const previousFrame=$('#stageRevealFrame');
  const previousBank=$('#questionList');
  const bankTop=previousBank?.scrollTop??0;
  const previousEdit=previousBank?.querySelector('.sample-row.active')?.dataset.bankId;
  const previousQueue=$('.desk-queue-list');
  const queueTop=previousQueue?.scrollTop??0;
  const scoresTop=$('.team-list')?.scrollTop??0;
  const previousQuestion=previousQueue?.querySelector('[aria-current="step"]')?.dataset.questionId;
  mediaEditor?.pause();
  mediaEditor=null;
  $('#app').innerHTML=view==='library'?library():view==='plan'?planner.markup():view==='host'?(live?desk.markup():host()):player();
  if(view==='player'){
    const hintBox=$('.stage-hint .hint-body');
    if(hintBox){
      let size=parseFloat(getComputedStyle(hintBox).fontSize);
      while(size>18&&hintBox.scrollHeight>hintBox.clientHeight+1)hintBox.style.fontSize=--size+'px';
    }
    const box=$('.answer-reveal');
    if(box){
      let px=parseFloat(getComputedStyle(box).fontSize);
      while(px>18 && (box.scrollHeight>window.innerHeight*.665||box.scrollWidth>box.clientWidth+1))box.style.fontSize=--px+'px';
    }
    const frame=$('#stageRevealFrame');
    if(frame&&previousFrame?.getAttribute('src')===frame.getAttribute('src')) frame.replaceWith(previousFrame);
    if(!frame) syncStageVideo(active().reveal,previousVideo);
  }
  if(view==='library') bindForm(bankTop,previousEdit);
  if(view==='plan') planner.bind((items,round)=>{
    const filename=round.title.replace(/[<>:"/\\|?*]/g,'-');
    return exportPack(items,'聖誕估歌祭-'+filename+'-出題次序.json',round);
  });
  if(view==='host'){
    if(live) desk.afterRender();
    const teamList=$('.team-list');
    if(teamList) teamList.scrollTop=scoresTop;
    const queue=$('.desk-queue-list');
    const selected=queue?.querySelector('[aria-current="step"]');
    if(queue){
      queue.scrollTop=queueTop;
      if(selected&&selected.dataset.questionId!==previousQuestion){
        const panel=queue.getBoundingClientRect();
        const item=selected.getBoundingClientRect();
        if(item.bottom>panel.bottom) queue.scrollTop+=item.bottom-panel.bottom;
        else if(item.top<panel.top) queue.scrollTop+=item.top-panel.top;
      }
    }
    if(session.phase==='ready') preloadReveal();
    const detail=$('#questionOptions');
    if(detail) detail.ontoggle=()=>{session.detailsOpen=detail.open};
    const focus=(selector&&document.getElementById(selector))||[...document.querySelectorAll('button')].find(button=>!button.disabled&&(
      (key&&button.dataset.action===key)||(index&&button.dataset.select===index)||
      (label&&button.getAttribute('aria-label')===label)||(promote&&button.dataset.promote===promote)
    ));
    if(focus) focus.focus({preventScroll:true});
  }
}
function readForm(form,original,editor){
  const media=editor.values();
  const text=id=>form.querySelector('#'+id).value.trim();
  const selected=[...new Set([text('songLanguage'),text('secondSongLanguage')].filter(Boolean))];
  const previous=Array.isArray(original?.songLanguages)?original.songLanguages:[];
  const songLanguages=selected.join()===previous.slice(0,2).join()?original?.songLanguages:selected;
  return {
    ...original,...media,
    id:original?.id||crypto.randomUUID(),round:original?.round||1,
    song:text('song'),artist:text('artist'),songLanguages,category:text('category')||'未分類',
    format:text('format')||'自訂題目',difficulty:text('difficulty')||'Medium',prompt:text('prompt'),answer:text('answer'),
    cluePlayback:['Music','Lyric'].includes(text('format'))?undefined:original?.cluePlayback,
    ...(!media.revealVideo&&text('youtubeUrl')?{
      revealSourceUrl:text('youtubeUrl'),
      revealIn:Math.max(0,Number(text('onlineRevealStart'))||0),
      revealStartOriginal:Math.max(0,Number(text('onlineRevealStart'))||0)
    }:{}),
    aliases:text('aliases'),emoji:text('emoji'),hint:text('hint'),note:text('note')
  };
}
function hasQuestion(item) {
  return Boolean((String(item?.prompt||'').trim()||item?.image||(item?.format==='Emoji'&&item?.emoji))&&String(item?.answer||'').trim());
}
function bindForm(bankTop,previousEdit){
  const form=$('#questionForm');
  const search=$('#bankSearch');
  if(search){
    const entries=new Map(questions.map(item=>[String(item.id),item]));
    const rows=[...document.querySelectorAll('[data-bank-find]')].map(row=>({row,item:entries.get(row.dataset.bankId)}));
    const filters=[...document.querySelectorAll('[data-bank-filter]')];
    const filterBank=()=>{
      bankQuery=search.value;
      const terms=bankQuery.trim().normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
      for(const select of filters) bankFilters[select.dataset.bankFilter]=select.value;
      const activeFilters=bankFilterFields.filter(([key])=>bankFilters[key]);
      let shown=0;
      for(const {row,item} of rows){
        row.hidden=!terms.every(term=>row.dataset.bankFind.includes(term))||
          !activeFilters.every(([key,,,fallback])=>bankFieldValues(item,key,fallback).includes(bankFilters[key]));
        if(!row.hidden) shown++;
      }
      $('#bankCount').innerHTML=questionCount(shown);
      $('#bankNoMatches').hidden=shown>0;
    };
    search.oninput=filterBank;
    for(const select of filters) select.onchange=filterBank;
    $('#clearBankFilters').onclick=()=>{
      search.value='';
      for(const select of filters) select.value='';
      filterBank();
      search.focus();
    };
    filterBank();
    const list=$('#questionList');
    list.scrollTop=bankTop;
    const activeRow=list.querySelector('.sample-row.active:not([hidden])');
    if(activeRow&&previousEdit!==activeRow.dataset.bankId){
      const viewport=list.getBoundingClientRect();
      const row=activeRow.getBoundingClientRect();
      if(row.top<viewport.top) list.scrollTop+=row.top-viewport.top;
      else if(row.bottom>viewport.bottom) list.scrollTop+=row.bottom-viewport.bottom;
    }
  }
  mediaEditor=bindQuestionForm(form,questions.find(item=>item.id===editing),()=>{
    editing=null;
    render();
    toast(plain('題目已儲存。','Question saved.'));
  });
  bindBankImport();
}
function bindQuestionForm(form,original,onSaved,announce=toast) {
  const format=form.querySelector('#format');
  format.addEventListener('change',()=>{form.querySelector('#musicClipHelp').hidden=format.value!=='Music';});
  const revealJump=form.previousElementSibling.querySelector('.reveal-editor-jump');
  if(revealJump) revealJump.onclick=event=>{
    event.preventDefault();
    form.querySelector('#revealEditor').scrollIntoView({block:'start'});
  };
  const firstLanguage=form.querySelector('#songLanguage');
  const secondLanguage=form.querySelector('#secondSongLanguage');
  const syncLanguages=()=>{
    secondLanguage.disabled=firstLanguage.value==='instrumental';
    if(secondLanguage.disabled) secondLanguage.value='';
  };
  firstLanguage.onchange=syncLanguages;
  syncLanguages();
  const editor=bindFestivalMediaEditor(form,original||{},(zh,en)=>announce(plain(zh,en)));
  let saving=false;
  async function persist(item) {
    saving=true;
    try {
      const previous=questions.find(question=>question.id===item.id);
      if(previous&&Object.entries(item).some(([key,value])=>(value??'')!==(previous[key]??''))){
        item.editedAt=new Date().toISOString();
      }
      await saveFestivalQuestion(item,{questions,rounds:planner.rounds(),revision:currentBank?.revision});
      const index=questions.findIndex(question=>question.id===item.id);
      if(index<0) questions.push(item);
      else questions[index]=item;
      return true;
    } catch {
      announce(plain('未能儲存，請重試。','Could not save. Try again.'));
      return false;
    } finally {
      saving=false;
    }
  }
  const savePosition=form.querySelector('#saveRevealPosition');
  if(savePosition) savePosition.onclick=async()=>{
    if(saving) return;
    const item=questions.find(question=>question.id===original.id);
    const input=editor.values();
    if(editor.pending||editor.invalid)
      return announce(plain('影片尚未就緒。','The video is not ready.'));
    if(input.revealVideo!==item?.revealVideo)
      return announce(plain('請按「儲存修改」保存新影片和播放位置。','Save changes to keep the new video and its playback range.'));
    savePosition.disabled=true;
    const updated={...item,revealIn:input.revealIn,revealOut:input.revealOut};
    const saved=await persist(updated);
    if(!form.isConnected) return;
    savePosition.disabled=false;
    if(saved){
      form.querySelector('#savedRevealPosition').innerHTML=savedRevealLabel(updated);
      const row=[...document.querySelectorAll('[data-bank-id]')].find(element=>element.dataset.bankId===updated.id);
      if(row&&updated.editedAt){
        row.querySelector('.question-edited')?.remove();
        row.querySelector('.sample-content').insertAdjacentHTML('beforeend',questionEditedLabel(updated.editedAt));
      }
      emit();
      announce(plain('開估播放位置已儲存。','Reveal playback range saved.'));
    }
  };
  form.onsubmit=async e=>{
    e.preventDefault();
    if(saving) return;
    if(editor.pending){
      announce(plain('媒體仍在載入，請稍候。','Wait for the media to finish loading.'));
      return;
    }
    if(editor.invalid){
      announce(plain('有媒體未能讀取，請重新選取檔案。','Replace the unreadable media before saving.'));
      return;
    }
    const item=readForm(form,original&&questions.find(question=>question.id===original.id),editor);
    if(isMusicQuestion(item)&&item.audio&&item.clip<minimumClueLength(item)-.01){
      announce(plain('聽歌題請選擇至少 30 秒的原聲片段。','Select at least 30 seconds of the original recording.'));
      return;
    }
    if(item.revealSourceUrl&&!item.revealVideo&&!revealWatchUrl(item)){
      announce(plain('請輸入有效的 YouTube 影片連結。','Enter a valid YouTube video link.'));
      return;
    }
    if(!hasQuestion(item)){
      announce(plain('請輸入題目文字或上載題目圖片，並填寫答案。','Add question text or an image, and enter the answer.'));
      return;
    }
    const error=original&&planner.checkEdit(item);
    if(error){announce(error);return;}
    if(!await persist(item)||!form.isConnected) return;
    onSaved();
    emit();
  };
  return {pause:()=>editor.pause(),get saving(){return saving;}};
}
function bindBankImport(){
  $('#importFile').onchange=async e=>{
    const file=e.target.files[0];
    if(!file) return;
    try{
      const raw=JSON.parse(await file.text());
      const items=Array.isArray(raw)?raw:raw?.questions;
      if(!Array.isArray(items)||!items.length||items.some(item=>!hasQuestion(item))){
        throw Error(plain('每題須有題目文字或圖片，以及文字答案。','Each question needs text or an image, and a written answer.'));
      }
      stopAudio();
      questions=items.map(item=>({...item,id:crypto.randomUUID(),start:Math.max(0,+item.start||0),clip:Math.max(.1,+item.clip||15)}));
      roundRuns.clear();
      planner.restore(rules.defaults(questions));
      selectInitialRound();
      session.phase='ready';
      editing=null;
      render();
      emit();
      toast(plain(`已匯入 ${questions.length} 題`,`Imported ${questions.length} questions.`));
    }catch(error){
      toast(plain('無法匯入','Import failed')+' · '+error.message);
    }
  };
}
function renderSubmissions(){const el=$('#submissions');if(!el)return;const items=session.submissions.filter(x=>x.index===session.index);el.innerHTML=`<h3>${bi('玩家預覽提交','Test submissions')} <span class="badge">${items.length}</span></h3>`+items.map(x=>`<p>${esc(x.team)}：${esc(x.text)}</p>`).join('')}
function stopAudio(){
  stopClue();
  audio.removeAttribute('src');
  audio.load();
  revealTransport=null;
  revealCompleted=false;
  revealVideo.pause();
  revealVideo.removeAttribute('src');
  revealVideo.load();
}
function stopClue(){
  cueToken++;
  clueSegment=null;
  audio.pause();
}
function mediaPosition(start){
  return Number.isFinite(+start)?Math.max(0,+start):0;
}
async function playClip(item,reset=true){
  if(!item?.audio) return false;
  const start=mediaPosition(item.start);
  clueSegment={start,end:start+clueLength(item)};
  try{
    if(audio.getAttribute('src')!==item.audio) audio.src=item.audio;
    if(reset||audio.currentTime<start||audio.currentTime>=clueSegment.end) audio.currentTime=start;
    await audio.play();
    return true;
  }catch(error){
    if(error.name!=='AbortError') toast(plain('音訊未能播放，可重播或直接開始計時。','Audio could not play. Replay it or start the timer.'));
    return false;
  }
}
function youtubeVideo(item){
  try {
    const link=new URL(item?.revealSourceUrl);
    if(!['https:','http:'].includes(link.protocol)) return null;
    const host=link.hostname.toLowerCase();
    let id;
    if(host==='youtu.be') id=link.pathname.slice(1);
    if(['youtube.com','www.youtube.com','m.youtube.com'].includes(host)){
      id=link.pathname==='/watch'?link.searchParams.get('v'):link.pathname.match(/^\/(?:embed|shorts|live)\/([^/]+)\/?$/)?.[1];
    }
    if(!id||!/^[\w-]{11}$/.test(id)) return null;
    const seconds=Number.parseInt(link.searchParams.get('t')||link.searchParams.get('start'),10);
    const start=item.revealVideo?.startsWith('preview-assets/full-reveal-video/')?
      item.revealIn:item.revealStartOriginal??item.revealIn??seconds;
    return {id,start:mediaPosition(start),end:item.revealOut==null?null:mediaPosition(item.revealOut)};
  }catch{return null;}
}
function revealWatchUrl(item){
  const video=youtubeVideo(item);
  return video?`https://www.youtube.com/watch?v=${video.id}&t=${Math.floor(video.start)}s`:'';
}
function setRemoteReveal(item){
  const video=youtubeVideo(item);
  if(!video) return;
  const params=new URLSearchParams({autoplay:'1',rel:'0',playsinline:'1',start:String(Math.floor(video.start)),origin:location.origin});
  if(video.end>video.start) params.set('end',String(Math.ceil(video.end)));
  revealTransport={kind:'youtube',src:`https://www.youtube.com/embed/${video.id}?${params}`,watch:revealWatchUrl(item)};
}
async function playReveal() {
  const item=q();
  if(session.phase!=='revealed'||!item) return;
  stopClue();
  if(!item.revealVideo){
    setRemoteReveal(item);
    render();emit();
    return;
  }
  const start=mediaPosition(item.revealIn);
  const sourceChanged=revealVideo.getAttribute('src')!==item.revealVideo;
  const hadError=Boolean(revealVideo.error);
  if(sourceChanged) revealVideo.src=item.revealVideo;
  else if(hadError) revealVideo.load();
  if(sourceChanged||hadError||revealCompleted||revealVideo.ended||revealVideo.currentTime<start||
    (item.revealOut!=null&&revealVideo.currentTime>=item.revealOut)){
    revealCompleted=false;
    revealVideo.currentTime=start;
  }
  updateRevealTransport();
  try {await revealVideo.play();}
  catch (error) {if(error.name!=='AbortError') toast(plain('MV 未能播放，請用播放鍵重試。','Video could not play. Try Play MV.'));}
}
function preloadReveal() {
  const src=q()?.revealVideo;
  if(src&&revealVideo.getAttribute('src')!==src) revealVideo.src=src;
}
function mvToggleLabel(playing) {
  return playing?bi('暫停 MV','Pause MV'):bi('播開估 MV','Play MV');
}
function mediaStatusLabel() {
  if(!audio.paused){
    return session.phase==='cue'?bi('正在播放線索','Clue playing'):bi('正在重播出題片段','Replaying clue');
  }
  if(session.phase==='revealed') {
    if(revealTransport?.kind==='youtube') return bi('大螢幕已開啟網上開估片段','Online reveal sent to the stage');
    if(revealTransport?.src) return revealTransport.playing?bi('正在播放開估 MV','Reveal MV playing'):bi('開估 MV 已暫停或播完','MV paused or finished');
    return bi('答案已公開','Answer revealed');
  }
  if(session.phase==='ready'&&isMusicQuestion(q())&&q()?.audio){
    const seconds=Math.round(clueLength(q()));
    return bi(`${seconds} 秒原聲片段`,`${seconds}s original recording`);
  }
  return hasLiveClue(q())?bi('出題音訊已就緒','Clue audio ready'):bi('文字或圖片線索','Text or image clue');
}
function updateRevealTransport() {
  const src=revealVideo.getAttribute('src');
  const playing=!revealVideo.paused&&!revealVideo.ended&&revealVideo.readyState>=3;
  if(src||revealTransport?.kind!=='youtube'){
    revealTransport=src?{kind:'local',src,playing,seconds:revealVideo.currentTime,end:q()?.revealOut??null,updated:Date.now()}:null;
  }
  const toggle=$('.host-dock [data-action="reveal-toggle"]');
  if(toggle) toggle.innerHTML=mvToggleLabel(playing)+' <kbd>M</kbd>';
  const status=$('#audioStatus');
  if(status&&session.phase==='revealed') status.innerHTML=mediaStatusLabel();
  emit();
}
function syncStageVideo(transport,previous) {
  let video=$('#stageRevealVideo');
  if(!video||!transport?.src) return;
  if(previous?.getAttribute('src')===transport.src) {
    video.replaceWith(previous);
    video=previous;
  }
  const sync=()=>{
    const position=transport.seconds+(transport.playing?Math.max(0,Date.now()-transport.updated)/1000:0);
    const target=Math.min(position,transport.end??Infinity,Number.isFinite(video.duration)?video.duration:Infinity);
    if(Math.abs(video.currentTime-target)>.18) video.currentTime=target;
    if(transport.playing) video.play().catch(()=>{});
    else video.pause();
  };
  video.ontimeupdate=()=>{
    if(transport.end!=null&&video.currentTime>=transport.end&&!video.paused) video.pause();
  };
  video.muted=true;
  if(video.getAttribute('src')!==transport.src) video.src=transport.src;
  if(video.readyState>=1) sync();
  else video.onloadedmetadata=sync;
}
function mediaStatus(){
  const status=$('#audioStatus');
  if(status) status.innerHTML=mediaStatusLabel();
  const stopReplay=$('.host-dock [data-action="stop-replay"]');
  if(stopReplay) stopReplay.hidden=audio.paused||audio.ended;
  emit();
}
for(const event of ['playing','pause','ended','seeked','waiting']) revealVideo.addEventListener(event,updateRevealTransport);
for(const event of ['play','pause','ended']) audio.addEventListener(event,mediaStatus);
audio.addEventListener('timeupdate',()=>{
  if(!clueSegment||audio.currentTime<clueSegment.end||audio.paused) return;
  audio.pause();
  audio.currentTime=clueSegment.end;
  if(session.phase==='cue') startAnswerClock();
});
audio.addEventListener('ended',()=>{
  if(session.phase==='cue') startAnswerClock();
});
revealVideo.addEventListener('timeupdate',()=>{
  const end=q()?.revealOut;
  if(session.phase!=='revealed'||end==null||revealVideo.paused||revealVideo.currentTime<end) return;
  revealCompleted=true;
  revealVideo.pause();
  revealVideo.currentTime=end;
});
function freezeClock(){if(deadline!==null)session.remaining=Math.max(0,(deadline-Date.now())/1000);deadline=null}
function resetQuestion(phase='ready',direct=false){
  hideScores();
  ++introToken;session.scoresPublic=false;
  stopAudio();
  deadline=null;
  session.remaining=rules.QUESTION_SECONDS;
  session.phase=phase;
  session.showHint=false;
  session.hintDue=false;
  session.locked=phase==='round-ended';
  if(direct)return startQuestion();
  render();emit();
}
function startAnswerClock(){
  deadline=Date.now()+session.remaining*1000;
  session.phase='playing';
  render();emit();
}
function finishClue(){
  if(!['cue','cue-paused'].includes(session.phase)) return;
  stopClue();
  startAnswerClock();
}
async function startQuestion(){
  if(!indices().includes(session.index)||
    !['ready','paused','cue-paused'].includes(session.phase)) return;
  if(!roundRun().started)return launchRound();
  beginRound();
  if(session.phase==='paused'||!hasLiveClue(q())) return startAnswerClock();
  return playQuestionCue(session.phase!=='cue-paused');
}
async function playQuestionCue(reset=true){
  session.phase='cue';
  const token=++cueToken;
  render();emit();
  const playing=await playClip(q(),reset);
  if(!playing&&token===cueToken&&session.phase==='cue'){
    session.phase='cue-paused';
    render();emit();
  }
}
async function replayQuestion(){
  if(!q()?.audio) return;
  if(['intro','finished','round-ended'].includes(session.phase)||session.phase==='ready'&&!roundRun().started&&!hasLiveClue(q()))return;
  if(session.phase==='ready'&&hasLiveClue(q())){
    return startQuestion();
  }
  if(['cue','cue-paused'].includes(session.phase)) return playQuestionCue();
  if(!revealVideo.paused) revealVideo.pause();
  return playClip(q());
}
function pauseQuestion(){
  if(session.phase==='cue'){
    cueToken++;
    session.phase='cue-paused';
    audio.pause();
  } else if(session.phase==='playing'){
    freezeClock();
    session.phase='paused';
    audio.pause();
  } else {
    audio.pause();
  }
}
function expireQuestion(){
  if(['cue','cue-paused'].includes(session.phase)) stopClue();
  deadline=null;
  session.remaining=0;
  session.phase='ended';
  session.locked=true;
  render();emit();
}
function finishGame(){
  hideScores();
  session.scoresPublic=false;session.phase='finished';
  session.locked=true;
  deadline=null;
  stopRound();
  stopAudio();
  render();emit();
}
function finishRound(){
  $('#roundNotice')?.remove();
  stopRound();
  roundRun().closed=true;
  resetQuestion('round-ended');
}
function markAdvance(index){
  if(!playingTeams().some(team=>team.i===index)) return;
  const group=advancing();
  const existing=group.indexOf(index);
  if(existing>=0){
    group.splice(existing,1);
    if(!isFinal()) session.winners=session.winners.filter(value=>value!==index);
  }else{
    if(group.length>=advancingTarget()) return toast(plain('已選足隊伍。','All places are filled.'));
    group.push(index);
  }
  render();emit();
}
function changeQuestion(index){
  if(!indices().includes(index)||index===session.index) return;
  const direct=live?roundRun().started&&!roundRun().closed:
    session.phase==='revealed'&&indices().indexOf(index)===indices().indexOf(session.index)+1;
  session.index=index;
  resetQuestion('ready',direct);
}

async function exportPack(items=questions,name='聖誕估歌祭-題庫與開估MV.json',round) {
  const fullFolder='preview-assets/full-reveal-video/';
  const hasFullVideos=items.some(item=>item.revealVideo?.startsWith(fullFolder)||item.revealVideo?.startsWith('preview-assets/final-dec15/'));
  const out=await Promise.all(items.map(async item=>{
    const copy={...item};
    delete copy.revealAudio;
    for(const key of ['audio','revealVideo','image','hintImage','answerImage']){
      const path=copy[key];
      if(!path||path.startsWith('data:')||(key==='revealVideo'&&(path.startsWith(fullFolder)||path.startsWith('preview-assets/final-dec15/')))) continue;
      const response=await fetch(path);
      if(!response.ok) throw Error(plain('媒體未能載入','Could not load media')+' · '+key);
      const blob=await response.blob();
      copy[key]=await new Promise((resolve,reject)=>{
        const reader=new FileReader();
        reader.onload=()=>resolve(reader.result);
        reader.onerror=()=>reject(reader.error);
        reader.readAsDataURL(blob);
      });
    }
    return copy;
  }));
  const blob=new Blob([JSON.stringify({version:4,status:'festival-running-order',...(round?{round}:{}),
    ...(hasFullVideos?{mediaFolder:fullFolder}:{}),questions:out},null,2)],{type:'application/json'});
  const link=document.createElement('a');
  link.href=URL.createObjectURL(blob);
  link.download=name;
  link.click();
  setTimeout(()=>URL.revokeObjectURL(link.href),1000);
  toast(hasFullVideos?plain('已匯出備份，完整 MV 保留在本機影片資料夾。','Backup exported. Full MVs remain in the local media folder.'):
    plain('已匯出題目與媒體。','Questions and media exported.'));
}
document.addEventListener('click',async e=>{
  const target=e.target.closest('button');
  if(!target||target.disabled) return;
  const {view:destination,layout,edit,copy,delete:deleted,promote,select,score,sign,action}=target.dataset;
  if(destination) return navigate(destination);
  if(layout){
    const keys=Object.keys(labels);
    variant=keys[(keys.indexOf(variant)+(layout==='next'?1:2))%3];
    history.replaceState({},'',url(view));render();return;
  }
  if(edit){editing=edit;navigate('library');$('#song')?.focus();return;}
  if(copy){
    const item=questions.find(x=>x.id===copy);
    if(item){
      const duplicate={...item,id:crypto.randomUUID(),song:item.song+'（副本）'};
      delete duplicate.editedAt;
      delete duplicate.previousCredits;
      questions.push(duplicate);
    }
    render();return;
  }
  if(deleted){
    questions=questions.filter(x=>x.id!==deleted);
    session.index=Math.min(session.index,Math.max(0,questions.length-1));
    resetQuestion();return;
  }
  if(promote!==undefined) return markAdvance(Number(promote));
  if(select!==undefined) return changeQuestion(Number(select));
  if(score!==undefined){
    if(Number(sign)>0&&!['finished','round-ended'].includes(session.phase))effect('correct');
    const i=Number(score);
    const delta=session.delta*Number(sign);
    if(isFinal()) session.finalScores[i]=(session.finalScores[i]||0)+delta;
    else session.teams[i].score+=delta;
    session.history.push({i,delta,final:isFinal()});
    render();emit();return;
  }
  switch(action){
    case'correct':case'wrong':effect(action);break;
    case'score-overlay':toggleScores();break;
    case'scoreboard':
      if(!['finished','round-ended'].includes(session.phase)||!playingTeams().length)break;
      if(!live&&!session.scoresPublic&&!confirm('已核對本輪分數，確認在大螢幕展示？'))break;
      hideScores();session.scoresPublic=!session.scoresPublic;render();emit();break;
    case'library':case'plan':case'host':case'player':navigate(action);break;
    case'open-player':if(live)return desk.openPlayer(url('player'));emit();window.open(url('player'),'_blank');break;
    case'fullscreen':document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen().catch(()=>toast(plain('請在獨立瀏覽器進入全螢幕','Open in a standalone browser to use full screen.')));break;
    case'import':$('#importFile').click();break;
    case'export':try{await exportPack();}catch(err){toast(err.message);}break;
    case'cancel-edit':editing=null;render();break;
    case'round-pause':
      if(!roundRun().started)return startQuestion();
      if(roundRun().deadline===null) beginRound(); else {pauseQuestion();stopRound();}
      render();emit();break;
    case'finish-round':finishRound();break;
    case'next-round':{
      const following=nextRound();
      if(session.phase==='round-ended'&&following) enterRound(following.id);
      break;
    }
    case'reopen-round':
      roundRun().closed=false;
      resetQuestion();
      break;
    case'finish-game':finishGame();break;
    case'decider':beginDecider();break;
    case'reveal-and-play':
      if(['ready','revealed'].includes(session.phase)) break;
      hideScores();freezeClock();session.phase='revealed';session.locked=true;stopClue();
      if(live) effect('correct');
      if(!q()?.revealVideo) setRemoteReveal(q());
      render();emit();
      if(q()?.revealVideo) await playReveal();
      break;
    case'reveal-toggle':
      if(session.phase!=='revealed') break;
      if(!revealVideo.paused&&!revealVideo.ended) revealVideo.pause(); else await playReveal();
      break;
    case'start':await startQuestion();break;
    case'pause':pauseQuestion();render();emit();break;
    case'cue-skip':finishClue();break;
    case'stop-replay':stopClue();break;
    case'replay':await replayQuestion();break;
    case'hint':
      if(!canShowHint()) break;
      hideScores();session.showHint=!session.showHint;render();emit();break;
    case'reset-question':resetQuestion();break;
    case'next':case'prev':{
      const order=indices();
      const next=order.indexOf(session.index)+(action==='next'?1:-1);
      changeQuestion(order[next]);break;
    }
    case'undo':{
      const last=session.history.pop();
      if(last?.final) session.finalScores[last.i]=(session.finalScores[last.i]||0)-last.delta;
      else if(last && session.teams[last.i]) session.teams[last.i].score-=last.delta;
      render();emit();toast(last?plain('已撤銷最近一次調分','Last score change undone.'):plain('暫無調分紀錄','No score change to undo.'));break;
    }
    case'team-edit':{
      const names=prompt('每行一隊，可用 ｜ 加上曲風標籤。\nOne team per line. The genre tag after ｜ is optional.',session.teams.map(t=>t.genre?t.name+'｜'+t.genre:t.name).join('\n'));
      if(names===null) break;
      session.teams=names.split('\n').map(x=>x.trim()).filter(Boolean).map(line=>{
        const [name,genre]=line.split('｜');return{name:name.trim(),genre:genre?.trim()||'',score:0};
      });
      if(!session.teams.length) session.teams=newTeams();
      session.history=[];session.finalists=[];session.winners=[];session.finalScores={};
      render();emit();break;
    }
  }
});
document.addEventListener('change',e=>{
  if(e.target.id==='roundSelect'){
    enterRound(e.target.value);
    return;
  }
  if(e.target.id==='delta') session.delta=Math.min(1000,Math.max(1,+e.target.value||1));
  
});
document.addEventListener('keydown',e=>{
  if(live||view!=='host'||e.repeat||['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName)||e.target.isContentEditable||e.ctrlKey||e.metaKey||e.altKey) return;
  const key=e.key.toLowerCase();
  if(key==='x'||key==='c'){e.preventDefault();effect(key==='x'?'wrong':'correct');return;}
  let action={n:'next',arrowright:'next',p:'prev',arrowleft:'prev',a:'reveal-and-play',m:'reveal-toggle',h:'hint',r:'replay',
    s:['cue','cue-paused'].includes(session.phase)?'cue-skip':'stop-replay'}[key];
  if(e.code==='Space'&&!e.target.closest('button,a,summary')) action=['playing','cue'].includes(session.phase)?'pause':'start';
  if(!action) return;
  const button=document.querySelector(`.host-dock [data-action="${action}"]`);
  if(button&&!button.disabled&&!button.hidden){e.preventDefault();button.click();}
});
setInterval(()=>{
  if(view==='player') return;
  const run=roundRun();
  if(run.deadline!==null){
    const remaining=roundRemaining();
    const clock=$('#roundClock');
    if(clock) clock.textContent=formatClock(remaining);
    if(remaining===0){
      stopRound();
      if(view==='host')notifyRoundTime();
    }
  }
  if(deadline===null) return;
  session.remaining=Math.max(0,(deadline-Date.now())/1000);
  if(session.remaining===0) return expireQuestion();
  if(!session.hintDue&&session.remaining<=rules.QUESTION_SECONDS-rules.HINT_AT){
    session.hintDue=true;
    render();emit();
  }else{
    displayClock(session.remaining);
    channel?.postMessage({type:'clock',remaining:Math.ceil(session.remaining)});
  }
},120);
async function initialize(){
  if(live&&view==='host'){
    planner.restore(currentBank.finalRounds);
    selectInitialRound();
  }else if(view!=='player'){
    const initialRounds=()=>currentBank?.finalRounds??rules.defaults(questions);
    try {
      const saved=await loadFestivalOrder();
      const fresh=!(Array.isArray(saved?.questions)&&(Array.isArray(saved.rounds)||saved.order));
      if(fresh) planner.restore(initialRounds());
      else {
        const current=new Map(questions.map(item=>[String(item.id),item]));
        const outdated=currentBank?.revision&&saved.revision!==currentBank.revision;
        if(outdated&&currentBank.finalRounds){
          const rounds=currentBank.finalRounds;
          const publishedIds=new Set(rounds.flatMap(round=>round.questions));
          const publishedRounds=new Set(rounds.map(round=>round.id));
          const merged=new Map(saved.questions.map(item=>{
            const id=String(item.id);
            return [id,updateBundledQuestion(item,current.get(id))];
          }));
          for(const id of publishedIds) merged.set(id,{...merged.get(id),...current.get(id)});
          questions=[...merged.values()];
          const extraRounds=(Array.isArray(saved.rounds)?saved.rounds:[])
            .filter(round=>!publishedRounds.has(round.id))
            .map(round=>({...round,questions:round.questions.filter(id=>!publishedIds.has(String(id)))}));
          planner.restore([...rounds,...extraRounds]);
          await saveFestivalOrder({questions,rounds:planner.rounds(),revision:currentBank.revision});
        }else if(outdated){
          // Keep custom questions and let the newest published values win only for matching IDs.
          for(const item of saved.questions){
            const id=String(item.id), latest=current.get(id);
            current.set(id,latest?{...item,...latest}:item);
          }
          questions=[...current.values()];
          // The mixed-format release supersedes round assignments from the genre-based game.
          planner.restore(initialRounds());
        }else {
          questions=saved.questions.map(item=>updateBundledQuestion(item,current.get(String(item.id))));
          planner.restore(saved.rounds??saved.order);
          if(!planner.rounds().length) planner.restore(initialRounds());
        }
      }
    } catch {
      planner.restore(initialRounds());
      toast(plain('無法讀取已儲存的出題表，已載入預設場次。','Could not load the saved order. Default rounds loaded.'));
    }
    selectInitialRound();
  }
  render();
  if(view==='player')channel?.postMessage({type:'request'});
  else if(view==='host')emit();
}
function updateBundledReveal(item,latest) {
  if(!latest?.revealVideo||item.revealVideo===latest.revealVideo) return item;
  const clip=[latest.previousReveal,latest.revealClipBackup].find(previous=>
    previous&&item.revealVideo===previous.path)||latest.revealClipBackup;
  if(item.revealSourceUrl!==latest.revealSourceUrl&&item.revealSourceUrl!==clip?.source) return item;
  if(item.revealVideo&&item.revealVideo!==clip?.path) return item;
  if(!item.revealVideo&&(item.revealStartOriginal??item.revealIn)!==latest.revealStartOriginal) return item;
  const range={revealIn:latest.revealIn,revealOut:latest.revealOut};
  const base=clip?.alignedStart??(latest.revealSourceUrl===clip?.source?clip?.sourceStart:undefined);
  if(item.revealVideo&&base!=null&&(item.revealIn!==clip.start||item.revealOut!==clip.end)){
    const duration=latest.revealDuration;
    range.revealIn=Math.min(duration-.1,base+mediaPosition(item.revealIn));
    range.revealOut=Math.min(duration,Math.max(range.revealIn+.1,base+mediaPosition(item.revealOut??clip.end)));
  }
  return {...item,...range,revealVideo:latest.revealVideo,revealVideoName:latest.revealVideoName,revealSourceUrl:latest.revealSourceUrl,
    revealStartOriginal:latest.revealStartOriginal,revealDuration:latest.revealDuration,revealClipBackup:latest.revealClipBackup,
    revealWaveform:latest.revealWaveform};
}
function updateBundledClue(item,latest) {
  const previous=latest?.previousClue;
  if(!previous||!previous.paths.includes(item.audio)||
    (item.format!==latest.format&&item.format!==previous.format)) return item;
  const updated={...item};
  for(const field of ['audio','audioName','start','clip','sourceMediaUrl','cueStart','cueEnd']){
    updated[field]=latest[field];
  }
  if(item.artist===previous.artist) updated.artist=latest.artist;
  if(item.prompt===previous.prompt) updated.prompt=latest.prompt;
  if(item.hint===previous.hint) updated.hint=latest.hint;
  if(previous.format===item.format) updated.format=latest.format;
  if(previous.note===item.note&&latest.note) updated.note=latest.note;
  if(!item.editedAt||Date.parse(item.editedAt)<Date.parse(latest.editedAt)) updated.editedAt=latest.editedAt;
  return updated;
}
function updateBundledQuestion(saved,latest) {
  const migrated=updateBundledClue(updateBundledReveal(saved,latest),latest);
  const previous=latest?.previousCredits;
  const item=migrated.songLanguages==null&&latest?.songLanguages?.length&&
    (migrated.song===latest.song||migrated.song===previous?.song)?
    {...migrated,songLanguages:latest.songLanguages}:migrated;
  if(!previous||(item.song!==previous.song&&item.song!==latest.song)) return item;
  const song=item.song===previous.song?latest.song:item.song;
  const artist=(item.artist??'')===previous.artist?latest.artist:item.artist;
  if(song===item.song&&artist===item.artist) return item;
  const editedAt=(Date.parse(item.editedAt)||0)>Date.parse(latest.editedAt)?item.editedAt:latest.editedAt;
  return {...item,song,artist,editedAt};
}
const desk=live&&window.createLiveDesk({session,rules,planner,q,indices,questions,roundRun,roundRemaining,formatClock,
  scoreButton,syncScores,esc,render,emit,toast,isFinal,stopRound,resetQuestion,enterRound,finishRound,startQuestion,pauseQuestion,
  beginRound,hasLiveClue,clueLength,audio,revealVideo,playReveal,stopClue,effect,canShowHint,questionTypeLabels,view});
initialize();

})();

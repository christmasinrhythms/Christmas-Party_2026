/* Performance view. The original desk owns playback, projection and both clocks. */
window.createLiveDesk=function(api){
  'use strict';
  const {session:s,planner,q,indices,questions,roundRun,roundRemaining,formatClock,esc,
    render,emit,toast,isFinal,stopRound,resetQuestion,enterRound,finishRound,startQuestion,
    pauseQuestion,hasLiveClue,clueLength,audio,revealVideo,playReveal,effect,canShowHint,
    questionTypeLabels,view}=api;
  if(view==='player'){
    document.title='聖誕估歌祭 · 大螢幕';
    document.addEventListener('dblclick',e=>{
      if(!e.target.closest('button')&&!document.fullscreenElement)document.documentElement.requestFullscreen().catch(()=>{});
    });
    return {};
  }
  const $=selector=>document.querySelector(selector);
  const paths={
    screen:'M3 4h18v13H3z M8 21h8 M12 17v4',play:'M6 3l14 9-14 9z',
    pause:'M8 4v16M16 4v16',hint:'M9 17c0-3-4-3-4-8a7 7 0 1 1 14 0c0 5-4 5-4 8H9zm1 4h4',
    replay:'M3 10A9 9 0 1 1 5 18 M3 4v6h6',next:'M3 12h18m-8-8 8 8-8 8',
    prev:'M21 12H3m8-8-8 8 8 8',no:'M5 5l14 14M19 5 5 19',yes:'M3 12l6 6L21 5',
    flag:'M5 22V3c4-3 10 3 15 0v11c-5 3-11-3-15 0',list:'M3 5h1m4 0h13M3 12h1m4 0h13M3 19h1m4 0h13'
  };
  const icon=name=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
  const pad=n=>String(n).padStart(2,'0');
  let projection;
  function openPlayer(url){
    if(projection&&!projection.closed){projection.focus();emit();return}
    projection=window.open(url,'festival-live-screen','popup,width=1280,height=720');
    if(!projection)return toast('請允許彈出視窗，再開啟大螢幕');
    emit();
  }
  function teams(){
    return s.teams.map((team,i)=>({...team,i,score:isFinal()?(s.finalScores[i]||0):team.score}))
      .filter(t=>!isFinal()||!s.finalists.length||s.finalists.includes(t.i));
  }
  function score(i,delta){
    const t=teams().find(t=>t.i===i);
    if(!t||t.score+delta<0||s.phase==='round-ended')return;
    if(isFinal())s.finalScores[i]=t.score+delta;
    else s.teams[i].score+=delta;
    const el=$('[data-team="'+i+'"]');
    el.querySelector('b').textContent=t.score+delta;
    el.classList.toggle('scored',t.score+delta>0);
    api.syncScores();
    el.animate([{background:'#f9cb75',color:'#172523'},{}],{duration:400});
  }
  function scores(){
    const eligible=new Map(teams().map(t=>[t.i,t]));
    return s.teams.map((_,i)=>{
      const t=eligible.get(i);
      return `<button data-team="${i}" title="第 ${i+1} 隊 · 按一下加分，右鍵或 Shift 加按減分" class="${t?.score?'scored':''}" ${!t||s.phase==='round-ended'?'disabled':''}><span>${pad(i+1)} 隊</span><b>${t?t.score:'–'}</b></button>`;
    }).join('');
  }
  function key(action,label,symbol,shortcut,disabled=false,extra=''){
    return `<button class="pad ${symbol}" data-action="${action}" ${disabled?'disabled':''} ${extra}>${icon(symbol)}<strong>${label}</strong>${shortcut?`<kbd>${shortcut}</kbd>`:''}</button>`;
  }
  const types={Music:'聽歌',Lyric:'歌詞',Emoji:'Emoji',Image:'圖片'};
  function queue(order){
    return order.map((id,k)=>{
      const item=questions[id],now=id===s.index;
      return `<button data-select="${id}" data-question-id="${esc(item.id)}" ${now?'aria-current="step"':''} ${['round-ended','intro'].includes(s.phase)?'disabled':''}>
      <span class="num">${now?icon('play'):pad(k+1)}</span><span class="track"><b>${esc(item.song)}</b><small>${esc(item.artist)}</small></span>
      <span data-type="${esc(item.format)}">${esc(types[item.format]||item.format)}</span></button>`;
    }).join('');
  }
  function markup(){
    const order=indices(),pos=order.indexOf(s.index),phase=s.phase;
    const intro=phase==='intro',ended=phase==='round-ended',ready=phase==='ready',answer=phase==='revealed';
    const active=canShowHint(),running=['cue','playing'].includes(phase);
    const mainLabel=ready?(roundRun().started?'開始出題':'開始本回合'):intro?'倒數 '+s.count:
      answer?(revealVideo.paused?'播放 MV':'暫停 MV'):phase==='ended'?'時間到':running?'暫停':'繼續';
    const status=({ready:'等待開始',intro:'倒數中',cue:'播放題目','cue-paused':'播放暫停',playing:'作答中',paused:'已暫停',ended:'時間到',revealed:'已開估','round-ended':'已結算'})[phase];
    const rounds=planner.rounds().map((r,i)=>`<button data-round="${i}" aria-pressed="${s.roundId===r.id}">${i?'第二輪':'第一輪'}</button>`).join('');
    return `<section class="console">
      <section class="deck">
        <div class="round-line"><div class="switch">${rounds}</div><button data-action="open-player">${icon('screen')}開啟大螢幕</button></div>
        <div class="meters">
          <div><small>回合倒數</small><b id="roundClock">${formatClock(roundRemaining())}</b></div>
          <div><small>第 ${pos+1} 題 · ${esc(questionTypeLabels[q().format]?.[0]||q().format)}</small><b id="state" data-phase="${phase}">${status}</b></div>
          <div><small id="timeLabel">${phase.startsWith('cue')?'片段剩餘':answer?'MV 剩餘':'作答倒數'}</small><b id="clock">${Math.ceil(s.remaining)}<small>秒</small></b></div>
        </div>
        ${ended?results():`<div class="pads">
          ${key('transport',mainLabel,running||answer&&!revealVideo.paused?'pause':'play','Space',intro||phase==='ended'||answer&&!q().revealVideo)}
          ${key('hint',s.showHint?'收起提示':'提示','hint','H',!active||!(q().hint||q().hintImage),'aria-pressed="'+s.showHint+'"')}
          ${key('restart',answer?'重播 MV':'重播','replay','B',!active&&!answer||answer&&!q().revealVideo)}
          ${key('wrong','答錯','no','X',!active)}
          ${key('reveal-and-play','答對','yes','C',!active)}
          ${key('prev','上一題','prev','←',intro||pos===0)}
          ${key('next','下一題','next','→',intro||pos===order.length-1)}
        </div>
        <div class="foot">${api.scoreButton()}<span>按隊號加 1 分 · 右鍵減 1 分</span><button data-action="settle" ${intro?'disabled':''}>${icon('flag')}完結本回合</button></div>`}
      </section>
      <aside class="order"><div class="heading">${icon('list')}題目順序 <small>${pad(pos+1)} / ${order.length}</small></div>
      <div class="desk-queue-list">${queue(order)}</div></aside>
      <aside class="score-strip" aria-label="隊伍積分"><strong>積分</strong>${scores()}</aside>
    </section>`;
  }
  function results(){
    return `<section class="settlement"><h2>${isFinal()?'總決賽':'第一輪'}積分</h2>
      <div>${teams().sort((a,b)=>b.score-a.score).map(t=>`<span>${t.name}<b>${t.score}</b></span>`).join('')}</div>
      <footer><button data-action="resume">返回本輪</button><button data-action="scoreboard">${s.scoresPublic?'收起分數':'大螢幕顯示分數'}</button></footer>
    </section>`;
  }
  // A tied cut-off must never eliminate a team on the basis of its number.
  function settle(){
    const sorted=teams().sort((a,b)=>b.score-a.score);
    const n=isFinal()?3:6;
    const cutoff=sorted[n-1].score;
    const tie=sorted[n]?.score===cutoff;
    const selected=sorted.filter(t=>t.score>cutoff||(!tie&&t.score===cutoff)).map(t=>t.i);
    const d=document.createElement('dialog');
    d.innerHTML=`<h2>確認完結${isFinal()?'總決賽':'第一輪'}？</h2><p>${tie?'同分隊伍由主持揀選，亦可先結算分數。':'已按分數排序，請核對名單。'}</p>
      <div>${sorted.map(t=>`<button data-pick="${t.i}" ${!tie||t.score!==cutoff?'disabled':''} aria-pressed="${selected.includes(t.i)}">${t.name} <b>${t.score}</b></button>`).join('')}</div>
      <p id="chosen"></p><footer><button id="cancel">繼續本輪</button><button id="confirm">確認結算</button></footer>`;
    document.body.append(d);
    const count=()=>d.querySelector('#chosen').textContent=(isFinal()?'勝出':'晉級')+'隊伍　'+selected.length+' / '+n;
    count();
    d.onclick=e=>{
      const b=e.target.closest('button');
      if(!b||b.disabled)return;
      if(b.id==='cancel')return d.close();
      if(b.id==='confirm'){
        if(isFinal())s.winners=selected.length===n?selected:[];
        else s.finalists=selected.length===n?selected:[];
        d.close();finishRound();return;
      }
      const i=+b.dataset.pick,index=selected.indexOf(i);
      if(index!==-1)selected.splice(index,1);
      else if(selected.length<n)selected.push(i);
      b.setAttribute('aria-pressed',String(selected.includes(i)));count();
    };
    d.onclose=()=>d.remove();d.showModal();d.querySelector('#cancel').focus();
  }
  function tick(){
    const clock=$('#clock');
    if(!clock)return;
    const mv=s.phase==='revealed';
    if(mv||s.phase.startsWith('cue')){
      const item=q(),remaining=mv?(item.revealOut??revealVideo.duration)-(revealVideo.currentTime||item.revealIn||0):
        clueLength(item)+Number(item.start||0)-(audio.currentTime||item.start||0);
      const value=Number.isFinite(remaining)?Math.max(0,Math.ceil(remaining)):'–';
      if(clock.firstChild.nodeValue!==String(value))clock.firstChild.nodeValue=value;
    }
    if(mv){
      const b=$('[data-action="transport"]'),paused=revealVideo.paused;
      if(b.classList.contains('play')!==paused){
        b.classList.toggle('play',paused);b.classList.toggle('pause',!paused);
        b.querySelector('strong').textContent=paused?'播放 MV':'暫停 MV';
        b.querySelector('path').setAttribute('d',paths[paused?'play':'pause']);
      }
    }
  }
  setInterval(tick,180);
  let hintTimer;
  function afterRender(){
    if(!s.showHint||!canShowHint()){
      clearTimeout(hintTimer);hintTimer=null;
    }else if(!hintTimer){
      hintTimer=setTimeout(()=>{
        hintTimer=null;
        if(s.showHint&&canShowHint()){s.showHint=false;render();emit();}
      },3000);
    }
    tick();
    if(s.hintDue&&!s.showHint&&canShowHint())$('[data-action=hint]').classList.add('due');
  }
  const handlers={
    transport(){
      if(s.phase==='revealed')return revealVideo.paused?playReveal():revealVideo.pause();
      if(['playing','cue'].includes(s.phase)){pauseQuestion();stopRound();render();emit();}
      else startQuestion();
    },
    'repeat-question'(){
      if(canShowHint()||s.phase==='revealed')resetQuestion('ready',true);
    },
    restart(){
      if(s.phase==='revealed'){
        revealVideo.currentTime=Number(q().revealIn||0);return playReveal();
      }
      resetQuestion('ready',true);
    },
    settle,
    resume(){roundRun().closed=false;resetQuestion();},
    switchRound(i){
      const id=planner.rounds()[i].id;
      if(id===s.roundId)return;
      roundRun().last=s.index;
      enterRound(id);
      if(roundRun().last!=null){s.index=roundRun().last;resetQuestion(roundRun().closed?'round-ended':'ready');}
    }
  };
  document.addEventListener('contextmenu',e=>{
    const t=e.target.closest('[data-team]');if(!t)return;
    e.preventDefault();score(+t.dataset.team,-1);
  });
  document.addEventListener('click',e=>{
    const b=e.target.closest('#app button');if(!b||b.disabled)return;
    const {team,round,action}=b.dataset;
    if(team!==undefined)score(+team,e.shiftKey?-1:1);
    else if(round!==undefined)handlers.switchRound(+round);
    else if(Object.hasOwn(handlers,action))handlers[action]();
    else return;
    e.stopImmediatePropagation();
  },true);
  document.addEventListener('keydown',e=>{
    if(e.altKey||e.ctrlKey||e.metaKey||$('dialog[open]'))return;
    const action=({KeyC:'reveal-and-play',KeyX:'wrong',KeyB:'restart',KeyR:'repeat-question',KeyH:'hint',Space:'transport',
      ArrowLeft:'prev',ArrowRight:'next',Comma:'prev',Period:'next'})[e.code]||({'。':'next','，':'prev'})[e.key];
    if(!action)return;
    e.preventDefault();
    if(action==='repeat-question'){if(!e.repeat)handlers[action]();return;}
    const b=$('[data-action="'+action+'"]');
    if(!e.repeat&&b&&!b.disabled){b.click();$('[data-action="'+action+'"]')?.animate([{filter:'brightness(1.45)'},{}],{duration:200});}
  });
  return {markup,afterRender,openPlayer,teams};
};

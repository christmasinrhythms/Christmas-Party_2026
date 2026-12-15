/* Local running order. Every round has a stable ID, editable settings and its own queue. */
window.createFestivalPlanner = function ({questions, drawFields, fieldValues, optionLabel, esc, render, toast, confirmOrder, editQuestion}) {
  const label = window.festivalLabel;
  const message = window.festivalText;
  const rules = window.festivalRules;
  let draft = [];
  let locked = [];
  let destination = '';
  let dragged = '';
  let saving = false;
  let editing = null;
  let removing = '';
  let poolQuery = '';
  let drawing='';
  let stopDraw=null;
  const drawSettings=new Map();
  const lookup = id => questions().find(question => String(question.id) === id);
  const signatures=new WeakMap();
  const clean=value=>String(value||'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
  const songIdentity=item=>clean(item.song||item.answer).replace(/[\p{P}\s]/gu,'')||identity(item);
  function identity(item) {
    if(signatures.has(item)) return signatures.get(item);
    const prompt=clean(item.prompt);
    const signature=JSON.stringify([prompt,clean(item.answer),prompt?'':item.image||'']);
    signatures.set(item,signature);
    return signature;
  }
  const getRound = id => draft.find(round=>round.id===id);
  const locations = id => draft.find(round=>round.questions.includes(id));
  const availableFor = (item,round) => Boolean(item&&round&&(!round.genre||item.category===round.genre));
  const assigned = () => draft.flatMap(round=>round.questions);
  const changed = () => JSON.stringify(draft)!==JSON.stringify(locked);
  const genres = () => [...new Set(questions().map(item=>item.category).filter(Boolean))];
  const kindLabel = kind => kind==='final'?label('決賽','Final'):label('初賽','Qualifier');
  const questionTitle = item => {
    const name=item.song||item.answer;
    return `<button type="button" class="plan-song" data-plan-question="${esc(item.id)}" aria-haspopup="dialog" aria-label="${esc(message(`編輯 ${name}`,`Edit ${name}`))}"><b>${esc(name)}</b><span aria-hidden="true">✎</span></button>`;
  };

  function place(id,key,before='') {
    const round=getRound(key);
    const item=lookup(id);
    if(saving||!round||!item||before===id) return;
    if(!availableFor(item,round)) return toast(message('此場次已設定曲風篩選。','This round is filtered by genre.'));
    if(assigned().some(other=>other!==id&&lookup(other)&&identity(lookup(other))===identity(item))){
      return toast(message('相同題目已排入出題表。','This question is already scheduled.'));
    }
    const from=locations(id);
    if(from) from.questions=from.questions.filter(value=>value!==id);
    const at=round.questions.indexOf(before);
    round.questions.splice(at<0?round.questions.length:at,0,id);
    destination=key;
    refresh();
  }

  function refresh() {
    stopDraw?.();
    const pool=document.querySelector('.plan-pool-list');
    const top=pool?.scrollTop||0;
    const queueOffsets=new Map([...document.querySelectorAll('.plan-round')].map(zone=>[
      zone.dataset.planZone, zone.querySelector('.plan-order').scrollTop
    ]));
    const editor=document.querySelector('#planRoundEditor');
    const values=editor?.dataset.roundKey===editing?new FormData(editor):null;
    const activeElement=document.activeElement;
    const focused=activeElement?.dataset;
    const removedRow=focused?.planRemove?activeElement.closest('li'):null;
    const adjacentRow=removedRow?.nextElementSibling||removedRow?.previousElementSibling;
    render();
    const nextEditor=document.querySelector('#planRoundEditor');
    if(values&&nextEditor){
      for(const [key,value] of values) nextEditor.elements[key].value=value;
    }
    const nextPool=document.querySelector('.plan-pool-list');
    if(nextPool) nextPool.scrollTop=top;
    for(const zone of document.querySelectorAll('.plan-round')){
      zone.querySelector('.plan-order').scrollTop=queueOffsets.get(zone.dataset.planZone)||0;
    }
    if(focused?.roundMove||focused?.planMove) {
      const isRound=!!focused.roundMove;
      const moveKey=isRound?'roundMove':'planMove';
      const idKey=isRound?'roundId':'planId';
      const buttons=[...document.querySelectorAll(isRound?'[data-round-move]':'[data-plan-move]')]
        .filter(button=>button.dataset[idKey]===focused[idKey]&&!button.disabled);
      (buttons.find(button=>button.dataset[moveKey]===focused[moveKey])||buttons[0])?.focus();
    }else if(focused?.planAdd||focused?.planRemove){
      const adjacent=[...document.querySelectorAll('[data-plan-remove]')]
        .find(button=>button.dataset.planRemove===adjacentRow?.dataset.planDrag);
      (adjacent||document.querySelector('#planSearch')||document.querySelector('#planTarget'))?.focus({preventScroll:true});
    }
  }

  function validate() {
    const seen=new Set();
    for(const round of draft) {
      let audioCount=0;
      for(const id of round.questions) {
        const item=lookup(id);
        if(!availableFor(item,round)) return message('請移除失效或不符合曲風的題目。','Remove unavailable questions or those outside the round’s genre.');
        const signature=identity(item);
        if(seen.has(signature)) return message('出題表有重複題目。','The running order contains duplicates.');
        seen.add(signature);
        if(round.id==='festival-r1'){
          if(rules.isMusic(item)) audioCount++;
        }
      }
      if(round.id==='festival-r1' && audioCount < Math.ceil(round.questions.length * rules.MUSIC_SHARE)) {
        return message('第一輪至少 70% 要是可播音樂的題目。','At least 70% of Round 1 must play music.');
      }
    }
    return '';
  }

  function checkEdit(item) {
    const id=String(item.id);
    for(const schedule of [draft,locked]) {
      const round=schedule.find(entry=>entry.questions.includes(id));
      if(!round) continue;
      if(!availableFor(item,round)) return message('改曲風前，請先從受曲風限制的場次移除此題並確認。','Remove the question from the genre-filtered round and confirm before changing its genre.');
      const duplicate=schedule.flatMap(entry=>entry.questions).some(other=>other!==id&&lookup(other)&&identity(lookup(other))===identity(item));
      if(duplicate) return message('修改後會和已編排的題目重複。','This edit would duplicate a scheduled question.');
    }
    return '';
  }

  function queue(roundId) {
    const ids=locked.find(round=>round.id===roundId)?.questions||[];
    return ids.map(id=>questions().findIndex(q=>String(q.id)===id)).filter(index=>index>=0);
  }

  function roundEditor(round) {
    const current=round||{title:'',kind:'qualifier',genre:''};
    const options=[...new Set([...genres(),current.genre].filter(Boolean))];
    return `<form class="plan-round-editor panel" id="planRoundEditor" data-round-key="${esc(editing)}">
      <h2>${round?label('編輯場次','Edit round'):label('新增場次','New round')}</h2>
      <div class="plan-round-fields">
        <label>${label('場次名稱','Round name')}<input id="planRoundName" name="title" maxlength="48" value="${esc(current.title)}" required></label>
        <label>${label('場次類型','Round type')}<select name="kind">
          <option value="qualifier" ${current.kind==='qualifier'?'selected':''}>初賽 · Qualifier</option>
          <option value="final" ${current.kind==='final'?'selected':''}>決賽 · Final</option>
        </select></label>
        <label>${label('曲風篩選','Genre filter')}<select name="genre">
          <option value="">不限曲風 · Any genre</option>
          ${options.map(genre=>`<option value="${esc(genre)}" ${current.genre===genre?'selected':''}>${esc(genre)}</option>`).join('')}
        </select></label>
      </div>
      <div class="actions"><button type="submit" class="primary">${round?label('儲存場次','Save round'):label('建立場次','Create round')}</button>
      <button type="button" data-round-edit-cancel>${label('取消','Cancel')}</button></div>
    </form>`;
  }

  function markup() {
    if(!getRound(destination)) destination=draft[0]?.id||'';
    const target=getRound(destination);
    const total=assigned().length;
    const pool=questions().filter(item=>!locations(String(item.id)));
    const count=n=>label(`${n} 題`,`${n} ${n===1?'question':'questions'}`);
    const pending=changed();
    const status=pending?label('有變更待確認','Changes to confirm'):draft.length?label('次序已確認','Order confirmed'):label('先新增場次','Create a round first');
    return `<div class="planner-toolbar"><section class="planner-heading"><div><h1>${label('編排出題','Running order')}</h1>
      <p class="ui-copy">${label('拖曳或按「加入」編排題序。按歌名可編輯題目。','Drag questions or select Add to set the order. Select a song title to edit it.')}</p></div>
      <div class="actions"><button data-action="library">${label('返回題庫','Back to bank')}</button>
        <button data-round-edit="new">${label('＋ 新增場次','Add round')}</button>
        <button class="primary" data-plan-action="confirm" ${saving||(!draft.length&&!changed())?'disabled':''}>${label('確認出題','Confirm order')}</button>
      </div></section>
      <div class="planner-status" role="status" data-pending="${pending}">${label(`已排 ${total} 題`,`${total} scheduled`)} ${status}</div><div id="planFeedback" role="status"></div></div>
      <div class="planner-grid">
        <aside class="panel plan-pool"><div class="panel-heading"><h2>${label('未編排題目','Unscheduled questions')}</h2><span class="badge" id="planPoolCount" role="status">${count(pool.length)}</span></div>
          <label>${label('加入至','Add to')}<select id="planTarget" ${target?'':'disabled'}>
            ${target?draft.map(round=>`<option value="${esc(round.id)}" ${round.id===destination?'selected':''}>${esc(round.title)}</option>`).join(''):`<option>${message('先建立場次','Create a round first')}</option>`}
          </select></label>
          ${pool.length?`<label for="planSearch">${label('搜尋未編排題目','Search unscheduled questions')}<input id="planSearch" type="search" placeholder="歌名、曲風或題型" value="${esc(poolQuery)}" aria-controls="planPoolList"></label>`:''}
          <div class="plan-pool-list" id="planPoolList" tabindex="0" role="region" aria-label="未編排題目 · Unscheduled questions">${pool.map(item=>{
            const name=item.song||item.answer;
            const add=target?message(`加入 ${name} 至 ${target.title}`,`Add ${name} to ${target.title}`):message(`加入 ${name}`,`Add ${name}`);
            const searchable=[name,item.artist,item.category,item.format,item.difficulty].join(' ').normalize('NFKC').toLowerCase();
            return `<div class="plan-item" draggable="true" data-plan-drag="${esc(item.id)}" data-plan-find="${esc(searchable)}"><div>${questionTitle(item)}<small>${[item.category,item.format,item.difficulty].filter(Boolean).map(esc).join(' · ')}</small></div><button aria-label="${esc(add)}" data-plan-add="${esc(item.id)}" ${!availableFor(item,target)?'disabled':''}>${label('加入','Add')}</button></div>`;
          }).join('')||`<p class="muted">${label('題目已全部編排。','All questions are scheduled.')}</p>`}<p id="planNoMatches" class="muted" hidden>${label('找不到題目。試試其他歌名或曲風。','No matches. Try another title or genre.')}</p></div>
        </aside>
        <div class="plan-lists">${editing==='new'?roundEditor():''}
          ${!draft.length&&editing===null?`<section class="panel plan-round-empty">
            <h2>${label('尚未建立場次','No rounds yet')}</h2>
            <p class="ui-copy">${label('場次名稱可自由設定。只有設定曲風篩選時，才會限制可加入的題目。','Name rounds freely. Add a genre filter only when you want to limit eligible questions.')}</p>
            <button class="primary" data-round-edit="new">${label('新增第一個場次','Add first round')}</button>
          </section>`:''}
          ${draft.map((round,index)=>roundMarkup(round,index,count)).join('')}
        </div>
      </div>`;
  }

  function roundMarkup(round,index,count) {
    const id=esc(round.id);
    return `<section class="panel plan-round" data-plan-zone="${id}">
      <div class="panel-heading">
        <div><span class="plan-round-label">${index+1}. ${kindLabel(round.kind)}</span>
          <h2>${esc(round.title)}</h2>
          ${round.genre?`<div class="muted plan-genre-filter">${label('曲風篩選','Genre filter')} · ${esc(round.genre)}</div>`:''}
        </div>
        <span class="badge">${count(round.questions.length)}</span>
      </div>
      <div class="plan-folder-actions">
        <button data-round-edit="${id}">${label('編輯場次','Edit round')}</button>
        <button data-round-move="-1" data-round-id="${id}" aria-label="${esc(message(`上移場次 ${round.title}`,`Move ${round.title} up`))}" ${index===0?'disabled':''}>↑</button>
        <button data-round-move="1" data-round-id="${id}" aria-label="${esc(message(`下移場次 ${round.title}`,`Move ${round.title} down`))}" ${index===draft.length-1?'disabled':''}>↓</button>
        <button class="danger" data-round-remove="${id}">${label('刪除場次','Delete round')}</button>
      </div>
      ${editing===round.id?roundEditor(round):''}
      ${removing===round.id?`<div class="plan-round-delete" role="group">
        <p class="ui-copy">${label('刪除場次後，已排題目會回到可編排清單。','Questions in this round go back to the available list.')}</p>
        <button class="danger" data-round-delete="${id}">${label('確認刪除','Delete round')}</button>
        <button data-round-delete-cancel>${label('取消','Cancel')}</button>
      </div>`:''}
      <div class="plan-tools">
        <button data-plan-random="${id}" aria-expanded="${drawing===round.id}" ${drawing===round.id?'aria-controls="planRandomForm"':''}>${label('隨機出題','Random draw')}</button>
        <button data-plan-export="${id}" ${round.questions.length?'':'disabled'}>${label('匯出本場','Export round')}</button>
      </div>
      ${drawing===round.id?drawMarkup(round):''}
      <ol class="plan-order" ${round.questions.length?'tabindex="0"':''} aria-label="${esc(message(`${round.title}題目順序`,`Question order for ${round.title}`))}">${round.questions.map((questionId,index)=>{
        const item=lookup(questionId);
        const i=index+1;
        return `<li class="plan-item" draggable="true" data-plan-drag="${esc(questionId)}" data-plan-before="${esc(questionId)}">
          <span class="plan-number">${i}</span>
          <div>${item?questionTitle(item):`<b>${label('題目已移除','Question unavailable')}</b>`}
            <small class="plan-question-meta">${item?`<span class="question-type-badge" data-type="${esc((item.format||'Word').toLowerCase())}">${esc(optionLabel('format',item.format||'Word'))}</span>
              ${!round.genre&&item.category?`<span>${esc(item.category)}</span>`:''}`:label('請移除這題','Remove this question')}</small></div>
          <div class="plan-reorder">
            <button aria-label="${esc(message(`上移第 ${i} 題`,`Move question ${i} up`))}" data-plan-move="-1" data-plan-id="${esc(questionId)}" ${index===0?'disabled':''}>↑</button>
            <button aria-label="${esc(message(`下移第 ${i} 題`,`Move question ${i} down`))}" data-plan-move="1" data-plan-id="${esc(questionId)}" ${i===round.questions.length?'disabled':''}>↓</button>
            <button aria-label="${esc(message(`移除第 ${i} 題`,`Remove question ${i}`))}" data-plan-remove="${esc(questionId)}">${label('移除','Remove')}</button>
          </div></li>`;
      }).join('')}</ol>
      <div class="plan-drop">${round.questions.length?label('拖到這裡加至最後','Drop to add at the end'):label('拖題目到這裡','Drop questions here')}</div>
    </section>`;
  }

  function editRound(form) {
    if(saving) return;
    const title=form.elements.title.value.trim();
    if(!title) {
      form.elements.title.focus();
      return toast(message('請輸入場次名稱。','Enter a round name.'));
    }
    const name=value=>value.normalize('NFKC').toLowerCase();
    if(draft.some(round=>round.id!==editing&&name(round.title)===name(title))){
      return toast(message('已有同名場次。','A round with this name already exists.'));
    }
    const round=getRound(editing);
    const values={title,kind:form.elements.kind.value,genre:form.elements.genre.value};
    if(round?.questions.some(id=>!availableFor(lookup(id),values))){
      return toast(message('請先移除不符合新曲風的題目。','Remove questions outside the new genre first.'));
    }
    if(round) Object.assign(round,values);
    else {
      destination=crypto.randomUUID();
      draft.push({id:destination,...values,questions:[]});
    }
    editing=null;
    refresh();
  }

  function move(list,from,step){
    const to=from+step;
    if(from<0||to<0||to>=list.length) return;
    [list[to],list[from]]=[list[from],list[to]];
    refresh();
  }

  function settingsFor(round) {
    if(!drawSettings.has(round.id)){
      drawSettings.set(round.id,{total:Math.min(questions().length,round.questions.length+3),mode:'keep',criteria:[]});
    }
    return drawSettings.get(round.id);
  }

  function drawOptions(round,field) {
    if(!field) return [];
    const [key,,,fallback]=field;
    return [...new Set(questions().filter(item=>availableFor(item,round)).flatMap(item=>fieldValues(item,key,fallback)))]
      .map(value=>({value,label:optionLabel(key,value)}))
      .sort((left,right)=>left.label.localeCompare(right.label,'zh-HK',{numeric:true}));
  }

  function drawMarkup(round) {
    const settings=settingsFor(round);
    const availableFields=drawFields().filter(([key])=>!settings.criteria.some(criterion=>criterion.key===key));
    return `<form id="planRandomForm" class="plan-draw">
      <div class="plan-draw-heading"><h3>${label('隨機出題設定','Random draw settings')}</h3>
      <span class="muted">${label(`已排 ${round.questions.length} 首`,`${round.questions.length} scheduled`)}</span></div>
      <div class="plan-draw-controls">
        <label>${label('本場總題數（首）','Total songs in round')}<input id="drawTotal" name="total" type="number" min="1" step="1" max="${questions().length}" value="${esc(settings.total)}" required></label>
        <label>${label('已排題目','Scheduled questions')}<select name="mode">
          <option value="keep" ${settings.mode==='keep'?'selected':''}>保留並補題 · Keep and top up</option>
          <option value="replace" ${settings.mode==='replace'?'selected':''}>重新抽選本場 · Redraw this round</option>
        </select></label>
        <label>${label('加入分配條件','Add criterion')}<select name="addCriterion" ${availableFields.length?'':'disabled'}>
          <option value="">${availableFields.length?'選擇分類 · Select category':'已加入所有分類 · All criteria added'}</option>
          ${availableFields.map(([key,zh,en])=>`<option value="${esc(key)}">${esc(message(zh,en))}</option>`).join('')}
        </select></label>
      </div>
      ${settings.criteria.map(criterion=>drawCriterionMarkup(round,criterion)).join('')}
      <p class="plan-draw-feedback" id="planDrawFeedback" role="status"></p>
      <div class="actions"><button class="primary" type="submit">${label('開始抽題','Draw questions')}</button>
        <button type="button" data-draw-close>${label('關閉','Close')}</button></div>
    </form>`;
  }

  function drawCriterionMarkup(round,criterion) {
    const field=drawFields().find(([key])=>key===criterion.key);
    const [key,zh,en]=field;
    const options=drawOptions(round,field);
    return `<section class="plan-draw-criterion" data-draw-criterion="${esc(key)}" aria-labelledby="draw-title-${esc(key)}">
      <div class="plan-draw-heading"><h4 id="draw-title-${esc(key)}">${label(zh,en)}</h4>
        <button type="button" data-criterion-remove aria-label="${esc(message(`移除 ${zh} 條件`,`Remove ${en} criterion`))}">${label('移除條件','Remove criterion')}</button></div>
      <div class="plan-draw-quotas">${criterion.rows.map((row,index)=>`<div class="plan-draw-quota">
        <label>${label('分類','Category')}<select name="${esc(key)}-value-${index}" data-draw-value="${index}" required>
          <option value="">請選擇 · Select</option>
          ${options.map(option=>`<option value="${esc(option.value)}" ${option.value===row.value?'selected':''}>${esc(option.label)}</option>`).join('')}
        </select></label>
        <label>${label('比例 %','Share %')}<input name="${esc(key)}-percent-${index}" type="number" min="1" max="100" step="1" value="${esc(row.percent)}" required></label>
        <output data-draw-count="${index}" for="drawTotal">—</output>
        <button type="button" data-draw-remove="${index}" aria-label="${esc(message(`移除${zh}比例 ${index+1}`,`Remove ${en} share ${index+1}`))}">×</button>
      </div>`).join('')}</div>
      <div class="plan-draw-remainder"><span data-draw-remainder></span>
        <button type="button" data-draw-add ${criterion.rows.length>=options.length?'disabled':''}>${label('＋ 新增比例','Add share')}</button></div>
    </section>`;
  }

  function drawPreview(form,settings) {
    const total=Number(settings.total);
    const whole=Number.isInteger(total)&&total>0&&total<=questions().length;
    const tables=settings.criteria.map(criterion=>{
      const section=form.querySelector(`[data-draw-criterion="${criterion.key}"]`);
      const percents=criterion.rows.map(row=>Number(row.percent));
      const sum=percents.reduce((value,percent)=>value+percent,0);
      const valid=sum<=100&&percents.every(percent=>Number.isInteger(percent)&&percent>=0);
      const counts=whole&&valid?rules.quotaCounts(total,[...percents,100-sum]):null;
      section.querySelector('[data-draw-remainder]').textContent=sum>100?message('比例合計超過 100%。','Shares exceed 100%.'):
        message(`其他類別 ${100-sum}%${counts?` · ${counts.at(-1)} 首`:''}`,`Other categories ${100-sum}%${counts?` · ${counts.at(-1)} songs`:''}`);
      section.querySelectorAll('[data-draw-count]').forEach((output,index)=>{
        output.textContent=counts?message(`${counts[index]} 首`,`${counts[index]} songs`):'—';
      });
      return counts;
    });
    return whole&&tables.every(Boolean)?tables:null;
  }

  function groupDrawSongs(items,optionsFor) {
    const firstSongByQuestion=new Map();
    const aliases=new Map();
    const original=song=>{
      while(aliases.has(song)) song=aliases.get(song);
      return song;
    };
    for(const item of items){
      const song=songIdentity(item);
      const key=identity(item);
      if(!firstSongByQuestion.has(key)) firstSongByQuestion.set(key,song);
      const current=original(song);
      const known=original(firstSongByQuestion.get(key));
      if(current!==known) aliases.set(current,known);
    }
    const groups=new Map();
    for(const item of items){
      const key=original(songIdentity(item));
      if(!groups.has(key)) groups.set(key,{fixed:false,options:[]});
      groups.get(key).options.push(...optionsFor(item));
    }
    return [...groups.values()];
  }

  function drawMatchingSongs(groups,counts,total,fixedCount,minimum,multiple) {
    if(!multiple){
      const single=groups.map(group=>({...group,options:group.options.map(({item,buckets})=>({item,bucket:buckets[0]}))}));
      return rules.drawRound(single,counts,fixedCount,minimum);
    }
    const shuffled=rules.randomOrder(groups).map(group=>({...group,options:rules.randomOrder(group.options)}));
    return new Promise(resolve=>{
      const worker=new Worker('festival-quotas.js?v=multi-criteria-20261211');
      const finish=result=>{
        if(stopDraw!==cancel) return;
        worker.terminate();
        stopDraw=null;
        resolve(result);
      };
      const cancel=()=>finish(null);
      stopDraw=cancel;
      worker.onerror=()=>finish({error:'worker'});
      worker.onmessage=({data:{error,choices}})=>{
        if(error) return finish({error});
        finish({selected:choices.flatMap((choice,index)=>{
          const group=shuffled[index];
          return choice<0?[]:[{item:group.options[choice].item,fixed:group.fixed}];
        })});
      };
      worker.postMessage({
        groups:shuffled.map(group=>({fixed:group.fixed,
          options:group.options.map(({item,buckets})=>({buckets,music:rules.isMusic(item)}))})),
        quotas:counts,total,minimumMusic:minimum
      });
    });
  }

  async function fillRound(round,settings,tables,form) {
    const total=Number(settings.total);
    const fixed=settings.mode==='keep'?round.questions.map(lookup):[];
    const other=draft.filter(entry=>entry!==round).flatMap(entry=>entry.questions.map(lookup)).filter(Boolean);
    const fixedSongs=new Set(fixed.filter(Boolean).map(songIdentity));
    if(fixed.length>total) return message('總題數少於已排題目。可改用「重新抽選本場」。','The total is below the current count. Select Redraw this round.');
    if(fixedSongs.size!==fixed.length) return message('已排題目有重複歌曲或失效題目。請移除，或重新抽選本場。','Remove repeated songs or unavailable questions, or redraw this round.');

    const usedSongs=new Set([...other.map(songIdentity),...fixedSongs]);
    const usedQuestions=new Set([...other,...fixed].map(identity));
    const counts=[];
    const names=[];
    const criteria=[];
    for(const [index,criterion] of settings.criteria.entries()){
      const [key,zh,en,fallback]=drawFields().find(([key])=>key===criterion.key);
      const values=criterion.rows.map(row=>row.value);
      if(new Set(values).size!==values.length) return message(`${zh}的同一類別只可設定一次。`,`Set each ${en.toLowerCase()} category only once.`);
      criteria.push({key,fallback,values,offset:counts.length});
      names.push(...values.map(value=>optionLabel(key,value)),message(`其他${zh}`,`Other ${en.toLowerCase()}`));
      counts.push(...tables[index]);
    }
    if(!counts.length){counts.push(total);names.push(message('本場','This round'));}
    const optionsFor=item=>{
      let combinations=criteria.length?[[]]:[[0]];
      for(const {key,fallback,values,offset} of criteria){
        const available=fieldValues(item,key,fallback);
        const matches=values.flatMap((value,index)=>available.includes(value)?[offset+index]:[]);
        if(!matches.length) matches.push(offset+values.length);
        combinations=combinations.flatMap(prefix=>matches.map(bucket=>[...prefix,bucket]));
      }
      return combinations.map(buckets=>({item,buckets}));
    };

    const eligible=questions().filter(item=>availableFor(item,round)&&rules.isPlayable(item)&&item.roundPool!=='reserve'&&
      (round.id!=='festival-r2'||item.roundPool==='r2'||item.difficulty==='Hard')&&
      !usedSongs.has(songIdentity(item))&&!usedQuestions.has(identity(item)));
    const groups=[...fixed.map(item=>({fixed:true,options:optionsFor(item)})),...groupDrawSongs(eligible,optionsFor)];

    if(groups.length<total) return message(
      `本場只有 ${groups.length} 首可用歌曲，請降低總題數或釋出其他場次的題目。`,
      `Only ${groups.length} eligible songs are available. Lower the total or free songs from other rounds.`);
    for(const [index,needed] of counts.entries()){
      const available=groups.filter(group=>group.options.some(option=>option.buckets.includes(index))).length;
      if(available>=needed) continue;
      const name=names[index];
      return message(`${name}需要 ${needed} 首，只有 ${available} 首可用。`,`${name} needs ${needed} songs. ${available} available.`);
    }
    const firstRound=round.id==='festival-r1';
    const minimum=firstRound?Math.ceil(total*rules.MUSIC_SHARE):0;
    const result=await drawMatchingSongs(groups,counts,total,fixed.length,minimum,criteria.length>1);
    if(!result||!form.isConnected) return '';
    if(result.error==='worker') return message('未能完成抽題，請再試。','The draw could not finish. Try again.');
    if(result.error==='music') return message(`第一輪 ${total} 首至少需 ${minimum} 題可播放音樂。請調整比例。`,
      `Round 1 needs at least ${minimum} of ${total} questions with music. Adjust the shares.`);
    if(result.error) return message('現有題目無法同時滿足各比例。請調整分配，或重新抽選本場。',
      'The available songs cannot fill all shares together. Adjust the shares or redraw this round.');
    const additions=rules.randomOrder(result.selected.filter(entry=>!entry.fixed).map(entry=>entry.item),firstRound,fixed);
    round.questions=[...fixed,...additions].map(item=>String(item.id));
    drawing='';
    refresh();
    [...document.querySelectorAll('[data-plan-random]')].find(button=>button.dataset.planRandom===round.id)?.focus();
    toast(message(`本場合共 ${total} 首，已抽選 ${additions.length} 首。`,`${total} songs in this round. ${additions.length} drawn.`));
    return '';
  }

  function bindDraw(form,round) {
    const settings=settingsFor(round);
    const feedback=form.querySelector('#planDrawFeedback');
    const refreshDraw=focus=>{
      refresh();
      document.querySelector('#planRandomForm')?.querySelector(focus)?.focus({preventScroll:true});
    };
    form.oninput=()=>{
      settings.total=form.elements.total.value;
      settings.mode=form.elements.mode.value;
      for(const {key,rows} of settings.criteria){
        rows.forEach((row,index)=>{
          row.value=form.elements[`${key}-value-${index}`].value;
          row.percent=form.elements[`${key}-percent-${index}`].value;
        });
      }
      feedback.textContent='';
      drawPreview(form,settings);
    };
    form.elements.addCriterion.onchange=()=>{
      const key=form.elements.addCriterion.value;
      if(!key) return;
      settings.criteria.push({key,rows:[{value:'',percent:''}]});
      refreshDraw(`[data-draw-criterion="${key}"] [data-draw-value]`);
    };
    form.onclick=event=>{
      const button=event.target.closest('button');
      if(!button||saving) return;
      const section=button.closest('[data-draw-criterion]');
      const key=section?.dataset.drawCriterion;
      const criterion=settings.criteria.find(entry=>entry.key===key);
      if(button.hasAttribute('data-draw-add')){
        criterion.rows.push({value:'',percent:''});
        refreshDraw(`[data-draw-criterion="${key}"] [data-draw-value="${criterion.rows.length-1}"]`);
      }else if(button.hasAttribute('data-draw-remove')){
        criterion.rows.splice(Number(button.dataset.drawRemove),1);
        refreshDraw(`[data-draw-criterion="${key}"] [data-draw-add]`);
      }else if(button.hasAttribute('data-criterion-remove')){
        settings.criteria=settings.criteria.filter(entry=>entry!==criterion);
        refreshDraw('[name="addCriterion"]');
      }else if(button.hasAttribute('data-draw-close')){
        drawing='';
        refresh();
        [...document.querySelectorAll('[data-plan-random]')].find(trigger=>trigger.dataset.planRandom===round.id)?.focus();
      }
    };
    form.onsubmit=async event=>{
      event.preventDefault();
      if(saving||stopDraw) return;
      const tables=drawPreview(form,settings);
      if(!tables){
        feedback.textContent=message('請檢查總題數及每組比例。','Check the total and each set of shares.');
        return;
      }
      const enabled=Array.from(form.elements).filter(control=>!control.disabled&&!control.hasAttribute('data-draw-close'));
      for(const control of enabled) control.disabled=true;
      feedback.textContent=message('正在按比例抽題…','Matching songs to shares…');
      try{
        const result=await fillRound(round,settings,tables,form);
        if(form.isConnected) feedback.textContent=result;
      }catch{
        if(form.isConnected) feedback.textContent=message('未能完成抽題，請再試。','The draw could not finish. Try again.');
      }finally{
        for(const control of enabled) control.disabled=false;
      }
    };
    drawPreview(form,settings);
  }

  async function confirm(button) {
    const error=validate();
    if(error) return toast(error);
    if(editing!==null) return toast(message('請先儲存或取消場次編輯。','Save or cancel the round edit first.'));
    stopDraw?.();
    saving=true;
    button.disabled=true;
    const rounds=structuredClone(draft);
    try {
      await saveFestivalOrder({rounds,questions:questions(),revision:window.SONG_FESTIVAL_CURRENT?.revision});
      locked=rounds;
      saving=false;
      confirmOrder();
    } catch {
      toast(message('儲存失敗，請重試。已確認的次序會保留。','Could not save. The confirmed order is still in place.'));
      saving=false;
      document.querySelector('[data-plan-action="confirm"]')?.removeAttribute('disabled');
    }
  }

  function bind(exportRound) {
    const app=document.querySelector('#app');
    const poolInput=app.querySelector('#planSearch');
    if(poolInput) {
      const rows=[...app.querySelectorAll('[data-plan-find]')];
      const count=app.querySelector('#planPoolCount');
      const empty=app.querySelector('#planNoMatches');
      const filterPool=()=>{
        poolQuery=poolInput.value;
        const terms=poolQuery.trim().normalize('NFKC').toLowerCase().split(/\s+/).filter(Boolean);
        let shown=0;
        for(const row of rows){
          row.hidden=!terms.every(term=>row.dataset.planFind.includes(term));
          if(!row.hidden) shown++;
        }
        count.innerHTML=label(`${shown} 題`,`${shown} ${shown===1?'question':'questions'}`);
        empty.hidden=shown>0;
      };
      poolInput.oninput=filterPool;
      filterPool();
    }
    document.querySelector('#planTarget').onchange=e=>{
      destination=e.target.value;
      refresh();
      document.querySelector('#planTarget').focus();
    };
    const editor=app.querySelector('#planRoundEditor');
    if(editor) editor.onsubmit=event=>{event.preventDefault();editRound(editor);};
    const drawForm=app.querySelector('#planRandomForm');
    if(drawForm) bindDraw(drawForm,getRound(drawing));
    for(const button of app.querySelectorAll('button:not([data-action]):not(.plan-draw button)')) {
      button.onclick=async()=>{
        if(saving) return;
        const data=button.dataset;
        if(data.roundEdit){
          editing=data.roundEdit;
          removing='';
          refresh();
          document.querySelector('#planRoundName').focus();
        }else if(data.roundEditCancel!==undefined){
          editing=null;
          refresh();
        }else if(data.roundMove){
          move(draft,draft.findIndex(round=>round.id===data.roundId),Number(data.roundMove));
        }else if(data.roundRemove){
          removing=data.roundRemove;
          if(editing===removing) editing=null;
          refresh();
        }else if(data.roundDeleteCancel!==undefined){
          removing='';
          refresh();
        }else if(data.roundDelete){
          draft=draft.filter(round=>round.id!==data.roundDelete);
          drawSettings.delete(data.roundDelete);
          if(drawing===data.roundDelete) drawing='';
          removing='';
          refresh();
        }else if(data.planQuestion){
          editQuestion(data.planQuestion);
        }else if(data.planAdd){
          place(data.planAdd,destination);
        }else if(data.planRemove){
          const round=locations(data.planRemove);
          round.questions=round.questions.filter(id=>id!==data.planRemove);
          refresh();
        }else if(data.planMove){
          const round=locations(data.planId);
          move(round.questions,round.questions.indexOf(data.planId),Number(data.planMove));
        }else if(data.planRandom){
          drawing=drawing===data.planRandom?'':data.planRandom;
          refresh();
          if(drawing) document.querySelector('#drawTotal')?.focus({preventScroll:true});
          else [...document.querySelectorAll('[data-plan-random]')].find(trigger=>trigger.dataset.planRandom===data.planRandom)?.focus();
        }else if(data.planExport){
          const round=getRound(data.planExport);
          const {title,kind,genre}=round;
          return exportRound(round.questions.map(lookup).filter(Boolean),{title,kind,genre}).catch(error=>toast(error.message));
        }else if(data.planAction==='confirm'){
          return confirm(button);
        }
      };
    }
    app.ondragstart=e=>{
      const item=e.target.closest('[data-plan-drag]');
      if(!item || !e.dataTransfer) return;
      dragged=item.dataset.planDrag;
      e.dataTransfer.setData('text/plain',dragged);
      e.dataTransfer.effectAllowed='move';
    };
    app.ondragover=e=>{
      const zone=e.target.closest('[data-plan-zone]');
      const item=lookup(dragged);
      if(!zone||!item||!availableFor(item,getRound(zone.dataset.planZone))) return;
      e.preventDefault();
      for(const node of app.querySelectorAll('.drop-active')) if(node!==zone) node.classList.remove('drop-active');
      zone.classList.add('drop-active');
    };
    app.ondrop=e=>{
      const zone=e.target.closest('[data-plan-zone]');
      if(!zone||!dragged) return;
      e.preventDefault();
      const id=dragged;
      dragged='';
      zone.classList.remove('drop-active');
      place(id,zone.dataset.planZone,e.target.closest('[data-plan-before]')?.dataset.planBefore);
    };
    app.ondragend=()=>{dragged='';for(const zone of app.querySelectorAll('.drop-active'))zone.classList.remove('drop-active');};
  }

  function restore(value) {
    stopDraw?.();
    const sequence=[...genres().map(genre=>'heat:'+genre),'final'];
    const position=key=>sequence.includes(key)?sequence.indexOf(key):sequence.length;
    locked=Array.isArray(value)?structuredClone(value):Object.entries(value||{})
      .filter(([,ids])=>Array.isArray(ids)&&ids.length)
      .sort(([left],[right])=>position(left)-position(right))
      .map(([key,ids])=>({
        id:key,
        title:key==='final'?'總決賽':key.slice(5),
        kind:key==='final'?'final':'qualifier',
        genre:key==='final'?'':key.slice(5),
        questions:[...ids]
      }));
    draft=structuredClone(locked);
    destination=draft[0]?.id||'';
    editing=null;
    removing='';
    drawing='';
    drawSettings.clear();
  }

  return {markup,bind,queue,checkEdit,restore,refresh,cancelDraw:()=>stopDraw?.(),reset:()=>restore([]),rounds:()=>locked};

};


function festivalOrderStore(mode, work) {
  return new Promise((resolve,reject)=>{
    const demo=new URLSearchParams(location.search).has('review');
    const open=indexedDB.open(demo?'song-festival-review':window.festivalOriginalFiles?'festival-original-files-v1':'song-festival',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('running-order');
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>{
      const db=open.result;
      const transaction=db.transaction('running-order',mode);
      const request=work(transaction.objectStore('running-order'));
      transaction.oncomplete=()=>{db.close();resolve(request.result);};
      transaction.onabort=()=>{db.close();reject(transaction.error);};
    };
  });
}
function saveFestivalOrder(value) {
  return festivalOrderStore('readwrite',store=>store.put(value,'confirmed'));
}
function saveFestivalQuestion(question, fallback) {
  return festivalOrderStore('readwrite',store=>{
    const request=store.get('confirmed');
    request.onsuccess=()=>{
      const saved=request.result;
      const state=saved?.revision===fallback.revision&&Array.isArray(saved.questions)?saved:fallback;
      const questions=state.questions.slice();
      const index=questions.findIndex(item=>String(item.id)===String(question.id));
      if(index<0) questions.push(question);
      else questions[index]=question;
      store.put({...state,questions},'confirmed');
    };
    return request;
  });
}
function loadFestivalOrder() {
  return festivalOrderStore('readonly',store=>store.get('confirmed'));
}

/* Game defaults shared by the host and the running-order editor. */
(() => {
  const roundSeconds = index => index === 0 ? 8 * 60 : 5 * 60;
  const QUESTION_SECONDS = 20;
  const HINT_AT = 10;
  const MUSIC_SHARE = .7;
  const musicTypes = new Set(['music', 'lyric']);

  function isMusic(question) {
    return !!question.audio && (musicTypes.has(String(question.format).toLowerCase()) || !question.roundPool);
  }

  function isPlayable(question) {
    const type = String(question.format).toLowerCase();
    return isMusic(question)||!musicTypes.has(type)||
      (type==='lyric'&&/_|＿/.test(question.prompt||'')&&!question.sourceMediaUrl);
  }

  function shuffle(items) {
    const result = [...items];
    for (let i = result.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [result[i], result[j]] = [result[j], result[i]];
    }
    return result;
  }

  function randomOrder(items, ratio = false, scheduled = []) {
    const available = shuffle(items);
    if (!ratio) return available;
    const music = available.filter(isMusic);
    const other = available.filter(item => !isMusic(item));
    const order = [];
    let audioCount = scheduled.filter(isMusic).length;
    while (music.length || other.length) {
      const total = scheduled.length + order.length + 1;
      if (other.length && audioCount >= Math.ceil(total * MUSIC_SHARE)) {
        order.push(other.pop());
      } else if (music.length) {
        audioCount++;
        order.push(music.pop());
      } else {
        break;
      }
    }
    return order;
  }

  function defaults(items, used = new Set()) {
    const available = items.filter(item => !used.has(String(item.id)) &&
      item.roundPool !== 'reserve' && isPlayable(item));
    const finalCandidates = available.filter(item => item.roundPool === 'r2');
    // A custom bank with no assignments can still start a mixed two-round game.
    const finals = finalCandidates.length ? finalCandidates :
      shuffle(available.filter(item => !item.roundPool && item.difficulty === 'Hard')).slice(0, 15);
    const finalIds = new Set(finals.map(item => item.id));
    const qualifierCandidates = available.filter(item => item.roundPool === 'r1');
    const qualifiers = qualifierCandidates.length ? qualifierCandidates : available.filter(item => !finalIds.has(item.id));
    return [
      {id:'festival-r1', title:'第一輪', kind:'qualifier', genre:'', questions:randomOrder(qualifiers,true).map(item => String(item.id))},
      {id:'festival-r2', title:'第二輪 · 總決賽', kind:'final', genre:'', questions:randomOrder(finals).map(item => String(item.id))}
    ];
  }

  function quotaCounts(total, percentages) {
    const shares=percentages.map((percent,index)=>({index,count:Math.floor(total*percent/100),remainder:total*percent%100}));
    const remaining=total-shares.reduce((count,share)=>count+share.count,0);
    const byRemainder=[...shares].sort((left,right)=>right.remainder-left.remainder);
    for(const share of byRemainder.slice(0,remaining)) share.count++;
    return shares.map(share=>share.count);
  }

  function drawRound(groups, quotas, fixedCount, minimumMusic) {
    const selected=matchDraw(groups,quotas,false);
    if(selected.length!==quotas.reduce((total,count)=>total+count,0)||
      selected.filter(({fixed})=>fixed).length!==fixedCount) return {error:'quota'};
    if(selected.filter(({item})=>isMusic(item)).length>=minimumMusic) return {selected};
    const mostMusical=matchDraw(groups,quotas,true);
    if(mostMusical.filter(({item})=>isMusic(item)).length>=minimumMusic) return {selected:mostMusical};
    return {error:'music'};
  }

  // Each song can fill one quota. Residual edges let a multilingual song switch buckets
  // if another song needs its place. A fixed song always takes priority over a new song.
  function matchDraw(groups,quotas,preferMusic) {
    const sink=groups.length+quotas.length+1;
    const network=Array.from({length:sink+1},()=>[]);
    const addEdge=(from,to,capacity,cost,entry)=>{
      network[from].push({to,capacity,cost,entry,reverse:network[to].length});
      network[to].push({to:from,capacity:0,cost:-cost,reverse:network[from].length-1});
    };
    const fixedPriority=groups.length+1;
    const firstBucket=groups.length+1;
    shuffle(groups).forEach((group,index)=>{
      const node=index+1;
      addEdge(0,node,1,group.fixed?-fixedPriority:0);
      for(const option of shuffle(group.options)){
        const cost=preferMusic&&!isMusic(option.item)?1:0;
        addEdge(node,firstBucket+option.bucket,1,cost,{...option,fixed:group.fixed});
      }
    });
    quotas.forEach((count,index)=>addEdge(firstBucket+index,sink,count,0));

    for(let flow=0;flow<groups.length;flow++){
      const distance=network.map(()=>Infinity);
      const incoming=[];
      const pending=[0];
      const queued=new Set(pending);
      distance[0]=0;
      for(let i=0;i<pending.length;i++){
        const from=pending[i];
        queued.delete(from);
        for(const edge of network[from]){
          const candidate=distance[from]+edge.cost;
          if(!edge.capacity||candidate>=distance[edge.to]) continue;
          distance[edge.to]=candidate;
          incoming[edge.to]=edge;
          if(!queued.has(edge.to)){pending.push(edge.to);queued.add(edge.to);}
        }
      }
      if(!incoming[sink]) break;
      for(let node=sink;node!==0;){
        const edge=incoming[node];
        const reverse=network[node][edge.reverse];
        edge.capacity--;
        reverse.capacity++;
        node=reverse.to;
      }
    }
    return network.slice(1,firstBucket).flatMap(edges=>edges.filter(edge=>edge.entry&&!edge.capacity).map(edge=>edge.entry));
  }

  window.festivalRules = {roundSeconds, QUESTION_SECONDS, HINT_AT, MUSIC_SHARE, isMusic, isPlayable, randomOrder, defaults, quotaCounts, drawRound};
})();

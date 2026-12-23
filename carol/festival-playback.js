/* A single output path for local and online game clips. The projection is muted. */
window.festivalPlayback=(()=>{
  'use strict';
  function track(media,onEnd){
    let timer=0, pending=null, limit=Infinity, playing=false, rise=0, base=0, version=0;
    const clamp=n=>Math.max(0,Math.min(1,n));
    const setVolume=v=>{media.volume=clamp(v);};
    const clear=()=>{clearInterval(timer);timer=0;};
    function tick(){
      if(pending){
        const t=clamp((performance.now()-pending.at)/180);
        setVolume(pending.volume*(1-t));
        if(t===1||media.ended||media.currentTime>=limit){
          const done=pending.done;
          pending=null;clear();setVolume(0);media.pause();done();
        }
        return;
      }
      if(!playing)return;
      const end=Math.min(limit,Number.isFinite(media.duration)?media.duration:Infinity);
      if(media.ended||(!media.seeking&&media.readyState>0&&media.currentTime>=end)){
        clear();playing=false;setVolume(0);media.pause();
        if(Number.isFinite(end)&&media.currentTime>end)media.currentTime=end;
        onEnd();
      }else if(!media.paused&&!media.seeking&&media.readyState>=2){
        if(rise==null||media.currentTime<rise)rise=media.currentTime;
        const up=base+(1-base)*clamp((media.currentTime-rise)/.36);
        setVolume(Math.min(up,clamp((end-media.currentTime)/.55)));
      }
    }
    function fadeStop(){
      if(pending)return pending.promise;
      clear();
      if(media.paused||media.volume===0){setVolume(0);media.pause();return Promise.resolve();}
      const wait={at:performance.now(),volume:media.volume};
      wait.promise=new Promise(resolve=>{wait.done=resolve;});
      pending=wait;timer=setInterval(tick,15);
      return wait.promise;
    }
    function pause(){
      version++;playing=false;
      return fadeStop();
    }
    async function play(src,from,to,restart=false){
      const token=++version;
      const change=media.getAttribute('src')!==src||!!media.error;
      if(change||restart||pending){
        playing=false;
        await fadeStop();
        if(token!==version)return false;
      }
      clear();
      limit=to==null?Infinity:Number(to);
      if(change)media.src=src;
      if(change||restart||media.ended||media.currentTime<from||media.currentTime>=limit)media.currentTime=from;
      base=media.paused?0:media.volume;rise=null;setVolume(base);
      playing=true;
      try{
        const ready=media.play();
        timer=setInterval(tick,15);
        await ready;
        return token===version;
      }catch(e){
        if(token!==version)return false;
        playing=false;clear();throw e;
      }
    }
    media.addEventListener('ended',tick);
    media.addEventListener('timeupdate',tick);
    return {play,pause,get active(){return playing;}};
  }
  function updateHint(item){
    if(item?.id==='REV-R1-01'&&item.song?.trim().toLowerCase()==='top of the world'&&
       (!item.hint||item.hint.includes('指住上面')))item.hint='歌名意思是 世界之癲';
    return item;
  }
  function hintLines(s){
    return s.replace(/（原唱/g,'\n（原唱').split(/\s*[；，]\s*|(?<=。)(?=.)/u).join('\n');
  }
  function fit(el,width,height=Infinity){
    if(!el||width<=0)return;
    el.style.removeProperty('font-size');
    const px=parseFloat(getComputedStyle(el).fontSize);
    const scale=Math.min(1,(width-1)/Math.max(1,el.scrollWidth),height/Math.max(1,el.scrollHeight));
    if(scale<1)el.style.fontSize=Math.floor(px*scale*10)/10+'px';
  }
  return {track,fit,hintLines,updateHint};
})();

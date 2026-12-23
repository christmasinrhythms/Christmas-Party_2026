/* Question bank media editor. Selection times are relative to the saved media file. */
(() => {
'use strict';

const secondsLabel=seconds=>{
  const tenths=Math.round(seconds*10);
  return Math.floor(tenths/600)+':'+String(Math.floor(tenths/10)%60).padStart(2,'0')+'.'+tenths%10;
};
const clamp=(number,min,max)=>Math.min(max,Math.max(min,number));
const asSeconds=value=>Number.isFinite(Number(value))?Math.max(0,Number(value)):0;

function loadData(file) {
  return new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(reader.error);
    reader.readAsDataURL(file);
  });
}

window.festivalImageField=function(id,zh,en) {
  const label=window.festivalLabel;
  return `<div class="editor-image-slot" data-image-slot="${id}">
    <label for="${id}">${label(zh,en)}
      <input id="${id}" type="file" accept="image/png,image/jpeg,image/webp,image/gif,.png,.jpg,.jpeg,.webp,.gif">
    </label>
    <div class="editor-image-preview" hidden>
      <img alt="">
      <button type="button">${label('移除圖片','Remove image')}</button>
    </div>
  </div>`;
};

window.festivalTimeline=function(id) {
  const label=window.festivalLabel;
  const audio=id==='audio';
  return `<div class="media-timeline" data-timeline="${id}" hidden>
    <div class="timeline-track" aria-hidden="true">
      <canvas width="640" height="60"></canvas>
      <div class="timeline-selection"></div><div class="timeline-playhead"></div>
    </div>
    <div class="timeline-ruler" aria-hidden="true"><span>0:00.0</span><span data-time="duration"></span></div>
    <div class="timeline-handles">
      <label>${label('起點','Start')}<input type="range" data-range="start" min="0" step="0.1" value="0"></label>
      <label>${label('終點','End')}<input type="range" data-range="end" min="0" step="0.1" value="0"></label>
    </div>
    <div class="timeline-toolbar">
      <label>${label('起點（秒）','Start (sec)')}<input type="number" data-number="start" min="0" step="any"></label>
      <label>${label('終點（秒）','End (sec)')}<input type="number" data-number="end" min="0" step="any"></label>
      <button data-preview type="button">${label('試播選段','Preview clip')}</button>
      <button data-stop type="button">${label('停止','Stop')}</button>
    </div>
    ${audio?'<audio preload="metadata"></audio>':'<video preload="metadata" playsinline aria-label="開估 MV 預覽 · Reveal MV preview"></video>'}
  </div>`;
};

function waveform(canvas,source,isCurrent,peaks) {
  const AudioContext=window.AudioContext||window.webkitAudioContext;
  if(!canvas) return;
  const pen=canvas.getContext('2d');
  pen.clearRect(0,0,canvas.width,canvas.height);
  if(peaks?.length){
    const bar=canvas.width/peaks.length;
    pen.fillStyle='#d2dfd5';
    peaks.forEach((peak,index)=>{
      const height=Math.max(2,peak*canvas.height/100);
      pen.fillRect(index*bar,(canvas.height-height)/2,Math.max(1,bar-2),height);
    });
    return;
  }
  if(!source||!AudioContext) return;
  const context=new AudioContext();
  fetch(source).then(r=>r.arrayBuffer()).then(buffer=>context.decodeAudioData(buffer)).then(decoded=>{
    if(!isCurrent()||!canvas.isConnected) return;
    const signal=decoded.getChannelData(0);
    const bars=120;
    const width=canvas.width/bars;
    pen.fillStyle='#d2dfd5';
    for(let i=0;i<bars;i++){
      const first=Math.floor(i*signal.length/bars);
      const last=Math.floor((i+1)*signal.length/bars);
      let peak=0;
      for(let j=first;j<last;j+=Math.max(1,Math.floor((last-first)/160))) peak=Math.max(peak,Math.abs(signal[j]));
      const height=Math.max(2,peak*(canvas.height-4));
      pen.fillRect(i*width,(canvas.height-height)/2,Math.max(1,width-2),height);
    }
  }).catch(()=>{}).finally(()=>context.close().catch(()=>{}));
}

function bindTimeline(box,{announce,haltOthers}) {
  const media=box.querySelector('audio,video');
  const previewTrack=window.festivalPlayback.track(media,display);
  media.stopPreview=()=>previewTrack.pause();
  const slider=side=>box.querySelector(`[data-range="${side}"]`);
  const input=side=>box.querySelector(`[data-number="${side}"]`);
  let segment={start:0,end:0};
  let duration=0;
  let version=0;
  let pending=false;
  let invalid=false;

  function display() {
    if(!duration) return;
    box.querySelector('.timeline-selection').style.cssText=
      `left:${100*segment.start/duration}%;width:${100*(segment.end-segment.start)/duration}%`;
    box.querySelector('.timeline-playhead').style.left=100*clamp(media.currentTime/duration,0,1)+'%';
    for(const side of ['start','end']){
      const range=slider(side);
      range.max=duration;
      range.value=segment[side];
      range.setAttribute('aria-valuetext',secondsLabel(segment[side]));
      if(input(side)!==box.ownerDocument.activeElement) input(side).value=Number(segment[side].toFixed(2));
      input(side).max=duration;
    }
    box.querySelector('[data-time="duration"]').textContent=secondsLabel(duration);
  }

  function update(side,value) {
    if(!duration||!Number.isFinite(value)) return;
    const gap=Math.min(.1,duration);
    const length=segment.end-segment.start;
    if(side==='start'){
      segment.start=clamp(value,0,duration-gap);
      if(segment.end<segment.start+gap) segment.end=Math.min(duration,segment.start+length);
    }else{
      segment.end=clamp(value,gap,duration);
      if(segment.start>segment.end-gap) segment.start=Math.max(0,segment.end-length);
    }
    previewTrack.pause();
    media.currentTime=segment[side];
    display();
  }

  const track=box.querySelector('.timeline-track');
  let heldSide=null;
  function position(event){
    const bounds=track.getBoundingClientRect();
    return duration*clamp((event.clientX-bounds.left)/bounds.width,0,1);
  }
  track.addEventListener('pointerdown',event=>{
    if(!duration||event.button!==0) return;
    const time=position(event);
    heldSide=Math.abs(time-segment.start)<=Math.abs(time-segment.end)?'start':'end';
    track.setPointerCapture(event.pointerId);
    update(heldSide,time);
  });
  track.addEventListener('pointermove',event=>{
    if(heldSide&&track.hasPointerCapture(event.pointerId)) update(heldSide,position(event));
  });
  track.addEventListener('lostpointercapture',()=>{heldSide=null;});

  for(const side of ['start','end']){
    slider(side).addEventListener('input',()=>update(side,slider(side).valueAsNumber));
    input(side).addEventListener('input',()=>update(side,input(side).valueAsNumber));
    input(side).addEventListener('blur',()=>{input(side).value=Number(segment[side].toFixed(2));});
  }
  box.querySelector('[data-preview]').onclick=async()=>{
    if(!duration) return;
    haltOthers(media);
    try{await previewTrack.play(media.getAttribute('src'),segment.start,segment.end,true);}
    catch(error){if(error.name!=='AbortError') announce('試播失敗。','Preview could not play.');}
  };
  box.querySelector('[data-stop]').onclick=media.stopPreview;
  media.addEventListener('timeupdate',()=>{
    display();
  });
  media.addEventListener('seeked',display);

  return {
    media,
    get pending(){return pending;},
    get invalid(){return invalid;},
    get segment(){return segment;},
    setSource(src,start,end,defaultLength,peaks) {
      const request=++version;
      previewTrack.pause();
      pending=Boolean(src);
      invalid=false;
      duration=0;
      box.hidden=true;
      segment={start:asSeconds(start),end:end==null?null:asSeconds(end)};
      if(!src){media.removeAttribute('src');media.load();return;}
      media.onloadedmetadata=()=>{
        if(version!==request) return;
        pending=false;
        duration=media.duration;
        if(!Number.isFinite(duration)||duration<=0){
          duration=0;
          invalid=true;
          announce('未能讀取媒體長度。','Could not read media duration.');
          return;
        }
        const gap=Math.min(.1,duration);
        segment.start=clamp(segment.start,0,duration-gap);
        segment.end=clamp(segment.end??(defaultLength?segment.start+defaultLength:duration),segment.start+gap,duration);
        box.hidden=false;
        media.currentTime=segment.start;
        display();
        waveform(box.querySelector('canvas'),media.localName==='audio'?src:null,()=>version===request,peaks);
      };
      media.onerror=()=>{
        if(version!==request) return;
        pending=false;
        invalid=true;
        announce('未能讀取媒體，請試用另一個檔案。','Could not read the media. Try a different file.');
      };
      media.src=src;
    }
  };
}

window.bindFestivalMediaEditor=function(form,item,announce) {
  const $=selector=>form.querySelector(selector);
  const label=window.festivalLabel;
  const pending=new Set();
  const imageValues={image:item.image||'',hintImage:item.hintImage||'',answerImage:item.answerImage||''};
  const sources={
    audio:{data:item.audio||'',name:item.audioName||''},
    reveal:{data:item.revealVideo||'',name:item.revealVideoName||item.revealTitle||'',source:item.revealSourceUrl||'',peaks:item.revealWaveform}
  };
  const haltOthers=current=>form.querySelectorAll('audio,video').forEach(media=>{if(media!==current)media.stopPreview?.();});
  const audio=bindTimeline($('[data-timeline="audio"]'),{announce,haltOthers});
  const reveal=bindTimeline($('[data-timeline="reveal"]'),{announce,haltOthers});
  const mediaInputs={
    audio:{file:$('#audioFile'),status:$('#mediaMeta'),timeline:audio,defaultLength:15},
    reveal:{file:$('#revealFile'),status:$('#revealMeta'),timeline:reveal,defaultLength:20}
  };
  const audioDefaultLength=()=>$('#format').value==='Music'?32:mediaInputs.audio.defaultLength;
  const download=$('#downloadReveal');
  const youtube=$('#youtubeUrl');
  const sayStatus=(element,zh,en)=>{element.innerHTML=label(zh,en);};

  function setMedia(key,media,start,end,defaultLength) {
    const config=mediaInputs[key];
    sources[key]=media;
    config.status.textContent=media.name;
    if(!media.name) sayStatus(config.status,
      media.data?'媒體已就緒':'尚未選取檔案',media.data?'Media ready':'No file selected');
    if(key==='reveal') $('#onlineRevealStartField').hidden=Boolean(media.data);
    config.timeline.setSource(media.data,start,end,defaultLength,media.peaks);
  }

  function bindFile(input,key,maxBytes,isValid,onLoad,phase) {
    input.addEventListener('change',async()=>{
      const file=input.files[0];
      if(!file) return;
      if(file.size>maxBytes||!isValid(file)){
        input.value='';
        announce(...phase);
        return;
      }
      const request=Symbol();
      input.mediaRequest=request;
      pending.add(key);
      try{
        const data=await loadData(file);
        if(!form.isConnected||input.mediaRequest!==request) return;
        await onLoad(data,file.name,()=>form.isConnected&&input.mediaRequest===request);
      }catch{
        if(form.isConnected&&input.mediaRequest===request) announce('未能讀取檔案。','Could not read the file.');
      }finally{
        if(input.mediaRequest===request) pending.delete(key);
      }
    });
  }

  for(const slot of form.querySelectorAll('[data-image-slot]')){
    const key=slot.dataset.imageSlot;
    const file=slot.querySelector('input');
    const preview=slot.querySelector('.editor-image-preview');
    const image=preview.querySelector('img');
    const show=src=>{
      preview.hidden=!src;
      if(src) image.src=src;
      else image.removeAttribute('src');
    };
    show(imageValues[key]);
    bindFile(file,key,8*1024*1024,selected=>/\.(png|jpe?g|webp|gif)$/i.test(selected.name),
      async(data,name,isCurrent)=>{
        const check=new Image();
        check.src=data;
        await check.decode();
        if(isCurrent()){
          imageValues[key]=data;
          show(data);
        }
      },
      ['請選擇 8 MB 以下的 PNG、JPEG、WebP 或 GIF。','Choose a PNG, JPEG, WebP or GIF under 8 MB.']);
    preview.querySelector('button').onclick=()=>{
      file.value='';
      file.mediaRequest=null;
      pending.delete(key);
      imageValues[key]='';
      show('');
    };
  }

  for(const key of Object.keys(mediaInputs)){
    const config=mediaInputs[key];
    bindFile(config.file,key,25*1024*1024,
      file=>key==='audio'?/\.(mp3|wav|m4a|aac|ogg|flac)$/i.test(file.name):/\.(mp4|webm)$/i.test(file.name),
      (data,name)=>{
        if(key==='reveal') youtube.value='';
        setMedia(key,{data,name,source:''},0,null,key==='audio'?audioDefaultLength():config.defaultLength);
      },
      key==='audio'?['請選擇 25 MB 以下的音訊檔。','Choose an audio file under 25 MB.']:
      ['請選擇 25 MB 以下的 MP4 或 WebM。','Choose an MP4 or WebM under 25 MB.']);
  }

  const errors={
    url:['請輸入有效的 YouTube 影片或片段連結。','Enter a valid YouTube video or clip URL.'],
    helper:['請先啟動本機 preview-server.py，或直接選擇影片檔案。','Start the local helper or choose a video file.'],
    tools:['本機伺服器需要 yt-dlp 和 FFmpeg 才可下載。','Install yt-dlp and FFmpeg on the local server.'],
    busy:['已有下載正在處理，請稍後重試。','A download is in progress. Try again shortly.'],
    timeout:['影片下載逾時，請重試或上載影片。','Download timed out. Try again or upload a video.'],
    origin:['請從本機預覽開啟下載功能。','Open the local preview to download videos.'],
    download:['未能下載這段影片。請試另一個連結，或上載影片。','Could not download this video. Try another link or upload a file.']
  };

  const hosted=location.protocol==='https:';
  if(hosted)download.textContent='本機下載 · Local import';
  download.onclick=async()=>{
    const url=youtube.value.trim();
    if(!url){
      sayStatus(mediaInputs.reveal.status,...errors.url);
      youtube.focus();
      return;
    }
    mediaInputs.reveal.file.mediaRequest=null;
    pending.delete('reveal');
    pending.add('youtube');
    download.disabled=true;
    mediaInputs.reveal.file.disabled=true;
    sayStatus(mediaInputs.reveal.status,'正在下載 YouTube 影片…','Downloading YouTube video…');
    try{
      let data;
      if(hosted){
        data=await importWithHelper(url);
        data.url=await loadData(data.file);
      }else{
        const response=await fetch('/api/youtube-video',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({url})});
        data=await response.json().catch(()=>({error:'download'}));
        if(!response.ok||!data.url)throw Error(data.error||'download');
      }
      if(!form.isConnected)return;
      mediaInputs.reveal.file.value='';
      const start=asSeconds($('#onlineRevealStart').value);
      setMedia('reveal',{data:data.url,name:data.title,source:data.source},start,null,mediaInputs.reveal.defaultLength);
    }catch(error){
      if(!form.isConnected) return;
      sayStatus(mediaInputs.reveal.status,...(errors[error.message]||errors.download));
    }finally{
      pending.delete('youtube');
      download.disabled=false;
      mediaInputs.reveal.file.disabled=false;
    }
  };
  youtube.addEventListener('keydown',event=>{
    if(event.key==='Enter'){
      event.preventDefault();
      if(!download.disabled) download.click();
    }
  });

  setMedia('audio',sources.audio,item.start,(item.start||0)+(item.clip||audioDefaultLength()),audioDefaultLength());
  setMedia('reveal',sources.reveal,item.revealIn,item.revealOut,null);
  youtube.value=sources.reveal.source;

  return {
    get pending(){return pending.size>0||audio.pending||reveal.pending;},
    get invalid(){return audio.invalid||reveal.invalid;},
    pause:()=>haltOthers(null),
    values(){
      return {...imageValues,
        audio:sources.audio.data,audioName:sources.audio.name,start:audio.segment.start,clip:audio.segment.end-audio.segment.start,
        revealVideo:sources.reveal.data,revealVideoName:sources.reveal.name,revealTitle:sources.reveal.name,revealSourceUrl:sources.reveal.source,
        revealWaveform:sources.reveal.peaks,
        revealIn:reveal.segment.start,revealOut:reveal.segment.end};
    }
  };
};
})();

function importWithHelper(url){
 return new Promise((resolve,reject)=>{
  const origin='http://127.0.0.1:8791',nonce=crypto.randomUUID();
  const win=window.open(origin+'/festival-import.html#'+nonce,'_blank','width=620,height=420');
  if(!win)return reject(Error('helper'));
  let ready=false;
  const finish=(data,error)=>{clearInterval(timer);clearTimeout(limit);window.removeEventListener('message',receive);if(error)reject(Error(error));else resolve(data)};
  const timer=setInterval(()=>{if(win.closed)finish(null,'helper')},700);
  const limit=setTimeout(()=>finish(null,'helper'),12000);
  function receive(e){
   if(e.origin!==origin||e.source!==win||e.data?.nonce!==nonce)return;
   if(e.data.ready&&!ready){ready=true;clearTimeout(limit);win.postMessage({nonce,url},origin);return}
   if(e.data.error)return finish(null,e.data.error);
   if(e.data.file instanceof Blob&&e.data.file.size<=104857600)finish(e.data)
  }
  window.addEventListener('message',receive);
 });
}

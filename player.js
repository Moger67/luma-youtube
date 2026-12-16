'use strict';
Luma.player=(()=>{
  let request=0,activeId=null,result,started=0;

  let duration=0,deadline=0,sleepJob=0;
  let suspended=null;
  const count=document.createElement('span');
  count.className='luma-count';
  const full=new Intl.NumberFormat('ru-RU');
  const short=new Intl.NumberFormat('ru-RU',{notation:'compact',maximumFractionDigits:1});
  const exit=document.createElement('button');
  exit.type='button';
  exit.id='luma-exit';
  exit.textContent='Выйти из фокуса';
  exit.onclick=()=>chrome.storage.local.set({focus:false});
  const activeVideo=()=>document.querySelector(location.pathname.startsWith('/shorts/')
    ? 'ytd-reel-video-renderer[is-active] video, ytd-reel-video-renderer[active] video, #shorts-player video'
    : '#movie_player video.html5-main-video, ytd-watch-flexy video');
  function stopTimer() {
    clearTimeout(sleepJob);
    duration=0; deadline=0;
  }
  function checkTime(){
    if(!deadline || Date.now()<deadline) return;
    suspended=null;
    const target=activeVideo();
    if(target) target.pause();
    stopTimer();
  }
  chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if (sender.id!==chrome.runtime.id) return;
    if (message?.type==='luma-active') {
      checkTime();
      handleVisibility(!message.active || document.hidden);
      return;
    }
    if (message?.type!=='luma-timer') return;
    const available=!!(Luma.videoId() && activeVideo());
    if (message.minutes===0) stopTimer();
    else if (available && Luma.settings?.enabled && [15,30,60].includes(message.minutes)){
      stopTimer();duration=message.minutes;
      deadline=Date.now()+duration*60000;
      sleepJob=setTimeout(checkTime,duration*60000);
    }
    reply({duration,deadline,available});
  });
  document.addEventListener('timeupdate',checkTime,true);
  document.addEventListener('visibilitychange',checkTime);
  document.addEventListener('play',event=>{
    if (event.target===suspended?.target) suspended=null;
  },true);
  document.addEventListener('visibilitychange',()=>handleVisibility(document.hidden));
  function handleVisibility(hidden){
    const s=Luma.settings;
    const id=Luma.videoId();
    const current=activeVideo();
    if (!chrome.runtime?.id || !s?.enabled || !s.autoPause || !id || !current ||
        document.pictureInPictureElement || current.closest('.ad-showing')) {
      suspended=null;
      return;
    }
    if(hidden) {
      if (!current.paused && !current.ended && current.readyState>=2) {
        suspended={target:current,id,src:current.currentSrc};
        current.pause();
      }
    } else {
      const saved=suspended;
      suspended=null;
      if (saved?.target===current && id===saved.id && current.currentSrc===saved.src &&
          current.paused && !current.ended) current.play().catch(()=>{});
    }
  }
  function target(shorts) {
    const container=shorts?document.querySelector('ytd-reel-video-renderer[is-active],ytd-reel-video-renderer[active]'):
      document.querySelector('ytd-watch-flexy:not([hidden]), ytd-watch-grid:not([hidden])');
    if(!container) return null;
    const selector=shorts?'#dislike-button button, dislike-button-view-model button, #dislike-button':
      'segmented-like-dislike-button-view-model dislike-button-view-model button, ytd-watch-metadata dislike-button-view-model button, #segmented-dislike-button button, #menu-container #top-level-buttons-computed > ytd-toggle-button-renderer:nth-child(2) button';
    for (const node of container.querySelectorAll(selector)) if (node.getClientRects().length) return node;
    if (!shorts) return container.querySelector('ytd-watch-metadata h1, #above-the-fold h1');
    return null;
  }
  function drawCount(shorts) {
    const node=target(shorts);
    if(!node) { count.remove();return; }
    const fallback=node.tagName==='H1';
    const value=result?.count;
    let label='…', tooltip='Получаем оценку от Return YouTube Dislike';
    if (Number.isSafeInteger(value)) {
      label='≈'+(value>=10000?short:full).format(value);
      tooltip='Около '+full.format(value)+' дизлайков · Return YouTube Dislike';
    } else if (result?.error) {
      label='—';
      tooltip=({busy:'Лимит запросов. Повторите позже.',empty:'Нет данных для этого видео.'})[result.error] ||
        'Сервис Return YouTube Dislike недоступен.';
    }
    const next=(fallback?'👎︎ ':'')+label;
    if(count.textContent!==next) count.textContent=next;
    count.title=tooltip;
    count.classList.toggle('luma-fallback',fallback);
    count.classList.toggle('luma-short-count',shorts);
    if(count.parentElement!==node) node.append(count);
  }
  function clearCount(){
    if (activeId) request++;
    activeId=null;result=undefined;count.remove();
  }
  function update(opts){
    const id=opts.enabled ? Luma.videoId() : null;
    if (!opts.autoPause || !id || suspended?.id!==id) suspended=null;
    const shorts=location.pathname.startsWith('/shorts/');
    const focus=!!(id && opts.focus && !shorts && !opts.quiet);
    const changed=document.documentElement.hasAttribute('data-luma-focus')!==focus;
    document.documentElement.toggleAttribute('data-luma-focus',focus);
    if (focus && !exit.isConnected) document.body.append(exit);
    if (!focus) exit.remove();
    if (changed) requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')));
    Luma.cinema.update(opts,id && !shorts ? activeVideo():null);
    if (!id) stopTimer();
    if (!id || !opts.votes) return clearCount();
    if (id!==activeId || Date.now()-started>300000) {
      clearCount(); activeId=id; started=Date.now();
      const seq=++request;
      chrome.runtime.sendMessage({type:'luma-votes',id}).then(data=>{
        if (seq!==request || Luma.videoId()!==id) return;
        result=data || {error:'offline'};drawCount(shorts);
      }).catch(()=>{if (seq===request) {result={error:'offline'};drawCount(shorts);}});
    }
    drawCount(shorts);
  }
  return {update,clearCount};
})();


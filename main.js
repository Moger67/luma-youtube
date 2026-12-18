'use strict';
(async()=>{
  const html=document.documentElement;
  let job=0,scanJob=0,lastUrl=location.href,pageKey,watchPage=false;
  function refresh(){
    if(!chrome.runtime?.id) return stop();
    const s=Luma.settings;
    const glass=s.enabled && s.glass;
    html.toggleAttribute('data-luma-glass',glass);
    html.toggleAttribute('data-luma-shorts',s.enabled && s.shorts);
    if(glass){
      if(html.dataset.lumaColor!==s.color) html.dataset.lumaColor=s.color;
      html.style.setProperty('--luma-opacity',(100-s.blur)+'%');
    } else {
      delete html.dataset.lumaColor;html.style.removeProperty('--luma-opacity');
    }
    Luma.player.update(s);
  }
  function stop(){
    observer.disconnect();clearTimeout(job);clearTimeout(scanJob);
    job=scanJob=0;Luma.feed.reset();
  }
  function schedulePlayer(){
    if(watchPage && !job) job=setTimeout(()=>{job=0;refresh();},130);
  }
  function scheduleFeed(delay=140){
    if(!scanJob) scanJob=setTimeout(()=>{
      scanJob=0;
      if(!chrome.runtime?.id) return stop();
      Luma.feed.update(Luma.settings);
    },delay);
  }
  function navigate(){
    lastUrl=location.href;
    const id=Luma.videoId();
    const key=location.pathname+'|'+(id || new URL(lastUrl).searchParams.get('search_query') || '');
    if(key!==pageKey){
      pageKey=key;watchPage=!!id;
      Luma.player.clearCount();
      Luma.feed.reset();
      refresh();
    }
    schedulePlayer();scheduleFeed();
  }
  // The feed watches its own subtree. Never search every inserted subtree on the page.
  const playerParts='ytd-watch-metadata,segmented-like-dislike-button-view-model,dislike-button-view-model,ytd-reel-video-renderer,video,#movie_player,ytd-watch-flexy,#dislike-button';
  const observer=new MutationObserver(records=>{
    if(!chrome.runtime?.id) return stop();
    if(lastUrl!==location.href) return navigate();
    if(!Luma.settings.enabled) return;
    if(!scanJob && !Luma.feed.connected()) scheduleFeed();
    if(!watchPage || job) return;
    for(const {target,addedNodes} of records){
      if(target.nodeType!==1 || !addedNodes.length) continue;
      if(target.matches(playerParts) || target.id==='actions') return schedulePlayer();
      for(const child of addedNodes) {
        if(child.nodeType===1 && child.matches(playerParts)) return schedulePlayer();
      }
    }
  });
  Luma.settings=await Luma.load();
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local') return;
    for (const [k,v] of Object.entries(changes)) if (Object.hasOwn(Luma.defaults,k))
      Luma.settings[k]=v.newValue??Luma.defaults[k];
    refresh();
    if(['enabled','shorts','picks','watched','favorite','muted','interval','mixSeed','focus','quiet'].some(k=>k in changes)){
      clearTimeout(scanJob);scanJob=0;
      scheduleFeed('favorite' in changes || 'muted' in changes ? 220 : 0);
    }
  });
  for (const name of ['yt-navigate-finish','yt-page-data-updated','yt-navigate-start'])
    document.addEventListener(name,navigate,true);
  document.addEventListener('yt-player-updated',schedulePlayer,true);
  window.addEventListener('popstate',navigate);
  window.addEventListener('pageshow',navigate);
  window.addEventListener('pagehide',stop);
  document.addEventListener('visibilitychange',()=>{if(!document.hidden) navigate();});
  window.addEventListener('resize',schedulePlayer);
  document.addEventListener('loadedmetadata',schedulePlayer,true);
  function mount(){
    observer.observe(html,{subtree:true,childList:true});
    navigate();
  }
  window.addEventListener('pageshow',event=>{if(event.persisted) mount();});
  mount();
})();

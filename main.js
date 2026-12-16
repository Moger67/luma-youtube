'use strict';
(async()=>{
  const html=document.documentElement;
  let job,scanJob,lastUrl=location.href;
  function refresh(){
    if(!chrome.runtime?.id) {observer.disconnect();return;}
    const s=Luma.settings;
    const glass=s.enabled && s.glass;
    html.toggleAttribute('data-luma-glass',glass);
    html.toggleAttribute('data-luma-shorts',s.enabled && s.shorts);
    if(glass){
      html.dataset.lumaColor=s.color;
      html.style.setProperty('--luma-opacity',(100-s.blur)+'%');
    } else {
      delete html.dataset.lumaColor;html.style.removeProperty('--luma-opacity');
    }
    Luma.player.update(s);
  }
  function schedule(feed=true){
    if (!job) job=setTimeout(()=>{job=0;refresh();},130);
    if (feed && !scanJob) scanJob=setTimeout(()=>{scanJob=0;Luma.feed.update(Luma.settings);},360);
  }
  function navigate(){
    if (lastUrl!==location.href){
      lastUrl=location.href;
      Luma.player.clearCount();
      Luma.feed.reset();
    }
    schedule();
  }
  const interest='ytd-rich-grid-renderer,ytd-rich-item-renderer,#related,yt-lockup-view-model,ytd-compact-video-renderer,ytd-video-renderer,ytd-search';
  const player='ytd-watch-metadata,segmented-like-dislike-button-view-model,dislike-button-view-model,ytd-reel-video-renderer,video,#movie_player,ytd-watch-flexy';
  const observer=new MutationObserver(records=>{
    if (lastUrl!==location.href) return navigate();
    if (!Luma.settings.enabled || (job && scanJob)) return;
    let feed=false, watch=false;
    for (const rec of records){
      const node=rec.target;
      if (node.nodeType!==1 || node.closest('#luma-picks,#luma-interests,.luma-extra,.luma-count,#luma-ambient')) continue;
      if (node.closest('.ytp-chrome-bottom,.ytp-caption-window-container,ytd-comments')) continue;
      if(!feed && node.closest(interest)) feed=true;
      if(!watch && node.closest('ytd-watch-metadata,#actions,dislike-button-view-model,#dislike-button')) watch=true;
      for(const child of rec.addedNodes) {
        if (child.nodeType!==1 || child.id?.startsWith('luma-')) continue;
        if(!watch && (child.matches(player)||child.querySelector(player))) watch=true;
        if(!feed && (child.matches(interest)||child.querySelector(interest))) feed=true;
      }
      if(watch && feed) break;
    }
    if (watch || feed) schedule(feed);
  });
  Luma.settings=await Luma.load();
  chrome.storage.onChanged.addListener((changes,area)=>{
    if(area!=='local') return;
    for (const [k,v] of Object.entries(changes)) if (Object.hasOwn(Luma.defaults,k))
      Luma.settings[k]=v.newValue??Luma.defaults[k];
    refresh();schedule();
  });
  for (const name of ['yt-navigate-finish','yt-page-data-updated','yt-navigate-start','yt-player-updated'])
    document.addEventListener(name,navigate,true);
  window.addEventListener('popstate',navigate);
  window.addEventListener('pageshow',navigate);
  window.addEventListener('pagehide',()=>{Luma.mix.stop();});
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)schedule();});
  window.addEventListener('resize',()=>schedule(false));
  document.addEventListener('loadedmetadata',()=>schedule(false),true);
  observer.observe(document.documentElement,{subtree:true,childList:true});
  refresh();schedule();
})();

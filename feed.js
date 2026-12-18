'use strict';
Luma.feed = (() => {
  const clean = text => text.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
  const terms = Luma.topics;
  const text = (node,selector) => node.querySelector(selector)?.textContent.trim() || '';
  const row = document.createElement('section');
  row.id = 'luma-picks';
  const heading = document.createElement('div');
  const title = document.createElement('strong');
  title.textContent='Моя волна';
  const mix = document.createElement('button');
  mix.type='button';
  mix.textContent='Перемешать';
  mix.title='Новая подборка из загруженных рекомендаций';
  heading.append(title,mix);
  const items = document.createElement('div');
  items.className='luma-list';
  row.append(heading,items);
  let current=[], pool=[], key='', side=false;
  const normalizedTitle='a.ytLockupMetadataViewModelTitle, h3 a[href*="/watch?"], #video-title-link, #video-title, [role=heading] a';
  const channelSelector='ytd-channel-name, #channel-name, .yt-content-metadata-view-model__metadata-row:first-child .yt-core-attributed-string, .ytContentMetadataViewModelMetadataRow:first-child .ytCoreAttributedStringHost, yt-content-metadata-view-model a[href^="/@"], .yt-content-metadata-view-model__metadata-row, .ytContentMetadataViewModelMetadataRow';
  function watched(node) {
    const bar=node.querySelector('ytd-thumbnail-overlay-resume-playback-renderer #progress, .ytThumbnailOverlayProgressBarHostWatchedProgressBarSegment, [class*="WatchedProgressBarSegment"], [class*="progress-bar"][style*="width"]');
    const width=bar?.style.width || '';
    return width.endsWith('%') && parseFloat(width)>=85;
  }
  function cardData(node) {
    if(node.querySelector(excluded)){node.removeAttribute('data-luma-hidden');return null;}
    const opts=options;
    const a=node.querySelector('a[href*="/watch?"],a[href^="/shorts/"],a[href^="/live/"]');
    const id=a && Luma.videoId(a.href);
    const isShort=!!a?.pathname.startsWith('/shorts/');
    const label=node.querySelector(normalizedTitle);
    const name=label?.getAttribute('title')?.trim() || label?.textContent.trim() || a?.getAttribute('title') || a?.getAttribute('aria-label') || '';
    const channel=text(node,channelSelector);
    const handle=node.querySelector('a[href^="/@"]')?.getAttribute('href')?.split('/')[1]||'';
    const haystack=name+' '+channel+' '+handle;
    const seen=watched(node);
    const hidden=!!(opts.shorts && isShort || opts.watched && seen || muted.some(t=>Luma.mix.matches(t,haystack)));
    node.toggleAttribute('data-luma-hidden',hidden);
    const topic=favorites.find(t=>Luma.mix.matches(t,haystack));
    const duration=text(node,'ytd-thumbnail-overlay-time-status-renderer,yt-thumbnail-badge-view-model').match(/\d{1,3}:\d\d(?::\d\d)?/)?.[0]||'';
    return {id,name,channel,topic,seen,isShort,hidden,group:clean(channel)||id,node,handle,duration};
  }
  function show(picks) {
    current=picks;
    items.replaceChildren();
    for(const video of picks){
      const link=document.createElement('a');
      link.href='/watch?v='+video.id;
      const image=document.createElement('img');
      image.alt='';image.loading='lazy';
      image.src=video.node.querySelector('img[src*=".ytimg.com/"]')?.src || 'https://i.ytimg.com/vi/'+video.id+'/mqdefault.jpg';
      const box=document.createElement('div');
      const name=document.createElement('b');
      name.textContent=video.name;
      link.title=video.name;
      const by=document.createElement('span');
      by.textContent=video.channel;
      box.append(name,by);
      if (video.topic) {
        const tag=document.createElement('em');
        tag.textContent='#'+video.topic;
        box.append(tag);
      }
      link.append(image,box);
      items.append(link);
    }
    mix.hidden=pool.length<=picks.length && picks.length<2;
  }
  function shuffle(repeat=false) {
    const previous=new Set(repeat ? current.map(v=>v.id):[]);
    const ranked=pool.map(v=>({v,score:(v.topic?3:0)+Math.random()-(previous.has(v.id)?5:0)}))
      .sort((a,b)=>b.score-a.score);
    const used=new Set(), picks=[];
    const count=side?1:4;
    for(const {v} of ranked) {
      if (used.has(v.group)) continue;
      used.add(v.group);
      picks.push(v);
      if (picks.length===count) break;
    }
    show(picks);
  }
  mix.addEventListener('click',()=>shuffle(true));
  // Keep the index local to one visible YouTube grid. Card elements can be reused.
  const cards='ytd-rich-item-renderer,ytd-compact-video-renderer,yt-lockup-view-model';
  const excluded='ytd-rich-section-renderer,ytd-ad-slot-renderer,ytd-display-ad-renderer,ad-slot-renderer';
  const bars='ytd-thumbnail-overlay-resume-playback-renderer #progress,[class*="WatchedProgressBarSegment"],[class*="progress-bar"]';
  const index=new Map(), pending=new Set();
  let root,options, favorites=[],muted=[],watchId,settingsKey='',idle=0,dirty=false,sorted=true;
  let searchTimer=0,savedSearch='',searching=false,waiting=false;
  const connected=()=>!waiting && (!root || root.isConnected && !root.closest('[hidden]'));
  function reset(){
    observer.disconnect();
    cancelIdleCallback(idle);idle=0;
    clearTimeout(searchTimer);searchTimer=0;savedSearch='';searching=false;
    Luma.mix.stop();
    row.remove();current=[];pool=[];key='';
    for(const [node,data] of index) if(data?.hidden) node.removeAttribute('data-luma-hidden');
    index.clear();pending.clear();
    root=null;settingsKey='';dirty=false;sorted=true;waiting=false;
  }
  function queue(node){
    if(node.parentElement?.closest(cards+','+excluded)) return;
    pending.add(node);
  }
  function discover(node){
    if(node.matches(cards)) queue(node);
    else if(node.childElementCount) node.querySelectorAll(cards).forEach(queue);
  }
  function enqueue(){
    if(!idle) idle=requestIdleCallback(process,{timeout:100});
  }
  function process(deadline){
    idle=0;
    if(!chrome.runtime?.id) return reset();
    if(!root?.isConnected) return;
    // Leave room for scrolling and painting, even when hundreds of cards arrive together.
    const until=performance.now()+4;
    let count=0;
    for(const node of pending){
      pending.delete(node);
      const old=index.get(node);
      if(!root.contains(node) || node.parentElement.closest(cards+','+excluded)){
        if(index.delete(node)) dirty=true;
        if(old?.hidden) node.removeAttribute('data-luma-hidden');
      }else{
        const data=cardData(node);
        if(old!==data && (!old || !data || old.id!==data.id || old.name!==data.name || old.channel!==data.channel ||
           old.handle!==data.handle || old.seen!==data.seen || old.hidden!==data.hidden ||
           old.isShort!==data.isShort || old.topic!==data.topic || old.duration!==data.duration)){
          index.set(node,data);
          dirty=true;
        }
      }
      if(++count>=48 || performance.now()>=until || (!deadline.didTimeout && deadline.timeRemaining()<1)) break;
    }
    if(pending.size) enqueue();
    else if(dirty) render();
  }
  const observer=new MutationObserver(records=>{
    if(!chrome.runtime?.id) return reset();
    if(searching){
      if(!searchTimer) searchTimer=setTimeout(()=>{searchTimer=0;collectSearch(options);},250);
      return;
    }
    let removed=false;
    for(const record of records){
      const target=record.target.nodeType===1 ? record.target : record.target.parentElement;
      if(!target) continue;
      if(record.type==='attributes'){
        if(record.attributeName==='style' ? !target.matches(bars) : !target.matches('a,#video-title')) continue;
      }
      const node=target.closest(cards);
      if(node){
        const owner=node.parentElement?.closest('ytd-rich-item-renderer,ytd-compact-video-renderer') || node;
        if(index.has(owner) || pending.has(owner)) pending.add(owner);
        continue;
      }
      if(record.type!=='childList' || target.closest('#luma-picks,#luma-interests,.luma-extra')) continue;
      for(const child of record.addedNodes){
        if(child.nodeType!==1 || child.matches('#luma-picks,#luma-interests,.luma-extra')) continue;
        if(record.nextSibling) sorted=false;
        discover(child);
      }
      for(const child of record.removedNodes){
        if(child.nodeType!==1 || child.matches('#luma-picks,#luma-interests,.luma-extra')) continue;
        if(index.has(child)) pending.add(child);
        else if(child.childElementCount) removed=true;
        dirty=true;sorted=false;
      }
    }
    if(removed) for(const node of index.keys()) if(!root.contains(node)) pending.add(node);
    if(pending.size) enqueue();
  });
  function collectSearch(opts){
    const term=clean(new URL(location.href).searchParams.get('search_query')||'');
    if(!opts.picks || !term || !terms(opts.favorite).includes(term) || terms(opts.muted).includes(term)) return;
    const videos=new Map();
    const search=root;
    if(!search) return;
    for (const card of search.querySelectorAll('ytd-video-renderer,yt-lockup-view-model')){
      if(card.closest('ytd-ad-slot-renderer,ytd-reel-shelf-renderer,ytd-promoted-sparkles-web-renderer')) continue;
      const link=card.querySelector('a[href*="/watch?"]');
      const id=link && Luma.videoId(link.href);
      const name=text(card,normalizedTitle)||link?.title;
      if (!id || !name || watched(card)) continue;
      const channel=text(card,channelSelector);
      const handle=card.querySelector('a[href^="/@"]')?.getAttribute('href')?.split('/')[1]||'';
      const duration=text(card,'ytd-thumbnail-overlay-time-status-renderer,yt-thumbnail-badge-view-model').match(/\d{1,3}:\d\d(?::\d\d)?/)?.[0]||'';
      videos.set(id,{id,name,channel,handle,duration});
      if(videos.size>=24) break;
    }
    const signature=JSON.stringify([term,...videos.keys()]);
    if(videos.size>=24) observer.disconnect();
    if(!videos.size || signature===savedSearch) return;
    savedSearch=signature;
    chrome.runtime.sendMessage({type:'luma-viewed-search',term,videos:[...videos.values()]}).catch(()=>{savedSearch='';});
  }
  function render(){
    dirty=false;
    const opts=options;
    if(!opts.picks) {Luma.mix.stop();row.remove();current=[];return;}
    const unique=new Map(), slots=[], ids=new Set([watchId]);
    // Appends keep insertion order. Recycled or prepended rows need DOM order.
    if(!sorted){
      const ordered=Array.from(index);
      ordered.sort(([a],[b])=>a===b ? 0 : a.compareDocumentPosition(b)&Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1);
      index.clear();
      for(const [node,data] of ordered) index.set(node,data);
      sorted=true;
    }
    for(const data of index.values()){
      if(!data?.id) continue;
      ids.add(data.id);
      if(!data.hidden && !data.isShort && data.name) {
        slots.push(data.node);
        if(!data.seen && data.id!==watchId) unique.set(data.id,data);
      }
    }
    pool=Array.from(unique.values());
    if(favorites.length) {
      Luma.mix.update({root,slots,ids,local:pool,side,terms:favorites,muted,interval:opts.interval,seed:opts.mixSeed});
      row.remove();current=[];return;
    }
    Luma.mix.stop();
    if (!pool.length) {row.remove();current=[];return;}
    const newKey=JSON.stringify([watchId,opts.mixSeed]);
    const needsRefresh=key!==newKey || !current.length || current.some(v=>!unique.has(v.id)) ||
      (current.length<(side?1:4) && new Set(pool.map(v=>v.group)).size>current.length);
    key=newKey;
    if (needsRefresh) shuffle();
    else if(current.some(v=>unique.get(v.id)!==v)) show(current.map(v=>unique.get(v.id)));
    else mix.hidden=pool.length<=current.length && current.length<2;
    row.classList.toggle('luma-side',side);
    if (row.parentElement!==root) {
      const first=side ? root.firstElementChild : root.querySelector(':scope > #contents');
      root.insertBefore(row,first);
    }
  }
  function update(opts){
    const home=location.pathname==='/';
    side=/^\/(watch|live)(\/|$)/.test(location.pathname);
    const search=location.pathname==='/results';
    if (!opts.enabled || (!home && !side && !search) || (side && (opts.focus || opts.quiet)) ||
        (!opts.muted && !opts.shorts && !opts.watched && !opts.picks)) return reset();
    const blocked=terms(opts.muted);
    const wanted=terms(opts.favorite).filter(t=>!blocked.some(m=>Luma.mix.matches(m,t)));
    const term=search && clean(new URL(location.href).searchParams.get('search_query')||'');
    if(search && (!opts.picks || !wanted.includes(term))) return reset();
    const next=search ? document.querySelector('ytd-search:not([hidden])') :
      home ? document.querySelector('ytd-browse:not([hidden]) ytd-rich-grid-renderer') ||
             document.querySelector('ytd-browse[page-subtype="home"]:not([hidden]) #primary')
           : document.querySelector('ytd-watch-flexy:not([hidden]) #related, ytd-watch-grid:not([hidden]) #related');
    if(!next){reset();waiting=true;return;}
    if(next!==root || search!==searching) reset();
    options={...opts};watchId=Luma.videoId();muted=blocked;favorites=wanted;
    const nextKey=JSON.stringify([term,watchId,muted,favorites,opts.shorts,opts.watched,opts.picks,opts.interval,opts.mixSeed]);
    if(root && nextKey===settingsKey) return;
    settingsKey=nextKey;
    const initial=!root;
    root=next;searching=search;waiting=false;
    if(search){
      observer.observe(root,{childList:true,subtree:true,attributes:true,attributeFilter:['href','title']});
      collectSearch(options);return;
    }
    if(initial){
      observer.observe(root,{childList:true,subtree:true,characterData:true,attributes:true,attributeFilter:['href','title','style']});
      discover(root);
    }else{
      for(const node of index.keys()) pending.add(node);
    }
    dirty=true;
    if(pending.size) enqueue();
    else render();
  }
  return {update,reset,connected};
})();

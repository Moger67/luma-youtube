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
  function cardData(node, favorites, muted, opts, slots, ids) {
    const a=node.querySelector('a[href*="/watch?"],a[href^="/shorts/"],a[href^="/live/"]');
    const id=a && Luma.videoId(a.href);
    const isShort=!!a?.pathname.startsWith('/shorts/');
    const label=node.querySelector(normalizedTitle);
    const name=label?.getAttribute('title')?.trim() || label?.textContent.trim() || a?.getAttribute('title') || a?.getAttribute('aria-label') || '';
    const channel=text(node,channelSelector);
    const handle=node.querySelector('a[href^="/@"]')?.getAttribute('href')?.split('/')[1]||'';
    const haystack=clean(name+' '+channel+' '+handle);
    const seen=watched(node);
    const hidden=!!(opts.shorts && isShort || opts.watched && seen || muted.some(t=>Luma.mix.matches(t,haystack)));
    node.toggleAttribute('data-luma-hidden',hidden);
    if(id) ids.add(id);
    if(id && !hidden && !isShort && name) slots.push(node);
    if (!id || !name || hidden || isShort || seen || id===Luma.videoId()) return null;
    const topic=favorites.find(t=>Luma.mix.matches(t,haystack));
    const src=node.querySelector('img[src*=".ytimg.com/"]')?.src;
    const duration=text(node,'ytd-thumbnail-overlay-time-status-renderer,yt-thumbnail-badge-view-model').match(/\d{1,3}:\d\d(?::\d\d)?/)?.[0]||'';
    return {id,name,channel,topic,src,group:clean(channel)||id,node,handle,duration};
  }
  function show(picks) {
    current=picks;
    items.replaceChildren();
    for(const video of picks){
      const link=document.createElement('a');
      link.href='/watch?v='+video.id;
      const image=document.createElement('img');
      image.alt='';image.loading='lazy';
      image.src=video.src || 'https://i.ytimg.com/vi/'+video.id+'/mqdefault.jpg';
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
  function reset(){
    Luma.mix.stop();
    row.remove();current=[];pool=[];key='';
    document.querySelectorAll('[data-luma-hidden]').forEach(n=>n.removeAttribute('data-luma-hidden'));
  }
  let savedSearch='';
  function collectSearch(opts){
    const term=clean(new URL(location.href).searchParams.get('search_query')||'');
    if(!opts.picks || !term || !terms(opts.favorite).includes(term) || terms(opts.muted).includes(term)) return;
    const videos=new Map();
    const search=document.querySelector('ytd-search:not([hidden])');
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
    if(!videos.size || signature===savedSearch) return;
    savedSearch=signature;
    chrome.runtime.sendMessage({type:'luma-viewed-search',term,videos:[...videos.values()]}).catch(()=>{savedSearch='';});
  }
  function update(opts){
    if(opts.enabled && location.pathname==='/results'){
      reset();collectSearch(opts);return;
    }
    savedSearch='';
    side=['/watch','/live'].includes(location.pathname.split('/').slice(0,2).join('/'));
    const home=location.pathname==='/';
    if (!opts.enabled || (!home && !side) || (side && (opts.focus || opts.quiet))) return reset();
    const root=home ? document.querySelector('ytd-browse[page-subtype="home"]:not([hidden]) ytd-rich-grid-renderer, ytd-browse:not([hidden]) ytd-rich-grid-renderer') || document.querySelector('ytd-browse[page-subtype="home"]:not([hidden]) #primary')
      : document.querySelector('ytd-watch-flexy:not([hidden]) #secondary #related, ytd-watch-grid:not([hidden]) #related') || document.querySelector('ytd-watch-flexy:not([hidden]) #related');
    if (!root || (!opts.muted && !opts.shorts && !opts.watched && !opts.picks)) return reset();
    const muted=terms(opts.muted), favorites=terms(opts.favorite).filter(t=>!muted.some(m=>Luma.mix.matches(m,t)));
    const nodes=root.querySelectorAll('ytd-rich-item-renderer,yt-lockup-view-model,ytd-compact-video-renderer');
    const unique=new Map(), slots=[], ids=new Set([Luma.videoId()]);
    for(const node of nodes) {
      if (node.parentElement.closest('ytd-rich-item-renderer,ytd-compact-video-renderer,ytd-rich-section-renderer,ytd-ad-slot-renderer') || node.querySelector('ytd-ad-slot-renderer, ytd-display-ad-renderer, ad-slot-renderer')) continue;
      const data=cardData(node,favorites,muted,opts,slots,ids);
      if (data) unique.set(data.id,data);
    }
    pool=Array.from(unique.values());
    if(opts.picks && favorites.length) {
      const mixed=Luma.mix.update({root,slots,ids,local:pool,side,terms:favorites,muted,interval:opts.interval,seed:opts.mixSeed});
      if(mixed){row.remove();current=[];return;}
    } else Luma.mix.stop();
    if (!opts.picks || !pool.length) {row.remove();current=[];return;}
    const newKey=JSON.stringify([location.pathname,Luma.videoId(),favorites,muted,opts.watched,opts.shorts,opts.mixSeed]);
    const needsRefresh=key!==newKey || !current.length || current.some(v=>!unique.has(v.id)) ||
      (current.length<(side?1:4) && new Set(pool.map(v=>v.group)).size>current.length) ||
      (!current.some(v=>v.topic) && pool.some(v=>v.topic));
    key=newKey;
    if (needsRefresh) shuffle();
    else mix.hidden=pool.length<=current.length && current.length<2;
    row.classList.toggle('luma-side',side);
    if (row.parentElement!==root) {
      const first=home ? root.querySelector(':scope > #contents') : root.firstElementChild;
      root.insertBefore(row,first);
    }
  }
  return {update,reset};
})();

'use strict';
Luma.mix=(()=>{
  // Match named categories as well as a channel name, @handle or literal phrase.
  const categories=[
    [/^(подкаст(?:ы|а|ов)?|podcasts?)$/,/(?:^|[^\p{L}])(?:подкаст|podcast)/u],
    [/^(новости|новость|news)$/,/(?:^|[^\p{L}])(?:новост|news\b|сводк[аи]|выпуск вестей|вести дня|дайджест новостей)/u],
    [/^(спорт|sports?)$/,/(?:^|[^\p{L}])(?:спорт(?:а|ом|ив|смен|у|е|(?!\p{L}))|sports?\b|футбол|хокке|баскетбол|волейбол|биатлон|теннис|фигурно[ег] катани|чемпионат|бокс(?:а|ер|ом|(?!\p{L}))|мма(?!\p{L})|ufc\b|нхл|кхл|олимпиад[аы] по спорт)/u]
  ];
  const clean=t=>t.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim();
  function matches(term,label) {
    const hay=clean(label);
    if(term.startsWith('@')) return hay.split(/\s+/).includes(term);
    const group=categories.find(([pattern])=>pattern.test(term));
    return group ? group[1].test(hay) : hay.includes(term);
  }
  let signature='', generation=0, results=[], ready=false, config, timer, observer, sample, dimensions;
  const cards=new Map(), promoted=new Set();
  const panel=document.createElement('section');
  panel.id='luma-interests';
  const notice=document.createElement('div'), topics=document.createElement('div'), standalone=document.createElement('div');
  standalone.className='luma-standalone';
  panel.append(notice,topics,standalone);
  let linkKey='',progress='',retry;
  function showPanel(){
    const {root,terms,side,slots}=config;
    const available=results.filter(list=>list?.length).length;
    const missing=terms.filter(t=>!results.some(list=>list?.[0]?.topic===t));
    const links=missing.length && ready ? missing : terms;
    const label=!ready?'Ищем видео по темам…':available===0?
      (cards.size?'Подобрано из ленты. Больше видео по темам':'Поиск временно недоступен. Открой тему на YouTube и вернись в ленту.'):
      missing.length?'Найти больше видео по темам':!cards.size?'Новых совпадений нет. Посмотреть на YouTube':'Мои интересы';
    if(progress!==label) {progress=label;notice.textContent=label;}
    const next=JSON.stringify(links);
    if(linkKey!==next){
      linkKey=next;topics.replaceChildren();
      for(const term of links){
        const a=document.createElement('a');
        a.href='/results?search_query='+encodeURIComponent(term);
        a.textContent='✦ '+term;
        a.title='Открыть поиск YouTube по теме «'+term+'»';
        topics.append(a);
      }
    }
    const show=!ready || !slots.length || missing.length || !cards.size;
    if(!show){panel.remove();return;}
    panel.classList.toggle('luma-narrow',side);
    if(panel.parentElement!==root) {
      const first=side?root.firstElementChild:root.querySelector(':scope > #contents');
      root.insertBefore(panel,first);
    }
  }
  function clear(){
    observer?.disconnect();observer=sample=dimensions=null;
    panel.remove();
    for(const node of promoted) node.removeAttribute('data-luma-promoted');
    promoted.clear();
    for(const node of cards.values()) node.remove();
    cards.clear();
  }
  function stop(){
    if(!signature) return;
    clearTimeout(timer);clearTimeout(retry);
    generation++;signature='';results=[];config=null;ready=false;clear();
  }
  function create(v,side) {
    const a=document.createElement('a');
    a.className='luma-extra'+(side?' luma-related':'');
    a.href='/watch?v='+v.id;
    a.title=v.name;
    const cover=document.createElement('div');
    const img=document.createElement('img');
    img.src='https://i.ytimg.com/vi/'+v.id+'/mqdefault.jpg';
    img.loading='lazy';img.alt='';
    const length=document.createElement('time');
    length.textContent=v.duration||'';
    cover.append(img,length);
    const meta=document.createElement('div');
    const label=document.createElement('b');
    label.textContent=v.name;
    const channel=document.createElement('span');
    channel.textContent=v.channel;
    const details=document.createElement('span');
    details.textContent=[v.views,v.age].filter(Boolean).join(' · ');
    const badge=document.createElement('em');
    badge.textContent='✦ '+v.topic;
    meta.append(label,channel,details,badge);
    a.append(cover,meta);
    return a;
  }
  function sizeCard(card){
    if(!dimensions || card.parentElement===standalone) return;
    const {width,margin}=dimensions;
    if(card.style.width!==width) card.style.width=width;
    if(card.style.margin!==margin) card.style.margin=margin;
  }
  function measure(entries) {
    // ResizeObserver supplies the size after layout, without a synchronous reflow.
    for(const entry of entries){
      if(entry.target!==sample || !sample.isConnected) continue;
      const width=entry.borderBoxSize[0].inlineSize;
      if(!width) continue;
      dimensions={width:width+'px',margin:getComputedStyle(sample).margin};
      cards.forEach(sizeCard);
    }
  }
  function place(){
    if(!config?.root.isConnected) return;
    const {slots,side,interval,ids,muted,local,terms}=config;
    const used=new Set(),groups=new Set(),plan=[],moved=new Set();
    const videos=terms.map((term,index)=>{
      const remote=(results[index]||[]).filter(v=>!ids.has(v.id)&&!muted.some(t=>matches(t,[v.name,v.channel,v.handle,v.topic].join(' '))));
      if(remote.length) return remote;
      const list=local.filter(v=>v.topic===term);
      if(!list.length) return [];
      const start=config.seed%list.length;
      return list.slice(start).concat(list.slice(0,start));
    });
    const every=Math.max(1,interval-1);
    const count=Math.min(36,slots.length?Math.max(1,Math.floor(slots.length/every)):Math.max(4,videos.length));
    for(let i=0;i<count;i++){
      let v;
      for(let pass=0;pass<2 && !v;pass++) {
        for(let j=0;j<videos.length && !v;j++) {
          const bucket=videos[(i+j)%videos.length];
          v=bucket.find(x=>!used.has(x.id) && (pass || !groups.has(x.channel)));
        }
      }
      if(!v) break;
      used.add(v.id);groups.add(v.channel);
      if(v.node) moved.add(v.node);
      plan.push(v);
    }
    for(const original of promoted) if(!moved.has(original)) {
      original.removeAttribute('data-luma-promoted');promoted.delete(original);
    }
    for(const original of moved) if(!promoted.has(original)){
      original.setAttribute('data-luma-promoted','');promoted.add(original);
    }
    const regular=slots.filter(n=>!moved.has(n));
    for(const [id,node] of cards) if(!used.has(id)) {node.remove();cards.delete(id);}
    let previous=null;
    for(const [i,v] of plan.entries()){
      let node=cards.get(v.id);
      if(!node || node.title!==v.name || node.querySelector('em').textContent!=='✦ '+v.topic ||
         node.querySelector('span').textContent!==v.channel || node.querySelector('time').textContent!==(v.duration||'')){
        node?.remove();node=create(v,side);cards.set(v.id,node);
      }
      const index=(i+1)*every-1;
      const anchor=regular[index]||previous||regular.at(-1)||slots[0];
      if(anchor?.isConnected) {
        if(anchor.nextElementSibling!==node) {anchor.after(node);sizeCard(node);}
      } else if(node.parentElement!==standalone) {
        node.style.width=node.style.margin='';
        standalone.append(node);
      }
      previous=node;
    }
    showPanel();
    if(!side && sample!==regular[0]){
      observer?.disconnect();
      sample=regular[0];
      if(sample){
        observer??=new ResizeObserver(measure);
        observer.observe(sample,{box:'border-box'});
      }
    }
  }
  async function load(terms,seq,seed) {
    for(const [index,term] of terms.entries()){
      if(seq!==generation) return;
      let list=[];
      try{list=await chrome.runtime.sendMessage({type:'luma-search',term})||[];}catch{}
      if(seq!==generation) return;
      if (seed && list.length>1) {
        const start=seed%list.length;
        list=list.slice(start).concat(list.slice(0,start));
      }
      results[index]=list.map(v=>({...v,topic:term}));
      if(list.length) place();
    }
    if(seq!==generation) return;
    ready=true;place();
    if(results.some(list=>!list.length)){
      retry=setTimeout(()=>{if(seq===generation && !document.hidden) load(terms,seq,seed);},15*60*1000);
    }
  }
  function update(data){
    const {terms,side,seed}=data;
    const key=JSON.stringify([terms,side,seed,Luma.videoId()]);
    const start=terms.length>6?seed%terms.length:0;
    const topics=terms.slice(start).concat(terms.slice(0,start)).slice(0,6);
    if(key!==signature){
      stop();signature=key;
      const seq=++generation;
      timer=setTimeout(()=>load(topics,seq,seed),800);
    }
    config={...data,terms:topics};
    place();
    return true;
  }
  chrome.runtime.onMessage.addListener((message,sender,reply)=>{
    if(sender.id!==chrome.runtime.id || message?.type!=='luma-mix-status') return;
    const s=Luma.settings;
    if(!s || !s.enabled || !s.picks) return reply('Подбор выключен.');
    if(location.pathname!=='/' && !Luma.videoId()) return reply('Подборка видна на главной и рядом с видео.');
    if(Luma.videoId() && (s.focus || s.quiet)) return reply('В этом режиме подборка видна на главной.');
    if(!Luma.topics(s.favorite).some(t=>!Luma.topics(s.muted).some(m=>matches(m,t)))) return reply('Все указанные темы скрыты фильтром.');
    if(!config || !ready) return reply('Подбираем видео по темам…');
    const activeTopics=new Set([...cards.values()].map(n=>n.querySelector('em').textContent));
    if(!cards.size) return reply('Нет совпадений. Открой тему в ленте YouTube.');
    if(!results.some(list=>list.length)) return reply('Из ленты · '+cards.size+' видео · поиск недоступен');
    reply('В подборке '+cards.size+' видео · '+activeTopics.size+' из '+config.terms.length+' тем');
  });
  return {matches,update,stop};
})();


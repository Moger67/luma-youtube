'use strict';
Luma.cinema=(()=>{
  const html=document.documentElement;
  const exit=document.createElement('button');
  exit.type='button';exit.id='luma-quiet-exit';exit.textContent='✕   Выйти   ·   Esc';
  let active=false,fade,video,wall,bars,host,strength,shape=0,frameId=0,due=0,lastPaint=0,events;
  const isWatch=()=>Luma.videoId() && !location.pathname.startsWith('/shorts/');
  const leave=()=>chrome.storage.local.set({quiet:false});
  exit.onclick=leave;
  function showExit(){
    if(!active) return;
    exit.classList.add('luma-visible');
    clearTimeout(fade);
    fade=setTimeout(()=>exit.classList.remove('luma-visible'),2100);
  }
  document.addEventListener('pointermove',showExit,{passive:true});
  document.addEventListener('keydown',e=>{
    if(!Luma.settings?.enabled || !isWatch() || e.repeat || e.target.closest?.('input,textarea,[contenteditable=true]')) return;
    if(e.altKey && e.code==='KeyM' && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();e.stopPropagation();
      chrome.storage.local.set({quiet:!Luma.settings.quiet});
    } else if (active && e.key==='Escape' && !document.fullscreenElement &&
      !document.querySelector('tp-yt-paper-dialog[opened],yt-confirm-dialog-renderer:not([hidden])')) {
      e.preventDefault();e.stopPropagation();leave();
    }
  },true);
  function mode(on){
    if(active===on) return;
    active=on;
    html.toggleAttribute('data-luma-quiet',on);
    if(on) {document.body.append(exit);showExit();}
    else {clearTimeout(fade);exit.remove();html.style.removeProperty('--luma-ratio');}
    requestAnimationFrame(()=>window.dispatchEvent(new Event('resize')));
  }
  // Blur a thumbnail once per presented frame instead of filtering the full viewport.
  const source=document.createElement('canvas');
  const input=source.getContext('2d',{alpha:false});
  const filtered=document.createElement('canvas');
  const soft=filtered.getContext('2d',{alpha:false});
  function layer(id){
    const c=document.createElement('canvas');
    c.id=id;c.hidden=true;c.setAttribute('aria-hidden','true');
    return c;
  }
  function hide(){
    if(wall) wall.hidden=true;
    if(bars) bars.hidden=true;
    if(html.hasAttribute('data-luma-wall')) html.removeAttribute('data-luma-wall');
    lastPaint=0;
  }
  function cancel(){
    if(frameId && video) video.cancelVideoFrameCallback(frameId);
    frameId=0;due=0;
  }
  let visible=true;
  // Keep the last frame on the wall while the player is scrolled out of view.
  const visibility=new IntersectionObserver(entries=>{
    for(const entry of entries){
      if(entry.target!==host || visible===entry.isIntersecting) continue;
      visible=entry.isIntersecting;
      refresh();
    }
  });
  const sizes=new ResizeObserver(entries=>{
    for(const entry of entries) if(entry.target===host) {
      const {width,height}=entry.contentRect;
      shape=height ? width/height : 0;
      refresh();
    }
  });
  function draw(now,force){
    if (!host?.isConnected || !video.videoWidth || !video.videoHeight ||
        host.classList.contains('ad-showing') || video.mediaKeys) return hide();
    if(video.readyState<2) return;
    const ratio=video.videoWidth/video.videoHeight;
    if(active && html.style.getPropertyValue('--luma-ratio')!==String(ratio)) html.style.setProperty('--luma-ratio',ratio);
    const inside=!!(bars && shape && Math.abs(ratio/shape-1)>.018);
    const outside=!!(wall && !document.fullscreenElement);
    if(!outside && !inside) return hide();
    if(wall && !wall.isConnected) document.body.prepend(wall);
    if(html.hasAttribute('data-luma-wall')!==outside) html.toggleAttribute('data-luma-wall',outside);
    if(inside && bars.parentElement!==host) host.prepend(bars);
    const width=Math.max(24,Math.round(72*Math.min(1,ratio)));
    const height=Math.max(24,Math.round(72*Math.min(1,1/ratio)));
    try {
      if(source.width!==width || source.height!==height){
        source.width=width;
        source.height=height;
        filtered.width=Math.round(width/3);
        filtered.height=Math.round(height/3);
        soft.imageSmoothingQuality='medium';
        force=true;
      }
      input.drawImage(video,0,0,width,height);
      soft.drawImage(source,0,0,filtered.width,filtered.height);
      const alpha=force||!lastPaint?1:1-Math.exp(-(now-lastPaint)/47);
      for(const [canvas,show] of [[wall,outside],[bars,inside]]){
        if(!canvas) continue;
        if(!show){if(!canvas.hidden)canvas.hidden=true;continue;}
        if(canvas.width!==width || canvas.height!==height){
          canvas.width=width;canvas.height=height;
        }
        const ctx=canvas.getContext('2d',{alpha:false});
        ctx.globalAlpha=canvas.hidden?1:alpha;
        ctx.drawImage(filtered,0,0,width,height);
        if(canvas.hidden) canvas.hidden=false;
      }
      lastPaint=now;
    } catch {hide();}
  }
  function nextFrame(now){
    frameId=0;
    if(!chrome.runtime?.id){disconnect();mode(false);return;}
    if(!video || document.hidden || !visible) return;
    // Keep a steady cadence on both 24/25/30 and 50/60 fps sources.
    if(now>=due-5) {
      draw(now,false);
      due=due && now-due<32 ? due+1000/30 : now+1000/30;
    }
    schedule();
  }
  function schedule(){
    if(!frameId && video && !video.paused && !video.ended && !document.hidden &&
        ((wall && !document.fullscreenElement) || (bars && shape && Math.abs(video.videoWidth/video.videoHeight/shape-1)>.018)))
      frameId=video.requestVideoFrameCallback(nextFrame);
  }
  function refresh(){
    cancel();
    if(!video || document.hidden || !visible) return;
    draw(performance.now(),true);
    schedule();
  }
  function disconnect(){
    cancel();events?.abort();sizes.disconnect();visibility.disconnect();visible=true;
    hide();wall?.remove();bars?.remove();
    video=host=wall=bars=null;
  }
  function update(opts,next){
    const quiet=!!(opts.enabled && opts.quiet && isWatch() && next);
    const changed=quiet!==active;
    mode(quiet);
    if(next && opts.wall) {
      if(strength!==opts.intensity) html.style.setProperty('--luma-power',opts.intensity/100);
      strength=opts.intensity;
    } else if(strength!==undefined) {strength=undefined;html.style.removeProperty('--luma-power');}
    const needsWall=!!(next && opts.wall),needsBars=!!(next && opts.glow);
    const player=next?.closest('#movie_player');
    if(!needsWall && !needsBars && !quiet || !player) {
      if(video) disconnect();
      return;
    }
    if(video===next && host===player && !!wall===needsWall && !!bars===needsBars) {
      if(changed) refresh();
      return;
    }
    disconnect();
    video=next;host=player;
    wall=needsWall?layer('luma-wall'):null;
    bars=needsBars?layer('luma-ambient'):null;
    events=new AbortController();
    for(const name of ['loadeddata','resize','playing','pause','seeked','ended','emptied'])
      video.addEventListener(name,refresh,{signal:events.signal});
    sizes.observe(host);
    visibility.observe(host);
    shape=host.clientHeight ? host.clientWidth/host.clientHeight : 0;
    refresh();
  }
  document.addEventListener('visibilitychange',refresh);
  document.addEventListener('fullscreenchange',refresh);
  return {update};
})();

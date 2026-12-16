'use strict';
// Accept only the embedded JSON and never execute scripts from search results.
function readResults(html) {
  const match=/(?:\b(?:var\s+)?ytInitialData|window\[['"]ytInitialData['"]\])\s*=\s*\{/.exec(html);
  if(!match) return [];
  let depth=1,quoted=false,i=match.index+match[0].length;
  const start=i-1;
  for(;i<html.length && depth;i++){
    const c=html[i];
    if(quoted && c==='\\') {i++;continue;}
    if(c==='"') quoted=!quoted;
    else if(!quoted && c==='{') depth++;
    else if(!quoted && c==='}') depth--;
  }
  if(depth) return [];
  const tree=JSON.parse(html.slice(start,i));
  const found=new Map();
  const label=t=>(t?.simpleText||t?.content||t?.runs?.map(r=>r.text).join('')||'').trim();
  function visit(o) {
    if (!o || typeof o!=='object' || found.size>=24) return;
    if (o.videoRenderer) {
      const v=o.videoRenderer, id=v.videoId, name=label(v.title), owner=v.ownerText||v.longBylineText;
      const duration=label(v.lengthText)||label(v.thumbnailOverlays?.find(t=>t.thumbnailOverlayTimeStatusRenderer)?.thumbnailOverlayTimeStatusRenderer?.text);
      const handle=owner?.runs?.[0]?.navigationEndpoint?.browseEndpoint?.canonicalBaseUrl?.slice(1)||'';
      if (/^[\w-]{11}$/.test(id||'') && name && !v.navigationEndpoint?.reelWatchEndpoint &&
          !v.thumbnailOverlays?.some(t=>t.thumbnailOverlayTimeStatusRenderer?.style==='SHORTS')) {
        found.set(id,{id,name:name.slice(0,200),channel:label(owner).slice(0,100),handle,duration,
          age:label(v.publishedTimeText),views:label(v.shortViewCountText)});
      }
      return;
    }
    if(o.lockupViewModel) {
      const v=o.lockupViewModel, id=v.contentId, meta=v.metadata?.lockupMetadataViewModel;
      const name=label(meta?.title);
      if(v.contentType==='LOCKUP_CONTENT_TYPE_VIDEO' && /^[\w-]{11}$/.test(id||'') && name){
        const row=meta?.metadata?.contentMetadataViewModel?.metadataRows?.[0];
        found.set(id,{id,name:name.slice(0,200),channel:label(row?.metadataParts?.[0]?.text),duration:''});
      }
      return;
    }
    if (o.adSlotRenderer || o.promotedVideoRenderer || o.shelfRenderer || o.reelShelfRenderer) return;
    for (const child of Object.values(o)) visit(child);
  }
  visit(tree?.contents?.twoColumnSearchResultsRenderer?.primaryContents || tree?.contents);
  return [...found.values()];
}
const searches=new Map();
const session=chrome.storage.session;
let queue=Promise.resolve();
async function allowed(term){
  const s=await Luma.load();
  return s.enabled && s.picks && Luma.topics(s.favorite).includes(term) && !Luma.topics(s.muted).includes(term);
}
async function topicSearch(term) {
  const key='luma-search:'+term;
  const stored=await session.get([key,'lumaBlockedUntil']);
  const cached=stored[key];
  const previous=cached?.videos||[];
  if (previous.length && cached.until>Date.now()) return previous;
  if (stored.lumaBlockedUntil>Date.now() || !(await allowed(term))) return previous;
  let delay=60000;
  try {
    const url=new URL('https://www.youtube.com/results');
    url.searchParams.set('search_query',term);
    url.searchParams.set('hl','ru');
    const r=await fetch(url,{credentials:'omit',referrerPolicy:'no-referrer',redirect:'manual',
      cache:'no-store',signal:AbortSignal.timeout(9000)});
    if (r.ok) {
      const videos=readResults(await r.text());
      if(videos.length && await allowed(term)){
        await session.set({[key]:{until:Date.now()+1200000,videos}});
        return videos;
      }
    } else if (r.status===429 || r.status===403 || r.type==='opaqueredirect') {
      const wait=r.headers.get('Retry-After');
      delay=Math.max(900000,(Number(wait)*1000||Date.parse(wait)-Date.now()||0));
    }
  } catch { /* A temporary network error must not erase a usable set of results. */ }
  await session.set({lumaBlockedUntil:Date.now()+delay});
  return previous;
}
async function handle(message){
  const {term}=message;
  if(!term || !(await allowed(term))) return [];
  if(message.type==='luma-viewed-search'){
    const videos=message.videos.slice(0,24).filter(v=>/^[\w-]{11}$/.test(v.id)&&v.name);
    if(videos.length) await session.set({['luma-search:'+term]:{until:Date.now()+1200000,videos}});
    return [];
  }
  if(!searches.has(term)){
    // Serialize topic requests and share them across tabs. Respect a server cooldown.
    const action=queue.then(()=>topicSearch(term));
    queue=action.catch(()=>[]);
    searches.set(term,action.finally(()=>searches.delete(term)));
  }
  return searches.get(term);
}
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if (!['luma-search','luma-viewed-search'].includes(message?.type) || sender.id!==chrome.runtime.id || !sender.tab ||
      sender.frameId!==0 || sender.origin!=='https://www.youtube.com') return;
  handle(message).then(reply,()=>reply([]));
  return true;
});
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area==='local' && changes.favorite){
    const keep=Luma.topics(changes.favorite.newValue||'');
    const old=Luma.topics(changes.favorite.oldValue||'').filter(t=>!keep.includes(t));
    if(old.length) session.remove(old.map(t=>'luma-search:'+t));
  }
});

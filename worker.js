'use strict';
importScripts('common.js','search.js');
const pending = new Map();
const cache = new Map();
let busyUntil = 0;

async function query(id) {
  const {enabled, votes} = await chrome.storage.local.get({enabled:true, votes:true});
  if (!enabled || !votes) return {error:'off'};
  if (cache.get(id)?.expires > Date.now()) return cache.get(id).data;
  if (busyUntil > Date.now()) return {error:'busy'};
  const response = await fetch('https://returnyoutubedislikeapi.com/votes?videoId=' + id, {
    credentials:'omit', referrerPolicy:'no-referrer', redirect:'error',
    cache:'no-store', signal:AbortSignal.timeout(8500)
  });
  if (response.status === 429) {
    const delay = Number(response.headers.get('Retry-After'));
    busyUntil = Date.now() + Math.max(60, delay || 60) * 1000;
    await chrome.storage.session.set({busyUntil});
    return {error:'busy'};
  }
  if (!response.ok) return {error:response.status === 404 ? 'empty' : 'offline'};
  const raw = await response.json();
  if (raw.deleted || (raw.id && raw.id !== id) || !Number.isSafeInteger(raw.dislikes) || raw.dislikes < 0)
    return {error:'empty'};
  const data = {count:raw.dislikes};
  if (cache.size >= 100) cache.delete(cache.keys().next().value);
  cache.set(id,{data,expires:Date.now()+300000});
  return data;
}

const ready = chrome.storage.session.get({busyUntil:0}).then(s => { busyUntil = s.busyUntil; });
// Visibility changes can lag in covered windows. Also handle a tab switch directly.
chrome.tabs.onActivated.addListener(async ({windowId})=>{
  const {enabled,autoPause}=await chrome.storage.local.get({enabled:true,autoPause:false});
  if (!enabled || !autoPause) return;
  const tabs=await chrome.tabs.query({windowId,url:'https://www.youtube.com/*'});
  for(const tab of tabs) {
    chrome.tabs.sendMessage(tab.id,{type:'luma-active',active:tab.active}).catch(()=>{});
  }
});
chrome.runtime.onMessage.addListener((message,sender,reply) => {
  // YouTube changes the address without replacing the content script's document.
  if (message?.type !== 'luma-votes' || sender.id !== chrome.runtime.id || !sender.tab ||
      sender.frameId!==0 || sender.origin!=='https://www.youtube.com' ||
      typeof message.id!=='string' || !/^[a-zA-Z0-9_-]{11}$/.test(message.id)) return;
  const id = message.id;
  if (!pending.has(id)) pending.set(id,ready.then(()=>query(id))
    .catch(()=>({error:'offline'})).finally(()=>pending.delete(id)));
  pending.get(id).then(reply);
  return true;
});

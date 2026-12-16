'use strict';
const Luma = {
  defaults: Object.freeze({
    enabled: true, votes: true, glass: true, blur: 55, glow: true, color: 'iris',
    focus: false, quiet: false, picks: true, favorite: '', muted: '', watched: false, shorts: false,
    interval: 3, mixSeed: 0, wall: true, intensity: 55, autoPause: false
  }),
  topics(value) {
    return [...new Set(value.split(/[,;\n]/).map(t=>t.toLocaleLowerCase('ru').replace(/ё/g,'е').replace(/\s+/g,' ').trim()).filter(Boolean))];
  },
  videoId(href = location.href) {
    try {
      const url = new URL(href, location.origin);
      if (url.origin !== 'https://www.youtube.com') return null;
      const id = url.pathname === '/watch' ? url.searchParams.get('v')
        : url.pathname.match(/^\/(?:shorts|live)\/([a-zA-Z0-9_-]{11})\/?$/)?.[1];
      return /^[a-zA-Z0-9_-]{11}$/.test(id || '') ? id : null;
    } catch { return null; }
  },
  async load() {
    return chrome.storage.local.get(this.defaults);
  }
};

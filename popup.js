'use strict';
const $ = id => document.getElementById(id);
const all = sel => document.querySelectorAll(sel);
const paths = {
  moon:'M20 14A9 9 0 0 1 10 3a9 9 0 1 0 10 11ZM17 3v6m-3-3h6',
  votes:'M7 3h12l2 8q.5 3-2 3h-5l1 5q0 3-3 2l-5-7V3ZM3 3v11',
  focus:'M9 4H5q-1 0-1 1v4m11-5h4q1 0 1 1v4M4 15v4q0 1 1 1h4m11-5v4q0 1-1 1h-4M10 9l5 3-5 3z',
  timer:'M20 14a8 8 0 1 1-16 0 8 8 0 1 1 16 0M10 2h4m-2 4V2m6 6 2-2m-8 8 3-4',
  spark:'M10 4Q10 12 2 12Q10 12 10 21Q10 12 18 12Q10 12 10 4ZM19 2v6m-3-3h6',
  glass:'M3 8l9-5 9 5-9 5zM3 12l9 5 9-5M3 16l9 5 9-5',
  glow:'M6 7h12v10H6zM2 9v6m20-6v6M9 3h6M9 21h6'
};
for (const el of all('i[data-icon]')) {
  const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
  const path=document.createElementNS(svg.namespaceURI,'path');
  svg.setAttribute('viewBox','0 0 24 24');
  svg.setAttribute('width','20'); svg.setAttribute('height','20');
  svg.setAttribute('fill','none'); svg.setAttribute('stroke','currentColor');
  svg.setAttribute('stroke-linecap','round'); svg.setAttribute('stroke-linejoin','round');
  svg.setAttribute('stroke-width','1.75');svg.setAttribute('aria-hidden','true');
  path.setAttribute('d',paths[el.dataset.icon]); svg.append(path); el.append(svg);
}
function wave() {
  const ctx=$('wave').getContext('2d');
  ctx.scale(3,3);
  const grad=ctx.createLinearGradient(0,0,380,0);
  ['#51f8e6','#7fabff','#a27aff','#ec99ff','#ff86ab'].forEach((c,i)=>grad.addColorStop(i/4,c));
  ctx.strokeStyle=grad;
  ctx.globalCompositeOperation='lighter';
  for(let n=0;n<48;n++){
    const t=n/47;
    ctx.globalAlpha=.09+Math.pow(t,6)*.5;
    ctx.lineWidth=.65;
    ctx.beginPath();
    ctx.moveTo(-2,88+24*t);
    ctx.bezierCurveTo(95,57+16*t,101,144-66*t,208,92+15*t);
    ctx.bezierCurveTo(275,65+61*t,320,49-10*t,385,94-22*t);
    ctx.stroke();
  }
}
wave();
let state,tabId,deadline=0,duration=0,available=false,resetTimeout,saveTimeout;
function render() {
  for (const [k,v] of Object.entries(state)) {
    if (!$(k)) continue;
    if (typeof v==='boolean') $(k).checked=v;
    else if ($(k).value!==String(v)) $(k).value=v;
  }
  $('status').textContent=state.enabled?'Включено':'Выключено';
  $('amount').value=state.blur+'%';
  $('blur').disabled=!state.glass;
  $('brightness').value=state.intensity+'%';
  $('intensity').disabled=!state.wall;
  $('interval').disabled=!state.picks;
  $('remix').disabled=!state.picks;
  $('focus').disabled=state.quiet;
  for (const b of all('[data-color]')) {
    b.setAttribute('aria-pressed',String(state.color===b.dataset.color));
    b.disabled=!state.glass;
  }
  clock();
}
async function set(values) {
  Object.assign(state,values);
  render();
  try {
    await chrome.storage.local.set(values);
    $('saved').textContent='✓ Сохранено на этом устройстве';
    clearTimeout(saveTimeout);
    saveTimeout=setTimeout(()=>$('saved').textContent='Настройки сохраняются автоматически',1800);
  } catch { $('saved').textContent='Не удалось сохранить настройки'; }
}
for (const b of all('nav button')) b.onclick=()=>{
  for (const item of all('nav button')) item.setAttribute('aria-pressed',String(item===b));
  for (const section of all('section')) section.hidden=section.id!==b.dataset.page;
  interestStatus();
};
async function interestStatus(){
  if(!state || $('feed').hidden) return;
  let label='';
  if(!state.enabled || !state.picks) label='Для подбора включи Люму и «Мою волну».';
  else if(state.favorite.trim()){
    try {
      label=await chrome.tabs.sendMessage(tabId,{type:'luma-mix-status'});
    } catch { label='Открой или обнови вкладку YouTube.'; }
  }
  $('interestStatus').textContent=label||'';
}
function clock() {
  const seconds=Math.max(0,Math.ceil((deadline-Date.now())/1000));
  const pad=x=>String(x).padStart(2,'0');
  $('sleepStatus').textContent=!state.enabled?'Сначала включите Люму':!available?'Откройте ролик на YouTube':
    seconds?'Пауза через '+pad(Math.floor(seconds/60))+':'+pad(seconds%60):'Пауза в текущей вкладке';
  for (const b of all('[data-time]')) {
    b.disabled=!available||!state.enabled;
    b.setAttribute('aria-pressed',String(+b.dataset.time===(seconds?duration:0)));
  }
}
async function timer(minutes) {
  try {
    const reply=await chrome.tabs.sendMessage(tabId,{type:'luma-timer',minutes});
    ({deadline,duration,available}=reply);
  } catch {available=false;}
  clock();
}
async function init(){
  state=await Luma.load();
  render();
  for (const el of all('input')) el.oninput=()=>{
    const v=el.type==='checkbox'?el.checked:el.type==='range'?+el.value:el.value;
    if (el.id==='enabled'&&!v) deadline=0;
    set({[el.id]:v});
  };
  $('interval').onchange=()=>set({interval:Number($('interval').value)});
  $('remix').onclick=()=>set({mixSeed:state.mixSeed+1});
  for (const b of all('[data-color]')) b.onclick=()=>set({color:b.dataset.color});
  for (const b of all('[data-time]')) b.onclick=()=>timer(+b.dataset.time);
  $('reset').onclick=()=>{
    if ($('reset').textContent==='Сбросить') {
      $('reset').textContent='Точно сбросить?';
      resetTimeout=setTimeout(()=>$('reset').textContent='Сбросить',3200);
      return;
    }
    clearTimeout(resetTimeout);$('reset').textContent='Сбросить';
    set(Luma.defaults);timer(0);
  };
  const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
  tabId=tab?.id;
  await timer();
  setInterval(clock,1000);
  setInterval(interestStatus,850);
}
init();

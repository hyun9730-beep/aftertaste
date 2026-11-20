/* Aftertaste — game logic */
(() => {
  'use strict';
  const W = 2576, H = 1449;
  const $ = s => document.querySelector(s);
  const stage = $('#stage');

  /* ---------- fit 16:9 ---------- */
  let SCALE = 1;
  function fit(){
    const s = Math.min(innerWidth / W, innerHeight / H); SCALE = s;
    stage.style.transform = `scale(${s})`;
    stage.style.left = (innerWidth - W * s) / 2 + 'px';
    stage.style.top = (innerHeight - H * s) / 2 + 'px';
  }
  addEventListener('resize', fit); fit();

  /* ---------- data ---------- */
  const GOAL = 1000000;
  const LAST_DAY = 7;     // the game runs for 7 working days
  const DRINKS = {
    americano:{name:'아메리카노', price:4500, time:2.0},
    iced:{name:'아이스아메리카노', price:4500, time:2.2},
    latte:{name:'카페라떼', price:5000, time:2.8},
    vanilla:{name:'바닐라라떼', price:5500, time:3.2},
  };
  const DESSERTS = {
    matcha:{name:'말차 케이크', price:6500},
    straw:{name:'딸기 케이크', price:6500},
    cookie:{name:'버터 쿠키', price:3000},
    choco:{name:'초코 쿠키', price:3000},
    bread:{name:'우유 식빵', price:4000},
  };
  const ITEM = {...DRINKS, ...DESSERTS};
  const isDessert = k => k in DESSERTS;
  const won = n => n.toLocaleString('ko-KR') + '원';

  const NAMES = ['손님','손님','손님','단골 손님','노트북 든 손님','바쁜 손님'];
  const THANKS = ['감사합니다! 잘 마실게요.','와, 빠르네요! 감사해요.','맛있어 보여요. 감사합니다!','또 올게요~','오늘도 덕분에 힘내요!'];
  const WRONG = ['어… 제가 주문한 거랑 다른데요?','이거 제 주문 맞나요? 다시 확인해 주세요.','음… 뭔가 빠진 것 같아요.'];
  const LEAVE = ['너무 오래 기다렸어요… 다음에 올게요.','시간이 없어서 그냥 갈게요.'];

  /* ---------- state ---------- */
  let S = freshState();
  function freshState(){
    return {day:1, fund:0, settings:{sound:true, speed:1}, tutorialDone:false};
  }
  let D; // per-day
  function freshDay(){
    return {min:10*60, served:0, desserts:0, mistakes:0, lost:0, sales:0, tips:0, closing:false, warned:false,
      tasks:makeTasks(S.day), bonus:0};
  }
  function makeTasks(day){
    return [
      {id:'serve', text:`손님 ${6+2*day}명 응대하기`, goal:6+2*day, done:false},
      {id:'dessert', text:`디저트 ${2+day}개 판매하기`, goal:2+day, done:false},
      {id:'perfect', text:'주문 실수 · 놓친 손님 0명', goal:0, done:false, endOnly:true},
      {id:'clean', text:'매장 청소하기', done:false, chore:true, mins:20, verb:'매장 청소 중'},
      {id:'trash', text:'쓰레기 버리기', done:false, chore:true, mins:10, verb:'쓰레기 버리는 중'},
    ];
  }
  // customer sprites, positioned so every head sits at the same spot behind the counter
  const CUST_SPRITES = [
    {src:'img/customer.png',  left:1330, top:310, width:524},
  ];
  let managerBusy = false;
  function managerIn(){ const m = $('#manager'); m.className='sprite'; void m.offsetWidth; m.classList.add('in'); managerBusy = true; }
  function managerOut(){ const m = $('#manager'); if(!m.classList.contains('in')){ managerBusy=false; return; }
    m.classList.add('out'); setTimeout(()=>{ m.className='sprite'; managerBusy=false; spawnIn = Math.max(spawnIn, 1.5); }, 1100); }
  /* ---------- waiting line behind the counter ---------- */
  const QSLOTS = [
    {left:1658, top:350, width:419},
    {left:1917, top:380, width:367},
    {left:2141, top:405, width:325},
  ];
  let queue = [];          // [{el, waited, max}]
  let qTimer = 0;
  function layoutQueue(){
    queue.forEach((q,i)=>{ const sl = QSLOTS[i];
      q.el.style.left = sl.left+'px'; q.el.style.top = sl.top+'px'; q.el.style.width = sl.width+'px'; q.el.style.zIndex = 19 - i; });
  }
  function addQueue(){
    if(queue.length >= QSLOTS.length) return;
    const el = document.createElement('img');
    el.className = 'sprite qcust'; el.src = CUST_SPRITES[Math.floor(Math.random()*CUST_SPRITES.length)].src; el.alt = '';
    const sl = QSLOTS[queue.length];
    el.style.left = sl.left+'px'; el.style.top = sl.top+'px'; el.style.width = sl.width+'px';
    $('#customer').after(el);
    const q = {el, waited:0, max: Math.max(32, 52 - S.day*3) + Math.random()*8};
    queue.push(q); layoutQueue();
    void el.offsetWidth; el.classList.add('in');
    sfx.door(); renderPOS();
  }
  function dropQueue(q){
    const i = queue.indexOf(q); if(i<0) return;
    queue.splice(i,1);
    q.el.classList.remove('in'); q.el.classList.add('out');
    setTimeout(()=>q.el.remove(), 900);
    layoutQueue(); renderPOS();
  }
  function clearQueue(){ queue.forEach(q=>q.el.remove()); queue = []; renderPOS(); }
  function advanceQueue(){
    const q = queue.shift(); if(!q) return;
    const rect = {left:parseFloat(q.el.style.left), top:parseFloat(q.el.style.top), width:parseFloat(q.el.style.width)};
    q.el.remove(); layoutQueue();
    spawn({from:rect, waited:q.waited});
  }
  let cust = null;        // {name, order:[], patience, max, state}
  let tray = [];
  let trayQ = [];       // quality per tray item (1 perfect / .6 good / .2 weak)
  let brewing = null;     // {key, t, dur}
  let paused = true;
  let spawnIn = 2;
  let seatedTimer = 0;
  let running = false;

  function save(){ try{ localStorage.setItem('cafeTycoonSave', JSON.stringify(S)); }catch(e){} }
  function load(){ try{ const s = JSON.parse(localStorage.getItem('cafeTycoonSave')); if(s && s.day) return s; }catch(e){} return null; }

  /* ---------- sound ---------- */
  let ac = null;
  function beep(freqs, dur=.12, type='sine', vol=.12){
    if(!S.settings.sound) return;
    try{
      ac = ac || new (window.AudioContext||window.webkitAudioContext)();
      let t = ac.currentTime;
      freqs.forEach((f,i)=>{
        const o = ac.createOscillator(), g = ac.createGain();
        o.type = type; o.frequency.value = f;
        g.gain.setValueAtTime(0, t + i*dur);
        g.gain.linearRampToValueAtTime(vol, t + i*dur + .01);
        g.gain.exponentialRampToValueAtTime(.001, t + i*dur + dur*1.6);
        o.connect(g).connect(ac.destination);
        o.start(t + i*dur); o.stop(t + i*dur + dur*1.8);
      });
    }catch(e){}
  }
  const sfx = {
    click:()=>beep([660],.06,'triangle',.08),
    ding:()=>beep([880,1320],.1,'sine',.12),
    cash:()=>beep([1046,1318,1568],.08,'square',.05),
    bad:()=>beep([300,220],.14,'sawtooth',.05),
    door:()=>beep([1568,1318],.12,'sine',.07),
  };

  /* ---------- HUD ---------- */
  function renderHUD(){
    $('#dayTxt').textContent = `${S.day}일차 근무 중`;
    const h = Math.floor(D.min/60), m = Math.floor(D.min%60);
    $('#clockTxt').textContent = `${String(h).padStart(2,'0')}:${String(m - m%5).padStart(2,'0')}`;
    $('#fundTxt').textContent = won(S.fund);
    $('#goalTxt').textContent = won(GOAL);
    $('#fundBar').style.width = Math.min(100, S.fund/GOAL*100) + '%';
  }
  function renderTasks(){
    $('#taskList').innerHTML = D.tasks.map(t=>{
      let prog = '';
      if(t.id==='serve') prog = ` (${Math.min(D.served,t.goal)}/${t.goal})`;
      if(t.id==='dessert') prog = ` (${Math.min(D.desserts,t.goal)}/${t.goal})`;
      if(t.id==='perfect') prog = D.mistakes||D.lost ? ' (실패)' : '';
      if(t.chore) prog = ` · ${t.mins}분 소요`;
      const act = t.chore && !t.done ? `<button class="doBtn" data-chore="${t.id}" ${chore?'disabled':''}>${chore && chore.task===t ? '진행 중' : '하기'}</button>` : '';
      return `<li class="${t.done?'done':''}"><span class="box">${t.done?'✓':''}</span><span style="flex:1"><span class="txt">${t.text}${prog}</span></span>${act}</li>`;
    }).join('');
  }
  /* chores: take game time, and you can't serve while doing them */
  let chore = null;   // {task, t, dur}
  function startChore(id){
    const t = D.tasks.find(x=>x.id===id);
    if(!t || t.done || chore || !running) return;
    if(MG){ toast('커피를 다 만든 뒤에 할 수 있어요'); return; }
    closePops();
    chore = {task:t, t:0, dur:t.mins*1.25};
    $('#choreTxt').textContent = `${t.verb}… (${t.mins}분)`;
    $('#choreBar').style.width = '0%';
    $('#chore').classList.add('on');
    $('#hudTasks').classList.remove('open');
    sfx.click(); renderTasks();
  }
  function stopChore(finished){
    if(!chore) { $('#chore').classList.remove('on'); return; }
    const t = chore.task; chore = null;
    $('#chore').classList.remove('on');
    if(finished){
      t.done = true;
      if(t.id==='clean') D.cleaned = true;
      if(t.id==='trash') D.trashed = true;
      toast(`업무 완료! ${t.text}`); sfx.ding();
    }
    renderTasks();
  }
  function checkTasks(end=false){
    D.tasks.forEach(t=>{
      if(t.done) return;
      let ok = false;
      if(t.id==='serve') ok = D.served >= t.goal;
      if(t.id==='dessert') ok = D.desserts >= t.goal;
      if(t.id==='perfect') ok = end && !D.mistakes && !D.lost && D.served>0;
      if(ok){
        t.done = true;   // today's tasks are a checklist only — no money attached
        if(!end){ toast(`업무 완료! ${t.text}`); sfx.ding(); }
        $('#hudTasks').classList.add('new');
      }
    });
    renderTasks(); renderHUD();
  }
  function bumpFund(){ const f=$('#hudFund'); f.classList.remove('bump'); void f.offsetWidth; f.classList.add('bump'); }

  /* ---------- POS screen ---------- */
  function renderPOS(){
    const el = $('#posScreen');
    if(!cust || cust.state!=='waiting'){
      el.innerHTML = `<div class="idle">${D && D.closing ? '영업 마감 중' : '주문 대기 중'}</div>`;
      return;
    }
    const left = tray.slice();
    const rows = cust.order.map(k=>{
      const i = left.indexOf(k); const ok = i>=0; if(ok) left.splice(i,1);
      return `<div class="it ${ok?'ok':'no'}">${ITEM[k].name}</div>`;
    }).join('');
    const pct = Math.max(0, cust.patience/cust.max*100);
    el.innerHTML = `<div class="row"><span class="label">주문서</span><span class="label">${queue.length?`대기 ${queue.length}명 · `:''}트레이 ${tray.length}</span></div>
      <div id="patience"><i style="width:${pct}%;background:${pct>50?'#7aa65a':pct>25?'#e3a33b':'#d0583a'}"></i></div>
      <div class="items">${rows}</div>`;
  }

  /* ---------- popups ---------- */
  const pops = ['#popMachine','#popCase','#popPos'];
  function closePops(){ pops.forEach(p=>$(p).classList.remove('on')); document.querySelectorAll('.hot').forEach(h=>h.classList.remove('focus')); }
  function wants(k){ return cust && cust.state==='waiting' && cust.order.includes(k); }
  function openMachine(){
    $('#drinkOpts').innerHTML = Object.entries(DRINKS).map(([k,v])=>
      `<button class="opt" data-drink="${k}" ${tray.length>=5?'disabled':''}>
        <span>${v.name}</span><span class="p">${won(v.price)}</span></button>`).join('');
    showPop('#popMachine','#espresso');
  }
  function openCase(){
    $('#dessertOpts').innerHTML = Object.entries(DESSERTS).map(([k,v])=>
      `<button class="opt" data-dessert="${k}" ${tray.length>=5?'disabled':''}>
        <span>${v.name}</span><span class="p">${won(v.price)}</span></button>`).join('');
    showPop('#popCase','#showcase');
  }
  function openPos(){
    if(!cust || cust.state!=='waiting'){ toast('기다리는 손님이 없어요'); return; }
    renderPosPop();
    showPop('#popPos','#pos');
  }
  function renderPosPop(){
    const left = tray.slice(); const used = [];
    $('#ppOrder').innerHTML = cust.order.map(k=>{
      const i = left.indexOf(k); const ok = i>=0; if(ok){ left.splice(i,1); }
      return `<div class="${ok?'ok':''}">${ok?'✓':'·'} ${ITEM[k].name}</div>`;
    }).join('');
    // tray: mark extras
    const need = cust.order.slice();
    $('#ppTray').innerHTML = tray.length ? tray.map(k=>{
      const i = need.indexOf(k); const ok = i>=0; if(ok) need.splice(i,1);
      return `<div class="${ok?'ok':'bad'}">${ok?'✓':'✕'} ${ITEM[k].name}</div>`;
    }).join('') : '<div style="opacity:.5">비어 있어요</div>';
    $('#ppTotal').textContent = won(cust.order.reduce((a,k)=>a+ITEM[k].price,0));
  }
  function showPop(id, hot){
    const was = $(id).classList.contains('on');
    closePops();
    if(was) return;
    $(id).classList.add('on'); $(hot).classList.add('focus');
    sfx.click();
  }

  document.querySelectorAll('.hot').forEach(h=>h.addEventListener('click', e=>{
    if(!running || paused) return;
    e.stopPropagation();
    if(chore){ toast(`${chore.task.verb}이라 다른 일을 할 수 없어요`); return; }
    const k = h.dataset.k;
    if(k==='machine') openMachine();
    if(k==='case') openCase();
    if(k==='pos') openPos();
  }));
  document.querySelectorAll('[data-close]').forEach(x=>x.addEventListener('click', e=>{ e.stopPropagation(); closePops(); }));
  pops.forEach(p=>$(p).addEventListener('click', e=>e.stopPropagation()));
  stage.addEventListener('click', ()=>{ closePops(); $('#hudTasks').classList.remove('open'); });

  $('#drinkOpts').addEventListener('click', e=>{
    const b = e.target.closest('[data-drink]'); if(!b || b.disabled) return;
    closePops(); openMinigame(b.dataset.drink);
  });
  $('#dessertOpts').addEventListener('click', e=>{
    const b = e.target.closest('[data-dessert]'); if(!b || b.disabled) return;
    tray.push(b.dataset.dessert); trayQ.push(1); sfx.click();
    floatText(`+ ${DESSERTS[b.dataset.dessert].name}`, 2150, 620, false, '#fff');
    closePops(); renderPOS();
  });
  $('#btnClear').addEventListener('click', ()=>{ tray = []; trayQ = []; sfx.click(); renderPosPop(); renderPOS(); });
  $('#btnServe').addEventListener('click', ()=>{ closePops(); serve(); });

  function startBrew(k){
    brewing = {key:k, t:0, dur:DRINKS[k].time};
    $('#brewTxt').textContent = `${DRINKS[k].name} 만드는 중…`;
    $('#brewBar').style.width = '0%';
    $('#brew').classList.add('on');
    sfx.click();
  }
  function finishBrew(){
    tray.push(brewing.key);
    floatText(`+ ${DRINKS[brewing.key].name}`, 390, 300, false, '#fff');
    for(let i=0;i<3;i++) setTimeout(()=>steam(330+i*45, 520), i*180);
    brewing = null; $('#brew').classList.remove('on');
    sfx.ding(); renderPOS();
    if($('#popPos').classList.contains('on')) renderPosPop();
  }
  function steam(x,y){
    const s = document.createElement('div'); s.className='steam';
    s.style.left = x+'px'; s.style.top = y+'px'; stage.appendChild(s);
    setTimeout(()=>s.remove(),1500);
  }


  /* ---------- coffee mini game ---------- */
  const SHOT_TARGET = {americano:60, iced:55, latte:35, vanilla:35};
  const STEP_LABEL = {cup:'컵 준비', ice:'얼음 담기', syrup:'바닐라 시럽', shot:'에스프레소 추출', steam:'우유 스티밍', done:'완료'};
  let MG = null;
  function cupSVG(iced, fill, target, milk=0, cubes=null, iceTarget=null, syrup=0){
    // cup interior: x 30..190, y 30..240 (210 tall)
    const top = 34, bot = 236, h = bot - top;
    const fy = bot - h * Math.min(1, fill/100);
    const my = fy - h * Math.min(1, milk/100);
    const ty = bot - h * target/100;
    const body = iced
      ? `<path d="M22 20 H198 L182 244 Q180 252 170 252 H50 Q40 252 38 244 Z" fill="#eef6fb" stroke="#321702" stroke-width="7" stroke-linejoin="round"/>`
      : `<path d="M22 20 H198 L184 240 Q182 252 168 252 H52 Q38 252 36 240 Z" fill="#fff" stroke="#321702" stroke-width="7" stroke-linejoin="round"/>`;
    const n = cubes==null ? (iced ? 9 : 0) : cubes;
    const ice = n ? `<g opacity=".88">${iceCubes(n)}</g>` : '';
    const iy = iceTarget!=null ? bot - ICE_ROW * Math.ceil(iceTarget*ICE_PER_SCOOP/3) : null;
    return `<svg viewBox="0 0 250 262" width="250" height="262">
      <defs><clipPath id="cupc"><path d="M26 22 H194 L180 240 Q178 248 168 248 H52 Q42 248 40 240 Z"/></clipPath></defs>
      ${body}
      <g clip-path="url(#cupc)">
        ${milk>0?`<rect x="0" y="${my}" width="220" height="${fy-my}" fill="#f1e2c8"/>`:''}
        <rect x="0" y="${fy}" width="220" height="${bot-fy+20}" fill="${iced?'#5b3a1f':'#6b4426'}"/>
        ${syrup>0?`<rect x="0" y="${bot - syrup*SYRUP_H}" width="220" height="${syrup*SYRUP_H+20}" fill="#e7b85c" opacity="${fill>2?.75:1}"/>`:''}
        <rect x="0" y="${fy}" width="220" height="8" fill="#a8743f" opacity="${fill>2?.9:0}"/>
        ${ice}
      </g>
      ${iy!=null?`<line x1="30" x2="190" y1="${iy}" y2="${iy}" stroke="#2f7fb8" stroke-width="5" stroke-dasharray="14 9"/>`:''}
      ${target!=null?`<line x1="30" x2="190" y1="${ty}" y2="${ty}" stroke="#321702" stroke-width="5" stroke-dasharray="14 9"/>`:''}
      ${iced?'':`<path d="M198 70 Q238 74 232 120 Q228 156 192 160" fill="none" stroke="#321702" stroke-width="7"/>`}
    </svg>`;
  }
  /* vanilla syrup: counted pump presses */
  const SYRUP_TARGET = 2, SYRUP_MAX = 5, SYRUP_H = 12;
  function pumpSVG(){
    return `<svg viewBox="0 0 200 300" width="200" height="300">
      <g class="phead"><rect x="86" y="18" width="28" height="70" rx="6" fill="#d9d2c4" stroke="#321702" stroke-width="6"/>
        <rect x="40" y="10" width="110" height="30" rx="12" fill="#efe8da" stroke="#321702" stroke-width="6"/>
        <path d="M40 25 H16 Q8 25 8 34 V44" fill="none" stroke="#321702" stroke-width="10" stroke-linecap="round"/></g>
      <rect x="62" y="84" width="76" height="26" rx="6" fill="#5a4a3c" stroke="#321702" stroke-width="6"/>
      <path d="M48 112 H152 Q170 112 170 132 V276 Q170 292 152 292 H48 Q30 292 30 276 V132 Q30 112 48 112 Z" fill="#f3d79a" stroke="#321702" stroke-width="7"/>
      <rect x="48" y="170" width="104" height="74" rx="10" fill="#fffcee" stroke="#321702" stroke-width="5"/>
      <text x="100" y="215" text-anchor="middle" font-size="24" fill="#321702" font-family="inherit">VANILLA</text>
    </svg>`;
  }
  /* ice cubes stacked 3 per row from the bottom of the cup */
  const ICE_ROW = 44, ICE_PER_SCOOP = 3, ICE_TARGET = 3, ICE_MAX = 5;
  function iceCubes(n){
    let out = '';
    for(let i=0;i<n;i++){
      const r = Math.floor(i/3), c = i%3;
      const jx = [0,6,-4,3,-6][(i*7)%5], rot = [-12,8,-4,14,-9,5][i%6];
      const x = 46 + c*46 + jx, y = 236 - ICE_ROW*(r+1) + 2;
      out += `<rect x="${x}" y="${y}" width="40" height="40" rx="8" fill="#fff" stroke="#9fc3df" stroke-width="4" transform="rotate(${rot} ${x+20} ${y+20})"/>`;
    }
    return out;
  }
  function scoopSVG(loaded){
    return `<svg viewBox="0 0 230 120" width="230" height="120">
      <rect x="132" y="48" width="92" height="22" rx="11" fill="#7a5a3a" stroke="#321702" stroke-width="6"/>
      <path d="M10 30 Q10 104 74 104 Q138 104 138 30 Z" fill="#cfd6db" stroke="#321702" stroke-width="7" stroke-linejoin="round"/>
      ${loaded?`<g stroke="#9fc3df" stroke-width="4" fill="#fff"><rect x="26" y="8" width="34" height="34" rx="7" transform="rotate(-10 43 25)"/><rect x="58" y="2" width="34" height="34" rx="7" transform="rotate(8 75 19)"/><rect x="90" y="10" width="32" height="32" rx="7" transform="rotate(-6 106 26)"/></g>`:''}
    </svg>`;
  }
  function binSVG(){
    let cubes = '';
    for(let i=0;i<14;i++){ const x = 24 + (i%7)*40 + (i>6?18:0), y = 40 + Math.floor(i/7)*30; cubes += `<rect x="${x}" y="${y}" width="34" height="34" rx="7" fill="#fff" stroke="#9fc3df" stroke-width="4" transform="rotate(${(i*13)%20-10} ${x+17} ${y+17})"/>`; }
    return `<svg viewBox="0 0 330 130" width="330" height="130">
      <rect x="6" y="24" width="318" height="100" rx="18" fill="#dbe9f2" stroke="#321702" stroke-width="7"/>
      <g clip-path="inset(0)">${cubes}</g>
      <rect x="6" y="24" width="318" height="22" rx="10" fill="#9fc3df" stroke="#321702" stroke-width="7"/>
    </svg>`;
  }
  function pitcherSVG(level){
    const top=70, bot=236, y = bot - (bot-top)*Math.min(1, level/100);
    return `<svg viewBox="0 0 240 262" width="240" height="262">
      <defs><clipPath id="pc"><path d="M40 60 L66 30 H174 L196 60 L186 238 Q184 248 172 248 H66 Q54 248 52 238 Z"/></clipPath></defs>
      <path d="M36 60 L64 26 H176 L200 60 L190 240 Q188 252 172 252 H66 Q50 252 48 240 Z" fill="#dcdcdc" stroke="#321702" stroke-width="7" stroke-linejoin="round"/>
      <g clip-path="url(#pc)"><rect x="0" y="150" width="240" height="120" fill="#fbf6ec"/>
        <rect class="foam" x="0" y="${y}" width="240" height="${Math.max(0,150-y)+6}" fill="#ffffff"/>
        <path d="M0 ${y} q20 -14 40 0 t40 0 t40 0 t40 0 t40 0 t40 0" fill="#fff" stroke="#e6dccb" stroke-width="3"/></g>
      <path d="M198 84 Q236 92 228 140 Q222 176 190 182" fill="none" stroke="#321702" stroke-width="8"/>
      <rect x="112" y="-10" width="16" height="140" rx="6" fill="#9a9a9a" stroke="#321702" stroke-width="5"/>
    </svg>`;
  }
  function openMinigame(key){
    if(tray.length >= 5){ toast('트레이가 가득 찼어요'); return; }
    const milk = key==='latte' || key==='vanilla';
    MG = {key, iced:key==='iced', steps:['cup', ...(key==='iced'?['ice']:[]), ...(key==='vanilla'?['syrup']:[]), 'shot', ...(milk?['steam']:[]), 'done'], i:0, scoops:0, iceQ:1, pumps:0, syrupQ:1,
      fill:0, target:SHOT_TARGET[key], steam:0, quality:1, raf:0, hold:0};
    $('#mgOrder').textContent = `${DRINKS[key].name} 1잔`;
    $('#mgWho').textContent = cust && cust.state==='waiting' ? `(손님 주문: ${cust.order.map(k=>ITEM[k].name).join(', ')})` : '';
    $('#mgDim').classList.add('on'); $('#mg').classList.add('on');
    sfx.click(); renderStep();
  }
  function closeMinigame(){
    if(!MG) return;
    cancelAnimationFrame(MG.raf); clearInterval(MG.hold);
    MG = null; $('#mg').classList.remove('on'); $('#mgDim').classList.remove('on');
    $('#mgBody').innerHTML = '';
  }
  $('#mgClose').addEventListener('click', e=>{ e.stopPropagation(); sfx.click(); closeMinigame(); });
  $('#mg').addEventListener('click', e=>e.stopPropagation());
  $('#mgDim').addEventListener('click', e=>e.stopPropagation());
  function nextStep(){ MG.i++; renderStep(); }
  function renderStep(){
    const st = MG.steps[MG.i], n = MG.steps.length;
    $('#mgTrack').style.width = ((MG.i+1)/n*100) + '%';
    $('#mgLabels').innerHTML = MG.steps.map((k,i)=>`<span class="${i===MG.i?'on':i<MG.i?'done':''}">${String(i+1).padStart(2,'0')} · ${STEP_LABEL[k]}</span>`).join('');
    const body = $('#mgBody');
    cancelAnimationFrame(MG.raf); clearInterval(MG.hold);
    body.onwheel = null;

    if(st==='cup'){
      body.innerHTML = `
        <div class="zone"><div class="head"></div><div class="spout"></div><div class="drop" id="mgDrop">여기에<br>컵을 놓으세요</div><div class="tray"></div></div>
        <div class="info"><h4>컵 준비</h4>
          <p>${MG.iced?'얼음 컵':'컵'}을 끌어서 머신 아래 점선 칸에 놓으세요.</p>
          <div class="shelf"><div class="cupwrap" id="mgCup">${cupSVG(MG.iced,0,null,0,0)}</div><div class="board"></div></div>
          <div class="hint">드래그 — 작업 시작</div></div>`;
      dragCup($('#mgCup'), $('#mgDrop'));
    }

    if(st==='ice'){
      body.innerHTML = `
        <div class="vis"><div class="icecup" id="mgIceCup">${cupSVG(true,0,null,0,0,ICE_TARGET)}</div><div class="pct" id="mgScoops">0 스쿱</div></div>
        <div class="info"><h4>얼음 담기</h4>
          <p>스쿱을 끌어 컵에 얼음을 담으세요.<br>파란 점선(${ICE_TARGET}스쿱)까지 채우면 딱 좋아요.</p>
          <div class="bin"><div class="binbox">${binSVG()}</div><div class="scoop" id="mgScoop">${scoopSVG(true)}</div></div>
          <div class="row"><button class="btn" id="mgIceReset">다시 담기</button><button class="btn primary" id="mgIceDone" disabled>다 담았어요</button></div>
          <div class="hint">드래그 — 한 번에 한 스쿱</div></div>`;
      const upd = () => {
        $('#mgIceCup').innerHTML = cupSVG(true,0,null,0,MG.scoops*ICE_PER_SCOOP,ICE_TARGET);
        $('#mgScoops').textContent = `${MG.scoops} 스쿱`;
        $('#mgIceDone').disabled = MG.scoops < 1;
      };
      dragTo($('#mgScoop'), $('#mgIceCup'), () => {
        if(MG.scoops >= ICE_MAX){ toast('컵이 얼음으로 꽉 찼어요'); return; }
        MG.scoops++; upd(); beep([1400,1800],.05,'triangle',.05);
      });
      $('#mgIceReset').onclick = () => { MG.scoops = 0; upd(); sfx.click(); };
      $('#mgIceDone').onclick = () => {
        const d = Math.abs(MG.scoops - ICE_TARGET);
        MG.iceQ = d === 0 ? 1 : d === 1 ? .6 : .2;
        sfx.ding(); nextStep();
      };
    }

    if(st==='syrup'){
      body.innerHTML = `
        <div class="vis"><div id="mgSyCup">${cupSVG(false,0,null,0,0,null,0)}</div><div class="pct" id="mgPumps">0 펌프</div></div>
        <div class="info" style="display:flex;gap:40px;align-items:center">
          <div style="flex:1"><h4>바닐라 시럽</h4>
            <p>펌프를 눌러 시럽을 넣으세요.<br>딱 <b>${SYRUP_TARGET}번</b>! 너무 많이 넣으면 달아져요.</p>
            <div class="row"><button class="btn primary" id="mgSyDone" disabled>다 넣었어요</button></div>
            <div class="hint">클릭 — 펌프 한 번</div></div>
          <button class="pump" id="mgPump" aria-label="시럽 펌프">${pumpSVG()}</button></div>`;
      const upd = () => {
        $('#mgSyCup').innerHTML = cupSVG(false,0,null,0,0,null,MG.pumps);
        $('#mgPumps').textContent = `${MG.pumps} 펌프`;
        $('#mgSyDone').disabled = MG.pumps < 1;
      };
      $('#mgPump').onclick = () => {
        if(MG.pumps >= SYRUP_MAX){ toast('시럽이 너무 많아요'); return; }
        const b = $('#mgPump'); b.classList.remove('press'); void b.offsetWidth; b.classList.add('press');
        MG.pumps++; upd(); beep([520,390],.06,'sine',.06);
      };
      $('#mgSyDone').onclick = () => {
        const d = Math.abs(MG.pumps - SYRUP_TARGET);
        MG.syrupQ = d === 0 ? 1 : d === 1 ? .6 : .2;
        sfx.ding(); nextStep();
      };
    }

    if(st==='shot'){
      const t = MG.target;
      body.innerHTML = `
        <div class="vis"><div class="stream" id="mgStream"></div><div id="mgCupV">${cupSVG(MG.iced,MG.fill,t,0,MG.iced?MG.scoops*ICE_PER_SCOOP:0,null,MG.pumps)}</div><div class="pct" id="mgPct">0%</div></div>
        <div class="info"><h4>에스프레소 추출</h4>
          <p>마우스를 컵 위에 올리고 <b>휠을 위로</b> 돌려 추출하세요.<br>점선(목표 ${t}%)에 최대한 맞추면 완벽한 맛!</p>
          <div class="hbar"><i id="mgBar" style="width:0"></i><div class="tgt" style="left:${t-3}%;width:6%"></div></div>
          <div class="row"><button class="btn primary" id="mgDone" disabled>추출 완료</button><button class="btn" id="mgHold">꾹 눌러 추출</button></div>
          <div class="hint">스크롤 휠 ↑ 추출 · 한 번 내린 샷은 되돌릴 수 없어요 · 터치 기기는 버튼을 길게 눌러요</div></div>`;
      let streamT;
      const upd = (delta) => {
        MG.fill = Math.max(0, Math.min(100, MG.fill + delta));
        $('#mgCupV').innerHTML = cupSVG(MG.iced, MG.fill, t, 0, MG.iced?MG.scoops*ICE_PER_SCOOP:0, null, MG.pumps);
        $('#mgPct').textContent = Math.round(MG.fill) + '%';
        $('#mgBar').style.width = MG.fill + '%';
        $('#mgDone').disabled = MG.fill < 5;
        if(delta > 0){ $('#mgStream').classList.add('on'); clearTimeout(streamT); streamT = setTimeout(()=>{ const el=$('#mgStream'); el && el.classList.remove('on'); }, 160); }
      };
      body.onwheel = e => { e.preventDefault(); const d = e.deltaMode===1 ? e.deltaY*33 : e.deltaY; if(d < 0) upd(Math.min(5, -d * 0.035)); };  // extraction can't be undone
      const hold = $('#mgHold');
      const start = e => { e.preventDefault(); clearInterval(MG.hold); MG.hold = setInterval(()=>upd(.7), 30); };
      const stop = () => clearInterval(MG.hold);
      hold.addEventListener('pointerdown', start); hold.addEventListener('pointerup', stop); hold.addEventListener('pointerleave', stop); hold.addEventListener('pointercancel', stop);
      $('#mgDone').onclick = () => {
        stop();
        const diff = Math.abs(MG.fill - t);
        MG.quality = Math.min(diff <= 3 ? 1 : diff <= 7 ? .6 : .2, MG.iceQ, MG.syrupQ);
        MG.diff = diff; sfx.ding(); nextStep();
      };
    }

    if(st==='steam'){
      body.innerHTML = `
        <div class="vis" id="mgVis"><div id="mgPitch">${pitcherSVG(0)}</div><div class="pct" id="mgPct">0%</div></div>
        <div class="info"><h4>우유 스티밍</h4>
          <p><kbd>스페이스바</kbd>를 빠르게 연타해 거품 게이지를 채우세요.<br>멈추면 게이지가 조금씩 내려가요!</p>
          <div class="hbar steam"><i id="mgBar" style="width:0"></i></div>
          <div class="row" style="align-items:center"><button class="tapbtn" id="mgTap">탭!</button><span class="hint" style="margin:0">마우스·터치로 눌러도 돼요</span></div></div>`;
      let last = performance.now();
      const tick = now => {
        if(!MG) return;
        const dt = Math.min(.1, (now-last)/1000); last = now;
        if(MG.steam < 100) MG.steam = Math.max(0, MG.steam - dt*16);
        $('#mgBar').style.width = MG.steam + '%';
        $('#mgPct').textContent = Math.round(MG.steam) + '%';
        $('#mgPitch').innerHTML = pitcherSVG(MG.steam);
        if(MG.steam >= 100){ sfx.ding(); setTimeout(()=>MG && nextStep(), 350); return; }
        MG.raf = requestAnimationFrame(tick);
      };
      MG.raf = requestAnimationFrame(tick);
      $('#mgTap').addEventListener('pointerdown', e=>{ e.preventDefault(); steamHit(); });
    }

    if(st==='done'){
      const q = MG.quality;
      const label = q===1 ? '완벽해요!' : q>.5 ? '좋아요' : '조금 아쉬워요';
      const cls = q===1 ? 'q1' : q>.5 ? 'q2' : 'q3';
      body.innerHTML = `
        <div class="vis"><div>${cupSVG(MG.iced, MG.target, null, MG.steps.includes('steam')?30:0, MG.iced?MG.scoops*ICE_PER_SCOOP:0, null, MG.pumps)}</div></div>
        <div class="info"><h4>${DRINKS[MG.key].name} 완성!</h4>
          <span class="badge ${cls}">${label}</span>
          <p>${MG.iced?`얼음 ${MG.scoops}스쿱 · 목표 ${ICE_TARGET}스쿱<br>`:''}${MG.key==='vanilla'?`시럽 ${MG.pumps}펌프 · 목표 ${SYRUP_TARGET}펌프<br>`:''}추출량 ${Math.round(MG.fill)}% · 목표 ${MG.target}%<br>${q===1?'손님이 팁을 넉넉히 줄 거예요.':q>.5?'괜찮은 맛이에요.':'목표와 많이 달라요. 팁이 줄어들 수 있어요.'}</p>
          <div class="row"><button class="btn primary" id="mgServe">트레이에 올리기</button></div></div>`;
      $('#mgServe').onclick = () => {
        const k = MG.key, q2 = MG.quality;
        tray.push(k); trayQ.push(q2);
        closeMinigame();
        floatText(`+ ${DRINKS[k].name}`, 390, 300, false, '#fff');
        for(let i=0;i<3;i++) setTimeout(()=>steam(330+i*45, 520), i*180);
        sfx.click(); renderPOS();
      };
    }
  }
  function steamHit(){
    if(!MG || MG.steps[MG.i]!=='steam' || MG.steam>=100) return;
    MG.steam = Math.min(100, MG.steam + 6.5);
    const b = $('#mgTap'); if(b){ b.classList.add('hit'); setTimeout(()=>b.classList.remove('hit'), 60); }
    const v = $('#mgVis');
    if(v){ const p = document.createElement('div'); p.className='puff'; p.style.left = (120+Math.random()*120)+'px'; p.style.top = '40px'; v.appendChild(p); setTimeout(()=>p.remove(), 800); }
    beep([500+MG.steam*4], .04, 'triangle', .04);
  }
  addEventListener('keydown', e=>{
    if(e.code==='Space' && MG && MG.steps[MG.i]==='steam' && !$('#dialog').classList.contains('on')){
      e.preventDefault(); if(!e.repeat) steamHit();
    }
  }, true);
  function dragTo(el, zone, onDrop){
    let sx=0, sy=0, on=false;
    const over = () => { const r = zone.getBoundingClientRect(), c = el.getBoundingClientRect();
      const cx = c.left + c.width/2, cy = c.top + c.height/2; return cx>r.left && cx<r.right && cy>r.top-60 && cy<r.bottom; };
    el.addEventListener('pointerdown', e=>{ e.preventDefault(); on=true; sx=e.clientX; sy=e.clientY; el.classList.add('dragging'); el.style.transition='none'; el.setPointerCapture(e.pointerId); });
    el.addEventListener('pointermove', e=>{ if(!on) return;
      el.style.transform = `translate(${(e.clientX-sx)/SCALE}px,${(e.clientY-sy)/SCALE}px)`;
      zone.classList.toggle('hover', over()); });
    const end = () => { if(!on) return; on=false; el.classList.remove('dragging');
      if(over()) onDrop();
      zone.classList.remove('hover');
      el.style.transition = 'transform .3s cubic-bezier(.3,.7,.3,1)'; el.style.transform = '';
    };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  function dragCup(cup, drop){
    let sx=0, sy=0, on=false;
    const over = ev => { const r = drop.getBoundingClientRect(), c = cup.getBoundingClientRect();
      const cx = c.left + c.width/2, cy = c.top + c.height/2; return cx>r.left && cx<r.right && cy>r.top && cy<r.bottom; };
    cup.addEventListener('pointerdown', e=>{ e.preventDefault(); on=true; sx=e.clientX; sy=e.clientY; cup.classList.add('dragging'); cup.style.transition='none'; cup.setPointerCapture(e.pointerId); });
    cup.addEventListener('pointermove', e=>{ if(!on) return;
      cup.style.transform = `translate(${(e.clientX-sx)/SCALE}px,${(e.clientY-sy)/SCALE}px)`;
      drop.classList.toggle('hover', over()); });
    const end = () => { if(!on) return; on=false; cup.classList.remove('dragging');
      if(over()){
        const r = drop.getBoundingClientRect(), c = cup.getBoundingClientRect();
        const cur = new DOMMatrix(getComputedStyle(cup).transform);
        const dx = (r.left + r.width/2 - (c.left + c.width/2))/SCALE, dy = (r.top + r.height/2 - (c.top + c.height/2))/SCALE;
        cup.style.transition = 'transform .2s'; cup.style.transform = `translate(${cur.e+dx}px,${cur.f+dy+10}px)`;
        drop.textContent=''; sfx.click(); setTimeout(()=>MG && nextStep(), 380);
      } else { cup.style.transition = 'transform .25s'; cup.style.transform = ''; drop.classList.remove('hover'); }
    };
    cup.addEventListener('pointerup', end); cup.addEventListener('pointercancel', end);
  }

  /* ---------- floating text / toast ---------- */
  function floatText(txt, x, y, bad=false, color){
    const f = document.createElement('div'); f.className = 'float' + (bad?' bad':'');
    f.textContent = txt; f.style.left = x+'px'; f.style.top = y+'px';
    if(color){ f.style.color = color; f.style.fontSize='46px'; }
    stage.appendChild(f); setTimeout(()=>f.remove(), 1700);
  }
  let toastT;
  function toast(t){
    const el = $('#toast'); el.textContent = t; el.classList.remove('on'); void el.offsetWidth; el.classList.add('on');
    clearTimeout(toastT); toastT = setTimeout(()=>el.classList.remove('on'), 2200);
  }

  /* ---------- dialog ---------- */
  let dlgQueue = [], dlgDone = null, typing = null, typeFull = '';
  function say(lines, done){
    dlgQueue = lines.slice(); dlgDone = done || null;
    paused = true; closePops();
    $('#dim').classList.add('on'); $('#dialog').classList.add('on');
    nextLine();
  }
  function nextLine(){
    if(typing){ clearInterval(typing); typing=null; $('#dlgText').textContent = typeFull; return; }
    const l = dlgQueue.shift();
    if(!l){
      $('#dim').classList.remove('on'); $('#dialog').classList.remove('on');
      paused = false;
      const d = dlgDone; dlgDone = null; d && d();
      return;
    }
    $('#dlgName').textContent = l.name;
    typeFull = l.text; let i = 0; $('#dlgText').textContent = '';
    typing = setInterval(()=>{
      i++; $('#dlgText').textContent = typeFull.slice(0,i);
      if(i>=typeFull.length){ clearInterval(typing); typing=null; }
    }, 28);
    sfx.click();
  }
  $('#dlgNext').addEventListener('click', e=>{ e.stopPropagation(); nextLine(); });
  $('#dialog').addEventListener('click', e=>{ e.stopPropagation(); nextLine(); });
  addEventListener('keydown', e=>{
    if((e.key===' '||e.key==='Enter') && $('#dialog').classList.contains('on')){ e.preventDefault(); nextLine(); }
    if(e.key==='Escape'){ closePops(); }
  });

  /* ---------- customers ---------- */
  function orderText(order){
    const cnt = {}; order.forEach(k=>cnt[k]=(cnt[k]||0)+1);
    const nums = ['','한','두','세'];
    const parts = Object.entries(cnt).map(([k,n])=> isDessert(k) ? `${ITEM[k].name} ${nums[n]} 개` : `${ITEM[k].name} ${nums[n]} 잔`);
    const end = ['이요.',' 주세요.',' 부탁드려요.'][Math.floor(Math.random()*3)];
    if(parts.length===1) return parts[0] + end;
    return parts.slice(0,-1).join(', ') + '이랑 ' + parts[parts.length-1] + ' 주세요.';
  }
  function makeOrder(){
    const dk = Object.keys(DRINKS), sk = Object.keys(DESSERTS);
    const pick = a => a[Math.floor(Math.random()*a.length)];
    const order = [pick(dk)];
    if(S.day>=2 && Math.random()<.25 + S.day*.05) order.push(pick(dk));
    if(Math.random() < .35 + S.day*.06) order.push(pick(sk));
    if(S.day>=3 && Math.random()<.2) order.push(pick(sk));
    return order;
  }
  function spawn(fromQueue){
    const order = makeOrder();
    const max = Math.max(34, 56 - S.day*4) + order.filter(k=>!isDessert(k)).length*16 + order.filter(isDessert).length*5;
    // someone who already waited in line arrives with a bit less patience
    const startP = fromQueue ? max - Math.min(max*.4, fromQueue.waited*.3) : max;
    cust = {name: NAMES[Math.floor(Math.random()*NAMES.length)], order, patience:startP, max, state:'arriving'};
    qTimer = 8 + Math.random()*4;
    const c = $('#customer'); c.className = 'sprite';
    const sp = CUST_SPRITES[Math.floor(Math.random()*CUST_SPRITES.length)];
    c.src = sp.src; c.style.left = sp.left+'px'; c.style.top = sp.top+'px'; c.style.width = sp.width+'px';
    if(fromQueue){
      // step forward from the line instead of walking in from the door
      const f = fromQueue.from, k = f.width / sp.width;
      c.style.transition = 'none';
      c.style.transform = `translate(${f.left - sp.left}px,${f.top - sp.top}px) scale(${k})`;
      c.style.opacity = '1';
      void c.offsetWidth;
      c.style.transition = ''; c.style.transform = ''; c.style.opacity = '';
      c.classList.add('in');
    } else {
      void c.offsetWidth; c.classList.add('in');
      sfx.door();
    }
    setTimeout(()=>{
      if(!cust) return;
      c.classList.add('bob');
      cust.state = 'ordering';
      say([{name:cust.name, text:orderText(order)}], ()=>{ cust.state='waiting'; tray = []; trayQ = []; renderPOS(); });
    }, 1150);
  }
  function leave(happy){
    const c = $('#customer');
    c.classList.remove('bob'); c.classList.add('out');
    const wasHappy = happy;
    cust = null; tray = []; trayQ = []; renderPOS();
    setTimeout(()=>{ c.className='sprite'; c.classList.remove('angry'); }, 1200);
    if(wasHappy && !$('#seated').classList.contains('show') && Math.random()<.6){
      setTimeout(()=>{ $('#seated').classList.add('show'); seatedTimer = 25 + Math.random()*20; }, 900);
    }
    spawnIn = 1.8 + Math.random()*2.5;
    if(queue.length) setTimeout(()=>{ if(!cust && running) advanceQueue(); }, 1250);
    else if(D.closing) setTimeout(()=>{ if(!cust && !queue.length) endDay(); }, 1300);
  }
  function serve(){
    if(!cust || cust.state!=='waiting') return;
    const need = cust.order.slice().sort().join(','), got = tray.slice().sort().join(',');
    if(need === got){
      const base = cust.order.reduce((a,k)=>a+ITEM[k].price,0);
      const ratio = cust.patience/cust.max;
      const dq = trayQ.filter((q,i)=>!isDessert(tray[i]));
      const avgQ = dq.length ? dq.reduce((a,b)=>a+b,0)/dq.length : 1;
      const tip = Math.round(base * (ratio>.66?.10:ratio>.33?.05:0) * avgQ / 100) * 100;
      const line = dq.some(q=>q<.5) ? '음… 커피 맛이 조금 아쉽네요.' : (dq.length && dq.every(q=>q===1)) ? '와, 커피 맛이 정말 좋네요! 감사해요.' : THANKS[Math.floor(Math.random()*THANKS.length)];
      S.fund += base + tip; D.sales += base; D.tips += tip;
      D.served++; D.desserts += cust.order.filter(isDessert).length;
      floatText(`+${won(base+tip)}`, 1290, 760);
      if(tip) setTimeout(()=>floatText(`팁 +${won(tip)}`, 1290, 680, false, '#fff'), 350);
      sfx.cash(); bumpFund(); renderHUD();
      cust.state = 'leaving';
      say([{name:cust.name, text:line}], ()=>{ leave(true); checkTasks(); });
    } else {
      D.mistakes++; sfx.bad();
      cust.patience = Math.max(3, cust.patience - cust.max*.2);
      tray = []; trayQ = []; renderPOS(); renderTasks();
      floatText('주문 실수!', 1290, 760, true);
      const st = cust.state; cust.state = 'ordering';
      say([{name:cust.name, text:WRONG[Math.floor(Math.random()*WRONG.length)]},
           {name:cust.name, text:'다시 말씀드릴게요. ' + orderText(cust.order)}], ()=>{ if(cust) cust.state='waiting'; renderPOS(); });
    }
  }
  function timeout(){
    D.lost++; sfx.bad();
    $('#customer').classList.add('angry');
    cust.state = 'leaving';
    say([{name:cust.name, text:LEAVE[Math.floor(Math.random()*LEAVE.length)]}], ()=>{ leave(false); renderTasks(); });
  }

  /* ---------- loop ---------- */
  let last = performance.now(), posTick = 0;
  function loop(now){
    const realDt = Math.min(.1, (now - last)/1000); last = now;
    if(running && !modalOpen){  // dialogs no longer pause time
      const dt = realDt * S.settings.speed;
      // clock: 10:00~18:00 (480 game min) = 600s real at 1x → 1 game minute = 1.25s
      if(!D.closing){
        D.min += dt / 1.25;
        if(!D.warned && D.min >= 17*60+30){ D.warned = true; showNotice(); }
        if(D.min >= 18*60){ D.min = 18*60; D.closing = true; toast('18:00 영업 마감! 마지막 손님까지 응대해 주세요'); renderPOS(); if(!cust && !queue.length) setTimeout(endDay, 800); }
        renderHUD();
      }
      if(brewing){
        brewing.t += dt;
        $('#brewBar').style.width = Math.min(100, brewing.t/brewing.dur*100) + '%';
        if(brewing.t >= brewing.dur) finishBrew();
      }
      // the line grows once an order has been taken and time passes
      if(cust && cust.state==='waiting' && !D.closing && !managerBusy){
        qTimer -= dt;
        if(qTimer <= 0){ addQueue(); qTimer = Math.max(6, 13 - S.day) + Math.random()*5; }
      }
      for(const q of queue.slice()){
        q.waited += dt;
        q.el.classList.toggle('impatient', q.waited > q.max*.7);
        if(q.waited >= q.max){
          D.lost++; sfx.bad(); toast('줄 서 있던 손님이 기다리다 그냥 갔어요');
          dropQueue(q); renderTasks();
          if(D.closing && !cust && !queue.length) setTimeout(endDay, 900);
        }
      }
      if(!cust && !queue.length && !D.closing && !managerBusy && !chore){
        spawnIn -= dt; if(spawnIn<=0) spawn();
      }
      if(cust && cust.state==='waiting'){
        cust.patience -= dt;
        posTick += dt; if(posTick>.25){ posTick=0; renderPOS(); }
        if(cust.patience<=0) timeout();
      }
      if(chore){
        chore.t += dt;
        $('#choreBar').style.width = Math.min(100, chore.t/chore.dur*100) + '%';
        if(chore.t >= chore.dur) stopChore(true);
      }
      if(seatedTimer>0){ seatedTimer -= dt; if(seatedTimer<=0) $('#seated').classList.remove('show'); }
    }
    requestAnimationFrame(loop);
  }

  /* ---------- modal ---------- */
  let modalOpen = false;
  function modal(html, dimIt=true){
    const m = $('#modal'); m.innerHTML = html; m.classList.add('on'); modalOpen = true;
    if(dimIt) $('#dim').classList.add('on');
    closePops();
    return m;
  }
  function closeModal(){
    $('#modal').classList.remove('on'); modalOpen = false;
    if(!$('#dialog').classList.contains('on')) $('#dim').classList.remove('on');
  }
  $('#modal').addEventListener('click', e=>e.stopPropagation());

  function startDay(){
    D = freshDay(); cust = null; tray = []; trayQ = []; brewing = null; spawnIn = 2.5;
    $('#brew').classList.remove('on'); $('#seated').classList.remove('show'); hideNotice(); closeMinigame(); $('#report').classList.remove('on');
    $('#customer').className = 'sprite'; $('#manager').className = 'sprite'; stopChore(false); clearQueue();
    renderHUD(); renderTasks(); renderPOS();
    running = true;
    $('#hudTasks').classList.add('new');
    managerIn();
    const talk = (lines, done) => setTimeout(()=>{ $('#manager').classList.add('talk'); say(lines, ()=>{ $('#manager').classList.remove('talk'); done && done(); managerOut(); }); }, 1150);
    if(!S.tutorialDone){
      talk([
        {name:'점장', text:'오늘부터 같이 일하게 됐네요! 반가워요.'},
        {name:'점장', text:'손님이 오면 주문을 잘 듣고, 왼쪽 커피 머신에서 음료를 만들어 주세요.'},
        {name:'점장', text:'컵을 머신 아래에 놓고, 휠로 에스프레소 양을 맞추고, 라떼는 스페이스바로 우유 거품까지! 점선에 딱 맞추면 팁이 늘어요.'},
        {name:'점장', text:'디저트는 오른쪽 쇼케이스에서 꺼내고, 다 준비되면 가운데 계산대를 눌러 서빙하면 돼요.'},
        {name:'점장', text:'너무 오래 기다리게 하면 손님이 가 버리니까 조심! 빨리 내면 팁도 받아요.'},
        {name:'점장', text:'아, 그리고 틈틈이 매장 청소랑 쓰레기 버리기도 부탁해요. 오늘의 업무에서 시작할 수 있어요.'},
      ], ()=>{ S.tutorialDone = true; save(); });
    } else {
      talk([{name:'점장', text:`${S.day}일차 출근! 오늘의 업무를 확인하고 힘내 봐요.`}]);
    }
  }

  /* ---------- 17:30 notice ---------- */
  let noticeT;
  function showNotice(){
    const n = $('#notice'); n.classList.add('on'); sfx.ding(); setTimeout(()=>sfx.ding(), 260);
    clearTimeout(noticeT); noticeT = setTimeout(()=>n.classList.remove('on'), 7000);
  }
  function hideNotice(){ clearTimeout(noticeT); $('#notice').classList.remove('on'); }
  $('#notice').addEventListener('click', e=>{ e.stopPropagation(); hideNotice(); });

  /* ---------- closing report ---------- */
  const REPORT = ['주문 및 결제 응대 완료','커피 머신 세척 완료','카운터 및 싱크대 정리 완료','홀 테이블 청소 완료','쓰레기통 비우기 완료'];
  const REPORT_BONUS = 5000;
  const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6" fill="none" stroke="#321702" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function endDay(){
    if(modalOpen || !running) return;
    running = false; closePops(); hideNotice(); closeMinigame(); stopChore(false); clearQueue(); $('#manager').className='sprite'; managerBusy=false;
    if(typing){ clearInterval(typing); typing = null; } dlgQueue = []; dlgDone = null; $('#dialog').classList.remove('on');
    checkTasks(true);
    showReport();
  }
  function showReport(){
    modalOpen = true;
    $('#dim').classList.add('on');
    const base = D.sales + D.tips + D.bonus;  // already added to the fund during the day
    const checks = REPORT.map(()=>false);
    const r = $('#report');
    r.innerHTML = `
      <div class="sheet">
        <h2>${S.day}일차 마감 보고서</h2>
        <div class="sub">오늘 완료했다고 생각하는 업무를 체크해주세요.<br>체크한 만큼 보너스를 받을 수 있어요!</div>
        <div class="list">${REPORT.map((t,i)=>`
          <div class="chk" data-i="${i}" role="checkbox" aria-checked="false" tabindex="0">
            <span class="bx">${CHECK_SVG}</span><span class="lb">${t}</span><span class="rw">+ ${won(REPORT_BONUS)}</span>
          </div>`).join('')}</div>
      </div>
      <div class="side">
        <div class="box"><h4>보고 진행률</h4>
          <div class="prog"><span id="rpN">0</span><small>/ ${REPORT.length}</small></div>
          <div class="pbar"><i id="rpBar"></i></div></div>
        <div class="box"><h4>예상 정산 금액</h4>
          <div class="rows">
            <div><span>기본 수당</span><span>${won(base)}</span></div>
            <div><span>보고 보너스</span><span id="rpBonus">+ 0원</span></div>
            <hr>
            <div class="tot" style="margin:0"><span>예상 합계</span><b id="rpTotal">${won(base)}</b></div>
          </div></div>
        <button class="submit" id="rpSubmit">보고서 제출하기</button>
      </div>`;
    r.classList.add('on');
    r.onclick = e => e.stopPropagation();

    const update = () => {
      const n = checks.filter(Boolean).length, bonus = n * REPORT_BONUS;
      $('#rpN').textContent = n;
      $('#rpBar').style.width = (n/REPORT.length*100) + '%';
      $('#rpBonus').textContent = '+ ' + won(bonus);
      const t = $('#rpTotal'); t.textContent = won(base + bonus);
      t.classList.remove('bump'); void t.offsetWidth; t.classList.add('bump');
    };
    r.querySelectorAll('.chk').forEach(c=>{
      const toggle = () => {
        const i = +c.dataset.i; checks[i] = !checks[i];
        c.classList.toggle('on', checks[i]); c.setAttribute('aria-checked', checks[i]);
        checks[i] ? sfx.ding() : sfx.click();
        update();
      };
      c.onclick = toggle;
      c.onkeydown = e => { if(e.key===' '||e.key==='Enter'){ e.preventDefault(); toggle(); } };
    });
    $('#rpSubmit').onclick = () => {
      const n = checks.filter(Boolean).length, bonus = n * REPORT_BONUS;
      S.fund += bonus; D.report = bonus;
      // honesty log: checked a chore that wasn't actually done today
      const lied = (checks[3] && !D.cleaned) || (checks[4] && !D.trashed);
      S.falseDays = (S.falseDays||0) + (lied ? 1 : 0);
      r.classList.remove('on');
      sfx.cash(); bumpFund(); renderHUD();
      S.day++; save();
      setTimeout(()=>daySummary(base, bonus, n), 250);
    };
  }
  function dayDate(day){
    const d = new Date(2024, 3, 3 + day - 1);
    return `${String(d.getMonth()+1).padStart(2,'0')}.${String(d.getDate()).padStart(2,'0')} (${'일월화수목금토'[d.getDay()]})`;
  }
  function daySummary(base, bonus, n){
    const last = S.day - 1 >= LAST_DAY;   // S.day was already advanced on submit
    const today = base + bonus, pct = Math.min(100, Math.floor(S.fund/GOAL*100));
    const r = $('#report');
    modalOpen = true; $('#dim').classList.add('on');
    r.innerHTML = `
      <div class="sheet settle">
        <div class="shead">
          <div><h2>오늘의 정산</h2><div class="sub">오늘 하루도 수고 많았어요!</div></div>
          <div class="date"><b>DAY ${S.day-1}</b><br>${dayDate(S.day-1)} · PM 06:00</div>
        </div>
        <hr class="thick">
        <h5>지급 내역</h5>
        <div class="line"><span>기본 수당<span class="cap">판매 ${won(D.sales)} · 팁 ${won(D.tips)}</span></span><span class="val">${won(base)}</span></div>
        <div class="line"><span>업무 보고 보너스 <small>(${n}/${REPORT.length})</small></span><span class="val">+ ${won(bonus)}</span></div>
        <div class="line total"><span>오늘 지급액</span><span class="val">${won(today)}</span></div>
        <div class="chips"><span>응대한 손님 ${D.served}명</span><span>놓친 손님 ${D.lost}명</span><span>주문 실수 ${D.mistakes}회</span></div>
      </div>
      <div class="side settleSide">
        <div class="box"><h4 class="sm">오늘 획득한 금액</h4><div class="big plus">+ ${won(today)}</div></div>
        <div class="box"><h4 class="sm">누적 금액</h4><div class="big">${won(S.fund)}</div>
          <div class="goalrow"><span>저축 목표</span><span>${won(GOAL)}</span></div>
          <div class="pbar"><i id="stBar"></i></div><div class="pct">${pct}% 달성</div></div>
        <button class="submit" id="bNext">${last?'마지막 근무 끝 →':'다음 근무일로 →'}</button>
      </div>`;
    r.classList.add('on');
    r.onclick = e => e.stopPropagation();
    setTimeout(()=>{ const b = $('#stBar'); if(b) b.style.width = pct + '%'; }, 80);
    $('#bNext').onclick = ()=>{ r.classList.remove('on'); modalOpen = false; $('#dim').classList.remove('on'); sfx.click(); last ? ending() : startDay(); };
  }

  function ending(){
    const days = S.day - 1;
    const m = modal(`
      <div class="title-art">AFTERTASTE</div>
      ${S.fund >= GOAL ? `
      <h2>여행 자금 모으기 성공!</h2>
      <p>${days}일 동안 열심히 일해서 <b>${won(S.fund)}</b>을 모았어요.</p>
      <p class="sub">이제 가방을 싸고 떠나요. 수고 많았어요!</p>` : `
      <h2>${days}일간의 근무 끝</h2>
      <p>모은 여행 자금은 <b>${won(S.fund)}</b>이에요. 목표까지 ${won(GOAL - S.fund)}이 부족해요.</p>
      <p class="sub">이번 여행은 조금 미뤄야 할 것 같아요.</p>`}
      <div class="btns"><button class="btn primary" id="bAgain">새 게임 시작</button></div>`);
    m.querySelector('#bAgain').onclick = ()=>{ const st = S.settings; S = freshState(); S.settings = st; S.tutorialDone = true; save(); closeModal(); startDay(); };
  }

  function settings(){
    const wasPaused = paused;
    const draw = () => {
      const m = modal(`
        <h2>설정</h2>
        <div class="setting"><span>효과음</span><div class="seg"><button data-s="1" class="${S.settings.sound?'on':''}">켜기</button><button data-s="0" class="${!S.settings.sound?'on':''}">끄기</button></div></div>
        <div class="setting"><span>게임 속도</span><div class="seg"><button data-v="0.75" class="${S.settings.speed==.75?'on':''}">느리게</button><button data-v="1" class="${S.settings.speed==1?'on':''}">보통</button><button data-v="1.5" class="${S.settings.speed==1.5?'on':''}">빠르게</button></div></div>
        <div class="btns"><button class="btn" id="bReset">처음부터 다시하기</button><button class="btn primary" id="bClose">계속하기</button></div>`);
      m.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{ S.settings.sound = b.dataset.s==='1'; save(); sfx.click(); draw(); });
      m.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{ S.settings.speed = +b.dataset.v; save(); sfx.click(); draw(); });
      m.querySelector('#bClose').onclick = ()=>{ closeModal(); };
      m.querySelector('#bReset').onclick = ()=>{
        const st = S.settings; S = freshState(); S.settings = st; save();
        $('#dialog').classList.remove('on'); typing && clearInterval(typing); typing=null; dlgQueue=[]; dlgDone=null; paused=false;
        closeModal(); running=false; startDay();
      };
    };
    draw();
  }
  function help(){
    const m = modal(`
      <h2>게임 방법</h2>
      <ol class="help">
        <li>손님이 오면 <b>주문</b>을 확인해요. 계산대 화면에 주문서가 표시돼요.</li>
        <li><b>커피 머신</b>을 눌러 음료를 만들어요. 컵 드래그 → 휠로 에스프레소 추출 → (라떼) 스페이스바 연타로 우유 스티밍!</li><li><b>쇼케이스</b>를 눌러 디저트를 꺼내요.</li>
        <li>준비가 끝나면 <b>계산대</b>를 눌러 서빙 &amp; 계산!</li>
        <li>빨리 낼수록 <b>팁</b>이 붙고, 너무 늦으면 손님이 떠나요.</li>
        <li><b>오늘의 업무</b>에서 할 일을 확인해요. 목표는 7일 동안 ${won(GOAL)} 모으기!</li>
      </ol>
      <div class="btns"><button class="btn primary" id="bClose">알겠어요</button></div>`);
    m.querySelector('#bClose').onclick = closeModal;
  }
  $('#btnSettings').addEventListener('click', e=>{ e.stopPropagation(); if(!modalOpen){ sfx.click(); settings(); } });
  $('#btnHelp').addEventListener('click', e=>{ e.stopPropagation(); if(!modalOpen){ sfx.click(); help(); } });
  $('#taskList').addEventListener('click', e=>{
    const b = e.target.closest('[data-chore]'); if(!b) return;
    e.stopPropagation(); // chore flow not decided yet — button is intentionally inactive
  });
  $('#chore').addEventListener('click', e=>e.stopPropagation());
  $('#choreStop').addEventListener('click', e=>{ e.stopPropagation(); sfx.click(); toast('하던 일을 그만뒀어요'); stopChore(false); });
  $('#hudTasks').addEventListener('click', e=>{ e.stopPropagation(); const t=$('#hudTasks'); t.classList.toggle('open'); t.classList.remove('new'); sfx.click(); });

  // test helper: skip straight to the closing report
  function devEnd(){
    if(modalOpen || !running) return;
    closePops();
    brewing = null; $('#brew').classList.remove('on');
    cust = null; tray = []; trayQ = []; $('#customer').className = 'sprite';
    D.min = 18*60; D.closing = true; renderHUD(); renderPOS();
    endDay();
  }
  $('#devEnd').addEventListener('click', e=>{ e.stopPropagation(); devEnd(); });

  /* ---------- boot ---------- */
  D = freshDay(); renderHUD(); renderTasks(); renderPOS();
  requestAnimationFrame(loop);
  (function boot(){
    const saved = load();
    if(saved){ S = saved; S.settings = S.settings || {sound:true, speed:1}; }
    if(S.day > LAST_DAY){ D = freshDay(); renderHUD(); ending(); } else startDay();
  })();
})();

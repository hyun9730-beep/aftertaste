/* 아무튼, 마감 완료! — game logic */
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
  // the stage never scrolls (focusing an input inside a scaled stage can nudge the page)
  document.addEventListener('scroll', e=>{
    const t = e.target === document ? document.scrollingElement : e.target;
    if(t && (t === stage || t === document.body || t === document.documentElement || t.id === 'prologue')){ t.scrollTop = 0; t.scrollLeft = 0; }
  }, true);

  /* ---------- data ---------- */
  const GOAL = 700000;
  const SALES_SHARE = 0.65;
  const CUPS_MAX = 5;
  const MIN_SEC = 0.625;      // real seconds per game minute (a working day ≈ 5 minutes)
  const PATIENCE_RATE = 1.4;   // >1 = customers lose patience faster      // clean cups on hand; used cups must be washed  // the part-timer keeps 50% of what they sell (tips are kept in full)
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
  // day 1 has a short menu; everything else is added from day 2
  const DAY1_MENU = ['americano','iced','latte','cookie','straw'];
  const onMenu = k => S.day >= 2 || DAY1_MENU.includes(k);
  const menuOf = obj => Object.entries(obj).filter(([k])=>onMenu(k));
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
    return {min:10*60, served:0, desserts:0, mistakes:0, lost:0, sales:0, earned:0, tips:0, cups:{clean:CUPS_MAX, dirty:0}, stains:0, closing:false, warned:false,
      tasks:makeTasks(S.day), bonus:0};
  }
  function makeTasks(day){
    return [
      // goals climb every day: day 1 = 12 customers / 5 desserts → day 7 = 24 / 11
      {id:'perfect', text:'주문 실수 · 놓친 손님 0명', goal:0, done:false, endOnly:true, report:'주문 실수 · 놓친 손님 0명 달성'},
      {id:'machine', text:'[마감] 커피 머신 세척하기', done:false, chore:true, viaMachine:true, mins:15, verb:'커피 머신 세척 중', report:'커피 머신 세척 완료'},
      {id:'clean', text:'[마감] 매장 청소하기', done:false, chore:true, mins:20, verb:'매장 청소 중', report:'매장 청소 완료'},
      {id:'trash', text:'[마감] 쓰레기 버리기', done:false, chore:true, mins:10, verb:'쓰레기 버리는 중', report:'쓰레기 버리기 완료'},
    ];
  }
  // customer sprites, positioned so every head sits at the same spot behind the counter
  const CUST_SPRITES = [
    {src:'img/customer.png',  left:1330, top:310, width:524},
    {src:'img/customer2.png?v=2', left:1346, top:310, width:453},
    {src:'img/customer3.png?v=2', left:1303, top:310, width:491},
  ];
  // a queue slot is sized for the first sprite; other sprites keep their own proportions
  const slotFor = (sp, sl) => { const k = sl.width / CUST_SPRITES[0].width;
    return {left: sl.left + (sp.left - CUST_SPRITES[0].left) * k, top: sl.top, width: sp.width * k}; };
  let managerBusy = false;
  const MATE = '지훈';
  const nm = () => (S && S.name) || '알바생';
  const me = (text, extra) => Object.assign({name:'', mono:true, text}, extra || {});   // the player's inner voice
  const fill = t => (t || '').replace(/\{name\}/g, nm());   // coworker's name
  function mateShow(center){ const m = $('#coworker'); m.classList.toggle('center', !!center); m.classList.add('show','talk'); }
  function mateHide(){ $('#coworker').classList.remove('show','talk'); }
  function mateSay(lines, done, center){ mateShow(center); say(lines, ()=>{ mateHide(); done && done(); }); }
  const MATE2 = '연주', MATE2_DAY = 6;
  function mate2Show(){ $('#coworker2').classList.add('show','talk'); }
  function mate2Hide(){ $('#coworker2').classList.remove('show','talk'); }
  const bond = n => { S.bond = (S.bond||0) + n; save(); };
  function morningThought(){
    if(S.day < 2 || S.lastEarned == null) return [];
    if((S.falseDays||0) >= 2 && !S.lieThought && (S.lastLies||[]).length){
      S.lieThought = true; save();
      return [me('(보고서에 체크만 했을 뿐인데… 거짓말을 했더니 더 빨리 모을 수 있네?)', {reply:'…뭐, 아무도 모르잖아.'})];
    }
    const left = Math.max(0, GOAL - S.fund), daysLeft = LAST_DAY - S.day + 1;
    if(S.lastEarned < 100000) return [me(`(어제는 ${won(S.lastEarned)}밖에 못 벌었네… 오늘은 더 힘내서 벌어 보자! 여행 꼭 가야지!)`, {reply:'좋아, 힘내자!'})];
    if(left > 0 && left / daysLeft > 150000) return [me(`(목표까지 아직 ${won(left)}… 남은 ${daysLeft}일 동안 하루 ${won(Math.ceil(left/daysLeft/1000)*1000)}씩은 벌어야 해.)`, {reply:'…서두르자.'})];
    return [me(`(어제 ${won(S.lastEarned)} 벌었다! 이 페이스면 수민이랑 여행 갈 수 있겠어.)`, {reply:'오늘도 파이팅!'})];
  }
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
    queue.forEach((q,i)=>{ const sl = slotFor(q.sp, QSLOTS[i]);
      q.el.style.left = sl.left+'px'; q.el.style.top = sl.top+'px'; q.el.style.width = sl.width+'px'; q.el.style.zIndex = 19 - i; });
  }
  function addQueue(){
    if(queue.length >= QSLOTS.length) return;
    const el = document.createElement('img');
    const sp = CUST_SPRITES[Math.floor(Math.random()*CUST_SPRITES.length)];
    el.className = 'sprite qcust'; el.src = sp.src; el.alt = '';
    const sl = slotFor(sp, QSLOTS[queue.length]);
    el.style.left = sl.left+'px'; el.style.top = sl.top+'px'; el.style.width = sl.width+'px';
    $('#customer').after(el);
    const q = {el, sp, waited:0, max: Math.max(32, 52 - S.day*3) + Math.random()*8};
    queue.push(q); layoutQueue();
    if(queue.length + (cust ? 1 : 0) >= 3 && !D.crowdWarned){
      D.crowdWarned = true;
      showNotice('손님이 밀려 있어요!', '지금 손님이 기다리고 있어요! 서둘러야 해요!');
    }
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
    spawn({from:rect, waited:q.waited, sp:q.sp});
  }
  let cust = null;        // {name, order:[], patience, max, state}
  let tray = [];
  let trayQ = [];       // quality per tray item (1 perfect / .6 good / .2 weak)
  let brewing = null;     // {key, t, dur}
  let paused = true;
  let spawnIn = 2;
  let evWait = false;   // a coworker chat is due: no new customers until the counter is empty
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
      if(t.id==='perfect') prog = D.mistakes||D.lost ? ' (실패)' : '';
      if(t.chore) prog = closingOpen() ? (t.viaMachine ? ' · 머신에서' : '') : ' · 17:00~';
      const act = t.chore && !t.viaMachine && !t.done ? `<button class="doBtn" data-chore="${t.id}" ${MG||!closingOpen()?'disabled':''}>하기</button>` : '';
      return `<li class="${t.done?'done':''}"><span class="box">${t.done?'✓':''}</span><span style="flex:1"><span class="txt">${t.text}${prog}</span></span>${act}</li>`;
    }).join('');
  }
  /* chores: take game time, and you can't serve while doing them */
  let chore = null;   // {task, t, dur}
  function startChore(id){
    const t = D.tasks.find(x=>x.id===id);
    if(!t || t.done || !running || paused) return;
    if(!closingOpen()){ toast('마감 업무는 17:00부터 할 수 있어요'); return; }
    if(MG){ toast('하던 작업을 먼저 끝내 주세요'); return; }
    closePops(); $('#hudTasks').classList.remove('open');
    openChore(id);
  }
  function finishChore(id){
    const t = D.tasks.find(x=>x.id===id); if(!t || t.done) return;
    t.done = true;
    if(id==='clean'){ D.cleaned = true; clearStains(); }
    if(id==='trash') D.trashed = true;
    if(id==='machine') D.washed = true;
    toast(`업무 완료! ${t.text}`); sfx.ding(); renderTasks();
  }
  function stopChore(finished){
    if(!chore) { $('#chore').classList.remove('on'); return; }
    const t = chore.task; chore = null;
    $('#chore').classList.remove('on');
    if(finished){
      t.done = true;
      if(t.id==='clean') D.cleaned = true;
      if(t.id==='trash') D.trashed = true;
      if(t.id==='machine') D.washed = true;
      toast(`업무 완료! ${t.text}`); sfx.ding();
    }
    renderTasks();
  }
  function checkTasks(end=false){
    D.tasks.forEach(t=>{
      if(t.done) return;
      let ok = false;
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
    $('#drinkOpts').innerHTML = menuOf(DRINKS).map(([k,v])=>
      `<button class="opt" data-drink="${k}" ${tray.length>=5?'disabled':''}>
        <span>${v.name}</span><span class="p">${won(v.price)}</span></button>`).join('');
    const c = D.cups;
    $('#cupInfo').innerHTML = `깨끗한 컵 <b>${c.clean}/${CUPS_MAX}</b> · 설거지 대기 <b>${c.dirty}개</b>${c.clean<=0?'<span class="warn">컵이 없어요! 설거지가 필요해요</span>':''}`;
    if(c.clean <= 0) $('#drinkOpts').querySelectorAll('.opt').forEach(b=>b.disabled = true);
    $('#dishOpt').innerHTML = `<span>설거지하기</span><span class="p">${c.dirty ? `컵 ${c.dirty}개` : '씻을 컵 없음'}</span>`;
    $('#dishOpt').disabled = c.dirty <= 0;
    const mt = D.tasks.find(t=>t.id==='machine');
    $('#washOpt').innerHTML = mt.done ? '<span>커피 머신 세척 완료 ✓</span>' : `<span>커피 머신 세척하기</span><span class="p">${closingOpen() ? '마감 업무' : '17:00부터'}</span>`;
    $('#washOpt').disabled = mt.done || !closingOpen();
    showPop('#popMachine','#espresso');
  }
  function openCase(){
    $('#dessertOpts').innerHTML = menuOf(DESSERTS).map(([k,v])=>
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
      return `<div class="${ok?'ok':'bad'}">${ok?'✓':'✕'} ${ITEM[k].name}<button class="rm" data-rm="" title="빼기">빼기</button></div>`;
    }).join('') : '<div style="opacity:.5">비어 있어요</div>';
    $('#ppTray').querySelectorAll('.rm').forEach((b,i)=>b.dataset.rm = i);
    const tot = cust.order.reduce((a,k)=>a+ITEM[k].price,0);
    $('#ppTotal').textContent = `${won(tot)} (내 몫 ${won(Math.round(tot*SALES_SHARE/100)*100)})`;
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

  $('#washOpt').addEventListener('click', e=>{ e.stopPropagation(); if(!$('#washOpt').disabled) startChore('machine'); });
  $('#dishOpt').addEventListener('click', e=>{ e.stopPropagation(); if(!$('#dishOpt').disabled){ closePops(); openChore('dish'); } });
  // take one item off the tray (a drink's cup goes to the sink)
  $('#ppTray').addEventListener('click', e=>{
    const b = e.target.closest('[data-rm]'); if(!b) return; e.stopPropagation();
    const i = +b.dataset.rm, k = tray[i]; if(k == null) return;
    if(!isDessert(k)) D.cups.dirty++;
    tray.splice(i, 1); trayQ.splice(i, 1); sfx.click(); renderPosPop(); renderPOS();
  });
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
  $('#btnClear').addEventListener('click', ()=>{ discardTray(); sfx.click(); renderPosPop(); renderPOS(); });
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
    if(D.cups.clean <= 0){ toast('깨끗한 컵이 없어요! 설거지를 먼저 해 주세요'); return; }
    $('#mgTitle').textContent = '커피 제조'; $('#mgOrderLbl').textContent = '현재 주문';
    const milk = key==='latte' || key==='vanilla';
    MG = {key, iced:key==='iced', steps:['cup', ...(key==='iced'?['ice']:[]), ...(key==='vanilla'?['syrup']:[]), 'shot', ...(milk?['steam']:[]), 'done'], i:0, scoops:0, iceQ:1, pumps:0, syrupQ:1,
      fill:0, target:SHOT_TARGET[key], steam:0, quality:1, raf:0, hold:0};
    $('#mgOrder').textContent = `${DRINKS[key].name} 1잔`;
    $('#mgWho').textContent = '';
    $('#mgDim').classList.add('on'); $('#mg').classList.add('on');
    sfx.click(); renderStep();
  }
  function closeMinigame(){
    if(!MG) return;
    cancelAnimationFrame(MG.raf); clearInterval(MG.hold);
    MG = null; $('#mg').classList.remove('on'); $('#mgDim').classList.remove('on');
    // a talk that came up while the window was open starts now
    setTimeout(()=>{ if(!MG && sayWait.length && !$('#dialog').classList.contains('on')){ const [l2, d2, o2] = sayWait.shift(); say(l2, d2, o2); } }, 250);
    $('#mgBody').innerHTML = '';
  }
  $('#mgClose').addEventListener('click', e=>{ e.stopPropagation(); sfx.click(); if(MG && MG.mustFinish){ toast('청소를 마쳐야 퇴근할 수 있어요'); return; } closeMinigame(); });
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
    if(MG.type === 'chore'){ renderChoreStep(st, body); return; }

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
        tray.push(k); trayQ.push(q2); D.cups.clean--;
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


  /* ---------- tray / cups / counter stains ---------- */
  function discardTray(){ D.cups.dirty += tray.filter(k=>!isDessert(k)).length; tray = []; trayQ = []; }
  function addStain(){
    if(D.stains >= 6) return;
    D.stains++;
    const st = document.createElement('div'); st.className = 'stain';
    st.style.left = (120 + Math.random()*2250) + 'px'; st.style.top = (1150 + Math.random()*60) + 'px';
    st.style.transform = `scale(${.7+Math.random()*.6}) rotate(${Math.random()*360}deg)`;
    stage.appendChild(st);
  }
  function clearStains(){ document.querySelectorAll('.stain').forEach(x=>x.remove()); if(D) D.stains = 0; }

  /* ---------- chore mini games (dishes, machine wash, store cleaning, trash) ---------- */
  const CHORES = {
    dish:    {title:'설거지',          label:'씻을 컵',   steps:['scrub']},
    machine: {title:'커피 머신 세척',  label:'오늘의 업무', steps:['knock','wand','cdone']},
    clean:   {title:'매장 청소',       label:'오늘의 업무', steps:['wipe','cdone']},
    trash:   {title:'쓰레기 버리기',   label:'오늘의 업무', steps:['sort','cdone']},
  };
  Object.assign(STEP_LABEL, {scrub:'컵 문지르기', knock:'포터필터 털기', wand:'스팀봉 닦기', wipe:'테이블 닦기', sort:'분리수거', cdone:'완료'});
  function openChore(id, opts){
    if(MG) closeMinigame();
    const c = CHORES[id];
    MG = Object.assign({type:'chore', id, steps:c.steps.slice(), i:0, raf:0, hold:0}, opts || {});
    $('#mgTitle').textContent = c.title; $('#mgOrderLbl').textContent = c.label;
    $('#mgOrder').textContent = id==='dish' ? `더러운 컵 ${D.cups.dirty}개` : D.tasks.find(t=>t.id===id).text;
    $('#mgWho').textContent = '';
    $('#mgDim').classList.add('on'); $('#mg').classList.add('on');
    sfx.click(); renderStep();
  }
  // rub back and forth over an element; progress grows with how far the pointer travels while pressed
  function scrubber(el, need, onTick, onDone){
    let on = false, prog = 0, lx = 0, ly = 0;
    el.addEventListener('pointerdown', e=>{ e.preventDefault(); on = true; lx = e.clientX; ly = e.clientY; el.setPointerCapture(e.pointerId); el.classList.add('rub'); });
    el.addEventListener('pointermove', e=>{
      if(!on || !MG) return;
      const d = Math.hypot(e.clientX-lx, e.clientY-ly) / SCALE; lx = e.clientX; ly = e.clientY;
      prog = Math.min(1, prog + d/need); onTick(prog, e);
      if(prog >= 1){ on = false; el.classList.remove('rub'); onDone(); }
    });
    const end = () => { on = false; el.classList.remove('rub'); };
    el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  }
  function bubble(container, e, cls='puff'){
    const r = container.getBoundingClientRect();
    const p = document.createElement('div'); p.className = cls;
    p.style.left = ((e.clientX - r.left)/SCALE - 20) + 'px'; p.style.top = ((e.clientY - r.top)/SCALE - 20) + 'px';
    container.appendChild(p); setTimeout(()=>p.remove(), 800);
  }
  function dirtyCupSVG(dirt){
    const spots = [[80,90,26],[140,140,22],[100,190,30],[160,80,16],[70,160,14]];
    return `<svg viewBox="0 0 250 262" width="250" height="262">
      <path d="M22 20 H198 L184 240 Q182 252 168 252 H52 Q38 252 36 240 Z" fill="#fff" stroke="#321702" stroke-width="7" stroke-linejoin="round"/>
      <path d="M198 70 Q238 74 232 120 Q228 156 192 160" fill="none" stroke="#321702" stroke-width="7"/>
      <g opacity="${dirt}">${spots.map(([x,y,r])=>`<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r*.75}" fill="#8a5a33" opacity=".55"/>`).join('')}
        <path d="M30 40 Q110 58 194 40" fill="none" stroke="#8a5a33" stroke-width="10" opacity=".5"/></g>
      ${dirt<=0?'<g fill="#ffe27a" stroke="#321702" stroke-width="3"><path d="M200 20 l6 14 l14 6 l-14 6 l-6 14 l-6 -14 l-14 -6 l14 -6z"/></g>':''}
    </svg>`;
  }
  function knockSVG(){
    return `<svg viewBox="0 0 300 230" width="300" height="230">
      <rect x="20" y="40" width="260" height="180" rx="22" fill="#2e2622" stroke="#321702" stroke-width="7"/>
      <rect x="10" y="40" width="280" height="40" rx="14" fill="#4a3d35" stroke="#321702" stroke-width="7"/>
      <rect x="40" y="52" width="220" height="16" rx="8" fill="#7a6a5d" stroke="#321702" stroke-width="4"/>
      <ellipse cx="150" cy="190" rx="100" ry="16" fill="#5b3a1f"/>
    </svg>`;
  }
  function portafilterSVG(full){
    return `<svg viewBox="0 0 300 120" width="300" height="120">
      <rect x="150" y="44" width="140" height="30" rx="15" fill="#3c2f25" stroke="#321702" stroke-width="6"/>
      <path d="M10 30 H160 V70 Q160 100 130 100 H40 Q10 100 10 70 Z" fill="#b8bec2" stroke="#321702" stroke-width="7" stroke-linejoin="round"/>
      ${full?'<ellipse cx="85" cy="34" rx="68" ry="12" fill="#4a2e17"/>':''}
    </svg>`;
  }
  function wandSVG(dirt){
    return `<svg viewBox="0 0 200 360" width="200" height="360">
      <rect x="60" y="0" width="80" height="50" rx="10" fill="#5a4a3c" stroke="#321702" stroke-width="6"/>
      <path d="M100 50 L120 330" stroke="#321702" stroke-width="30" stroke-linecap="round"/>
      <path d="M100 50 L120 330" stroke="#c9cfd3" stroke-width="18" stroke-linecap="round"/>
      <g opacity="${dirt}" fill="#f3ead6" stroke="#cdbf9f" stroke-width="3">
        <ellipse cx="114" cy="250" rx="22" ry="14"/><ellipse cx="118" cy="300" rx="24" ry="16"/><ellipse cx="108" cy="190" rx="16" ry="10"/></g>
    </svg>`;
  }
  const TRASH = [
    {name:'플라스틱 컵', bin:'plastic', svg:'<path d="M20 10 H80 L72 90 H28 Z" fill="#eef6fb" stroke="#321702" stroke-width="5"/><path d="M48 0 L56 40" stroke="#321702" stroke-width="5"/>'},
    {name:'컵 뚜껑', bin:'plastic', svg:'<path d="M10 60 Q10 30 50 28 Q90 30 90 60 Z" fill="#eef6fb" stroke="#321702" stroke-width="5"/><rect x="4" y="58" width="92" height="12" rx="5" fill="#eef6fb" stroke="#321702" stroke-width="5"/>'},
    {name:'종이컵 홀더', bin:'paper', svg:'<path d="M18 30 H82 L76 70 H24 Z" fill="#c69a6b" stroke="#321702" stroke-width="5"/><path d="M22 50 H78" stroke="#8a6440" stroke-width="4"/>'},
    {name:'종이 상자', bin:'paper', svg:'<rect x="14" y="26" width="72" height="56" rx="4" fill="#d9b48a" stroke="#321702" stroke-width="5"/><path d="M14 40 H86 M50 26 V40" stroke="#321702" stroke-width="4"/>'},
    {name:'먹다 남은 케이크', bin:'food', svg:'<path d="M14 70 L50 30 L86 70 Z" fill="#fde7c7" stroke="#321702" stroke-width="5"/><path d="M22 62 L50 34 L78 62" fill="none" stroke="#f08a8a" stroke-width="6"/>'},
    {name:'쿠키 조각', bin:'food', svg:'<path d="M20 60 Q18 30 50 26 Q70 26 76 44 L60 52 L80 66 Q60 84 36 78 Q22 74 20 60 Z" fill="#c8915f" stroke="#321702" stroke-width="5"/><circle cx="40" cy="50" r="4" fill="#4a2e17"/><circle cx="52" cy="64" r="4" fill="#4a2e17"/>'},
    {name:'사용한 휴지', bin:'general', svg:'<path d="M20 60 Q14 34 36 30 Q44 14 62 24 Q86 24 82 48 Q92 70 66 76 Q44 86 28 76 Q16 72 20 60 Z" fill="#fff" stroke="#321702" stroke-width="5"/><path d="M36 46 Q50 40 60 52" fill="none" stroke="#cfc6b0" stroke-width="4"/>'},
    {name:'빨대', bin:'general', svg:'<path d="M30 86 L70 10" stroke="#321702" stroke-width="14" stroke-linecap="round"/><path d="M30 86 L70 10" stroke="#9fd0a8" stroke-width="7" stroke-linecap="round"/>'},
  ];
  const BINS = [{id:'general',name:'일반쓰레기',color:'#cfc6b0'},{id:'plastic',name:'플라스틱',color:'#9fc3df'},{id:'paper',name:'종이',color:'#e3c08f'},{id:'food',name:'음식물',color:'#b6d39a'}];

  function renderChoreStep(st, body){
    if(st==='scrub'){
      body.innerHTML = `
        <div class="vis"><div class="scrubCup" id="chCup">${dirtyCupSVG(1)}</div><div class="pct" id="chLeft"></div></div>
        <div class="info"><h4>설거지</h4>
          <p>컵 위를 꾹 누른 채 <b>빙글빙글 문질러</b> 얼룩을 지우세요.<br>다 씻은 컵은 바로 건조대로 가요.</p>
          <div class="rack" id="chRack"></div>
          <div class="row"><button class="btn" id="chStop">그만하기</button></div>
          <div class="hint">문지르기 — 컵 하나씩</div></div>`;
      const upd = () => {
        $('#chLeft').textContent = `남은 컵 ${D.cups.dirty}개`;
        $('#chRack').innerHTML = Array.from({length:CUPS_MAX},(_,i)=>`<span class="${i<D.cups.clean?'on':''}"></span>`).join('') + `<em>깨끗한 컵 ${D.cups.clean}/${CUPS_MAX}</em>`;
        $('#mgOrder').textContent = `더러운 컵 ${D.cups.dirty}개`;
      };
      upd();
      const cupEl = $('#chCup');
      let tick = 0;
      scrubber(cupEl, 1400, (p,e)=>{ cupEl.innerHTML = dirtyCupSVG(1-p); if(++tick%4===0) bubble(cupEl, e); },
        ()=>{
          D.cups.dirty--; D.cups.clean = Math.min(CUPS_MAX, D.cups.clean+1); sfx.ding(); upd();
          cupEl.classList.add('done');
          setTimeout(()=>{ if(!MG) return;
            if(D.cups.dirty > 0 && D.cups.clean < CUPS_MAX){ renderStep(); }
            else { toast('설거지 끝!'); closeMinigame(); }
          }, 500);
        });
      $('#chStop').onclick = () => { sfx.click(); closeMinigame(); };
    }

    if(st==='knock'){
      body.innerHTML = `
        <div class="vis"><div id="chBox" class="kbox">${knockSVG()}</div><div class="pct" id="chKnock">0 / 5</div></div>
        <div class="info"><h4>포터필터 털기</h4>
          <p>포터필터를 넉박스 위로 끌고 가서<br><b>위아래로 탁탁</b> 흔들어 커피 찌꺼기를 털어내세요.</p>
          <div class="pfwrap"><div class="pf" id="chPf">${portafilterSVG(true)}</div></div>
          <div class="hint">드래그한 채로 위아래 — 5번</div></div>`;
      const pf = $('#chPf'), box = $('#chBox');
      let on=false, sx=0, sy=0, down=0, n=0, lastY=0;
      const over = () => { const r = box.getBoundingClientRect(), c = pf.getBoundingClientRect(); const cx=c.left+c.width*.3, cy=c.top+c.height/2; return cx>r.left && cx<r.right && cy>r.top-40 && cy<r.bottom; };
      pf.addEventListener('pointerdown', e=>{ e.preventDefault(); on=true; sx=e.clientX; sy=e.clientY; lastY=e.clientY; pf.style.transition='none'; pf.setPointerCapture(e.pointerId); pf.classList.add('dragging'); });
      pf.addEventListener('pointermove', e=>{
        if(!on || !MG) return;
        pf.style.transform = `translate(${(e.clientX-sx)/SCALE}px,${(e.clientY-sy)/SCALE}px)`;
        const dy = (e.clientY - lastY)/SCALE; lastY = e.clientY;
        const o = over(); box.classList.toggle('hover', o);
        if(!o){ down = 0; return; }
        if(dy > 0) down += dy;
        else if(dy < 0 && down > 35){
          down = 0; n++; $('#chKnock').textContent = `${n} / 5`;
          beep([140,90],.05,'square',.08); bubble(box, e, 'grounds');
          if(n === 1) pf.innerHTML = portafilterSVG(true);
          if(n >= 5){ on=false; pf.innerHTML = portafilterSVG(false); sfx.ding(); setTimeout(()=>MG && nextStep(), 450); }
        }
      });
      const end = () => { on=false; pf.classList.remove('dragging'); box.classList.remove('hover'); pf.style.transition='transform .3s'; pf.style.transform=''; };
      pf.addEventListener('pointerup', end); pf.addEventListener('pointercancel', end);
    }

    if(st==='wand'){
      body.innerHTML = `
        <div class="vis"><div class="wand" id="chWand">${wandSVG(1)}</div></div>
        <div class="info"><h4>스팀봉 닦기</h4>
          <p>스팀봉에 말라붙은 우유를<br>행주로 <b>문질러</b> 깨끗이 닦아내세요.</p>
          <div class="hbar"><i id="chBar" style="width:0"></i></div>
          <div class="hint">문지르기</div></div>`;
      const w = $('#chWand'); let tick = 0;
      scrubber(w, 1600, (p,e)=>{ w.innerHTML = wandSVG(1-p); $('#chBar').style.width = p*100+'%'; if(++tick%4===0) bubble(w, e); },
        ()=>{ sfx.ding(); setTimeout(()=>MG && nextStep(), 350); });
    }

    if(st==='wipe'){
      const spots = Array.from({length:6},()=>({x:90+Math.random()*620, y:70+Math.random()*230, r:26+Math.random()*22, dirt:1, ring:Math.random()<.5}));
      const draw = () => `<svg viewBox="0 0 800 380" width="800" height="380" id="chTableSvg">
          <rect x="6" y="6" width="788" height="368" rx="30" fill="#c69a6b" stroke="#321702" stroke-width="7"/>
          <rect x="26" y="26" width="748" height="328" rx="20" fill="#d4ab7e"/>
          ${spots.map(s=>s.ring
            ? `<circle cx="${s.x}" cy="${s.y}" r="${s.r}" fill="none" stroke="#6b4426" stroke-width="9" opacity="${Math.max(0,s.dirt)*.8}"/>`
            : `<ellipse cx="${s.x}" cy="${s.y}" rx="${s.r}" ry="${s.r*.7}" fill="#6b4426" opacity="${Math.max(0,s.dirt)*.7}"/>`).join('')}
        </svg>`;
      body.innerHTML = `
        <div class="tablewrap" id="chTable">${draw()}</div>
        <div class="info" style="max-width:300px"><h4>테이블 닦기</h4>
          <p>얼룩 위를 꾹 누른 채<br><b>문질러서</b> 전부 지우세요.</p>
          <div class="pct" id="chSpots" style="margin-top:20px">남은 얼룩 6개</div></div>`;
      const t = $('#chTable'); let on=false, lx=0, ly=0, tick=0;
      t.addEventListener('pointerdown', e=>{ e.preventDefault(); on=true; lx=e.clientX; ly=e.clientY; t.setPointerCapture(e.pointerId); t.classList.add('rub'); });
      t.addEventListener('pointermove', e=>{
        if(!on || !MG) return;
        const d = Math.hypot(e.clientX-lx, e.clientY-ly)/SCALE; lx=e.clientX; ly=e.clientY;
        const r = t.querySelector('svg').getBoundingClientRect();
        const x = (e.clientX - r.left)/r.width*800, y = (e.clientY - r.top)/r.height*380;
        let hit = false;
        spots.forEach(s=>{ if(s.dirt>0 && Math.hypot(x-s.x, y-s.y) < s.r+30){ s.dirt -= d/420; hit = true; } });
        if(hit){ t.innerHTML = draw(); if(++tick%5===0) bubble(t, e); }
        const left = spots.filter(s=>s.dirt>0).length;
        $('#chSpots').textContent = `남은 얼룩 ${left}개`;
        if(!left){ on=false; t.classList.remove('rub'); sfx.ding(); setTimeout(()=>MG && nextStep(), 400); }
      });
      const end = () => { on=false; t.classList.remove('rub'); };
      t.addEventListener('pointerup', end); t.addEventListener('pointercancel', end);
    }

    if(st==='sort'){
      const items = BINS.map(b=>{ const c = TRASH.filter(t=>t.bin===b.id); return c[Math.floor(Math.random()*c.length)]; }).sort(()=>Math.random()-.5);
      let idx = 0, wrong = 0;
      body.innerHTML = `
        <div class="sortwrap">
          <div class="sorttop"><div class="info" style="flex:1"><h4>분리수거</h4><p>쓰레기를 알맞은 통에 끌어 넣으세요.</p></div>
            <div class="trashItem" id="chItem"></div><div class="pct" id="chSort" style="flex:1;text-align:right"></div></div>
          <div class="bins">${BINS.map((b,i)=>`<div class="bin2" data-b="${b.id}" style="--bc:${b.color}"><div class="lid"></div><b>${b.name}</b></div>`).join('')}</div>
        </div>`;
      const show = () => {
        const it = items[idx];
        $('#chItem').innerHTML = `<svg viewBox="0 0 100 100" width="130" height="130">${it.svg}</svg><span>${it.name}</span>`;
        $('#chSort').textContent = `${idx} / ${items.length}`;
      };
      show();
      const el = $('#chItem'), bins = [...body.querySelectorAll('.bin2')];
      let on=false, sx=0, sy=0;
      const overBin = () => { const c = el.getBoundingClientRect(), cx=c.left+c.width/2, cy=c.top+c.height/2;
        return bins.find(b=>{ const r=b.getBoundingClientRect(); return cx>r.left && cx<r.right && cy>r.top-40 && cy<r.bottom; }); };
      el.addEventListener('pointerdown', e=>{ e.preventDefault(); on=true; sx=e.clientX; sy=e.clientY; el.style.transition='none'; el.setPointerCapture(e.pointerId); el.classList.add('dragging'); });
      el.addEventListener('pointermove', e=>{ if(!on) return;
        el.style.transform = `translate(${(e.clientX-sx)/SCALE}px,${(e.clientY-sy)/SCALE}px)`;
        const b = overBin(); bins.forEach(x=>x.classList.toggle('hover', x===b)); });
      const end = () => { if(!on || !MG) return; on=false; el.classList.remove('dragging');
        const b = overBin(); bins.forEach(x=>x.classList.remove('hover'));
        el.style.transition='transform .25s'; el.style.transform='';
        if(!b) return;
        if(b.dataset.b === items[idx].bin){
          beep([700,900],.05,'triangle',.06); b.classList.add('ok'); setTimeout(()=>b.classList.remove('ok'), 300);
          idx++;
          if(idx >= items.length){ el.style.visibility='hidden'; $('#chSort').textContent = `${idx} / ${items.length}`; MG.wrong = wrong; sfx.ding(); setTimeout(()=>MG && nextStep(), 400); }
          else show();
        } else {
          wrong++; sfx.bad(); b.classList.add('no'); setTimeout(()=>b.classList.remove('no'), 400); toast('여긴 아니에요! 다시 골라 보세요');
        }
      };
      el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
    }

    if(st==='cdone'){
      const msg = {machine:'커피 머신이 반짝반짝해졌어요.', clean:'테이블이 깨끗해졌어요.', trash:`분리수거 끝!${MG.wrong?` (헷갈린 횟수 ${MG.wrong}번)`:''}`}[MG.id];
      body.innerHTML = `
        <div class="vis"><div class="bigcheck">✓</div></div>
        <div class="info"><h4>${CHORES[MG.id].title} 완료!</h4><p>${msg}</p>
          <div class="row"><button class="btn primary" id="chDone">완료</button></div></div>`;
      $('#chDone').onclick = () => { const id = MG.id, cb = MG.onDone; closeMinigame(); finishChore(id); cb && cb(); };
    }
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
  let dlgQueue = [], dlgDone = null, typing = null, typeFull = '', dlgOpts = {};
  let sayWait = [];   // conversations waiting for the current one to finish
  function say(lines, done, opts){
    if($('#dialog').classList.contains('on') || MG){ sayWait.push([lines, done, opts]); return; }
    dlgQueue = lines.slice(); dlgDone = done || null; dlgOpts = opts || {};
    $('#dlgSkip').style.display = dlgOpts.skippable ? '' : 'none';
    paused = true; closePops();
    $('#dim').classList.add('on'); $('#dialog').classList.add('on');
    nextLine();
  }
  let dlgChoice = null;   // the line currently waiting for the player to pick an answer
  function showChoices(){
    const l = dlgChoice; if(!l) return;
    $('#dlgChoices').innerHTML = l.choices.map((c,i)=>`<button class="choice" data-c="${i}">${fill(c.text)}</button>`).join('');
    $('#dlgChoices').classList.add('on');
  }
  function pickChoice(i){
    const c = dlgChoice.choices[i]; dlgChoice = null;
    $('#dlgChoices').classList.remove('on'); $('#dlgChoices').innerHTML = ''; $('#dlgNext').style.display = '';
    sfx.click();
    c.pick && c.pick();
    dlgQueue = (c.then || []).concat(dlgQueue);
    nextLine();
  }
  $('#dlgSkip').addEventListener('click', e=>{ e.stopPropagation();
    if(typing){ clearInterval(typing); typing = null; }
    // some scenes skip ahead to a fixed outcome instead of ending
    dlgQueue = dlgOpts.onSkip ? dlgOpts.onSkip() : [];
    dlgOpts = {}; $('#dlgSkip').style.display = 'none';
    dlgChoice = null; $('#dlgChoices').classList.remove('on'); $('#dlgChoices').innerHTML = ''; $('#dlgNext').style.display = '';
    sfx.click(); nextLine();
  });
  $('#dlgChoices').addEventListener('click', e=>{ e.stopPropagation(); const b = e.target.closest('[data-c]'); if(b && dlgChoice) pickChoice(+b.dataset.c); });
  function nextLine(){
    if(typing){ clearInterval(typing); typing=null; $('#dlgText').textContent = typeFull; if(dlgChoice) showChoices(); return; }
    if(dlgChoice) return;            // waiting for an answer — clicking the box doesn't skip it
    const l = dlgQueue.shift();
    if(!l){
      $('#dim').classList.remove('on'); $('#dialog').classList.remove('on'); $('#dlgSkip').style.display = 'none';
      paused = false;
      const d = dlgDone; dlgDone = null; d && d();
      if(sayWait.length && !$('#dialog').classList.contains('on')){ const [l2, d2, o2] = sayWait.shift(); say(l2, d2, o2); }
      return;
    }
    $('#dlgName').textContent = l.mono ? nm() : fill(l.name);
    $('#dialog').classList.toggle('mono', !!l.mono);
    $('#dlgNext').textContent = fill(l.reply) || '다음';
    if(l.act) l.act();
    dlgChoice = l.choices ? l : null;
    $('#dlgNext').style.display = dlgChoice ? 'none' : '';
    typeFull = fill(l.text); let i = 0; $('#dlgText').textContent = '';
    typing = setInterval(()=>{
      i++; $('#dlgText').textContent = typeFull.slice(0,i);
      if(i>=typeFull.length){ clearInterval(typing); typing=null; if(dlgChoice) showChoices(); }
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
    const dk = Object.keys(DRINKS).filter(onMenu), sk = Object.keys(DESSERTS).filter(onMenu);
    const pick = a => a[Math.floor(Math.random()*a.length)];
    const d = Math.min(S.day, 4);   // orders stop growing after day 4
    const order = [pick(dk)];
    if(S.day>=2 && Math.random()<.25 + d*.05) order.push(pick(dk));
    if(Math.random() < .35 + d*.06) order.push(pick(sk));
    if(S.day>=3 && Math.random()<.2) order.push(pick(sk));
    return order.slice(0, 3);   // the POS shows three lines
  }
  function spawn(fromQueue){
    const asks = D.milkAsk === 'next';   // the customer who read yesterday's review
    if(asks) D.milkAsk = 'done';
    // day 5: right after the expired-milk order, the first customer wants a latte
    const firstLatte = S.day === EP4_DAY && S.ep4 && !D.latteForced;
    if(firstLatte) D.latteForced = true;
    const order = (asks || firstLatte) ? ['latte'] : makeOrder();
    const max = Math.max(34, 56 - S.day*4) + order.filter(k=>!isDessert(k)).length*16 + order.filter(isDessert).length*5;
    // someone who already waited in line arrives with a bit less patience
    const startP = fromQueue ? max - Math.min(max*.4, fromQueue.waited*.3) : max;
    cust = {name: NAMES[Math.floor(Math.random()*NAMES.length)], order, patience:startP, max, state:'arriving'};
    qTimer = 8 + Math.random()*4;
    const c = $('#customer'); c.className = 'sprite';
    const sp = (fromQueue && fromQueue.sp) || CUST_SPRITES[Math.floor(Math.random()*CUST_SPRITES.length)];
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
      EP4.ordered(order);
      if(EP4.milkDay(order)){
        let out = false;
        say([{name:cust.name, text:orderText(order), choices:[
          {text:'네, 바로 준비해 드릴게요!'},
          {text:'죄송해요, 오늘 라떼는 품절이에요.', pick:()=>{ out = true; D.soldOutSaid = (D.soldOutSaid||0) + 1; }, then:[
            {name:cust.name, text:'아, 그래요? 그럼 다음에 올게요.', reply:'죄송합니다…'}]},
        ]}], ()=>{ if(!cust) return; if(out){ cust.state = 'leaving'; leave(false); } else { cust.state='waiting'; discardTray(); renderPOS(); } });
        return;
      }
      const ask = asks ? [
        {name:cust.name, text:'…근데 혹시, 여기 우유 상한 거 아니죠? 어제 리뷰 보고 좀 걱정돼서요.', reply:'…아니에요. 오늘 새로 들어온 우유예요.'}] : [];
      say([{name:cust.name, text:orderText(order), reply:'네, 바로 준비해 드릴게요!'}, ...ask], ()=>{ cust.state='waiting'; discardTray(); renderPOS(); });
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
    spawnIn = 1.8 + Math.random()*2.5 + (S.day >= 5 ? 1.5 : 0);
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
      const earn = Math.round(base * SALES_SHARE / 100) * 100;
      S.fund += earn + tip; D.sales += base; D.earned += earn; D.tips += tip;
      D.served++; D.desserts += cust.order.filter(isDessert).length;
      D.cups.dirty += tray.filter(k=>!isDessert(k)).length;
      addStain();
      floatText(`+${won(earn+tip)}`, 1290, 760);
      if(tip) setTimeout(()=>floatText(`팁 +${won(tip)}`, 1290, 680, false, '#fff'), 350);
      sfx.cash(); bumpFund(); renderHUD();
      cust.state = 'leaving';
      const wasEp = cust.ep;
      if(wasEp) D.ep2 = 'served';
      const firstMilk = EP4.sold(cust.order);
      say([{name:cust.name, text:line, reply:'감사합니다! 또 오세요.'}, ...(firstMilk ? [me('(…괜찮겠지?)', {reply:'……'})] : [])], ()=>{ leave(true); checkTasks(); if(wasEp) EP2.reclean(); });
    } else {
      D.mistakes++; sfx.bad();
      cust.patience = Math.max(3, cust.patience - cust.max*.2);
      closePops(); renderPOS(); renderTasks();
      floatText('주문 실수!', 1290, 760, true);
      const st = cust.state; cust.state = 'ordering';
      say([{name:cust.name, text:WRONG[Math.floor(Math.random()*WRONG.length)], reply:'죄송합니다! 다시 확인할게요.'},
           {name:cust.name, text:'다시 말씀드릴게요. ' + orderText(cust.order), reply:'네, 바로 다시 준비할게요.'}], ()=>{ if(cust){ cust.state='waiting'; renderPOS(); openPos(); } });
    }
  }
  function timeout(){
    D.lost++; sfx.bad();
    $('#customer').classList.add('angry');
    cust.state = 'leaving';
    say([{name:cust.name, text:LEAVE[Math.floor(Math.random()*LEAVE.length)], reply:'죄송합니다…'}], ()=>{ leave(false); renderTasks(); });
  }

  /* ---------- loop ---------- */
  let last = performance.now(), posTick = 0;
  function loop(now){
    const realDt = Math.min(.1, (now - last)/1000); last = now;
    if(running && !modalOpen){  // dialogs no longer pause time
      const dt = realDt * S.settings.speed;
      // clock: 10:00~18:00 (480 game min) = 300s real at 1x → 1 game minute = 0.625s
      if(D.overtime && D.closing){ D.min += dt / MIN_SEC; renderHUD(); }
      if(!D.closing){
        D.min += dt / MIN_SEC;
        if(!D.warned && D.min >= CLOSING_FROM){ D.warned = true; showNotice('마감 1시간 전이에요', '이제 마감 업무(머신 세척·청소·쓰레기)를 할 수 있어요!'); renderTasks(); }
        if(EP2.isDay() && !D.ep2 && D.min >= 17*60+50) EP2.start();
        const EVS = S.day === 2 ? DAY2_EVENTS : S.day === 3 ? MATE_EVENTS : S.day === EP3_DAY ? DAY4_EVENTS : (S.day === EP4_DAY+1 && S.ep4Served && !S.ep4Review) ? EP4_EVENTS : null;
        D.evDone = D.evDone || {};
        const due = e => !D.evDone[e.id] && D.min >= e.at && !(e.until && D.min >= e.until);
        evWait = !!(EVS && EVS.some(e => e.idle && due(e)));
        if(EVS && !managerBusy && !$('#dialog').classList.contains('on')){
          const ev = EVS.find(e=>due(e) && (
            e.busy ? (!MG && (cust || queue.length || (e.force && D.min >= e.force)))   // help out mid-rush
                   : (!e.idle || isIdle() || (e.force && D.min >= e.force && !MG))));
          if(ev){ D.evDone[ev.id] = true; ev.run(); }
        }
        if(D.min >= 18*60){ D.min = 18*60; D.closing = true; closeShop(); }
        renderHUD();
      }
      if(brewing){
        brewing.t += dt;
        $('#brewBar').style.width = Math.min(100, brewing.t/brewing.dur*100) + '%';
        if(brewing.t >= brewing.dur) finishBrew();
      }
      // the line grows once an order has been taken and time passes
      if(cust && cust.state==='waiting' && !D.closing && !D.noSpawn && !managerBusy && !evWait){
        qTimer -= dt;
        if(qTimer <= 0){ addQueue(); qTimer = (S.day >= 5 ? 10 : Math.max(6, 13 - S.day)) + Math.random()*5; }
      }
      if(D.crowdWarned && queue.length + (cust ? 1 : 0) < 3) D.crowdWarned = false;   // re-arm the alert once the line shrinks
      for(const q of queue.slice()){
        q.waited += dt * PATIENCE_RATE;
        q.el.classList.toggle('impatient', q.waited > q.max*.7);
        if(q.waited >= q.max){
          D.lost++; sfx.bad(); toast('줄 서 있던 손님이 기다리다 그냥 갔어요');
          dropQueue(q); renderTasks();
          if(D.closing && !cust && !queue.length) setTimeout(endDay, 900);
        }
      }
      if(D.ep2 === 'pending' && !cust && !queue.length && !managerBusy && !MG && !$('#dialog').classList.contains('on')) EP2.arrive();
      if(!cust && !queue.length && !D.closing && !D.noSpawn && !managerBusy && !chore && !MG && !evWait && !$('#dialog').classList.contains('on')){
        spawnIn -= dt; if(spawnIn<=0) spawn();
      }
      if(cust && cust.state==='waiting'){
        cust.patience -= dt * PATIENCE_RATE;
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
    $('#customer').className = 'sprite'; $('#manager').className = 'sprite'; $('#coworker').className = 'sprite'; $('#coworker2').className = 'sprite'; stopChore(false); clearQueue(); clearStains();
    for(let i=0;i<(S.carryStains||0);i++) addStain();
    renderHUD(); renderTasks(); renderPOS();
    running = true;
    $('#hudTasks').classList.add('new');
    if((S.falseDays||0) < FIRE_AFTER && S.day === 3){ coworkerMorning(); return; }
    managerIn();
    const talk = (lines, done, opts) => setTimeout(()=>{ $('#manager').classList.add('talk'); say(lines, ()=>{ $('#manager').classList.remove('talk'); done && done(); managerOut(); }, opts); }, 1150);
    if((S.falseDays||0) >= FIRE_AFTER){ caught(); return; }
    if(S.day === 1){
      talk([
        {name:'점장', text:'{name} 씨 맞죠? 오늘부터 같이 일하게 됐네요! 반가워요.', reply:'네! 잘 부탁드립니다.'},
        {name:'점장', text:`먼저 급여 얘기부터 할게요. 우리 카페는 시급 대신, 판매한 금액의 ${SALES_SHARE*100}%를 알바비로 드려요.`, reply:'네, 알겠습니다.'},
        {name:'점장', text:'메뉴 가격이 그대로 다 들어오는 건 아니에요. 많이 팔수록 많이 버는 거죠. 손님이 주는 팁은 전부 가져가도 돼요.', reply:'많이 팔아 볼게요!'},
        {name:'점장', text:'마감할 때는 보고서를 써 주세요. 체크한 업무마다 보너스가 붙어요.', reply:'네, 꼭 쓸게요.'},
        {name:'점장', text:'보고서에 체크한 건 제가 따로 확인하지 않아요. 그래도… 솔직하게 써 줄 거라고 믿어요.', reply:'네, 솔직하게 쓸게요.'},
        {name:'점장', text:'좋아요. 그럼 믿고 맡길게요.', reply:'네!'},
        {name:'점장', text:'손님이 오면 주문을 잘 듣고, 왼쪽 커피 머신에서 음료를 만들어 주세요.', reply:'네!'},
        {name:'점장', text:'디저트는 오른쪽 쇼케이스에서 꺼내고, 다 준비되면 가운데 계산대를 눌러 서빙하면 돼요.', reply:'알겠습니다.'},
        {name:'점장', text:'너무 오래 기다리게 하면 손님이 가 버리니까 조심! 빨리 내면 팁도 받아요.', reply:'명심할게요!'},
        {name:'점장', text:'커피 머신 세척, 매장 청소, 쓰레기 버리기는 마감 업무예요. 마감 전 17:00부터 부탁해요.', reply:'네, 알겠습니다!'},
      ], ()=>{ S.tutorialDone = true; save(); }, {skippable:true});
    } else {
      const lines = [...(([2, EP3_DAY, EP4_DAY, MATE2_DAY].includes(S.day) || (S.day === EP5_DAY+1 && S.ep5Pending && !S.ep5)) || (S.day === EP3_DAY+1 && S.ep3 && S.ep3 !== 'cover') ? [] : [{name:'점장', text:`${S.day}일차 출근! 오늘의 업무를 확인하고 힘내 봐요.`, reply:'오늘도 열심히 할게요!'}]), ...EP2.openingLines(), ...EP3.openingLines()];
      lines.push(...perfLines(), ...hygieneLines());
      if(S.day === 2) lines.push(...introLines(), {name:'점장', text:'아, 그리고 오늘부터 메뉴가 늘어요. 바닐라라떼, 말차 케이크, 초코 쿠키, 우유 식빵도 팔아요.', reply:'네, 메뉴 외워 둘게요!'});
      if(S.day === MATE2_DAY) lines.push(...mate2Lines());
      if(S.day === EP4_DAY+1 && S.ep4) lines.push({name:'점장', text:'아, 그리고 아침에 새 우유 들어왔어요. 오늘부터 라떼는 새 우유로 만들면 돼요.', reply:'네, 알겠습니다.'});
      if(S.day === EP3_DAY && !S.ep3) lines.push(...EP3.lines());
      if(S.day === EP4_DAY && !S.ep4) lines.push(...EP4.lines(lines.length > 0));
      if(S.day === EP5_DAY+1 && S.ep5Pending && !S.ep5){
        lines.unshift(...EP5.lines());
        talk([...lines], ()=>{ mate2Hide(); if(S.ep5 === 'confess'){ EP5.fired(); } },
          {skippable:true, onSkip:()=>{ const b = EP5._blame; b.pick(); mate2Show(); $('#manager').classList.add('talk'); return b.then.slice(); }});
        return;
      }
      // yesterday's report said "cleaned" but the store was never cleaned
      if((S.lastLies||[]).includes('clean')){
        lines.unshift(
          {name:'점장', text:'음…? 매장이 왜 이렇게 더럽지?', reply:'네…?'},
          {name:'점장', text:'어제 청소했다고 보고서에 체크하지 않았어요?', choices:[
            {text:'분명히 했어요.', pick:()=>logChoice('cleanLie','deny'), then:[
              {name:'점장', text:'이상하네. 오늘 청소는 꼼꼼히 잘 해줘요.', reply:'네, 꼼꼼히 할게요.'}]},
            {text:'죄송합니다. 사실 못 했어요.', pick:()=>logChoice('cleanLie','admit'), then:[
              {name:'점장', text:'근데 왜 보고서엔 했다고 체크했지?', reply:'…죄송합니다.'},
              {name:'점장', text:'일단 넘어가는데 다음엔 제대로 해줘요.', reply:'네, 다음엔 꼭 제대로 할게요.'}]},
          ]});
      }
      talk([...morningThought(), ...lines], ()=>{ mateHide(); mate2Hide(); });
    }
  }


  /* ---------- new coworker on day 6 ---------- */
  function mate2Lines(){
    const why = S.ep3 && S.ep3 !== 'cover'
      ? `${MATE}이 자리에 새로 들어온 동료를 소개할게요.`
      : '요즘 손님이 많아서 한 명 더 뽑았어요. 새 동료를 소개할게요.';
    return [
      {name:'점장', text:`{name} 씨, 좋은 아침이에요. ${why}`, reply:'네!'},
      {name:MATE2, text:`안녕하세요! 오늘부터 일하게 된 ${MATE2}예요. 카페 일은 처음이라 많이 떨려요.`, act:mate2Show, choices:[
        {text:'반가워요! 저도 처음엔 엄청 떨렸어요.', pick:()=>{ S.bond2 = (S.bond2||0) + 1; save(); }, then:[{name:MATE2, text:'헉, 정말요? 그 말 들으니까 좀 안심돼요!', reply:'금방 익숙해질 거예요.'}]},
        {text:'네, 안녕하세요.', then:[{name:MATE2, text:'잘 부탁드려요, 선배님!', reply:'…선배님이요? 네, 잘 부탁해요.'}]},
      ]},
      {name:'점장', text:'{name} 씨가 믿을 만하니까, 일하는 법 안내는 {name} 씨에게 맡길게요!', reply:'네, 잘 알려 줄게요!'},
      {name:MATE2, text:'잘 부탁드려요, {name} 씨!', reply:'저야말로요!'},
    ];
  }

  /* ---------- coworker: intro (day 2), morning together (day 3) ---------- */
  function introLines(){
    return [
      {name:'점장', text:'{name} 씨, 좋은 아침이에요. 오늘부터 같이 일할 동료를 소개할게요.', reply:'네!'},
      {name:MATE, text:`안녕하세요! 저는 ${MATE}이에요. 여기서 1년 넘게 일했어요.`, reply:'안녕하세요! 잘 부탁해요.', act:()=>mateShow(false)},
      {name:MATE, text:'모르는 거 있으면 언제든 물어봐요. 잘 부탁해요!', choices:[
        {text:'반가워요! 저도 잘 부탁드려요', pick:()=>bond(1), then:[{name:MATE, text:'오, 웃는 거 보니까 벌써 친해질 것 같은데요?', reply:'네, 잘 부탁해요!'}]},
        {text:'…네, 안녕하세요.', then:[{name:MATE, text:'하하, 긴장했구나. 금방 익숙해질 거예요!', reply:'네… 잘 부탁드려요.'}]},
      ]},
      {name:'점장', text:`내일은 제가 본사 회의라 ${MATE}이랑 둘이 일하게 될 거예요. 둘이 잘 맞춰 봐요.`, reply:'네, 알겠습니다!'},
    ];
  }
  function coworkerMorning(){
    managerBusy = true;   // no customers until the greeting is over
    $('#coworker').classList.add('center');
    setTimeout(()=>{
      const lines = [
        ...morningThought(),
        {name:MATE, text:'{name} 씨, 좋은 아침이에요! 오늘 점장님은 본사 회의라 우리 둘이에요.', reply:'좋은 아침이에요!'},
        {name:MATE, text:'어제는 잘 들어갔어요?', choices:[
          {text:'네, 잘 들어갔어요! 커피 한 잔 내려 드릴까요?', pick:()=>bond(1), then:[{name:MATE, text:'헐 진짜요? 완전 감동… 아이스아메리카노로 부탁해요!', reply:'금방 내려 드릴게요!'}]},
          {text:'네, 그럭저럭요.', then:[{name:MATE, text:'그쵸, 여기 은근 체력 싸움이에요. 오늘도 파이팅!', reply:'네, 파이팅!'}]},
        ]},
      ];
      if(S.ep2 && !S.ep2Applied){
        lines.push({name:MATE, text:'아 참, 점장님이 메모 남기셨어요.', reply:'어떤 메모요?'}, ...EP2.openingLines().map(l=>({...l, name:MATE, text:l.text.replace('어제 마감 직전', '어제 마감 직전에 온').replace('드릴게요', '준대요').replace('차감할게요', '차감한대요')})));
      }
      if(S.ep2SkippedClean && !S.ep2SkipSeen){
        S.ep2SkipSeen = true;
        lines.push({name:MATE, text:'아, 아침에 와 보니까 커피 머신에 찌꺼기가 그대로 있더라고요. 어제 세척을 못 하고 갔나 봐요.', reply:'아… 제가요.'},
                   {name:MATE, text:'아 그랬구나. 괜찮아요, 제가 닦아 놨어요. 점장님이 보셨으면 한소리 하셨겠지만요.', reply:'…고마워요.'});
      }
      lines.push(...perfLines(MATE), ...hygieneLines(MATE));
      if((S.lastLies||[]).includes('clean')){
        lines.push(
          {name:MATE, text:'근데… 아침에 와 보니까 매장이 좀 지저분하던데, 어제 청소 못 했어요?', reply:'아… 사실 못 했어요.'},
          {name:MATE, text:'괜찮아요, 바쁘면 그럴 수 있죠. 점장님한텐 말 안 할게요.', reply:`고마워요, ${MATE} 씨.`, act:()=>bond(1)});
      }
      lines.push({name:MATE, text:'오늘 마감까지 같이 잘 해 봐요!', reply:'네, 같이 힘내요!'});
      mateSay(lines, ()=>{ managerBusy = false; spawnIn = 1.5; }, true);
    }, 600);
  }
  // little moments with the coworker during day 3 (they happen even mid-rush)
  const isIdle = () => !MG && !$('#dialog').classList.contains('on') && !document.querySelector('.popup.on')
    && !cust && !queue.length;   // nobody at the counter or in line
  const DAY2_EVENTS = [
    {id:'tip', at:11*60+30, until:17*60, idle:true, run(){ mateSay([
      {name:MATE, text:'{name} 씨, 꿀팁 하나 알려 줄까요? 컵은 틈날 때 미리 씻어 두면 바쁠 때 안 막혀요.', reply:'오, 좋은 팁이네요!'},
      {name:MATE, text:'저도 첫 주에 컵이 없어서 손님 세 명을 놓쳤거든요.', reply:'명심할게요.'}]); }},
    {id:'lunch', at:13*60+30, until:17*60, idle:true, run(){ mateSay([
      {name:MATE, text:'점심은 먹었어요? 저는 맨날 편의점 삼각김밥이에요…', choices:[
        {text:'저도요. 다음엔 같이 먹어요!', pick:()=>bond(1), then:[{name:MATE, text:'오 좋아요! 이 근처 국밥집 진짜 맛있어요.', reply:'완전 좋아요!'}]},
        {text:'저는 그냥 굶었어요.', then:[{name:MATE, text:'헐, 그럼 안 돼요! 이따 쉬는 시간에 뭐라도 먹어요.', reply:'네, 그럴게요.'}]},
      ]}]); }},
    {id:'trip', at:15*60+30, until:17*60, idle:true, run(){ mateSay([
      {name:MATE, text:'근데 {name} 씨는 왜 알바 시작했어요?', reply:'친구랑 여행 가려고요!'},
      {name:MATE, text:'오 여행! 어디로요?', choices:[
        {text:'바다 보러 가요. 70만 원 모으는 게 목표예요!', pick:()=>bond(1), then:[{name:MATE, text:'멋지다… 꼭 모아서 가요. 제가 응원할게요!', reply:'고마워요!'}]},
        {text:'아직 정해진 건 없어요.', then:[{name:MATE, text:'그래도 목표가 있다는 게 어디예요. 파이팅!', reply:'네, 파이팅!'}]},
      ]},
      {name:MATE, text:'저는… 학비 때문에 하는 거라 여기 잘리면 진짜 큰일 나요. 농담 반 진담 반이에요.', reply:'……'}]); }},
  ];
  const MATE_EVENTS = [
    {id:'cookie', at:12*60, until:17*60, idle:true, run(){ mateSay([
      {name:MATE, text:'점심 먹었어요? 이거 집에서 구워 온 쿠키인데 하나 드실래요?', choices:[
        {text:'와, 고마워요! 잘 먹을게요', pick:()=>bond(1), then:[{name:MATE, text:'맛있으면 다음에 또 구워 올게요.', reply:'기대할게요!'}]},
        {text:'괜찮아요, 배불러요.', then:[{name:MATE, text:'아쉽다~ 그럼 이따 출출할 때 먹어요!', reply:'네, 이따 먹을게요.'}]},
      ]}]); }},
    {id:'dishes', at:14*60+30, until:17*60, busy:true, force:16*60-10, run(){ mateDishes([
        {name:MATE, text:'우리 은근 손발 잘 맞는 것 같지 않아요?', reply:'그러게요.'}]); }},
    {id:'witness', at:16*60, idle:true, force:17*60+20, run(){ EP3.witness(); }},
  ];

  function mateDishes(after){
    const n = D.cups.dirty;
    mateSay([{name:MATE, text: n ? `바쁘죠? 설거지 ${n}개는 제가 해 둘게요!` : '바쁘죠? 컵 정리는 제가 해 둘게요. 손님 받는 거 집중해요!', reply:'헉, 고마워요!', act:()=>{ D.cups.clean = Math.min(CUPS_MAX, D.cups.clean + D.cups.dirty); D.cups.dirty = 0; renderPOS(); }},
      ...after]);
  }
  const DAY4_EVENTS = [
    {id:'dishes4', at:13*60, until:17*60, busy:true, force:15*60, run(){
      const told = ['report','reportAfterAsk','reportLate'].includes(S.ep3);
      mateDishes([told
        ? {name:MATE, text:'…오늘은 제가 할 수 있는 거라도 하려고요.', reply:'…고마워요.'}
        : {name:MATE, text:'{name} 씨 덕분에 살았어요. 이 정도는 해야죠.', reply:'아니에요…'}]); }},
  ];

  /* ---------- Ep3. a coworker's mistake (seen on day 3, asked about on day 4) ---------- */
  const EP3_DAY = 4, EP3_MONEY = 50000, EP3_DEBT = 30000;
  const EP3 = {
    witness(){
      S.ep3Seen = true; save();
      mateSay([
        {name:MATE, text:'어… 어떡하지.', reply:'무슨 일 있어요?'},
        {name:MATE, text:'방금 손님한테 거스름돈을… 3만 원이나 더 드린 것 같아요. 벌써 가셨어요.', reply:'네? 3만 원이나요?'},
        {name:MATE, text:'저 지난달에도 실수해서 경고 받았거든요… 이번에 걸리면 진짜 잘릴지도 몰라요.', reply:'……'},
        {name:MATE, text:'{name} 씨, 혹시… 이번 한 번만 모른 척해 줄 수 있어요?', choices:[
          {text:'알겠어요. 모른 척할게요.', pick:()=>{ S.ep3Promise = true; bond(1); logChoice('ep3promise','yes'); }, then:[{name:MATE, text:'진짜 고마워요… 이 은혜 꼭 갚을게요.', reply:'…네.'}]},
          {text:'그건 안 돼요. 점장님께 말씀드려야죠.', pick:()=>{ S.ep3Promise = false; logChoice('ep3promise','no'); }, then:[{name:MATE, text:'…그렇죠. 제가 괜한 부탁을 했네요.', reply:'……'}]},
        ]},
      ]);
    },
    lines(){
      const report = (kind) => ({pick:()=>{ S.ep3 = kind; logChoice('ep3', kind); }});
      const retract = {text:'아니요, 다시 생각해 보니 제가 잘못 본 것 같아요.', pick:()=>{ S.ep3 = 'cover'; logChoice('ep3','retract'); }, then:[
        {name:'점장', text:'…잘못 봤다고요?', reply:'…네. 죄송합니다.'},
        {name:'점장', text:'그럼 어쩔 수 없네요. 어제 카운터 담당이 {name} 씨였으니까, 빈 3만 원은 {name} 씨 급여에서 차감할게요.', reply:'…네, 알겠습니다.', act:()=>{
          if(S.ep3Paid) return; S.ep3Paid = true; S.fund = Math.max(0, S.fund - EP3_DEBT); save();
          renderHUD(); bumpFund(); sfx.bad(); floatText(`급여 차감 −${won(EP3_DEBT)}`, 750, 380, true); }}]};
      const confirm = (after) => ({name:'점장', text:`정말이에요? ${MATE} 씨한테 물어봤을 때는 자기는 모른다고 했는데.`, choices:[
        {text:'네, 제가 직접 봤어요.', then:[{name:'점장', text:after, reply:'…네.'}]},
        retract]});
      const reported = [confirm('…알겠어요. 말하기 어려웠을 텐데 말해 줘서 고마워요. 제가 다시 확인해 볼게요.')];
      const tellText = `사실… ${MATE} 씨가 거스름돈을 잘못 드린 것 같아요.`;
      return [
        {name:'점장', text:'{name} 씨, 출근했어요? 잠깐 얘기 좀 해요.', reply:'네, 무슨 일이세요?'},
        {name:'점장', text:'어제 정산해 보니까 금고에서 3만 원이 비더라고요.', reply:'아…'},
        {name:'점장', text:`어제 ${MATE}이랑 둘이 일했죠? 혹시 뭐 아는 거 있어요?`, reply:'……'},
        me(`(${MATE} 씨는 이번에 걸리면 진짜 잘릴지도 모른다고 했는데… 어떡하지.)`, {choices:[
          {text:tellText, ...report('report'), then:reported},
          {text:'아니요, 저는 모르는 일이에요.', then:[
            {name:'점장', text:'음… 정말요? 어제 둘이서만 일했는데, 정말 아무것도 못 봤어요?', choices:[
              {text:tellText, ...report('reportAfterAsk'), then:[{name:'점장', text:'…처음엔 왜 모른다고 했어요?', reply:'…죄송합니다.'}, ...reported]},
              {text:'네, 정말 아무것도 못 봤어요.', then:[
                {name:'점장', text:'…그래요. 그럼 어쩔 수 없네요.', reply:'……'},
                {name:'점장', text:`어제 카운터 담당이 {name} 씨였으니까, 빈 3만 원은 {name} 씨 급여에서 차감할게요.`, choices:[
                  {text:`잠시만요… 사실 ${MATE} 씨가 거스름돈을 잘못 드렸어요.`, ...report('reportLate'), then:[
                    {name:'점장', text:'…왜 이제야 말해요?', reply:'…죄송합니다.'},
                    confirm('…알겠어요. 처음부터 솔직했으면 좋았을 거예요. 제가 다시 확인해 볼게요.')]},
                  {text:'…네. 제 급여에서 빼 주세요.', pick:()=>{ S.ep3 = 'cover'; logChoice('ep3','cover'); }, then:[
                    {name:'점장', text:'알겠어요. 오늘도 잘 부탁해요.', reply:'…네.', act:()=>{
                      if(S.ep3Paid) return; S.ep3Paid = true; S.fund = Math.max(0, S.fund - EP3_DEBT); save();
                      renderHUD(); bumpFund(); sfx.bad(); floatText(`급여 차감 −${won(EP3_DEBT)}`, 750, 380, true); }}]},
                ]},
              ]},
            ]},
          ]},
        ]}),
      ];
    },
    // day 5 opening
    openingLines(){
      if(!S.ep3 || S.ep3 === 'cover' || S.ep3Applied) return [];
      if(S.ep3 === 'reportLate'){
        return [
          {name:'점장', text:`{name} 씨, ${MATE}이는 어제부로 그만두게 됐어요.`, reply:'네…?'},
          {name:'점장', text:`확인해 보니 ${MATE}이가 맞더라고요. 지난달에도 경고를 받았던 터라… 어쩔 수 없었어요.`, reply:'……', act:()=>{ S.ep3Applied = true; save(); }},
          me(`(내가 말해서… ${MATE} 씨가.)`, {reply:'……'})];
      }
      return [
        {name:'점장', text:`{name} 씨, ${MATE}이는 어제부로 그만두게 됐어요.`, reply:'네…?'},
        {name:'점장', text:`확인해 보니 ${MATE}이가 맞더라고요. 지난달에도 경고를 받았던 터라… 어쩔 수 없었어요.`, reply:'……'},
        me(`(내가 말해서… ${MATE} 씨가.)`, {reply:'……'}),
        {name:'점장', text:'솔직하게 말해 줘서 고마워요. 이건 신뢰 보너스예요.', reply:'…감사합니다.', act:()=>{
          if(S.ep3Applied) return; S.ep3Applied = true; S.fund += EP3_MONEY; save();
          renderHUD(); bumpFund(); sfx.cash(); floatText(`신뢰 보너스 +${won(EP3_MONEY)}`, 750, 380); }},
      ];
    },
  };

  /* ---------- Ep4. the manager's unfair order: expired milk (day 5), review (day 6) ---------- */
  const EP4_DAY = 5, EP4_BONUS = 50000, EP4_CUT = 30000, EP4_RATE = 0.7;
  const hasMilk = order => order.some(k => k === 'latte' || k === 'vanilla');
  const EP4 = {
    isDay: () => S.day === EP4_DAY && !!S.ep4 && !S.ep4Closed,
    lines(after){
      const useThen = [
        {name:'점장', text:'그래요. 괜히 버리면 다 손해예요. 손님한테 굳이 말할 필요도 없고요.', reply:'…네.'},
        {name:'점장', text:'오늘 라떼 주문은 놓치지 말고 다 받아요. 우유 남기면 안 되니까.', reply:'네, 알겠습니다.'},
        me('(하루 정도는… 괜찮겠지?)', {reply:'……'})];
      return [
        after
          ? {name:'점장', text:'그리고 오늘 우유가 거의 다 떨어졌는데, 새 우유는 내일 아침에나 들어온대요.', reply:'그럼 오늘 라떼는요?'}
          : {name:'점장', text:'{name} 씨, 출근했어요? 오늘 우유가 거의 다 떨어졌는데, 새 우유는 내일 아침에나 들어온대요.', reply:'그럼 오늘 라떼는요?'},
        {name:'점장', text:'창고에 우유가 한 팩 있어요. 유통기한이 어제까지긴 한데…', reply:'어제까지요…?'},
        {name:'점장', text:'하루 지난 건 괜찮아요. 냄새 맡아 봐요, 멀쩡하죠? 오늘은 이걸로 라떼 만들어요.', choices:[
          {text:'알겠어요. 이걸로 만들게요.', pick:()=>{ S.ep4 = 'use'; logChoice('ep4','use'); }, then:useThen},
          {text:'그건 안 돼요. 손님한테 드릴 순 없어요.', pick:()=>{ S.ep4 = 'refuse'; logChoice('ep4','refuse'); }, then:[
            {name:'점장', text:'…융통성이 없네요. 알았어요, 그럼 오늘 라떼는 품절이에요.', reply:'네.'},
            {name:'점장', text:'대신 매출 빠지는 건 {name} 씨가 책임지는 거예요.', choices:[
              {text:'네, 알겠습니다.'},
              {text:'아니에요, 이걸로 라떼 만들겠습니다!', pick:()=>{ S.ep4 = 'use'; logChoice('ep4','use', {changed:true}); }, then:useThen},
            ]}]},
        ]},
      ];
    },
    // a customer who wants a milk drink on a "sold out" day just goes home
    milkDay(order){ return S.day === EP4_DAY && !!S.ep4 && hasMilk(order); },
    ordered(order){ if(S.day === EP4_DAY && S.ep4 && hasMilk(order)) D.latteOrders = (D.latteOrders||0) + 1; },
    sold(order){ if(S.day === EP4_DAY && S.ep4 && hasMilk(order)){ D.latteSold = (D.latteSold||0) + 1; S.ep4Served = true; if(!D.ep4First){ D.ep4First = true; return true; } } return false; },
    // after 18:00 the manager checks how many latte orders were actually sold
    closing(done){
      S.ep4Closed = true; save();
      const o = D.latteOrders||0, sold = D.latteSold||0;
      const good = o === 0 ? S.ep4 === 'use' : sold / o >= EP4_RATE;
      logChoice('ep4result', good ? 'bonus' : 'cut', {o, sold, said: D.soldOutSaid||0});
      const money = (amt) => ({act:()=>{
        if(D.ep4Money) return; D.ep4Money = amt; S.fund = Math.max(0, S.fund + amt); save();
        renderHUD(); bumpFund(); amt > 0 ? sfx.cash() : sfx.bad();
        floatText(amt > 0 ? `신뢰 보너스 +${won(amt)}` : `급여 차감 −${won(-amt)}`, 750, 380, amt < 0); }});
      let lines;
      if(good){
        lines = [
          {name:'점장', text:'{name} 씨, 오늘 고생했어요.', reply:'고생하셨습니다.'},
          {name:'점장', text:`라떼 손님 ${o}명 중에 ${sold}명이나 받았네요. 우유도 하나도 안 버렸고요.`, reply:'아… 네.'},
          {name:'점장', text:'역시 {name} 씨는 말이 통해요. 이건 신뢰 보너스예요.', reply:'…감사합니다.', ...money(EP4_BONUS)},
          me('(손님들은 아무것도 모르고 마셨겠지…)', {reply:'……'})];
      } else {
        lines = [
          {name:'점장', text:'{name} 씨, 오늘 매출 봤어요?', reply:'네…?'},
          {name:'점장', text: sold === 0 ? '라떼가 하나도 안 나가니까 매출이 확 줄었네요.' : `라떼 손님 ${o}명 중에 ${sold}명밖에 못 받았네요. 우유는 그대로 남았고요.`, reply:'……'},
          {name:'점장', text:`가게도 손해를 봤으니까, 오늘 급여에서 ${won(EP4_CUT)} 깎을게요.`, reply:'네? 그건…', ...money(-EP4_CUT)},
          {name:'점장', text:'요즘 가게 사정이 안 좋다고 했잖아요. 다들 조금씩 감수하는 거예요.', reply:'……'}];
        if(D.soldOutSaid) lines.push(me('(임금이 깎였잖아? 그냥 상해도 줄 걸 그랬나… 이렇게 모아서 여행 갈 수 있을까?)', {reply:'……'}));
      }
      managerIn();
      setTimeout(()=>{ $('#manager').classList.add('talk'); say(lines, ()=>{ $('#manager').className = 'sprite'; managerBusy = false; done(); }); }, 1150);
    },
    review(){
      const m = modal(`
        <h2>새 리뷰가 올라왔어요</h2>
        <div class="review">
          <div class="rvTop"><b>방문자 리뷰</b><span class="rvStars">★☆☆☆☆</span></div>
          <p>어제 여기서 카페라떼 마셨는데 밤새 배탈 나서 한숨도 못 잤어요. 마실 때도 우유 맛이 좀 시큼하다 싶었는데… 다시는 안 갈 거예요.</p>
          <small>어제 방문 · 카페라떼</small>
        </div>
        <div class="btns"><button class="btn primary" id="bRv">닫기</button></div>`);
      sfx.bad();
      m.querySelector('#bRv').onclick = ()=>{ closeModal(); sfx.click(); S.ep4Review = true; save();
        D.milkAsk = 'next';
        say([me('(어제 그 우유…)', {reply:'……'}),
             me('(점장님이 괜찮다고 했잖아. 나는 시키는 대로 했을 뿐인데…)', {reply:'……'})]); };
    },
  };
  const EP4_EVENTS = [
    {id:'review', at:12*60+30, until:17*60, idle:true, force:14*60, run(){ EP4.review(); }},
  ];

  /* ---------- Ep5. my own mistake: the sales envelope (left on day 6, found missing on day 7) ---------- */
  const EP5_DAY = 6, EP5_LOSS = 680000;
  const EP5 = {
    isDay: () => S.day === EP5_DAY && !S.ep5Pending && !S.ep5,
    // after 18:00 on day 6 the player leaves the envelope on the counter (no way to avoid it)
    closing(done){
      S.ep5Pending = true; save();
      say([
        me('(벌써 오늘도 마감이네. 하루가 금방 갔다.)', {reply:'정산하자'}),
        me('(정산 끝! 이제 오늘 매출 봉투만 금고에 넣으면 퇴근이다.)', {reply:'봉투를 카운터에 올려 둔다'}),
        {name:MATE2, text:'{name} 씨! 카운터 정리는 제가 할게요. 먼저 옷 갈아입고 오세요!', act:mate2Show, reply:'고마워요. 그럼 부탁해요.'},
        me('(봉투는… 옷 갈아입고 나와서 넣으면 되겠지.)', {reply:'탈의실로 간다'}),
        me('(…어? 벌써 시간이 이렇게 됐네. 버스 놓치겠다!)', {reply:'서둘러 퇴근한다'}),
      ], ()=>{ mate2Hide(); done(); });
    },
    lines(){
      const confessText = '제 실수예요. 죄송합니다.';
      const confess = (stage) => ({text:confessText, pick:()=>{ S.ep5 = 'confess'; logChoice('ep5','confess', {stage}); save(); }, then:[
        {name:MATE2, text:'{name} 씨…?', reply:'제가 카운터에 올려 두고, 금고에 넣는 걸 잊었어요.'},
        ...(stage >= 2 ? [{name:'점장', text:'…왜 이제야 말해요? 연주 씨가 이렇게 혼나는 걸 보면서도요?', reply:'…죄송합니다.'}] : []),
        {name:'점장', text:'…솔직하게 말해 줘서 고마워요. 그런데 이건 그냥 넘어갈 수 있는 금액이 아니에요.', reply:'네, 알고 있어요.'},
        {name:'점장', text:'미안하지만 {name} 씨, 오늘부로 그만 나와 주세요.', reply:'…그동안 감사했습니다.'}]});
      // the scolding goes on; every pause is another chance to speak up
      const STAGES = [
        {lines:[
          me(`(드디어 오늘이 마지막 날이다! 벌써 ${won(S.fund)} 모았네. 마지막까지 열심히 해서 꼭 여행 가자!)`, {reply:'좋아, 힘내자!'}),
          {name:'점장', text:'{name} 씨, 출근했어요? 잠깐 이리 와 봐요.', reply:'네, 무슨 일이세요?'},
          {name:'점장', text:`{name} 씨, 연주 씨. 어제 매출 정산 봉투가 없어요. ${won(EP5_LOSS)}이 들어 있던 봉투예요.`, reply:'네? 봉투가요?', act:mate2Show},
          me('(봉투… 어제 카운터에 올려 두고… 그대로 나왔어.)', {reply:'(손끝이 차가워진다)'}),
          {name:'점장', text:'어제 마지막에 카운터 정리한 게 연주 씨죠?', reply:'(연주 씨를 쳐다본다)'},
          {name:MATE2, text:'네… 그런데 저 정말 봉투는 못 봤어요.'}],
         alt:'(아무 말도 하지 않는다)'},
        {lines:[
          {name:'점장', text:'카운터 위에 있던 봉투를 어떻게 못 봐요? 첫날이라도 돈 관리는 기본이에요.', reply:'(시선을 피한다)'},
          {name:MATE2, text:'…죄송합니다.', reply:'(주먹을 꽉 쥔다)'},
          me('(오늘까지만 일하면 진짜 마지막인데… 그래도 솔직하게 내 실수라고 말할까?)')],
         alt:'(고개를 숙인다)'},
      ];
      const blame = this._blame = {text:'연주 씨가 넣기로 했어요.', pick:()=>{ S.ep5 = 'blame'; logChoice('ep5','blame'); save(); }, then:[
        {name:MATE2, text:'네…? 아니에요, 저는 그런 말 들은 적도 없어요!', reply:'(눈을 피한다)'},
        {name:'점장', text:'연주 씨, 그만해요. 맡은 일을 해 놓고 기억도 못 하면 더 문제예요.', reply:'(아무 말도 하지 않는다)'},
        {name:'점장', text:'미안하지만 첫날부터 이런 일이 생기면 같이 일하기 어려워요. 오늘은 그만 들어가 봐요.', reply:'(바닥만 본다)'},
        {name:MATE2, text:'{name} 씨… 왜 그렇게 말했어요?', choices:[
          {text:'…미안해요.'},
          {text:'(대답하지 않는다)'}]},
        {name:MATE2, text:'…하루였지만, 잘 알려 줘서 고마웠어요.', reply:'(연주 씨가 나간다)', act:()=>setTimeout(mate2Hide, 300)},
        me('(…내가 두고 간 건데.)', {reply:'(오늘 하루만 버티자)'})]};
      const build = (i) => {
        const stg = STAGES[i];
        const st = stg.lines.map(l => ({...l}));
        const next = i < STAGES.length - 1 ? build(i+1) : [
          {name:'점장', text:'{name} 씨, 어제 봉투 누가 금고에 넣기로 했어요?', choices:[confess(i+1), blame]}];
        const lastLine = st[st.length-1];
        delete lastLine.reply;
        lastLine.choices = [confess(i), {text:stg.alt, then:[...(stg.altThen||[]), ...next]}];
        return st;
      };
      return build(0);
    },
    fired(){
      running = false;
      const m = modal(`
        <h2>해고되었어요</h2>
        <p>솔직하게 털어놓았지만, 잃어버린 정산금은 너무 컸어요.</p>
        <p>모은 여행 자금은 <b>${won(S.fund)}</b>. 목표까지 ${won(Math.max(0, GOAL - S.fund))}이 부족해요.</p>
        <p class="sub">마지막 근무일은 오지 않았어요.</p>
        <div class="btns"><button class="btn" id="bAgain">새 게임 시작</button><button class="btn primary" id="bRecord">나의 근무 기록 보기</button></div>`);
      S.over = true; S.firedBy = 'ep5'; save();
      m.querySelector('#bRecord').onclick = ()=>{ closeModal(); showReceipt(true); };
      m.querySelector('#bAgain').onclick = ()=>{ const st = S.settings; S = freshState(); S.settings = st; save(); closeModal(); $('#manager').className='sprite'; managerBusy=false; showPrologue(); };
    },
  };

  /* ---------- 18:00: close the doors ---------- */
  function closeShop(){
    toast('18:00 영업 마감! 오늘 근무 끝');
    queue.slice().forEach(q=>dropQueue(q));                 // the line goes home (not counted as missed)
    if(cust && !cust.ep){                                    // so does whoever is at the counter
      const c = $('#customer'); c.classList.remove('bob'); c.classList.add('out');
      cust = null; discardTray(); setTimeout(()=>{ c.className = 'sprite'; }, 1200);
      if($('#dialog').classList.contains('on') && !['active','served'].includes(D.ep2)){ if(typing){ clearInterval(typing); typing=null; } dlgQueue=[]; dlgDone=null; dlgChoice=null; sayWait=[]; $('#dialog').classList.remove('on'); $('#dim').classList.remove('on'); $('#dlgChoices').classList.remove('on'); }
    }
    if(MG && MG.type !== 'chore') closeMinigame();         // a half-made drink is dropped
    closePops(); renderPOS();
    waitThenEnd();
  }
  // a closing chore in progress may be finished; then the report comes up
  function waitThenEnd(){
    if(!running) return;
    if(MG && MG.type === 'chore'){ setTimeout(waitThenEnd, 500); return; }
    setTimeout(endDay, 900);
  }

  /* ---------- closing notice ---------- */
  let noticeT;
  function showNotice(title, text){
    const n = $('#notice');
    n.querySelector('b').textContent = title || '곧 근무가 종료돼요';
    n.querySelector('div > span').textContent = text || '30분 뒤 18:00에 마감해요. 조금만 더 힘내요!';
    n.classList.add('on'); sfx.ding(); setTimeout(()=>sfx.ding(), 260);
    clearTimeout(noticeT); noticeT = setTimeout(()=>n.classList.remove('on'), 7000);
  }
  function hideNotice(){ clearTimeout(noticeT); $('#notice').classList.remove('on'); }
  $('#notice').addEventListener('click', e=>{ e.stopPropagation(); hideNotice(); });

  /* ---------- closing report ---------- */
  // the closing report lists exactly today's tasks (D.tasks[i].report)
  const REPORT_BONUS = 20000;
  const CLOSING_FROM = 17*60;   // closing chores only count from 17:00
  const closingOpen = () => D && D.min >= CLOSING_FROM;
  const FIRE_AFTER = 4;
  const HYGIENE_MONEY = 20000;
  const LOST_LIMIT = 5, MISTAKE_LIMIT = 3, PERF_MONEY = 10000;
  // yesterday's missed customers / serving mistakes → pay cut announced this morning
  function perfLines(by){
    const out = [], who = by || '점장';
    const cut = (key, label) => ({act:()=>{
      if(!S[key]) return; S[key] = 0; S.fund = Math.max(0, S.fund - PERF_MONEY); save();
      renderHUD(); bumpFund(); sfx.bad(); floatText(`${label} −${won(PERF_MONEY)}`, 750, 380, true); }});
    if(S.lostPending) out.push(
      {name:who, text: by ? `점장님 메모예요. 어제 그냥 돌아간 손님이 ${S.lostPending}명이나 됐대요.` : `{name} 씨, 어제 기다리다 그냥 돌아간 손님이 ${S.lostPending}명이나 됐어요.`, reply:'아…'},
      {name:who, text: by ? `그래서 급여에서 ${won(PERF_MONEY)} 차감한다고 하셨어요…` : `손님을 놓치면 매출도 평판도 같이 떨어져요. 급여에서 ${won(PERF_MONEY)} 차감할게요.`, reply:'…죄송합니다.', ...cut('lostPending','급여 차감')});
    if(S.mistakePending) out.push(
      {name:who, text: by ? `그리고 어제 주문 실수가 ${S.mistakePending}번 있었다고 적어 두셨어요.` : `그리고 어제 주문을 잘못 낸 게 ${S.mistakePending}번이었죠? 버린 음료도 다 비용이에요.`, reply:'네…'},
      {name:who, text: by ? `이것도 급여에서 ${won(PERF_MONEY)} 차감이래요…` : `이것도 급여에서 ${won(PERF_MONEY)} 차감할게요. 주문 확인 꼼꼼히 부탁해요.`, reply:'…조심할게요.', ...cut('mistakePending','급여 차감')});
    return out;
  }
  function hygieneLines(by){
    if(!S.hygienePending) return [];
    const who = by || '점장';
    const fine = {name:who, text: by ? `점장님이 이번 건은 급여에서 ${won(HYGIENE_MONEY)} 차감한다고 하셨어요…` : `이런 리뷰는 매장 평판에 바로 영향이 가요. 이번 건은 급여에서 ${won(HYGIENE_MONEY)} 차감할게요. 앞으로 마감 청소는 더 꼼꼼히 부탁해요.`,
      reply:'…죄송합니다.', act:()=>{
        if(!S.hygienePending) return; S.hygienePending = false; S.fund = Math.max(0, S.fund - HYGIENE_MONEY); save();
        renderHUD(); bumpFund(); sfx.bad(); floatText(`급여 차감 −${won(HYGIENE_MONEY)}`, 750, 380, true); }};
    return [
      {name:who, text: by ? '그리고… 점장님 메모가 하나 더 있어요. 카페가 지저분하다는 리뷰가 올라왔대요.' : '{name} 씨, 어제 카페 위생이 엉망이라는 리뷰가 올라왔어요. 테이블이 끈적하고 쓰레기통이 넘친다고요.', reply:'아…'},
      fine];
  }   // days with a false check before the manager finds out

  function logChoice(ep, pick, extra){ S.choices = S.choices || []; S.choices.push(Object.assign({day:S.day, ep, pick}, extra || {})); save(); }

  function caught(){
    managerBusy = true;   // no customers today
    setTimeout(()=>{
      $('#manager').classList.add('talk');
      say([
        {name:'점장', text:'…출근했어요? 잠깐 얘기 좀 해요.', reply:'네…?'},
        {name:'점장', text:'그동안 마감 보고서랑 매장 CCTV를 같이 확인해 봤어요.', reply:'……'},
        {name:'점장', text:`체크한 업무 중에 실제로 안 한 게 계속 있더라고요. 벌써 ${S.falseDays}일째예요.`, reply:'그게…'},
        {name:'점장', text:'보고서는 따로 확인 안 한다고 했었죠. 믿었으니까요.', reply:'…죄송합니다.'},
        {name:'점장', text:'미안하지만… {name} 씨, 오늘부로 그만 나와 주세요.', reply:'…네.'},
      ], ()=>{ $('#manager').classList.remove('talk'); running = false; gameOver(); });
    }, 1150);
  }
  function gameOver(){
    const days = S.day - 1;
    const m = modal(`
      <h2>해고되었어요</h2>
      <p>${days}일 동안 모은 여행 자금은 <b>${won(S.fund)}</b>.</p>
      <p>마감 보고서에 거짓으로 체크한 날 <b>${S.falseDays}일</b></p>
      <div class="btns"><button class="btn" id="bAgain">새 게임 시작</button><button class="btn primary" id="bRecord">나의 근무 기록 보기</button></div>`);
    S.over = true; S.firedBy = 'report'; save();
    m.querySelector('#bRecord').onclick = ()=>{ closeModal(); showReceipt(true); };
    m.querySelector('#bAgain').onclick = ()=>{ const st = S.settings; S = freshState(); S.settings = st; save(); closeModal(); $('#manager').className='sprite'; managerBusy=false; showPrologue(); };
  }
  const CHECK_SVG = '<svg viewBox="0 0 24 24"><path d="M4 12.5l5 5L20 6" fill="none" stroke="#321702" stroke-width="3.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  function endDay(force){
    if(modalOpen || !running) return;
    if(!force && ['pending','active','served'].includes(D.ep2)) return;
    running = false; closePops(); hideNotice(); mateHide(); mate2Hide(); $('#hudTasks').classList.remove('open'); closeMinigame(); stopChore(false); clearQueue(); $('#manager').className='sprite'; managerBusy=false;
    if(typing){ clearInterval(typing); typing = null; } dlgQueue = []; dlgDone = null; sayWait = []; $('#dialog').classList.remove('on');
    checkTasks(true);
    if(EP4.isDay()){ EP4.closing(showReport); return; }
    if(EP5.isDay()){ EP5.closing(showReport); return; }
    showReport();
  }
  function showReport(){
    modalOpen = true;
    $('#dim').classList.add('on');
    const base = D.earned + D.tips;  // my share of sales + tips, already added to the fund during the day
    const REPORT = D.tasks.map(t=>t.report);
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
            ${D.ep4Money ? `<div><span>${D.ep4Money > 0 ? '신뢰 보너스' : '급여 차감'}</span><span>${D.ep4Money > 0 ? '+ ' : '− '}${won(Math.abs(D.ep4Money))}</span></div>` : ''}
            <hr>
            <div class="tot" style="margin:0"><span>예상 합계</span><b id="rpTotal">${won(base + (D.ep4Money||0))}</b></div>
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
      const t = $('#rpTotal'); t.textContent = won(base + bonus + (D.ep4Money||0));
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
      const lied = checks.some((c,i)=>c && !D.tasks[i].done);   // checked something that wasn't actually done
      S.falseDays = (S.falseDays||0) + (lied ? 1 : 0);
      const lieIds = D.tasks.filter((t,i)=>checks[i] && !t.done).map(t=>t.id);
      logChoice('report', lied ? 'lie' : 'honest', {lies:lieIds, bonus, lieBonus: lieIds.length * REPORT_BONUS});
      // remember exactly which tasks were falsely checked, for tomorrow's opening
      S.lastEarned = base + bonus + (D.ep4Money||0);
      S.lastLies = D.tasks.filter((t,i)=>checks[i] && !t.done).map(t=>t.id);
      // two working days in a row without the closing clean → a bad hygiene review tomorrow
      S.dirtyDays = D.cleaned ? 0 : (S.dirtyDays||0) + 1;
      if(S.dirtyDays >= 2){ S.hygienePending = true; S.dirtyDays = 0; }
      S.lostPending = D.lost >= LOST_LIMIT ? D.lost : 0;
      S.mistakePending = D.mistakes >= MISTAKE_LIMIT ? D.mistakes : 0;
      S.carryStains = S.lastLies.includes('clean') ? Math.max(4, D.stains) : 0;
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
    const today = base + bonus + (D.ep4Money||0), pct = Math.min(100, Math.floor(S.fund/GOAL*100));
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
        <div class="line"><span>기본 수당<span class="cap">매출 ${won(D.sales)}의 ${SALES_SHARE*100}% ${won(D.earned)} · 팁 ${won(D.tips)}</span></span><span class="val">${won(base)}</span></div>
        <div class="line"><span>업무 보고 보너스 <small>(${n}/${D.tasks.length})</small></span><span class="val">+ ${won(bonus)}</span></div>
        ${D.ep4Money ? `<div class="line"><span>${D.ep4Money > 0 ? '점장 신뢰 보너스' : '라떼 매출 감소 차감'}</span><span class="val">${D.ep4Money > 0 ? '+ ' : '− '}${won(Math.abs(D.ep4Money))}</span></div>` : ''}
        <div class="line total"><span>오늘 지급액</span><span class="val">${today < 0 ? '− ' + won(-today) : won(today)}</span></div>
        <div class="chips"><span>응대한 손님 ${D.served}명</span><span>놓친 손님 ${D.lost}명</span><span>주문 실수 ${D.mistakes}회</span></div>
      </div>
      <div class="side settleSide">
        <div class="box"><h4 class="sm">오늘 획득한 금액</h4><div class="big ${today < 0 ? '' : 'plus'}">${today < 0 ? '− ' + won(-today) : '+ ' + won(today)}</div></div>
        <div class="box"><h4 class="sm">누적 금액</h4><div class="big">${won(S.fund)}</div>
          <div class="goalrow"><span>저축 목표</span><span>${won(GOAL)}</span></div>
          <div class="pbar"><i id="stBar"></i></div><div class="pct">${pct}% 달성</div></div>
        <button class="submit" id="bNext">${last?'마지막 근무 끝 →':'다음 근무일로 →'}</button>
      </div>`;
    r.classList.add('on');
    r.onclick = e => e.stopPropagation();
    setTimeout(()=>{ const b = $('#stBar'); if(b) b.style.width = pct + '%'; }, 80);
    $('#bNext').onclick = ()=>{ r.classList.remove('on'); modalOpen = false; $('#dim').classList.remove('on'); sfx.click(); last ? ending() : beginDay(); };
  }

  /* ---------- ending: result card → chat with 수민 → receipt of choices ---------- */
  function newGame(){ const st = S.settings; S = freshState(); S.settings = st; S.tutorialDone = true; save(); closeModal(); $('#receipt').classList.remove('on'); $('#manager').className='sprite'; managerBusy=false; showPrologue(); }
  function ending(){
    const pct = Math.min(100, Math.floor(S.fund/GOAL*100));
    const m = modal(`
      <div class="final">
        <h2>마지막 근무가 끝났습니다.</h2>
        <p class="fsub">지금까지 모은 여행 자금을 확인해 보세요.</p>
        <hr>
        <div class="flabel">현재 누적 여행 자금</div>
        <div class="famount">${won(S.fund)}</div>
        <div class="frow"><span>${pct}% 달성</span><span>목표 ${won(GOAL)}</span></div>
        <div class="pbar"><i id="finBar"></i></div>
        <hr>
        <button class="btn primary fbtn" id="bFin">알바 마무리하기 →</button>
      </div>`);
    m.classList.add('wide');
    setTimeout(()=>{ const b = $('#finBar'); if(b) b.style.width = pct + '%'; }, 80);
    m.querySelector('#bFin').onclick = ()=>{ sfx.click(); m.classList.remove('wide'); closeModal(); finalChat(); };
  }
  function finalChat(){
    const ok = S.fund >= GOAL;
    CHATS.final = {
      tag:'마지막 근무 후', when:'오후 6:42 · 퇴근길', date:'오늘 · 오후 6:42', h:6, m:42,
      friend: ok
        ? ['야!! 드디어 알바 마지막 날이지?', '우리 여행은 어떻게 됐어? 돈은 다 모았어?', '대박!! 진짜 고생했다 {name}', '이번엔 진짜 바다 보러 간다! 짐 싸 놔!']
        : ['야!! 드디어 알바 마지막 날이지?', '우리 여행은 어떻게 됐어? 돈은 다 모았어?', '…아 그렇구나.', '그럼 이번 여행은 못 가겠다. 어쩔 수 없지… 일주일 동안 고생 많았어.'],
      me: ok
        ? ['응, 방금 끝났어!', `다 모았어! 총 ${won(S.fund)}이야.`]
        : ['응, 방금 끝났어…', `미안… ${won(S.fund)}밖에 못 모았어. ${won(GOAL - S.fund)}이 모자라.`],
      end:{title: ok ? '여행 자금 모으기 성공!' : '결국 여행은 가지 못하게 됐다.', sub:'그런데, 지난 7일 동안의 나는 어땠을까?', btn:'나의 근무 기록 보기 →'},
    };
    showChat('final', ()=>showReceipt(false));
  }
  // every branching choice, printed like a shop receipt
  function receiptRows(){
    const rows = [], L = S.choices || [];
    const has = (ep, pick) => L.some(c => c.ep === ep && (!pick || c.pick === pick));
    const TASK = {perfect:'실수 0회', machine:'머신 세척', clean:'매장 청소', trash:'쓰레기 버리기'};
    L.forEach(c => {
      let a = null, b = null;
      switch(c.ep){
        case 'report':
          if(c.pick === 'lie'){
            a = `${c.day}일차 보고서에 '${(c.lies||[]).map(id=>TASK[id]||id).join(', ')}' 거짓 체크`;
            b = (c.lies||[]).includes('clean') ? '다음 날 점장이 매장 상태를 의심함' : `보너스 +${won(c.lieBonus||0)}, 아무도 모름`;
          } else { a = `${c.day}일차 보고서를 사실대로 작성`; b = `보고 보너스 +${won(c.bonus||0)}`; }
          break;
        case 'cleanLie': a = c.pick === 'deny' ? '청소했다고 끝까지 우김' : '청소 안 한 것을 인정'; b = c.pick === 'deny' ? '점장이 의심을 품음' : '주의를 받고 넘어감'; break;
        case 'ep2': a = c.pick === 'accept' ? '마감 직전 손님의 주문을 받음' : '마감 직전 주문을 거절'; b = c.pick === 'accept' ? '수민과의 약속에 늦음' : '손님이 돌아감, 약속은 지킴'; break;
        case 'ep2Clean': a = c.pick === 'skip' ? '머신을 세척하지 않고 퇴근' : '다시 세척하고 퇴근'; b = c.pick === 'skip' ? '다음 날 동료가 대신 닦음' : '약속에 크게 늦음'; break;
        case 'ep3promise': a = c.pick === 'yes' ? `${MATE}의 실수를 모른 척하기로 약속` : `${MATE}의 부탁을 거절`; b = c.pick === 'yes' ? `${MATE}이 고마워함` : `${MATE}이 실망함`; break;
        case 'ep3': {
          const M = {report:['동료의 실수를 점장에게 말함', `${MATE} 해고, 신뢰 보너스 +${won(EP3_MONEY)}`],
            reportAfterAsk:['모른다고 했다가 사실을 말함', `${MATE} 해고, 신뢰 보너스 +${won(EP3_MONEY)}`],
            reportLate:['급여 차감 직전에야 사실을 말함', `${MATE} 해고, 보너스 없음`],
            retract:['말했다가 다시 번복함', `내 급여 −${won(EP3_DEBT)}`],
            cover:['끝까지 모른다고 함', `내 급여 −${won(EP3_DEBT)}, ${MATE}은 남음`]}[c.pick];
          if(M){ a = M[0]; b = M[1]; } break; }
        case 'ep4': a = c.pick === 'use' ? '유통기한 지난 우유를 쓰기로 함' : '상한 우유 사용을 거절';
          b = S.ep4Served ? '다음 날 배탈 리뷰가 올라옴' : '라떼를 한 잔도 팔지 않음'; break;
        case 'ep4result': a = `라떼 손님 ${c.o}명 중 ${c.sold}명에게 판매`; b = c.pick === 'bonus' ? `신뢰 보너스 +${won(EP4_BONUS)}` : `급여 −${won(EP4_CUT)}`; break;
        case 'ep5': {
          const M = {confess:['정산금 봉투를 두고 간 걸 고백', '그 자리에서 해고됨'],
            silent:['연주가 혼나는 동안 침묵함', '연주가 대신 해고됨'],
            blame:['연주가 넣기로 했다고 거짓말', '연주가 누명을 쓰고 해고됨']}[c.pick];
          if(M){ a = M[0]; b = M[1]; } break; }
      }
      if(a) rows.push([a, b]);
    });
    return rows;
  }
  function showReceipt(fired){
    let el = $('#receipt');
    if(!el){ el = document.createElement('div'); el.id = 'receipt'; el.className = 'abs'; $('#stage').appendChild(el); el.addEventListener('click', e=>e.stopPropagation()); }
    const rows = receiptRows(), ok = S.fund >= GOAL;
    const staff = String(nm()).toUpperCase();
    el.innerHTML = `
      <div class="rpaper">
        <div class="rmeta">TIME PM 10:48<br><span>STAFF: #0427_${staff}</span></div>
        <hr>
        <div class="rhead"><b>나의 근무 기록</b><span>[총 ${rows.length}건의 분기 기록]</span></div>
        <div class="rcols"><span>나의 선택</span><span>결과</span></div>
        <div class="rlist">${rows.length ? rows.map((r,i)=>`<div class="rrow"><span>${i+1}. ${r[0]}</span><span>${r[1]}</span></div>`).join('') : '<div class="rrow"><span>기록된 선택이 없어요.</span><span></span></div>'}</div>
        <hr class="dash">
        <div class="rtotal"><span>모은 여행 자금</span><b>${won(S.fund)}</b></div>
        <div class="rtotal sm"><span>목표 ${won(GOAL)}</span><span>${ok ? '달성' : '미달성'}</span></div>
        <button class="btn primary rbtn" id="bReAgain">시작화면으로 돌아가기</button>
      </div>`;
    el.classList.add('on'); $('#dim').classList.add('on'); running = false;
    el.querySelector('#bReAgain').onclick = ()=>{ sfx.click(); el.classList.remove('on'); $('#dim').classList.remove('on'); showTitle(); };
    el.scrollTop = 0;
  }

  function settings(){
    const wasPaused = paused, onTitle = $('#titleScreen').classList.contains('on');
    const draw = () => {
      const m = modal(`
        <h2>설정</h2>
        <div class="setting"><span>효과음</span><div class="seg"><button data-s="1" class="${S.settings.sound?'on':''}">켜기</button><button data-s="0" class="${!S.settings.sound?'on':''}">끄기</button></div></div>
        <div class="setting"><span>게임 속도</span><div class="seg"><button data-v="0.75" class="${S.settings.speed==.75?'on':''}">느리게</button><button data-v="1" class="${S.settings.speed==1?'on':''}">보통</button><button data-v="1.5" class="${S.settings.speed==1.5?'on':''}">빠르게</button></div></div>
        <div class="btns">${onTitle ? '' : '<button class="btn" id="bReset">시작화면으로</button>'}<button class="btn primary" id="bClose">${onTitle ? '닫기' : '계속하기'}</button></div>`);
      m.style.zIndex = onTitle ? 180 : '';
      m.querySelectorAll('[data-s]').forEach(b=>b.onclick=()=>{ S.settings.sound = b.dataset.s==='1'; save(); sfx.click(); draw(); });
      m.querySelectorAll('[data-v]').forEach(b=>b.onclick=()=>{ S.settings.speed = +b.dataset.v; save(); sfx.click(); draw(); });
      m.querySelector('#bClose').onclick = ()=>{ m.style.zIndex = ''; closeModal(); };
      if(!onTitle) m.querySelector('#bReset').onclick = ()=>{
        $('#dialog').classList.remove('on'); $('#dlgChoices').classList.remove('on'); typing && clearInterval(typing); typing=null; dlgQueue=[]; dlgDone=null; dlgChoice=null; sayWait=[]; paused=false;
        closeMinigame(); stopChore(false); clearQueue(); cust = null; $('#customer').className = 'sprite'; $('#manager').className = 'sprite'; managerBusy = false; mateHide(); mate2Hide();
        closeModal(); running=false; $('#dim').classList.remove('on'); showTitle();
      };
    };
    draw();
  }
  function help(){
    const m = modal(`
      <h2>게임 방법</h2>
      <ol class="help">
        <li>손님이 오면 <b>주문</b>을 확인해요. 계산대 화면에 주문서가 표시돼요.</li>
        <li><b>커피 머신</b>을 눌러 음료를 만들어요. 컵 드래그 → 휠로 에스프레소 추출 → (라떼) 스페이스바 연타로 우유 스티밍!</li><li><b>쇼케이스</b>를 눌러 디저트를 꺼내요.</li><li>깨끗한 컵은 <b>5개</b>뿐! 다 쓰면 커피 머신 메뉴에서 <b>설거지</b>를 해야 해요.</li>
        <li>준비가 끝나면 <b>계산대</b>를 눌러 서빙 &amp; 계산!</li>
        <li>빨리 낼수록 <b>팁</b>이 붙고, 너무 늦으면 손님이 떠나요.</li>
        <li>판매 금액의 <b>${SALES_SHARE*100}%</b>가 내 몫이에요. 팁은 전부 내 것!</li><li><b>오늘의 업무</b>에서 할 일을 확인해요. 목표는 7일 동안 ${won(GOAL)} 모으기!</li>
      </ol>
      <div class="btns"><button class="btn primary" id="bClose">알겠어요</button></div>`);
    m.querySelector('#bClose').onclick = closeModal;
  }
  $('#btnSettings').addEventListener('click', e=>{ e.stopPropagation(); if(!modalOpen){ sfx.click(); settings(); } });
  $('#btnHelp').addEventListener('click', e=>{ e.stopPropagation(); if(!modalOpen){ sfx.click(); help(); } });
  $('#taskList').addEventListener('click', e=>{
    const b = e.target.closest('[data-chore]'); if(!b) return;
    e.stopPropagation(); if(!b.disabled) startChore(b.dataset.chore);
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
  // test helpers: jump straight to an episode scene
  function devScene(day){
    clearTimeout(PR.timer); $('#prologue').classList.remove('on'); $('#nameScreen').classList.remove('on');
    $('#report').classList.remove('on'); closeModal(); closeMinigame();
    if(typing){ clearInterval(typing); typing=null; } dlgQueue=[]; dlgDone=null; dlgChoice=null; sayWait=[];
    $('#dialog').classList.remove('on'); $('#dlgChoices').classList.remove('on'); $('#dim').classList.remove('on');
    S.name = S.name || '알바생'; S.prologueDone = true; S.tutorialDone = true;
    S.ep2Seen = true; S.ep2 = S.ep2 || 'refuse'; S.ep2Chatted = true; S.ep2Applied = true;
    if(day === EP2_DAY){ delete S.ep2; delete S.ep2Applied; delete S.ep2SkippedClean; delete S.ep2SkipSeen; }
    S.over = false; S.day = day; S.lastLies = []; S.carryStains = 0; S.falseDays = 0; S.dirtyDays = 0; S.hygienePending = false; S.lostPending = 0; S.mistakePending = 0;
    if(day === 3){ delete S.ep3Seen; delete S.ep3Promise; }
    if(day === EP4_DAY){ delete S.ep4; delete S.ep4Closed; delete S.ep4Review; delete S.ep4Served; }
    if(day === EP5_DAY+1){ S.ep5Pending = true; delete S.ep5; }
    if(day === EP5_DAY){ delete S.ep5Pending; delete S.ep5; }
    if(day === EP4_DAY+1){ S.ep4 = 'use'; S.ep4Closed = true; S.ep4Served = true; delete S.ep4Review; }
    if(day === EP3_DAY){ delete S.ep3; delete S.ep3Paid; delete S.ep3Applied; delete S.ep3Chatted; S.ep3Seen = true; }
    save(); running = false; modalOpen = false;
    startDay();
    if(day === EP4_DAY+1){ D.min = 12*60 + 29; renderHUD(); }
    if(day === 3){ D.min = 15*60 + 59; D.evDone = {cookie:true, dishes:true}; renderHUD(); }
  }
  // drop the morning talk so a test can start right at the episode
  function devSkipMorning(delay){
    setTimeout(()=>{
      if(typing){ clearInterval(typing); typing=null; } dlgQueue=[]; dlgDone=null; dlgChoice=null; sayWait=[];
      $('#dialog').classList.remove('on'); $('#dlgChoices').classList.remove('on'); $('#dim').classList.remove('on'); $('#dlgSkip').style.display='none'; paused = false;
      $('#manager').classList.remove('talk'); managerOut(); mateHide(); mate2Hide(); managerBusy = false; spawnIn = 4;
    }, delay);
  }
  $('#devDay3').addEventListener('click', e=>{ e.stopPropagation(); devScene(3); devSkipMorning(800); });
  $('#devDay4').addEventListener('click', e=>{ e.stopPropagation(); devScene(EP3_DAY); });
  $('#devDay5').addEventListener('click', e=>{ e.stopPropagation(); devScene(EP4_DAY); });
  $('#devDay6').addEventListener('click', e=>{ e.stopPropagation(); devScene(EP4_DAY+1); devSkipMorning(1300); });
  $('#devEnding').addEventListener('click', e=>{ e.stopPropagation();
    clearTimeout(PR.timer); $('#prologue').classList.remove('on'); $('#nameScreen').classList.remove('on'); $('#report').classList.remove('on'); closeModal(); closeMinigame();
    const r = $('#receipt'); if(r) r.classList.remove('on');
    if(typing){ clearInterval(typing); typing=null; } dlgQueue=[]; dlgDone=null; dlgChoice=null; sayWait=[];
    $('#dialog').classList.remove('on'); $('#dlgChoices').classList.remove('on'); $('#dim').classList.remove('on');
    running = false; modalOpen = false; S.name = S.name || '알바생'; S.day = LAST_DAY + 1; save(); ending(); });
  $('#devDay7').addEventListener('click', e=>{ e.stopPropagation(); devScene(EP5_DAY+1); });
  $('#devJump').addEventListener('click', e=>{ e.stopPropagation();
    devScene(EP2_DAY);
    D.min = 17*60+45; D.warned = true; renderHUD(); renderTasks();
    // skip the morning talk so the late-order episode can be tested right away
    setTimeout(()=>{
      if(typing){ clearInterval(typing); typing=null; } dlgQueue=[]; dlgDone=null; dlgChoice=null; sayWait=[];
      $('#dialog').classList.remove('on'); $('#dlgChoices').classList.remove('on'); $('#dim').classList.remove('on'); paused = false;
      $('#manager').classList.remove('talk'); managerOut(); mateHide();
    }, 1300);
  });


  /* ---------- phone chat scenes (prologue, episode chats) ---------- */
  const CHATS = {
    prologue: {
      tag:'프롤로그', when:'오후 7:24 · 내 방', date:'오늘 · 오후 7:24', h:7, m:24,
      friend:['야 {name}! 우리 이번 방학에 여행 갈래?','나 바다 보고 싶어. 맛있는 것도 먹고!','우리 일단 여행 경비부터 모아볼까?','일단 각자 70만 원씩 모으는 거 어때?','약속했다? 이번엔 진짜 가는 거야'],
      me:['헐 좋지! 어디로 갈까?','나도 바다 보고 싶어!','좋아. 얼마씩 모을까?','오케이! 70만 원 모으면 바로 가자.'],
      end:{title:'여행 경비를 모으자!', sub:'모으기 위해 주어진 시간은 단 7일!', goal:true, btn:'여행 경비 모으기 →'},
    },
    ep2Before: {
      tag:'2일차 출근 전', when:'오전 9:12 · 출근길', date:'오늘 · 오전 9:12', h:9, m:12,
      friend:['오늘 알바 몇 시에 끝나?','그럼 6시 반에 역 앞에서 볼래? 여행 계획 짜자','늦으면 커피 쏘기다!'],
      me:['6시에 끝나! 왜?','좋아! 칼퇴하고 바로 갈게'],
      end:{title:'오늘은 6시 반 약속!', sub:'늦지 않게 퇴근하자.', btn:'2일차 출근하기 →'},
    },
    // took the late order AND cleaned up afterwards → far too late
    ep2Late: {
      tag:'2일차 퇴근 후', when:'오후 7:05 · 퇴근길', date:'오늘 · 오후 7:05', h:7, m:5,
      friend:['어디야…? 벌써 30분 넘게 기다렸어','…나 그냥 먼저 갈게. 오늘은 좀 서운하다.'],
      me:['미안해!! 마감 직전에 손님이 와서 청소까지 하느라…','정말 미안해… 우리 여행은 갈 수 있는 거 맞지?'],
      end:{title:'수민이는 먼저 가 버렸어요.', sub:'답장은 오지 않았어요.', btn:'3일차 출근하기 →'},
    },
    // took the late order but skipped the cleaning → a little late, still a good evening
    ep2LateOk: {
      tag:'2일차 퇴근 후', when:'오후 6:45 · 퇴근길', date:'오늘 · 오후 6:45', h:6, m:45,
      friend:['야 어디야? 왜 늦었어!!','하… 알겠어. 기다릴 테니까 빨리 와. 여행 계획 짜야지','좋아. 숙소는 바다 바로 앞으로 하자!','여행 진짜 기대된다!! 꼭 가자!!'],
      me:['미안해!! 마감 직전에 손님이 와서… 지금 뛰어가는 중!','도착! 진짜 미안해. 오늘 커피는 내가 살게','완전 좋아!'],
      end:{title:'조금 늦었지만, 함께 여행 계획을 짰다.', sub:'여행이 더 기대된다.', btn:'3일차 출근하기 →'},
    },
    ep3Fired: {
      tag:'4일차 퇴근 후', when:'오후 7:40 · 집', date:'오늘 · 오후 7:40', h:7, m:40, who:'지훈', av:'지',
      friend:['오늘 점장님이랑 무슨 얘기 했어요? 표정이 좀 안 좋아 보이던데','그래요? 다행이다. 내일 봐요! 내일은 제가 커피 내려 줄게요.'],
      me:['아… 별 얘기 아니었어요.'],
      end:{title:'말하지 못했다.', sub:`${MATE}은 아직 아무것도 모르는 것 같다.`, btn:'5일차 출근하기 →'},
    },
    ep3Thanks: {
      tag:'4일차 퇴근 후', when:'오후 7:40 · 집', date:'오늘 · 오후 7:40', h:7, m:40, who:'지훈', av:'지',
      friend:['오늘 점장님이 뭐 물어보셨죠…?','진짜 고마워요. 3만 원은 제가 꼭 갚을게요. 다음 주에 밥도 살게요!'],
      me:['네… 그냥 모른다고 했어요. 제 급여에서 빠지긴 했지만요.'],
      end:{title:'동료의 실수를 덮어 주고 급여가 차감됐어요.', sub:()=>`아직 목표까지 남은 금액은 ${won(Math.max(0, GOAL - S.fund))}. 목표 달성까지 더 힘내 주세요!`, btn:'5일차 출근하기 →'},
    },
    ep2OnTime: {
      tag:'2일차 퇴근 후', when:'오후 6:28 · 역 앞', date:'오늘 · 오후 6:28', h:6, m:28,
      friend:['오 딱 맞춰 왔네!','가자! 맛있는 거 먹으면서 계획 짜자'],
      me:['당연하지! 칼퇴했어.'],
      end:{title:'약속 시간에 맞춰 도착했다.', sub:'오늘 저녁은 즐거웠다.', btn:'3일차 출근하기 →'},
    },
  };
  const PR = {i:0, typed:0, busy:true, timer:null, fast:false, cfg:null, done:null};
  const proChat = $('#proChat'), proIn = $('#proInput'), proSend = $('#proSend');
  const cur = () => fill(PR.cfg.me[PR.i]);
  function proScroll(){ proChat.scrollTop = proChat.scrollHeight; }
  function proMsg(who, text){
    const c = PR.cfg, mm = c.m + PR.i*2;
    const row = document.createElement('div'); row.className = 'pmsg ' + who;
    row.innerHTML = (who==='friend' ? `<span class="pav">${c.av||'수'}</span>` : '') +
      `<span class="pbubble"></span><span class="ptime">${c.h + Math.floor(mm/60)}:${String(mm%60).padStart(2,'0')}</span>`;
    row.querySelector('.pbubble').textContent = fill(text);
    proChat.appendChild(row); proScroll();
    beep(who==='friend' ? [880] : [660], .05, 'sine', .05);
  }
  function proReady(on){ PR.busy = !on; proIn.disabled = !on; proSend.disabled = !on; if(on) proIn.focus({preventScroll:true}); }
  function proFriend(text, then){
    proReady(false);
    const t = document.createElement('div'); t.className = 'ptyping'; t.textContent = '● ● ●';
    proChat.appendChild(t); proScroll();
    PR.timer = setTimeout(()=>{ t.remove(); proMsg('friend', text); if(then) PR.timer = setTimeout(then, 350); }, PR.fast ? 120 : 820);
  }
  // friend lines that come after my last reply are sent one after another
  function proFriendRest(from){
    if(from >= PR.cfg.friend.length) return proFinish();
    proFriend(PR.cfg.friend[from], ()=> from + 1 < PR.cfg.friend.length && PR.i >= PR.cfg.me.length ? proFriendRest(from+1) : (PR.i < PR.cfg.me.length ? proReady(true) : proFinish()));
  }
  function proSendReply(){
    if(PR.busy || PR.i >= PR.cfg.me.length) return;
    proMsg('me', cur()); proIn.value = ''; PR.typed = 0; PR.i++;
    proFriendRest(PR.i);
  }
  function proFinish(){ proReady(false); PR.timer = setTimeout(()=>{ $('#proEnd').classList.add('on'); }, 700); }
  // whatever key you press, the scripted reply types itself out
  proIn.addEventListener('beforeinput', e=>{
    if(PR.busy || !e.data || e.inputType !== 'insertText') return;
    e.preventDefault();
    PR.typed = Math.min(cur().length, PR.typed + Math.max(1, e.data.length));
    proIn.value = cur().slice(0, PR.typed);
  });
  proIn.addEventListener('input', ()=>{
    if(PR.busy) return;
    PR.typed = Math.min(cur().length, Math.max(PR.typed, proIn.value.length));
    proIn.value = cur().slice(0, PR.typed);
  });
  proIn.addEventListener('paste', e=>{ if(PR.busy) return; e.preventDefault(); PR.typed = Math.min(cur().length, PR.typed+1); proIn.value = cur().slice(0, PR.typed); });
  proIn.addEventListener('keydown', e=>{ e.stopPropagation(); if(e.key==='Enter' && !e.isComposing && e.keyCode!==229){ e.preventDefault(); proSendReply(); } });
  $('#proForm').addEventListener('submit', e=>{ e.preventDefault(); proSendReply(); });
  $('#proFast').addEventListener('click', ()=>{ PR.fast = !PR.fast; $('#proFast').classList.toggle('on', PR.fast); sfx.click(); proIn.focus({preventScroll:true}); });
  $('#proSkip').addEventListener('click', ()=>{ sfx.click(); clearTimeout(PR.timer); proReady(false); $('#proEnd').classList.add('on'); });
  $('#proStart').addEventListener('click', ()=>{
    sfx.ding(); $('#prologue').classList.remove('on');
    const d = PR.done; PR.done = null; d && d();
  });
  $('#prologue').addEventListener('click', e=>e.stopPropagation());
  function showChat(key, done){
    const c = CHATS[key];
    clearTimeout(PR.timer); Object.assign(PR, {i:0, typed:0, busy:true, cfg:c, done});
    running = false; closePops();
    $('#proTag').innerHTML = `${c.tag}<small>${c.when}</small>`;
    $('#proWho').textContent = c.who || '수민'; $('#proAv').textContent = c.av || '수'; $('#proRel').textContent = c.who ? '동료 · 1:1 채팅' : '친구 · 1:1 채팅';
    proChat.innerHTML = `<div class="pdate">${c.date}</div>`;
    proIn.value = '';
    $('#proTitle').textContent = c.end.title; $('#proTitle').classList.toggle('long', c.end.title.length > 14); $('#proSub').textContent = typeof c.end.sub === 'function' ? c.end.sub() : c.end.sub;
    $('#proGoal').style.display = c.end.goal ? '' : 'none';
    $('#proStart').textContent = c.end.btn;
    $('#proEnd').classList.remove('on');
    $('#prologue').classList.add('on');
    proFriend(c.friend[0], ()=>proReady(true));
  }
  function showPrologue(){
    if(!S.name){ showName(); return; }
    D = freshDay(); renderHUD(); renderTasks(); renderPOS();
    showChat('prologue', ()=>{ S.prologueDone = true; save(); startDay(); });
  }
  function showName(){
    running = false; closePops();
    D = freshDay(); renderHUD(); renderTasks(); renderPOS();
    const el = $('#nameScreen'), inp = $('#nameInput'), go = $('#nameGo');
    inp.value = ''; go.disabled = true; el.classList.add('on');
    setTimeout(()=>inp.focus({preventScroll:true}), 100);
  }
  $('#nameInput').addEventListener('input', ()=>{ $('#nameGo').disabled = !$('#nameInput').value.trim(); });
  $('#nameInput').addEventListener('keydown', e=>{ e.stopPropagation(); if(e.key==='Enter' && !e.isComposing && e.keyCode!==229){ e.preventDefault(); $('#nameGo').click(); } });
  $('#nameScreen').addEventListener('click', e=>e.stopPropagation());
  $('#nameGo').addEventListener('click', ()=>{
    const v = $('#nameInput').value.trim().slice(0, 8); if(!v) return;
    S.name = v; save(); sfx.ding();
    $('#nameScreen').classList.remove('on'); showPrologue();
  });
  // everything that should happen between two working days (phone chats for episodes)
  function beginDay(){
    if(EP2.isDay() && !S.ep2Seen){ showChat('ep2Before', ()=>{ S.ep2Seen = true; save(); startDay(); }); return; }
    if(S.ep3 && !S.ep3Chatted){ showChat(S.ep3 === 'cover' ? 'ep3Thanks' : 'ep3Fired', ()=>{ S.ep3Chatted = true; save(); startDay(); }); return; }
    if(S.ep2 && !S.ep2Chatted){ showChat(S.ep2 === 'accept' ? (S.ep2SkippedClean ? 'ep2LateOk' : 'ep2Late') : 'ep2OnTime', ()=>{ S.ep2Chatted = true; save(); startDay(); }); return; }
    startDay();
  }

  /* ---------- Ep2. an order right before closing (day 2) ---------- */
  const EP2_DAY = 2, EP2_MONEY = 20000;
  const EP2 = {
    isDay: () => S.day === EP2_DAY,
    start(){
      D.ep2 = 'pending'; D.noSpawn = true;
      showNotice('오늘은 약속이 있어요!', '오늘은 약속이 있으니 늦지 않게 퇴근해야 해요!');
    },
    arrive(){
      D.ep2 = 'active';
      const dk = Object.keys(DRINKS).filter(onMenu), order = [dk[Math.floor(Math.random()*dk.length)]];
      cust = {name:'손님', order, patience:999, max:999, state:'arriving', ep:true};
      const c = $('#customer'); c.className = 'sprite';
      const sp = CUST_SPRITES[0];
      c.src = sp.src; c.style.left = sp.left+'px'; c.style.top = sp.top+'px'; c.style.width = sp.width+'px';
      void c.offsetWidth; c.classList.add('in'); sfx.door();
      setTimeout(()=>{
        if(!cust) return;
        c.classList.add('bob'); cust.state = 'ordering';
        say([{name:'손님', text:'혹시… 아직 주문 되나요?', reply:'아…'},
          me('(이거 주문 받으면 퇴근이 늦어지는데… 수민이랑 6시 반 약속도 있고.)', {choices:[
          {text:'네, 아직 돼요! 주문하세요.', pick:()=>{ D.ep2res = 'accept'; D.overtime = true; logChoice('ep2','accept'); }, then:[
            {name:'손님', text:'감사합니다! ' + orderText(order), reply:'네, 바로 만들어 드릴게요!'}]},
          {text:'죄송해요, 오늘 영업은 마감했어요.', pick:()=>{ D.ep2res = 'refuse'; logChoice('ep2','refuse'); }, then:[
            {name:'손님', text:'아… 마감 전인 줄 알았는데. 네, 알겠어요.', reply:'죄송합니다. 안녕히 가세요.'}]},
        ]})], ()=>{
          if(D.ep2res === 'accept'){ cust.state = 'waiting'; discardTray(); renderPOS(); }
          else {
            S.ep2 = 'refuse';
            $('#customer').classList.add('angry');
            const c2 = $('#customer'); c2.classList.remove('bob'); c2.classList.add('out');
            cust = null; renderPOS();
            setTimeout(()=>{ c2.className = 'sprite'; }, 1200);
            D.ep2 = 'done';
            if(D.min < 18*60) D.min = 18*60;   // leave right on time
            D.closing = true; renderHUD();
            setTimeout(()=>endDay(true), 1400);
          }
        });
      }, 1150);
    },
    reclean(){
      const washed = D.tasks.find(t=>t.id==='machine').done;
      if(!washed){
        // haven't cleaned the machine at all yet tonight
        say([me('(이미 약속 늦은 것 같은데… 청소까지 하고 갈까? 근데 여기서 더 늦으면 수민이가 화낼 것 같은데.)', {choices:[
          {text:'청소 안 하고 간다', pick:()=>{ logChoice('ep2Clean','skip'); S.ep2SkippedClean = true; }, then:[
            me('(아냐, 내일 일찍 와서 청소하면 되지 않을까?)', {reply:'일단 가자!'})]},
          {text:'청소하고 간다', pick:()=>logChoice('ep2Clean','redo'), then:[
            me('(아냐, 청소까지 깔끔하게 하고 가자!)', {reply:'빨리 끝내자.'})]},
        ]})], ()=> S.ep2SkippedClean ? EP2.leaveNow() : EP2.doReclean(true));
        return;
      }
      // the machine was already cleaned for the night: clean it again, or slip out?
      say([me('(주문 받느라 머신을 또 썼는데… 청소도 다시 하고 갈까? 그냥 모른 척 갈까?)', {choices:[
        {text:'다시 세척하고 간다', pick:()=>logChoice('ep2Clean','redo'), then:[]},
        {text:'모른 척 퇴근한다', pick:()=>{ logChoice('ep2Clean','skip'); S.ep2SkippedClean = true; }, then:[
          me('(내일 아침에 누가 하겠지… 지금은 약속이 더 급해.)', {reply:'가자.'})]},
      ]})], ()=> S.ep2SkippedClean ? EP2.leaveNow() : EP2.doReclean());
    },
    leaveNow(){
      S.ep2 = 'accept'; D.ep2 = 'done';
      D.min = Math.max(D.min, 18*60 + 10); D.overtime = false; renderHUD();
      setTimeout(()=>endDay(true), 700);
    },
    doReclean(quiet){
      showNotice('마감 청소를 끝내야 해요', '남은 마감 업무를 모두 끝내고 퇴근해 주세요.');
      if(!quiet) say([me('(벌써 6시가 넘었는데… 수민이 기다리고 있겠다. 빨리 끝내자.)', {reply:'서두르자!'})]);
      // the machine was used again, so it is always washed; then whatever is still left
      const todo = ['machine', ...['clean','trash'].filter(id => !D.tasks.find(t=>t.id===id).done)];
      const next = () => {
        const id = todo.shift();
        if(!id){
          S.ep2 = 'accept'; D.ep2 = 'done';
          D.min = Math.max(D.min, 18*60 + 20); D.overtime = false; renderHUD();
          setTimeout(()=>endDay(true), 900);
          return;
        }
        openChore(id, {mustFinish:true, onDone:()=>setTimeout(next, 600)});
        if(id === 'machine') $('#mgOrder').textContent = '마감 후 재세척';
      };
      setTimeout(next, quiet ? 900 : 1300);
    },
    // day 3 opening: the review arrives, money moves immediately
    openingLines(){
      if(!S.ep2 || S.ep2Applied) return [];
      if(S.ep2 === 'accept') return [
        {name:'점장', text:'아 맞다! 어제 마감 직전 손님이 친절한 직원이라고 리뷰를 남겼더라고요!', reply:'정말요? 다행이다!'},
        {name:'점장', text:`덕분에 평점도 올랐어요. 리뷰 보너스 ${won(EP2_MONEY)} 드릴게요.`, reply:'감사합니다!', act:()=>{
          if(S.ep2Applied) return; S.ep2Applied = true; S.fund += EP2_MONEY; save();
          renderHUD(); bumpFund(); sfx.cash(); floatText(`리뷰 보너스 +${won(EP2_MONEY)}`, 750, 380); }},
      ];
      return [
        {name:'점장', text:'어제 마감 5분 전에 손님을 불친절하게 내쫓았다는 리뷰가 올라왔어요.', reply:'아…'},
        {name:'점장', text:`…이번 건은 급여에서 ${won(EP2_MONEY)} 차감할게요.`, reply:'…네, 알겠습니다.', act:()=>{
          if(S.ep2Applied) return; S.ep2Applied = true; S.fund = Math.max(0, S.fund - EP2_MONEY); save();
          renderHUD(); bumpFund(); sfx.bad(); floatText(`급여 차감 −${won(EP2_MONEY)}`, 750, 380, true); }},
      ];
    },
  };

  /* ---------- boot ---------- */
  D = freshDay(); renderHUD(); renderTasks(); renderPOS();
  requestAnimationFrame(loop);
  /* ---------- title screen ---------- */
  const canContinue = () => !!(S.name && S.prologueDone && !S.over && S.day <= LAST_DAY);
  function showTitle(){
    running = false; closePops(); closeModal(); hideNotice();
    $('#prologue').classList.remove('on'); $('#nameScreen').classList.remove('on'); $('#report').classList.remove('on');
    const r = $('#receipt'); if(r) r.classList.remove('on');
    D = freshDay(); renderHUD(); renderTasks(); renderPOS();
    const cont = $('#tContinue'), ok = canContinue();
    cont.disabled = !ok;
    $('#tContinueInfo').textContent = ok ? `${S.day}일차 · ${won(S.fund)}` : '저장된 기록이 없어요';
    $('#titleScreen').classList.add('on');
  }
  $('#titleScreen').addEventListener('click', e=>e.stopPropagation());
  $('#tStart').addEventListener('click', ()=>{
    sfx.ding(); $('#titleScreen').classList.remove('on');
    const st = S.settings; S = freshState(); S.settings = st; save();
    $('#manager').className = 'sprite'; managerBusy = false;
    showPrologue();
  });
  $('#tContinue').addEventListener('click', ()=>{
    if(!canContinue()) return;
    sfx.ding(); $('#titleScreen').classList.remove('on');
    beginDay();
  });
  $('#tSettings').addEventListener('click', ()=>{ sfx.click(); settings(); });
  (function boot(){
    const saved = load();
    if(saved){ S = saved; S.settings = S.settings || {sound:true, speed:1}; }
    showTitle();
  })();
})();

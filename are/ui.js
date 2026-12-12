// Meny, pistkarta med ruttplanering, utmaningar, statistik, inställningar, guide och minikarta.
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const km = m => (m / 1000).toFixed(m < 10000 ? 1 : 0).replace('.', ',');
const LIFTTYPE = { cable_car: 'Kabinbana (pendelbana)', gondola: 'Gondolbana', chair_lift: 'Stollift', 't-bar': 'Släplift med ankare', platter: 'Släplift med tallrik', drag_lift: 'Släplift', magic_carpet: 'Rullband', funicular: 'Bergbana' };
const COLORORDER = { green: 0, blue: 1, red: 2, black: 3, free: 4 };

export function createUI(W) {
  const $ = s => document.querySelector(s);
  const { RUNS, lifts, data, progress, audio, sky, S, SET, COLORS, LEVEL, fmtTime, fmtNum, hLin, WX, WZ, coarse, actions } = W;
  const menu = $('#menu'), tabsEl = $('#tabs'), resumeBtn = $('#resume'), dlg = $('#dlg');
  let open = false, dlgOpen = false, tab = 'play';
  const vRun = { green: 7, blue: 8.5, red: 9.5, black: 9.5, free: 7 };
  const runLabel = r => (r.ref && /^\d+$/.test(r.ref) ? r.ref + ' ' : '') + r.name;
  const kab = lifts.find(l => l.type === 'cable_car');
  const firstRun = RUNS.find(r => r.name === 'Åreleden Högzon') || RUNS.find(r => r.color === 'blue') || RUNS[0];
  const peak = data.pois.find(p => p.k === 'peak' && p.n === 'Åreskutan');

  // ================= flikar =================
  tabsEl.addEventListener('click', e => { const b = e.target.closest('button[data-tab]'); if (b) { audio.fx.click(); setTab(b.dataset.tab); } });
  function setTab(t) {
    tab = t;
    tabsEl.querySelectorAll('button').forEach(b => b.setAttribute('aria-selected', b.dataset.tab === t));
    document.querySelectorAll('.panel').forEach(p => p.classList.toggle('on', p.dataset.panel === t));
    render();
    if (t === 'map') { tutorial('map'); requestAnimationFrame(() => { sizeMap(); drawMap(); }); }
  }
  function render() {
    if (tab === 'play') renderPlay(); else if (tab === 'chal') renderChal(); else if (tab === 'stats') renderStats(); else if (tab === 'set') renderSet(); else if (tab === 'about') renderAbout();
  }
  resumeBtn.addEventListener('click', () => { audio.init(); audio.fx.ok(); if (W.started) hide(); else actions.startRun(firstRun); });
  $('#menuBtn').addEventListener('click', () => show());
  $('#mini').addEventListener('click', () => show('map'));
  addEventListener('pointerdown', () => audio.init(), { once: false, passive: true });
  addEventListener('keydown', () => audio.init(), { passive: true });

  function show(t) {
    open = true; menu.classList.remove('hide'); document.body.classList.add('inmenu'); resumeBtn.textContent = W.started ? 'Fortsätt åka' : 'Börja åka';
    setTab(t || tab);
  }
  function hide() { open = false; menu.classList.add('hide'); document.body.classList.remove('inmenu'); W.started = true; audio.init(); }
  const isOpen = () => open || dlgOpen;

  // ================= Åk =================
  const flt = { c: 'all', lifts: true, unexpl: false };
  function dailyCard(big) {
    const d = progress.daily(), pct = Math.round(d.p / d.target * 100);
    const run = d.t === 'time' ? RUNS.find(r => r.key === d.run) : null;
    return `<div class="card"><h3 style="margin:0 0 6px">Dagens utmaning${progress.P.streak.n > 1 ? ' · ' + progress.P.streak.n + ' dagar i rad' : ''}</h3>
      <div style="font:700 ${big ? 26 : 21}px/1.15 'Barlow Condensed',sans-serif">${esc(d.text)}</div>
      <div class="bar"><i style="width:${d.done ? 100 : pct}%"></i></div>
      <div style="font-size:13px;color:var(--mute);margin-top:6px">${d.done ? 'Klar för i dag. Ny utmaning i morgon.' : d.t === 'time' ? 'Gäller en hel åkning med tidtagning' : fmtNum(d.p) + ' av ' + fmtNum(d.target)}</div>
      ${run && !d.done ? `<button class="btn small" style="margin-top:10px" data-run="${esc(run.key)}">Åk ${esc(run.name)}</button>` : ''}</div>`;
  }
  function renderPlay() {
    const P = progress.P, el = document.querySelector('[data-panel=play]');
    const areas = data.areas.slice().reverse();
    let rowsHtml = '';
    for (const a of areas) {
      const rs = RUNS.filter(r => r.area === a && (flt.c === 'all' || r.color === flt.c) && (!flt.unexpl || !progress.isExplored(r))).sort((x, y) => COLORORDER[x.color] - COLORORDER[y.color] || x.name.localeCompare(y.name, 'sv'));
      const ls = flt.lifts && flt.c === 'all' && !flt.unexpl ? lifts.filter(l => l.area === a) : [];
      if (!rs.length && !ls.length) continue;
      const all = RUNS.filter(r => r.area === a), ex = all.filter(r => progress.isExplored(r)).length;
      rowsHtml += `<div class="area"><h3><span>${esc(a)}</span><span>${ex} av ${all.length} utforskade</span></h3><div class="rows">`;
      for (const r of rs) {
        const b = P.best[r.key], f = progress.explFrac(r);
        rowsHtml += `<button class="row" data-run="${esc(r.key)}"><i class="sw" style="background:${COLORS[r.color]}"></i><span><span class="n">${esc(runLabel(r))}</span><span class="m">${LEVEL[r.color]} · ${km(r.len)} km · ${r.drop} m fall${r.groomed ? '' : ' · opreparerad'}</span></span><span class="r${f >= 0.85 ? ' ok' : ''}">${b ? fmtTime(b) : f >= 0.85 ? 'Utforskad' : f > 0 ? Math.round(f * 100) + ' %' : ''}</span></button>`;
      }
      for (const l of ls) rowsHtml += `<button class="row lift${l.open ? '' : ' closed'}" data-lift="${esc(l.key)}"><i class="sw"></i><span><span class="n">${esc(l.label)}</span><span class="m">${LIFTTYPE[l.type] || 'Lift'} · ${l.open ? 'öppen' : l.why.toLowerCase()}</span></span><span class="r">${l.hb - l.ha} m</span></button>`;
      rowsHtml += '</div></div>';
    }
    const chip = (c, t) => `<button data-c="${c}" aria-pressed="${flt.c === c}">${c !== 'all' ? `<i class="sw" style="background:${COLORS[c]}"></i>` : ''}${t}</button>`;
    el.innerHTML = `<div class="cols"><div>
      ${dailyCard(false)}
      <h3>Snabbstart</h3>
      <div class="quick">
        ${W.started ? `<button data-act="resume"><span><span class="n">Fortsätt åka</span><span class="m">Där du var</span></span><span>›</span></button>` : `<button data-run="${esc(firstRun.key)}"><span><span class="n">Första åket: ${esc(firstRun.name)}</span><span class="m">${LEVEL[firstRun.color]} · ${km(firstRun.len)} km från ${fmtNum(firstRun.top)} m ö.h.</span></span><span>›</span></button>`}
        ${kab ? `<button data-lift="${esc(kab.key)}"><span><span class="n">${esc(kab.name)} från Åre torg</span><span class="m">${LIFTTYPE[kab.type]} · ${km(kab.len)} km · ${kab.ha} → ${kab.hb} m ö.h.</span></span><span>›</span></button>` : ''}
        ${peak ? `<button data-act="peak"><span><span class="n">Toppen av Åreskutan</span><span class="m">${peak.ele || peak.h} m ö.h. · åk vart du vill</span></span><span>›</span></button>` : ''}
        <button data-act="park"><span><span class="n">Snowpark</span><span class="m">3 hopp · box och rails · halfpipe</span></span><span>›</span></button>
      </div>
      <p class="lede" style="margin-top:14px;font-size:14px">Du har utforskat ${progress.exploredCount()} av ${progress.runs.length} backar. En backe räknas som utforskad när du åkt 85 % av den. Klockan startar när du åker ut från backens start och stannar vid målet.</p>
    </div><div>
      <h2>Backar och liftar</h2>
      <div class="chips" id="flt">${chip('all', 'Alla')}${chip('green', 'Grön')}${chip('blue', 'Blå')}${chip('red', 'Röd')}${chip('black', 'Svart')}${chip('free', 'Offpist')}
        <button data-t="unexpl" aria-pressed="${flt.unexpl}">Ej utforskade</button><button data-t="lifts" aria-pressed="${flt.lifts}">Liftar</button></div>
      ${rowsHtml || '<p class="lede">Inga backar matchar filtret.</p>'}
    </div></div>`;
  }
  function onPanelClick(e) {
    const b = e.target.closest('button'); if (!b) return;
    audio.init(); audio.fx.click();
    if (b.dataset.run) { const r = RUNS.find(x => x.key === b.dataset.run); if (r) actions.startRun(r); return; }
    if (b.dataset.lift) { const l = lifts.find(x => x.key === b.dataset.lift); if (l) actions.startLift(l); return; }
    if (b.dataset.c) { flt.c = b.dataset.c; renderPlay(); return; }
    if (b.dataset.t) { flt[b.dataset.t] = !flt[b.dataset.t]; renderPlay(); return; }
    const a = b.dataset.act;
    if (a === 'resume') hide();
    else if (a === 'park') actions.startPark();
    else if (a === 'peak' && peak) actions.startAt(peak.x + 40, peak.z + 60, 'Åreskutan ' + (peak.ele || peak.h) + ' m');
  }
  document.querySelector('[data-panel=play]').addEventListener('click', onPanelClick);
  document.querySelector('[data-panel=chal]').addEventListener('click', onPanelClick);

  // ================= Utmaningar =================
  function renderChal() {
    const A = progress.achievements(), n = A.filter(a => a.done).length;
    document.querySelector('[data-panel=chal]').innerHTML = `<div class="wrap">
      <div class="cols"><div>${dailyCard(true)}<p class="lede" style="margin-top:12px;font-size:14px">En ny utmaning varje dag, samma för alla som spelar samma datum. Klarar du flera dagar i rad byggs en svit upp.</p></div>
      <div><h2>Utmärkelser · ${n} av ${A.length}</h2><div class="ach">${A.map(a => {
        const pr = a.prog && !a.done ? `<div class="bar"><i style="width:${Math.min(100, a.prog[0] / a.prog[1] * 100)}%"></i></div><p>${fmtNum(Math.min(a.prog[0], a.prog[1]))} av ${fmtNum(a.prog[1])}</p>` : '';
        return `<div class="card${a.done ? ' done' : ''}"><b>${esc(a.name)}</b><p>${esc(a.desc)}</p>${pr}</div>`; }).join('')}</div></div></div></div>`;
  }

  // ================= Statistik =================
  let resetArm = 0;
  function renderStats() {
    const P = progress.P, h = Math.floor(P.play / 3600), m = Math.floor(P.play / 60) % 60;
    const st = (v, l) => `<div class="card"><div class="v">${v}</div><div class="l">${l}</div></div>`;
    const areaRows = data.areas.slice().reverse().map(a => { const all = RUNS.filter(r => r.area === a), ex = all.filter(r => progress.isExplored(r)).length; return `<tr><td>${esc(a)}</td><td class="num">${all.length}</td><td class="num">${ex}</td><td class="num">${Math.round(ex / all.length * 100)} %</td></tr>`; }).join('');
    const recs = Object.keys(P.best).map(k => ({ r: RUNS.find(r => r.key === k), t: P.best[k], n: P.runsDone[k] || 0 })).filter(x => x.r).sort((a, b) => a.r.name.localeCompare(b.r.name, 'sv'));
    const days = Object.keys(P.days).sort().reverse().slice(0, 7).map(k => { const d = P.days[k]; return `<tr><td>${k}</td><td class="num">${fmtNum(d.vert)}</td><td class="num">${Math.round(d.top)}</td><td class="num">${Object.keys(d.runs).length}</td><td class="num">${Object.keys(d.lifts).length}</td></tr>`; }).join('');
    document.querySelector('[data-panel=stats]').innerHTML = `<div class="wrap">
      <div class="stats">${st(km(P.dist) + ' km', 'Åkt sträcka')}${st(fmtNum(P.vert) + ' m', 'Höjdmeter utför')}${st(Math.round(P.top) + ' km/h', 'Toppfart')}${st(P.maxAir.toFixed(1).replace('.', ',') + ' s', 'Längsta luftfärd')}
      ${st(fmtNum(P.lifts), 'Liftåk')}${st(Object.keys(P.liftSet).length + ' / ' + lifts.length, 'Olika liftar')}${st(progress.exploredCount() + ' / ' + progress.runs.length, 'Utforskade backar')}${st(fmtNum(P.maxH || 0) + ' m', 'Högsta punkt')}
      ${st(fmtNum(P.longest || 0) + ' m', 'Längsta svep utan lift')}${st(P.flips, 'Landade volter')}${st(fmtNum(P.park), 'Bästa parkpass')}${st((h ? h + ' h ' : '') + m + ' min', 'Speltid')}</div>
      <div class="cols" style="margin-top:20px;max-width:none"><div><h3>Utforskat per område</h3><table><tr><th>Område</th><th class="num">Backar</th><th class="num">Utforskade</th><th class="num"></th></tr>${areaRows}</table>
        <h3 style="margin-top:22px">Senaste dagarna</h3>${days ? `<table><tr><th>Datum</th><th class="num">Höjdm</th><th class="num">Topp</th><th class="num">Backar</th><th class="num">Liftar</th></tr>${days}</table>` : '<p class="lede">Inga åkdagar än.</p>'}</div>
      <div><h3>Rekord</h3>${recs.length ? `<table><tr><th>Backe</th><th class="num">Bästa tid</th><th class="num">Åk</th></tr>${recs.map(x => `<tr><td><i class="sw" style="background:${COLORS[x.r.color]};margin-right:8px;vertical-align:-1px"></i>${esc(runLabel(x.r))}</td><td class="num">${fmtTime(x.t)}</td><td class="num">${x.n}</td></tr>`).join('')}</table>` : '<p class="lede">Åk en backe hela vägen från start till mål för att sätta ett rekord.</p>'}
        <h3 style="margin-top:22px">Sparad data</h3><p class="lede" style="font-size:14px">Allt sparas bara i den här webbläsaren.</p><button class="btn small" id="resetP">${resetArm ? 'Tryck igen för att radera allt' : 'Nollställ statistik och rekord'}</button></div></div></div>`;
    $('#resetP').onclick = () => { if (!resetArm) { resetArm = 1; renderStats(); setTimeout(() => { resetArm = 0; if (tab === 'stats') renderStats(); }, 4000); return; } resetArm = 0; progress.reset(); audio.fx.fail(); renderStats(); notify('Statistiken är nollställd'); };
  }

  // ================= Inställningar =================
  const TIMES = [['auto', 'Dagen går'], ['morgon', 'Morgon'], ['formiddag', 'Förmiddag'], ['middag', 'Mitt på dagen'], ['eftermiddag', 'Eftermiddag'], ['kvall', 'Kväll']];
  const WXOPT = [['auto', 'Växlar'], ['klart', 'Klart'], ['moln', 'Växlande moln'], ['mulet', 'Mulet'], ['toppmoln', 'Moln på toppen'], ['snofall', 'Snöfall'], ['blast', 'Hård vind']];
  const KEYS = [['← →', 'Svänga (även A och D)'], ['↑', 'Huka och staka'], ['↓', 'Bromsa'], ['Space', 'Hoppa'], ['↑ ↓ i luften', 'Volt framåt och bakåt'], ['← → i luften', 'Spin'], ['håll Space i luften', 'Grab'], ['E', 'Åk liften'], ['R', 'Tillbaka en bit'], ['C', 'Byt kamera'], ['M', 'Pistkarta'], ['Esc', 'Meny']];
  const KEYS_TOUCH = [['dra vänster tumme', 'Svänga'], ['HUKA', 'Huka och staka'], ['BROMS', 'Bromsa'], ['HOPP', 'Hoppa'], ['HUKA / BROMS i luften', 'Volt framåt och bakåt'], ['dra i luften', 'Spin'], ['LIFT', 'Åk liften'], ['minikartan', 'Pistkarta']];
  function renderSet() {
    const seg = (id, opts, cur) => `<div class="seg" data-seg="${id}">${opts.map(([k, t]) => `<button data-k="${k}" aria-pressed="${cur === k}">${t}</button>`).join('')}</div>`;
    const sl = (k, t) => `<label class="lab" for="v_${k}">${t}</label><input type="range" id="v_${k}" data-vol="${k}" min="0" max="1" step="0.05" value="${audio.vol[k]}">`;
    document.querySelector('[data-panel=set]').innerHTML = `<div class="wrap"><div class="set">
      <span class="lab">Grafik</span>${seg('q', [['high', 'Hög'], ['medium', 'Mellan'], ['low', 'Låg']], W.qKey)}
      <p class="help">Byte laddar om sidan. Lägre nivå ger kortare siktavstånd för träd, grövre bergsskuggor och färre andra åkare.</p>
      ${sl('master', 'Huvudvolym')}${sl('sfx', 'Effekter')}${sl('amb', 'Miljöljud')}${sl('ui', 'Gränssnitt')}
      <span class="lab">Tid på dygnet</span>${seg('time', TIMES, SET.time)}
      <p class="help">”Dagen går” låter klockan gå 20 gånger snabbare än verkligheten, från morgon till liftarna stänger 16:30. Solen följer sin riktiga bana över Åre i mitten av mars.</p>
      <span class="lab">Väder</span>${seg('wx', WXOPT, SET.weather)}
      <p class="help">Vädret är spelets simulering, inte en prognos. Vid hård vind stängs de högsta liftarna.</p>
      <span class="lab">Kamerarörelse</span>${seg('motion', [['1', 'Full'], ['0', 'Lugn']], SET.motion ? '1' : '0')}
      <p class="help">Lugn tar bort fartzoomen och gör kameran mjukare.</p>
      <span class="lab">Guide för nya åkare</span>${seg('guide', [['1', 'Visa'], ['0', 'Dölj']], SET.guide ? '1' : '0')}
      <span class="lab"></span><div><button class="btn small" id="tutAgain">Visa guiden från början</button></div>
      <span class="lab">Styrning</span><div class="keys">${(W.coarse ? KEYS_TOUCH : KEYS).map(([k, t]) => `<div><kbd>${k}</kbd><span>${t}</span></div>`).join('')}</div>
      <p class="help">Under åket visas inga kontroller. Vid en lift står det vad du ska trycka.</p>
    </div></div>`;
  }
  const setPanel = document.querySelector('[data-panel=set]');
  setPanel.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; audio.init(); audio.fx.click();
    if (b.id === 'tutAgain') { tut.i = 0; W.store.set('are3-tut', 0); SET.guide = true; W.saveSet(); notify('Guiden visas när du åker'); renderSet(); return; }
    const sg = b.parentElement.dataset.seg, k = b.dataset.k; if (!sg) return;
    if (sg === 'q') { if (k !== W.qKey) actions.setQuality(k); return; }
    if (sg === 'time') { SET.time = k; actions.applyTimeSetting(); }
    if (sg === 'wx') { SET.weather = k; actions.applyWeatherSetting(); }
    if (sg === 'motion') SET.motion = k === '1';
    if (sg === 'guide') SET.guide = k === '1';
    W.saveSet(); renderSet();
  });
  setPanel.addEventListener('input', e => { const k = e.target.dataset.vol; if (k) audio.setVol(k, +e.target.value); });
  setPanel.addEventListener('change', e => { if (e.target.dataset.vol) audio.fx.click(); });

  // ================= Om datan =================
  function renderAbout() {
    const nEat = data.pois.filter(p => p.k === 'eat').length, nHot = data.pois.filter(p => p.k === 'hotel').length, nPyl = lifts.reduce((a, l) => a + l.pyl.length, 0);
    const wOSM = RUNS.filter(r => r.width).length, pe = data.meta.pisteEdges || {}, rMeas = RUNS.filter(r => r.em && /[123]/.test(r.em)).length;
    const pct = v => (Math.round(v * 1000) / 10).toLocaleString('sv-SE');
    document.querySelector('[data-panel=about]').innerHTML = `<div class="wrap about">
      <h2>Vad är verkligt och vad är uppskattat</h2>
      <p>Spelvärlden täcker ${km(WX)} × ${km(WZ)} km, från Duved i väster till Björnen och Copperhill i öster, i skala 1:1. Allt nedan kommer från öppna källor som lästes in när spelet byggdes, inte i realtid.</p>
      <h3>Från verkliga data</h3><ul>
        <li><b>Terrängen:</b> Copernicus DEM GLO-30 (30 m), omsamplad till 15 m. Högsta punkt i modellen är 1 417 m, mot Åreskutans officiella 1 420 m. Åresjöns yta ligger på 372 m. Längre bort syns omgivande fjäll ut till 26 km.</li>
        <li><b>Skog och trädhöjd:</b> Meta och WRI:s trädhöjdskarta (1 m upplösning). Andelen skog i varje 10 m-ruta är andelen av ytan med träd på minst 2 m, och träden i spelet får rutans uppmätta höjd (90:e percentilen). <b>Sjöar, kalfjäll och bebyggelse:</b> ESA WorldCover 2021 (10 m).</li>
        <li><b>Backarnas kanter:</b> uppmätta där skogen tar vid, i profiler tvärs backen i trädhöjdskartan. ${rMeas} av ${RUNS.length} backar har uppmätta kanter på åtminstone en sträcka. ${pe.points ? pct(pe.bothMeasured / pe.points) + ' % av punkterna längs backarna har båda kanterna uppmätta' : ''}${pe.medianMeasuredWidth ? ', och där är medianbredden ' + pe.medianMeasuredWidth + ' m' : ''}. Bredden varierar alltså längs backen som i verkligheten.</li>
        <li><b>${lifts.length} liftar</b> med namn, nummer, typ och sträckning från OpenStreetMap. Kapacitet, platser per stol och åktid där de finns taggade. ${nPyl} stolplägen från OpenStreetMap.</li>
        <li><b>${RUNS.length} namngivna nedfarter</b> med svårighetsgrad, preparering och mittlinje från OpenStreetMap, plus ${data.links.length} namnlösa förbindelser. Fallhöjd och lutning är uträknade ur höjddata längs linjen.</li>
        <li><b>${fmtNum(data.buildings.length)} byggnader</b> med läge, storlek och riktning från OpenStreetMap och Microsofts byggnadsdata (via Overture Maps). Våningsantal där det är taggat.</li>
        <li><b>Vägar och järnvägen</b> (Mittbanan) från OpenStreetMap. <b>Toppar</b> med namn och höjd, <b>${nEat} restauranger och caféer</b> och <b>${nHot} hotell och boenden</b> från OpenStreetMap och Overture Maps.</li>
        <li><b>Snowparkens läge</b> (SkiStar Snow Park vid Bräckeliften) från OpenStreetMap.</li>
        <li><b>Solens bana:</b> uträknad för Åres latitud i mitten av mars. Bergens skuggor räknas fram ur höjddatan medan solen rör sig.</li></ul>
      <h3>Uppskattat eller påhittat</h3><ul>
        <li>Backarnas bredd där ingen skog kantar dem (på kalfjället och i öppna partier): ${wOSM ? 'taggad i OpenStreetMap för ' + wOSM + ' backar, annars ' : ''}uppskattad efter svårighetsgrad (26–38 m). Den uppmätta kanten är där skogen börjar; den preparerade ytan kan i verkligheten vara något smalare.</li>
        <li>Husens höjd där våningar saknas, takform, färger, fasader, fönster, balkonger och skorstensrök (läge och grundyta är verkliga). Enskilda träds exakta lägen (slumpade inom skogen; tätheten och höjden följer trädhöjdskartan) och trädslaget (gran, tall eller björk, uppskattat efter höjd över havet och trädhöjd).</li>
        <li>Snöns ytstruktur: manchesterns räfflor (cirka 2,5 cm), pistmaskinens drag (cirka 6 m), andra åkares spår, vindpackad snö och isfläckar är typiska mönster, inte uppmätta. Isfläckarna påverkar också greppet.</li>
        <li>Åkaren, kläderna och utrustningen är gjorda i koden. Ljuden är syntetiserade.</li>
        <li>Liftstolpar där OpenStreetMap saknar dem, stolparnas höjd, stationshusens utseende och liftvagnarnas form. Hastighet där åktid saknas (typvärden per lifttyp).</li>
        <li><b>Öppettider 08:30–16:30, vindstängningar, väder, andra åkare, liftköer och pistmaskiner</b> är spelets simulering. Spelet visar inte verklig driftstatus eller verkligt väder.</li>
        <li>Snowparkens hopp, rails och halfpipe är påhittade.</li>
        <li>Snödjup visas inte. Nysnö från spelets snöfall gör däremot lössnön utanför pisten djupare och trögare.</li></ul>
      <h3>Källor och licenser</h3><ul>
        <li>Höjddata: Copernicus DEM GLO-30. © DLR e.V. 2010–2014 och © Airbus Defence and Space GmbH 2014–2018, tillhandahållet under COPERNICUS av Europeiska unionen och ESA.</li>
        <li>Marktäcke: © ESA WorldCover project 2021 / innehåller modifierade Copernicus Sentinel-data (2021) bearbetade av ESA WorldCover consortium. Licens CC BY 4.0.</li>
        <li>Trädhöjd: Meta och World Resources Institute (WRI), High Resolution Canopy Height Maps (Tolan m.fl. 2024). Licens CC BY 4.0. Omsamplad till 1 m och 10 m.</li>
        <li>Liftar, backar, byggnader, vägar och platser: © OpenStreetMap contributors, licens ODbL 1.0, hämtat via Overture Maps Foundation (release 2026-11-18.0). Spelets kartfil (are.json) är en härledd databas och omfattas av ODbL.</li>
        <li>Platser (restauranger, hotell): Overture Maps Foundation, CDLA Permissive 2.0. Byggnader: även Microsoft ML Building Footprints (ODbL).</li>
        <li>3D-motor: three.js (MIT). Typsnitt: Barlow och Barlow Condensed (SIL Open Font License).</li></ul>
    </div>`;
  }

  // ================= notiser =================
  const notesEl = $('#notes');
  function notify(t, sub) {
    const n = document.createElement('div'); n.className = 'note'; const b = document.createElement('b'); b.textContent = t; n.appendChild(b); if (sub) n.appendChild(document.createTextNode(sub));
    notesEl.prepend(n); while (notesEl.children.length > 3) notesEl.lastChild.remove();
    setTimeout(() => { n.classList.add('out'); setTimeout(() => n.remove(), 450); }, 4800);
  }

  // ================= guide =================
  const tut = { i: +W.store.get('are3-tut', 0) || 0, t: 0, steer: 0, tuck: 0 };
  const TUT = [
    coarse ? 'Dra med vänster tumme åt sidorna för att svänga.' : 'Sväng med ← och → (eller A och D).',
    coarse ? 'Håll HUKA för mer fart och BROMS för att sakta in.' : 'Håll ↑ för att huka och få fart. ↓ bromsar.',
    coarse ? 'Tryck HOPP för att hoppa. I luften gör HUKA och BROMS volter.' : 'Hoppa med Space. I luften gör ↑ och ↓ volter.',
    'Åk till en liftstation och tryck ' + (coarse ? 'LIFT' : 'E') + ' när knappen visas.',
    'Öppna pistkartan via ' + (coarse ? 'minikartan' : 'M eller minikartan') + '. Där kan du planera en rutt till vilken backe som helst.'
  ];
  const coachEl = $('#coach');
  $('#coachSkip').addEventListener('click', () => { tut.i = TUT.length; W.store.set('are3-tut', tut.i); coachEl.style.display = 'none'; });
  function tutorial(ev) {
    const need = ['steer', 'tuck', 'air', 'lift', 'map'][tut.i];
    if (ev === need) { tut.i++; W.store.set('are3-tut', tut.i); if (tut.i < TUT.length) audio.fx.ok(); else notify('Guiden klar', 'Lycka till i backen'); }
  }

  // ================= dagens slut =================
  function dayOver(d) {
    dlgOpen = true; dlg.style.display = 'flex';
    const st = (v, l) => `<div class="card"><div class="v">${v}</div><div class="l">${l}</div></div>`;
    dlg.firstElementChild.innerHTML = `<h2>Liftarna har stängt</h2><p class="lede" style="margin:0">Klockan är ${sky.fmtClock()}. Så här gick dagen:</p>
      <div class="stats">${st(km(d.dist) + ' km', 'Sträcka')}${st(fmtNum(d.vert) + ' m', 'Höjdmeter')}${st(Math.round(d.top) + ' km/h', 'Toppfart')}${st(d.runs + ' / ' + d.lifts, 'Backar i mål / liftåk')}</div>
      <div class="acts"><button class="btn primary" id="newDay">Ny dag</button><button class="btn" id="stay">Stanna i kvällsljuset</button></div>`;
    $('#newDay').onclick = () => { dlgOpen = false; dlg.style.display = 'none'; W.newDay(); notify('En ny dag i Åre', sky.weatherName() + ', liftarna öppnar 08:30'); };
    $('#stay').onclick = () => { dlgOpen = false; dlg.style.display = 'none'; };
  }

  // ================= kartbild (terrängskuggning) =================
  const BW = Math.round(WX / 10) + 1, BH = Math.round(WZ / 10);
  const base = document.createElement('canvas'); base.width = BW; base.height = BH;
  {
    const g = base.getContext('2d'), im = g.createImageData(BW, BH), px = im.data, L = [-0.5, 0.62, -0.6], ll = Math.hypot(...L);
    const rowH = new Float32Array(BW + 2), prevRow = new Float32Array(BW);
    for (let j = 0; j < BH; j++) {
      const z = (j + 0.5) * WZ / BH;
      for (let i = 0; i < BW; i++) {
        const x = (i + 0.5) * WX / BW, h = hLin(x, z), hx = hLin(x + 10, z) - hLin(x - 10, z), hz = hLin(x, z + 10) - hLin(x, z - 10);
        const nx = -hx / 20, nz = -hz / 20, nl = Math.hypot(nx, 1, nz), sh = (nx * L[0] + L[1] + nz * L[2]) / nl / ll;
        const li = W.lidx(x, z), f = W.landPx[li] / 255, bu = W.landPx[li + 1] / 255, wat = W.landPx[li + 2] === 255, rock = wat ? 0 : W.landPx[li + 2] / 255;
        const k = Math.max(0.42, Math.min(1.1, 0.42 + 0.72 * sh));
        let r = 246, gg = 248, b = 251;
        const fo = f * 0.8; r += (118 - r) * fo; gg += (146 - gg) * fo; b += (124 - b) * fo;
        r += (172 - r) * rock * 0.45; gg += (168 - gg) * rock * 0.45; b += (164 - b) * rock * 0.45;
        r += (214 - r) * bu * 0.55; gg += (206 - gg) * bu * 0.55; b += (194 - b) * bu * 0.55;
        r *= k * 0.97; gg *= k; b *= Math.min(1.12, k * 1.04 + 0.04);
        if (wat) { r = 172; gg = 203; b = 228; }
        // höjdkurvor var 20:e meter, tjockare var 100:e
        const c20 = Math.floor(h / 20);
        if (i > 0 && j > 0 && !wat) { const ca = Math.floor(rowH[i - 1] / 20), cb = Math.floor(prevRow[i] / 20); if (ca !== c20 || cb !== c20) { const major = Math.floor(h / 100) !== Math.floor(rowH[i - 1] / 100) || Math.floor(h / 100) !== Math.floor(prevRow[i] / 100); const a = major ? 0.32 : 0.13; r += (70 - r) * a; gg += (92 - gg) * a; b += (112 - b) * a; } }
        rowH[i] = h;
        const o = (j * BW + i) * 4; px[o] = r; px[o + 1] = gg; px[o + 2] = b; px[o + 3] = 255;
      }
      prevRow.set(rowH.subarray(0, BW));
    }
    g.putImageData(im, 0, 0);
  }

  // ================= vektorlager =================
  const bbox = pts => { let a = 1e9, b = 1e9, c = -1e9, d = -1e9; for (const p of pts) { if (p[0] < a) a = p[0]; if (p[1] < b) b = p[1]; if (p[0] > c) c = p[0]; if (p[1] > d) d = p[1]; } return [a, b, c, d]; };
  RUNS.forEach(r => r.bb = bbox(r.pts)); lifts.forEach(l => l.bb = bbox(l.pts)); data.links.forEach(l => l.bb = bbox(l.pts));
  const bigRoads = data.roads.filter(r => r.t === 'trunk' || r.t === 'tertiary' || r.t === 'rail' || r.t === 'unclassified');
  bigRoads.forEach(r => r.bb = bbox(r.pts));
  const peaks = data.pois.filter(p => p.k === 'peak'), places = data.pois.filter(p => p.k === 'place'), eats = data.pois.filter(p => p.k === 'eat'), hotels = data.pois.filter(p => p.k === 'hotel'), lakes = data.pois.filter(p => p.k === 'lake' && p.n);
  function path(g, pts, d0 = 0, d1 = Infinity, cum) {
    g.beginPath(); let st = false;
    for (let k = 0; k < pts.length; k++) { if (cum && (cum[k] < d0 - 8 || cum[k] > d1 + 8)) continue; const p = pts[k]; if (!st) { g.moveTo(p[0], p[1]); st = true; } else g.lineTo(p[0], p[1]); }
  }
  // vy: cx, cz = mittpunkt i världen, s = pixlar per meter
  function drawVectors(g, s, vb, opt) {
    const vis = bb => bb[2] > vb[0] && bb[0] < vb[2] && bb[3] > vb[1] && bb[1] < vb[3];
    g.lineCap = g.lineJoin = 'round';
    // vägar och järnväg
    if (opt.roads) for (const r of bigRoads) { if (!vis(r.bb)) continue; path(g, r.pts); if (r.t === 'rail') { g.strokeStyle = '#5b5f66'; g.lineWidth = 2 / s; g.setLineDash([6 / s, 4 / s]); g.stroke(); g.setLineDash([]); } else { g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = (r.t === 'trunk' ? 4 : 2.6) / s; g.stroke(); g.strokeStyle = r.t === 'trunk' ? '#e8b04a' : 'rgba(150,150,150,.9)'; g.lineWidth = (r.t === 'trunk' ? 2.6 : 1.2) / s; g.stroke(); } }
    // förbindelser
    for (const l of data.links) { if (!vis(l.bb)) continue; path(g, l.pts); g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 3.4 / s; g.stroke(); g.strokeStyle = l.color === 'link' ? '#7d8a98' : COLORS[l.color] || '#7d8a98'; g.lineWidth = 1.8 / s; g.stroke(); }
    // backar
    const rw = r => Math.max(opt.mini ? 2.6 : 2.4, Math.min(8, r.w2 * 2 * s * 0.45));
    for (const r of RUNS) { if (!vis(r.bb)) continue; const w = rw(r); path(g, r.pts); g.strokeStyle = 'rgba(255,255,255,.95)'; g.lineWidth = (w + 2.2) / s; g.stroke(); }
    for (const r of RUNS) { if (!vis(r.bb)) continue; const w = rw(r); path(g, r.pts); g.strokeStyle = COLORS[r.color]; g.lineWidth = w / s; if (!r.groomed) g.setLineDash([7 / s, 4 / s]); g.stroke(); g.setLineDash([]); if (opt.sel === r) { g.strokeStyle = 'rgba(11,31,58,.9)'; g.lineWidth = (w + 6) / s; g.globalAlpha = 0.35; g.stroke(); g.globalAlpha = 1; } }
    // liftar
    for (const l of lifts) {
      if (!vis(l.bb)) continue; path(g, l.pts);
      g.strokeStyle = 'rgba(255,255,255,.9)'; g.lineWidth = 4 / s; g.stroke();
      g.strokeStyle = l.open ? '#0b1f3a' : '#c0392b'; g.lineWidth = (opt.sel === l ? 3.4 : 2) / s; if (!l.open) g.setLineDash([5 / s, 3 / s]); g.stroke(); g.setLineDash([]);
      g.fillStyle = l.open ? '#0b1f3a' : '#c0392b';
      for (const p of [l.a, l.b]) { g.beginPath(); g.arc(p[0], p[1], 3.4 / s, 0, 7); g.fill(); }
    }
    // rutt
    if (route && route.pts.length > 1) { g.beginPath(); route.pts.forEach((p, k) => k ? g.lineTo(p[0], p[1]) : g.moveTo(p[0], p[1])); g.strokeStyle = '#fff'; g.lineWidth = 8 / s; g.stroke(); g.strokeStyle = '#7b3fbf'; g.lineWidth = 4.5 / s; g.stroke(); }
  }
  function drawLabels(g, s, toS, W2, H2, opt) {
    const on = (x, y) => x > -40 && y > -20 && x < W2 + 40 && y < H2 + 20;
    const txt = (t, x, y, font, col, halo = '#fff', align = 'center') => { g.font = font; g.textAlign = align; g.textBaseline = 'middle'; g.lineWidth = 3.2; g.strokeStyle = halo; g.strokeText(t, x, y); g.fillStyle = col; g.fillText(t, x, y); };
    const placed = [];
    const free = (x, y, w, h) => { for (const b of placed) if (Math.abs(b[0] - x) < (b[2] + w) / 2 && Math.abs(b[1] - y) < (b[3] + h) / 2) return false; placed.push([x, y, w, h]); return true; };
    for (const p of places) { const [x, y] = toS(p.x, p.z); if (on(x, y) && free(x, y, 90, 20)) txt(p.n.toUpperCase(), x, y, '700 15px "Barlow Condensed",sans-serif', '#0b1f3a'); }
    for (const p of peaks) { const [x, y] = toS(p.x, p.z); if (!on(x, y)) continue; g.fillStyle = '#3d3a37'; g.beginPath(); g.moveTo(x, y - 6); g.lineTo(x + 5, y + 3); g.lineTo(x - 5, y + 3); g.fill(); if (free(x, y + 12, 100, 16)) txt(p.n + ' ' + (p.ele || p.h), x, y + 13, '600 13px Barlow,sans-serif', '#2b2b2b'); }
    if (s > 0.12) for (const p of lakes) { const [x, y] = toS(p.x, p.z); if (on(x, y) && free(x, y, 80, 16)) txt(p.n, x, y, 'italic 500 13px Barlow,sans-serif', '#2e6a99', 'rgba(255,255,255,.7)'); }
    // liftnummer och namn
    for (const l of lifts) { const m = l.pts[Math.floor(l.pts.length / 2)], a = l.pts[0], b = l.pts[l.pts.length - 1]; const [x, y] = toS((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); if (!on(x, y)) continue; const t = s > 0.35 ? l.label : l.ref || (s > 0.2 ? l.name : ''); if (t && free(x, y, t.length * 6.5 + 10, 16)) { g.font = '700 12px "Barlow Condensed",sans-serif'; const w = g.measureText(t).width + 8; g.fillStyle = l.open ? '#0b1f3a' : '#c0392b'; g.fillRect(x - w / 2, y - 8, w, 16); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(t, x, y + 0.5); } }
    // backnamn
    if (s > 0.16) for (const r of RUNS) { const p = r.pts[Math.floor(r.pts.length * 0.45)]; const [x, y] = toS(p[0], p[1]); if (!on(x, y)) continue; const t = s > 0.3 ? runLabel(r) : r.ref && /^\d+$/.test(r.ref) ? r.ref : ''; if (t && free(x, y, t.length * 6.2 + 6, 15)) txt(t, x, y, '700 12.5px "Barlow Condensed",sans-serif', r.color === 'black' ? '#000' : COLORS[r.color]); }
    if (s > 0.28) for (const p of eats) { const [x, y] = toS(p.x, p.z); if (!on(x, y)) continue; g.fillStyle = '#7a3e1d'; g.fillRect(x - 4, y - 4, 8, 8); g.strokeStyle = '#fff'; g.lineWidth = 1.5; g.strokeRect(x - 4, y - 4, 8, 8); if (s > 0.5 && free(x + 8, y, p.n.length * 6 + 10, 15)) txt(p.n, x + 8, y, '600 12px Barlow,sans-serif', '#5c2d14', '#fff', 'left'); }
    if (s > 0.6) for (const p of hotels) { const [x, y] = toS(p.x, p.z); if (!on(x, y)) continue; g.fillStyle = '#5a6470'; g.fillRect(x - 3.5, y - 3.5, 7, 7); if (free(x + 7, y, p.n.length * 6 + 10, 15)) txt(p.n, x + 7, y, '500 11.5px Barlow,sans-serif', '#3a434d', '#fff', 'left'); }
  }
  function drawPlayer(g, x, y, yaw, r = 9) {
    g.save(); g.translate(x, y); g.rotate(-yaw + Math.PI);
    g.beginPath(); g.moveTo(0, -r * 1.2); g.lineTo(r * 0.8, r); g.lineTo(0, r * 0.45); g.lineTo(-r * 0.8, r); g.closePath();
    g.fillStyle = '#e03a2f'; g.fill(); g.lineWidth = 2.5; g.strokeStyle = '#fff'; g.stroke(); g.restore();
  }

  // ================= stor karta =================
  const mapC = $('#map'), mg = mapC.getContext('2d'), card = $('#card');
  const view = { cx: WX / 2, cz: WZ / 2, s: 0.1 }; let mw = 1, mh = 1, dpr = 1, fitted = false, sel = null, mapDirty = true;
  function sizeMap() {
    const b = $('#mapBox').getBoundingClientRect(); if (!b.width) return;
    dpr = Math.min(devicePixelRatio || 1, 2); mw = b.width; mh = b.height; mapC.width = Math.round(mw * dpr); mapC.height = Math.round(mh * dpr);
    if (!fitted) { fitted = true; view.s = Math.min(mw / WX, mh / WZ) * 0.98; view.cx = WX / 2; view.cz = WZ / 2; zoomTo(S.p.x, S.p.z, Math.max(view.s, 0.22)); }
    mapDirty = true;
  }
  const clampView = () => { const sMin = Math.min(mw / WX, mh / WZ) * 0.9; view.s = Math.max(sMin, Math.min(3, view.s)); view.cx = Math.max(0, Math.min(WX, view.cx)); view.cz = Math.max(0, Math.min(WZ, view.cz)); };
  function zoomTo(x, z, s) { view.cx = x; view.cz = z; if (s) view.s = s; clampView(); mapDirty = true; }
  function drawMap() {
    if (!open || tab !== 'map') return; mapDirty = false;
    const g = mg, s = view.s; g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#dfe6ec'; g.fillRect(0, 0, mapC.width, mapC.height);
    const ox = mw / 2 - view.cx * s, oz = mh / 2 - view.cz * s;
    g.setTransform(dpr * s, 0, 0, dpr * s, dpr * ox, dpr * oz);
    g.imageSmoothingEnabled = true; g.drawImage(base, 0, 0, WX, WZ);
    const vb = [-ox / s, -oz / s, (mw - ox) / s, (mh - oz) / s];
    drawVectors(g, s, vb, { roads: s > 0.12, sel });
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    const toS = (x, z) => [x * s + ox, z * s + oz];
    drawLabels(g, s, toS, mw, mh, {});
    if (W.started || true) { const [x, y] = toS(S.p.x, S.p.z); drawPlayer(g, x, y, S.yaw, 9); }
    g.font = '500 11px Barlow,sans-serif'; g.textAlign = 'right'; g.textBaseline = 'bottom'; g.fillStyle = 'rgba(11,31,58,.75)'; g.fillText('© OpenStreetMap contributors · Copernicus DEM · ESA WorldCover · Meta/WRI', mw - 10, mh - 6);
    // skalstock
    const target = 100 / s, steps = [50, 100, 200, 500, 1000, 2000, 5000]; const L = steps.find(v => v >= target * 0.8) || 5000, Lp = L * s;
    g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(mw - Lp - 22, mh - 44, Lp + 12, 22); g.fillStyle = '#0b1f3a'; g.fillRect(mw - Lp - 16, mh - 30, Lp, 3); g.font = '600 11px Barlow,sans-serif'; g.textAlign = 'center'; g.fillText(L >= 1000 ? L / 1000 + ' km' : L + ' m', mw - Lp / 2 - 16, mh - 31);
  }
  // pekare: dra för att panorera, nyp eller hjul för att zooma, klick för info
  const ptrs = new Map(); let downAt = null, pinch0 = null;
  mapC.addEventListener('pointerdown', e => { mapC.setPointerCapture(e.pointerId); ptrs.set(e.pointerId, [e.offsetX, e.offsetY]); downAt = { x: e.offsetX, y: e.offsetY, moved: 0 }; if (ptrs.size === 2) { const [a, b] = [...ptrs.values()]; pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), s: view.s }; } });
  mapC.addEventListener('pointermove', e => {
    if (!ptrs.has(e.pointerId)) return; const prev = ptrs.get(e.pointerId), dx = e.offsetX - prev[0], dy = e.offsetY - prev[1]; ptrs.set(e.pointerId, [e.offsetX, e.offsetY]);
    if (ptrs.size === 1) { view.cx -= dx / view.s; view.cz -= dy / view.s; if (downAt) downAt.moved += Math.abs(dx) + Math.abs(dy); }
    else if (ptrs.size === 2 && pinch0) { const [a, b] = [...ptrs.values()]; const d = Math.hypot(a[0] - b[0], a[1] - b[1]); zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, pinch0.s * d / pinch0.d / view.s); if (downAt) downAt.moved += 10; }
    clampView(); mapDirty = true;
  });
  const up = e => { const was = ptrs.has(e.pointerId); ptrs.delete(e.pointerId); if (ptrs.size < 2) pinch0 = null; if (was && downAt && downAt.moved < 6 && e.type === 'pointerup') pick(e.offsetX, e.offsetY); if (!ptrs.size) downAt = null; };
  mapC.addEventListener('pointerup', up); mapC.addEventListener('pointercancel', up);
  function zoomAt(px, py, f) { const wx = view.cx + (px - mw / 2) / view.s, wz = view.cz + (py - mh / 2) / view.s; view.s *= f; clampView(); view.cx = wx - (px - mw / 2) / view.s; view.cz = wz - (py - mh / 2) / view.s; clampView(); mapDirty = true; }
  mapC.addEventListener('wheel', e => { e.preventDefault(); zoomAt(e.offsetX, e.offsetY, Math.exp(-e.deltaY * 0.0015)); }, { passive: false });
  $('#zin').onclick = () => zoomAt(mw / 2, mh / 2, 1.5); $('#zout').onclick = () => zoomAt(mw / 2, mh / 2, 1 / 1.5); $('#zme').onclick = () => zoomTo(S.p.x, S.p.z, Math.max(view.s, 0.45));
  const segD = (x, z, pts) => { let bd = 1e9; for (let k = 0; k < pts.length - 1; k++) { const [x0, z0] = pts[k], [x1, z1] = pts[k + 1], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1, t = Math.max(0, Math.min(1, ((x - x0) * dx + (z - z0) * dz) / L2)); bd = Math.min(bd, Math.hypot(x0 + dx * t - x, z0 + dz * t - z)); } return bd; };
  function pick(px, py) {
    const x = view.cx + (px - mw / 2) / view.s, z = view.cz + (py - mh / 2) / view.s, tol = 12 / view.s;
    let best = null, bd = tol;
    for (const p of [...peaks, ...places, ...(view.s > 0.28 ? eats : []), ...(view.s > 0.6 ? hotels : [])]) { const d = Math.hypot(p.x - x, p.z - z); if (d < bd) { bd = d; best = { k: 'poi', o: p }; } }
    if (!best) { for (const l of lifts) { const d = segD(x, z, l.pts); if (d < bd) { bd = d; best = { k: 'lift', o: l }; } } for (const r of RUNS) { const d = segD(x, z, r.pts) - (best && best.k === 'lift' ? 4 / view.s : 0); if (d < bd) { bd = d; best = { k: 'run', o: r }; } } }
    audio.fx.click();
    if (!best) return showCard({ k: 'pt', x, z });
    showCard(best);
  }
  // ---------- infokort ----------
  let cardObj = null;
  function showCard(c) {
    cardObj = c; sel = c.k === 'run' || c.k === 'lift' ? c.o : null; mapDirty = true;
    let h = '<button class="x" aria-label="Stäng">×</button>';
    if (c.k === 'run') {
      const r = c.o, b = progress.P.best[r.key], f = progress.explFrac(r);
      let steep = 0; for (let k = 0; k + 3 < r.pts.length; k++) { const d = r.cum[k + 3] - r.cum[k]; if (d > 5) steep = Math.max(steep, (hLin(...r.pts[k]) - hLin(...r.pts[k + 3])) / d); }
      const avg = r.drop / r.len;
      h += `<h2>${esc(runLabel(r))}</h2><div class="k"><i class="sw" style="background:${COLORS[r.color]};border-color:rgba(0,0,0,.2);vertical-align:-1px;margin-right:6px"></i>${LEVEL[r.color]} · ${esc(r.area)}</div>
        <dl><dt>Längd</dt><dd>${km(r.len)} km</dd><dt>Fallhöjd</dt><dd>${r.drop} m (${fmtNum(r.top)} → ${fmtNum(r.top - r.drop)} m ö.h.)</dd>
        <dt>Lutning</dt><dd>snitt ${Math.round(Math.atan(avg) * 180 / Math.PI)}°, brantast ${Math.round(Math.atan(steep) * 180 / Math.PI)}°</dd>
        <dt>Underlag</dt><dd>${r.groomed ? 'Preparerad' : 'Opreparerad'}${r.mogul ? ', puckel' : ''}</dd>
        <dt>Rekord</dt><dd>${b ? fmtTime(b) : '–'}</dd><dt>Utforskad</dt><dd>${Math.round(f * 100)} %</dd></dl>
        <div class="acts"><button class="btn primary" data-a="run">Åk backen</button><button class="btn" data-a="route">Rutt hit</button></div>
        <p class="note2">Läge och svårighetsgrad: OpenStreetMap. Lutning beräknad ur höjddata.</p>`;
    } else if (c.k === 'lift') {
      const l = c.o, q = W.crowdQ ? W.crowdQ(l) : 0;
      h += `<h2>${esc(l.label)}</h2><div class="k">${LIFTTYPE[l.type] || 'Lift'} · ${esc(l.area)}</div>
        <dl><dt>Status</dt><dd style="color:${l.open ? '#1d7a36' : '#b03224'}">${esc(l.why)}</dd><dt>Längd</dt><dd>${km(l.len)} km</dd><dt>Höjd</dt><dd>${fmtNum(l.ha)} → ${fmtNum(l.hb)} m ö.h. (${l.hb - l.ha} m)</dd>
        <dt>Åktid</dt><dd>ca ${Math.max(1, Math.round(l.total / l.v / 60))} min${l.dur ? ' (OSM)' : ''}</dd>${l.occ ? `<dt>Platser</dt><dd>${l.occ} per ${l.type === 'chair_lift' ? 'stol' : l.type === 'gondola' ? 'gondol' : 'vagn'}</dd>` : ''}${l.cap ? `<dt>Kapacitet</dt><dd>${fmtNum(l.cap)} personer/h</dd>` : ''}
        ${l.queue ? `<dt>Kö</dt><dd>${q} ${q === 1 ? 'person' : 'personer'}</dd>` : ''}</dl>
        <div class="acts"><button class="btn primary" data-a="lift">Gå till liften</button><button class="btn" data-a="route">Rutt hit</button></div>
        <p class="note2">Sträckning, typ och tekniska data: OpenStreetMap. Status, öppettider och kö är spelets simulering.</p>`;
    } else if (c.k === 'poi') {
      const p = c.o, kind = { peak: 'Fjälltopp', place: 'Ort', eat: 'Restaurang eller café', hotel: 'Hotell eller boende', saddle: 'Pass', lake: 'Sjö' }[p.k] || '';
      h += `<h2>${esc(p.n)}</h2><div class="k">${kind}</div><dl><dt>Höjd</dt><dd>${fmtNum(p.ele || p.h)} m ö.h.${p.ele ? '' : ' (ur höjddata)'}</dd></dl>
        <div class="acts"><button class="btn primary" data-a="here">Börja här</button><button class="btn" data-a="route">Rutt hit</button></div><p class="note2">Namn och läge: OpenStreetMap / Overture Maps.</p>`;
    } else if (c.k === 'pt') {
      const li = W.lidx(c.x, c.z), f = W.landPx[li], wat = W.landPx[li + 2] === 255, bu = W.landPx[li + 1], ro = W.landPx[li + 2];
      const th = W.tradPx ? Math.round(W.tradPx[li] / 6) : 0;
      const kind = wat ? 'Sjö (isbelagd)' : bu > 120 ? 'Bebyggelse' : f > 120 ? 'Skog' + (th >= 2 ? ', träden cirka ' + th + ' m' : '') : ro > 120 ? 'Kalfjäll och sten' : 'Öppen terräng';
      h += `<h2>${fmtNum(hLin(c.x, c.z))} m ö.h.</h2><div class="k">${kind} · enligt ${f > 120 && !wat && bu <= 120 ? 'trädhöjdskartan' : 'WorldCover'}</div>
        <div class="acts" style="margin-top:10px"><button class="btn primary" data-a="here">Börja åka här</button><button class="btn" data-a="route">Rutt hit</button></div>`;
    } else if (c.k === 'route') {
      h += c.html;
    }
    card.innerHTML = h; card.style.display = 'block';
  }
  card.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; audio.fx.click();
    if (b.classList.contains('x')) { card.style.display = 'none'; sel = null; cardObj = null; mapDirty = true; return; }
    const c = cardObj, a = b.dataset.a; if (!c) return;
    if (a === 'run') actions.startRun(c.o);
    else if (a === 'lift') actions.startLift(c.o);
    else if (a === 'here') { const x = c.k === 'poi' ? c.o.x + 15 : c.x, z = c.k === 'poi' ? c.o.z + 15 : c.z; actions.startAt(x, z, c.k === 'poi' ? c.o.n : 'Fri åkning'); }
    else if (a === 'route') planTo(c);
    else if (a === 'go') hide();
    else if (a === 'clear') { route = null; routeEl.style.display = 'none'; card.style.display = 'none'; mapDirty = true; }
  });

  // ================= ruttplanering =================
  let G = null, route = null;
  function buildGraph() {
    const nodes = [];
    const node = (x, z) => { nodes.push({ x, z, h: hLin(x, z), out: [] }); return nodes.length - 1; };
    const edge = (a, b, cost, st) => nodes[a].out.push({ to: b, cost, st });
    RUNS.forEach(r => { r._s = node(...r.pts[0]); r._e = node(...r.pts[r.pts.length - 1]); });
    lifts.forEach(l => { l._b = node(...l.a); l._t = node(...l.b); edge(l._b, l._t, -1, { k: 'lift', l }); });
    const proj = (r, x, z) => { let bd = 1e9, bk = 0; for (let k = 0; k < r.pts.length; k++) { const d = Math.hypot(r.pts[k][0] - x, r.pts[k][1] - z); if (d < bd) { bd = d; bk = k; } } return { d: bd, along: r.cum[bk] }; };
    RUNS.forEach(o => {
      const ent = [{ d: 0, n: o._s }], ex = [{ d: o.len, n: o._e }];
      RUNS.forEach(r => { if (r === o) return; let p = proj(o, ...r.pts[r.pts.length - 1]); if (p.d < 30 && p.along < o.len - 20) ent.push({ d: p.along, n: r._e }); p = proj(o, ...r.pts[0]); if (p.d < 30 && p.along > 20 && p.along < o.len - 20) ex.push({ d: p.along, n: r._s }); });
      lifts.forEach(l => { let p = proj(o, ...l.b); if (p.d < 60 && p.along < o.len - 30) ent.push({ d: p.along, n: l._t }); p = proj(o, ...l.a); if (p.d < 60 && p.along > 20) ex.push({ d: p.along, n: l._b }); });
      const v = vRun[o.color] || 8, pen = o.color === 'free' ? 1.5 : 1;
      ent.forEach(e => ex.forEach(x => { if (x.d > e.d + 5) edge(e.n, x.n, (x.d - e.d) / v * pen, { k: 'run', r: o, d0: e.d, d1: x.d }); }));
      o._ex = ex;
    });
    for (let a = 0; a < nodes.length; a++) for (let b = 0; b < nodes.length; b++) { if (a === b) continue; const A = nodes[a], B = nodes[b], d = Math.hypot(A.x - B.x, A.z - B.z); if (d < 260 && B.h <= A.h + 12) edge(a, b, d / 2.2 + 8 + Math.max(0, B.h - A.h) * 2, { k: 'walk' }); }
    return nodes;
  }
  const liftCost = l => l.open ? l.total / l.v + 40 : Infinity;
  function findRoute(goalFn, name) {
    G = G || buildGraph();
    const N = G.length, dist = new Float64Array(N).fill(Infinity), prev = new Array(N).fill(null), done = new Uint8Array(N);
    const p = S.p;
    const relax = (to, c, st, from) => { if (c < dist[to]) { dist[to] = c; prev[to] = { from, st }; } };
    if (S.mode === 'lift') relax(S.lift._t, (S.lift.total - S.liftS) / S.lift.v, { k: 'lift', l: S.lift }, -1);
    else {
      const nr = W.nearestRun(p.x, p.z, 15);
      if (nr) { const o = nr.r, along = nr.along; o._ex.forEach(x => { if (x.d > along + 5) relax(x.n, (x.d - along) / (vRun[o.color] || 8), { k: 'run', r: o, d0: along, d1: x.d }, -1); }); }
      G.forEach((B, b) => { const d = Math.hypot(B.x - p.x, B.z - p.z); if (d < 350 && B.h <= p.y + 15) relax(b, d / 2.2 + 5, { k: 'walk' }, -1); });
    }
    let bestGoal = -1, bestCost = Infinity;
    for (;;) {
      let u = -1, du = Infinity; for (let i = 0; i < N; i++) if (!done[i] && dist[i] < du) { du = dist[i]; u = i; }
      if (u < 0 || du >= bestCost) break; done[u] = 1;
      const gx = goalFn(u); if (gx !== null && du + gx < bestCost) { bestCost = du + gx; bestGoal = u; }
      for (const e of G[u].out) { const c = e.cost < 0 ? liftCost(e.st.l) : e.cost; if (c < Infinity) relax(e.to, du + c, e.st, u); }
    }
    if (bestGoal < 0) return null;
    const steps = []; let n = bestGoal;
    while (n >= 0 && prev[n]) { const pv = prev[n]; steps.unshift({ ...pv.st, node: n, x: G[n].x, z: G[n].z }); n = pv.from; }
    // slå ihop följande glidsträckor
    const out = []; for (const s of steps) { const l = out[out.length - 1]; if (l && l.k === 'walk' && s.k === 'walk') { out[out.length - 1] = s; continue; } out.push(s); }
    const pts = [[p.x, p.z]];
    let px = p.x, pz = p.z;
    out.forEach(s => {
      if (s.k === 'walk') s.len = Math.hypot(s.x - px, s.z - pz);
      if (s.k === 'run') s.r.pts.forEach((q, k) => { if (s.r.cum[k] >= s.d0 && s.r.cum[k] <= s.d1) pts.push(q); });
      else if (s.k === 'lift') s.l.pts.forEach(q => pts.push(q));
      pts.push([s.x, s.z]); px = s.x; pz = s.z;
    });
    return { steps: out, pts, i: 0, name, total: bestCost };
  }
  const stepText = s => s.k === 'run' ? 'Åk ' + runLabel(s.r) + ' (' + LEVEL[s.r.color].toLowerCase() + ')' : s.k === 'lift' ? 'Ta ' + s.l.label : 'Glid eller gå ' + Math.max(10, Math.round(s.len / 10) * 10) + ' m';
  function planTo(c) {
    let goalFn, name, gx, gz;
    G = G || buildGraph();
    if (c.k === 'run') { const r = c.o; name = r.name; goalFn = u => u === r._s ? 0 : null; gx = r.pts[0][0]; gz = r.pts[0][1]; }
    else if (c.k === 'lift') { const l = c.o; name = l.label; goalFn = u => u === l._b ? 0 : null; gx = l.a[0]; gz = l.a[1]; }
    else { const x = c.k === 'poi' ? c.o.x : c.x, z = c.k === 'poi' ? c.o.z : c.z, th = hLin(x, z); name = c.k === 'poi' ? c.o.n : 'vald plats'; gx = x; gz = z; goalFn = u => { const B = G[u], d = Math.hypot(B.x - x, B.z - z); return d < 400 && th <= B.h + 40 ? d / 2.2 + 5 : null; }; }
    const r = findRoute(goalFn, name);
    if (!r) { showCard({ k: 'route', html: `<h2>Ingen rutt</h2><p>Hittar ingen väg till ${esc(name)} från där du är just nu. Någon lift på vägen kan vara stängd.</p><div class="acts"><button class="btn" data-a="clear">Stäng</button></div>` }); return; }
    if (r.steps.length === 0 || r.steps.every(s => s.k === 'walk' && s.len < 30)) { notify('Du är redan framme', name); return; }
    r.gx = gx; r.gz = gz; route = r; mapDirty = true; routeT = 0;
    const mins = Math.max(1, Math.round(r.total / 60));
    showCard({ k: 'route', html: `<h2>Rutt till ${esc(name)}</h2><div class="k">ca ${mins} min · ${r.steps.filter(s => s.k === 'lift').length} liftar</div><ol>${r.steps.map(s => `<li>${esc(stepText(s))}</li>`).join('')}</ol>
      <div class="acts"><button class="btn primary" data-a="go">Visa i spelet</button><button class="btn" data-a="clear">Ta bort rutten</button></div><p class="note2">Rutten följer backar och liftar från OpenStreetMap. Tiden är en uppskattning.</p>` });
  }
  // vägvisning i spelet
  const routeEl = $('#route'), routeTxt = routeEl.querySelector('.rt'), routeArrow = routeEl.querySelector('svg');
  let routeT = 0;
  const _d = new W.THREE.Vector3();
  function tickRoute(dt) {
    if (!route) return;
    if ((routeT -= dt) > 0) return; routeT = 0.2;
    const p = S.p;
    // hoppa fram om spelaren redan nått ett senare steg
    for (let k = route.steps.length - 1; k >= route.i; k--) { const s = route.steps[k]; if (s.k !== 'lift' && Math.hypot(s.x - p.x, s.z - p.z) < 40) { route.i = k + 1; break; } }
    if (S.mode === 'lift') { const k = route.steps.findIndex((s, i) => i >= route.i && s.k === 'lift' && s.l === S.lift); if (k >= 0) route.i = k; }
    if (route.i >= route.steps.length) { notify('Framme', route.name); route = null; routeEl.style.display = 'none'; mapDirty = true; return; }
    const s = route.steps[route.i];
    if (s.k === 'lift' && !s.l.open) { notify(s.l.label + ' är stängd', 'Söker ny rutt'); const g = route; route = null; planTo(g.gx !== undefined ? { k: 'pt', x: g.gx, z: g.gz } : null); return; }
    const onIt = S.mode === 'lift' && s.k === 'lift' && s.l === S.lift, d = Math.hypot(s.x - p.x, s.z - p.z), tx = s.k === 'lift' && !onIt ? s.l.a[0] : s.x, tz = s.k === 'lift' && !onIt ? s.l.a[1] : s.z;
    W.camera.getWorldDirection(_d); const camYaw = Math.atan2(_d.x, _d.z), bearing = Math.atan2(tx - p.x, tz - p.z);
    routeArrow.style.transform = `rotate(${(-(bearing - camYaw)) * 180 / Math.PI}deg)`;
    const dd = s.k === 'lift' && !onIt ? Math.hypot(tx - p.x, tz - p.z) : d;
    routeTxt.innerHTML = `${route.i + 1}/${route.steps.length} · ${esc(S.mode === 'lift' && s.k === 'lift' && s.l === S.lift ? 'Åker ' + s.l.label : stepText(s))}<small>${dd > 1000 ? km(dd) + ' km' : Math.round(dd / 10) * 10 + ' m'}</small>`;
    routeEl.style.display = 'flex';
  }
  function onArrive(l) { if (route) { const s = route.steps[route.i]; if (s && s.k === 'lift' && s.l === l) route.i++; } }

  // ================= minikarta =================
  const miniC = $('#mini'), mini = miniC.getContext('2d');
  function drawMini() {
    const g = mini, R = 168, s = 0.26; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, 336, 336);
    g.save(); g.beginPath(); g.arc(R, R, R, 0, 7); g.clip();
    W.camera.getWorldDirection(_d); const yaw = S.mode === 'lift' ? S.yaw : Math.atan2(_d.x, _d.z);
    g.translate(R, R); g.rotate(Math.PI + yaw); g.scale(s * 2, s * 2); g.translate(-S.p.x, -S.p.z);
    g.drawImage(base, 0, 0, WX, WZ);
    const r0 = R / s / 2 * 1.5; drawVectors(g, s * 2, [S.p.x - r0, S.p.z - r0, S.p.x + r0, S.p.z + r0], { mini: true });
    g.restore();
    g.setTransform(1, 0, 0, 1, 0, 0); drawPlayer(g, R, R, Math.PI - yaw + S.yaw, 13);
    // norrpil
    const na = Math.PI + yaw; g.save(); g.translate(R + Math.sin(-na) * (R - 16) * -1, R - Math.cos(na) * (R - 16)); g.font = '700 22px "Barlow Condensed",sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineWidth = 4; g.strokeStyle = '#fff'; g.strokeText('N', 0, 0); g.fillStyle = '#e03a2f'; g.fillText('N', 0, 0); g.restore();
  }

  // ================= löpande =================
  let mapT = 0;
  function tick(dt, input) {
    // guiden
    const steerOn = Math.abs(input.l - input.r + input.stick) > 0.3;
    if (tut.i === 0 && steerOn) { tut.steer += dt; if (tut.steer > 0.7) tutorial('steer'); }
    if (tut.i === 1 && (input.fwd || input.back)) { tut.tuck += dt; if (tut.tuck > 0.7) tutorial('tuck'); }
    const showCoach = SET.guide && tut.i < TUT.length && !open;
    coachEl.style.display = showCoach ? 'flex' : 'none';
    if (showCoach) { coachEl.querySelector('.cn').textContent = 'GUIDE ' + (tut.i + 1) + '/' + TUT.length; coachEl.querySelector('.ct').textContent = TUT[tut.i]; }
    tickRoute(dt);
  }
  function idle(dt) { if (open && tab === 'map') { mapT += dt; if (mapDirty || mapT > 0.5) { mapT = 0; drawMap(); } } }
  (function loop() { requestAnimationFrame(loop); idle(1 / 60); })();
  function resize() { if (open && tab === 'map') { sizeMap(); drawMap(); } }
  const refresh = () => { if (open) render(); };
  return { show, hide, isOpen, tick, notify, tutorial, onArrive, refresh, drawMini, resize, dayOver, planTo, get route() { return route; }, base };
}

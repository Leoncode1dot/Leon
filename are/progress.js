// Statistik, utforskade backar, rekord, spökåkare, utmärkelser och dagens utmaning. Sparas lokalt i webbläsaren.
const KEY = 'are3-prog';
const fmtTime = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const hashStr = s => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
const nf = n => Math.round(n).toLocaleString('sv-SE');

export function createProgress(store, data) {
  const blank = () => ({ v: 1, dist: 0, vert: 0, top: 0, maxAir: 0, lifts: 0, liftSet: {}, runsDone: {}, explored: {}, best: {}, ghosts: {}, ach: {}, park: 0, flips: 0, play: 0, days: {}, streak: { last: '', n: 0 } });
  const P = Object.assign(blank(), store.get(KEY, {}) || {});
  const runs = data.runs.filter(r => r.name), lifts = data.lifts;
  const SEG = 40;
  runs.forEach(r => { r.segN = Math.max(1, Math.ceil(r.len / SEG)); });
  let dirty = false, saveT = 0, listeners = [];
  const save = () => { dirty = false; store.set(KEY, P); };
  const mark = () => { dirty = true; };
  const on = fn => listeners.push(fn);
  const emit = (type, a, b) => listeners.forEach(fn => fn(type, a, b));

  // ---------- utforskning: backen delas i 40 m-bitar ----------
  const expl = r => { let e = P.explored[r.key]; if (!e || e.length !== r.segN) { e = P.explored[r.key] = '0'.repeat(r.segN); } return e; };
  const explFrac = r => { const e = P.explored[r.key]; if (!e) return 0; let n = 0; for (const c of e) if (c === '1') n++; return n / r.segN; };
  const isExplored = r => explFrac(r) >= 0.85;
  function visitSeg(r, along) {
    const i = Math.min(r.segN - 1, Math.max(0, Math.floor(along / SEG))), e = expl(r);
    if (e[i] === '1') return;
    const was = isExplored(r); P.explored[r.key] = e.slice(0, i) + '1' + e.slice(i + 1); mark();
    if (!was && isExplored(r)) { emit('explored', r); check(); }
  }
  const exploredCount = () => runs.reduce((a, r) => a + (isExplored(r) ? 1 : 0), 0);

  // ---------- dag & dagens utmaning ----------
  const D = () => { const k = today(); if (!P.days[k]) { P.days[k] = { vert: 0, top: 0, runs: {}, lifts: {}, flips: 0, done: false }; const ks = Object.keys(P.days).sort(); while (ks.length > 14) delete P.days[ks.shift()]; } return P.days[k]; };
  const VPAR = { green: 8.5, blue: 10.5, red: 12, black: 12.5 };
  function dailyDef() {
    const k = today(), h = hashStr(k), r = n => { let x = hashStr(k + n); return (x % 10000) / 10000; };
    const named = runs.filter(r2 => r2.len > 600);
    const type = h % 6;
    if (type === 0 && named.length) { const run = named[Math.floor(r('run') * named.length)], par = Math.ceil(run.len / VPAR[run.color] / 5) * 5; return { t: 'time', run: run.key, par, text: 'Åk ' + run.name + ' på under ' + fmtTime(par) }; }
    if (type === 1) { const n = 2500 + Math.floor(r('v') * 6) * 500; return { t: 'vert', n, text: 'Åk ' + nf(n) + ' höjdmeter i dag' }; }
    if (type === 2) { const n = 75 + Math.floor(r('s') * 6) * 5; return { t: 'speed', n, text: 'Nå ' + n + ' km/h' }; }
    if (type === 3) { const n = 4 + Math.floor(r('e') * 4); return { t: 'runs', n, text: 'Åk ' + n + ' olika backar till mål i dag' }; }
    if (type === 4) { const n = 3 + Math.floor(r('f') * 4); return { t: 'flips', n, text: 'Landa ' + n + ' volter i dag' }; }
    const n = 3 + Math.floor(r('l') * 4); return { t: 'lifts', n, text: 'Åk ' + n + ' olika liftar i dag' };
  }
  function daily() {
    const d = dailyDef(), day = D();
    let p = 0, target = 1;
    if (d.t === 'time') { target = 1; p = day.dailyTime ? 1 : 0; }
    else if (d.t === 'vert') { target = d.n; p = day.vert; }
    else if (d.t === 'speed') { target = d.n; p = day.top; }
    else if (d.t === 'runs') { target = d.n; p = Object.keys(day.runs).length; }
    else if (d.t === 'flips') { target = d.n; p = day.flips; }
    else { target = d.n; p = Object.keys(day.lifts).length; }
    return { ...d, p: Math.min(p, target), target, done: day.done };
  }
  function checkDaily() {
    const day = D(); if (day.done) return;
    const d = daily(); if (d.p < d.target) return;
    day.done = true; const k = today();
    const y = new Date(); y.setDate(y.getDate() - 1); const yk = y.getFullYear() + '-' + String(y.getMonth() + 1).padStart(2, '0') + '-' + String(y.getDate()).padStart(2, '0');
    P.streak = { last: k, n: P.streak.last === yk ? P.streak.n + 1 : P.streak.last === k ? P.streak.n : 1 };
    mark(); emit('daily', d); check();
  }

  // ---------- utmärkelser ----------
  const blacks = runs.filter(r => r.color === 'black');
  const topLift = lifts.reduce((a, l) => Math.max(a, l.hb || 0), 0);
  const ACH = [
    { id: 'first', name: 'Första åket', desc: 'Åk en backe hela vägen till mål', ok: () => Object.keys(P.runsDone).length > 0 },
    { id: 'ex10', name: 'Upptäckare', desc: 'Utforska 10 backar', ok: () => exploredCount() >= 10, pr: () => [exploredCount(), 10] },
    { id: 'exHalf', name: 'Kartläsare', desc: 'Utforska hälften av backarna', ok: () => exploredCount() >= Math.ceil(runs.length / 2), pr: () => [exploredCount(), Math.ceil(runs.length / 2)] },
    { id: 'exAll', name: 'Hela Åre', desc: 'Utforska alla ' + runs.length + ' backar', ok: () => exploredCount() >= runs.length, pr: () => [exploredCount(), runs.length] },
    { id: 'black', name: 'Svart bälte', desc: 'Åk alla ' + blacks.length + ' svarta backar till mål', ok: () => blacks.length > 0 && blacks.every(r => P.runsDone[r.key]), pr: () => [blacks.filter(r => P.runsDone[r.key]).length, blacks.length] },
    { id: 'lifts', name: 'Liftkung', desc: 'Åk alla ' + lifts.length + ' liftar', ok: () => lifts.every(l => P.liftSet[l.key]), pr: () => [lifts.filter(l => P.liftSet[l.key]).length, lifts.length] },
    { id: 'v1', name: 'Tusen meter', desc: 'Åk 1 000 höjdmeter', ok: () => P.vert >= 1000, pr: () => [P.vert, 1000] },
    { id: 'v10', name: 'Tiotusen', desc: 'Åk 10 000 höjdmeter', ok: () => P.vert >= 10000, pr: () => [P.vert, 10000] },
    { id: 'v50', name: 'Fjällräv', desc: 'Åk 50 000 höjdmeter', ok: () => P.vert >= 50000, pr: () => [P.vert, 50000] },
    { id: 's80', name: 'Fartdåre', desc: 'Nå 80 km/h', ok: () => P.top >= 80 },
    { id: 's110', name: 'Störtloppsfart', desc: 'Nå 110 km/h', ok: () => P.top >= 110 },
    { id: 'top', name: 'Högst upp', desc: 'Nå ' + nf(Math.floor((topLift - 15) / 10) * 10) + ' m ö.h.', ok: () => P.maxH >= Math.floor((topLift - 15) / 10) * 10 },
    { id: 'lake', name: 'Topp till sjö', desc: 'Åk 800 höjdmeter i ett svep utan lift', ok: () => (P.longest || 0) >= 800, pr: () => [P.longest || 0, 800] },
    { id: 'air', name: 'Flygtid', desc: 'Var i luften i 2 sekunder', ok: () => P.maxAir >= 2 },
    { id: 'flip', name: 'Volt', desc: 'Landa en volt', ok: () => P.flips >= 1 },
    { id: 'dbl', name: 'Dubbelvolt', desc: 'Landa en dubbelvolt', ok: () => !!P.double },
    { id: 'rail', name: 'Railåkare', desc: 'Glid 2 sekunder på en rail', ok: () => (P.rail || 0) >= 2 },
    { id: 'park', name: 'Parkpass', desc: 'Samla 2 000 trickpoäng i ett pass', ok: () => P.park >= 2000 },
    { id: 'daily', name: 'Dagens', desc: 'Klara en dagens utmaning', ok: () => P.streak.n >= 1 },
    { id: 'streak', name: 'Tre dagar i rad', desc: 'Klara dagens utmaning tre dagar i rad', ok: () => P.streak.n >= 3, pr: () => [P.streak.n, 3] }
  ];
  function check() {
    for (const a of ACH) if (!P.ach[a.id] && a.ok()) { P.ach[a.id] = Date.now(); mark(); emit('ach', a); }
  }
  const achievements = () => ACH.map(a => ({ ...a, done: !!P.ach[a.id], prog: a.pr ? a.pr() : null }));

  // ---------- händelser från spelet ----------
  let sweep = 0, sweepTop = -1e9, checkT = 0;
  function tick(dt, i) {
    P.play += dt;
    if (i.mode === 'ski' || i.mode === 'grind') {
      P.dist += i.ds; const day = D();
      if (i.dh < 0) { P.vert -= i.dh; day.vert -= i.dh; sweep -= i.dh; if (sweep > (P.longest || 0)) P.longest = Math.round(sweep); }
      const kmh = i.speed * 3.6; if (kmh > P.top) P.top = kmh; if (kmh > day.top) day.top = kmh;
    }
    if (i.h > (P.maxH || 0)) P.maxH = i.h;
    if (i.mode === 'lift') sweep = 0;
    mark();
    if ((checkT += dt) > 1) { checkT = 0; check(); checkDaily(); }
    if ((saveT += dt) > 5 && dirty) { saveT = 0; save(); }
  }
  function onLift(l) { P.lifts++; P.liftSet[l.key] = (P.liftSet[l.key] || 0) + 1; D().lifts[l.key] = 1; mark(); check(); checkDaily(); }
  function onRunFinish(r, t) {
    P.runsDone[r.key] = (P.runsDone[r.key] || 0) + 1; D().runs[r.key] = 1;
    const prev = P.best[r.key], rec = !prev || t < prev; if (rec) P.best[r.key] = t;
    const d = dailyDef(); if (d.t === 'time' && d.run === r.key && t <= d.par) D().dailyTime = 1;
    mark(); save(); check(); checkDaily(); return { rec, prev };
  }
  function onTrick(t) { if (t.flips) { P.flips += t.flips; D().flips += t.flips; } if (t.flips >= 2) P.double = 1; if (t.airT > P.maxAir) P.maxAir = t.airT; mark(); check(); checkDaily(); }
  function onAir(t) { if (t > P.maxAir) { P.maxAir = t; mark(); } }
  function onRail(t) { if (t > (P.rail || 0)) P.rail = t; mark(); check(); }
  function onParkScore(s) { if (s > P.park) { P.park = s; mark(); check(); } }

  // ---------- spökåkare: 10 Hz, deltakodade positioner (0,1 m) ----------
  function packGhost(samples) {
    const n = samples.length; if (n < 2) return null;
    const b = new Int8Array((n - 1) * 2); let px = Math.round(samples[0][0] * 10), pz = Math.round(samples[0][1] * 10), ok = true;
    for (let i = 1; i < n; i++) { const x = Math.round(samples[i][0] * 10), z = Math.round(samples[i][1] * 10), dx = x - px, dz = z - pz; if (Math.abs(dx) > 127 || Math.abs(dz) > 127) { ok = false; break; } b[(i - 1) * 2] = dx; b[(i - 1) * 2 + 1] = dz; px = x; pz = z; }
    if (!ok) return null;
    let s = ''; const u = new Uint8Array(b.buffer); for (let i = 0; i < u.length; i++) s += String.fromCharCode(u[i]);
    return { x: samples[0][0], z: samples[0][1], d: btoa(s) };
  }
  function unpackGhost(g) {
    if (!g) return null; const s = atob(g.d), out = [[g.x, g.z]]; let x = Math.round(g.x * 10), z = Math.round(g.z * 10);
    for (let i = 0; i + 1 < s.length; i += 2) { let dx = s.charCodeAt(i), dz = s.charCodeAt(i + 1); if (dx > 127) dx -= 256; if (dz > 127) dz -= 256; x += dx; z += dz; out.push([x / 10, z / 10]); }
    return out;
  }
  function saveGhost(r, samples) { const g = packGhost(samples); if (g) { P.ghosts[r.key] = g; save(); } }
  const ghost = r => unpackGhost(P.ghosts[r.key]);

  function reset() { const keep = {}; Object.keys(P).forEach(k => delete P[k]); Object.assign(P, blank(), keep); save(); }
  addEventListener('pagehide', () => { if (dirty) save(); });
  return { P, on, tick, onLift, onRunFinish, onTrick, onAir, onRail, onParkScore, visitSeg, explFrac, isExplored, exploredCount, runs, achievements, daily, saveGhost, ghost, save, reset, fmtTime };
}

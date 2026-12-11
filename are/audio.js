// Ljud skapat i Web Audio (inga ljudfiler). Allt byggs av brus och några oscillatorer:
// fartvind med byar, skidor mot snö som låter olika när skidan skär (carving), sladdar, glider på is eller går i lössnö,
// manchesterns surr i låg fart, stavisättningar, landningar, liften och vind i landskapet och i träden.
export function createAudio(store) {
  const vol = Object.assign({ master: 0.8, sfx: 0.8, amb: 0.7, ui: 0.6 }, store.get('are3-vol', {}) || {});
  let ac = null, out, sfx, amb, ui, brown, white, L = {}, lastT = 0;
  const gust = { v: 0.5, tgt: 0.5, t: 0 };
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      // en mjuk begränsare sist så att många samtidiga ljud aldrig klipper
      const comp = ac.createDynamicsCompressor(); comp.threshold.value = -10; comp.knee.value = 8; comp.ratio.value = 4; comp.attack.value = 0.004; comp.release.value = 0.2;
      out = ac.createGain(); out.connect(comp).connect(ac.destination);
      sfx = ac.createGain(); amb = ac.createGain(); ui = ac.createGain(); sfx.connect(out); amb.connect(out); ui.connect(out);
      apply();
      const len = ac.sampleRate * 3;
      brown = ac.createBuffer(1, len, ac.sampleRate); white = ac.createBuffer(1, len, ac.sampleRate);
      { const d = brown.getChannelData(0), w = white.getChannelData(0); let b = 0;
        for (let i = 0; i < len; i++) { const r = Math.random() * 2 - 1; b = b * 0.97 + r * 0.03; d[i] = b * 6 + r * 0.02; w[i] = r * 0.5; } }
      // lågpassat vitt brus är mycket svagare än källan: förstärk så att modulationen får ungefär djupet d (RMS ≈ 0,35·d)
      const modK = rate => 0.35 / (0.289 * Math.sqrt(2 * rate / ac.sampleRate));
      const src = buf => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; s.loopStart = Math.random(); s.start(0, Math.random() * 2); return s; };
      // brusslinga: källa → filter (→ amplitudmodulation) → panorering → volym
      const loop = (dest, buf, type, f, q, opt = {}) => {
        const s = src(buf), fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q;
        let node = s.connect(fl);
        if (opt.hp) { const h = ac.createBiquadFilter(); h.type = 'highpass'; h.frequency.value = opt.hp; node = node.connect(h); }
        let am = null;
        if (opt.am) { // grov struktur: långsamt brus styr volymen (snökorn, skakningar, byar)
          am = ac.createGain(); am.gain.value = 1 - opt.am.depth * 0.5; const m = src(white), mf = ac.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = opt.am.rate;
          am.k = modK(opt.am.rate); const md = ac.createGain(); md.gain.value = opt.am.depth * am.k; m.connect(mf).connect(md).connect(am.gain); node = node.connect(am);
          am.md = md; am.mf = mf;
        }
        const pan = ac.createStereoPanner ? ac.createStereoPanner() : null; if (pan) node = node.connect(pan);
        const g = ac.createGain(); g.gain.value = 0; node.connect(g).connect(dest);
        return { g, fl, am, pan };
      };
      // fartvind: lågt dån runt kroppen och ett tunnare sus runt hjälmen
      L.windLo = loop(sfx, brown, 'lowpass', 300, 0.5);
      L.windHi = loop(sfx, white, 'bandpass', 900, 2.5, { am: { rate: 3, depth: 0.5 } });
      // skidor mot snö
      L.glide = loop(sfx, white, 'bandpass', 4200, 0.7, { am: { rate: 25, depth: 0.35 } });
      L.carve = loop(sfx, white, 'bandpass', 2000, 1.1, { am: { rate: 45, depth: 0.7 } });
      L.scrape = loop(sfx, white, 'bandpass', 2400, 0.6, { hp: 700, am: { rate: 70, depth: 0.8 } });
      L.powder = loop(sfx, brown, 'lowpass', 500, 0.6, { am: { rate: 5, depth: 0.6 } });
      L.grind = loop(sfx, white, 'bandpass', 3200, 8, { am: { rate: 60, depth: 0.5 } });
      // manchesterns surr: räfflorna (2,6 cm) passerar skidan, tonhöjden följer farten
      { const o = ac.createOscillator(); o.type = 'sawtooth'; o.frequency.value = 100; const bp = ac.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.5; bp.frequency.value = 400;
        const am = ac.createGain(); am.gain.value = 0.6; const m = src(white), mf = ac.createBiquadFilter(); mf.type = 'lowpass'; mf.frequency.value = 18; const md = ac.createGain(); md.gain.value = 0.8 * modK(18); m.connect(mf).connect(md).connect(am.gain);
        const g = ac.createGain(); g.gain.value = 0; o.connect(bp).connect(am).connect(g).connect(sfx); o.start(); L.cord = { g, fl: bp, o }; }
      // landskapet: vind över fjället, sus i träden
      L.ambW = loop(amb, brown, 'lowpass', 380, 0.5, { am: { rate: 0.6, depth: 0.5 } });
      L.ambHi = loop(amb, white, 'bandpass', 900, 0.8, { am: { rate: 1.2, depth: 0.6 } });
      L.trees = loop(amb, white, 'highpass', 2600, 0.5, { am: { rate: 2, depth: 0.8 } });
      // liftmotor: låg brummande ton med lite rassel
      const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 47; const lf = ac.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 160; const lg = ac.createGain(); lg.gain.value = 0;
      o1.connect(lf).connect(lg).connect(sfx); o1.start(); L.lift = { g: lg, o: o1 };
      L.liftR = loop(sfx, brown, 'bandpass', 220, 2);
      lastT = ac.currentTime;
    } catch (e) { ac = null; }
  }
  function apply() { if (!ac) return; const t = ac.currentTime; out.gain.setTargetAtTime(vol.master, t, 0.05); sfx.gain.setTargetAtTime(vol.sfx, t, 0.05); amb.gain.setTargetAtTime(vol.amb, t, 0.05); ui.gain.setTargetAtTime(vol.ui, t, 0.05); }
  function setVol(k, v) { vol[k] = v; store.set('are3-vol', vol); apply(); }
  const set = (n, v, tc = 0.08) => { if (ac && L[n]) L[n].g.gain.setTargetAtTime(v, ac.currentTime, tc); };
  const freq = (n, f, tc = 0.1) => { if (ac && L[n]) L[n].fl.frequency.setTargetAtTime(f, ac.currentTime, tc); };
  const pan = (n, p, tc = 0.15) => { if (ac && L[n] && L[n].pan) L[n].pan.pan.setTargetAtTime(p, ac.currentTime, tc); };
  const amDepth = (n, d, tc = 0.2) => { if (ac && L[n] && L[n].am) { L[n].am.md.gain.setTargetAtTime(d * L[n].am.k, ac.currentTime, tc); L[n].am.gain.setTargetAtTime(1 - d * 0.5, ac.currentTime, tc); } };
  function burst(dest, dur, f, q, gain, type = 'lowpass', delay = 0, buf = brown) {
    if (!ac) return; const t = ac.currentTime + delay, s = ac.createBufferSource(); s.buffer = buf;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.006); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(fl).connect(g).connect(dest); s.start(t, Math.random() * 2); s.stop(t + dur + 0.05);
  }
  // kort ton med tonhöjd som faller (dunsen när kroppen tar i marken)
  function thump(f0, f1, dur, gain, delay = 0) {
    if (!ac) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  function tone(f, dur, gain, delay = 0, type = 'sine') {
    if (!ac) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(ui); o.start(t); o.stop(t + dur + 0.05);
  }
  const fx = {
    // k: hårdhet 0..1, soft: landning i lössnö (dovt, inget knaster)
    land: (k, soft) => {
      thump(soft ? 90 : 120, 45, 0.18 + k * 0.15, 0.25 + k * 0.45);
      burst(sfx, 0.22 + k * 0.25, soft ? 420 : 900, 0.7, 0.2 + k * 0.4);
      if (!soft) burst(sfx, 0.08 + k * 0.08, 2600, 1.2, 0.12 + k * 0.2, 'bandpass', 0.004, white);
    },
    crash: () => { thump(110, 40, 0.3, 0.7); burst(sfx, 0.5, 400, 0.7, 0.8); burst(sfx, 0.35, 1800, 0.6, 0.2, 'bandpass', 0.18, white); thump(90, 40, 0.25, 0.4, 0.32); burst(sfx, 0.6, 600, 0.6, 0.35, 'lowpass', 0.4); },
    // stavisättning: ett kort knarr när spetsen sticks i snön
    plant: () => { burst(sfx, 0.05, 2900, 2.5, 0.09, 'bandpass', 0, white); burst(sfx, 0.07, 500, 1.5, 0.06, 'bandpass'); },
    clack: () => { burst(sfx, 0.09, 1400, 6, 0.35, 'bandpass', 0, white); burst(sfx, 0.14, 300, 3, 0.25, 'bandpass'); thump(180, 90, 0.08, 0.12); },
    pop: () => { burst(sfx, 0.12, 900, 1, 0.3, 'bandpass'); thump(160, 70, 0.1, 0.15); },
    click: () => tone(1320, 0.05, 0.08),
    ok: () => { tone(660, 0.12, 0.09); tone(990, 0.18, 0.08, 0.07); },
    ach: () => { tone(523, 0.16, 0.08); tone(659, 0.16, 0.08, 0.08); tone(784, 0.3, 0.09, 0.16); },
    fail: () => { tone(330, 0.2, 0.08); tone(247, 0.3, 0.07, 0.1); }
  };
  // s: { speed, air, ground, slip, brake, carve, grind, lift (0..1), liftNear (0..1), wind (m/s), deep (0..1), ice, cord (0..1), forest (0..1), steer (-1..1) }
  function update(s) {
    if (!ac) return;
    const now = ac.currentTime, dt = Math.min(0.1, now - lastT); lastT = now;
    // byar: slumpvis vandring mot ett nytt mål var 1–3:e sekund
    if ((gust.t -= dt) <= 0) { gust.t = 1 + Math.random() * 2; gust.tgt = 0.25 + Math.random() * 0.75; }
    gust.v += (gust.tgt - gust.v) * Math.min(1, dt * 1.2);
    s = Object.assign({ speed: 0, slip: 0, carve: 0, lift: 0, liftNear: 0, wind: 0 }, s);
    for (const k of ['speed', 'slip', 'carve', 'lift', 'liftNear', 'wind', 'deep', 'cord', 'forest', 'steer']) if (!isFinite(s[k])) s[k] = 0;
    const sp = s.speed, gr = s.ground ? 1 : 0, deep = s.deep || 0, ice = s.ice ? 1 : 0, side = s.steer > 0 ? 1 : s.steer < 0 ? -1 : 0;
    // fartvind
    set('windLo', Math.min(1, sp / 40) ** 1.5 * 0.55 * (0.8 + 0.4 * gust.v) + (s.air ? 0.04 : 0), 0.12); freq('windLo', 160 + sp * 16);
    set('windHi', Math.min(1, sp / 35) ** 2 * 0.07 * (0.5 + gust.v), 0.15); freq('windHi', 700 + sp * 38 + gust.v * 200, 0.3);
    // glid: jämnt väs på pisten, svagare i lössnö
    set('glide', gr * Math.min(1, sp / 12) * 0.045 * (1 - deep) * (1 - Math.min(1, s.carve)), 0.08); freq('glide', 3200 + sp * 60 + ice * 1500);
    // carving: kanten skär, ljusare och starkare med fart; panorerat åt den sida skidan lutar
    const cv = gr * Math.min(1, s.carve) * Math.min(1, sp / 14) * (1 - deep * 0.8);
    set('carve', cv * 0.16, 0.06); freq('carve', 1400 + sp * 55 + ice * 1200); pan('carve', -side * 0.35); amDepth('carve', 0.55 + ice * 0.4);
    // sladd och broms: bredbandigt skrap med skakningar, hårdare och ljusare på is
    const sc = gr * Math.min(1, s.slip / 4 + (s.brake ? 0.45 : 0)) * Math.min(1, sp / 4);
    set('scrape', sc * (0.2 + ice * 0.1), 0.05); freq('scrape', 1800 + sp * 30 + ice * 1600); pan('scrape', -side * 0.3); amDepth('scrape', 0.6 + ice * 0.4);
    // lössnö: dovt susande som pulserar med svängarna
    set('powder', gr * deep * Math.min(1, sp / 12) * 0.16, 0.15); freq('powder', 300 + sp * 22);
    set('grind', s.grind ? 0.12 : 0, 0.03);
    // manchester: hörs i låg och måttlig fart på nypreparerad pist
    const cf = Math.min(950, sp / 0.026), cg = gr * (s.cord || 0) * Math.min(1, sp / 3) * (1 - Math.min(1, sp / 22)) * (1 - deep) * (1 - Math.min(1, s.slip / 2));
    if (L.cord) { L.cord.o.frequency.setTargetAtTime(Math.max(30, cf), now, 0.05); L.cord.fl.frequency.setTargetAtTime(Math.max(120, cf * 1.2), now, 0.05); set('cord', cg * 0.022, 0.1); }
    // landskapet
    const w = Math.min(1, s.wind / 18);
    set('ambW', (0.05 + w * 0.35) * (0.7 + 0.6 * gust.v), 0.5); set('ambHi', w * w * 0.12 * gust.v, 0.5); freq('ambHi', 700 + w * 600 + gust.v * 250, 0.6);
    set('trees', (s.forest || 0) * (0.15 + w) * 0.05 * (0.4 + gust.v), 0.6);
    set('lift', Math.max(s.lift * 0.11, s.liftNear * 0.09), 0.3); set('liftR', Math.max(s.lift * 0.03, s.liftNear * 0.025), 0.3);
  }
  return { init, update, fx, vol, setVol, ready: () => !!ac };
}

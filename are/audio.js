// Ljud skapat i Web Audio (inga ljudfiler): vind, skidor mot snö, lift, landningar och diskreta gränssnittsljud.
export function createAudio(store) {
  const vol = Object.assign({ master: 0.8, sfx: 0.8, amb: 0.7, ui: 0.6 }, store.get('are3-vol', {}) || {});
  let ac = null, out, sfx, amb, ui, noise, L = {};
  function init() {
    if (ac) { if (ac.state === 'suspended') ac.resume(); return; }
    try {
      ac = new (window.AudioContext || window.webkitAudioContext)();
      out = ac.createGain(); out.connect(ac.destination);
      sfx = ac.createGain(); amb = ac.createGain(); ui = ac.createGain(); sfx.connect(out); amb.connect(out); ui.connect(out);
      apply();
      noise = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate); const d = noise.getChannelData(0); let b = 0;
      for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6 + (Math.random() * 2 - 1) * 0.02; }
      const loop = (dest, type, f, q) => { const s = ac.createBufferSource(); s.buffer = noise; s.loop = true; s.playbackRate.value = 0.9 + Math.random() * 0.2; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(dest); s.start(); return { g, fl }; };
      L.wind = loop(sfx, 'bandpass', 500, 0.6); L.scrape = loop(sfx, 'highpass', 2500, 0.7); L.carve = loop(sfx, 'bandpass', 1300, 1.4); L.grind = loop(sfx, 'bandpass', 3200, 8);
      L.ambW = loop(amb, 'lowpass', 380, 0.5); L.ambHi = loop(amb, 'bandpass', 900, 0.4);
      // liftmotor: låg brummande ton med lite rassel
      const o1 = ac.createOscillator(); o1.type = 'sawtooth'; o1.frequency.value = 47; const lf = ac.createBiquadFilter(); lf.type = 'lowpass'; lf.frequency.value = 160; const lg = ac.createGain(); lg.gain.value = 0;
      o1.connect(lf).connect(lg).connect(sfx); o1.start(); L.lift = { g: lg, o: o1 };
      L.liftR = loop(sfx, 'bandpass', 220, 2);
    } catch (e) { ac = null; }
  }
  function apply() { if (!ac) return; const t = ac.currentTime; out.gain.setTargetAtTime(vol.master, t, 0.05); sfx.gain.setTargetAtTime(vol.sfx, t, 0.05); amb.gain.setTargetAtTime(vol.amb, t, 0.05); ui.gain.setTargetAtTime(vol.ui, t, 0.05); }
  function setVol(k, v) { vol[k] = v; store.set('are3-vol', vol); apply(); }
  const set = (n, v, tc = 0.08) => { if (ac && L[n]) L[n].g.gain.setTargetAtTime(v, ac.currentTime, tc); };
  const freq = (n, f, tc = 0.1) => { if (ac && L[n]) L[n].fl.frequency.setTargetAtTime(f, ac.currentTime, tc); };
  function burst(dest, dur, f, q, gain, type = 'lowpass') {
    if (!ac) return; const t = ac.currentTime, s = ac.createBufferSource(); s.buffer = noise; s.playbackRate.value = 1;
    const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain();
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.008); g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    s.connect(fl).connect(g).connect(dest); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }
  function tone(f, dur, gain, delay = 0, type = 'sine') {
    if (!ac) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0005, t + dur);
    o.connect(g).connect(ui); o.start(t); o.stop(t + dur + 0.05);
  }
  const fx = {
    land: k => burst(sfx, 0.25 + k * 0.2, 260 + k * 200, 0.8, 0.25 + k * 0.5),
    crash: () => { burst(sfx, 0.5, 400, 0.7, 0.9); burst(sfx, 0.9, 1800, 0.5, 0.25, 'bandpass'); },
    clack: () => { burst(sfx, 0.09, 1400, 6, 0.35, 'bandpass'); burst(sfx, 0.14, 300, 3, 0.25, 'bandpass'); },
    pop: () => burst(sfx, 0.12, 900, 1, 0.3, 'bandpass'),
    click: () => tone(1320, 0.05, 0.08),
    ok: () => { tone(660, 0.12, 0.09); tone(990, 0.18, 0.08, 0.07); },
    ach: () => { tone(523, 0.16, 0.08); tone(659, 0.16, 0.08, 0.08); tone(784, 0.3, 0.09, 0.16); },
    fail: () => { tone(330, 0.2, 0.08); tone(247, 0.3, 0.07, 0.1); }
  };
  // s: { speed, air, slip, brake, carve, grind, lift (0..1), liftNear (0..1), wind (m/s), inCloud }
  function update(s) {
    if (!ac) return;
    set('wind', Math.min(1, s.speed / 40) ** 1.6 * 0.5 + (s.air ? 0.05 : 0)); freq('wind', 300 + s.speed * 22);
    set('scrape', s.ground ? Math.min(0.6, s.slip / 5 + (s.brake ? 0.4 : 0)) * 0.25 : 0, 0.05);
    set('carve', s.ground ? Math.min(1, s.carve) * Math.min(1, s.speed / 15) * 0.12 : 0, 0.06); freq('carve', 900 + s.speed * 25);
    set('grind', s.grind ? 0.12 : 0, 0.03);
    const w = Math.min(1, s.wind / 18);
    set('ambW', 0.05 + w * 0.35, 0.6); set('ambHi', w * w * 0.12, 0.6); freq('ambHi', 700 + w * 600, 0.6);
    set('lift', Math.max(s.lift * 0.22, s.liftNear * 0.16), 0.3); set('liftR', Math.max(s.lift * 0.05, s.liftNear * 0.04), 0.3);
  }
  return { init, update, fx, vol, setVol, ready: () => !!ac };
}

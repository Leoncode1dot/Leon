// Åkaren: en hudad (skinned) modell som byggs i kod. Kläderna är ett sammanhängande skal per plagg som böjer sig mjukt
// i knän, höfter och armbågar; hjälm, goggles, handskar, pjäxor, skidor, bindningar och stavar är fasta delar på benen.
// Benen och armarna styrs med invers kinematik: pjäxorna sitter i bindningarna, handskarna håller stavarna och
// stavspetsen sätts i snön vid svängstart och står kvar där medan åkaren glider förbi.
export function createSkier(THREE, { anisotropy = 8 } = {}) {
  const TAU = Math.PI * 2, V = (x, y, z) => new THREE.Vector3(x, y, z);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t, smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

  // ---------- mått (meter, kroppsrum: y upp, z framåt, x åt åkarens vänster) ----------
  const ANK_Y = 0.155, THIGH = 0.43, SHIN = 0.42, HIP_X = 0.095, HIP_Y = ANK_Y + THIGH + SHIN, SH_X = 0.185, UARM = 0.30, FARM = 0.26;
  const P_Y = HIP_Y + 0.025, SPINE = 0.11, CHEST = 0.19, NECK = 0.19, HEAD = 0.08;

  // ---------- texturer ----------
  const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
  // höjdkarta -> normalkarta (Sobel)
  function normalFrom(hc, strength) {
    const w = hc.width, h = hc.height, src = hc.getContext('2d').getImageData(0, 0, w, h).data, [c, g] = cv(w, h), img = g.createImageData(w, h), d = img.data;
    const H = (x, y) => src[(((y + h) % h) * w + ((x + w) % w)) * 4] / 255;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const dx = (H(x + 1, y - 1) + 2 * H(x + 1, y) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x - 1, y) - H(x - 1, y + 1)) * strength;
      const dy = (H(x - 1, y + 1) + 2 * H(x, y + 1) + H(x + 1, y + 1) - H(x - 1, y - 1) - 2 * H(x, y - 1) - H(x + 1, y - 1)) * strength;
      const l = Math.hypot(dx, dy, 1), k = (y * w + x) * 4;
      d[k] = (-dx / l * 0.5 + 0.5) * 255; d[k + 1] = (dy / l * 0.5 + 0.5) * 255; d[k + 2] = (1 / l * 0.5 + 0.5) * 255; d[k + 3] = 255;
    }
    g.putImageData(img, 0, 0); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.NoColorSpace; t.anisotropy = anisotropy; return t;
  }
  const colTex = c => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = anisotropy; return t; };
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  // väv + små ojämnheter i tyget (ritas i höjdkartan)
  function weave(g, w, h, amt) {
    const img = g.getImageData(0, 0, w, h), d = img.data;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const k = (y * w + x) * 4, v = ((x & 1) ^ (y & 1)) * amt + (rnd() - 0.5) * amt * 0.8; d[k] += v; d[k + 1] += v; d[k + 2] += v; }
    g.putImageData(img, 0, 0);
  }
  // veck: mjuka mörka/ljusa bågar i höjdkartan
  function creases(g, x0, x1, y0, y1, n, amp, curve) {
    for (let i = 0; i < n; i++) {
      const y = lerp(y0, y1, (i + 0.5) / n + (rnd() - 0.5) / n * 0.8), xa = lerp(x0, x1, rnd() * 0.25), xb = lerp(x0, x1, 0.75 + rnd() * 0.25), bend = (rnd() - 0.3) * curve;
      for (const [lw, col] of [[7, `rgba(255,255,255,${amp * 0.35})`], [3, `rgba(0,0,0,${amp})`]]) {
        g.strokeStyle = col; g.lineWidth = lw; g.lineCap = 'round'; g.beginPath(); g.moveTo(xa, y); g.quadraticCurveTo((xa + xb) / 2, y + bend, xb, y + (rnd() - 0.5) * 6); g.stroke();
      }
    }
  }
  const zipper = (c, h, x, y0, y1, w) => { c.fillStyle = '#111316'; c.fillRect(x - w / 2, y0, w, y1 - y0); c.fillStyle = '#2c2f34'; for (let y = y0; y < y1; y += 3) c.fillRect(x - w / 2 + 1, y, w - 2, 1); h.fillStyle = '#5a5a5a'; h.fillRect(x - w / 2, y0, w, y1 - y0); h.fillStyle = '#909090'; for (let y = y0; y < y1; y += 3) h.fillRect(x - w / 2 + 1, y, w - 2, 1.5); };
  const seam = (c, h, pts, light) => {
    for (const [ctx, col, lw] of [[c, light ? 'rgba(255,255,255,0.18)' : 'rgba(0,0,0,0.35)', 1.6], [h, 'rgba(40,40,40,0.9)', 3], [h, 'rgba(200,200,200,0.5)', 1]]) {
      ctx.strokeStyle = col; ctx.lineWidth = lw; ctx.beginPath(); pts.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1])); ctx.stroke();
    }
  };

  // jackan: atlas 1024x1024, bål v 0-0.56, vänster ärm (x+) v 0.60-0.79, höger ärm v 0.80-0.99. u = 0 mitt fram (dragkedjan), 0.5 mitt bak
  const JR = { torso: [0, 0.56], arm1: [0.60, 0.79], arm0: [0.80, 0.99] };
  const RED = '#b3231d', DARK = '#272a30', PIPE = '#c9ccd1';
  function jacketTex() {
    const S = 1024, [c, g] = cv(S, S), [hc, h] = cv(S, S), Y = v => (1 - v) * S;
    h.fillStyle = '#808080'; h.fillRect(0, 0, S, S);
    g.fillStyle = RED; g.fillRect(0, 0, S, S);
    // bålen: mörkt ok över bröst, axlar och övre rygg med en ljus passpoal
    const [t0, t1] = JR.torso, tv = f => Y(lerp(t0, t1, f));
    g.fillStyle = DARK; g.beginPath(); g.moveTo(0, tv(1)); for (let u = 0; u <= 1.0001; u += 0.02) { const f = 0.7 + 0.05 * Math.cos(u * TAU) - 0.06 * Math.cos(u * TAU * 2); g.lineTo(u * S, tv(f)); } g.lineTo(S, tv(1)); g.fill();
    g.strokeStyle = PIPE; g.lineWidth = 3; g.beginPath(); for (let u = 0; u <= 1.0001; u += 0.02) { const f = 0.7 + 0.05 * Math.cos(u * TAU) - 0.06 * Math.cos(u * TAU * 2); u ? g.lineTo(u * S, tv(f)) : g.moveTo(0, tv(f)); } g.stroke();
    // nederkant (snökant), krage
    g.fillStyle = DARK; g.fillRect(0, tv(0.035), S, tv(0) - tv(0.035)); g.fillRect(0, tv(1), S, tv(0.965) - tv(1));
    // dragkedja mitt fram (u = 0 och 1), bröstficka, handfickor
    zipper(g, h, 2, tv(1), tv(0.035), 9); zipper(g, h, S - 2, tv(1), tv(0.035), 9);
    g.fillStyle = '#d04a1e'; g.fillRect(0, tv(0.985), 10, 18); g.fillRect(S - 10, tv(0.985), 10, 18);
    const pocket = (u0, f0, u1, f1) => { const x0 = u0 * S, y0 = tv(f0), x1 = u1 * S, y1 = tv(f1); g.strokeStyle = '#121417'; g.lineWidth = 5; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); h.strokeStyle = '#3a3a3a'; h.lineWidth = 6; h.beginPath(); h.moveTo(x0, y0); h.lineTo(x1, y1); h.stroke(); g.fillStyle = '#9aa0a8'; g.fillRect(x1 - 3, y1 - 2, 6, 14); };
    pocket(0.07, 0.62, 0.16, 0.74); pocket(0.12, 0.2, 0.2, 0.36); pocket(0.88, 0.2, 0.8, 0.36);
    // sömmar: prinsessömmar fram och bak, sidsömmar
    for (const u of [0.11, 0.89, 0.39, 0.61]) seam(g, h, [[u * S, tv(0.035)], [u * S + (u < 0.5 ? 8 : -8), tv(0.45)], [u * S + (u < 0.5 ? 14 : -14), tv(0.68)]], false);
    for (const u of [0.25, 0.75]) seam(g, h, [[u * S, tv(0.035)], [u * S, tv(0.66)]], false);
    // liten märkesfri logga (bergssiluett) på vänster bröst
    const logo = (x, y, s) => { g.fillStyle = '#f2f2f2'; g.beginPath(); g.moveTo(x - s, y + s * 0.5); g.lineTo(x - s * 0.3, y - s * 0.55); g.lineTo(x, y - s * 0.05); g.lineTo(x + s * 0.35, y - s * 0.5); g.lineTo(x + s, y + s * 0.5); g.closePath(); g.fill(); };
    logo(0.17 * S, tv(0.8), 13);
    // ärmar: mörk överdel (fortsättning på oket), mörk mudd, söm längs undersidan
    for (const k of ['arm0', 'arm1']) {
      const [a0, a1] = JR[k], av = f => Y(lerp(a0, a1, f));
      g.fillStyle = DARK; g.fillRect(0, av(0.2), S, av(0) - av(0.2)); g.fillStyle = PIPE; g.fillRect(0, av(0.2) - 1, S, 3);
      g.fillStyle = DARK; g.fillRect(0, av(1), S, av(0.9) - av(1));
      seam(g, h, [[S * (k === 'arm1' ? 0.75 : 0.25), av(0.05)], [S * (k === 'arm1' ? 0.75 : 0.25), av(1)]], false);
      // armbågsveck på insidan (fram) och dragspelsveck vid mudden
      creases(h, S * 0.85, S * 1.0, av(0.62), av(0.42), 4, 0.5, 18); creases(h, 0, S * 0.15, av(0.62), av(0.42), 4, 0.5, 18);
      creases(h, 0, S, av(0.88), av(0.74), 5, 0.42, 10);
      if (k === 'arm1') logo(S * 0.3, av(0.35), 10);
    }
    // bålens veck: midja och armhålor
    creases(h, 0, S, tv(0.42), tv(0.3), 5, 0.3, 14); creases(h, S * 0.18, S * 0.32, tv(0.74), tv(0.6), 3, 0.35, 10); creases(h, S * 0.68, S * 0.82, tv(0.74), tv(0.6), 3, 0.35, 10);
    weave(h, S, S, 10);
    return { map: colTex(c), normalMap: normalFrom(hc, 2.2) };
  }
  // byxor: 512x1024, säte v 0-0.2, vänster ben (x+) 0.22-0.6, höger ben 0.62-1.0. v = 0 överst
  const PR = { seat: [0, 0.2], leg1: [0.22, 0.6], leg0: [0.62, 1.0] };
  function pantsTex() {
    const W = 512, Hh = 1024, [c, g] = cv(W, Hh), [hc, h] = cv(W, Hh), Y = v => (1 - v) * Hh;
    h.fillStyle = '#808080'; h.fillRect(0, 0, W, Hh); g.fillStyle = '#1e2025'; g.fillRect(0, 0, W, Hh);
    const [s0, s1] = PR.seat; seam(g, h, [[W * 0.5, Y(s0)], [W * 0.5, Y(s1)]], true); creases(h, W * 0.3, W * 0.7, Y(s0 + 0.12), Y(s0 + 0.02), 3, 0.3, 10);
    for (const k of ['leg0', 'leg1']) {
      const [a, b] = PR[k], lv = f => Y(lerp(a, b, f)), outer = k === 'leg1' ? 0.25 : 0.75, inner = 1 - outer;
      // förstärkt knä och slitkant på insidan nertill
      // ledade knän: två svängda sömmar över och under knät
      for (const f of [0.44, 0.56]) { seam(g, h, [[0, lv(f)], [W * 0.1, lv(f + (f < 0.5 ? 0.015 : -0.015))], [W * 0.2, lv(f)]], true); seam(g, h, [[W, lv(f)], [W * 0.9, lv(f + (f < 0.5 ? 0.015 : -0.015))], [W * 0.8, lv(f)]], true); }
      g.fillStyle = '#3b3f47'; g.fillRect(inner * W - W * 0.12, lv(1), W * 0.24, lv(0.9) - lv(1));
      seam(g, h, [[outer * W, lv(0)], [outer * W, lv(1)]], true);
      // ventilationsdragkedja på lårets utsida
      zipper(g, h, outer * W + (k === 'leg1' ? 14 : -14), lv(0.08), lv(0.34), 6);
      // veck bakom knät (u 0.5), vid höften och dragspel ovanför pjäxan
      creases(h, W * 0.36, W * 0.64, lv(0.56), lv(0.44), 5, 0.6, 16); creases(h, 0, W, lv(0.12), lv(0.04), 3, 0.25, 12); creases(h, 0, W, lv(0.92), lv(0.72), 6, 0.45, 10);
      g.fillStyle = '#0d0e10'; g.fillRect(0, lv(1), W, lv(0.985) - lv(1));
    }
    weave(h, W, Hh, 12);
    return { map: colTex(c), normalMap: normalFrom(hc, 2.4) };
  }
  function helmetTex() {
    const S = 512, [c, g] = cv(S, S), [hc, h] = cv(S, S);
    g.fillStyle = '#e9ebee'; g.fillRect(0, 0, S, S); h.fillStyle = '#808080'; h.fillRect(0, 0, S, S);
    // ventiler: mörka urtag i rader framifrån och bakåt på ovansidan (u = runt, v = uppifrån)
    for (const u of [-0.07, -0.025, 0.025, 0.07]) for (const [v0, v1] of [[0.16, 0.34], [0.5, 0.64]]) {
      const x = ((u + 1) % 1) * S, xs = [x, x - S, x + S];
      for (const xx of xs) { g.fillStyle = '#1a1c1f'; g.beginPath(); g.roundRect(xx - 6, v0 * S, 12, (v1 - v0) * S, 6); g.fill(); h.fillStyle = '#202020'; h.beginPath(); h.roundRect(xx - 7, v0 * S, 14, (v1 - v0) * S, 7); h.fill(); }
    }
    for (const u of [0.43, 0.5, 0.57]) { g.fillStyle = '#1a1c1f'; g.beginPath(); g.roundRect(u * S - 6, 0.58 * S, 12, 0.18 * S, 6); g.fill(); h.fillStyle = '#202020'; h.beginPath(); h.roundRect(u * S - 7, 0.58 * S, 14, 0.18 * S, 7); h.fill(); }
    g.fillStyle = '#16181b'; g.fillRect(0, 0.93 * S, S, 0.07 * S);
    weave(h, S, S, 3);
    return { map: colTex(c), normalMap: normalFrom(hc, 3) };
  }
  function strapTex() {
    const [c, g] = cv(512, 32); g.fillStyle = '#121212'; g.fillRect(0, 0, 512, 32);
    for (let x = 0; x < 512; x += 64) { g.fillStyle = '#e8742a'; g.fillRect(x + 4, 6, 26, 20); g.fillStyle = '#f2f2f2'; g.fillRect(x + 34, 10, 22, 12); }
    g.fillStyle = '#2a2a2a'; g.fillRect(0, 0, 512, 3); g.fillRect(0, 29, 512, 3);
    const t = colTex(c); t.wrapS = THREE.RepeatWrapping; return t;
  }
  function skiTex() {
    const W = 128, Hh = 1024, [c, g] = cv(W, Hh), Y = v => (1 - v) * Hh;   // v = 0 bakänden, 1 spetsen
    g.fillStyle = '#16181c'; g.fillRect(0, 0, W, Hh);
    const gr = g.createLinearGradient(0, Y(0.74), 0, Y(1)); gr.addColorStop(0, '#16181c'); gr.addColorStop(0.15, '#d8551b'); gr.addColorStop(1, '#f07a2a'); g.fillStyle = gr; g.fillRect(0, Y(1), W, Y(0.74) - Y(1));
    g.fillStyle = '#d8551b'; g.fillRect(0, Y(0.06), W, Y(0) - Y(0.06));
    g.strokeStyle = '#e9e9e9'; g.lineWidth = 3; for (const x of [W * 0.3, W * 0.7]) { g.beginPath(); g.moveTo(x, Y(0.08)); g.lineTo(x, Y(0.7)); g.stroke(); }
    // mönster av trianglar framför bindningen
    g.fillStyle = '#3a3e45'; for (let i = 0; i < 9; i++) { const v = 0.56 + i * 0.018; g.beginPath(); g.moveTo(W * 0.5, Y(v + 0.014)); g.lineTo(W * 0.18, Y(v)); g.lineTo(W * 0.82, Y(v)); g.fill(); }
    g.fillStyle = '#8b9199'; g.fillRect(W * 0.2, Y(0.53), W * 0.6, Y(0.4) - Y(0.53));
    g.fillStyle = '#e9e9e9'; g.beginPath(); g.moveTo(W * 0.5, Y(0.3)); g.lineTo(W * 0.25, Y(0.2)); g.lineTo(W * 0.75, Y(0.2)); g.fill();
    return colTex(c);
  }

  // ---------- material ----------
  const jt = jacketTex(), pt = pantsTex(), ht = helmetTex();
  const fabric = (t, sheenC, rough = 0.78) => new THREE.MeshPhysicalMaterial({ map: t.map, normalMap: t.normalMap, normalScale: new THREE.Vector2(0.9, 0.9), roughness: rough, metalness: 0, sheen: 1, sheenRoughness: 0.55, sheenColor: new THREE.Color(sheenC), envMapIntensity: 0.7 });
  const M = {
    jacket: fabric(jt, 0x6a3a38), pants: fabric(pt, 0x3a3d44, 0.82),
    gaiter: new THREE.MeshPhysicalMaterial({ color: 0x2d3036, roughness: 0.9, sheen: 1, sheenRoughness: 0.6, sheenColor: new THREE.Color(0x55585e) }),
    helmet: new THREE.MeshPhysicalMaterial({ map: ht.map, normalMap: ht.normalMap, roughness: 0.42, clearcoat: 0.35, clearcoatRoughness: 0.4 }),
    rubber: new THREE.MeshStandardMaterial({ color: 0x141517, roughness: 0.75 }),
    lens: new THREE.MeshPhysicalMaterial({ color: 0xffb060, metalness: 1, roughness: 0.06, iridescence: 1, iridescenceIOR: 1.6, iridescenceThicknessRange: [220, 520], envMapIntensity: 1.6 }),
    strap: new THREE.MeshStandardMaterial({ map: strapTex(), roughness: 0.8 }),
    glove: new THREE.MeshPhysicalMaterial({ color: 0x1b1c1f, roughness: 0.55, sheen: 0.6, sheenRoughness: 0.4, sheenColor: new THREE.Color(0x444850) }),
    palm: new THREE.MeshStandardMaterial({ color: 0x3a2c22, roughness: 0.62 }),
    boot: new THREE.MeshPhysicalMaterial({ color: 0x1d2024, roughness: 0.32, clearcoat: 0.6, clearcoatRoughness: 0.25 }),
    bootAcc: new THREE.MeshPhysicalMaterial({ color: 0xd8551b, roughness: 0.35, clearcoat: 0.5 }),
    metal: new THREE.MeshStandardMaterial({ color: 0xb9bfc6, roughness: 0.3, metalness: 1 }),
    alu: new THREE.MeshStandardMaterial({ color: 0x8d949c, roughness: 0.38, metalness: 0.9 }),
    plastic: new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.5 }),
    skiTop: new THREE.MeshPhysicalMaterial({ map: skiTex(), roughness: 0.35, clearcoat: 0.55, clearcoatRoughness: 0.18, envMapIntensity: 0.6 }),
    skiSide: new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.45 }),
    skiBase: new THREE.MeshStandardMaterial({ color: 0x0c0d0f, roughness: 0.35 }),
    edge: new THREE.MeshStandardMaterial({ color: 0xc8ccd2, roughness: 0.25, metalness: 1 }),
    pole: new THREE.MeshStandardMaterial({ color: 0x9aa1a9, roughness: 0.28, metalness: 0.95 }),
  };

  // ---------- skelett ----------
  const root = new THREE.Group(), pivot = new THREE.Group(), inner = new THREE.Group(), lean = new THREE.Group(), skis = new THREE.Group(), body = new THREE.Group();
  root.add(pivot); pivot.position.y = 0.9; pivot.add(inner); inner.position.y = -0.9; inner.add(lean); lean.add(skis, body);
  const bones = [], bone = (parent, x, y, z) => { const b = new THREE.Bone(); b.position.set(x, y, z); parent.add(b); bones.push(b); return b; };
  const pelvis = bone(body, 0, P_Y, 0), spine = bone(pelvis, 0, SPINE, -0.005), chest = bone(spine, 0, CHEST, 0), neck = bone(chest, 0, NECK, -0.01), head = bone(neck, 0, HEAD, 0.01);
  const legs = [-1, 1].map(s => { const thigh = bone(pelvis, s * HIP_X, HIP_Y - P_Y, 0), shin = bone(thigh, 0, -THIGH, 0); return { s, thigh, shin }; });
  const arms = [-1, 1].map(s => { const ua = bone(chest, s * SH_X, 0.17, -0.01), fa = bone(ua, 0, -UARM, 0), hand = bone(fa, 0, -FARM, 0); return { s, ua, fa, hand }; });
  const BI = b => bones.indexOf(b);
  root.updateMatrixWorld(true);
  const bw = (b, o = V(0, 0, 0)) => b.localToWorld(o.clone());   // ledens läge i bindningspose (kroppsrum)

  // ---------- svept yta längs en kedja av ringar ----------
  // ring: { c: Vector3, rx, rf, rb, p (superellips), w: [[ben, vikt], ...] }; axeln följer ringarnas mittpunkter, z-referens framåt
  function loft(rings, seg, uv, opt = {}) {
    const n = rings.length, pos = [], skI = [], skW = [], uvs = [], idx = [], P = [];
    const ax = [], zref = opt.zref || V(0, 0, 1);
    for (let i = 0; i < n; i++) { const a = rings[Math.max(0, i - 1)].c, b = rings[Math.min(n - 1, i + 1)].c; ax.push(b.clone().sub(a)); }
    for (let i = 0; i < n; i++) if (ax[i].lengthSq() < 1e-10) { for (let k = 1; k < n; k++) { const q = ax[Math.min(n - 1, i + k)].lengthSq() > 1e-10 ? ax[Math.min(n - 1, i + k)] : ax[Math.max(0, i - k)]; if (q.lengthSq() > 1e-10) { ax[i] = q.clone(); break; } } }
    ax.forEach(a => a.normalize());
    if (opt.axis) for (let i = 0; i < n; i++) ax[i].copy(opt.axis);
    let len = [0]; for (let i = 1; i < n; i++) len.push(len[i - 1] + rings[i].c.distanceTo(rings[i - 1].c) + (rings[i].lip ? 0.01 : 0));
    const L = len[n - 1] || 1;
    for (let i = 0; i < n; i++) {
      const r = rings[i], Y = ax[i], Z = zref.clone().addScaledVector(Y, -zref.dot(Y)).normalize(), X = new THREE.Vector3().crossVectors(Y, Z), p = r.p || 2, e = 2 / p;
      const row = [];
      for (let j = 0; j <= seg; j++) {
        const a = j / seg * TAU, s = Math.sin(a), c = Math.cos(a);
        const x = r.rx * Math.sign(s) * Math.pow(Math.abs(s), e), z = (c >= 0 ? r.rf : r.rb) * Math.sign(c) * Math.pow(Math.abs(c), e) + (r.zo || 0);
        const v = r.c.clone().addScaledVector(X, x).addScaledVector(Z, z); if (r.bulge) r.bulge(v, a);
        pos.push(v.x, v.y, v.z); row.push(v);
        const w = r.w.slice(0, 4); while (w.length < 4) w.push([0, 0]); const sum = w.reduce((q, t) => q + t[1], 0) || 1;
        skI.push(...w.map(t => BI(t[0]) < 0 ? 0 : BI(t[0]))); skW.push(...w.map(t => t[1] / sum));
        uvs.push(j / seg, lerp(uv[0], uv[1], len[i] / L));
      }
      P.push(row);
    }
    for (let i = 0; i < n - 1; i++) for (let j = 0; j < seg; j++) { const a = i * (seg + 1) + j, b = a + seg + 1; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    // normaler ur grannpunkter (runt ringen och längs svepet), utan söm
    const nor = [];
    for (let i = 0; i < n; i++) for (let j = 0; j <= seg; j++) {
      const jm = (j - 1 + seg) % seg, jp = (j + 1) % seg, tu = P[i][jp].clone().sub(P[i][jm]), tv = P[Math.min(n - 1, i + 1)][j % seg].clone().sub(P[Math.max(0, i - 1)][j % seg]);
      const nn = new THREE.Vector3().crossVectors(tu, tv).normalize();
      if (rings[i].lip) nn.copy(ax[i]).multiplyScalar(i === 0 ? -1 : 1).lerp(nn, 0.3).normalize();
      nor.push(nn.x, nn.y, nn.z);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skI, 4)); g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skW, 4)); g.setIndex(idx);
    return g;
  }
  const merge = gs => {
    const out = new THREE.BufferGeometry(), names = Object.keys(gs[0].attributes), idx = []; let off = 0;
    for (const nme of names) { const it = gs[0].attributes[nme].itemSize, arr = gs.flatMap(g => Array.from(g.attributes[nme].array)); out.setAttribute(nme, nme === 'skinIndex' ? new THREE.Uint16BufferAttribute(arr, it) : new THREE.Float32BufferAttribute(arr, it)); }
    for (const g of gs) { for (const i of g.index.array) idx.push(i + off); off += g.attributes.position.count; }
    out.setIndex(idx); return out;
  };
  const R = (y, rx, rf, rb, w, o = {}) => ({ c: V(o.x || 0, y, o.z || 0), rx, rf, rb, w, ...o });

  // jackan: bål från snökanten till kragen; framkanten sitter högre än bakkanten
  const hem = (v, a, k = 1) => { v.y += Math.max(0, Math.cos(a)) * 0.045 * k; };
  const torsoRings = [
    R(0.8, 0.168, 0.125, 0.13, [[pelvis, 1]], { lip: 1, bulge: hem }),
    R(0.8, 0.192, 0.148, 0.152, [[pelvis, 1]], { bulge: hem }),
    R(0.86, 0.19, 0.145, 0.152, [[pelvis, 1]], { bulge: (v, a) => hem(v, a, 0.5) }),
    R(0.94, 0.184, 0.138, 0.155, [[pelvis, 1]]),
    R(1.03, 0.172, 0.128, 0.142, [[pelvis, 0.7], [spine, 0.3]]),
    R(1.12, 0.168, 0.128, 0.132, [[pelvis, 0.2], [spine, 0.8]]),
    R(1.21, 0.175, 0.137, 0.132, [[spine, 0.7], [chest, 0.3]]),
    R(1.30, 0.188, 0.15, 0.137, [[spine, 0.2], [chest, 0.8]]),
    R(1.39, 0.2, 0.153, 0.142, [[chest, 1]]),
    R(1.46, 0.198, 0.142, 0.14, [[chest, 1]], { p: 2.6 }),
    R(1.505, 0.182, 0.122, 0.127, [[chest, 1]], { p: 2.8 }),
    R(1.545, 0.145, 0.108, 0.106, [[chest, 0.85], [neck, 0.15]]),
    R(1.575, 0.104, 0.1, 0.094, [[chest, 0.5], [neck, 0.5]]),
    R(1.615, 0.1, 0.102, 0.095, [[neck, 1]]),
    R(1.66, 0.1, 0.102, 0.096, [[neck, 0.3], [head, 0.7]]),
    R(1.66, 0.087, 0.09, 0.083, [[neck, 0.3], [head, 0.7]], { lip: 1 }),
  ];
  const sleeve = (s) => {
    const S = bw(arms[s > 0 ? 1 : 0].ua), dir = V(0, -1, 0), at = t => S.clone().addScaledVector(dir, t), ua = arms[s > 0 ? 1 : 0].ua, fa = arms[s > 0 ? 1 : 0].fa;
    const r = (t, rad, w, o = {}) => ({ c: at(t), rx: rad * (o.sx || 1), rf: rad * (o.sf || 1), rb: rad * (o.sb || 1), w, ...o });
    return [
      r(-0.045, 0.05, [[chest, 1]]), r(-0.005, 0.07, [[chest, 0.55], [ua, 0.45]], { sx: 0.92 }), r(0.05, 0.073, [[chest, 0.15], [ua, 0.85]]), r(0.12, 0.068, [[ua, 1]]), r(0.2, 0.064, [[ua, 1]]),
      r(0.255, 0.061, [[ua, 0.85], [fa, 0.15]]), r(0.3, 0.06, [[ua, 0.5], [fa, 0.5]], { sb: 1.08 }), r(0.345, 0.058, [[ua, 0.15], [fa, 0.85]]),
      r(0.42, 0.057, [[fa, 1]]), r(0.49, 0.058, [[fa, 1]]), r(0.54, 0.06, [[fa, 1]]), r(0.555, 0.058, [[fa, 1]]), r(0.555, 0.045, [[fa, 1]], { lip: 1 }),
    ];
  };
  const jacketGeo = merge([loft(torsoRings, 48, JR.torso), loft(sleeve(1), 28, JR.arm1), loft(sleeve(-1), 28, JR.arm0)]);

  // byxor: säte + två ben som går ner över pjäxornas skaft
  const seat = [
    R(1.08, 0.158, 0.118, 0.122, [[pelvis, 0.6], [spine, 0.4]]), R(1.0, 0.172, 0.124, 0.14, [[pelvis, 1]]), R(0.92, 0.18, 0.126, 0.152, [[pelvis, 1]]),
    R(0.86, 0.17, 0.12, 0.142, [[pelvis, 0.8], [legs[0].thigh, 0.1], [legs[1].thigh, 0.1]]), R(0.82, 0.12, 0.09, 0.1, [[pelvis, 0.6], [legs[0].thigh, 0.2], [legs[1].thigh, 0.2]]),
  ];
  const leg = s => {
    const L = legs[s > 0 ? 1 : 0], x = s * HIP_X, r = (y, rad, w, o = {}) => ({ c: V(x + (o.dx || 0) * s, y, o.dz || 0), rx: rad * (o.sx || 1), rf: rad * (o.sf || 1), rb: rad * (o.sb || 1), w, ...o });
    const kn = HIP_Y - THIGH;
    return [
      r(1.07, 0.104, [[pelvis, 1]], { dx: -0.01 }), r(0.99, 0.11, [[pelvis, 0.45], [L.thigh, 0.55]], { sb: 1.1 }), r(0.9, 0.106, [[pelvis, 0.12], [L.thigh, 0.88]], { sb: 1.06 }),
      r(0.8, 0.099, [[L.thigh, 1]]), r(0.71, 0.091, [[L.thigh, 1]]), r(kn + 0.055, 0.084, [[L.thigh, 0.85], [L.shin, 0.15]], { sf: 1.04 }),
      r(kn, 0.081, [[L.thigh, 0.5], [L.shin, 0.5]], { sf: 1.1 }), r(kn - 0.05, 0.078, [[L.thigh, 0.12], [L.shin, 0.88]], { sb: 1.05 }),
      r(kn - 0.13, 0.077, [[L.shin, 1]], { sb: 1.1 }), r(0.43, 0.08, [[L.shin, 1]], { sb: 1.05 }), r(0.38, 0.084, [[L.shin, 1]], { sf: 1.08 }), r(0.33, 0.087, [[L.shin, 1]], { sf: 1.1 }),
      r(0.305, 0.088, [[L.shin, 1]], { sf: 1.1 }), r(0.305, 0.076, [[L.shin, 1]], { lip: 1, sf: 1.08 }),
    ];
  };
  const pantsGeo = merge([loft(seat, 40, PR.seat), loft(leg(1), 32, PR.leg1), loft(leg(-1), 32, PR.leg0)]);

  const jacket = new THREE.SkinnedMesh(jacketGeo, M.jacket), pants = new THREE.SkinnedMesh(pantsGeo, M.pants);
  const skeleton = new THREE.Skeleton(bones);
  for (const m of [jacket, pants]) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; body.add(m); }
  root.updateMatrixWorld(true);
  jacket.bind(skeleton); pants.bind(skeleton);

  // ---------- fasta delar ----------
  const mesh = (g, m, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(g, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
  // superellipsoid (mjuka lådformer)
  function sEll(rx, ry, rz, e1, e2, ws = 24, hs = 16) {
    const g = new THREE.SphereGeometry(1, ws, hs), p = g.attributes.position, f = (v, e) => Math.sign(v) * Math.pow(Math.abs(v), e);
    for (let i = 0; i < p.count; i++) { p.setXYZ(i, f(p.getX(i), e2) * rx, f(p.getY(i), e1) * ry, f(p.getZ(i), e2) * rz); }
    g.computeVertexNormals(); return g;
  }
  // skal ur en profil som svepts runt (för hjälm och ansikte): r(φ, θ), θ uppifrån
  function shell(rFn, cut, ws, hs, map) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= hs; i++) for (let j = 0; j <= ws; j++) {
      const u = j / ws, phi = u * TAU, tmax = cut(phi), th = (i / hs) * tmax, r = rFn(phi, th);
      pos.push(Math.sin(th) * Math.sin(phi) * r[0], Math.cos(th) * r[1], Math.sin(th) * Math.cos(phi) * r[2]); uv.push(u, i / hs);
    }
    for (let i = 0; i < hs; i++) for (let j = 0; j < ws; j++) { const a = i * (ws + 1) + j, b = a + ws + 1; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    return g;
  }
  // huvud: ansiktet täcks av en halskrage/buff upp till goggles, hjälmen över
  const headC = V(0, 0.09, 0.015), HS = 1.1;
  const face = mesh(sEll(0.086, 0.104, 0.104, 0.9, 0.9, 28, 20), M.gaiter, head, headC.x, headC.y - 0.014, headC.z); face.receiveShadow = true;
  const nose = mesh(sEll(0.022, 0.03, 0.022, 1, 1, 10, 8), M.gaiter, head, 0, headC.y - 0.02, headC.z + 0.092);
  const helmetG = shell((phi, th) => { const fr = Math.cos(phi) > 0 ? 1.0 + 0.06 * Math.cos(phi) : 1.0; return [0.112 * HS, 0.112 * HS, 0.125 * fr * HS]; },
    phi => { const c = Math.cos(phi); return c > 0 ? lerp(1.66, 1.28, Math.pow(c, 1.6)) : lerp(1.66, 2.05, Math.pow(-c, 1.6)); }, 48, 18);
  const helmet = mesh(helmetG, M.helmet, head, headC.x, headC.y + 0.03, headC.z - 0.01); helmet.receiveShadow = true;
  const rim = (() => { const pts = []; for (let j = 0; j <= 48; j++) { const phi = j / 48 * TAU, c = Math.cos(phi), th = c > 0 ? lerp(1.66, 1.28, Math.pow(c, 1.6)) : lerp(1.66, 2.05, Math.pow(-c, 1.6)), fr = c > 0 ? 1 + 0.06 * c : 1; pts.push(V(Math.sin(th) * Math.sin(phi) * 0.113 * HS, Math.cos(th) * 0.113 * HS, Math.sin(th) * c * 0.126 * fr * HS)); }
    return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 64, 0.006, 6, true); })();
  mesh(rim, M.rubber, helmet);
  // goggles: ram, lins och band runt hjälmen
  const gogY = headC.y + 0.012, gogZ = headC.z;
  const frameG = (() => { const g = new THREE.CylinderGeometry(0.136, 0.136, 0.066, 40, 1, true, -1.05, 2.1); g.scale(0.93, 1, 1); return g; })();
  mesh(frameG, M.rubber, head, 0, gogY, gogZ - 0.012);
  const lensG = (() => { const g = new THREE.SphereGeometry(0.145, 36, 12, -0.98 + Math.PI / 2, 1.96, Math.PI / 2 - 0.27, 0.54); g.scale(0.93, 1.05, 1); return g; })();
  mesh(lensG, M.lens, head, 0, gogY, gogZ - 0.014);
  const strap = mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.034, 48, 1, true, 1.0, TAU - 2.0), M.strap, head, 0, headC.y + 0.03, headC.z - 0.01);
  strap.scale.set(0.95, 1, 1.03); strap.material.side = THREE.DoubleSide;
  M.strap.map.repeat.set(3, 1);
  // hakrem
  mesh(new THREE.TorusGeometry(0.082, 0.005, 5, 24, Math.PI), M.rubber, head, 0, headC.y - 0.02, headC.z - 0.02).rotation.set(0, 0, Math.PI);

  // handskar och stavar (handens -y = stavens riktning ner mot spetsen, +z = underarmens riktning)
  const FIST = 0.075;
  function gloveAndPole(hand, s) {
    const grp = new THREE.Group(); hand.add(grp);
    const fist = mesh(sEll(0.05, 0.056, 0.055, 0.55, 0.6, 24, 16), M.glove, grp, 0, 0.0, FIST);
    const knuck = mesh(sEll(0.044, 0.05, 0.03, 0.5, 0.5, 18, 12), M.glove, grp, 0, -0.005, FIST + 0.04);
    const palm = mesh(sEll(0.042, 0.052, 0.02, 0.6, 0.6, 16, 10), M.palm, grp, -s * 0.0, -0.002, FIST - 0.03); palm.scale.set(1, 1, 1);
    const thumb = mesh(new THREE.CapsuleGeometry(0.017, 0.04, 4, 10), M.glove, grp, -s * 0.035, 0.04, FIST + 0.022); thumb.rotation.set(0.5, 0, -s * 0.9);
    const gaunt = mesh(new THREE.CylinderGeometry(0.064, 0.056, 0.11, 22, 1, true), M.glove, grp, 0, 0.005, -0.01); gaunt.rotation.x = Math.PI / 2; gaunt.material = M.glove;
    mesh(new THREE.TorusGeometry(0.063, 0.006, 6, 22), M.palm, grp, 0, 0.005, -0.06);
    // stav: grepp, rem, skaft, korg, spets
    const pole = new THREE.Group(); pole.position.set(0, 0, FIST); grp.add(pole);
    const grip = new THREE.LatheGeometry([[0, 0.075], [0.017, 0.074], [0.022, 0.066], [0.019, 0.05], [0.0175, 0.02], [0.019, -0.01], [0.0175, -0.04], [0.019, -0.07], [0.016, -0.09], [0.011, -0.1], [0, -0.1]].map(p => new THREE.Vector2(p[0], p[1])), 18);
    mesh(grip, M.plastic, pole);
    const shaft = mesh(new THREE.CylinderGeometry(0.009, 0.0062, 1.04, 10), M.pole, pole, 0, -0.62, 0);
    const basket = mesh(new THREE.LatheGeometry([[0.006, 0.01], [0.012, 0.012], [0.04, 0.002], [0.047, -0.004], [0.045, -0.01], [0.012, -0.006], [0.006, -0.01]].map(p => new THREE.Vector2(p[0], p[1])), 20), M.plastic, pole, 0, -1.07, 0);
    mesh(new THREE.ConeGeometry(0.005, 0.04, 8).rotateX(Math.PI), M.metal, pole, 0, -1.135, 0);
    const strapL = mesh(new THREE.TorusGeometry(0.045, 0.004, 4, 18, Math.PI * 1.3), M.plastic, pole, 0, 0.06, -0.04); strapL.rotation.set(0, Math.PI / 2, 0.6);
    return { grp, pole };
  }
  const POLE_LEN = 1.155;   // greppets mitt till spetsen
  arms.forEach(a => Object.assign(a, gloveAndPole(a.hand, a.s)));

  // skidor: 170 cm, midja 75 mm, spets 122, bakände 106; rocker i spetsen; bindning, platta och pjäxa
  function skiGeo() {
    const prof = [[-0.8, 0.044], [-0.765, 0.053], [-0.6, 0.051], [-0.3, 0.043], [0, 0.0375], [0.3, 0.046], [0.6, 0.059], [0.7, 0.061], [0.8, 0.056], [0.87, 0.044], [0.9, 0.02]];
    const hw = z => { for (let i = 1; i < prof.length; i++) if (z <= prof[i][0]) { const [a, wa] = prof[i - 1], [b, wb] = prof[i], t = (z - a) / (b - a), k = t * t * (3 - 2 * t); return lerp(wa, wb, k); } return 0.02; };
    const base = z => z > 0.6 ? 0.068 * Math.pow((z - 0.6) / 0.3, 2.1) : z < -0.7 ? 0.024 * Math.pow((-0.7 - z) / 0.1, 2) : 0;
    const th = z => lerp(0.0065, 0.0175, smooth(0.85, 0.15, Math.abs(z - 0.03)));
    const N = 90, zs = []; for (let i = 0; i <= N; i++) zs.push(lerp(-0.8, 0.9, i / N));
    const top = [], side = [], bot = [], edges = [];
    const quadStrip = (arr, rows, uvs) => { const pos = [], uv = [], idx = [], C = rows[0].length;
      rows.forEach((r, i) => r.forEach((p, j) => { pos.push(...p); uv.push(uvs ? uvs(i, j) : [0, 0]); }));
      for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < C - 1; j++) { const a = i * C + j, b = a + C; idx.push(a, b, a + 1, b, b + 1, a + 1); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv.flat(), 2)); g.setIndex(idx); g.computeVertexNormals(); arr.push(g); };
    const topRows = [], sideL = [], sideR = [], botRows = [], eL = [], eR = [];
    for (const z of zs) {
      const w = hw(z), y0 = base(z), t = th(z), ty = x => y0 + t * (1 - 0.18 * Math.pow(x / w, 2));
      topRows.push([-0.97, -0.75, -0.4, 0, 0.4, 0.75, 0.97].map(f => [-f * w, ty(f * w), z]).reverse());
      sideL.push([[w * 0.985, ty(w * 0.97), z], [w, y0 + 0.0025, z]]); sideR.push([[-w, y0 + 0.0025, z], [-w * 0.985, ty(-w * 0.97), z]]);
      botRows.push([[w - 0.002, y0, z], [0, y0 - 0.0006, z], [-w + 0.002, y0, z]]); eL.push([[w, y0 + 0.0025, z], [w - 0.002, y0, z]]); eR.push([[-w + 0.002, y0, z], [-w, y0 + 0.0025, z]]);
    }
    quadStrip(top, topRows, (i, j) => [j / 6, i / N]); quadStrip(side, sideL); quadStrip(side, sideR); quadStrip(bot, botRows); quadStrip(edges, eL); quadStrip(edges, eR);
    // lock i båda ändar (bakänden syns hela tiden bakifrån)
    for (const [i, sgn] of [[0, -1], [N, 1]]) {
      const z = zs[i], w = hw(z), y0 = base(z), ring = [[-w, y0 + 0.0025]].concat(topRows[i].map(p => [p[0], p[1]]), [[w, y0 + 0.0025], [w - 0.002, y0], [-w + 0.002, y0]]);
      const cx = 0, cy = y0 + th(z) * 0.5, pos = [cx, cy, z], idx = []; ring.forEach(p => pos.push(p[0], p[1], z));
      for (let k = 0; k < ring.length; k++) { const p = k + 1, q = (k + 1) % ring.length + 1; sgn > 0 ? idx.push(0, q, p) : idx.push(0, p, q); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); side.push(g); }
    return { top: top[0], side, bot: bot[0], edges, hw, base, th };
  }
  const SG = skiGeo();
  // pjäxans underskal (följer skidan) och skaft (följer smalbenet)
  function bootLowerGeo() {
    const sec = [[-0.135, 0.084, 0.145], [-0.12, 0.094, 0.19], [-0.08, 0.1, 0.215], [-0.02, 0.102, 0.222], [0.03, 0.102, 0.205], [0.07, 0.099, 0.168], [0.11, 0.095, 0.132], [0.145, 0.088, 0.104], [0.17, 0.074, 0.088], [0.185, 0.05, 0.072]];
    const rows = [], seg = 24, SOLE = 0.042;
    for (const [z, w, top] of sec) { const row = []; for (let j = 0; j <= seg; j++) { const a = j / seg * TAU, s = Math.sin(a), c = Math.cos(a), e = 2 / 3.2;
      const x = w / 2 * Math.sign(s) * Math.pow(Math.abs(s), e), yc = (SOLE + top) / 2, hy = (top - SOLE) / 2, y = c >= 0 ? yc + hy * Math.sign(c) * Math.pow(Math.abs(c), e) : Math.max(SOLE, yc + hy * Math.sign(c) * Math.pow(Math.abs(c), 0.35)); row.push([x, y, z]); } rows.push(row); }
    const pos = [], idx = []; rows.forEach(r => r.forEach(p => pos.push(...p))); const C = seg + 1;
    for (let i = 0; i < rows.length - 1; i++) for (let j = 0; j < seg; j++) { const a = i * C + j, b = a + C; idx.push(a, b, a + 1, b, b + 1, a + 1); }
    // ändar
    for (const [i, flip] of [[0, false], [rows.length - 1, true]]) { const cI = pos.length / 3, r = rows[i], m = r.reduce((q, p) => [q[0] + p[0] / r.length, q[1] + p[1] / r.length, q[2] + p[2] / r.length], [0, 0, 0]); pos.push(...m); for (let j = 0; j < seg; j++) flip ? idx.push(cI, i * C + j + 1, i * C + j) : idx.push(cI, i * C + j, i * C + j + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
  }
  const bootLowerG = bootLowerGeo();
  const cuffG = (() => { const g = new THREE.CylinderGeometry(0.069, 0.064, 0.32, 26, 4, true); g.translate(0, 0.12, 0); const p = g.attributes.position; for (let i = 0; i < p.count; i++) { const z = p.getZ(i); if (z > 0) p.setZ(i, z * 1.14); } g.computeVertexNormals(); return g; })();
  const skiPair = [-1, 1].map(s => {
    const g = new THREE.Group(); skis.add(g); g.position.x = s * 0.11;
    const sk = (geo, m) => { const o = mesh(geo, m, g); o.receiveShadow = true; return o; };
    sk(SG.top, M.skiTop); SG.side.forEach(x => sk(x, M.skiSide)); sk(SG.bot, M.skiBase); SG.edges.forEach(x => sk(x, M.edge));
    const t = SG.th(0);
    mesh(new THREE.BoxGeometry(0.068, 0.012, 0.5), M.alu, g, 0, t + 0.006, 0.0);
    // tåbit och hälbit
    const toe = mesh(sEll(0.04, 0.028, 0.035, 0.5, 0.5, 16, 10), M.plastic, g, 0, t + 0.04, 0.205);
    mesh(new THREE.BoxGeometry(0.075, 0.01, 0.03), M.alu, g, 0, t + 0.06, 0.188);
    const heel = mesh(sEll(0.042, 0.04, 0.05, 0.5, 0.5, 16, 10), M.plastic, g, 0, t + 0.05, -0.175);
    const lever = mesh(new THREE.BoxGeometry(0.03, 0.012, 0.09), M.bootAcc, g, 0, t + 0.085, -0.205); lever.rotation.x = -0.35;
    for (const q of [-1, 1]) { const br = mesh(new THREE.BoxGeometry(0.006, 0.006, 0.09), M.alu, g, q * 0.045, t + 0.018, -0.12); br.rotation.x = 0.35; }
    // pjäxans underskal, spännen och hälkappa
    const PT = t + 0.012, lower = mesh(bootLowerG, M.boot, g, 0, PT + 0.008 - 0.042, -0.02); lower.receiveShadow = true;
    mesh(new THREE.BoxGeometry(0.104, 0.012, 0.325), M.rubber, g, 0, PT + 0.006, -0.0);
    for (const [z, y] of [[0.085, 0.165], [0.04, 0.2]]) { const b = mesh(new THREE.BoxGeometry(0.012, 0.02, 0.05), M.metal, g, s * 0.056, t + y - 0.04, z); b.rotation.z = s * -0.5; }
    const anchor = new THREE.Object3D(); anchor.position.set(0, ANK_Y, -0.02); g.add(anchor);
    return { s, g, anchor };
  });
  // skaftet följer smalbenet: spännen, power strap och gångjärnsnit
  legs.forEach(L => {
    const c = mesh(cuffG, M.boot, L.shin, 0, -SHIN + 0.0, 0.0); c.receiveShadow = true; c.material = M.boot;
    mesh(new THREE.CylinderGeometry(0.074, 0.074, 0.04, 24, 1, true), M.rubber, L.shin, 0, -SHIN + 0.255, 0.004).scale.z = 1.1;
    for (const y of [0.07, 0.16]) { const b = mesh(new THREE.BoxGeometry(0.014, 0.022, 0.055), M.metal, L.shin, L.s * 0.064, -SHIN + y, 0.01); b.rotation.y = L.s * 0.25; }
    mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.006, 10).rotateZ(Math.PI / 2), M.bootAcc, L.shin, L.s * 0.071, -SHIN + 0.005, -0.01);
  });

  // ---------- pose och invers kinematik ----------
  const _a = V(0, 0, 0), _b = V(0, 0, 0), _c = V(0, 0, 0), _d = V(0, 0, 0), _p = V(0, 0, 0), _X = V(0, 0, 0), _Y = V(0, 0, 0), _Z = V(0, 0, 0), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _pq = new THREE.Quaternion();
  function basis(Y, Zref, out) { _Z.copy(Zref).addScaledVector(Y, -Zref.dot(Y)); if (_Z.lengthSq() < 1e-8) _Z.set(0, 0, 1).addScaledVector(Y, -Y.z); _Z.normalize(); _X.crossVectors(Y, _Z); _m.makeBasis(_X, Y, _Z); return out.setFromRotationMatrix(_m); }
  function setWorld(obj, wq) { obj.parent.getWorldQuaternion(_pq); obj.quaternion.copy(_pq.invert().multiply(wq)); obj.updateMatrixWorld(true); }
  const wq1 = new THREE.Quaternion(), wq2 = new THREE.Quaternion(), X1 = V(0, 0, 0), Y2 = V(0, 0, 0), Z2 = V(0, 0, 0);
  // benen: knät pekar framåt över tårna, lite utåt
  function ikLeg(L, T, fwd, side) {
    _c.copy(fwd).multiplyScalar(1).add(side.clone().multiplyScalar(L.s * 0.12)).normalize();
    L.thigh.getWorldPosition(_a); _d.copy(T).sub(_a); const d = clamp(_d.length(), 0.05, THIGH + SHIN - 1e-4); _d.normalize();
    const cosA = (THIGH * THIGH + d * d - SHIN * SHIN) / (2 * THIGH * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _p.copy(_c).addScaledVector(_d, -_c.dot(_d)).normalize();
    const K = _b.copy(_a).addScaledVector(_d, THIGH * cosA).addScaledVector(_p, THIGH * sinA);
    _Y.copy(_a).sub(K).normalize(); basis(_Y, _p, wq1); setWorld(L.thigh, wq1); X1.set(1, 0, 0).applyQuaternion(wq1);
    Y2.copy(K).sub(T).normalize(); Z2.crossVectors(X1, Y2); _m.makeBasis(X1, Y2, Z2); wq2.setFromRotationMatrix(_m); setWorld(L.shin, wq2);
  }
  // armen: armbågen pekar utåt och bakåt
  function ikArm(A, W, elbowPole) {
    A.ua.getWorldPosition(_a); _d.copy(W).sub(_a); const d = clamp(_d.length(), 0.08, UARM + FARM - 1e-3); _d.normalize();
    const cosA = (UARM * UARM + d * d - FARM * FARM) / (2 * UARM * d), sinA = Math.sqrt(Math.max(0, 1 - cosA * cosA));
    _p.copy(elbowPole).addScaledVector(_d, -elbowPole.dot(_d)); if (_p.lengthSq() < 1e-8) _p.set(0, -1, 0); _p.normalize();
    const E = _b.copy(_a).addScaledVector(_d, UARM * cosA).addScaledVector(_p, UARM * sinA);
    _Y.copy(_a).sub(E).normalize(); _c.copy(W).sub(E).normalize();
    _Z.copy(_c).addScaledVector(_Y, -_c.dot(_Y)); if (_Z.lengthSq() < 1e-6) _Z.copy(_p).negate(); _Z.normalize();
    X1.crossVectors(_Y, _Z); _m.makeBasis(X1, _Y, _Z); wq1.setFromRotationMatrix(_m); setWorld(A.ua, wq1);
    Y2.copy(_c).negate(); Z2.crossVectors(X1, Y2); _m.makeBasis(X1, Y2, Z2); wq2.setFromRotationMatrix(_m); setWorld(A.fa, wq2);
  }
  const st = { plantHit: [true, true], plantT: [-9, -9], plantP: [V(0, 0, 0), V(0, 0, 0)], lastSide: 0, tipW: [V(0, 0, 0), V(0, 0, 0)], tipInit: false, gripW: [V(0, 0, 0), V(0, 0, 0)], fwdA: [V(0, 0, 1), V(0, 0, 1)], t: 0, look: new THREE.Quaternion() };
  const tmpQ = new THREE.Quaternion(), upW = V(0, 1, 0), fwdW = V(0, 0, 0), sideW = V(0, 0, 0), bodyUp = V(0, 0, 0), G = V(0, 0, 0), Wt = V(0, 0, 0), tip = V(0, 0, 0), pd = V(0, 0, 0);
  const toW = (obj, x, y, z, out) => obj.localToWorld(out.set(x, y, z));
  const dirW = (obj, x, y, z, out) => { obj.getWorldQuaternion(tmpQ); return out.set(x, y, z).applyQuaternion(tmpQ); };

  // P: { crouch, tuck, grab, balance, sitting, drag, flail, time, speed, steer, inc, ground, groundH(x,z) }
  function animate(dt, P) {
    st.t += dt; const c = P.sitting ? 0 : clamp(P.crouch, 0, 1), tuck = P.sitting ? 0 : clamp(P.tuck, 0, 1), inc = lean.rotation.z;
    // skidorna: kanterna på snön, insidans skida högre upp i lutningens ram
    const stance = 0.105 + Math.min(0.05, Math.abs(inc) * 0.05);
    skiPair.forEach(k => {
      k.g.position.x = k.s * stance; k.g.rotation.set(0, 0, 0);
      if (P.sitting) { k.g.position.set(k.s * 0.11, 0.66 - 0.44 - ANK_Y + 0.02, 0.44); k.g.rotation.x = 0.28; }
      else k.g.position.set(k.s * stance, P.ground ? clamp(-k.g.position.x * Math.tan(inc), -0.16, 0.16) : 0, 0);
    });
    // bäcken: höjd ur knäböjen, bakåt vid djup böj, in mot svängen (angulation)
    const flex = 0.2 + c * 0.95, hipY = ANK_Y + (THIGH + SHIN) * Math.cos(flex) * 0.985 - Math.abs(inc) * 0.06;
    const lat = P.ground ? clamp(-inc * 0.16, -0.09, 0.09) : 0, bob = P.ground ? Math.sin(st.t * 9.1) * 0.003 * clamp(P.speed / 15, 0, 1) : 0;
    if (P.sitting) pelvis.position.set(0, 0.66, -0.06); else pelvis.position.set(lat, hipY + 0.025 + bob, -0.1 * c - 0.03 * tuck);
    const trunk = P.sitting ? -0.12 : 0.22 + c * 0.38 + tuck * 0.62;
    pelvis.rotation.set(trunk * 0.4, 0, P.ground ? inc * 0.18 : 0);
    spine.rotation.set(trunk * 0.33, P.ground ? -P.steer * 0.12 : 0, P.ground ? inc * 0.22 : 0);
    chest.rotation.set(trunk * 0.27 - (P.sitting ? 0 : tuck * 0.15), 0, P.ground ? inc * 0.12 : 0);
    root.updateMatrixWorld(true);
    // ben
    dirW(lean, 0, 0, 1, fwdW); dirW(lean, 1, 0, 0, sideW);
    legs.forEach((L, i) => { const k = skiPair[i]; k.anchor.getWorldPosition(G); const f = P.sitting ? dirW(k.g, 0, 0.6, 1, _d).normalize().clone() : dirW(k.g, 0, 0.05, 1, _d).normalize().clone(); ikLeg(L, G, f, sideW); });
    // huvud: blicken framåt längs skidorna och horisonten hålls nästan rak
    dirW(body, 0, 0, 0, bodyUp); bodyUp.set(0, 1, 0).applyQuaternion(tmpQ);
    _c.copy(fwdW); _c.y -= 0.18 + c * 0.1; _c.normalize(); _Y.copy(upW).lerp(bodyUp, P.ground ? 0.35 : 0.8).normalize();
    _X.crossVectors(_Y, _c).normalize(); _Z.crossVectors(_X, _Y); _m.makeBasis(_X, _Y, _Z); _q.setFromRotationMatrix(_m);
    chest.getWorldQuaternion(_pq); const rel = _pq.clone().invert().multiply(_q); const relN = new THREE.Quaternion().slerp(rel, 0.45);
    neck.quaternion.copy(relN); neck.updateMatrixWorld(true); neck.getWorldQuaternion(_pq); head.quaternion.copy(_pq.invert().multiply(_q)); head.quaternion.slerp(new THREE.Quaternion(), 0.15); head.updateMatrixWorld(true);
    // armar och stavar
    const back = V(0, 0, 0), down = V(0, 0, 0);
    dirW(body, 0, 0, -1, back); dirW(body, 0, -1, 0, down);
    // stavisättning vid svängstart på svängens insida
    const side = P.steer > 0.3 ? 1 : P.steer < -0.3 ? -1 : 0;
    if (P.ground && !P.sitting && P.speed > 3.5 && tuck < 0.3 && side && side !== st.lastSide) { const i = side > 0 ? 1 : 0; if (st.t - st.plantT[i] > 0.5) { st.plantT[i] = st.t; st.plantHit[i] = false; } }
    if (side) st.lastSide = side;
    if (!st.tipInit) { arms.forEach((A, i) => { toW(chest, A.s * 0.3, -0.3, 0.42, st.gripW[i]); st.tipW[i].copy(st.gripW[i]).addScaledVector(down, 1); }); st.tipInit = true; }
    arms.forEach((A, i) => {
      const s = A.s; let gx = s * 0.31, gy = -0.25 + c * 0.04, gz = 0.38 + c * 0.05;
      if (tuck > 0) { gx = lerp(gx, s * 0.1, tuck); gy = lerp(gy, 0.3, tuck); gz = lerp(gz, 0.26, tuck); }
      if (P.balance) { gx = s * 0.62; gy = -0.06; gz = 0.12; }
      if (P.flail) { gx = s * (0.35 + 0.2 * Math.sin(P.time * 5 + i * 2)); gy = 0.1 * Math.sin(P.time * 7 + i); gz = 0.2 + 0.25 * Math.cos(P.time * 6 + i); }
      if (P.sitting) { gx = s * 0.2; gy = -0.38; gz = 0.36; }
      const pt = st.t - st.plantT[i], planting = pt >= 0 && pt < 0.55;
      if (planting) { const sw = smooth(0, 0.22, pt) * (1 - smooth(0.3, 0.55, pt)); gz += sw * 0.14; gy -= sw * 0.05; gx += s * sw * 0.03; }
      toW(chest, gx, gy, gz, G);
      // drag-lift: handen upp mot bygeln
      if (P.drag && s > 0) toW(body, 0.05, 1.62, 0.12, G);
      if (P.grab && s > 0) { const k = skiPair[1]; toW(k.g, 0.05, 0.06, 0.22, G); }
      st.gripW[i].lerp(G, P.flail || P.grab ? 1 : 1 - Math.exp(-dt * 18)); G.copy(st.gripW[i]);
      // stavspetsens mål: släpar bakåt-nedåt, i hukning bakåt under armarna, vid isättning fast i snön
      if (P.sitting) tip.copy(G).addScaledVector(down, 0.8).addScaledVector(fwdW, 0.25);
      else if (tuck > 0.5) tip.copy(G).addScaledVector(back, 0.95).addScaledVector(down, -0.15).addScaledVector(sideW, s * 0.08);
      else if (P.balance) tip.copy(G).addScaledVector(down, 0.85).addScaledVector(sideW, s * 0.4);
      else tip.copy(G).addScaledVector(down, 0.78).addScaledVector(back, 0.72 + P.speed * 0.012).addScaledVector(sideW, s * 0.12);
      // stavspetsen når snön: meddela spelet (ljud)
      if (planting && pt > 0.17 && !st.plantHit[i]) { st.plantHit[i] = true; if (P.onPlant) P.onPlant(i); }
      if (planting && P.groundH) {
        if (pt < 0.2) { const k = skiPair[i]; toW(k.g, s * 0.2, 0, 0.75, st.plantP[i]); st.plantP[i].y = P.groundH(st.plantP[i].x, st.plantP[i].z); }
        const w = smooth(0.06, 0.2, pt) * (1 - smooth(0.4, 0.55, pt)); tip.lerp(st.plantP[i], w);
      }
      st.tipW[i].lerp(tip, P.flail ? 1 : 1 - Math.exp(-dt * (planting ? 30 : 10)));
      pd.copy(st.tipW[i]).sub(G).normalize();
      // handens riktning: -y längs staven, +z i underarmens riktning (från förra bilden)
      _Y.copy(pd).negate(); basis(_Y, st.fwdA[i], _q);
      Wt.copy(G).addScaledVector(_Z.set(0, 0, 1).applyQuaternion(_q), -FIST);
      const ep = V(0, 0, 0); dirW(body, s * 0.75, -0.35, -0.55, ep);
      ikArm(A, Wt, ep);
      A.fa.getWorldPosition(_a); A.hand.getWorldPosition(_b); st.fwdA[i].copy(_b).sub(_a).normalize();
      setWorld(A.hand, _q);
      A.pole.visible = !(P.drag && s > 0);
    });
  }
  return { root, pivot, inner, lean, skis, body, legs, pelvis, torso: chest, head, arms, animate, materials: M };
}

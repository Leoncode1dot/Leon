// Andra åkare, liftköer och pistmaskiner. Allt här är spelets simulering: antal åkare, vägval och köer är inte verkliga data.
import * as THREE from 'three';

function merge(parts) {
  parts = parts.map(([g, c]) => [g.index ? g.toNonIndexed() : g, c]);
  let n = 0; parts.forEach(([g]) => n += g.attributes.position.count);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
  parts.forEach(([g, c]) => { const p = g.attributes.position; pos.set(p.array, o * 3); nor.set(g.attributes.normal.array, o * 3); for (let k = 0; k < p.count; k++) col.set(c, (o + k) * 3); o += p.count; });
  const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3)); return out;
}
const B = (w, h, d, x, y, z, rx = 0) => { const g = new THREE.BoxGeometry(w, h, d); if (rx) g.rotateX(rx); return g.translate(x, y, z); };
const WHITE = [1, 1, 1], DARK = [0.09, 0.09, 0.1], SKIN = [0.85, 0.66, 0.52], SKI = [0.25, 0.25, 0.28];

export function createCrowd(W) {
  const { THREE: T, scene, RUNS, lifts, hAt, Q, S, sky, camera } = W;
  const R = W.rng(4711), N = Q.crowd;
  const SPD = { green: 6.5, blue: 8.5, red: 10.5, black: 11.5, free: 9 };
  const runs = RUNS.filter(r => r.pts.length > 4);
  const ptAt = (r, d, out) => { d = Math.max(0, Math.min(d, r.len - 0.01)); let lo = 1, hi = r.cum.length - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (r.cum[m] < d) lo = m + 1; else hi = m; } const k = lo,  a = r.pts[k - 1], b = r.pts[k], t = (d - r.cum[k - 1]) / (r.cum[k] - r.cum[k - 1] || 1); out[0] = a[0] + (b[0] - a[0]) * t; out[1] = a[1] + (b[1] - a[1]) * t; out[2] = Math.atan2(b[0] - a[0], b[1] - a[1]); return out; };

  // ---------- nätet: backar efter liftar, liftar efter backar, backar som rinner ihop ----------
  const usable = l => !l.ground || l.sp.carpet || l.type === 'funicular';
  lifts.forEach(l => { l.fromRuns = runs.filter(r => r.color !== 'free' && Math.hypot(r.pts[0][0] - l.b[0], r.pts[0][1] - l.b[1]) < 260); l.queue = []; l.qN = 0; });
  runs.forEach(r => {
    const e = r.pts[r.pts.length - 1]; r.toLift = null; let bd = 380;
    lifts.forEach(l => { if (!usable(l) || !l.fromRuns.length) return; const d = Math.hypot(l.a[0] - e[0], l.a[1] - e[1]); if (d < bd) { bd = d; r.toLift = l; } });
    r.toLiftD = bd; r.next = [];
    runs.forEach(o => { if (o === r) return; for (let k = 0; k < o.pts.length - 6; k++) if (Math.hypot(o.pts[k][0] - e[0], o.pts[k][1] - e[1]) < 30) { r.next.push({ r: o, d: o.cum[k] }); break; } });
  });

  // ---------- figurer ----------
  const standG = merge([
    [B(0.09, 0.03, 1.6, -0.12, 0.015, 0), SKI], [B(0.09, 0.03, 1.6, 0.12, 0.015, 0), SKI],
    [B(0.12, 0.5, 0.14, -0.11, 0.3, -0.05, 0.35), DARK], [B(0.12, 0.5, 0.14, 0.11, 0.3, -0.05, 0.35), DARK],
    [B(0.36, 0.55, 0.24, 0, 0.88, 0.03, 0.35), WHITE], [B(0.1, 0.42, 0.1, -0.24, 0.85, 0.12, -0.6), WHITE], [B(0.1, 0.42, 0.1, 0.24, 0.85, 0.12, -0.6), WHITE],
    [new THREE.SphereGeometry(0.12, 8, 6).translate(0, 1.27, 0.16), WHITE], [B(0.2, 0.06, 0.06, 0, 1.26, 0.27), DARK]
  ]);
  const sitG = merge([
    [B(0.12, 0.14, 0.45, -0.11, 0.06, 0.2), DARK], [B(0.12, 0.14, 0.45, 0.11, 0.06, 0.2), DARK], [B(0.11, 0.45, 0.12, -0.11, -0.2, 0.42), DARK], [B(0.11, 0.45, 0.12, 0.11, -0.2, 0.42), DARK],
    [B(0.09, 0.03, 1.5, -0.12, -0.45, 0.6), SKI], [B(0.09, 0.03, 1.5, 0.12, -0.45, 0.6), SKI],
    [B(0.36, 0.55, 0.24, 0, 0.38, 0.0), WHITE], [new THREE.SphereGeometry(0.12, 8, 6).translate(0, 0.78, 0.02), WHITE]
  ]);
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65 });
  const mk = (g, n) => { const m = new THREE.InstancedMesh(g, mat, n); m.count = 0; m.frustumCulled = false; m.castShadow = true; m.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3); scene.add(m); return m; };
  const standM = mk(standG, N), sitM = mk(sitG, N);
  const PAL = ['#c8262b', '#1d4fa3', '#f2b400', '#2c8c4a', '#121212', '#e8e8e8', '#7a2f8f', '#e06b1a', '#3aa6c9', '#9b1d1d', '#2b2b45', '#d14f86'];

  // ---------- pistmaskiner (kör tidig morgon och kväll, står parkerade dagtid) ----------
  const grG = merge([
    [B(2.4, 1.1, 4.6, 0, 1.0, 0), [0.75, 0.08, 0.06]], [B(2.2, 1.2, 1.8, 0, 2.15, 0.6), [0.75, 0.08, 0.06]], [B(2.25, 0.7, 1.7, 0, 2.3, 0.62), [0.05, 0.07, 0.09]],
    [B(0.9, 0.9, 5.0, -1.45, 0.45, 0), DARK], [B(0.9, 0.9, 5.0, 1.45, 0.45, 0), DARK], [B(4.6, 1.0, 0.35, 0, 0.6, 3.1), [0.8, 0.8, 0.82]], [B(3.8, 0.6, 1.4, 0, 0.45, -3.2), [0.3, 0.3, 0.32]],
    [B(0.3, 0.12, 0.05, -0.7, 2.85, 1.5), [1, 1, 0.9]], [B(0.3, 0.12, 0.05, 0.7, 2.85, 1.5), [1, 1, 0.9]]
  ]);
  const grMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.2, emissive: 0x000000 });
  const groomRuns = runs.filter(r => r.groomed && r.len > 700 && r.color !== 'free').sort((a, b) => b.len - a.len).filter((r, i) => i % 3 === 0).slice(0, 6);
  const groomers = groomRuns.map((r, i) => ({ r, d: R() * r.len, dir: i % 2 ? 1 : -1 }));
  const grM = new THREE.InstancedMesh(grG, grMat, Math.max(1, groomers.length)); grM.castShadow = true; grM.frustumCulled = false; grM.count = groomers.length; scene.add(grM);

  // ---------- åkarna ----------
  const P3 = [0, 0, 0], col = new THREE.Color();
  const sk = [];
  function putOnRun(a, r, d) { a.st = 'ski'; a.r = r; a.d = d; a.v = SPD[r.color] * a.skill * 0.5; a.off = (R() - 0.5) * r.w2 * 0.8; }
  function relocate(a, near) {
    for (let t = 0; t < 14; t++) {
      const r = runs[Math.floor(R() * runs.length)], k = Math.floor(R() * (r.pts.length - 3)), p = r.pts[k];
      const dc = Math.hypot(p[0] - S.p.x, p[1] - S.p.z);
      if (near && (dc > 1600 || dc < 140)) continue;
      if (!near || t === 13 || dc < 1600) { putOnRun(a, r, r.cum[k]); return true; }
    }
    return false;
  }
  for (let i = 0; i < N; i++) {
    const a = { skill: 0.75 + R() * 0.5, ph: R() * 100, per: 26 + R() * 30, col: PAL[i % PAL.length], x: 0, y: 0, z: 0, yaw: 0, fall: 0, idle: 0 };
    relocate(a, false); sk.push(a);
  }
  // rangordna skicklighet efter backens färg: nybörjare håller sig till gröna och blå
  const fits = (a, r) => r.color === 'green' || r.color === 'blue' || (r.color === 'red' && a.skill > 0.85) || (r.color === 'black' && a.skill > 1.05) || (r.color === 'free' && a.skill > 1.1);
  function pickRun(a, list) { const ok = list.filter(r => fits(a, r)); const L = ok.length ? ok : list; return L.length ? L[Math.floor(R() * L.length)] : null; }

  const qSlot = (l, i, out) => { const back = 9 + Math.floor(i / 2) * 1.8, side = ((i % 2) - 0.5) * 1.5, c = Math.cos(l.yaw0), s = Math.sin(l.yaw0); out[0] = l.a[0] - s * back + c * side; out[1] = l.a[1] - c * back - s * side; return out; };
  const seatsOf = l => l.type === 'gondola' ? 8 : l.type === 'chair_lift' ? (l.occ || 4) : l.type === 't-bar' ? 2 : 1;
  const carS = (l, time, k) => ((time * l.v + k * l.spacing) % l.total);

  function toLiftOrNext(a) {
    const r = a.r;
    if (r.toLift && r.toLiftD < 120 && r.toLift.open) return goLift(a, r.toLift);
    if (r.next.length && R() < 0.85) { const n = r.next[Math.floor(R() * r.next.length)]; if (fits(a, n.r) || R() < 0.3) { a.r = n.r; a.d = n.d; return; } }
    if (r.toLift && r.toLift.open) return goLift(a, r.toLift);
    a.st = 'gone';
  }
  function goLift(a, l) { a.st = 'walk'; a.lift = l; l.queue.push(a); a.slot = l.queue.length - 1; }

  // ---------- uppdatering ----------
  let relocI = 0;
  const _v = new THREE.Vector3(), _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(1, 1, 1), _up = new THREE.Vector3(0, 1, 0), _p = new THREE.Vector3();
  function update(dt, time) {
    if (dt > 0) {
      // ombordstigning: varje stol/kabin som passerar dalstationen tar med sig de första i kön
      for (const l of lifts) {
        if (!l.queue.length) continue;
        if (!l.open) { l.queue.forEach(a => { a.st = 'gone'; }); l.queue.length = 0; continue; }
        const front = l.queue.filter(a => a.st === 'queue');
        if (!front.length) continue;
        if (l.sp.carpet) { front.forEach(a => { a.st = 'ride'; a.s = 0; }); }
        else if (l.shuttle) { for (let k = 0; k < 2; k++) if (W.shuttleS(l, l.t, k) < 1.5) { front.forEach(a => { a.st = 'ride'; a.k = k; a.s = 0; }); break; } }
        else {
          const half = l.nc / 2, seats = seatsOf(l);
          for (let k = 0; k < half && front.length; k++) { const s0 = carS(l, l.tPrev, k), s1 = carS(l, l.t, k); if (s1 < s0) { for (let q = 0; q < seats && front.length; q++) { const a = front.shift(); a.st = 'ride'; a.k = k; a.seat = q; a.seats = seats; a.s = s1; } } }
        }
        l.queue = l.queue.filter(a => a.st === 'walk' || a.st === 'queue');
        l.queue.forEach((a, i) => a.slot = i);
      }
      for (const a of sk) {
        if (a.fall > 0) { a.fall -= dt; continue; }
        if (a.st === 'ski') {
          const r = a.r; ptAt(r, a.d + 12, P3); const hA = hAt(P3[0], P3[1]); ptAt(r, a.d, P3); const hB = hAt(P3[0], P3[1]);
          const slope = Math.max(0, (hB - hA) / 12), target = SPD[r.color] * a.skill * (0.55 + Math.min(slope, 0.6) * 1.6);
          a.v += (target - a.v) * Math.min(1, dt * 0.8);
          a.d += a.v * dt;
          if (a.d >= r.len - 2) toLiftOrNext(a);
          // väj för spelaren
          const dx = a.x - S.p.x, dz = a.z - S.p.z; if (dx * dx + dz * dz < 400 && S.mode === 'ski' && dx * S.v.x + dz * S.v.z > 0) { const c = Math.cos(a.yaw), s = Math.sin(a.yaw); a.off += Math.sign(dx * c - dz * s || 1) * dt * 4.5; }
          a.off = Math.max(-a.r.w2 * 0.5, Math.min(a.r.w2 * 0.5, a.off));
        } else if (a.st === 'walk' || a.st === 'queue') {
          const l = a.lift; qSlot(l, a.slot, P3); const dx = P3[0] - a.x, dz = P3[1] - a.z, d = Math.hypot(dx, dz);
          if (d > 0.3) { const sp = Math.min(d, (a.st === 'walk' ? 4 : 1.5) * dt); a.x += dx / d * sp; a.z += dz / d * sp; a.yaw = Math.atan2(dx, dz); }
          else { a.yaw = l.yaw0; if (a.st === 'walk') a.st = 'queue'; }
          if (a.st === 'walk' && d > 600) a.st = 'gone';
        } else if (a.st === 'ride') {
          const l = a.lift; let done = false;
          if (l.sp.carpet) { a.s += l.v * dt; done = a.s >= l.total; }
          else if (l.shuttle) { a.s = W.shuttleS(l, l.t, a.k); done = a.s > l.total - 1.5; }
          else { const s = carS(l, l.t, a.k); done = s < a.s - 1; a.s = s; }
          if (done) {
            const nr = pickRun(a, l.fromRuns);
            if (nr) putOnRun(a, nr, 0); else a.st = 'gone';
          }
        }
        if (a.st === 'gone') { relocate(a, true); }
      }
      // håll folket kring spelaren: flytta en avlägsen åkare åt gången
      for (let t = 0; t < 3; t++) { const a = sk[relocI++ % sk.length]; if (a.st === 'ski' && Math.hypot(a.x - S.p.x, a.z - S.p.z) > 2600) relocate(a, true); }
      // pistmaskiner
      const night = sky.st.clock < 9 || sky.st.clock > 16.3;
      for (const g of groomers) if (night) { g.d += g.dir * 3.2 * dt; if (g.d > g.r.len - 5 || g.d < 5) { g.dir *= -1; g.d = Math.max(5, Math.min(g.r.len - 5, g.d)); } }
      grMat.emissive.setRGB(night ? 0.25 : 0, night ? 0.22 : 0, night ? 0.15 : 0);
    }
    // ---------- rita ----------
    let ns = 0, nt = 0; const cx = camera.position.x, cz = camera.position.z;
    for (const a of sk) {
      let x, y, z, yaw, sit = false, hide = false;
      if (a.st === 'ski') {
        ptAt(a.r, a.d, P3); const yawR = P3[2], w = Math.sin((a.d + a.ph) / a.per * Math.PI) * Math.min(a.r.w2 * 0.45, 7) + a.off;
        x = P3[0] + Math.cos(yawR) * w; z = P3[1] - Math.sin(yawR) * w; yaw = yawR + Math.cos((a.d + a.ph) / a.per * Math.PI) * 0.45;
        a.x = x; a.z = z; if (Math.abs(x - cx) > 1500 || Math.abs(z - cz) > 1500) continue;
        y = hAt(x, z);
      } else if (a.st === 'walk' || a.st === 'queue') { x = a.x; z = a.z; y = hAt(x, z); yaw = a.yaw; }
      else if (a.st === 'ride') {
        const l = a.lift;
        if (l.type === 'gondola' || l.type === 'cable_car' || l.type === 'funicular') hide = true;
        else if (l.drag || l.sp.carpet) { l.at(a.s, 0, _v); yaw = l.dirAt(a.s); const side = l.drag ? 1.1 + (a.seat || 0) * 0.6 : 0; x = _v.x + Math.cos(yaw) * side; z = _v.z - Math.sin(yaw) * side; y = l.sp.carpet ? _v.y + 0.2 : hAt(x, z); }
        else { l.at(a.s, 1, _v); yaw = l.dirAt(a.s); const lat = (a.seat - (a.seats - 1) / 2) * 0.55; x = _v.x + Math.cos(yaw) * lat; z = _v.z - Math.sin(yaw) * lat; y = _v.y - l.hang + 0.06; sit = true; }
      } else hide = true;
      if (hide) continue;
      a.x = x; a.z = z;
      if (Math.abs(x - cx) > 1500 || Math.abs(z - cz) > 1500) continue;
      _q.setFromAxisAngle(_up, yaw); if (a.fall > 0) _q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), 1.4));
      _m.compose(_p.set(x, y, z), _q, _s); col.set(a.col);
      if (sit) { sitM.setMatrixAt(nt, _m); sitM.setColorAt(nt++, col); } else { standM.setMatrixAt(ns, _m); standM.setColorAt(ns++, col); }
    }
    standM.count = ns; sitM.count = nt; [standM, sitM].forEach(m => { m.instanceMatrix.needsUpdate = true; if (m.instanceColor) m.instanceColor.needsUpdate = true; });
    groomers.forEach((g, i) => {
      const night = sky.st.clock < 9 || sky.st.clock > 16.3;
      let d = night ? g.d : g.r.len - 4; ptAt(g.r, d, P3); let yaw = P3[2] + (g.dir < 0 && night ? Math.PI : 0), x = P3[0], z = P3[1];
      if (!night) { const off = g.r.w2 + 8; x += Math.cos(P3[2]) * off; z -= Math.sin(P3[2]) * off; }
      const y = hAt(x, z); _q.setFromAxisAngle(_up, yaw); grM.setMatrixAt(i, _m.compose(_p.set(x, y, z), _q, _s));
    });
    grM.instanceMatrix.needsUpdate = true;
  }
  // krock med spelaren
  function hit(p, v) {
    for (const a of sk) {
      if (a.st !== 'ski' || a.fall > 0) continue;
      const dx = a.x - p.x, dz = a.z - p.z; if (dx * dx + dz * dz > 0.8) continue;
      const rv = Math.hypot(v.x - Math.sin(a.yaw) * a.v, v.z - Math.cos(a.yaw) * a.v);
      if (rv > 4) { a.fall = 2.5; a.v = 0; return true; }
    }
    return false;
  }
  const queueLen = l => l.queue ? l.queue.filter(a => a.st === 'queue').length : 0;
  const counts = () => { const c = { ski: 0, queue: 0, ride: 0 }; sk.forEach(a => { if (c[a.st] !== undefined) c[a.st]++; else if (a.st === 'walk') c.queue++; }); return c; };
  return { update, hit, queueLen, counts, skiers: sk, groomers };
}

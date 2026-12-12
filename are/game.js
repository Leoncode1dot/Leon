// Åre skidspel. Terräng: Copernicus DEM GLO-30. Marktäcke: ESA WorldCover 2021.
// Liftar, backar, byggnader, vägar och platser: OpenStreetMap och Overture Maps. Snowparkens hinder är påhittade.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { createSky, NOISE_GLSL } from './sky.js';
import { createAudio } from './audio.js';
import { createProgress } from './progress.js';
import { createCrowd } from './crowd.js';
import { createSkier } from './skier.js';
import { createUI } from './ui.js';

const $ = s => document.querySelector(s);
const errBox = $('#err');
const showErr = m => { errBox.style.display = 'block'; errBox.textContent = m; };
addEventListener('error', e => showErr('Fel: ' + e.message));
const coarse = matchMedia('(pointer: coarse)').matches;
if (coarse) document.documentElement.classList.add('coarse');

export const COLORS = { green: '#2a9d48', blue: '#1f6fd1', red: '#d9302c', black: '#141414', free: '#d99a00', park: '#f08a1c', link: '#8090a0' };
export const LEVEL = { green: 'Grön', blue: 'Blå', red: 'Röd', black: 'Svart', free: 'Offpistled' };
const G = 9.81, TAU = Math.PI * 2;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const wrapPi = a => a - TAU * Math.floor((a + Math.PI) / TAU);
const approach = (v, t, d) => v < t ? Math.min(t, v + d) : Math.max(t, v - d);
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const fmtTime = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };
const fmtNum = n => Math.round(n).toLocaleString('sv-SE');
const store = {
  get(k, d) { try { const v = localStorage.getItem(k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
};
const QUAL = {
  high: { dpr: 2, msaa: 4, post: true, shadow: 4096, shadowR: 70, nearR: 560, farR: 2600, maxNear: 42000, maxFar: 110000, detR: 140, maxDet: 5200, flakes: 1600, treeShadow: true, sunRes: [974, 640], lod: [1500, 4200], crowd: 110 },
  medium: { dpr: 1.5, msaa: 2, post: true, shadow: 2048, shadowR: 55, nearR: 400, farR: 1700, maxNear: 24000, maxFar: 50000, detR: 105, maxDet: 3600, flakes: 900, treeShadow: true, sunRes: [730, 480], lod: [1000, 3000], crowd: 70 },
  low: { dpr: 1, msaa: 0, post: false, shadow: 1024, shadowR: 40, nearR: 260, farR: 1000, maxNear: 10000, maxFar: 19000, detR: 65, maxDet: 2400, flakes: 400, treeShadow: false, sunRes: [487, 320], lod: [650, 1900], crowd: 35 }
};
let qKey = store.get('are-q', coarse ? 'medium' : 'high'); if (!QUAL[qKey]) qKey = 'medium';
const Q = QUAL[qKey];
const SET = Object.assign({ motion: true, time: 'auto', weather: 'auto', guide: false }, store.get('are3-set', {}) || {}); delete SET.hints;
const saveSet = () => store.set('are3-set', SET);

const loadEl = $('#load');
async function main() {
  const T0 = performance.now(), marks = [], mark = n => marks.push(n + ' ' + Math.round(performance.now() - T0));
  const names = ['are.json', 'terrain.png', 'outer.png', 'land.png', 'light.png', 'outer_land.png', 'outer_light.png', 'trad.png'];
  let got = 0;
  const tick = () => { got++; loadEl.firstChild.nodeValue = 'Laddar Åre … ' + Math.round(got / names.length * 100) + ' %'; };
  const fetchBmp = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const b = await r.blob(); const bm = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); tick(); return bm; };
  const fontsReady = Promise.race([document.fonts ? document.fonts.load('800 70px "Barlow Condensed"').catch(() => 0) : 0, new Promise(r => setTimeout(r, 2000))]);
  const [data, bTer, bOut, bLand, bLight, bOLand, bOLight, bTrad] = await Promise.all([
    fetch('are.json').then(r => r.json()).then(j => { tick(); return j; }),
    fetchBmp('terrain.png'), fetchBmp('outer.png'), fetchBmp('land.png'), fetchBmp('light.png'), fetchBmp('outer_land.png'), fetchBmp('outer_light.png'), fetchBmp('trad.png')
  ]);
  await fontsReady; mark('hämtat');
  const pixels = bm => { const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data; };
  const linTex = t => { t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  // marktäcke: R skog, G bebyggt, B berg, A vatten (B=255 i filen betyder vatten)
  const landTexFrom = (px, w, h) => { const a = new Uint8Array(px.length); for (let i = 0; i < px.length; i += 4) { const wat = px[i + 2] === 255; a[i] = px[i]; a[i + 1] = px[i + 1]; a[i + 2] = wat ? 0 : px[i + 2]; a[i + 3] = wat ? 255 : 0; } return linTex(new THREE.DataTexture(a, w, h)); };

  // ================= höjder =================
  const M = data.meta, NX = M.nx, NZ = M.nz, SP = M.sp, WX = (NX - 1) * SP, WZ = (NZ - 1) * SP, LAKE = M.lake;
  const tp = pixels(bTer), HG = new Float32Array(NX * NZ);
  for (let i = 0; i < NX * NZ; i++) HG[i] = Math.max(M.base + (tp[i * 4] * 256 + tp[i * 4 + 1]) / M.scale, LAKE);
  const OM = M.outer, op = pixels(bOut), OHG = new Float32Array(OM.n * OM.n);
  for (let i = 0; i < OM.n * OM.n; i++) OHG[i] = OM.base + (op[i * 4] * 256 + op[i * 4 + 1]) / OM.scale;
  const hv = (i, j) => HG[clamp(j, 0, NZ - 1) * NX + clamp(i, 0, NX - 1)];
  function hLin(x, z) { const fx = clamp(x / SP, 0, NX - 1.001), fz = clamp(z / SP, 0, NZ - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j; return lerp(lerp(hv(i, j), hv(i + 1, j), tx), lerp(hv(i, j + 1), hv(i + 1, j + 1), tx), tz); }
  const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  function hBase(x, z) { const fx = clamp(x / SP, 0, NX - 1.001), fz = clamp(z / SP, 0, NZ - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j; const r = k => cr(hv(i - 1, j + k), hv(i, j + k), hv(i + 1, j + k), hv(i + 2, j + k), tx); return Math.max(cr(r(-1), r(0), r(1), r(2), tz), LAKE); }

  mark('höjder');
  // ================= marktäcke & AO (CPU) =================
  const LW = bLand.width, LH = bLand.height, landPx = pixels(bLand), aoPx = pixels(bLight), AW = bLight.width, AH = bLight.height;
  const lidx = (x, z) => (clamp((z / WZ * LH) | 0, 0, LH - 1) * LW + clamp((x / WX * LW) | 0, 0, LW - 1)) * 4;
  const forestAt = (x, z) => landPx[lidx(x, z)] / 255, builtAt = (x, z) => landPx[lidx(x, z) + 1] / 255;
  const waterAt = (x, z) => landPx[lidx(x, z) + 2] === 255;
  // trädhöjd (90:e percentilen per 10 m-ruta, meter) ur Meta/WRI:s trädhöjdskarta, samma rutnät som land.png
  const tradPx = pixels(bTrad), tradAt = (x, z) => tradPx[lidx(x, z)] / 6;
  const aoAt = (x, z) => aoPx[(clamp((z / WZ * AH) | 0, 0, AH - 1) * AW + clamp((x / WX * AW) | 0, 0, AW - 1)) * 4] / 255;

  // ================= snowpark (läget från OSM, hindren påhittade) =================
  const PK = data.park, PO = PK.origin, PD = PK.dir, PR = [-PD[1], PD[0]], PL = PK.len, PH = PK.half;
  const toPark = (x, z) => { const dx = x - PO[0], dz = z - PO[1]; return [dx * PD[0] + dz * PD[1], dx * PR[0] + dz * PR[1]]; };
  const fromPark = (u, v) => [PO[0] + PD[0] * u + PR[0] * v, PO[1] + PD[1] * u + PR[1] * v];
  let plane;
  { const s = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (let u = 0; u <= PL; u += 10) for (let v = -PH; v <= PH; v += 6) { const [x, z] = fromPark(u, v), h = hBase(x, z), r = [1, u, v]; for (let i = 0; i < 3; i++) { b[i] += r[i] * h; for (let k = 0; k < 3; k++) s[i][k] += r[i] * r[k]; } }
    const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(s); plane = [0, 1, 2].map(c => det(s.map((row, i) => row.map((val, k) => k === c ? b[i] : val))) / D);
    plane[2] = 0; }
  const planeH = (u, v) => plane[0] + plane[1] * u + plane[2] * v;
  const KICKS = [
    { u: 70, v: -12, H: 1.25, L: 5, T: 4, W: 7 },
    { u: 150, v: -12, H: 2.0, L: 7, T: 8, W: 8 },
    { u: 238, v: -12, H: 2.8, L: 9, T: 13, W: 9 }
  ].map(k => ({ ...k, Ht: k.H * 0.8, Ll: k.H * 0.8 * 4.6 }));
  const RAMPS = [{ u: 56, v: 12, H: 0.55, L: 3 }, { u: 120, v: 12, H: 0.65, L: 3.2 }, { u: 190, v: 12, H: 0.95, L: 4 }];
  const RAILDEF = [
    { type: 'box', u0: 58.5, u1: 68, v: 12, h0: 0.6, h1: 0.6, w: 0.8 },
    { type: 'rail', u0: 122.7, u1: 136, v: 12, h0: 0.7, h1: 0.7, w: 0.65 },
    { type: 'rail', u0: 193.5, u1: 210, v: 12, h0: 1.0, h1: 0.35, w: 0.65 }
  ];
  const PIPE = { u0: 300, u1: Math.min(470, PL - 40), v: 0, F: 4, R: 4.2 };
  PIPE.S = PIPE.R * Math.sin(80 * Math.PI / 180); PIPE.D = PIPE.R * (1 - Math.cos(80 * Math.PI / 180));
  const latFade = (dv, half, fade) => { const a = Math.abs(dv) - half; return a <= 0 ? 1 : a >= fade ? 0 : 0.5 + 0.5 * Math.cos(Math.PI * a / fade); };
  function parkF(u, v) {
    let f = 0;
    for (const k of KICKS) {
      const s = u - k.u; if (s < 0 || s > k.L + 0.6 + k.T + k.Ll) continue;
      let h, lw;
      if (s <= k.L) { h = k.H * (s / k.L) ** 2; lw = latFade(v - k.v, k.W / 2, 1.6); }
      else if (s <= k.L + 0.6) { h = lerp(k.H, k.Ht, (s - k.L) / 0.6); lw = latFade(v - k.v, k.W / 2, 1.6); }
      else if (s <= k.L + 0.6 + k.T) { h = k.Ht; lw = latFade(v - k.v, k.W / 2 + 3, 2.5); }
      else { const t = (s - k.L - 0.6 - k.T) / k.Ll; h = k.Ht * 0.5 * (1 + Math.cos(Math.PI * t)); lw = latFade(v - k.v, k.W / 2 + 3, 2.5); }
      f += h * lw;
    }
    for (const r of RAMPS) { const s = u - r.u; if (s < 0 || s > r.L + 0.8) continue; const h = s <= r.L ? r.H * (s / r.L) ** 1.5 : r.H * (1 - (s - r.L) / 0.8); f += h * latFade(v - r.v, 1.1, 0.8); }
    if (u > PIPE.u0 && u < PIPE.u1) {
      const m = smooth(PIPE.u0, PIPE.u0 + 22, u) * (1 - smooth(PIPE.u1 - 22, PIPE.u1, u)), s = Math.abs(v - PIPE.v) - PIPE.F;
      let g = 0; if (s < 0) g = -PIPE.D; else if (s < PIPE.S) g = -PIPE.D + PIPE.R - Math.sqrt(PIPE.R * PIPE.R - s * s);
      f += g * m;
    }
    return f;
  }
  const parkW = (u, v) => smooth(0, 10, Math.min(u + 4, PL + 4 - u)) * smooth(0, 10, PH + 4 - Math.abs(v));
  function hAt(x, z) {
    const b = hBase(x, z), [u, v] = toPark(x, z);
    if (u < -4 || u > PL + 4 || Math.abs(v) > PH + 4) return b;
    return lerp(b, planeH(u, v), parkW(u, v)) + parkF(u, v);
  }
  // höjden på den ritade ytan nära spelaren (7,5 m trianglar över den mjuka ytan, samma diagonal som rutorna);
  // åkaren och skidspåren ställs på den så att tunna skidor inte sjunker in i eller svävar över trianglarna
  const FD = SP / 2;
  function hMesh(x, z) {
    const [u0, v0] = toPark(x, z); if (u0 > -6 && u0 < PL + 6 && Math.abs(v0) < PH + 6) return hAt(x, z);
    const fx = x / FD, fz = z / FD, i = Math.floor(fx), j = Math.floor(fz), u = fx - i, v = fz - j, X = i * FD, Z = j * FD;
    if (u + v <= 1) { const h0 = hBase(X, Z); return h0 + u * (hBase(X + FD, Z) - h0) + v * (hBase(X, Z + FD) - h0); }
    const h1 = hBase(X + FD, Z + FD); return h1 + (1 - u) * (hBase(X, Z + FD) - h1) + (1 - v) * (hBase(X + FD, Z) - h1);
  }
  const _n = new THREE.Vector3();
  function normalAt(x, z, out = _n) { const d = 0.6; return out.set(hAt(x - d, z) - hAt(x + d, z), 2 * d, hAt(x, z - d) - hAt(x, z + d)).normalize(); }
  function trailNormal(x, z, vx, vz, out) {
    const hs = Math.hypot(vx, vz); if (hs < 1) return normalAt(x, z, out);
    const dx = vx / hs, dz = vz / hs, rx = -dz, rz = dx, d = 0.35, hc = hAt(x, z);
    const sA = (hc - hAt(x - dx * d, z - dz * d)) / d, sL = (hAt(x + rx * d, z + rz * d) - hAt(x - rx * d, z - rz * d)) / (2 * d);
    return out.set(-(sA * dx + sL * rx), 1, -(sA * dz + sL * rz)).normalize();
  }
  function downhillYaw(x, z) { const n = normalAt(x, z, new THREE.Vector3()); return Math.atan2(n.x, n.z); }
  const inPipe = (x, z) => { const [u, v] = toPark(x, z); return u > PIPE.u0 && u < PIPE.u1 && Math.abs(v - PIPE.v) < PIPE.F + PIPE.S + 1.5; };

  // ================= backar, liftar: förberedelse =================
  const RUNS = data.runs, LINKS = data.links;
  const runW = r => r.width ? clamp(r.width, 12, 70) : ({ green: 34, blue: 38, red: 36, black: 32, free: 26 }[r.color] || 30);
  // pistens kanter per punkt: uppmätta mot skogskanten i trädhöjdskartan där backen går genom skog (em: bit 1 = sida A, bit 2 = sida B),
  // annars uppskattade. Sida A ligger åt (-dz, dx) från färdriktningen.
  const fillEdges = (o, est) => { const n = o.pts.length; if (!o.eA || o.eA.length !== n) { o.eA = new Array(n).fill(est); o.eB = new Array(n).fill(est); o.em = '0'.repeat(n); } };
  for (const r of RUNS) {
    r.cum = [0]; for (let k = 1; k < r.pts.length; k++) r.cum.push(r.cum[k - 1] + Math.hypot(r.pts[k][0] - r.pts[k - 1][0], r.pts[k][1] - r.pts[k - 1][1]));
    fillEdges(r, runW(r) / 2); const hw = r.eA.map((a, k) => (a + r.eB[k]) / 2).sort((a, b) => a - b); r.w2 = hw[hw.length >> 1];
  }
  (data.links || []).forEach(l => fillEdges(l, 11));
  const edgeAt = (r, k, t, sideA) => { const e = sideA ? r.eA : r.eB, k1 = Math.min(k + 1, e.length - 1); return e[k] + (e[k1] - e[k]) * t; };
  for (const l of data.lifts) l.key = l.key || l.name;
  // rutnät för snabb sökning av närmaste backe
  const RC = 120, RGW = Math.ceil(WX / RC) + 1, RGH = Math.ceil(WZ / RC) + 1, rgrid = new Array(RGW * RGH);
  RUNS.forEach((r, ri) => { for (let k = 0; k < r.pts.length - 1; k++) { const [x0, z0] = r.pts[k], [x1, z1] = r.pts[k + 1]; for (let j = Math.floor(Math.min(z0, z1) / RC); j <= Math.floor(Math.max(z0, z1) / RC); j++) for (let i = Math.floor(Math.min(x0, x1) / RC); i <= Math.floor(Math.max(x0, x1) / RC); i++) { const c = j * RGW + i; (rgrid[c] || (rgrid[c] = [])).push(ri, k); } } });
  const nrOut = { r: null, d: 0, along: 0, k: 0, dirx: 0, dirz: 0 };
  function nearestRun(x, z, maxD = 60) {
    let bd = maxD, br = null; const ci = Math.floor(x / RC), cj = Math.floor(z / RC);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      if (i < 0 || j < 0 || i >= RGW || j >= RGH) continue; const a = rgrid[j * RGW + i]; if (!a) continue;
      for (let q = 0; q < a.length; q += 2) {
        const r = RUNS[a[q]], k = a[q + 1], [x0, z0] = r.pts[k], [x1, z1] = r.pts[k + 1], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - x0) * dx + (z - z0) * dz) / L2, 0, 1), px = x - x0 - dx * t, pz = z - z0 - dz * t, d = Math.hypot(px, pz) - edgeAt(r, k, t, dx * pz - dz * px > 0);
        if (d < bd) { bd = d; br = r; nrOut.k = k; nrOut.along = r.cum[k] + Math.sqrt(L2) * t; const L = Math.sqrt(L2); nrOut.dirx = dx / L; nrOut.dirz = dz / L; }
      }
    }
    nrOut.r = br; nrOut.d = bd; return br ? nrOut : null;
  }

  // alla backar som går genom en punkt (backar delar ofta sträckor i OpenStreetMap)
  const raSeen = new Map();
  function runsAt(x, z, tol, fn) {
    raSeen.clear(); const ci = Math.floor(x / RC), cj = Math.floor(z / RC);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      if (i < 0 || j < 0 || i >= RGW || j >= RGH) continue; const a = rgrid[j * RGW + i]; if (!a) continue;
      for (let q = 0; q < a.length; q += 2) {
        const r = RUNS[a[q]], k = a[q + 1], [x0, z0] = r.pts[k], [x1, z1] = r.pts[k + 1], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1, L = Math.sqrt(L2);
        const t = clamp(((x - x0) * dx + (z - z0) * dz) / L2, 0, 1), px = x - x0 - dx * t, pz = z - z0 - dz * t, d = Math.hypot(px, pz) - edgeAt(r, k, t, dx * pz - dz * px > 0);
        if (d < tol && (!raSeen.has(r) || raSeen.get(r).d > d)) raSeen.set(r, { r, d, along: r.cum[k] + L * t, dirx: dx / L, dirz: dz / L });
      }
    }
    raSeen.forEach(fn);
  }
  // ================= pist-, väg- och liftmask (canvas) =================
  const MW = 2048, MH = Math.round(MW * WZ / WX), CX = WX / MW, CZ = WZ / MH;
  const pisteCv = document.createElement('canvas'); pisteCv.width = MW; pisteCv.height = MH;
  const pg = pisteCv.getContext('2d', { willReadFrequently: true });
  pg.fillStyle = '#000'; pg.fillRect(0, 0, MW, MH); pg.lineCap = pg.lineJoin = 'round';
  const DRAG = { 't-bar': 1, platter: 1, drag_lift: 1, magic_carpet: 1 };
  function strokePts(pts, w, col) { pg.strokeStyle = col; pg.lineWidth = w / CX; pg.beginPath(); pts.forEach((p, k) => k ? pg.lineTo(p[0] / CX, p[1] / CZ) : pg.moveTo(p[0] / CX, p[1] / CZ)); pg.stroke(); }
  // pistytan som fyrhörningar mellan kanterna, punkt för punkt, plus runda fogar så att svängar inte får glipor
  function fillPiste(pts, eA, eB) {
    pg.fillStyle = '#ff0000'; const n = pts.length, A = [], B = [];
    for (let k = 0; k < n; k++) {
      const p = pts[Math.max(0, k - 1)], q = pts[Math.min(n - 1, k + 1)], dx = q[0] - p[0], dz = q[1] - p[1], l = Math.hypot(dx, dz) || 1, nx = -dz / l, nz = dx / l;
      A.push([pts[k][0] + nx * eA[k], pts[k][1] + nz * eA[k]]); B.push([pts[k][0] - nx * eB[k], pts[k][1] - nz * eB[k]]);
    }
    for (let k = 0; k < n - 1; k++) { pg.beginPath(); [A[k], A[k + 1], B[k + 1], B[k]].forEach((p, i) => i ? pg.lineTo(p[0] / CX, p[1] / CZ) : pg.moveTo(p[0] / CX, p[1] / CZ)); pg.fill(); }
    for (let k = 0; k < n; k++) { pg.beginPath(); pg.arc(pts[k][0] / CX, pts[k][1] / CZ, Math.min(eA[k], eB[k]) / CX, 0, TAU); pg.fill(); }
  }
  pg.globalCompositeOperation = 'lighter';
  RUNS.forEach(r => { if (r.groomed) { fillPiste(r.pts, r.eA, r.eB); (r.extra || []).forEach((e, i) => { const E = r.extraE && r.extraE[i]; if (E && E[0].length === e.length) fillPiste(e, E[0], E[1]); else strokePts(e, runW(r) * 0.85, '#ff0000'); }); } });
  LINKS.forEach(l => { if (l.groomed) fillPiste(l.pts, l.eA, l.eB); });
  pg.fillStyle = '#ff0000'; (data.pisteAreas || []).forEach(a => { pg.beginPath(); a.forEach((p, k) => k ? pg.lineTo(p[0] / CX, p[1] / CZ) : pg.moveTo(p[0] / CX, p[1] / CZ)); pg.fill(); });
  pg.beginPath(); [[-8, -PH - 8], [PL + 8, -PH - 8], [PL + 8, PH + 8], [-8, PH + 8]].forEach(([u, v], k) => { const [x, z] = fromPark(u, v); k ? pg.lineTo(x / CX, z / CZ) : pg.moveTo(x / CX, z / CZ); }); pg.fill();
  data.lifts.forEach(l => { if (DRAG[l.type]) strokePts(l.pts, 6, '#ff0000'); });
  data.roads.forEach(r => strokePts(r.pts, r.w, r.t === 'rail' ? '#007f00' : '#00ff00'));
  data.lifts.forEach(l => strokePts(l.pts, DRAG[l.type] ? 8 : l.type === 'funicular' ? 6 : 24, '#0000ff'));
  pg.globalCompositeOperation = 'source-over';
  { // en enda mjukning av hela masken (filter per linje är mycket långsamt i mjukvarurendering)
    const tmpC = document.createElement('canvas'); tmpC.width = MW; tmpC.height = MH; const tg = tmpC.getContext('2d'); tg.drawImage(pisteCv, 0, 0);
    pg.filter = 'blur(1.2px)'; pg.drawImage(tmpC, 0, 0); pg.filter = 'none'; }
  const pd = pg.getImageData(0, 0, MW, MH).data;
  const midx = (x, z) => (clamp((z / CZ) | 0, 0, MH - 1) * MW + clamp((x / CX) | 0, 0, MW - 1)) * 4;
  const pisteAt = (x, z) => pd[midx(x, z)] / 255, roadAt = (x, z) => pd[midx(x, z) + 1] / 255, liftAt = (x, z) => pd[midx(x, z) + 2] / 255;
  mark('pistmask');
  const pisteTex = new THREE.CanvasTexture(pisteCv); pisteTex.flipY = false; pisteTex.colorSpace = THREE.NoColorSpace; pisteTex.anisotropy = 4;
  // backkoordinater för snön: tvärs (cm, 16 bitar) och längs (dm, 16 bitar) närmaste preparerade backes mittlinje.
  // Manchestern och skidspåren på pisten ritas i dessa koordinater så att de följer backens riktning.
  const cordData = new Uint8Array(MW * MH * 4);
  {
    const ok = RUNS.map(r => r.groomed);
    for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
      const k = j * MW + i; if (pd[k * 4] < 16) continue;
      const x = (i + 0.5) * CX, z = (j + 0.5) * CZ, ci = Math.floor(x / RC), cj = Math.floor(z / RC); let bd = 1e9, ba = 0, bl = 0;
      for (let jj = cj - 1; jj <= cj + 1; jj++) for (let ii = ci - 1; ii <= ci + 1; ii++) {
        if (ii < 0 || jj < 0 || ii >= RGW || jj >= RGH) continue; const a = rgrid[jj * RGW + ii]; if (!a) continue;
        for (let q = 0; q < a.length; q += 2) {
          if (!ok[a[q]]) continue; const r = RUNS[a[q]], kk = a[q + 1], [x0, z0] = r.pts[kk], [x1, z1] = r.pts[kk + 1], dx = x1 - x0, dz = z1 - z0, L2 = dx * dx + dz * dz || 1, L = Math.sqrt(L2);
          const t = clamp(((x - x0) * dx + (z - z0) * dz) / L2, 0, 1), px = x - x0 - dx * t, pz = z - z0 - dz * t, d2 = px * px + pz * pz;
          if (d2 < bd) { bd = d2; ba = Math.sqrt(d2) * (dx * pz - dz * px > 0 ? 1 : -1); bl = r.cum[kk] + L * t; }
        }
      }
      if (bd > 90 * 90) continue;
      const ac = clamp(Math.round(ba * 100) + 32768, 1, 65535), al = clamp(Math.round(bl * 10), 0, 65535);
      cordData[k * 4] = ac >> 8; cordData[k * 4 + 1] = ac & 255; cordData[k * 4 + 2] = al >> 8; cordData[k * 4 + 3] = al & 255;
    }
  }
  const cordTex = new THREE.DataTexture(cordData, MW, MH, THREE.RGBAFormat, THREE.UnsignedByteType); cordTex.magFilter = cordTex.minFilter = THREE.NearestFilter; cordTex.needsUpdate = true;
  // x: manchesterns styrka (nypreparerat på morgonen, nöts ner under dagen), y: hur många som åkt (spår på pisten), z: dag (frö)
  // isfläckar: branta preparerade partier skrapas till hård is när många åkt (läge och form uppskattade, samma data i grafik och fysik)
  const iceData = new Uint8Array(MW * MH);
  {
    const vnJ = (x, z) => { const i = Math.floor(x), j = Math.floor(z), fx = x - i, fz = z - j, sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
      return lerp(lerp(hash2(i, j), hash2(i + 1, j), sx), lerp(hash2(i, j + 1), hash2(i + 1, j + 1), sx), sz); };
    for (let j = 0; j < MH; j++) for (let i = 0; i < MW; i++) {
      const k = j * MW + i; if (pd[k * 4] < 60) continue;
      const x = (i + 0.5) * CX, z = (j + 0.5) * CZ, sl = Math.hypot(hLin(x + 7, z) - hLin(x - 7, z), hLin(x, z + 7) - hLin(x, z - 7)) / 14;
      const n = vnJ(x / 45, z / 45) * 0.65 + vnJ(x / 13 + 17, z / 13) * 0.35, v = smooth(0.6, 0.78, n) * smooth(0.2, 0.36, sl);
      iceData[k] = Math.round(v * 255);
    }
  }
  const iceTex = new THREE.DataTexture(iceData, MW, MH, THREE.RedFormat, THREE.UnsignedByteType); iceTex.magFilter = iceTex.minFilter = THREE.LinearFilter; iceTex.needsUpdate = true;
  const iceAmt = () => smooth(0.12, 0.6, uGroom.value.y) * clamp(1 - uFresh.value * 4, 0, 1);
  const icyAt = (x, z) => iceData[midx(x, z) >> 2] / 255 * iceAmt();
  const uFresh = { value: 0 }, uGroom = { value: new THREE.Vector3(1, 0.2, Math.floor(Date.now() / 86400000) % 997) };
  mark('backkoordinater');

  // ================= renderer & scen =================
  const canvas = $('#gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.post, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, Q.dpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(62, 1, 0.25, 90000);
  const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const sky = createSky({ renderer, scene, Q, HG, NX, NZ, WX, WZ, OHG, OM, dotTex });
  const sun = sky.sun;
  const landTex = landTexFrom(landPx, LW, LH), oLandTex = landTexFrom(pixels(bOLand), bOLand.width, bOLand.height);
  const aoTex = linTex(new THREE.Texture(bLight)), oAoTex = linTex(new THREE.Texture(bOLight));
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1); black.needsUpdate = true;
  const U = sky.U;

  // ---------- gemensam ljuspåverkan: bergsskuggor (beräknas löpande) och bakad AO ----------
  const LIGHT_PARS = `uniform sampler2D sunVis; uniform sampler2D aoTex; uniform vec4 tb; uniform float nightF;`;
  const innerB = new THREE.Vector4(0, 0, WX, WZ), outerB = new THREE.Vector4(OM.x0, OM.z0, (OM.n - 1) * OM.sp, (OM.n - 1) * OM.sp);
  function bakedLight(sh, outer, aoAmt) {
    sh.uniforms.sunVis = outer ? U.sunVisO : U.sunVis; sh.uniforms.aoTex = { value: outer ? oAoTex : aoTex }; sh.uniforms.tb = { value: outer ? outerB : innerB }; sh.uniforms.nightF = U.night;
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec2 luv = (vWb.xz - tb.xy)/tb.zw; float sv = texture2D(sunVis, luv).r; reflectedLight.directDiffuse *= sv; reflectedLight.directSpecular *= sv;
        float ao = mix(1.0, texture2D(aoTex, luv).r, ${aoAmt.toFixed(2)}); reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao; }`);
  }
  const WPOS_V = `
    #ifdef USE_INSTANCING
      vWb = (modelMatrix * instanceMatrix * vec4(transformed,1.0)).xyz;
    #else
      vWb = (modelMatrix * vec4(transformed,1.0)).xyz;
    #endif`;
  function lit(mat, key, aoAmt = 0.6, extra) {
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWb;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + WPOS_V);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWb;\n' + LIGHT_PARS + NOISE_GLSL);
      bakedLight(sh, false, aoAmt);
      if (extra) extra(sh);
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  }

  // ---------- terrängmaterial ----------
  function terrainMat(o) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86, metalness: 0, envMapIntensity: 1.0 });
    const defs = (o.outer ? '#define OUTER\n' : '') + (o.hole ? '#define HOLE\n' : '') + (o.parkHole ? '#define PARKHOLE\n' : '') + (o.patch ? '#define PATCH\n' : '');
    if (o.patch) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; }
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { landTex: { value: o.outer ? oLandTex : landTex }, pisteTex: { value: o.outer ? black : pisteTex }, innerB: { value: innerB },
        parkO: { value: new THREE.Vector2(PO[0], PO[1]) }, parkD: { value: new THREE.Vector2(PD[0], PD[1]) }, parkLH: { value: new THREE.Vector2(PL, PH) },
        farR: { value: o.outer ? 0 : Q.farR }, nearR: { value: o.outer ? 0 : Q.nearR },
        cordTex: { value: cordTex }, cordSz: { value: new THREE.Vector2(MW, MH) }, uGroom, uFresh, iceTex: { value: iceTex }, uSun: { value: sky.SUN }, uWind: { value: new THREE.Vector2(Math.cos(-0.35), Math.sin(-0.35)) } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', defs + '#include <common>\nvarying vec3 vWb; varying vec3 vNw;\n#ifdef PATCH\nattribute vec2 aPaint; varying vec2 vPaint;\n#endif')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + WPOS_V + '\nvNw = normalize(mat3(modelMatrix)*objectNormal);\n#ifdef PATCH\nvPaint = aPaint;\n#endif');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', defs + `#include <common>
        varying vec3 vWb; varying vec3 vNw; uniform sampler2D landTex; uniform sampler2D pisteTex; uniform vec4 innerB; uniform vec2 parkO; uniform vec2 parkD; uniform vec2 parkLH; uniform float farR; uniform float nearR;
        uniform sampler2D iceTex; uniform sampler2D cordTex; uniform vec2 cordSz; uniform vec3 uGroom; uniform float uFresh; uniform vec3 uSun; uniform vec2 uWind;
        vec2 cordDec(vec4 c) { return vec2(c.r * 65280. + c.g * 255. - 32768., c.b * 65280. + c.a * 255.) * vec2(0.01, 0.1); }
        float cordVal(vec4 c) { return step(0.5, c.r * 255. + c.g * 255.); }
        float hU(vec2 c, uint s) { uvec2 q = uvec2(ivec2(c)) * uvec2(1597334673u, 3812015801u); uint n = (q.x ^ q.y ^ s) * 1597334673u; n ^= n >> 16; n *= 2246822519u; n ^= n >> 13; return float(n) * (1.0 / 4294967295.0); }
        #ifdef PATCH
        varying vec2 vPaint;
        #endif
        ${LIGHT_PARS} ${NOISE_GLSL}`)
        .replace('#include <map_fragment>', `
        #ifdef HOLE
          if (vWb.x > innerB.x + 1. && vWb.x < innerB.z - 1. && vWb.z > innerB.y + 1. && vWb.z < innerB.w - 1.) discard;
        #endif
        #ifdef PARKHOLE
          { vec2 rel = vWb.xz - parkO; float pu = dot(rel, parkD), pv = dot(rel, vec2(-parkD.y, parkD.x));
            if (pu > -2. && pu < parkLH.x + 2. && abs(pv) < parkLH.y + 2.) discard; }
        #endif
        vec2 luv = (vWb.xz - tb.xy) / tb.zw;
        vec4 lc = texture2D(landTex, luv);
        vec4 pm = texture2D(pisteTex, vWb.xz / innerB.zw);
        float pis = pm.r, road = smoothstep(0.35, 0.7, pm.g);
        #ifdef OUTER
          pis = 0.0; road = 0.0;
        #endif
        #ifdef PATCH
          pis = 1.0; road = 0.0;
        #endif
        float water = smoothstep(0.45, 0.6, lc.a);
        float rockF = lc.b * (1.0 - water);
        float dist = length(vWb - cameraPosition);
        vec3 N = normalize(vNw); float slope = 1.0 - N.y;
        float n1 = vn(vWb.xz*0.011), n2 = vn(vWb.xz*0.29), n3 = vn(vWb.xz*2.7);
        vec3 snow = vec3(0.88,0.905,0.95) * (0.955 + 0.045*n2) * (0.985 + 0.015*n3);
        float nearF = 1.0 - smoothstep(4.0, 16.0, dist);
        // ---- preparerad pist: manchester längs backen, pistmaskinens drag och dagens skidspår ----
        vec3 snowPert = vec3(0.); float trkC = 0., cordOK = 0., cordA = 0., cordL = 0.; vec3 T3 = vec3(0.);
        #if !defined(OUTER) && !defined(PATCH)
        if (dist < 70.0 && pis > 0.05) {
          vec2 cf = vWb.xz / innerB.zw * cordSz - 0.5; ivec2 c0 = ivec2(floor(cf)), mxI = ivec2(cordSz) - 1; vec2 ct = fract(cf);
          vec4 t00 = texelFetch(cordTex, clamp(c0, ivec2(0), mxI), 0), t10 = texelFetch(cordTex, clamp(c0 + ivec2(1, 0), ivec2(0), mxI), 0);
          vec4 t01 = texelFetch(cordTex, clamp(c0 + ivec2(0, 1), ivec2(0), mxI), 0), t11 = texelFetch(cordTex, clamp(c0 + ivec2(1, 1), ivec2(0), mxI), 0);
          vec2 d00 = cordDec(t00), d10 = cordDec(t10), d01 = cordDec(t01), d11 = cordDec(t11);
          vec4 val = vec4(cordVal(t00), cordVal(t10), cordVal(t01), cordVal(t11));
          // alla fyra måste höra till samma backe (inga hopp i koordinaterna), annars tonar manchestern ut
          float sameRun = val.x * val.y * val.z * val.w * step(abs(d10.x - d00.x) + abs(d01.x - d00.x) + abs(d11.x - d00.x), 30.) * step(abs(d10.y - d00.y) + abs(d01.y - d00.y) + abs(d11.y - d00.y), 40.);
          if (sameRun > 0.5) {
            vec2 a0 = mix(d00, d10, ct.x), a1 = mix(d01, d11, ct.x), aa = mix(a0, a1, ct.y); cordA = aa.x; cordL = aa.y;
            vec2 ts = innerB.zw / cordSz, gA = vec2(mix(d10.x - d00.x, d11.x - d01.x, ct.y) / ts.x, mix(d01.x - d00.x, d11.x - d10.x, ct.x) / ts.y);
            if (length(gA) > 0.3) { T3 = vec3(normalize(gA), 0.).xzy; cordOK = smoothstep(0.2, 0.7, pis) * (1.0 - smoothstep(45., 70., dist)); }
          }
        }
        if (cordOK > 0.0) {
          // manchester: rundade åsar var 2,6 cm (h = 4 mm), tonar ut när de blir mindre än en bildpunkt
          // kammen lämnar aldrig helt jämna räfflor: små sidledsvågor, varierande djup och partier där snön smulats sönder
          float wob = (vn(vec2(cordA * 0.9, cordL * 0.35)) - 0.5) * 0.012 + (vn(vec2(cordA * 6.0, cordL * 2.2)) - 0.5) * 0.004;
          float ph = (cordA + wob) * 241.66, aw = fwidth(ph);
          float cVar = smoothstep(0.15, 0.6, vn(vec2(cordA * 0.45, cordL * 0.12)) * 0.7 + vn(vWb.xz * 1.7) * 0.3) * (0.75 + 0.25 * vn(vWb.xz * 9.0));
          float cAmt = uGroom.x * cordOK * cVar * (1.0 - smoothstep(0.7, 2.4, aw)) * clamp(1.0 - uFresh * 3.0, 0.0, 1.0);
          // profil h = H·sqrt(0,5 + 0,5 cos): rundade åsar och skarpa V-fåror, som efter pistmaskinens kam
          float cc = 0.5 + 0.5 * cos(ph), sc = sqrt(max(cc, 0.0));
          snowPert -= T3 * (0.0032 * 241.66 * (-0.25 * sin(ph) / max(sc, 0.06))) * cAmt;
          trkC += (0.55 - sc) * 0.5 * cAmt;
          // pistmaskinens drag (typvärde 5,8 m): en låg vall i skarven och små skillnader mellan dragen
          float sdist = (fract(cordA / 5.8 + 0.5) - 0.5) * 5.8, sh = exp(-sdist * sdist / 0.012);
          snowPert -= T3 * (-2.0 * sdist / 0.012 * sh * 0.01) * cordOK * uGroom.x * (1.0 - smoothstep(0.05, 0.3, fwidth(cordA)));
          trkC -= (h21(vec2(floor(cordA / 5.8), 3.7)) - 0.5) * 0.06 * cordOK;
          // dagens åkare: svängda spårpar längs backen, fler ju senare det blir
          float tAmt = cordOK * (1.0 - smoothstep(0.012, 0.045, fwidth(cordA))) * clamp(1.0 - uFresh * 4.0, 0.0, 1.0);
          if (tAmt > 0.01) for (int k = 0; k < 4; k++) {
            float fk = float(k), lw = 3.1 + fk * 1.3, shf = fk * 0.37 * lw, li = floor((cordA + shf) / lw);
            vec2 hk = vec2(li, fk * 13.7 + uGroom.z);
            if (h21(hk) > uGroom.y) continue;
            float lam = 9.0 + 16.0 * h21(hk + 1.7), amp = (0.2 + 0.8 * h21(hk + 3.1)) * (lw * 0.5 - 0.3), phs = 6.2832 * h21(hk + 5.3), wid = 0.018 + 0.03 * h21(hk + 8.9);
            float x = cordA - ((li + 0.5) * lw - shf + amp * sin(6.2832 * cordL / lam + phs));
            for (int e = 0; e < 2; e++) {
              float xe = x - (float(e) * 2.0 - 1.0) * 0.085, w2 = wid * wid, g = exp(-xe * xe / w2);
              snowPert -= T3 * (0.006 * 2.0 * xe / w2 * g) * tAmt; trkC += g * tAmt;
            }
          }
        }
        #endif
        vec3 groomed = vec3(0.9,0.915,0.95) * (1.0 + trkC * -0.07);
        float icy = 0.0;
        #if !defined(OUTER) && !defined(PATCH)
          icy = texture2D(iceTex, vWb.xz / innerB.zw).r * smoothstep(0.12, 0.6, uGroom.y) * clamp(1.0 - uFresh * 4.0, 0.0, 1.0);
          icy = smoothstep(0.25, 0.6, icy + (vn(vWb.xz * 0.35) - 0.5) * 0.35) * pis;
        #endif
        groomed = mix(groomed, vec3(0.7, 0.77, 0.86) * (0.92 + 0.08 * vn(vWb.xz * 1.7)), icy);
        snowPert *= 1.0 - icy * 0.85;
        vec3 col = mix(snow, groomed, pis);
        float alp = smoothstep(1000., 1250., vWb.y);
        float rockA = smoothstep(0.42, 0.66, slope + (n1-.5)*0.22 + (n2-.5)*0.08);
        rockA = max(rockA, rockF * smoothstep(0.35, 0.75, n1*0.6 + n3*0.4 + 0.15));
        rockA = max(rockA, alp * smoothstep(0.66, 0.82, n1*0.7 + n3*0.3) * 0.5);
        rockA *= (1.0 - pis) * (1.0 - water) * (1.0 - road);
        vec3 rock = mix(vec3(0.05,0.045,0.042), vec3(0.16,0.15,0.14), n2) * (0.8 + 0.4*n3);
        col = mix(col, rock, rockA);
        float fo = lc.r * (1.0 - pis) * (1.0 - water) * (1.0 - road);
        col *= mix(1.0, 0.84, fo);
        col = mix(col, vec3(0.42,0.41,0.4)*(0.85+0.15*n3), lc.g * 0.4 * smoothstep(0.25, 0.75, n2 + lc.g*0.4) * (1.0 - pis) * (1.0 - road));
        vec3 roadC = mix(vec3(0.5,0.48,0.46), vec3(0.68,0.68,0.69), smoothstep(0.3, 0.7, n3*0.5 + n2*0.5));
        roadC *= 1.0 - 0.12*smoothstep(0.6, 1.0, sin(dot(vWb.xz, vec2(0.7,0.7))*3.0)) * nearF;
        col = mix(col, roadC, road * (1.0 - water));
        vec3 forestFar = mix(mix(vec3(0.018,0.036,0.026), vec3(0.3,0.25,0.23), smoothstep(560., 800., vWb.y)), snow, 0.22 + 0.12*n2);
        #ifdef OUTER
          col = mix(col, forestFar, fo * 0.95);
        #else
          col = mix(col, forestFar, fo * (0.3*smoothstep(nearR*0.8, nearR*1.2, dist) + 0.65*smoothstep(farR*0.9, farR*1.04 + 1.0, dist)));
        #endif
        vec3 iceC = mix(vec3(0.62,0.72,0.82), vec3(0.86,0.9,0.95), smoothstep(0.35,0.75, n1 + n3*0.25));
        col = mix(col, iceC, water);
        #ifdef PATCH
          col = mix(col, vec3(0.02,0.12,0.7), smoothstep(0.25, 0.6, vPaint.x) * 0.85);
          col = mix(col, vec3(0.02,0.4,0.18), smoothstep(0.25, 0.6, vPaint.y) * 0.85);
        #endif
        diffuseColor.rgb = col;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(mix(mix(roughnessFactor, 0.7 - clamp(trkC, 0.0, 1.0) * 0.18, pis*0.7), 0.28, icy), 0.9, road), 0.22, water);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 q = vWb.xz*0.07; float a = vn(q), bx = vn(q+vec2(0.04,0.)), bz = vn(q+vec2(0.,0.04));
          vec2 q2 = vWb.xz*0.6; float c = vn(q2), cx2 = vn(q2+vec2(0.05,0.)), cz2 = vn(q2+vec2(0.,0.05));
          vec3 pw = vec3(a-bx, 0., a-bz)*9.0*(1.0 - pis*0.7)*(1.0 - road)*(1.0 - water)*(1.0 - smoothstep(600., 2500., dist)) + vec3(c-cx2, 0., c-cz2)*2.0*(1.0 - smoothstep(15.,60.,dist));
          float snowM = (1.0 - rockA) * (1.0 - road) * (1.0 - water);
          // korn och små ojämnheter (cm-skala) nära kameran
          float px = fwidth(vWb.x) + fwidth(vWb.z);
          vec2 wl = vWb.xz - floor(cameraPosition.xz / 256.0) * 256.0;
          // två oktaver, vridna mot varandra och mot rutnätet så att inget rutmönster syns; några graders lutning, inte mer
          mat2 r1 = mat2(0.8, 0.6, -0.6, 0.8), r2 = mat2(0.28, -0.96, 0.96, 0.28);
          vec2 q3 = r1 * wl * 11.0; float g0 = vn(q3), gx = vn(q3 + vec2(0.06, 0.)), gz = vn(q3 + vec2(0., 0.06));
          vec2 q4 = r2 * wl * 37.0; float h0 = vn(q4), hx = vn(q4 + vec2(0.06, 0.)), hz = vn(q4 + vec2(0., 0.06));
          vec2 gg = (vec2(g0 - gx, g0 - gz) * r1) * 0.55 * (1.0 - smoothstep(0.03, 0.12, px)) + (vec2(h0 - hx, h0 - hz) * r2) * 0.4 * (1.0 - smoothstep(0.008, 0.035, px));
          pw += vec3(gg.x, 0., gg.y) * snowM * (1.0 - pis * 0.55);
          // vindpackad snö (sastrugi) utanför pisten: långa åsar i den förhärskande västliga vinden, mest ovanför trädgränsen
          vec2 wp = vec2(dot(vWb.xz, uWind), dot(vWb.xz, vec2(-uWind.y, uWind.x)));
          vec2 sq = vec2(wp.x * 0.28, wp.y * 1.5); float s0 = vn(sq), sx = vn(sq + vec2(0.04, 0.)), sy = vn(sq + vec2(0., 0.04));
          vec2 sg = vec2((s0 - sx) * 0.28, (s0 - sy) * 1.5) / 0.04;
          vec2 sgW = uWind * sg.x + vec2(-uWind.y, uWind.x) * sg.y;
          float sPatch = smoothstep(0.3, 0.75, vn(vWb.xz * 0.045 + 3.1) * 0.7 + vn(vWb.xz * 0.13) * 0.3);
          float sAmt = snowM * (1.0 - pis) * (0.2 + 0.8 * alp) * sPatch * (1.0 - smoothstep(25.0, 140.0, dist)) * clamp(1.0 - uFresh * 2.5, 0.2, 1.0) * (1.0 - fo * 0.7);
          pw += vec3(sgW.x, 0., sgW.y) * 0.055 * sAmt;
          pw += snowPert * snowM;
          #if !defined(OUTER) && !defined(PATCH)
          // pistkanten: preparerad snö ligger lägre än den opistade snön bredvid (en kant på ett par decimeter)
          if (dist < 120.0 && pis > 0.02 && pis < 0.98) {
            vec2 e = vec2(1.2, 0.); float px1 = texture2D(pisteTex, (vWb.xz + e.xy) / innerB.zw).r, px0 = texture2D(pisteTex, (vWb.xz - e.xy) / innerB.zw).r;
            float pz1 = texture2D(pisteTex, (vWb.xz + e.yx) / innerB.zw).r, pz0 = texture2D(pisteTex, (vWb.xz - e.yx) / innerB.zw).r;
            pw += vec3(px1 - px0, 0., pz1 - pz0) / 2.4 * 0.35 * snowM * (1.0 - smoothstep(60., 120., dist));
          }
          #endif
          normal = normalize(normal + (viewMatrix*vec4(pw,0.)).xyz); }`)
      // snö sprider ljuset brett: dämpad direkt spegling så att snön mot solen inte blir en vit yta utan struktur
      sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= mix(0.38, 1.0, water);');
      bakedLight(sh, !!o.outer, 0.85);
      // glitter: varje snökorn har en slumpvis lutad fasett och blänker när den speglar solen mot kameran (efter skuggningen)
      sh.fragmentShader = sh.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>
        { vec3 vd = normalize(cameraPosition - vWb), hv = normalize(vd + uSun);
          float px = max(fwidth(vWb.x), fwidth(vWb.z)), lv = max(floor(log2(max(px * 3.0, 0.004) / 0.004)), 0.0), cs = 0.004 * exp2(lv);
          // lokala koordinater (origo flyttas var 256:e meter) så att 32-bitarsflyttalen räcker för millimeterstora korn
          vec2 wl = vWb.xz - floor(cameraPosition.xz / 256.0) * 256.0, cq = wl / cs, cell = floor(cq); uint sd = uint(lv) * 7919u;
          float h1 = hU(cell, sd + 11u), h2 = hU(cell, sd + 23u), h3 = hU(cell, sd + 37u), h4 = hU(cell, sd + 51u), h5 = hU(cell, sd + 67u);
          // kristallerna ligger hur som helst: fasettens normal tas ur nästan hela halvsfären
          vec3 m = normalize(normalize(vNw) * (0.35 + h4) + vec3(h1 - 0.5, 0.0, h2 - 0.5) * 2.2);
          // kornet är en punkt på ungefär en bildpunkt: avståndet räknas om till skärmens bildpunkter med derivatorna
          vec2 dw = (cell + vec2(0.2 + 0.6 * h5, 0.2 + 0.6 * h4)) * cs - wl; vec2 jx = dFdx(vWb.xz), jy = dFdy(vWb.xz); float det = jx.x * jy.y - jx.y * jy.x;
          vec2 dp = abs(det) > 1e-12 ? vec2(dw.x * jy.y - dw.y * jy.x, jx.x * dw.y - jx.y * dw.x) / det : vec2(9.);
          float dotm = 1.0 - smoothstep(0.5, 1.3, length(dp));
          float gl = pow(max(dot(m, hv), 0.0), 380.0) * dotm * step(0.35, h3);
          // styrkan följer det direkta solljuset här (redan skuggat av terräng, träd och åkaren)
          totalEmissiveRadiance += mix(vec3(1.0, 0.96, 0.88), vec3(0.78, 0.9, 1.0), h1) * gl * 18.0 * reflectedLight.directDiffuse * (1.0 - rockA) * (1.0 - road) * (1.0 - water) * (1.0 - smoothstep(18., 55., dist)) * (1.0 - clamp(trkC, 0.0, 1.0) * 0.7); }`);
    };
    m.customProgramCacheKey = () => 'terrain' + defs;
    return m;
  }

  // ---------- inre terräng i rutor med detaljnivåer ----------
  const tiles = []; let fineTile = null;
  {
    const TS = 64, nrm = new Float32Array(NX * NZ * 3);
    for (let j = 0; j < NZ; j++) for (let i = 0; i < NX; i++) { const hx = hv(i - 1, j) - hv(i + 1, j), hz = hv(i, j - 1) - hv(i, j + 1), l = Math.hypot(hx, 2 * SP, hz), k = (j * NX + i) * 3; nrm[k] = hx / l; nrm[k + 1] = 2 * SP / l; nrm[k + 2] = hz / l; }
    const mat = terrainMat({ parkHole: true });
    function tileGeo(i0, j0, i1, j1, st) {
      const is = [], js = []; for (let i = i0; i < i1; i += st) is.push(i); is.push(i1); for (let j = j0; j < j1; j += st) js.push(j); js.push(j1);
      const nx = is.length, nz = js.length, edge = []; for (let c = 0; c < nx; c++) edge.push(c); for (let r = 1; r < nz; r++) edge.push(r * nx + nx - 1); for (let c = nx - 2; c >= 0; c--) edge.push((nz - 1) * nx + c); for (let r = nz - 2; r >= 0; r--) edge.push(r * nx);
      const nv = nx * nz + edge.length, pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = [];
      let k = 0; for (const j of js) for (const i of is) { const g = j * NX + i; pos[k * 3] = i * SP; pos[k * 3 + 1] = HG[g]; pos[k * 3 + 2] = j * SP; nor.set(nrm.subarray(g * 3, g * 3 + 3), k * 3); k++; }
      for (let r = 0; r < nz - 1; r++) for (let c = 0; c < nx - 1; c++) { const a = r * nx + c; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
      const drop = 4 + st * 4;
      edge.forEach((e, q) => { const s = nx * nz + q; pos[s * 3] = pos[e * 3]; pos[s * 3 + 1] = pos[e * 3 + 1] - drop; pos[s * 3 + 2] = pos[e * 3 + 2]; nor.set(nor.subarray(e * 3, e * 3 + 3), s * 3); });
      for (let q = 0; q < edge.length - 1; q++) { const a = edge[q], b = edge[q + 1], c = nx * nz + q, d = nx * nz + q + 1; idx.push(a, c, b, b, c, d, a, b, c, b, d, c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx); g.computeBoundingSphere(); return g;
    }
    for (let j0 = 0; j0 < NZ - 1; j0 += TS) for (let i0 = 0; i0 < NX - 1; i0 += TS) {
      const i1 = Math.min(i0 + TS, NX - 1), j1 = Math.min(j0 + TS, NZ - 1);
      const lods = [null, ...[1, 2, 4].map(st => { const m = new THREE.Mesh(tileGeo(i0, j0, i1, j1, st), mat); m.receiveShadow = st === 1; m.visible = false; m.matrixAutoUpdate = false; scene.add(m); return m; })];
      tiles.push({ i0, j0, i1, j1, x0: i0 * SP, x1: i1 * SP, z0: j0 * SP, z1: j1 * SP, lods, cur: -1 });
    }
    // närmast spelaren: 7,5 m rutnät med samma mjuka (bikubiska) yta som fysiken använder, byggs först när det behövs
    fineTile = t => {
      const n = 2, d = SP / n, nx = (t.i1 - t.i0) * n + 1, nz = (t.j1 - t.j0) * n + 1, edge = [];
      for (let c = 0; c < nx; c++) edge.push(c); for (let r = 1; r < nz; r++) edge.push(r * nx + nx - 1); for (let c = nx - 2; c >= 0; c--) edge.push((nz - 1) * nx + c); for (let r = nz - 2; r >= 0; r--) edge.push(r * nx);
      const nv = nx * nz + edge.length, pos = new Float32Array(nv * 3), nor = new Float32Array(nv * 3), idx = [];
      let k = 0; for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) { const x = t.x0 + c * d, z = t.z0 + r * d; pos[k * 3] = x; pos[k * 3 + 1] = hBase(x, z); pos[k * 3 + 2] = z; k++; }
      for (let r = 0; r < nz; r++) for (let c = 0; c < nx; c++) { const q = r * nx + c, a = pos[(r * nx + Math.max(c - 1, 0)) * 3 + 1], b = pos[(r * nx + Math.min(c + 1, nx - 1)) * 3 + 1], e = pos[(Math.max(r - 1, 0) * nx + c) * 3 + 1], f2 = pos[(Math.min(r + 1, nz - 1) * nx + c) * 3 + 1];
        const hx = (a - b) / ((Math.min(c + 1, nx - 1) - Math.max(c - 1, 0)) * d), hz = (e - f2) / ((Math.min(r + 1, nz - 1) - Math.max(r - 1, 0)) * d), l = Math.hypot(hx, 1, hz); nor[q * 3] = hx / l; nor[q * 3 + 1] = 1 / l; nor[q * 3 + 2] = hz / l; }
      for (let r = 0; r < nz - 1; r++) for (let c = 0; c < nx - 1; c++) { const a = r * nx + c; idx.push(a, a + nx, a + 1, a + 1, a + nx, a + nx + 1); }
      edge.forEach((e, q) => { const sI = nx * nz + q; pos[sI * 3] = pos[e * 3]; pos[sI * 3 + 1] = pos[e * 3 + 1] - 3; pos[sI * 3 + 2] = pos[e * 3 + 2]; nor.set(nor.subarray(e * 3, e * 3 + 3), sI * 3); });
      for (let q = 0; q < edge.length - 1; q++) { const a = edge[q], b = edge[q + 1], c = nx * nz + q, e2 = nx * nz + q + 1; idx.push(a, c, b, b, c, e2, a, b, c, b, e2, c); }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); g.setIndex(idx); g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat); m.receiveShadow = true; m.matrixAutoUpdate = false; m.visible = false; scene.add(m); return m;
    };
  }
  function updateTiles(cx, cz, all) {
    let built = 0;
    for (const t of tiles) {
      const dx = Math.max(t.x0 - cx, 0, cx - t.x1), dz = Math.max(t.z0 - cz, 0, cz - t.z1), d = Math.hypot(dx, dz);
      let l = d < 420 ? 0 : d < Q.lod[0] ? 1 : d < Q.lod[1] ? 2 : 3;
      if (l === 0 && !t.lods[0]) { if (all || built < 1) { t.lods[0] = fineTile(t); built++; } else l = 1; }
      if (l > 0 && t.lods[0] && d > 2500) { scene.remove(t.lods[0]); t.lods[0].geometry.dispose(); t.lods[0] = null; if (t.cur === 0) t.cur = -1; }
      if (l !== t.cur) { if (t.cur >= 0 && t.lods[t.cur]) t.lods[t.cur].visible = false; t.lods[l].visible = true; t.cur = l; }
    }
  }
  mark('terrängrutor');
  // ---------- omgivande fjäll ----------
  {
    const n = OM.n, S = (n - 1) * OM.sp, og = new THREE.PlaneGeometry(S, S, n - 1, n - 1); og.rotateX(-Math.PI / 2); og.translate(OM.x0 + S / 2, 0, OM.z0 + S / 2);
    const p = og.attributes.position; for (let k = 0; k < p.count; k++) p.setY(k, OHG[k] - 1.5);
    og.computeVertexNormals();
    scene.add(new THREE.Mesh(og, terrainMat({ outer: true, hole: true })));
  }
  // ---------- snowparkens terräng ----------
  {
    const du = 0.75, u0 = -4, u1 = PL + 4, v0 = -(PH + 4), v1 = PH + 4, nu = Math.round((u1 - u0) / du) + 1, nv = Math.round((v1 - v0) / du) + 1;
    const pos = new Float32Array(nu * nv * 3), paint = new Float32Array(nu * nv * 2), idx = [];
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const u = u0 + i * du, v = v0 + j * du, [x, z] = fromPark(u, v), k = i * nv + j;
      pos[k * 3] = x; pos[k * 3 + 1] = hAt(x, z); pos[k * 3 + 2] = z;
      let pnt = 0, grn = 0;
      for (const kk of KICKS) { const s = u - kk.u; if (Math.abs(v - kk.v) < kk.W / 2 - 0.2) { if (s > kk.L - 0.45 && s < kk.L + 0.2) pnt = 1; if (Math.abs(s - (kk.L + 0.6 + kk.T)) < 0.3) grn = 1; } }
      for (const r of RAMPS) { const s = u - r.u; if (Math.abs(v - r.v) < 1.0 && s > r.L - 0.35 && s < r.L + 0.1) pnt = 1; }
      if (u > PIPE.u0 + 20 && u < PIPE.u1 - 20) { const s = Math.abs(v - PIPE.v) - PIPE.F - PIPE.S; if (s > -0.55 && s < 0.25) pnt = 1; }
      paint[k * 2] = pnt; paint[k * 2 + 1] = grn;
    }
    for (let i = 0; i < nu - 1; i++) for (let j = 0; j < nv - 1; j++) { const a = i * nv + j, b = a + nv; idx.push(a, a + 1, b, b, a + 1, b + 1); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('aPaint', new THREE.BufferAttribute(paint, 2)); g.setIndex(idx); g.computeVertexNormals();
    const patch = new THREE.Mesh(g, terrainMat({ patch: true })); patch.receiveShadow = true; scene.add(patch);
  }

  // ================= träd: gran & fjällbjörk =================
  function mergeGeos(list) {
    let n = 0; list.forEach(g => n += g.attributes.position.count);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3), uv = new Float32Array(n * 2); let o = 0;
    list.forEach(g => { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); if (g.attributes.color) col.set(g.attributes.color.array, o * 3); if (g.attributes.uv) uv.set(g.attributes.uv.array, o * 2); o += g.attributes.position.count; });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3)); out.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    return out;
  }
  const paintGeo = (g, fn) => { g = g.index ? g.toNonIndexed() : g; const p = g.attributes.position, c = new Float32Array(p.count * 3); for (let k = 0; k < p.count; k++) c.set(fn(p.getX(k), p.getY(k), p.getZ(k), k), k * 3); g.setAttribute('color', new THREE.BufferAttribute(c, 3)); return g; };
  function spruceGeo(detail) {
    const parts = [];
    const trunk = new THREE.CylinderGeometry(0.018, 0.032, 0.3, 5); trunk.translate(0, 0.15, 0); parts.push(paintGeo(trunk, () => [0.06, 0.035, 0.022]));
    const tiers = detail ? 7 : 1;
    for (let i = 0; i < tiers; i++) {
      const t = detail ? i / (tiers - 1) : 0, y0 = detail ? 0.1 + t * 0.74 : 0.08, rad = detail ? 0.25 * (1 - t * 0.8) + 0.03 : 0.26, h = detail ? 0.24 - t * 0.07 : 0.92;
      const cg = new THREE.ConeGeometry(rad, h, detail ? 9 : 6, 1, true); cg.translate(0, y0 + h / 2, 0);
      if (detail) { const p = cg.attributes.position; for (let k = 0; k < p.count; k++) if (p.getY(k) < y0 + 0.01) { const a = Math.round(Math.atan2(p.getZ(k), p.getX(k)) * 100), s = 0.78 + hash2(a, i) * 0.42; p.setX(k, p.getX(k) * s); p.setZ(k, p.getZ(k) * s); p.setY(k, p.getY(k) - hash2(a, i + 50) * 0.03); } cg.computeVertexNormals(); }
      parts.push(paintGeo(cg, (x, y, z) => { const a = (y - y0) / h, sn = smooth(0.35, 0.85, a + (hash2(x * 900, z * 900 + i) - 0.5) * 0.4) * (detail ? 0.62 : 0.5);
        return [lerp(0.016, 0.8, sn), lerp(0.042, 0.83, sn), lerp(0.026, 0.88, sn)]; }));
    }
    return mergeGeos(parts);
  }
  function birchGeo() {
    const r = rng(23), parts = [];
    for (let s = 0; s < 3; s++) {
      const len = 0.55 + r() * 0.35, cg = new THREE.CylinderGeometry(0.008, 0.016, len, 5, 4); cg.translate(0, len / 2, 0);
      const tilt = (r() - 0.5) * 0.5, ang = r() * TAU, p = cg.attributes.position;
      for (let k = 0; k < p.count; k++) { const y = p.getY(k); p.setX(k, p.getX(k) + Math.sin(y * 9 + s) * 0.02 + Math.cos(ang) * tilt * y); p.setZ(k, p.getZ(k) + Math.sin(ang) * tilt * y); }
      cg.computeVertexNormals();
      parts.push(paintGeo(cg, (x, y) => { const band = hash2((y * 40) | 0, s) > 0.72 ? 0.15 : 1; return [0.75 * band, 0.73 * band, 0.68 * band]; }));
    }
    return mergeGeos(parts);
  }
  function crownGeo() {
    const parts = [];
    for (let k = 0; k < 3; k++) { const pl = new THREE.PlaneGeometry(0.85, 0.75); pl.translate(0, 0.62, 0); pl.rotateY(k * Math.PI / 3); parts.push(paintGeo(pl, () => [1, 1, 1])); }
    return mergeGeos(parts);
  }
  const twigTex = (() => {
    // fjällbjörk i vinterskrud: krokiga grenar och ett tätt nät av tunna, rödbruna till gråvioletta kvistar
    const c = document.createElement('canvas'); c.width = c.height = 512; const g = c.getContext('2d'), r = rng(5);
    g.lineCap = 'round';
    const br = (x, y, a, len, w, d) => { if (d > 7 || len < 2.5) return;
      const bend = (r() - 0.5) * 0.5, xm = x + Math.sin(a + bend) * len * 0.5, ym = y - Math.cos(a + bend) * len * 0.5, x2 = xm + Math.sin(a - bend * 0.5) * len * 0.5, y2 = ym - Math.cos(a - bend * 0.5) * len * 0.5;
      const k = Math.min(1, d / 6), cr = Math.round(lerp(150, 104, k)), cg = Math.round(lerp(140, 74, k)), cb = Math.round(lerp(132, 82, k));
      g.strokeStyle = 'rgba(' + cr + ',' + cg + ',' + cb + ',' + (1 - d * 0.07) + ')'; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(xm, ym, x2, y2); g.stroke();
      const n = d < 2 ? 3 : 2; for (let i = 0; i < n; i++) br(x2, y2, a + (r() - 0.5) * (d < 3 ? 1.0 : 1.4), len * (0.62 + r() * 0.18), Math.max(0.55, w * 0.62), d + 1); };
    for (let i = 0; i < 4; i++) br(256 + (r() - 0.5) * 60, 505, (r() - 0.5) * 0.7, 120 + r() * 30, 5, 0);
    // rundad krona: kvistarna tunnas ut mot en oval kant i stället för att klippas rakt av vid bildens kant
    g.globalCompositeOperation = 'destination-in';
    const rg = g.createRadialGradient(256, 300, 60, 256, 300, 250); rg.addColorStop(0, 'rgba(0,0,0,1)'); rg.addColorStop(0.75, 'rgba(0,0,0,0.85)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
    g.save(); g.translate(256, 300); g.scale(1, 1.08); g.translate(-256, -300); g.fillStyle = rg; g.fillRect(0, 0, 512, 512); g.restore();
    g.globalCompositeOperation = 'source-over';
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  // ---------- detaljgranar närmast kameran: barrkvistar med alfa, hängande grenar och snö på grenarna ----------
  const branchTex = (() => {
    const W = 512, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rng(11);
    g.lineCap = 'round';
    g.fillStyle = '#132219'; g.fillRect(0, 0, 14, 14);          // hörn: tät barrmassa (kärnan)
    g.fillStyle = '#3b2a1f'; g.fillRect(0, H - 14, 14, 14);     // hörn: stam
    const NC = ['#13231a', '#182b1f', '#1e3424', '#263f2b', '#162a1d', '#2d4731'];
    const yAt = x => H / 2 + (x / W) ** 2 * 14;
    const halfW = x => { const t = x / W; return H * 0.5 * Math.sin(Math.PI * Math.min(1, 0.08 + t * 1.0)) * (1 - t * 0.25); };
    const needles = (x0, y0, x1, y1, nl0) => { const n = Math.max(3, Math.hypot(x1 - x0, y1 - y0) / 2.1 | 0), base = Math.atan2(y1 - y0, x1 - x0);
      for (let k = 0; k < n; k++) { const t = k / n, px = x0 + (x1 - x0) * t, py = y0 + (y1 - y0) * t;
        for (const q of [-1, 1]) { const na = base + q * (0.75 + r() * 0.5), nl = nl0 * (0.7 + r() * 0.6) * (1 - t * 0.35);
          g.strokeStyle = NC[(r() * NC.length) | 0]; g.lineWidth = 1.6 + r() * 1.2; g.beginPath(); g.moveTo(px, py); g.lineTo(px + Math.cos(na) * nl, py + Math.sin(na) * nl); g.stroke(); } } };
    for (let x = 16; x < W - 8; x += 6 + r() * 4) for (const sgn of [-1, 1]) {
      const len = halfW(x) * (0.7 + r() * 0.35), ang = 0.5 + r() * 0.4, x0 = x, y0 = yAt(x), x1 = x0 + Math.cos(ang) * len, y1 = y0 + sgn * Math.sin(ang) * len;
      g.strokeStyle = '#2f2219'; g.lineWidth = 1.5; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke();
      needles(x0, y0, x1, y1, 10);
    }
    g.strokeStyle = '#2b1f16'; g.lineWidth = 5; g.beginPath(); for (let x = 14; x <= W - 6; x += 8) x > 14 ? g.lineTo(x, yAt(x)) : g.moveTo(x, yAt(x)); g.stroke();
    needles(14, yAt(14), W - 6, yAt(W - 6), 9);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  function spruceDetailGeo() {
    const P = [], NR = [], UV = [], SN = [], IX = [], r = rng(77);
    const vtx = (p, n, uv, sn) => { P.push(p[0], p[1], p[2]); NR.push(n[0], n[1], n[2]); UV.push(uv[0], uv[1]); SN.push(sn[0], sn[1]); return P.length / 3 - 1; };
    const WH = 10;
    for (let k = 0; k < WH; k++) {
      const t = k / (WH - 1), y = 0.07 + 0.8 * Math.pow(t, 0.95), R = (0.23 * Math.pow(1 - t, 0.85) + 0.035) * (0.9 + 0.2 * r()), nB = Math.round(lerp(6, 4, t)), ph = k * 2.39996;
      for (let b = 0; b < nB; b++) {
        const a = ph + b * TAU / nB + (r() - 0.5) * 0.45, dx = Math.cos(a), dz = Math.sin(a), px = -dz, pz = dx;
        const L = R * (0.85 + 0.3 * r()), Wd = Math.max(0.05, L * 0.8), droop = L * (0.58 - 0.28 * t), nrm = [dx * 0.62, 0.78, dz * 0.62];
        const cAt = sv => [dx * L * sv, y + L * 0.14 * sv - droop * sv * sv, dz * L * sv];
        const rows = [0, 0.5, 1].map(sv => { const c = cAt(sv); return [vtx([c[0] - px * Wd / 2, c[1], c[2] - pz * Wd / 2], nrm, [sv, 0], [1, 0]), vtx([c[0] + px * Wd / 2, c[1], c[2] + pz * Wd / 2], nrm, [sv, 1], [1, 0])]; });
        for (let q = 0; q < 2; q++) { const [A, B] = rows[q], [C, D] = rows[q + 1]; IX.push(A, B, C, B, D, C); }
        if (t < 0.86) {   // hängande kvistar under grenen syns från sidan
          const hc = Wd * 0.6, top = [0.2, 1].map(sv => cAt(sv));
          const i0 = vtx(top[0], nrm, [0.2, 0.5], [1, 1]), i1 = vtx(top[1], nrm, [1, 0.5], [1, 1]);
          const i2 = vtx([top[0][0], top[0][1] - hc * 0.7, top[0][2]], nrm, [0.2, 1], [0, 1]), i3 = vtx([top[1][0], top[1][1] - hc, top[1][2]], nrm, [1, 1], [0, 1]);
          IX.push(i0, i2, i1, i1, i2, i3);
        }
      }
    }
    for (const a of [0, Math.PI / 2]) {   // toppskott
      const dx = Math.cos(a) * 0.035, dz = Math.sin(a) * 0.035, n = [0, 1, 0];
      const i0 = vtx([-dx, 0.84, -dz], n, [0, 0.15], [0.6, 1]), i1 = vtx([dx, 0.84, dz], n, [0, 0.85], [0.6, 1]), i2 = vtx([-dx * 0.2, 1.0, -dz * 0.2], n, [1, 0.4], [0.6, 1]), i3 = vtx([dx * 0.2, 1.0, dz * 0.2], n, [1, 0.6], [0.6, 1]);
      IX.push(i0, i1, i2, i1, i3, i2);
    }
    { // tät kärna och stam
      const seg = 8, base = P.length / 3, rc = 0.12, apex = vtx([0, 0.9, 0], [0, 1, 0], [0.012, 0.985], [0, 0]);
      for (let k = 0; k <= seg; k++) { const a = k / seg * TAU; vtx([Math.cos(a) * rc, 0.08, Math.sin(a) * rc], [Math.cos(a), 0.35, Math.sin(a)], [0.012, 0.985], [0, 0]); }
      for (let k = 0; k < seg; k++) IX.push(apex, base + 2 + k, base + 1 + k);
      const tb = P.length / 3;
      for (let k = 0; k <= 5; k++) { const a = k / 5 * TAU; vtx([Math.cos(a) * 0.028, -0.02, Math.sin(a) * 0.028], [Math.cos(a), 0, Math.sin(a)], [0.012, 0.012], [0, 0]); vtx([Math.cos(a) * 0.018, 0.3, Math.sin(a) * 0.018], [Math.cos(a), 0, Math.sin(a)], [0.012, 0.012], [0, 0]); }
      for (let k = 0; k < 5; k++) { const a = tb + k * 2; IX.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(NR, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setAttribute('aSnow', new THREE.Float32BufferAttribute(SN, 2)); geo.setIndex(IX);
    return geo;
  }
  // gemensam gräns: detaljgranar innanför uDet.y meter från kameran, enklare granar utanför (avgörs per träd i shadern, även för skuggor)
  const uDet = { value: new THREE.Vector3(0, Q.detR, 0) }, uWindV = { value: new THREE.Vector2(0.3, 0) };
  const SWAY_V = `vec4 mvPosition = vec4(transformed, 1.0);
    #ifdef USE_INSTANCING
      mvPosition = instanceMatrix * mvPosition;
      { vec3 tp = instanceMatrix[3].xyz; float sy = length(instanceMatrix[1].xyz), hh = max(transformed.y, 0.0), ph = dot(tp.xz, vec2(0.21, 0.13));
        float sw = sin(uTime * 1.1 + ph) * 0.55 + sin(uTime * 2.3 + ph * 1.9) * 0.3 + sin(uTime * 0.45 + ph * 0.3) * 0.6;
        mvPosition.xz += uWindV * (0.35 + 0.65 * sw) * hh * hh * min(sy, 25.0) * 0.012; }
    #endif
    mvPosition = modelViewMatrix * mvPosition; gl_Position = projectionMatrix * mvPosition;`;
  const sway = sh => { sh.uniforms.uTime = U.time; sh.uniforms.uWindV = uWindV;
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform float uTime; uniform vec2 uWindV;').replace('#include <project_vertex>', SWAY_V); };
  const lodCut = inside => `#ifdef USE_INSTANCING
    { vec3 tp0 = (instanceMatrix*vec4(0.,0.,0.,1.)).xyz; if (distance(tp0.xz, uDet.xz) ${inside ? '>' : '<'} uDet.y) transformed *= 0.0; }
    #endif`;
  const depthMat = (inside, opt) => { const m = new THREE.MeshDepthMaterial(Object.assign({ depthPacking: THREE.RGBADepthPacking }, opt));
    m.onBeforeCompile = sh => { sh.uniforms.uDet = uDet; sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nuniform vec3 uDet;').replace('#include <begin_vertex>', '#include <begin_vertex>\n' + lodCut(inside)); sway(sh);
      if (opt && opt.map) sh.fragmentShader = sh.fragmentShader.replace('#include <alphatest_fragment>', '{ vec2 tq = vMapUv*vec2(512.0, 256.0); vec2 ddx = dFdx(tq), ddy = dFdy(tq); diffuseColor.a *= 1.0 + max(0.0, 0.5*log2(max(dot(ddx,ddx), dot(ddy,ddy))))*0.3; }\n#include <alphatest_fragment>'); };
    m.customProgramCacheKey = () => 'lodDepth' + inside + (opt && opt.map ? 'm' : ''); return m; };
  const mkDetMat = (tex, tw, th, key) => lit(new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 }), key, 0.55, sh => {
    sh.uniforms.uDet = uDet; sh.uniforms.uFresh = uFresh; sway(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aSnow; varying vec2 vSnow; varying vec3 vTree; uniform vec3 uDet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvSnow = aSnow;\n#ifdef USE_INSTANCING\nvTree = (instanceMatrix*vec4(0.,0.,0.,1.)).xyz;\n#endif\n' + lodCut(true));
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec2 vSnow; varying vec3 vTree; uniform float uFresh;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 tq = vMapUv*vec2(${tw}.0, ${th}.0); vec2 ddx = dFdx(tq), ddy = dFdy(tq); diffuseColor.a *= 1.0 + max(0.0, 0.5*log2(max(dot(ddx,ddx), dot(ddy,ddy))))*0.3; }
        { float cov = texture2D(map, vMapUv, 2.5).a;
          float hs = h21(floor(vTree.xz*0.53));
          float amt = clamp(0.22 + 0.6*smoothstep(470., 840., vTree.y) + 0.3*(hs - 0.5) + uFresh, 0.0, 0.94) * vSnow.x;
          float up = max(gl_FrontFacing ? 1.0 : 0.12, vSnow.y);
          float nz = vn(vMapUv*vec2(9.0,5.0) + hs*41.0)*0.62 + vn(vMapUv*vec2(26.0,14.0) + hs*17.0)*0.38;
          float sn = up * smoothstep(1.0 - amt, 1.08 - amt, nz) * step(0.06, cov);
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3*hs), vec3(0.86, 0.9, 0.96), sn);
          diffuseColor.a = max(diffuseColor.a, sn); }`)
      .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\nnormal = normalize(vNormal);');
  });
  const detMat = mkDetMat(branchTex, 512, 256, 'spruceD');
  const treeMat = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), 'tree', 0.5, sway);
  // ---------- mellangranar: bilder av detaljgranen från tre håll (renderas en gång vid start) på tre korsade plan ----------
  // Samma gran som närmast kameran, så övergången syns knappt. Snön läggs på per träd efter höjd över havet, som på detaljgranarna.
  const bakeImp = (srcGeo, srcTex, tw, th) => {
    const VW = 256, VH = 512, NV = 3, L = -0.32, Rr = 0.32, T = 1.2, B = -0.08;
    const mkRT = () => { const t = new THREE.WebGLRenderTarget(VW * NV, VH, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter }); t.texture.anisotropy = 4; return t; };
    const rtA = mkRT(), rtM = mkRT();
    const VS = `attribute vec2 aSnow; varying vec2 vUv2; varying vec2 vSn; void main(){ vUv2 = uv; vSn = aSnow; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;
    const AFIX = `vec2 tq = vUv2 * vec2(${tw}.0, ${th}.0); vec2 ddx = dFdx(tq), ddy = dFdy(tq); vec4 tc = texture2D(map, vUv2); float a = tc.a * (1.0 + max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy)))) * 0.3); if (a < 0.42) discard;`;
    const matA = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: srcTex } }, vertexShader: VS,
      fragmentShader: `uniform sampler2D map; varying vec2 vUv2; varying vec2 vSn; void main(){ ${AFIX} gl_FragColor = vec4(tc.rgb, 1.0); }` });
    // mask: r = brusvärdet som avgör var snön ligger, g = om ytan kan bära snö (uppåtvänd gren)
    const matM = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { map: { value: srcTex } }, vertexShader: VS,
      fragmentShader: NOISE_GLSL + `uniform sampler2D map; varying vec2 vUv2; varying vec2 vSn; void main(){ ${AFIX}
        float hs = 0.37, nz = vn(vUv2 * vec2(9.0, 5.0) + hs * 41.0) * 0.62 + vn(vUv2 * vec2(26.0, 14.0) + hs * 17.0) * 0.38;
        float up = max(gl_FrontFacing ? 1.0 : 0.12, vSn.y), cov = texture2D(map, vUv2, 2.5).a;
        gl_FragColor = vec4(nz, up * vSn.x * step(0.06, cov), 0.0, 1.0); }` });
    const scn = new THREE.Scene(), mesh = new THREE.Mesh(srcGeo, matA); scn.add(mesh);
    const cam = new THREE.OrthographicCamera(L, Rr, T, B, -5, 5), el = 0.14; cam.position.set(0, Math.sin(el) * 3, Math.cos(el) * 3); cam.lookAt(0, 0, 0);
    const prevRT = renderer.getRenderTarget(), prevC = renderer.getClearColor(new THREE.Color()), prevA = renderer.getClearAlpha();
    for (const [rt, m, cc] of [[rtA, matA, 0x16261b], [rtM, matM, 0x000000]]) {
      mesh.material = m; renderer.setRenderTarget(rt); renderer.setClearColor(cc, 0); rt.scissorTest = false; rt.viewport.set(0, 0, VW * NV, VH); renderer.setRenderTarget(rt); renderer.clear();
      for (let v = 0; v < NV; v++) { mesh.rotation.y = -v * Math.PI / NV; rt.viewport.set(v * VW, 0, VW, VH); rt.scissor.set(v * VW, 0, VW, VH); rt.scissorTest = true; renderer.setRenderTarget(rt); renderer.render(scn, cam); }
      rt.scissorTest = false;
    }
    renderer.setRenderTarget(prevRT); renderer.setClearColor(prevC, prevA);
    // tre korsade plan, 60° mellan dem; varje plan visar bilden tagen från sitt eget håll
    const P = [], N = [], UV = [], TA = [], LO = [], IX = [];
    for (let v = 0; v < NV; v++) {
      const th = v * Math.PI / NV, nx = Math.sin(th), nz = Math.cos(th), tx = Math.cos(th), tz = -Math.sin(th), b = P.length / 3;
      for (const [s, y] of [[-1, B], [1, B], [-1, T], [1, T]]) {
        const w = s < 0 ? L : Rr; P.push(tx * w, y, tz * w); N.push(nx, 0, nz); TA.push(tx, 0, tz); LO.push(s, (y - B) / (T - B));
        UV.push((v + (s + 1) / 2) / NV, (y - B) / (T - B));
      }
      IX.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2));
    geo.setAttribute('aTan', new THREE.Float32BufferAttribute(TA, 3)); geo.setAttribute('aLoc', new THREE.Float32BufferAttribute(LO, 2)); geo.setIndex(IX);
    return { geo, albedo: rtA.texture, mask: rtM.texture, W: VW * NV, H: VH };
  };
  const IMP = bakeImp(spruceDetailGeo(), branchTex, 512, 256);
  const mkImpMat = (IMP, key) => lit(new THREE.MeshStandardMaterial({ map: IMP.albedo, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.92, metalness: 0 }), key, 0.55, sh => {
    sh.uniforms.uDet = uDet; sh.uniforms.uFresh = uFresh; sh.uniforms.impM = { value: IMP.mask }; sway(sh);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aTan; attribute vec2 aLoc; varying vec3 vTanV; varying vec2 vLoc; varying vec3 vTree; uniform vec3 uDet;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = aLoc;\n#ifdef USE_INSTANCING\nvTree = (instanceMatrix*vec4(0.,0.,0.,1.)).xyz; vTanV = normalize((modelViewMatrix * instanceMatrix * vec4(aTan, 0.0)).xyz);\n#else\nvTree = vec3(0.); vTanV = normalize((modelViewMatrix * vec4(aTan, 0.0)).xyz);\n#endif\n' + lodCut(false));
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vTanV; varying vec2 vLoc; varying vec3 vTree; uniform float uFresh; uniform sampler2D impM;')
      .replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 tq = vMapUv * vec2(${IMP.W}.0, ${IMP.H}.0); vec2 ddx = dFdx(tq), ddy = dFdy(tq); diffuseColor.a *= 1.0 + max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy)))) * 0.35; }
        float hsI = h21(floor(vTree.xz * 0.53)), snI = 0.0;
        { vec4 mk = texture2D(impM, vMapUv); float amt = clamp(0.22 + 0.6 * smoothstep(470., 840., vTree.y) + 0.3 * (hsI - 0.5) + uFresh, 0.0, 0.94);
          snI = mk.g * smoothstep(1.0 - amt, 1.08 - amt, mk.r);
          diffuseColor.rgb = mix(diffuseColor.rgb * (0.85 + 0.3 * hsI), vec3(0.86, 0.9, 0.96), snI); }`)
      // ljus som på en rund krona: planet får en normal som buktar utåt och uppåt (grenarna lutar uppåt som på detaljgranen)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        { float u = clamp(vLoc.x, -1.0, 1.0); vec3 upV = normalize((viewMatrix * vec4(0.0, 1.0, 0.0, 0.0)).xyz);
          normal = normalize(normal * sqrt(max(0.0, 1.0 - u * u)) * 0.62 + normalize(vTanV) * u * 0.62 + upV * (0.78 + snI * 0.6)); }`);
  });
  const spruceNMat = mkImpMat(IMP, 'spruceImp');
  // ---------- tall: rak stam som blir rödorange upptill, kronan samlad högt upp i rundade barrtofsar ----------
  const pineTex = (() => {
    const W = 256, H = 256, c = document.createElement('canvas'); c.width = W; c.height = H; const g = c.getContext('2d'), r = rng(31);
    g.fillStyle = '#4d433d'; g.fillRect(0, H - 14, 14, 14);   // hörn: stam nedtill (grå skorpbark)
    g.fillStyle = '#80553b'; g.fillRect(W - 14, H - 14, 14, 14); // hörn: stam upptill (rödorange spegelbark)
    g.lineCap = 'round';
    const NC = ['#1e3320', '#25402a', '#2c4a2f', '#1a2c1c', '#335438'];
    for (let t = 0; t < 7; t++) { const cx = 40 + r() * 176, cy = 40 + r() * 150, R = 26 + r() * 22;
      g.strokeStyle = '#3a2a1e'; g.lineWidth = 3; g.beginPath(); g.moveTo(cx, cy + R * 0.2); g.lineTo(cx + (r() - 0.5) * 20, H - 18); g.stroke();
      for (let k = 0; k < 230; k++) { const a = r() * Math.PI * 2, l = R * (0.45 + r() * 0.55), x0 = cx + (r() - 0.5) * 8, y0 = cy + (r() - 0.5) * 8;
        g.strokeStyle = NC[(r() * NC.length) | 0]; g.lineWidth = 1.3 + r(); g.beginPath(); g.moveTo(x0, y0); g.lineTo(x0 + Math.cos(a) * l, y0 + Math.sin(a) * l * 0.8); g.stroke(); } }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; return t;
  })();
  function pineDetailGeo() {
    const P = [], NR = [], UV = [], SN = [], IX = [], r = rng(91);
    const vtx = (p, n, uv, sn) => { P.push(p[0], p[1], p[2]); NR.push(n[0], n[1], n[2]); UV.push(uv[0], uv[1]); SN.push(sn[0], sn[1]); return P.length / 3 - 1; };
    // stam med lätt böj; nedre delen grå bark, övre rödorange
    const seg = 6, rings = 8, base = P.length / 3, bend = t => [Math.sin(t * 2.1) * 0.012, Math.sin(t * 3.3 + 1) * 0.01];
    for (let i = 0; i <= rings; i++) { const t = i / rings, y = -0.02 + t * 0.9, rad = lerp(0.03, 0.007, t), [bx, bz] = bend(t), uvc = t < 0.45 ? [0.02, 0.02] : [0.98, 0.02];
      for (let k = 0; k <= seg; k++) { const a = k / seg * TAU; vtx([bx + Math.cos(a) * rad, y, bz + Math.sin(a) * rad], [Math.cos(a), 0, Math.sin(a)], uvc, [0, 0]); } }
    for (let i = 0; i < rings; i++) for (let k = 0; k < seg; k++) { const a = base + i * (seg + 1) + k, b = a + seg + 1; IX.push(a, b, a + 1, a + 1, b, b + 1); }
    // grenar med tofsar: korsade kort, ett liggande (bär snö) och ett stående
    const tuft = (cx, cy, cz, sz, ang) => { const dx = Math.cos(ang), dz = Math.sin(ang);
      { const a = vtx([cx - dx * sz - dz * sz * 0.7, cy + 0.01, cz - dz * sz + dx * sz * 0.7], [0, 1, 0], [0, 0.07], [1, 0]), b = vtx([cx + dx * sz - dz * sz * 0.7, cy + 0.01, cz + dz * sz + dx * sz * 0.7], [0, 1, 0], [1, 0.07], [1, 0]);
        const c2 = vtx([cx - dx * sz + dz * sz * 0.7, cy - 0.01, cz - dz * sz - dx * sz * 0.7], [0, 1, 0], [0, 1], [1, 0]), d2 = vtx([cx + dx * sz + dz * sz * 0.7, cy - 0.01, cz + dz * sz - dx * sz * 0.7], [0, 1, 0], [1, 1], [1, 0]); IX.push(a, c2, b, b, c2, d2); }
      { const n = [dz, 0.3, -dx], a = vtx([cx - dx * sz, cy - sz * 0.8, cz - dz * sz], n, [0, 1], [1, 0]), b = vtx([cx + dx * sz, cy - sz * 0.8, cz + dz * sz], n, [1, 1], [1, 0]);
        const c2 = vtx([cx - dx * sz, cy + sz * 0.8, cz - dz * sz], n, [0, 0.07], [1, 1]), d2 = vtx([cx + dx * sz, cy + sz * 0.8, cz + dz * sz], n, [1, 0.07], [1, 1]); IX.push(a, b, c2, b, d2, c2); } };
    const NB = 16;
    for (let i = 0; i < NB; i++) {
      const t = i / (NB - 1), y = lerp(0.5, 0.92, t), a = i * 2.39996 + r() * 0.5, L = lerp(0.2, 0.06, t) * (0.75 + r() * 0.5), lift = 0.25 + r() * 0.25;
      const [bx, bz] = bend((y + 0.02) / 0.9), ex = bx + Math.cos(a) * L, ez = bz + Math.sin(a) * L, ey = y + L * lift;
      { const n = [0, 1, 0], w = 0.006, px = -Math.sin(a) * w, pz = Math.cos(a) * w;   // grenen
        const i0 = vtx([bx + px, y, bz + pz], n, [0.02, 0.02], [0, 0]), i1 = vtx([bx - px, y, bz - pz], n, [0.02, 0.02], [0, 0]), i2 = vtx([ex + px, ey, ez + pz], n, [0.02, 0.02], [0, 0]), i3 = vtx([ex - px, ey, ez - pz], n, [0.02, 0.02], [0, 0]); IX.push(i0, i2, i1, i1, i2, i3); }
      const sz = lerp(0.085, 0.06, t) * (0.85 + r() * 0.3);
      tuft(ex, ey, ez, sz, a); tuft(lerp(bx, ex, 0.55), lerp(y, ey, 0.55) - 0.01, lerp(bz, ez, 0.55), sz * 0.8, a + 1.2);
    }
    tuft(bend(1)[0], 0.95, bend(1)[1], 0.07, 0.3); tuft(bend(1)[0], 0.9, bend(1)[1], 0.08, 1.9);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute(NR, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(UV, 2)); geo.setAttribute('aSnow', new THREE.Float32BufferAttribute(SN, 2)); geo.setIndex(IX);
    return geo;
  }
  const pineDMat = mkDetMat(pineTex, 256, 256, 'pineD'), PIMP = bakeImp(pineDetailGeo(), pineTex, 256, 256), pineNMat = mkImpMat(PIMP, 'pineImp');
  const crownMat = lit(new THREE.MeshStandardMaterial({ map: twigTex, alphaTest: 0.35, side: THREE.DoubleSide, vertexColors: true, roughness: 0.95, metalness: 0 }), 'crown', 0.5, sway);
  const mkInst = (g, m, n, shadow) => { const im = new THREE.InstancedMesh(g, m, n); im.count = 0; im.frustumCulled = false; im.castShadow = shadow; scene.add(im); return im; };
  const spruceD = mkInst(spruceDetailGeo(), detMat, Q.maxDet, Q.treeShadow); spruceD.customDepthMaterial = depthMat(true, { map: branchTex, alphaTest: 0.42, side: THREE.DoubleSide });
  // skuggorna ritas bara närmast åkaren (inom detaljradien), där detaljgranarna står; mellannivåns granar behöver inga
  const spruceN = mkInst(IMP.geo, spruceNMat, Q.maxNear, false);
  const birchN = mkInst(birchGeo(), treeMat, Math.ceil(Q.maxNear * 0.6), Q.treeShadow), crownN = mkInst(crownGeo(), crownMat, Math.ceil(Q.maxNear * 0.6), Q.treeShadow);
  birchN.customDepthMaterial = depthMat(true); crownN.customDepthMaterial = depthMat(true, { map: twigTex, alphaTest: 0.35, side: THREE.DoubleSide });
  const spruceF = mkInst(spruceGeo(false), treeMat, Q.maxFar, false);
  const pineD = mkInst(pineDetailGeo(), pineDMat, Math.ceil(Q.maxDet / 2), Q.treeShadow); pineD.customDepthMaterial = depthMat(true, { map: pineTex, alphaTest: 0.42, side: THREE.DoubleSide });
  const pineN = mkInst(PIMP.geo, pineNMat, Math.ceil(Q.maxNear / 3), false);
  const pineFarGeo = (() => { const tr = new THREE.CylinderGeometry(0.008, 0.02, 0.7, 4); tr.translate(0, 0.35, 0); const cr = new THREE.IcosahedronGeometry(0.2, 0); cr.scale(1.25, 0.75, 1.25); cr.translate(0, 0.8, 0);
    return mergeGeos([paintGeo(tr, (x, y) => y > 0.3 ? [0.38, 0.17, 0.08] : [0.12, 0.09, 0.07]), paintGeo(cr, (x, y) => y > 0.86 ? [0.5, 0.53, 0.56] : [0.03, 0.06, 0.035])]); })();
  const pineF = mkInst(pineFarGeo, treeMat, Math.ceil(Q.maxFar / 4), false);
  const birchFarGeo = new THREE.IcosahedronGeometry(0.27, 0); birchFarGeo.scale(1, 1.15, 1); birchFarGeo.translate(0, 0.55, 0);
  const birchF = mkInst(paintGeo(birchFarGeo, () => [0.4, 0.37, 0.37]), treeMat, Math.ceil(Q.maxFar * 0.6), false);
  const CH = 200, chunkCache = new Map();
  function chunkTrees(ci, cj) {
    const key = ci + ',' + cj; if (chunkCache.has(key)) return chunkCache.get(key);
    const r = rng(ci * 7919 + cj * 104729 + 17), out = [], cell = 4;
    for (let z = cj * CH; z < (cj + 1) * CH; z += cell) for (let x = ci * CH; x < (ci + 1) * CH; x += cell) {
      const tx = x + r() * cell, tz = z + r() * cell, rr = r(), a = r(), b = r(), c = r(), d = r();
      if (tx < 5 || tz < 5 || tx > WX - 5 || tz > WZ - 5) continue;
      let f = forestAt(tx, tz); if (f < 0.04) continue;
      f *= clamp(1 - pisteAt(tx, tz) * 2.2, 0, 1) * clamp(1 - liftAt(tx, tz) * 2, 0, 1) * clamp(1 - roadAt(tx, tz) * 2.5, 0, 1) * clamp(1 - builtAt(tx, tz) * 2.5, 0, 1);
      if (f < 0.02) continue;
      // höjden kommer ur trädhöjdskartan (krontopp per 10 m-ruta); låga bestånd nära trädgränsen är mest fjällbjörk
      const h = hLin(tx, tz), th = tradAt(tx, tz), birch = c < clamp((h - 520) / 230, 0, 1) * 0.85 + 0.08 + (th > 0 && th < 7 ? 0.25 : 0);
      // tall på lägre höjd, glesare uppåt (artfördelningen är uppskattad; trädhöjdskartan skiljer inte arter åt)
      const pine = !birch && hash2(tx * 7 | 0, tz * 11 | 0) < 0.3 * (1 - clamp((h - 460) / 230, 0, 1));
      let sz = th >= 2 ? (birch ? Math.min(th, 11) * (0.62 + a * 0.45) : th * (0.72 + a * 0.36)) : birch ? 3.6 + a * 3.8 * clamp((900 - h) / 260, 0.45, 1) : (8 + a * 12) * clamp((880 - h) / 300, 0.35, 1);
      // täthet: så många träd att kronorna täcker ungefär den andel skog som kartan visar (stora träd står glesare);
      // därtill unga granar och björkar under de stora
      const wf = birch ? 0.85 + d * 0.35 : pine ? 0.9 + d * 0.35 : (0.82 + d * 0.3) * lerp(1, 0.72, clamp((h - 560) / 260, 0, 1));
      const crownR = sz * (birch ? 0.36 : pine ? 0.22 : 0.27) * wf, pDom = Math.min(0.92, f * cell * cell * 1.5 / Math.max(5, Math.PI * crownR * crownR));
      if (rr < pDom) { /* stort träd */ }
      else if (rr < pDom + f * 0.35 * (1 - pDom)) sz = Math.max(1.1, sz * (0.18 + a * 0.32));
      else continue;
      out.push(tx, h - 0.4, tz, sz, b * TAU, birch ? 1 : pine ? 2 : 0, hash2(tx * 13 | 0, tz * 7 | 0) < 0.18 && sz > 3 ? 1 : 0, wf);
    }
    const arr = new Float32Array(out); chunkCache.set(key, arr); return arr;
  }
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  const treeAt = new THREE.Vector2(1e9, 1e9), detCand = [], DET_MARGIN = 115; let detLimit = Q.detR;
  function updateTrees(x, z, force) {
    if (!force && Math.hypot(x - treeAt.x, z - treeAt.y) < 80) return; treeAt.set(x, z);
    const R = Q.farR, ci0 = Math.floor((x - R) / CH), ci1 = Math.floor((x + R) / CH), cj0 = Math.floor((z - R) / CH), cj1 = Math.floor((z + R) / CH);
    let ns = 0, nb = 0, fs = 0, fb = 0, np = 0, fp = 0; const nr2 = Q.nearR * Q.nearR, fr2 = R * R, dm = Q.detR + DET_MARGIN, dm2 = dm * dm; detCand.length = 0;
    const mS = spruceN.instanceMatrix.count, mB = birchN.instanceMatrix.count, mSF = spruceF.instanceMatrix.count, mBF = birchF.instanceMatrix.count, mP = pineN.instanceMatrix.count, mPF = pineF.instanceMatrix.count;
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      if (ci < 0 || cj < 0 || ci * CH > WX || cj * CH > WZ) continue;
      const a = chunkTrees(ci, cj);
      for (let k = 0; k < a.length; k += 8) {
        const dx = a[k] - x, dz = a[k + 2] - z, d2 = dx * dx + dz * dz; if (d2 > fr2) continue;
        const near = d2 < nr2; if (!near && !a[k + 6]) continue;
        const sc = near ? a[k + 3] : a[k + 3] * 1.08, wf = a[k + 7];
        _q.setFromAxisAngle(_up, a[k + 4]); _s.set(sc * wf, sc * (0.92 + (a[k + 4] % 1) * 0.2), sc * wf); _p.set(a[k], a[k + 1], a[k + 2]); _m4.compose(_p, _q, _s);
        if (a[k + 5] === 1) { if (near) { if (nb < mB) { birchN.setMatrixAt(nb, _m4); crownN.setMatrixAt(nb++, _m4); } } else if (fb < mBF) birchF.setMatrixAt(fb++, _m4); }
        else if (a[k + 5] === 2) { if (near) { if (np < mP) pineN.setMatrixAt(np++, _m4); if (d2 < dm2) detCand.push(d2, k, a); } else if (fp < mPF) pineF.setMatrixAt(fp++, _m4); }
        else if (near) { if (ns < mS) spruceN.setMatrixAt(ns++, _m4); if (d2 < dm2) detCand.push(d2, k, a); } else if (fs < mSF) spruceF.setMatrixAt(fs++, _m4);
      }
    }
    // detaljgranar: de närmaste först; räcker inte platserna krymper gränsen så att inga hål uppstår
    const order = []; for (let i = 0; i < detCand.length; i += 3) order.push(i); order.sort((p, q) => detCand[p] - detCand[q]);
    const cS = spruceD.instanceMatrix.count, cP = pineD.instanceMatrix.count; let nd = 0, ndp = 0, cut = -1;
    for (let i = 0; i < order.length; i++) { const k = detCand[order[i] + 1], a = detCand[order[i] + 2], isP = a[k + 5] === 2;
      if (isP ? ndp >= cP : nd >= cS) { cut = i; break; }
      const sc = a[k + 3], wf = a[k + 7]; _q.setFromAxisAngle(_up, a[k + 4]); _s.set(sc * wf, sc * (0.92 + (a[k + 4] % 1) * 0.2), sc * wf); _p.set(a[k], a[k + 1], a[k + 2]);
      if (isP) pineD.setMatrixAt(ndp++, _m4.compose(_p, _q, _s)); else spruceD.setMatrixAt(nd++, _m4.compose(_p, _q, _s)); }
    detLimit = cut >= 0 ? Math.max(0, Math.sqrt(detCand[order[Math.max(0, cut - 1)]]) - DET_MARGIN) : Q.detR;
    spruceD.count = nd; pineD.count = ndp; spruceN.count = ns; pineN.count = np; birchN.count = crownN.count = nb; spruceF.count = fs; birchF.count = fb; pineF.count = fp;
    [spruceD, pineD, spruceN, pineN, birchN, crownN, spruceF, birchF, pineF].forEach(m => m.instanceMatrix.needsUpdate = true);
  }
  function treeHit(x, z, y) {
    const ci = Math.floor(x / CH), cj = Math.floor(z / CH);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const a = chunkCache.get(i + ',' + j); if (!a) continue;
      for (let k = 0; k < a.length; k += 8) { const dx = a[k] - x, dz = a[k + 2] - z, rr = (a[k + 5] === 1 ? 0.35 : a[k + 5] === 2 ? 0.45 : 0.8) * Math.min(1, a[k + 3] / 6); if (dx * dx + dz * dz < rr * rr && y < a[k + 1] + a[k + 3] * 0.85) return true; }
    }
    return false;
  }

  mark('träd');
  // ================= hus (fotavtryck från OSM / Overture) =================
  const BC = 50, BGW = Math.ceil(WX / BC) + 1, bgrid = new Map(), bodies = [], chimTops = [];
  const addBody = (b) => { const r = Math.hypot(b.hw, b.hd); for (let j = Math.floor((b.z - r) / BC); j <= Math.floor((b.z + r) / BC); j++) for (let i = Math.floor((b.x - r) / BC); i <= Math.floor((b.x + r) / BC); i++) { const k = j * BGW + i; if (!bgrid.has(k)) bgrid.set(k, []); bgrid.get(k).push(b); } bodies.push(b); };
  {
    const B = data.buildings, n = B.length;
    const wallG = new THREE.BoxGeometry(1, 1, 1); wallG.translate(0, 0.5, 0);
    const info = new Float32Array(n * 3);
    const wallMat = lit(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), 'wall', 0.7, sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aInfo; varying vec3 vLoc; varying vec3 vScl; varying vec3 vNl; varying vec3 vInfo;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vNl = normal; vInfo = aInfo; vScl = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vScl; varying vec3 vNl; varying vec3 vInfo;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float glassF = 0.0, litW = 0.0, lampW = 0.0;
        { bool side = abs(vNl.x) > 0.5; bool topF = abs(vNl.y) > 0.5;
          float u = side ? vLoc.z * vScl.z : vLoc.x * vScl.x; float halfL = side ? 0.5*vScl.z : 0.5*vScl.x;
          float vv = vLoc.y * vScl.y; float kind = vInfo.x, v0 = vInfo.y, seed = vInfo.z, g0 = v0 + 0.45, sI = floor(seed*97.0 + 0.5);
          // fasad: 0 = stående panel med lockläkt, 1 = liggande timmer, 2 = puts nedtill och trä upptill (större hus)
          float style = kind > 1.5 ? 2.0 : (kind > 0.5 && fract(seed*7.31) < 0.5 ? 1.0 : 0.0);
          float stoneTop = g0 + (kind > 0.5 && fract(seed*3.7) < 0.35 ? 2.9 : 0.4);
          if (!topF) {
            vec3 base = diffuseColor.rgb;
            float grain = vn(vec2(u*38.0, vv*1.3))*0.6 + vn(vec2(u*95.0, vv*3.1))*0.4;
            vec3 timber = mix(vec3(0.20,0.11,0.06), vec3(0.42,0.26,0.13), fract(seed*13.7)) * (0.85 + 0.25*grain);
            if (style < 0.5) { float bx = fract(u/0.2); base *= (0.88 + 0.14*grain) * (0.78 + 0.22*smoothstep(0.0, 0.07, bx)*smoothstep(1.0, 0.84, bx)); }
            else if (style < 1.5) { float ly = fract(vv/0.24); base = timber * (0.55 + 0.45*sin(3.14159*ly)); }
            else { if (vv > g0 + 2.9 && fract(seed*5.3) < 0.6) { float bx = fract(u/0.2); base = timber * (0.8 + 0.2*smoothstep(0.0, 0.08, bx)*smoothstep(1.0, 0.86, bx)); }
                   else base *= 0.95 + 0.06*vn(vec2(u, vv)*4.0) - 0.04*vn(vec2(u*0.8, vv*0.15)); }
            // hörnbrädor
            if (style < 1.5 && halfL - abs(u) < 0.15) base = dot(base, vec3(0.3,0.59,0.11)) < 0.32 ? vec3(0.8,0.78,0.73) : vec3(0.16,0.1,0.06);
            // stensockel: oregelbundna stenar i skift, mörka fogar
            if (vv < stoneTop) { float row = floor(vv/0.3), off = h21(vec2(row, 3.1)), bw = 0.42 + 0.35*h21(vec2(row, 7.7)), bxs = (u + off)/bw, bi = floor(bxs), fxs = fract(bxs), fys = fract(vv/0.3);
              float mort = smoothstep(0.0, 0.07, fxs)*smoothstep(1.0, 0.93, fxs)*smoothstep(0.0, 0.12, fys)*smoothstep(1.0, 0.88, fys);
              vec3 st = mix(vec3(0.30,0.29,0.27), vec3(0.55,0.51,0.46), h21(vec2(bi, row))) * (0.8 + 0.2*vn(vec2(u, vv)*7.0));
              base = mix(vec3(0.17,0.16,0.15), st, mort); }
            // väder, skugga under takfoten och mot marken
            base *= 0.93 + 0.1*vn(vec2(u*0.4, vv*0.25));
            base *= mix(0.62, 1.0, 1.0 - smoothstep(vScl.y - 1.1, vScl.y - 0.05, vv));
            base *= mix(0.78, 1.0, smoothstep(v0, v0 + 0.7, vv));
            diffuseColor.rgb = base;
            float fv = vv - g0, fl = floor(fv/2.9), fy = fv - fl*2.9;
            float cw = kind > 1.5 ? 3.1 : 2.6, ci = floor(u/cw + 0.5), fx = u - ci*cw, hw = kind > 1.5 ? 0.72 : 0.55;
            vec3 frameC = style > 0.5 && fract(seed*9.1) < 0.6 ? vec3(0.13,0.08,0.05) : vec3(0.86,0.86,0.83);
            bool front = !side && vNl.z > 0.0;
            float doorI = floor((fract(seed*4.3) - 0.5) * max(0.0, halfL*2.0/cw - 2.0) + 0.5);
            bool door = front && fl < 0.5 && ci == doorI && kind < 1.5;
            bool inside = fv > 0. && vv < vScl.y - 0.3 && abs(u) < halfL - 0.7 && (door || h21(vec2(ci + sI, fl*3.1 + 0.5)) > (kind < 0.5 ? 0.22 : 0.06));
            if (inside && door) {
              if (abs(fx) < 0.55 && fy < 2.2) { diffuseColor.rgb = abs(fx) < 0.47 && fy < 2.12 ? timber * (0.7 + 0.3*step(0.08, abs(fract(fy/0.55) - 0.5))) * 0.8 : frameC; }
              if (length(vec2(fx - 0.75, fy - 1.95)) < 0.07) lampW = 1.0;
            } else if (inside && abs(fx) < hw + 0.2 && fy > 0.6 && fy < 2.32) {
              if (fy < 0.8 && abs(fx) < hw + 0.18) diffuseColor.rgb = fy < 0.68 ? diffuseColor.rgb * 0.62 : frameC * 0.95;      // fönsterbleck och skugga under
              else if (abs(fx) < hw + 0.09 && fy > 0.8) {
                diffuseColor.rgb = frameC;
                if (abs(fx) < hw && fy > 0.88 && fy < 2.24) {
                  diffuseColor.rgb = vec3(0.022,0.028,0.04); glassF = 1.0;
                  litW = step(0.8 - nightF*0.42, h21(vec2(ci*1.37 + sI*0.61 + 0.5, fl*2.11 + sI*0.29 + 0.5))) * (0.75 + 0.25*h21(vec2(ci, fl + sI)));
                  if (abs(fx) < 0.03 || abs(fy - 1.6) < 0.025 || (kind < 1.5 && abs(abs(fx) - hw*0.5) < 0.02)) { diffuseColor.rgb = frameC; glassF = 0.0; }
                  else if (fy > 2.14) diffuseColor.rgb *= 0.5;
                }
              } else if (style > 0.5 && kind < 1.5 && fract(seed*2.9) < 0.5 && abs(fx) < hw + 0.2 && fy > 0.88 && fy < 2.24) diffuseColor.rgb = mix(vec3(0.12,0.2,0.13), vec3(0.42,0.12,0.08), step(0.5, fract(seed*6.1))) * (0.8 + 0.2*step(0.5, fract(fy/0.09)));
            }
          }
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, glassF);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += mix(vec3(1.0,0.5,0.18), vec3(1.0,0.66,0.34), vInfo.z) * litW * glassF * (0.6 + nightF*2.8) + vec3(1.0,0.78,0.5) * lampW * (0.3 + nightF*7.0);');
    });
    const walls = new THREE.InstancedMesh(wallG, wallMat, n);
    const roofG = (() => {
      const P = [], C = [], tri = (a, b, c, col) => { P.push(...a, ...b, ...c); C.push(...col, ...col, ...col); };
      const sn = [0.92, 0.95, 1.0], dk = [0.07, 0.05, 0.04], t = 0.14, d = v => [v[0], v[1] - t, v[2]], m = v => [v[0], v[1] - t * 0.55, v[2]];
      for (const s of [-1, 1]) {
        const e0 = [-0.5, 0, 0.5 * s], e1 = [0.5, 0, 0.5 * s], r0 = [-0.5, 1, 0], r1 = [0.5, 1, 0];
        tri(e0, e1, r1, sn); tri(e0, r1, r0, sn);
        tri(d(e0), d(r1), d(e1), dk); tri(d(e0), d(r0), d(r1), dk);
        tri(e0, m(e0), m(e1), sn); tri(e0, m(e1), e1, sn); tri(m(e0), d(e0), d(e1), dk); tri(m(e0), d(e1), m(e1), dk);
        for (const xx of [-0.5, 0.5]) { const a = [xx, 0, 0.5 * s], b = [xx, 1, 0]; tri(a, b, m(b), sn); tri(a, m(b), m(a), sn); tri(m(a), m(b), d(b), dk); tri(m(a), d(b), d(a), dk); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
    })();
    const gableG = (() => { const P = [-0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0]; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g; })();
    // snön på taken: ojämn, vindformad och lite blåare i skugga; gavlarna får brädpanel och skugga under takfoten
    const roofs = new THREE.InstancedMesh(roofG, lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75, side: THREE.DoubleSide }), 'roof', 0.6, sh => {
      sh.fragmentShader = sh.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        float snR = step(0.5, vColor.r); diffuseColor.rgb *= mix(1.0, 0.9 + 0.1*vn(vWb.xz*0.9) + 0.04*vn(vWb.xz*7.0), snR);`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 q = vWb.xz*1.3; float a = vn(q), bx = vn(q + vec2(0.05, 0.)), bz = vn(q + vec2(0., 0.05)); normal = normalize(normal + (viewMatrix*vec4((a-bx)*2.4, 0., (a-bz)*2.4, 0.)).xyz * step(0.5, vColor.r)); }`); }), n);
    const gables = new THREE.InstancedMesh(gableG, lit(new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), 'gable', 0.6, sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vScl;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vScl = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vScl;').replace('#include <color_fragment>', `#include <color_fragment>
        { float u = vLoc.z*vScl.z, vv = vLoc.y*vScl.y, bx = fract(u/0.2); diffuseColor.rgb *= (0.88 + 0.12*vn(vec2(u*38.0, vv*1.3))) * (0.78 + 0.22*smoothstep(0.0, 0.07, bx)*smoothstep(1.0, 0.84, bx)) * mix(0.6, 1.0, smoothstep(0.0, 0.8, vv)); }`); }), n);
    const chimG = new THREE.BoxGeometry(0.7, 1.8, 0.7); chimG.translate(0, 0.9, 0);
    const chims = new THREE.InstancedMesh(chimG, lit(new THREE.MeshStandardMaterial({ color: 0x3a3532, roughness: 0.9 }), 'chim', 0.6), n);
    const PAL = [['#4b3424', '#8a2b1f', '#2c2a28', '#5b6b78', '#8a6a48', '#e8e4da', '#8a2b1f'], ['#c8a04a', '#e6e2d6', '#8a2b1f', '#5a3d2b', '#b9b5ad', '#d6cfc0'], ['#ebe7de', '#d8cbb0', '#c9c6c0', '#4b3424', '#e9e3d3']];
    const col = new THREE.Color(); let nc = 0; const balc = [];
    B.forEach(([x, z, w, d, fl, kind, ang, seed], k) => {
      const ca = Math.cos(ang), sa = Math.sin(ang); let gmin = 1e9, gmax = -1e9;
      for (const [a, b] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5], [0, 0]]) { const lx = a * w, lz = b * d, h = hLin(x + lx * ca + lz * sa, z - lx * sa + lz * ca); gmin = Math.min(gmin, h); gmax = Math.max(gmax, h); }
      const yb = gmin - 0.6, v0 = gmax - yb, wallH = v0 + 0.45 + fl * 2.9 + 0.3, roofH = Math.min(d * (kind === 0 ? 0.42 : kind === 1 ? 0.32 : 0.22), 7);
      _q.setFromAxisAngle(_up, ang);
      walls.setMatrixAt(k, _m4.compose(_p.set(x, yb, z), _q, _s.set(w, wallH, d)));
      const pal = PAL[kind]; col.set(pal[seed % pal.length]); walls.setColorAt(k, col); gables.setColorAt(k, col);
      info.set([kind, v0, (seed % 97) / 97], k * 3);
      gables.setMatrixAt(k, _m4.compose(_p.set(x, yb + wallH, z), _q, _s.set(w, roofH, d)));
      roofs.setMatrixAt(k, _m4.compose(_p.set(x, yb + wallH - 0.05, z), _q, _s.set(w + 0.9, roofH + 0.12, d + 1.1)));
      if (kind < 2 && seed % 3 !== 0) { const off = ((seed % 7) / 7 - 0.5) * w * 0.6; chims.setMatrixAt(nc++, _m4.compose(_p.set(x + off * ca, yb + wallH + roofH * 0.55, z - off * sa), _q, _s.set(1, 1, 1)));
        if (seed % 5 < 3) chimTops.push(x + off * ca, yb + wallH + roofH * 0.55 + 1.85, z - off * sa, (seed % 11) / 11); }
      // balkonger på långsidorna från andra våningen (lägen och antal uppskattade)
      if (kind > 0 && fl >= 2 && seed % 10 < 7 && w > 6) {
        const nb = Math.max(1, Math.floor(w * 0.8 / 5)), L = Math.min(4.2, w * 0.8 / nb - 0.6);
        for (let f = 1; f < fl; f++) for (const sd of seed % 2 ? [1] : [1, -1]) for (let b = 0; b < nb; b++) {
          const lx = (b - (nb - 1) / 2) * (w * 0.8 / nb), lz = sd * d / 2, y = yb + v0 + 0.45 + f * 2.9 - 0.12;
          balc.push(x + lx * ca + lz * sa, y, z - lx * sa + lz * ca, ang + (sd < 0 ? Math.PI : 0), L, (seed % 13) / 13);
        }
      }
      addBody({ x, z, hw: w / 2 + 0.25, hd: d / 2 + 0.25, ca, sa, top: yb + wallH + roofH * 0.6, kind: 'hus' });
    });
    chims.count = nc;
    {
      // balkong: platta, räcke av stående ribbor (glipor bortskurna i shadern) och snö på plattan
      const P = [], N = [], add = (a, b, c, dd, nrm) => { P.push(...a, ...b, ...c, ...a, ...c, ...dd); for (let i = 0; i < 6; i++) N.push(...nrm); };
      const T = 0.16, H = 1.1, D = 1.4;
      add([-0.5, T, 0], [-0.5, T, D], [0.5, T, D], [0.5, T, 0], [0, 1, 0]); add([-0.5, 0, D], [-0.5, 0, 0], [0.5, 0, 0], [0.5, 0, D], [0, -1, 0]);
      add([-0.5, 0, D], [0.5, 0, D], [0.5, T, D], [-0.5, T, D], [0, 0, 1]);
      add([-0.5, T, D], [0.5, T, D], [0.5, H, D], [-0.5, H, D], [0, 0, 1]);
      for (const sx of [-0.5, 0.5]) add([sx, T, 0], [sx, T, D], [sx, H, D], [sx, H, 0], [Math.sign(sx), 0, 0]);
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
      const bm = lit(new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), 'balcony', 0.6, sh => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vNl; varying float vLen;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vNl = normal; vLen = length(instanceMatrix[0].xyz);');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vNl; varying float vLen;').replace('#include <color_fragment>', `#include <color_fragment>
          { float u = abs(vNl.x) > 0.5 ? vLoc.z : vLoc.x * vLen, y = vLoc.y;
            if (y > 0.17 && y < 1.03 && abs(vNl.y) < 0.5) { float sl = fract(u / 0.13); if (sl > 0.62) discard; diffuseColor.rgb *= 0.85 + 0.15*smoothstep(0.0, 0.3, sl); }
            diffuseColor.rgb *= 0.85 + 0.2*vn(vec2(u*30.0, y*2.0));
            if (vNl.y > 0.5) diffuseColor.rgb = vec3(0.9, 0.92, 0.97) * (0.92 + 0.08*vn(vec2(u, vLoc.z)*5.0)); }`); });
      const bal = new THREE.InstancedMesh(g, bm, Math.max(1, balc.length / 6));
      for (let i = 0; i < balc.length; i += 6) { _q.setFromAxisAngle(_up, balc[i + 3]); bal.setMatrixAt(i / 6, _m4.compose(_p.set(balc[i], balc[i + 1], balc[i + 2]), _q, _s.set(balc[i + 4], 1, 1)));
        bal.setColorAt(i / 6, col.setRGB(...(balc[i + 5] < 0.5 ? [0.26, 0.15, 0.08] : [0.4, 0.26, 0.14]))); }
      bal.count = balc.length / 6; bal.castShadow = bal.receiveShadow = true; scene.add(bal);
    }
    walls.geometry.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 3));
    [walls, roofs, gables, chims].forEach(m => { m.castShadow = true; m.receiveShadow = true; scene.add(m); });
  }
  // kollision med hus, stationer och stolpar: returnerar kroppen man står i
  function bodyHit(x, z, y) {
    const a = bgrid.get(Math.floor(z / BC) * BGW + Math.floor(x / BC)); if (!a) return null;
    for (const b of a) { const dx = x - b.x, dz = z - b.z, lx = dx * b.ca - dz * b.sa, lz = dx * b.sa + dz * b.ca; if (Math.abs(lx) < b.hw && Math.abs(lz) < b.hd && y < b.top) return b; }
    return null;
  }

  mark('hus');
  // ================= skyltar, pistmarkering, platser =================
  function textSprite(text, bg, w = 512, fg = '#fff', h = 2.6) {
    const c = document.createElement('canvas'); c.width = w; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, 128); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, 112, w, 16);
    g.font = '700 70px "Barlow Condensed", "Arial Narrow", sans-serif'; g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle';
    let fs = 70; while (g.measureText(text).width > w - 24 && fs > 34) { fs -= 4; g.font = '700 ' + fs + 'px "Barlow Condensed", "Arial Narrow", sans-serif'; }
    g.fillText(text, w / 2, 58);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, fog: true })); s.scale.set(w / 128 * h, h, 1); return s;
  }
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.6, metalness: 0.4 });
  const postGeo = new THREE.CylinderGeometry(0.08, 0.08, 3);
  function signAt(x, z, text, bg, h = 2.6, w = 512) { const s = textSprite(text, bg, w, '#fff', h); const y = hLin(x, z); s.position.set(x, y + 1.6 + h, z); scene.add(s); const p = new THREE.Mesh(postGeo, postMat); p.position.set(x, y + 1.5, z); scene.add(p); return s; }
  {
    const poles = [];
    RUNS.forEach(r => {
      if (r.groomed) {
        for (let k = 3; k < r.pts.length - 3; k += 5) {
          const [x0, z0] = r.pts[k - 1], [x1, z1] = r.pts[k + 1], dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, [x, z] = r.pts[k];
          for (const s of [-1, 1]) { const w = (s > 0 ? r.eA[k] : r.eB[k]) - 2.5, a = x - dz / l * w * s, b = z + dx / l * w * s; if (pisteAt(a, b) > 0.3) poles.push([a, hLin(a, b), b, r.color]); }
        } }
      const [sx, sz] = r.pts[0], [nx2, nz2] = r.pts[Math.min(3, r.pts.length - 1)], ox = sx - (nz2 - sz) * 0.8, oz = sz + (nx2 - sx) * 0.8;
      r.sign = signAt(ox, oz, (r.ref && /^\d+$/.test(r.ref) ? r.ref + ' ' : '') + r.name, COLORS[r.color], 1.9);
    });
    const pgm = new THREE.CylinderGeometry(0.035, 0.035, 1.8, 5); pgm.translate(0, 0.9, 0);
    const pm = new THREE.InstancedMesh(pgm, new THREE.MeshLambertMaterial(), poles.length), c = new THREE.Color();
    poles.forEach((p, k) => { pm.setMatrixAt(k, _m4.makeTranslation(p[0], p[1], p[2])); pm.setColorAt(k, c.set(COLORS[p[3]] === '#141414' ? '#1d1d1d' : COLORS[p[3]])); });
    scene.add(pm);
    // restauranger och stugor ute i backen, toppar
    const places = data.pois.filter(p => p.k === 'place');
    data.pois.forEach(p => {
      if (p.k === 'eat') { const nearV = places.some(q => Math.hypot(q.x - p.x, q.z - p.z) < 650 && p.h - q.h < 120); if (!nearV) signAt(p.x + 6, p.z + 6, p.n, '#4a2a17', 2.0); }
      if (p.k === 'peak') { const y = hLin(p.x, p.z); const s = textSprite(p.n + ' ' + (p.ele || p.h) + ' m', '#0b1f3a', 640, '#fff', 3.2); s.position.set(p.x, y + 7, p.z); scene.add(s);
        const cairn = new THREE.Mesh(new THREE.ConeGeometry(1.3, 2.2, 7), new THREE.MeshStandardMaterial({ color: 0x4a4744, roughness: 1 })); cairn.position.set(p.x, y + 0.9, p.z); cairn.castShadow = true; scene.add(cairn); }
    });
  }

  // ================= liftar =================
  const mergeBoxes = list => mergeGeos(list.map(([w, h, d, x, y, z, c]) => paintGeo(new THREE.BoxGeometry(w, h, d).translate(x, y, z), () => c || [1, 1, 1])));
  const RED = [0.55, 0.04, 0.03], GL = [0.03, 0.05, 0.07], MET = [0.3, 0.31, 0.33], YEL = [0.75, 0.55, 0.05], DK = [0.08, 0.08, 0.09];
  const SEAT = [0.12, 0.16, 0.22];
  const chairG = occ => { const w = Math.max(1.2, (occ || 4) * 0.55); return mergeBoxes([
    [w, 0.1, 0.55, 0, 0, 0.05, SEAT], [w, 0.62, 0.08, 0, 0.34, -0.24, SEAT], [0.05, 0.28, 0.5, -w / 2, 0.16, 0.02, MET], [0.05, 0.28, 0.5, w / 2, 0.16, 0.02, MET],
    [0.08, 2.2, 0.08, 0, 1.75, -0.3, MET], [0.5, 0.18, 0.25, 0, 2.85, -0.3, DK], [w + 0.1, 0.06, 0.06, 0, 0.62, -0.3, MET],
    [w * 0.9, 0.04, 0.04, 0, 0.58, 0.5, YEL], [0.04, 0.6, 0.04, -w * 0.45, 0.28, 0.5, MET], [0.04, 0.6, 0.04, w * 0.45, 0.28, 0.5, MET], [w * 0.9, 0.04, 0.2, 0, -0.32, 0.5, MET]]); };
  const gondG = mergeBoxes([[2.0, 1.0, 2.3, 0, -0.55, 0, RED], [2.02, 0.9, 2.32, 0, 0.4, 0, GL], [2.1, 0.25, 2.4, 0, 0.95, 0, RED], [0.1, 1.5, 0.1, 0, 1.8, 0, MET]]);
  const cabinG = mergeBoxes([[3.2, 1.4, 6.2, 0, -1.6, 0, RED], [3.22, 1.5, 6.22, 0, -0.2, 0, GL], [3.3, 0.35, 6.3, 0, 0.7, 0, RED], [0.25, 3.2, 0.25, 0, 2.4, 0, MET], [2.4, 0.3, 0.3, 0, 4.0, 0, MET]]);
  const tbarG = mergeBoxes([[0.06, 3.6, 0.06, 0, -1.8, 0, MET], [1.0, 0.07, 0.07, 0, -3.6, 0, YEL], [0.2, 0.2, 0.3, 0, 0, 0, DK]]);
  const platterG = mergeBoxes([[0.05, 3.2, 0.05, 0, -1.6, 0, MET], [0.32, 0.06, 0.32, 0, -3.25, 0, YEL], [0.2, 0.2, 0.3, 0, 0, 0, DK]]);
  const funG = mergeBoxes([[2.8, 2.6, 11, 0, 1.6, 0, RED], [2.82, 1.1, 10.4, 0, 2.2, 0, GL], [2.9, 0.3, 11.2, 0, 3.0, 0, [0.85, 0.86, 0.88]], [2.4, 0.5, 10, 0, 0.25, 0, DK]]);
  const carpetG = new THREE.BoxGeometry(1, 0.2, 1); carpetG.translate(0, 0.1, 0);
  const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3 });
  const SPEC = {
    cable_car: { v: 10, h: 26, clear: 18, st: 12, off: 4.5, hang: 5.0, geo: () => cabinG, shuttle: true, house: [16, 9, 20] },
    gondola: { v: 4.5, h: 14, clear: 8, st: 9, off: 3.0, hang: 2.6, geo: () => gondG, spacing: 55, house: [12, 7, 16] },
    chair_lift: { v: 2.6, h: 10, clear: 6, st: 8, off: 2.6, hang: 2.9, spacing: 32, house: [9, 5, 12] },
    't-bar': { v: 3, h: 6.5, clear: 4.2, st: 5, off: 1.6, hang: 0, spacing: 16, geo: () => tbarG, drag: true, house: [3, 2.8, 4] },
    platter: { v: 3, h: 6, clear: 3.8, st: 4.5, off: 0, hang: 0, spacing: 14, geo: () => platterG, drag: true, house: [3, 2.6, 4] },
    drag_lift: { v: 3, h: 6, clear: 3.8, st: 4.5, off: 1.4, hang: 0, spacing: 15, geo: () => tbarG, drag: true, house: [3, 2.6, 4] },
    magic_carpet: { v: 0.9, ground: true, carpet: true },
    funicular: { v: 5, ground: true, shuttle: true, geo: () => funG }
  };
  const durSec = d => { if (!d) return 0; const p = d.split(':').map(Number); return p.length === 3 ? p[0] * 3600 + p[1] * 60 + p[2] : p.length === 2 ? p[0] * 60 + p[1] : 0; };
  const lifts = data.lifts.map(L => {
    const sp = SPEC[L.type] || SPEC.drag_lift, P = L.pts;
    // stolpar: från OSM om de finns, annars brytpunkter i linjen, och fler där spannen blir för långa
    let stops = [P[0]];
    const inner = L.pyl.length ? L.pyl : P.slice(1, -1);
    const maxSpan = sp.drag ? 85 : L.type === 'chair_lift' ? 170 : L.type === 'gondola' ? 260 : L.type === 'cable_car' ? 1400 : 1e9;
    for (const q of [...inner, P[P.length - 1]]) { const a = stops[stops.length - 1], d = Math.hypot(q[0] - a[0], q[1] - a[1]), n = Math.ceil(d / maxSpan); for (let k = 1; k < n; k++) stops.push([lerp(a[0], q[0], k / n), lerp(a[1], q[1], k / n)]); if (d > 3) stops.push(q); }
    if (sp.ground) stops = P.map(p => p);
    const tow = stops.map((q, k) => { const g = hLin(q[0], q[1]), end = k === 0 || k === stops.length - 1; return [q[0], g, q[1], sp.ground ? g : end ? g + sp.st : g + sp.h]; });
    if (!sp.ground) for (let it = 0; it < 8; it++) {
      let bad = false;
      for (let k = 0; k < tow.length - 1; k++) { const A = tow[k], B = tow[k + 1], n = Math.ceil(Math.hypot(B[0] - A[0], B[2] - A[2]) / 10);
        let need = 0; for (let s = 1; s < n; s++) { const t = s / n, x = lerp(A[0], B[0], t), z = lerp(A[2], B[2], t), y = lerp(A[3], B[3], t) - (sp.drag ? 0 : 2.5 * 4 * t * (1 - t)), g = hLin(x, z); need = Math.max(need, g + sp.clear - y); }
        if (need > 0.2) { bad = true; if (k > 0) A[3] += need; if (k + 1 < tow.length - 1) B[3] += need; if (k === 0 && tow.length === 2) { A[3] += need; B[3] += need; } } }
      if (!bad) break;
    }
    const cum = [0]; for (let k = 1; k < tow.length; k++) cum.push(cum[k - 1] + Math.hypot(tow[k][0] - tow[k - 1][0], tow[k][3] - tow[k - 1][3], tow[k][2] - tow[k - 1][2]));
    const total = cum[cum.length - 1];
    let v = sp.v; const ds = durSec(L.dur); if (ds > 30) v = total / ds; else if (L.type === 'chair_lift' && (L.detach === 'yes' || (L.occ || 0) >= 6)) v = 5;
    const at = (s, side, out) => { s = clamp(s, 0, total); let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const A = tow[k - 1], Bt = tow[k], t = (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1), dx = Bt[0] - A[0], dz = Bt[2] - A[2], l = Math.hypot(dx, dz) || 1, off = (sp.off || 0) * side;
      return out.set(lerp(A[0], Bt[0], t) - dz / l * off, lerp(A[3], Bt[3], t), lerp(A[2], Bt[2], t) + dx / l * off); };
    const dirAt = s => { s = clamp(s, 0, total); let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const A = tow[k - 1], Bt = tow[k]; return Math.atan2(Bt[0] - A[0], Bt[2] - A[2]); };
    const a = P[0], b = P[P.length - 1], y0 = Math.atan2(P[1][0] - a[0], P[1][1] - a[1]), y1 = Math.atan2(b[0] - P[P.length - 2][0], b[1] - P[P.length - 2][1]);
    const label = (L.ref ? L.ref + ' ' : '') + L.name;
    return { ...L, sp, tow, cum, total, at, dirAt, v, hang: sp.hang || 0, spacing: sp.spacing || 30, a, b, yaw0: y0, yaw1: y1, label, drag: !!sp.drag, ground: !!sp.ground, shuttle: !!sp.shuttle, high: L.hb > 1000 || L.type === 'cable_car' || L.type === 'gondola' };
  });
  const towerList = [];
  {
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x5d6670, roughness: 0.45, metalness: 0.7 });
    const tgeo = new THREE.CylinderGeometry(0.26, 0.42, 1, 8); tgeo.translate(0, 0.5, 0);
    const dgeo = new THREE.CylinderGeometry(0.14, 0.2, 1, 6); dgeo.translate(0, 0.5, 0);
    const nT = lifts.reduce((a, l) => a + (l.ground ? 0 : l.tow.length - 2), 0);
    const tm = new THREE.InstancedMesh(tgeo, towerMat, nT), dm = new THREE.InstancedMesh(dgeo, towerMat, nT), am = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.3, 0.3), towerMat, nT);
    let kt = 0, kd = 0, ka = 0;
    const cableMat = new THREE.LineBasicMaterial({ color: 0x1b1f25 });
    const stMat = lit(new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.85 }), 'st', 0.6), glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.08, metalness: 0.2 }), roofMat = new THREE.MeshStandardMaterial({ color: 0xe9eef5, roughness: 0.6 });
    const railMat = new THREE.MeshStandardMaterial({ color: 0x2a2c30, roughness: 0.5, metalness: 0.6 }), carpetMat = new THREE.MeshStandardMaterial({ color: 0x1a1c20, roughness: 0.8 });
    lifts.forEach(l => {
      if (l.ground) {
        if (l.sp.carpet) { const [x0, z0] = l.a, [x1, z1] = l.b, len = Math.hypot(x1 - x0, z1 - z0), m = new THREE.Mesh(carpetG, carpetMat); m.scale.set(1.1, 1, len); const y = (hLin(x0, z0) + hLin(x1, z1)) / 2; m.position.set((x0 + x1) / 2, y, (z0 + z1) / 2); m.rotation.y = l.yaw0; m.rotation.x = -Math.atan2(hLin(x1, z1) - hLin(x0, z0), len); scene.add(m); }
        else for (const side of [-0.7, 0.7]) { const pts = []; for (let s = 0; s <= l.total; s += 4) { const p = l.at(s, 0, new THREE.Vector3()), dy = l.dirAt(s); pts.push(new THREE.Vector3(p.x + Math.cos(dy) * side, p.y + 0.15, p.z - Math.sin(dy) * side)); } scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat)); }
        return;
      }
      l.tow.forEach((t, i) => { if (i === 0 || i === l.tow.length - 1) return;
        const yaw = l.dirAt(l.cum[i]);
        if (l.drag) { dm.setMatrixAt(kd++, _m4.compose(_p.set(t[0], t[1] - 0.5, t[2]), _q.identity(), _s.set(1, t[3] - t[1] + 0.8, 1))); towerList.push([t[0], t[2], 0.3]); }
        else { tm.setMatrixAt(kt++, _m4.compose(_p.set(t[0], t[1] - 1, t[2]), _q.identity(), _s.set(1, t[3] - t[1] + 1.4, 1))); towerList.push([t[0], t[2], 0.55]); }
        am.setMatrixAt(ka++, _m4.compose(_p.set(t[0], t[3] + 0.3, t[2]), _q.setFromAxisAngle(_up, yaw), _s.set(Math.max(1.2, l.sp.off * 2.6), 1, 1))); });
      const sides = l.drag && !l.sp.off ? [0] : [1, -1];
      for (const side of sides) { const pts = []; for (let i = 0; i < l.tow.length; i++) { const p = l.at(l.cum[i], side, new THREE.Vector3()); p.y += 0.5; pts.push(p); } scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat)); }
      [[l.tow[0], l.yaw0, 1], [l.tow[l.tow.length - 1], l.yaw1, -1]].forEach(([t, yaw, sgn]) => {
        const [hw, hh, hd] = l.sp.house, g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, hd), stMat); body.position.y = hh / 2;
        const win = new THREE.Mesh(new THREE.BoxGeometry(hw + 0.1, hh * 0.3, hd + 0.1), glassMat); win.position.y = hh * 0.65;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(hw + 2, 0.7, hd + 2), roofMat); roof.position.y = hh + 0.3;
        [body, win, roof].forEach(o => { o.castShadow = o.receiveShadow = true; g.add(o); });
        if (!l.drag) { const wheel = new THREE.Mesh(new THREE.CylinderGeometry(l.sp.off, l.sp.off, 0.4, 24), towerMat); wheel.position.set(0, l.sp.st + 0.1, hd / 2 * sgn); g.add(wheel); }
        const back = l.drag ? -hd * 0.8 : -hd * 0.45, cx = t[0] + Math.sin(yaw) * back * sgn + Math.cos(yaw) * (l.drag ? 4 : 0), cz = t[2] + Math.cos(yaw) * back * sgn - Math.sin(yaw) * (l.drag ? 4 : 0);
        g.position.set(cx, hLin(cx, cz) - 0.5, cz); g.rotation.y = yaw; scene.add(g);
        addBody({ x: cx, z: cz, hw: hw / 2, hd: hd / 2, ca: Math.cos(yaw), sa: Math.sin(yaw), top: g.position.y + hh + 1, kind: 'station' });
      });
      const b0 = l.tow[0]; const sx = b0[0] - Math.sin(l.yaw0) * 8 + Math.cos(l.yaw0) * 7, sz = b0[2] - Math.cos(l.yaw0) * 8 - Math.sin(l.yaw0) * 7;
      l.sign = signAt(sx, sz, l.label, '#0b1f3a', 2.2, 640);
    });
    tm.count = kt; dm.count = kd; am.count = ka; [tm, dm, am].forEach(m => { m.castShadow = true; scene.add(m); });
    lifts.forEach(l => {
      if (l.sp.carpet) return;
      const geo = l.sp.geo ? l.sp.geo() : chairG(l.occ);
      const n = l.shuttle ? 2 : Math.max(2, Math.floor(l.total / l.spacing) * 2);
      l.carriers = new THREE.InstancedMesh(geo, carMat, n); l.carriers.castShadow = !l.drag; l.carriers.frustumCulled = false; l.nc = n; scene.add(l.carriers);
      l.cx = (l.a[0] + l.b[0]) / 2; l.cz = (l.a[1] + l.b[1]) / 2; l.rad = Math.hypot(l.b[0] - l.a[0], l.b[1] - l.a[1]) / 2 + 200;
    });
  }
  const rideCar = { chair: new THREE.Mesh(chairG(4), carMat), gond: new THREE.Mesh(gondG, carMat) }; Object.values(rideCar).forEach(m => { m.visible = false; m.castShadow = true; scene.add(m); });
  const _v = new THREE.Vector3();
  // pendelbanor (kabinbana, bergbana): två vagnar som möts på mitten
  const shuttleS = (l, time, k) => { const per = l.total / l.v + 40, t = (time + (l.ph || 0)) % (2 * per); let s = t < per ? clamp((t - 20) / (per - 40), 0, 1) : 1 - clamp((t - per - 20) / (per - 40), 0, 1); return k ? l.total * (1 - s) : l.total * s; };
  let liftAnimT = 0;
  // varje lift har en egen klocka som bara går när liften är öppen, så stolar och passagerare står still när den stängs
  lifts.forEach(l => { l.t = 0; l.tPrev = 0; });
  function animateLifts(cx, cz, dt) {
    liftAnimT += dt; const farTick = liftAnimT > 0.25; if (farTick) liftAnimT = 0;
    for (const l of lifts) {
      if (!l.carriers) continue;
      const near = Math.hypot(cx - l.cx, cz - l.cz) < l.rad + 1500; if (!near && !farTick) continue;
      const time = l.t;
      if (l.shuttle) { for (let k = 0; k < 2; k++) { const s = shuttleS(l, time, k); l.at(s, l.ground ? 0 : (k ? -1 : 1), _v); if (!l.ground) _v.y -= l.hang; const yw = l.dirAt(s); l.carriers.setMatrixAt(k, _m4.compose(_v, _q.setFromAxisAngle(_up, yw), _s.set(1, 1, 1))); } }
      else {
        const half = l.nc / 2;
        for (let k = 0; k < l.nc; k++) { const up = k < half, s0 = (time * l.v + (k % half) * l.spacing) % l.total, s = up ? s0 : l.total - s0; l.at(s, up ? 1 : -1, _v); _v.y -= l.hang; let yw = l.dirAt(s); if (!up) yw += Math.PI; l.carriers.setMatrixAt(k, _m4.compose(_v, _q.setFromAxisAngle(_up, yw), _s.set(1, 1, 1))); }
      }
      l.carriers.instanceMatrix.needsUpdate = true;
    }
  }
  // öppettider och vind (spelets regler, inte verklig driftstatus)
  function liftStatus(l) {
    const c = sky.st.clock;
    if (c < 8.5 || c > 16.5) return { open: false, why: 'Stängd för dagen' };
    if (l.high && sky.st.p.wind > 14) return { open: false, why: 'Stängd: hård vind' };
    return { open: true, why: 'Öppen' };
  }
  const updateLiftStatus = () => lifts.forEach(l => { const s = liftStatus(l); l.open = s.open; l.why = s.why; });
  updateLiftStatus();

  mark('liftar');
  // ================= snowparkens hinder =================
  const rails = RAILDEF.map(r => {
    const [ax, az] = fromPark(r.u0, r.v), [bx, bz] = fromPark(r.u1, r.v);
    const a = new THREE.Vector3(ax, planeH(r.u0, r.v) + r.h0, az), b = new THREE.Vector3(bx, planeH(r.u1, r.v) + r.h1, bz);
    const dir = b.clone().sub(a), len = dir.length(); dir.normalize();
    return { ...r, a, b, dir, len, yaw: Math.atan2(dir.x, dir.z) };
  });
  {
    const metal = new THREE.MeshStandardMaterial({ color: 0xd5dbe3, roughness: 0.22, metalness: 1 });
    const boxTop = new THREE.MeshStandardMaterial({ color: 0xf1f1f1, roughness: 0.35 }), boxSide = new THREE.MeshStandardMaterial({ color: 0xe0571d, roughness: 0.6 });
    rails.forEach(r => {
      const mid = r.a.clone().add(r.b).multiplyScalar(0.5), q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), r.dir);
      if (r.type === 'rail') {
        const m = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, r.len, 12).rotateX(Math.PI / 2), metal); m.position.copy(mid); m.quaternion.copy(q); m.castShadow = true; scene.add(m);
        for (const t of [0.08, 0.5, 0.92]) { const p = r.a.clone().lerp(r.b, t), g = hAt(p.x, p.z), h = p.y - g; const post = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, h + 0.3, 8), metal); post.position.set(p.x, g + (h - 0.3) / 2, p.z); post.castShadow = true; scene.add(post); }
      } else {
        const h = (r.h0 + r.h1) / 2 + 0.3, side = new THREE.Mesh(new THREE.BoxGeometry(0.5, h, r.len), boxSide); side.position.copy(mid); side.position.y -= h / 2 - 0.02; side.quaternion.copy(q); side.castShadow = true; scene.add(side);
        const top = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.05, r.len + 0.04), boxTop); top.position.copy(mid); top.quaternion.copy(q); scene.add(top);
      }
    });
    const fence = []; for (let u = 0; u <= PL; u += 9) for (const s of [-1, 1]) { const [x, z] = fromPark(u, s * (PH + 1)); fence.push([x, hAt(x, z), z]); }
    const fg = new THREE.CylinderGeometry(0.04, 0.04, 1.4, 5); fg.translate(0, 0.7, 0);
    const fm = new THREE.InstancedMesh(fg, new THREE.MeshLambertMaterial({ color: 0xf07c12 }), fence.length);
    fence.forEach((p, k) => fm.setMatrixAt(k, _m4.makeTranslation(p[0], p[1], p[2]))); scene.add(fm);
    for (const s of [-1, 1]) { const pts = []; for (let u = 0; u <= PL; u += 9) { const [x, z] = fromPark(u, s * (PH + 1)); pts.push(new THREE.Vector3(x, hAt(x, z) + 1.25, z)); } scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xf07c12 }))); }
    const ban = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 192; const g = c.getContext('2d'); g.fillStyle = '#0b1f3a'; g.fillRect(0, 0, 1024, 192); g.fillStyle = '#f08a1c'; g.fillRect(0, 0, 1024, 14); g.fillRect(0, 178, 1024, 14);
      g.font = '800 120px "Barlow Condensed", "Arial Narrow", sans-serif'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('SNOWPARK', 512, 100); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const [bx, bz] = fromPark(18, 0), by = planeH(18, 0);
    // två ensidiga skyltar rygg mot rygg så att texten går att läsa från båda håll
    const banMat = new THREE.MeshStandardMaterial({ map: ban, roughness: 0.7 });
    for (const flip of [0, Math.PI]) { const bm = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), banMat); bm.position.set(bx, by + 5.5, bz); bm.rotation.y = Math.atan2(PD[0], PD[1]) + Math.PI + flip; bm.castShadow = !flip; scene.add(bm); }
    for (const s of [-1, 1]) { const [x, z] = fromPark(18, s * 8.2); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 7.2, 8), postMat); p.position.set(x, hAt(x, z) + 3.6, z); p.castShadow = true; scene.add(p); }
  }

  // ================= åkaren (hudad modell med invers kinematik, skier.js) =================
  const sk = createSkier(THREE, { anisotropy: Math.min(8, renderer.capabilities.getMaxAnisotropy()) });
  scene.add(sk.root);
  const onPlant = () => audio.fx.plant();

  // ================= skidspår =================
  // Varje skida lämnar en fåra: två väggar och en botten, skuggade med egna normaler så att ljuset faller på den ena kanten
  // och den andra hamnar i skugga. Smal och skarp vid carving, bred och grund när skidan sladdar, djup och bred i lössnö.
  const TRN = 420, TV = 12, trPts = [];
  const trPos = new Float32Array(TRN * TV * 3), trNor = new Float32Array(TRN * TV * 3), trCol = new Float32Array(TRN * TV * 4), trIdx = [];
  for (let i = 0; i < TRN - 1; i++) for (let q = 0; q < 6; q++) { const a = i * TV + q * 2, b = a + TV; trIdx.push(a, b, a + 1, a + 1, b, b + 1); }
  const trGeo = new THREE.BufferGeometry(); trGeo.setAttribute('position', new THREE.BufferAttribute(trPos, 3)); trGeo.setAttribute('normal', new THREE.BufferAttribute(trNor, 3));
  trGeo.setAttribute('color', new THREE.BufferAttribute(trCol, 4)); trGeo.setIndex(trIdx);
  const trMat = lit(new THREE.MeshStandardMaterial({ vertexColors: true, transparent: true, roughness: 0.8, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }), 'tracks', 0.85,
    sh => { sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', '#include <lights_fragment_end>\nreflectedLight.directSpecular *= 0.38;'); });
  const tracks = new THREE.Mesh(trGeo, trMat); tracks.frustumCulled = false; tracks.receiveShadow = true; tracks.renderOrder = 1; scene.add(tracks);
  const _tn = new THREE.Vector3();
  function addTrack(gap) {
    const n = normalAt(S.p.x, S.p.z, _tn), cy = Math.cos(S.yaw), sy = Math.sin(S.yaw);
    // skidans högervektor i backens plan
    let rx = cy, ry = 0, rz = -sy; const dn = rx * n.x + rz * n.z; rx -= n.x * dn; ry -= n.y * dn; rz -= n.z * dn; const rl = Math.hypot(rx, ry, rz) || 1; rx /= rl; ry /= rl; rz /= rl;
    const slip = clamp(S.slip / 3, 0, 1), deep = clamp(S.deep * 2, 0, 1), carve = clamp(S.carve * 1.6, 0, 1) * (1 - slip);
    const wG = lerp(lerp(0.028, 0.07, 1 - carve) + slip * 0.28, 0.075, deep), wW = lerp(lerp(0.022, 0.045, slip), 0.08, deep);
    const k = lerp(lerp(0.55 + carve * 0.6, 0.2, slip), 1.6, deep), stance = 0.11 + carve * 0.04, alpha = gap ? 0 : lerp(0.75, 0.9, deep);
    const pos = new Float32Array(TV * 3), nor = new Float32Array(TV * 3), col = new Float32Array(TV * 4);
    const floorC = deep > 0.3 ? 0.9 : slip > 0.4 ? 1.03 : 1.0;
    for (let s = 0; s < 2; s++) {
      const cx = S.p.x + rx * (s ? stance : -stance), cz = S.p.z + rz * (s ? stance : -stance);
      const offs = [-wG - wW, -wG, -wG, wG, wG, wG + wW], tilt = [k, k, 0, 0, -k, -k];
      for (let v = 0; v < 6; v++) {
        const o = offs[v], x = cx + rx * o, z = cz + rz * o, q = s * 6 + v;
        pos[q * 3] = x; pos[q * 3 + 1] = hMesh(x, z) + 0.012; pos[q * 3 + 2] = z;
        const nx = n.x + rx * tilt[v], ny = n.y + ry * tilt[v], nz = n.z + rz * tilt[v], nl = Math.hypot(nx, ny, nz);
        nor[q * 3] = nx / nl; nor[q * 3 + 1] = ny / nl; nor[q * 3 + 2] = nz / nl;
        const c = v === 2 || v === 3 ? floorC : 1; col[q * 4] = 0.9 * c; col[q * 4 + 1] = 0.915 * c; col[q * 4 + 2] = 0.95 * c;
        col[q * 4 + 3] = (v === 0 || v === 5) ? 0 : alpha;
      }
    }
    trPts.push({ pos, nor, col }); if (trPts.length > TRN) trPts.shift();
    const m = trPts.length;
    for (let i = 0; i < TRN; i++) {
      const p = trPts[Math.min(i, m - 1)], fade = i >= m ? 0 : Math.min(1, (i + 1) / 40);
      trPos.set(p.pos, i * TV * 3); trNor.set(p.nor, i * TV * 3);
      for (let v = 0; v < TV; v++) { const b = (i * TV + v) * 4; trCol[b] = p.col[v * 4]; trCol[b + 1] = p.col[v * 4 + 1]; trCol[b + 2] = p.col[v * 4 + 2]; trCol[b + 3] = p.col[v * 4 + 3] * fade; }
    }
    trGeo.attributes.position.needsUpdate = true; trGeo.attributes.normal.needsUpdate = true; trGeo.attributes.color.needsUpdate = true;
  }

  // ================= partiklar =================
  // snörök: mjuka korn som växer till ett moln, bromsas av luften och tonar ut; ljusa i sol, blåaktiga i skugga
  const SPN = 2400, spPos = new Float32Array(SPN * 3).fill(-9999), spVel = new Float32Array(SPN * 3), spLife = new Float32Array(SPN), spMax = new Float32Array(SPN).fill(1), spA = new Float32Array(SPN), spS = new Float32Array(SPN), spS0 = new Float32Array(SPN);
  const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3)); spGeo.setAttribute('aA', new THREE.BufferAttribute(spA, 1)); spGeo.setAttribute('aS', new THREE.BufferAttribute(spS, 1));
  const spU = { uPx: { value: 600 }, uLit: { value: new THREE.Color(1, 1, 1) } };
  const spray = new THREE.Points(spGeo, new THREE.ShaderMaterial({ uniforms: spU, transparent: true, depthWrite: false,
    vertexShader: `attribute float aA; attribute float aS; varying float vA; varying float vR; uniform float uPx;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = clamp(aS * uPx / max(0.3, -mv.z), 1.0, 160.0); vA = aA; vR = fract(position.x * 7.3 + position.z * 3.1); }`,
    fragmentShader: `varying float vA; varying float vR; uniform vec3 uLit;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
        float n = 0.7 + 0.3 * sin(q.x * 6.0 + vR * 30.0) * sin(q.y * 5.0 - vR * 17.0);
        gl_FragColor = vec4(uLit * (0.92 + 0.12 * (1.0 - q.y)), (1.0 - r) * vA * n); }` }));
  spray.frustumCulled = false; scene.add(spray); let spI = 0;
  const emit = (x, y, z, vx, vy, vz, size = 0.12, life = 0.5 + Math.random() * 0.6) => { const i = spI++ % SPN; spPos[i * 3] = x; spPos[i * 3 + 1] = y; spPos[i * 3 + 2] = z; spVel[i * 3] = vx; spVel[i * 3 + 1] = vy; spVel[i * 3 + 2] = vz; spLife[i] = spMax[i] = life; spS0[i] = size * (0.7 + Math.random() * 0.6); };
  const SFN = Q.flakes, sf = new Float32Array(SFN * 3);
  for (let i = 0; i < SFN; i++) sf.set([(Math.random() - .5) * 100, Math.random() * 50, (Math.random() - .5) * 100], i * 3);
  const sfGeo = new THREE.BufferGeometry(); sfGeo.setAttribute('position', new THREE.BufferAttribute(sf, 3));
  const dustMat = new THREE.PointsMaterial({ size: 0.07, map: dotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(2.2, 2.0, 1.7) });
  const dust = new THREE.Points(sfGeo, dustMat); dust.frustumCulled = false; scene.add(dust);

  // ================= rök ur skorstenar (de närmaste; ungefär hälften av skorstenarna eldar) =================
  const SMN = 900, smPos = new Float32Array(SMN * 3).fill(-9999), smVel = new Float32Array(SMN * 3), smAge = new Float32Array(SMN), smLife = new Float32Array(SMN), smA = new Float32Array(SMN), smS = new Float32Array(SMN);
  const smGeo = new THREE.BufferGeometry(); smGeo.setAttribute('position', new THREE.BufferAttribute(smPos, 3)); smGeo.setAttribute('aA', new THREE.BufferAttribute(smA, 1)); smGeo.setAttribute('aS', new THREE.BufferAttribute(smS, 1));
  const smU = { uPx: { value: 600 }, uCol: { value: new THREE.Color(0.8, 0.8, 0.82) } };
  const smoke = new THREE.Points(smGeo, new THREE.ShaderMaterial({ uniforms: smU, transparent: true, depthWrite: false,
    vertexShader: `attribute float aA; attribute float aS; varying float vA; varying float vR; uniform float uPx;
      void main(){ vec4 mv = modelViewMatrix * vec4(position, 1.0); gl_Position = projectionMatrix * mv; gl_PointSize = min(aS * uPx / max(1.0, -mv.z), 256.0); vA = aA; vR = fract(position.x * 0.37 + position.z * 0.11); }`,
    fragmentShader: `varying float vA; varying float vR; uniform vec3 uCol;
      void main(){ vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard;
        float n = 0.75 + 0.25 * sin(q.x * 5.0 + vR * 20.0) * sin(q.y * 4.0 - vR * 13.0);
        gl_FragColor = vec4(uCol * (0.9 + 0.15 * (1.0 - q.y)), (1.0 - r) * (1.0 - r) * vA * n); }` }));
  smoke.frustumCulled = false; scene.add(smoke); let smI = 0; const smT = new Map();
  function updateSmoke(dt, cx, cz) {
    const w = sky.wind(600), night = U.night.value;
    for (let c = 0; c < chimTops.length; c += 4) {
      const dx = chimTops[c] - cx, dz = chimTops[c + 2] - cz; if (dx * dx + dz * dz > 380 * 380) continue;
      const t = (smT.get(c) || chimTops[c + 3]) - dt; if (t > 0) { smT.set(c, t); continue; }
      smT.set(c, 0.35 + Math.random() * 0.2 + (night > 0.5 ? 0 : 0.15));
      const i = smI++ % SMN; smPos[i * 3] = chimTops[c]; smPos[i * 3 + 1] = chimTops[c + 1]; smPos[i * 3 + 2] = chimTops[c + 2];
      smVel[i * 3] = (Math.random() - 0.5) * 0.2; smVel[i * 3 + 1] = 0.7 + Math.random() * 0.4; smVel[i * 3 + 2] = (Math.random() - 0.5) * 0.2; smAge[i] = 0; smLife[i] = 6 + Math.random() * 3;
    }
    for (let i = 0; i < SMN; i++) {
      if (smLife[i] <= 0) continue; smAge[i] += dt; const k = smAge[i] / smLife[i]; if (k >= 1) { smLife[i] = 0; smA[i] = 0; smPos[i * 3 + 1] = -9999; continue; }
      smVel[i * 3] += (w.x * 0.55 - smVel[i * 3]) * dt * 0.6; smVel[i * 3 + 2] += (w.z * 0.55 - smVel[i * 3 + 2]) * dt * 0.6; smVel[i * 3 + 1] *= 1 - dt * 0.12;
      smPos[i * 3] += smVel[i * 3] * dt; smPos[i * 3 + 1] += smVel[i * 3 + 1] * dt; smPos[i * 3 + 2] += smVel[i * 3 + 2] * dt;
      smA[i] = Math.min(1, smAge[i] * 2.5) * (1 - k) ** 1.6 * 0.32; smS[i] = 0.7 + k * 4.5;
    }
    smU.uCol.value.setRGB(0.82, 0.82, 0.84).multiplyScalar(1 - night * 0.82);
    smU.uPx.value = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360);
    smGeo.attributes.position.needsUpdate = true; smGeo.attributes.aA.needsUpdate = true; smGeo.attributes.aS.needsUpdate = true;
  }

  // ================= efterbehandling =================
  let composer = null;
  if (Q.post) {
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: Q.msaa });
    composer = new EffectComposer(renderer, rt);
    composer.addPass(new RenderPass(scene, camera));
    composer.addPass(new UnrealBloomPass(new THREE.Vector2(512, 512), 0.28, 0.6, 1.1));
    composer.addPass(new OutputPass());
    composer.addPass(new ShaderPass({
      uniforms: { tDiffuse: { value: null } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }',
      fragmentShader: `uniform sampler2D tDiffuse; varying vec2 vUv;
        void main(){ vec3 c = texture2D(tDiffuse, vUv).rgb;
          float l = dot(c, vec3(0.299,0.587,0.114));
          c = mix(vec3(l), c, 1.12); c = mix(c, c*c*(3.0-2.0*c), 0.2);
          c += vec3(-0.012,-0.004,0.018)*(1.0-l) + vec3(0.012,0.004,-0.012)*l;
          vec2 q = vUv - 0.5; c *= 1.0 - dot(q,q)*0.38;
          gl_FragColor = vec4(c, 1.0); }`
    }));
  }

  // ================= spelstatus =================
  const S = {
    p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: 0, air: false, airT: 0, mode: 'ski', crashT: 0, lift: null, liftS: 0, liftTow: 0, crumbs: [], crumbT: 0,
    tuck: 0, slip: 0, carve: 0, run: null, timing: false, t0: 0, armed: null, offT: 0, aReq: 0, jumpHeld: false, airUp: new THREE.Vector3(0, 1, 0),
    pitch: 0, pitchRate: 0, pitchTot: 0, spinRate: 0, spinTot: 0, grabT: 0, flipF: false, flipB: false, rail: null, railS: 0, railV: 0, railT: 0, railCool: 0, railSide: 0,
    score: 0, park: false, trackD: 0, onRun: null, deep: 0, ghostRec: [], ghostT: 0
  };
  const input = { l: 0, r: 0, fwd: 0, back: 0, jump: 0, stick: 0 };
  let camInit = true;
  const progress = createProgress(store, { runs: RUNS, lifts });
  const audio = createAudio(store);
  // dagens körning (för dagssammanfattning)
  const day = { dist: 0, vert: 0, top: 0, runs: new Set(), lifts: 0 };
  function placeAt(x, z, yaw) { S.p.set(x, hAt(x, z), z); S.v.set(0, 0, 0); S.yaw = yaw; S.air = false; S.mode = 'ski'; S.crumbs = []; S.lift = null; S.pitch = 0; trPts.length = 0; addTrack(true); updateTrees(x, z, true); updateTiles(x, z, true); camInit = true; }

  // ================= HUD =================
  const chipDot = $('#chipDot'), runName = $('#runName'), runSub = $('#runSub'), timerEl = $('#timer'), spdEl = $('#spd'), altEl = $('#alt'), toastEl = $('#toast'), promptEl = $('#prompt'), scoreEl = $('#score'), bLift = $('#bLift'), wxEl = $('#wx'), splitEl = $('#split');
  function setChip(r, sub) { chipDot.style.background = r ? COLORS[r.color] : '#888'; runName.textContent = r ? r.name : 'Åre'; runSub.textContent = sub; }
  let toastTimer = 0;
  function toast(a, b, dur = 2.4) { toastEl.textContent = a; if (b) { const s = document.createElement('small'); s.textContent = b; toastEl.appendChild(s); } toastEl.style.opacity = 1; toastTimer = dur; }
  const updateScore = () => { scoreEl.style.display = S.score > 0 ? 'block' : 'none'; scoreEl.textContent = 'Trickpoäng ' + fmtNum(S.score); };
  progress.on((type, a) => {
    if (type === 'ach') { audio.fx.ach(); ui.notify('Utmärkelse: ' + a.name, a.desc); }
    if (type === 'explored') ui.notify('Utforskad: ' + a.name, progress.exploredCount() + ' av ' + progress.runs.length + ' backar');
    if (type === 'daily') { audio.fx.ach(); ui.notify('Dagens utmaning klar', a.text); }
  });

  function stopTiming(msg) { S.timing = false; timerEl.style.display = 'none'; splitEl.style.display = 'none'; ghost.visible = false; if (msg) setChip(S.run, msg); }
  function startRun(r) {
    const [x0, z0] = r.pts[0], [x2, z2] = r.pts[Math.min(4, r.pts.length - 1)], yaw = Math.atan2(x2 - x0, z2 - z0), [x, z] = freeSpot(x0, z0, yaw);
    placeAt(x, z, yaw); S.armed = r; S.run = r; stopTiming(); prepGhost(r);
    setChip(r, 'Åk igenom starten'); ui.hide();
    toast(r.name, LEVEL[r.color] + ' · ' + (r.len / 1000).toFixed(1).replace('.', ',') + ' km · ' + r.drop + ' m fallhöjd');
  }
  function startPark() {
    const [x, z] = fromPark(4, 0); placeAt(x, z, Math.atan2(PD[0], PD[1])); S.run = null; S.armed = null; stopTiming();
    setChip({ color: 'park', name: 'Snowpark' }, 'Hopp till vänster · rails till höger · halfpipe nederst'); ui.hide();
    toast('Snowpark', 'Hopp till vänster · rails till höger · halfpipe nederst', 3);
  }
  function startAt(x, z, label) { x = clamp(x, 40, WX - 40); z = clamp(z, 40, WZ - 40); const y0 = downhillYaw(x, z); [x, z] = freeSpot(x, z, y0); placeAt(x, z, downhillYaw(x, z)); S.run = S.armed = null; stopTiming(); setChip(null, label || 'Fri åkning'); ui.hide(); }
  // en plats utan hus runt sig och med fri sikt bakåt för kameran
  function freeSpot(x, z, yaw) {
    const sy = Math.sin(yaw), cy = Math.cos(yaw), blocked = (px, pz) => { for (const [ox, oz] of [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]]) if (bodyHit(px + ox, pz + oz, hLin(px + ox, pz + oz) + 0.5)) return true; return false; };
    for (const back of [0, 6, 12, 18, 26]) for (const side of [0, 7, -7, 14, -14]) {
      const px = x - sy * back + cy * side, pz = z - cy * back - sy * side;
      if (!blocked(px, pz) && !bodyHit(px - sy * 9, pz - cy * 9, hLin(px - sy * 9, pz - cy * 9) + 3.5)) return [px, pz];
    }
    return [x, z];
  }
  function startLift(l) { const back = l.ground ? 6 : l.sp.house[2] * 0.95 + 12; const [x, z] = freeSpot(l.a[0] - Math.sin(l.yaw0) * back, l.a[1] - Math.cos(l.yaw0) * back, l.yaw0); placeAt(x, z, l.yaw0); S.prefLift = l; S.run = S.armed = null; stopTiming(); setChip(null, 'Vid ' + l.label); ui.hide(); }

  // ================= spökåkare =================
  const ghost = new THREE.Group(); { const gm = new THREE.MeshBasicMaterial({ color: 0x9fd0ff, transparent: true, opacity: 0.38, depthWrite: false });
    const b = new THREE.Mesh(new THREE.CapsuleGeometry(0.2, 0.75, 4, 10), gm); b.position.y = 1.0; const h = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), gm); h.position.y = 1.62; const s1 = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.04, 1.6), gm); s1.position.y = 0.03; ghost.add(b, h, s1); }
  ghost.visible = false; scene.add(ghost); let ghostPath = null;
  function prepGhost(r) { ghostPath = progress.ghost(r); }

  // ================= styrning =================
  const keymap = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'fwd', KeyW: 'fwd', ArrowDown: 'back', KeyS: 'back', Space: 'jump' };
  const press = k => { input[k] = 1; if (S.air && k === 'fwd') S.flipF = true; if (S.air && k === 'back') S.flipB = true; };
  const release = k => { input[k] = 0; if (k === 'fwd') S.flipF = false; if (k === 'back') S.flipB = false; };
  let camMode = 0;
  addEventListener('keydown', e => {
    if (ui.isOpen()) { if (e.code === 'Escape' || e.code === 'KeyM') { if (started) ui.hide(); e.preventDefault(); } return; }
    if (keymap[e.code]) { if (!e.repeat) press(keymap[e.code]); e.preventDefault(); }
    if (e.code === 'KeyM') ui.show('map');
    if (e.code === 'Escape') ui.show();
    if (e.code === 'KeyE') useLift();
    if (e.code === 'KeyR') respawn();
    if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
  });
  addEventListener('keyup', e => { if (keymap[e.code]) release(keymap[e.code]); });
  addEventListener('blur', () => Object.values(keymap).forEach(release));
  const stick = $('#stick'), knob = $('#stickKnob'); let sid = null, sx0 = 0;
  stick.addEventListener('pointerdown', e => { sid = e.pointerId; sx0 = e.clientX; stick.setPointerCapture(sid); knob.style.display = 'block'; knob.style.left = e.clientX + 'px'; knob.style.top = (e.clientY - stick.getBoundingClientRect().top) + 'px'; });
  stick.addEventListener('pointermove', e => { if (e.pointerId !== sid) return; input.stick = clamp((sx0 - e.clientX) / 70, -1, 1); knob.style.transform = `translateX(${-input.stick * 40}px)`; });
  const stickEnd = e => { if (e.pointerId !== sid) return; sid = null; input.stick = 0; knob.style.display = 'none'; knob.style.transform = ''; };
  stick.addEventListener('pointerup', stickEnd); stick.addEventListener('pointercancel', stickEnd);
  const hold = (id, key) => { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); press(key); b.classList.add('on'); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, () => { release(key); b.classList.remove('on'); })); };
  hold('#bTuck', 'fwd'); hold('#bBrake', 'back'); hold('#bJump', 'jump');
  bLift.addEventListener('click', () => useLift());

  let nearLift = null;
  function useLift() {
    if (S.mode === 'lift') { S.liftS = S.lift.total; return; }
    if (nearLift && S.mode === 'ski' && !S.air) {
      if (!nearLift.open) { toast(nearLift.name, nearLift.why, 2); audio.fx.fail(); return; }
      const l = nearLift; S.mode = 'lift'; S.lift = l; S.liftS = 0; S.liftTow = 0; S.v.set(0, 0, 0); S.armed = null; stopTiming();
      setChip(null, l.label + ' · ' + (coarse ? 'tryck LIFT' : 'tryck E') + ' för att hoppa fram'); toast(l.label, (l.total / 1000).toFixed(1).replace('.', ',') + ' km · ' + (l.hb - l.ha) + ' höjdmeter · ' + Math.round(l.total / l.v / 60 + 0.5) + ' min');
      progress.onLift(l); day.lifts++; ui.tutorial('lift'); audio.fx.click();
    }
  }
  function arrive(l) {
    const back = l.drag ? 8 : 16; let x = l.b[0] + Math.sin(l.yaw1) * back, z = l.b[1] + Math.cos(l.yaw1) * back;
    [x, z] = freeSpot(x, z, downhillYaw(x, z)); placeAt(x, z, downhillYaw(x, z));
    let nr = null, bd = 220; RUNS.forEach(r => { const d = Math.hypot(r.pts[0][0] - x, r.pts[0][1] - z); if (d < bd) { bd = d; nr = r; } });
    if (nr) { S.armed = nr; S.run = nr; prepGhost(nr); setChip(nr, 'Start ' + Math.round(bd) + ' m bort · klockan startar där'); }
    else setChip(null, 'Fri åkning');
    ui.onArrive(l);
  }
  function respawn() {
    if (S.mode === 'lift') return;
    const c = S.crumbs.length > 6 ? S.crumbs[S.crumbs.length - 6] : S.crumbs[0];
    if (c) { S.crumbs.length = Math.max(0, S.crumbs.length - 6); S.p.set(c[0], hAt(c[0], c[1]), c[1]); S.yaw = c[2]; } else S.p.y = hAt(S.p.x, S.p.z);
    S.v.set(0, 0, 0); S.air = false; S.mode = 'ski'; S.pitch = 0; S.pitchRate = 0; S.spinRate = 0; addTrack(true);
  }
  function crash(msg) { if (S.mode === 'crash') return; S.mode = 'crash'; S.crashT = 2.3; S.air = false; audio.fx.crash(); toast(msg, S.timing ? 'Klockan går' : 'Tillbaka om ett ögonblick'); }

  // ================= fysik =================
  const n = new THREE.Vector3(), f = new THREE.Vector3(), vl = new THREE.Vector3(), tmp = new THREE.Vector3(), gt = new THREE.Vector3(), _c = new THREE.Vector3(), rel = new THREE.Vector3();
  const PR3 = new THREE.Vector3(PR[0], 0, PR[1]);
  function takeoff() { S.air = true; S.airT = 0; S.spinTot = 0; S.pitchTot = 0; S.pitch = 0; S.pitchRate = 0; S.spinRate = 0; S.grabT = 0; S.flipF = S.flipB = false; S.airUp.copy(n); addTrack(true); }
  function landTrick() {
    const flips = Math.round(Math.abs(S.pitchTot) / TAU), half = Math.round(Math.abs(S.spinTot) / Math.PI), grab = S.grabT > 0.25;
    progress.onAir(S.airT);
    if (!flips && !half && !grab) { if (S.airT > 0.9) toast('Luftfärd ' + S.airT.toFixed(1).replace('.', ',') + ' s', null, 1.4); return; }
    const parts = [];
    if (flips) parts.push((['', 'dubbel ', 'trippel ', 'fyrdubbel '][Math.min(flips, 4) - 1]) + (S.pitchTot > 0 ? 'frontflip' : 'backflip'));
    if (half) parts.push(half * 180 + (flips ? '' : '°'));
    if (grab) parts.push('grab');
    let pts = half * 90 + flips * 500 + (grab ? 150 : 0) + Math.round(S.airT * 40); if (flips && half) pts = Math.round(pts * 1.5);
    S.score += pts; updateScore(); progress.onTrick({ flips, half, grab, airT: S.airT }); progress.onParkScore(S.score); audio.fx.ok();
    const name = parts.join(' · '); toast(name.charAt(0).toUpperCase() + name.slice(1), '+' + fmtNum(pts) + ' poäng', 2.2);
  }
  function tryRail() {
    if (S.railCool > 0) return;
    for (const r of rails) {
      tmp.subVectors(S.p, r.a); const s = tmp.dot(r.dir); if (s < 0.1 || s > r.len - 0.3) continue;
      _c.copy(r.a).addScaledVector(r.dir, s);
      const lat = Math.hypot(S.p.x - _c.x, S.p.z - _c.z), dy = S.p.y - _c.y;
      if (lat > r.w || dy < (S.air ? -0.45 : -0.25) || dy > 0.55) continue;
      const along = S.v.dot(r.dir); if (Math.abs(along) < 2 || S.v.y > 3) continue;
      const d = wrapPi(S.yaw - r.yaw), dd = d - Math.round(d / Math.PI) * Math.PI;
      S.mode = 'grind'; S.rail = r; S.railS = s; S.railV = along; S.railT = 0; S.air = false; S.railSide = Math.abs(dd) > Math.PI / 4 ? 1 : 0; S.pitch = 0; S.pitchRate = 0; S.spinRate = 0;
      return;
    }
  }
  function exitRail(pop) {
    const r = S.rail; S.mode = 'ski'; n.set(0, 1, 0); takeoff(); S.railCool = 0.4;
    if (pop) { S.v.y += 3.6; S.jumpHeld = true; audio.fx.pop(); }
    S.yaw = Math.atan2(S.v.x, S.v.z);
    const pts = Math.round(S.railT * 160) + 60; S.score += pts; updateScore(); progress.onRail(S.railT); progress.onParkScore(S.score);
    toast((r.type === 'box' ? 'Box' : 'Rail') + (S.railSide ? ' slide ' : ' 50-50 ') + S.railT.toFixed(1).replace('.', ',') + ' s', '+' + fmtNum(pts) + ' poäng', 1.8);
  }
  let crowd = null;
  function physics(dt) {
    S.railCool -= dt;
    if (S.mode === 'lift') {
      const l = S.lift; S.liftS += dt * l.v;
      if (l.drag || l.ground) { l.at(S.liftS, 0, tmp); const yw = l.dirAt(S.liftS), side = l.drag ? 1.1 : 0; S.p.set(tmp.x + Math.cos(yw) * side, l.ground ? tmp.y + (l.sp.carpet ? 0.2 : 0.9) : hAt(tmp.x, tmp.z), tmp.z - Math.sin(yw) * side); S.yaw = yw; }
      else { l.at(S.liftS, 1, S.p); S.p.y -= l.hang + (l.type === 'gondola' ? 1.0 : l.type === 'cable_car' ? 1.9 : 0.45); S.yaw = l.dirAt(S.liftS); }
      let ti = 0; while (ti < l.cum.length && l.cum[ti] < S.liftS) ti++;
      if (ti !== S.liftTow) { if (S.liftTow > 0 && !l.ground && ti < l.cum.length) audio.fx.clack(); S.liftTow = ti; }
      if (S.liftS >= l.total) arrive(l);
      return;
    }
    if (S.mode === 'crash') { S.crashT -= dt; S.v.multiplyScalar(Math.exp(-2.5 * dt)); S.p.addScaledVector(S.v, dt); S.p.y = hAt(S.p.x, S.p.z); if (S.crashT <= 0) respawn(); return; }
    if (S.mode === 'grind') {
      const r = S.rail;
      S.railV += (-G * r.dir.y - Math.sign(S.railV) * (0.05 * G + 0.004 * S.railV * S.railV)) * dt; S.railS += S.railV * dt; S.railT += dt;
      S.p.copy(r.a).addScaledVector(r.dir, S.railS); S.p.y += 0.03; S.v.copy(r.dir).multiplyScalar(S.railV);
      S.yaw = r.yaw + (S.railV < 0 ? Math.PI : 0) + (S.railSide ? Math.PI / 2 : 0);
      if (input.jump && !S.jumpHeld) exitRail(true); else if (S.railS < 0 || S.railS > r.len || Math.abs(S.railV) < 0.4) exitRail(false);
      if (!input.jump) S.jumpHeld = false;
      if (Math.random() < 0.5) emit(S.p.x, S.p.y, S.p.z, (Math.random() - .5) * 2, Math.random() * 2, (Math.random() - .5) * 2);
      return;
    }
    const steer = clamp(input.l - input.r + input.stick, -1, 1);
    const sp0 = S.v.length(), wind = sky.wind(S.p.y);
    if (S.air) {
      rel.subVectors(S.v, wind); const rs = rel.length();
      S.v.y -= G * dt; S.v.addScaledVector(rel, -0.5 * 1.2 * 0.45 / 80 * rs * dt);
      if (steer) S.spinRate = approach(S.spinRate, steer * 5.6, 26 * dt);
      else { const d = wrapPi(S.yaw - Math.atan2(S.v.x, S.v.z)), da = d - Math.round(d / Math.PI) * Math.PI; S.spinRate = Math.abs(da) < 0.75 ? approach(S.spinRate, -da * 6, 22 * dt) : S.spinRate * Math.exp(-0.3 * dt); }
      S.yaw += S.spinRate * dt; S.spinTot += S.spinRate * dt;
      const fl = (S.flipF ? 1 : 0) - (S.flipB ? 1 : 0);
      if (fl) S.pitchRate = approach(S.pitchRate, fl * 6.6, 24 * dt);
      else { const r = wrapPi(S.pitch); S.pitchRate = Math.abs(r) < 1.0 ? approach(S.pitchRate, -r * 6.5, 24 * dt) : S.pitchRate * Math.exp(-0.2 * dt); }
      S.pitch += S.pitchRate * dt; S.pitchTot += S.pitchRate * dt;
      if (input.jump && S.airT > 0.15) S.grabT += dt;
      S.airT += dt; S.p.addScaledVector(S.v, dt);
      S.airUp.lerp(_up, Math.min(1, dt * 2.5)).normalize();
      const gh = hAt(S.p.x, S.p.z);
      if (S.p.y <= gh) {
        S.p.y = gh; normalAt(S.p.x, S.p.z, n);
        const vn = S.v.dot(n), r = wrapPi(S.pitch), hs = Math.hypot(S.v.x, S.v.z), vy = Math.atan2(S.v.x, S.v.z);
        const d = wrapPi(S.yaw - vy), mis = hs > 4 ? Math.abs(d - Math.round(d / Math.PI) * Math.PI) : 0, pipe = inPipe(S.p.x, S.p.z);
        S.v.addScaledVector(n, -vn); S.air = false; addTrack(true);
        if (Math.abs(r) > 0.8) crash(r > 0 ? 'Landade på näsan!' : 'Landade på rygg!');
        else if (-vn > (pipe ? 17 : 14)) crash('Hård landning!');
        else if (!pipe && mis > 0.95) crash('Snett nedslag!');
        else {
          landTrick(); if (hs > 2) S.yaw = vy; S.pitch = 0; S.pitchRate = 0; S.spinRate = 0;
          S.v.multiplyScalar(1 - clamp(-vn / 45, 0, 0.22)); audio.fx.land(clamp(-vn / 14, 0, 1), !S.park && pisteAt(S.p.x, S.p.z) < 0.3 && roadAt(S.p.x, S.p.z) < 0.5);
          for (let i = 0; i < 40 + clamp(-vn, 0, 20) * 4; i++) emit(S.p.x + (Math.random() - .5) * 0.8, S.p.y + 0.1, S.p.z + (Math.random() - .5) * 0.8, S.v.x * 0.3 + (Math.random() - .5) * 4.5, Math.random() * 3, S.v.z * 0.3 + (Math.random() - .5) * 4.5, 0.18, 0.7 + Math.random() * 0.8);
          S.landK = clamp(-vn / 9, 0.15, 1);
        }
      }
    } else {
      S.tuck += ((input.fwd && !input.back ? 1 : 0) - S.tuck) * Math.min(1, dt * 6);
      const pv = pisteAt(S.p.x, S.p.z), onPiste = pv > 0.4, ice = waterAt(S.p.x, S.p.z), road = roadAt(S.p.x, S.p.z) > 0.5 && !onPiste, pipe = S.park && inPipe(S.p.x, S.p.z);
      // lössnö utanför pisten, djupare efter snöfall
      S.deep = lerp(S.deep, onPiste || ice || road ? 0 : 0.5 + sky.st.p.snow * 0.5, Math.min(1, dt * 3));
      if (S.park) trailNormal(S.p.x, S.p.z, S.v.x, S.v.z, n); else normalAt(S.p.x, S.p.z, n);
      gt.set(0, -G, 0); gt.addScaledVector(n, G * n.y); S.v.addScaledVector(gt, dt); S.v.addScaledVector(n, -S.v.dot(n));
      const sp = S.v.length();
      if (pipe && n.y < 0.9 && Math.hypot(S.v.x, S.v.z) > 1 && Math.sin(S.yaw) * S.v.x + Math.cos(S.yaw) * S.v.z < 0) S.yaw += wrapPi(Math.atan2(S.v.x, S.v.z) - S.yaw) * Math.min(1, dt * 10);
      S.yaw += steer * lerp(2.3, 1.25, clamp(sp / 30, 0, 1)) * (input.back ? 1.4 : 1) * (1 - S.deep * 0.25) * dt;
      f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); f.addScaledVector(n, -f.dot(n)).normalize();
      let vf = S.v.dot(f); const backw = vf < 0; if (backw) { f.negate(); vf = -vf; }
      vl.copy(S.v).addScaledVector(f, -vf); const lat = vl.length();
      if (lat > 1e-4) {
        const k = input.back ? 3 : (onPiste ? 10 : 7), grip = ice ? 7 : road ? 9 : onPiste ? lerp(15, 9, icyAt(S.p.x, S.p.z)) : 11;
        const dl = Math.min(lat * (1 - Math.exp(-k * dt)), grip * dt), lat2 = lat - dl, slip = Math.atan2(lat, vf + 0.01);
        const eff = input.back ? 0 : 0.95 * clamp(1 - slip / 0.55, 0, 1);
        vf = Math.sqrt(vf * vf + (lat * lat - lat2 * lat2) * eff);
        S.v.copy(f).multiplyScalar(vf).addScaledVector(vl, lat2 / lat);
        S.slip = lerp(S.slip, lat2 + (1 - eff) * dl / dt * 0.15, 0.2);
        S.carve = lerp(S.carve, clamp(dl / dt / 6, 0, 1) * eff, 0.2);
      } else { S.slip *= 0.8; S.carve *= 0.9; }
      if (backw && vf > 0.5 && sp < 4 && !steer) S.yaw += wrapPi(Math.atan2(S.v.x, S.v.z) - S.yaw) * Math.min(1, dt * 1.5);
      const spd = S.v.length();
      if (spd > 1e-3) {
        const fresh = sky.st.p.snow * 0.01;
        const icy = onPiste ? icyAt(S.p.x, S.p.z) : 0, mu = ice ? 0.022 : road ? 0.3 : onPiste ? lerp(0.045 + fresh, 0.03, icy) : 0.075, cda = lerp(0.6, 0.27, S.tuck) + (input.back ? 0.25 : 0);
        rel.subVectors(S.v, wind); const rs = rel.length(), along = rel.dot(S.v) / spd;
        let dec = mu * G * Math.max(n.y, 0.2) + 0.5 * 1.2 * cda / 80 * rs * along + S.deep * (0.0016 * spd * spd + 0.6);
        if (input.back) dec += 5.5; dec += Math.min(S.slip, 4) * (pipe ? 0.12 : 0.35);
        S.v.multiplyScalar(Math.max(0, spd - dec * dt) / spd);
      }
      if (input.fwd && spd < 5 && !input.back) S.v.addScaledVector(f, backw ? -1.8 * dt : 1.8 * dt);
      S.p.addScaledVector(S.v, dt);
      const gh = hAt(S.p.x, S.p.z), gap = S.p.y - gh, aReq = gap > 0 ? 2 * gap / (dt * dt) : 0;
      S.aReq = lerp(S.aReq, aReq, 0.35);
      if (input.jump && !S.jumpHeld) { takeoff(); S.v.addScaledVector(n, 4.6); S.jumpHeld = true; ui.tutorial('air'); }
      else if (gap > 0.03 && S.aReq > G * n.y * 1.05 && spd > 6) {
        takeoff();
        if (pipe) { const [, pv2] = toPark(S.p.x, S.p.z), out = S.v.dot(PR3) * Math.sign(pv2 - PIPE.v); if (out > 0) S.v.addScaledVector(PR3, -Math.sign(pv2 - PIPE.v) * out * 1.15); }
      }
      else { S.p.y = gh; if (S.park) trailNormal(S.p.x, S.p.z, S.v.x, S.v.z, n); else normalAt(S.p.x, S.p.z, n); const s0 = S.v.length(); S.v.addScaledVector(n, -S.v.dot(n)); const s1 = S.v.length(); if (s1 > 1e-4) S.v.multiplyScalar(lerp(s1, s0, 0.985) / s1); }
      const sprayAmt = (input.back ? 1 : 0) + clamp(S.slip / 3, 0, 1) + S.deep * clamp(spd / 20, 0, 1.2);
      if (spd > 3 && sprayAmt > 0.05) { const rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw), side = steer >= 0 ? -1 : 1, nE = Math.min(9, sprayAmt * spd * 0.9 * dt * 30);
        for (let i = 0; i < nE; i++) { const f = Math.random() - 0.3, big = S.deep > 0.3 || input.back;
          emit(S.p.x + rx * 0.25 * side + Math.sin(S.yaw) * f * 0.6, S.p.y + 0.05, S.p.z + rz * 0.25 * side + Math.cos(S.yaw) * f * 0.6,
            S.v.x * 0.4 + rx * side * (1.5 + Math.random() * 2.5) + (Math.random() - .5) * 1.5, 0.8 + Math.random() * (2 + S.deep * 2.5), S.v.z * 0.4 + rz * side * (1.5 + Math.random() * 2.5) + (Math.random() - .5) * 1.5,
            big ? 0.2 : 0.12, big ? 0.8 + Math.random() * 0.9 : 0.45 + Math.random() * 0.5); } }
      S.trackD += spd * dt; if (S.trackD > 0.8 && S.mode === 'ski' && !S.air) { S.trackD = 0; addTrack(false); }
    }
    if (!input.jump) S.jumpHeld = false;
    const [pu, pv] = toPark(S.p.x, S.p.z); S.park = pu > -10 && pu < PL + 10 && Math.abs(pv) < PH + 10;
    if (S.park && S.mode === 'ski') tryRail();
    if (S.p.x < 20 || S.p.x > WX - 20 || S.p.z < 20 || S.p.z > WZ - 20) { S.p.x = clamp(S.p.x, 20, WX - 20); S.p.z = clamp(S.p.z, 20, WZ - 20); S.v.multiplyScalar(-0.3); }
    if (S.mode === 'ski') {
      if (treeHit(S.p.x, S.p.z, S.p.y)) { if (S.v.length() > 4.5) crash('Rakt in i en gran!'); else S.v.multiplyScalar(-0.2); }
      const b = bodyHit(S.p.x, S.p.z, S.p.y + 0.5);
      if (b) { if (S.v.length() > 5) crash(b.kind === 'hus' ? 'In i en husvägg!' : 'In i liftstationen!'); else { S.p.addScaledVector(S.v, -dt * 1.5); S.v.multiplyScalar(-0.2); } }
      for (const t of towerList) { const dx = S.p.x - t[0], dz = S.p.z - t[1]; if (dx * dx + dz * dz < t[2] * t[2] + 0.1) { if (S.v.length() > 4) crash('In i en liftstolpe!'); else S.v.multiplyScalar(-0.3); break; } }
      if (crowd && crowd.hit(S.p, S.v)) crash('Krock med en annan åkare!');
    }
  }

  // ================= kamera =================
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camDir = new THREE.Vector3(0, 0, 1);
  function updateCamera(dt) {
    const sp = S.v.length(); tmp.set(S.v.x, 0, S.v.z);
    const want = (sp > 2 && tmp.length() > 1 && S.mode !== 'lift') ? tmp.normalize() : _v.set(Math.sin(S.yaw), 0, Math.cos(S.yaw));
    camDir.lerp(want, 1 - Math.exp(-dt * (S.air ? 1.5 : 3))).normalize();
    const dist = [8.5, 4.6, 0][camMode], hgt = [3.4, 2, 1.65][camMode];
    let target;
    if (S.mode === 'lift') { const yw = S.yaw, ox = Math.cos(yw), oz = -Math.sin(yw); target = tmp.copy(S.p).addScaledVector(camDir, -10).add(_v.set(ox * 9, 4, oz * 9)); }
    else target = tmp.copy(S.p).addScaledVector(camDir, -dist).setY(S.p.y + hgt);
    if (camMode === 2 && S.mode !== 'lift') target.addScaledVector(camDir, 0.3);
    for (let i = 0; i < 6 && bodyHit(target.x, target.z, target.y); i++) target.lerp(_c.set(S.p.x, S.p.y + 1.7, S.p.z), 0.35);
    const minY = hAt(target.x, target.z) + 1.4; if (target.y < minY) target.y = minY;
    if (camInit) { camPos.copy(target); camInit = false; } else camPos.lerp(target, camMode === 2 ? 1 : 1 - Math.exp(-dt * (SET.motion ? 7 : 4)));
    camera.position.copy(camPos);
    camLook.copy(S.p).addScaledVector(camDir, camMode === 2 ? 20 : 4.5); camLook.y += camMode === 2 ? 0.6 : 1.3; camera.lookAt(camLook);
    camera.fov = lerp(camera.fov, SET.motion ? 60 + clamp(sp / 35, 0, 1) * 14 : 62, 0.05); camera.updateProjectionMatrix();
    // fartkänsla: ett litet skak i hög fart och en dipp vid landning (bara om rörelseeffekter är på)
    if (SET.motion && S.mode === 'ski' && !S.air) { const sh = clamp((sp - 12) / 25, 0, 1) * (camMode === 2 ? 0.006 : 0.014), tt = clockT;
      camera.position.y += (Math.sin(tt * 31) * 0.5 + Math.sin(tt * 17.3 + 1) * 0.5) * sh - Math.sin(Math.min(1, S.landK || 0) * Math.PI) * 0.18;
      camera.position.x += Math.sin(tt * 23.7) * sh * 0.6; }
    const tx = Q.shadowR * 2 / Q.shadow; sun.target.position.set(Math.round(S.p.x / tx) * tx, Math.round(S.p.y / tx) * tx, Math.round(S.p.z / tx) * tx); sun.position.copy(sun.target.position).addScaledVector(sky.SUN, 400);
    sk.root.visible = (camMode !== 2 || S.mode === 'crash') && !(S.mode === 'lift' && (S.lift.type === 'gondola' || S.lift.type === 'cable_car' || S.lift.type === 'funicular'));
  }

  // ================= pose =================
  const qb = new THREE.Quaternion(), mb = new THREE.Matrix4(), right = new THREE.Vector3(), upv = new THREE.Vector3();
  function pose(dt, time) {
    sk.root.position.copy(S.p);
    Object.values(rideCar).forEach(m => m.visible = false);
    const k = 1 - Math.exp(-dt * 12);
    if (S.mode === 'lift') {
      const l = S.lift;
      if (l.type === 'chair_lift') { const car = rideCar.chair; car.visible = true; car.position.copy(S.p); car.position.y += 0.45; car.rotation.set(0, S.yaw, 0); }
      sk.root.quaternion.setFromAxisAngle(_up, S.yaw); sk.pivot.rotation.set(0, 0, 0); sk.body.rotation.set(0, 0, 0); sk.lean.rotation.set(0, 0, 0);
      sk.animate(dt, { crouch: 0.2, tuck: 0, time, speed: 0, steer: 0, ground: !!(l.drag || l.ground), sitting: !(l.drag || l.ground), drag: !!l.drag, groundH: hAt }); return;
    }
    sk.root.position.y += hMesh(S.p.x, S.p.z) - hAt(S.p.x, S.p.z) - S.deep * 0.14;
    normalAt(S.p.x, S.p.z, n);
    upv.copy(S.air ? S.airUp : S.mode === 'grind' ? _up : n);
    f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); f.addScaledVector(upv, -f.dot(upv)).normalize();
    right.crossVectors(upv, f).normalize(); mb.makeBasis(right, upv, f); qb.setFromRotationMatrix(mb);
    sk.root.quaternion.slerp(qb, S.mode === 'grind' || S.air ? 1 : 1 - Math.exp(-dt * 14));
    const steer = clamp(input.l - input.r + input.stick, -1, 1), sp = S.v.length();
    if (S.mode === 'crash') { sk.pivot.rotation.x += dt * 7; sk.pivot.rotation.z += dt * 3; sk.animate(dt, { crouch: 0.5, tuck: 0, time, speed: sp, steer: 0, flail: true, ground: false, groundH: hAt }); return; }
    sk.pivot.rotation.x = S.air ? S.pitch : lerp(wrapPi(sk.pivot.rotation.x), 0, k); sk.pivot.rotation.z = lerp(wrapPi(sk.pivot.rotation.z), 0, k);
    sk.body.rotation.x = lerp(sk.body.rotation.x, S.air || S.mode === 'grind' ? 0 : Math.asin(clamp(f.y, -1, 1)) * 0.8, k);
    sk.body.rotation.z = lerp(sk.body.rotation.z, S.air || S.mode === 'grind' ? 0 : -Math.asin(clamp(right.y, -1, 1)) * 0.6, k);
    const flipping = S.air && Math.abs(S.pitchRate) > 1.5, grabbing = S.air && input.jump && S.airT > 0.15;
    // landning: benen fjädrar in efter hur hårt man tog i marken och reser sig sedan; fart och sladd gör stansen lägre
    S.landK = Math.max(0, (S.landK || 0) - dt * 2.2);
    const crouch = Math.max(S.tuck, input.back && !S.air ? 0.42 : 0.15 + clamp((sp - 8) / 30, 0, 1) * 0.12, S.air ? 0.45 : 0, flipping || grabbing ? 0.95 : 0, S.mode === 'grind' ? 0.4 : 0, S.air ? 0 : Math.sin(Math.min(1, S.landK) * Math.PI * 0.5) * 0.85);
    sk.lean.rotation.z = lerp(sk.lean.rotation.z, S.air || S.mode === 'grind' ? 0 : -steer * clamp(sp / 14, 0, 1) * 0.62, 1 - Math.exp(-dt * 6));
    sk.lean.rotation.y = lerp(sk.lean.rotation.y, input.back && sp > 2 && !S.air ? (steer >= 0 ? 0.9 : -0.9) : 0, 1 - Math.exp(-dt * 8));
    sk.animate(dt, { crouch, tuck: S.air ? 0 : S.tuck, grab: grabbing, balance: S.mode === 'grind', time, speed: sp, steer, ground: !S.air && S.mode !== 'grind', groundH: hAt, onPlant });
  }
  // ================= tid, gränssnitt, folk =================
  const timeModes = { morgon: 8.75, formiddag: 10.5, middag: 12.25, eftermiddag: 14.5, kvall: 17.6 };
  function applyTimeSetting() { if (SET.time === 'auto') sky.st.rate = 20; else { sky.st.rate = 0; sky.st.clock = timeModes[SET.time] || 10.5; } }
  function applyWeatherSetting() { sky.setWeather(SET.weather, true); }
  sky.seedDay(Math.floor(Date.now() / 86400000)); sky.st.clock = 9.25; applyTimeSetting(); applyWeatherSetting();
  let started = false;
  const W = { THREE, scene, camera, shuttleS, data, RUNS, LINKS, lifts, hAt, hLin, normalAt, pisteAt, nearestRun, WX, WZ, S, sky, progress, audio, store, SET, saveSet, QUAL, qKey, Q, COLORS, LEVEL, fmtTime, fmtNum, coarse,
    landPx, tradPx, lidx, aoAt, fromPark, toPark, PK, lerp, clamp, rng,
    actions: { startRun, startPark, startAt, startLift, applyTimeSetting, applyWeatherSetting, setQuality: k => { store.set('are-q', k); location.reload(); }, resume: () => {} },
    get started() { return started; }, set started(v) { started = v; } };
  mark('före ui');
  const ui = createUI(W); mark('ui');
  crowd = createCrowd(W); W.crowdQ = l => crowd.queueLen(l); mark('folk');

  // ================= huvudloop =================
  let last = performance.now(), simTime = 0, hudT = 0, nearT = 0, lastPrompt = null, statusT = 0, tileT = 0, wxT = 0, dayEnded = false;
  const lastP = new THREE.Vector3();
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000)); last = Math.max(last, now);
    update(dt);
    if (composer) composer.render(dt); else renderer.render(scene, camera);
  }
  let clockT = 0;
  function update(dt) {
    clockT += dt; U.time.value = clockT;
    const running = !ui.isOpen() && !api.freeze;
    if (running) {
      simTime += dt; lastP.copy(S.p);
      const steps = Math.ceil(dt / (1 / 120)); for (let i = 0; i < steps; i++) physics(dt / steps);
      const ds = Math.hypot(S.p.x - lastP.x, S.p.z - lastP.z), dh = S.p.y - lastP.y;
      if (ds < 50) { progress.tick(dt, { mode: S.mode, ds: S.mode === 'lift' ? 0 : ds, dh: S.mode === 'lift' ? 0 : dh, speed: S.mode === 'lift' ? 0 : S.v.length(), h: S.p.y }); if (S.mode !== 'lift') { day.dist += ds; if (dh < 0) day.vert -= dh; day.top = Math.max(day.top, S.v.length() * 3.6); } }
      ui.tick(dt, input);
      S.crumbT += dt; if (S.crumbT > 0.5 && S.mode === 'ski' && !S.air && S.v.length() > 1) { S.crumbT = 0; S.crumbs.push([S.p.x, S.p.z, S.yaw]); if (S.crumbs.length > 60) S.crumbs.shift(); }
      if (S.armed && S.mode === 'ski') {
        const r = S.armed, d0 = Math.hypot(S.p.x - r.pts[0][0], S.p.z - r.pts[0][1]);
        if (d0 > 14 && d0 < 60 && nearestRun(S.p.x, S.p.z, 25)?.r === r) { S.timing = true; S.run = r; S.t0 = simTime; S.armed = null; S.offT = 0; S.ghostRec = [[S.p.x, S.p.z]]; S.ghostT = 0; timerEl.style.display = 'block'; const b = progress.P.best[r.key]; setChip(r, LEVEL[r.color] + (b ? ' · rekord ' + fmtTime(b) : '')); if (ghostPath) ghost.visible = true; }
        else if (d0 >= 240) S.armed = null;
      }
      if (S.timing) {
        const r = S.run, t = simTime - S.t0; timerEl.textContent = fmtTime(t); const e = r.pts[r.pts.length - 1];
        S.ghostT += dt; if (S.ghostT >= 0.1) { S.ghostT -= 0.1; S.ghostRec.push([S.p.x, S.p.z]); }
        if (ghostPath) { const fi = t * 10, i0 = Math.min(ghostPath.length - 1, Math.floor(fi)), i1 = Math.min(ghostPath.length - 1, i0 + 1), a = fi - Math.floor(fi), gx = lerp(ghostPath[i0][0], ghostPath[i1][0], a), gz = lerp(ghostPath[i0][1], ghostPath[i1][1], a); ghost.position.set(gx, hAt(gx, gz), gz); ghost.rotation.y = Math.atan2(ghostPath[i1][0] - ghostPath[i0][0], ghostPath[i1][1] - ghostPath[i0][1]); }
        if (Math.hypot(S.p.x - e[0], S.p.z - e[1]) < 35) {
          const res = progress.onRunFinish(r, t); day.runs.add(r.key);
          if (res.rec) progress.saveGhost(r, S.ghostRec);
          stopTiming('I mål · ' + fmtTime(t)); audio.fx[res.rec ? 'ach' : 'ok']();
          toast('Mål! ' + fmtTime(t), res.rec ? (res.prev ? 'Nytt rekord, ' + (res.prev - t).toFixed(1).replace('.', ',') + ' s snabbare' : 'Första tiden i ' + r.name) : 'Rekord ' + fmtTime(progress.P.best[r.key]) + ' (+' + (t - progress.P.best[r.key]).toFixed(1).replace('.', ',') + ' s)', 4);
          ui.refresh();
        } else if ((nearT += dt) > 0.25) {
          nearT = 0; let md = 1e9; for (let k = 0; k < r.pts.length; k += 2) md = Math.min(md, Math.hypot(r.pts[k][0] - S.p.x, r.pts[k][1] - S.p.z));
          S.offT = md > 110 ? S.offT + 0.25 : 0; if (S.offT > 3) { stopTiming('Diskad'); toast('Utanför banan', 'Tidtagningen stoppad'); }
          if (ghostPath) { let gi = 0, gd = 1e9; for (let k = 0; k < ghostPath.length; k += 3) { const d = Math.hypot(ghostPath[k][0] - S.p.x, ghostPath[k][1] - S.p.z); if (d < gd) { gd = d; gi = k; } } if (gd < 40) { const diff = t - gi / 10; splitEl.style.display = 'block'; splitEl.textContent = (diff > 0 ? '+' : '−') + Math.abs(diff).toFixed(1).replace('.', ','); splitEl.className = diff > 0 ? 'behind' : 'ahead'; } }
        }
      }
      // utforskning och vilken backe man åker i
      if ((statusT += dt) > 0.25) {
        statusT = 0;
        const nr = S.mode === 'ski' && !S.air ? nearestRun(S.p.x, S.p.z, 6) : null;
        if (S.mode === 'ski' && !S.air && S.v.length() > 2) runsAt(S.p.x, S.p.z, 4, o => { if (S.v.x * o.dirx + S.v.z * o.dirz > 0) progress.visitSeg(o.r, o.along); });
        const [pu, pv] = toPark(S.p.x, S.p.z), inPark = pu > -6 && pu < PL + 6 && Math.abs(pv) < PH + 6;
        const on = inPark ? 'park' : nr ? nr.r : null;
        if (on !== S.onRun && !S.timing && !S.armed && S.mode === 'ski') { S.onRun = on; if (on === 'park') setChip({ color: 'park', name: 'Snowpark' }, 'Hopp till vänster · rails till höger · halfpipe nederst'); else if (on) setChip(on, LEVEL[on.color] + ' · ' + Math.round(progress.explFrac(on) * 100) + ' % utforskad'); }
        updateLiftStatus();
      }
      nearLift = null;
      if (S.mode === 'ski' && !S.air) { let bd = 1e9; for (const l of lifts) { const d = Math.hypot(S.p.x - l.a[0], S.p.z - l.a[1]) - (l === S.prefLift ? 15 : 0); if (d < (l.drag || l.ground ? 18 : 30) && d < bd) { bd = d; nearLift = l; } } }
      if (S.prefLift && Math.hypot(S.p.x - S.prefLift.a[0], S.p.z - S.prefLift.a[1]) > 80) S.prefLift = null;
      const act = S.mode === 'lift' ? 'för att hoppa fram till toppen' : nearLift && nearLift.open ? 'för att åka ' + nearLift.label : '';
      const pr = act ? 'A' + act : nearLift ? 'I' + nearLift.label + ': ' + nearLift.why.toLowerCase() : '';
      if (pr !== lastPrompt) { lastPrompt = pr; promptEl.style.display = pr ? 'block' : 'none'; promptEl.textContent = '';
        if (act) { const b = document.createElement('b'); b.textContent = coarse ? 'LIFT' : 'E'; promptEl.append('Tryck ', b, ' ' + act); } else if (pr) promptEl.append(pr.slice(1));
        bLift.style.display = act ? 'block' : 'none'; }
      updateTrees(S.p.x, S.p.z, false);
      if (SET.time === 'auto' && sky.st.clock > 17.5 && !dayEnded) { dayEnded = true; ui.dayOver({ dist: day.dist, vert: day.vert, top: day.top, runs: day.runs.size, lifts: day.lifts }); }
    }
    if ((tileT += dt) > 0.2) { tileT = 0; updateTiles(camera.position.x, camera.position.z); }
    { const drag = Math.exp(-dt * 2.2);
      for (let i = 0; i < SPN; i++) if (spLife[i] > 0) { spLife[i] -= dt; const k = 1 - spLife[i] / spMax[i];
        spVel[i * 3] *= drag; spVel[i * 3 + 2] *= drag; spVel[i * 3 + 1] = spVel[i * 3 + 1] * drag - 4.5 * dt * (1 - k * 0.7);
        spPos[i * 3] += spVel[i * 3] * dt; spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt; spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;
        spA[i] = Math.min(1, k * 8) * (1 - k) ** 1.3 * 0.62; spS[i] = spS0[i] * (1 + k * 5);
        if (spLife[i] <= 0) { spPos[i * 3 + 1] = -9999; spA[i] = 0; } }
      spGeo.attributes.aA.needsUpdate = true; spGeo.attributes.aS.needsUpdate = true;
      const sv = sky.SUN.y > 0 ? 1 : 0.45; spU.uLit.value.setRGB(0.92 * sv + 0.5 * (1 - sv), 0.94 * sv + 0.55 * (1 - sv), 0.98 * sv + 0.7 * (1 - sv)).multiplyScalar(1 - U.night.value * 0.8);
      spU.uPx.value = renderer.domElement.height * 0.5 / Math.tan(camera.fov * Math.PI / 360); }
    updateSmoke(dt, camera.position.x, camera.position.z);
    spGeo.attributes.position.needsUpdate = true;
    dustMat.opacity = (1 - sky.st.p.cover) * (1 - U.night.value);
    if (dustMat.opacity > 0.05) { for (let i = 0; i < SFN; i++) { let y = sf[i * 3 + 1] - dt * 0.35; if (y < 0) y += 50; sf[i * 3 + 1] = y; sf[i * 3] += Math.sin(simTime * 0.5 + i) * dt * 0.3; } sfGeo.attributes.position.needsUpdate = true; }
    dust.position.set(Math.floor(camera.position.x / 100) * 100, camera.position.y - 20, Math.floor(camera.position.z / 100) * 100);
    for (const l of lifts) { l.tPrev = l.t; if (l.open && running) l.t += dt; }
    animateLifts(camera.position.x, camera.position.z, dt); if (crowd) crowd.update(running ? dt : 0, simTime);
    pose(dt, simTime); if (!api.camHold) updateCamera(dt); sky.update(dt, camera, running);
    uDet.value.set(camera.position.x, detLimit, camera.position.z); uFresh.value += (clamp(sky.st.p.snow, 0, 1) * 0.22 - uFresh.value) * Math.min(1, dt * 0.05);
    { const wv = sky.wind(700), ws = Math.min(1.6, Math.hypot(wv.x, wv.z) / 10); uWindV.value.set(wv.x, wv.z).normalize().multiplyScalar(ws); }
    { const c = sky.st.clock, open = c >= 8.75 && c < 19, t = open ? clamp((c - 9) / 6.5, 0, 1) : 0; uGroom.value.x = open ? 1 - 0.6 * t : 1; uGroom.value.y = open ? 0.05 + 0.8 * t : 0; }
    if ((hudT += dt) > 0.08) { hudT = 0; spdEl.firstChild.nodeValue = S.mode === 'lift' ? 0 : Math.round(S.v.length() * 3.6); altEl.textContent = fmtNum(S.p.y) + ' m ö.h.'; ui.drawMini(); }
    if ((wxT += dt) > 1) { wxT = 0; wxEl.textContent = sky.fmtClock() + ' · ' + sky.weatherName() + ' · ' + Math.round(sky.st.p.wind) + ' m/s'; }
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) toastEl.style.opacity = 0; }
    if (audio.ready()) {
      const spd = S.mode === 'ski' || S.mode === 'grind' ? S.v.length() : 0; let ln = 0;
      for (const l of lifts) { if (l.ground || !l.open) continue; const d = Math.min(Math.hypot(S.p.x - l.a[0], S.p.z - l.a[1]), Math.hypot(S.p.x - l.b[0], S.p.z - l.b[1])); if (d < 80) ln = Math.max(ln, 1 - d / 80); }
      const pv = pisteAt(S.p.x, S.p.z);
      // skog inom ungefär 40 m (för suset i träden)
      let fo = 0; for (let k = 0; k < 5; k++) { const a = k * 1.2566; fo += forestAt(S.p.x + Math.cos(a) * 35 * (k ? 1 : 0), S.p.z + Math.sin(a) * 35 * (k ? 1 : 0)); } fo /= 5;
      audio.update({ speed: spd, air: S.air, ground: S.mode === 'ski' && !S.air, slip: S.slip, brake: input.back && spd > 2, carve: S.carve, grind: S.mode === 'grind', lift: S.mode === 'lift' && !S.lift.ground ? 1 : 0, liftNear: running ? ln : 0, wind: sky.st.p.wind * (S.p.y > 900 ? 1 : 0.6),
        deep: clamp(S.deep * 2, 0, 1), ice: waterAt(S.p.x, S.p.z) || (pv > 0.4 && icyAt(S.p.x, S.p.z) > 0.5), cord: pv > 0.4 ? uGroom.value.x * clamp(1 - uFresh.value * 3, 0, 1) : 0, forest: fo, steer: clamp(input.l - input.r + input.stick, -1, 1) });
    }
  }
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); } ui.resize(); }
  addEventListener('resize', resize); resize();
  W.newDay = () => { dayEnded = false; Object.assign(day, { dist: 0, vert: 0, top: 0, runs: new Set(), lifts: 0 }); sky.seedDay(Math.floor(Math.random() * 1e6)); sky.st.clock = 8.6; applyWeatherSetting(); };
  const kab = lifts.find(l => l.type === 'cable_car') || lifts[0];
  const st = RUNS.find(r => r.name.startsWith('Störtloppet')) || RUNS[0];
  placeAt(st.pts[0][0], st.pts[0][1], Math.atan2(st.pts[3][0] - st.pts[0][0], st.pts[3][1] - st.pts[0][1])); S.run = st; setChip(st, 'Välj backe');
  updateScore(); loadEl.remove(); ui.show();
  const api = window.__are = { scene, tiles, marks, step: dt => update(dt), freeze: false, S, input, placeAt, setCam: m => { camMode = m; }, camera, startRun, startPark, startLift, startAt, data, lifts, RUNS, toPark, fromPark, hAt, press, release, sky, progress, ui, crowd: () => crowd, nearestRun, useLift, kab, pisteAt, hBase, renderer,
    sim: t => { for (let i = 0; i < t * 120; i++) { physics(1 / 120); if (i % 60 === 0) updateTrees(S.p.x, S.p.z, false); } } };
  requestAnimationFrame(t => { frame(t); mark('första bild'); });
}
main().catch(e => { showErr('Kunde inte starta: ' + e.message); console.error(e); });

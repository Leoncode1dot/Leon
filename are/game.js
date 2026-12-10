// Åre skidspel — riktig höjddata (Terrarium DEM) och riktigt marktäcke (ESA WorldCover 2021).
// Backarnas och liftarnas lägen är ungefärliga, snowparken är påhittad.
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = s => document.querySelector(s);
const errBox = $('#err');
const showErr = m => { errBox.style.display = 'block'; errBox.textContent = m; };
addEventListener('error', e => showErr('Fel: ' + e.message));
const coarse = matchMedia('(pointer: coarse)').matches;
if (coarse) document.documentElement.classList.add('coarse');

const COLORS = { green: '#2a9d48', blue: '#1f6fd1', red: '#d9302c', black: '#141414', park: '#f08a1c' };
const LEVEL = { green: 'Grön', blue: 'Blå', red: 'Röd', black: 'Svart' };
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
  high: { dpr: 2, msaa: 4, post: true, shadow: 4096, shadowR: 70, nearR: 560, farR: 2600, maxNear: 16000, maxFar: 70000, flakes: 1600, treeShadow: true },
  medium: { dpr: 1.5, msaa: 2, post: true, shadow: 2048, shadowR: 55, nearR: 400, farR: 1700, maxNear: 9000, maxFar: 32000, flakes: 900, treeShadow: true },
  low: { dpr: 1, msaa: 0, post: false, shadow: 1024, shadowR: 40, nearR: 260, farR: 1000, maxNear: 4000, maxFar: 12000, flakes: 400, treeShadow: false }
};
let qKey = store.get('are-q', coarse ? 'medium' : 'high'); if (!QUAL[qKey]) qKey = 'medium';
const Q = QUAL[qKey];
const best = store.get('are-best', {}) || {};

const loadEl = $('#load');
async function main() {
  const names = ['are.json', 'terrain.png', 'outer.png', 'land.png', 'light.png', 'outer_land.png', 'outer_light.png'];
  let got = 0;
  const tick = () => { got++; loadEl.textContent = 'Laddar Åreskutan … ' + Math.round(got / names.length * 100) + ' %'; };
  const fetchBmp = async u => { const r = await fetch(u); if (!r.ok) throw new Error(u + ' ' + r.status); const b = await r.blob(); const bm = await createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }); tick(); return bm; };
  const fontsReady = Promise.race([document.fonts ? document.fonts.load('800 70px "Barlow Condensed"').catch(() => 0) : 0, new Promise(r => setTimeout(r, 2000))]);
  const [data, bTer, bOut, bLand, bLight, bOLand, bOLight] = await Promise.all([
    fetch('are.json').then(r => r.json()).then(j => { tick(); return j; }),
    fetchBmp('terrain.png'), fetchBmp('outer.png'), fetchBmp('land.png'), fetchBmp('light.png'), fetchBmp('outer_land.png'), fetchBmp('outer_light.png')
  ]);
  await fontsReady;
  const pixels = bm => { const c = document.createElement('canvas'); c.width = bm.width; c.height = bm.height; const g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(bm, 0, 0); return g.getImageData(0, 0, bm.width, bm.height).data; };
  const linTex = t => { t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t; };
  // marktäcke: R skog, G bebyggt, B berg, A vatten (B=255 i filen betyder vatten)
  const landTexFrom = (px, w) => { const a = new Uint8Array(px.length); for (let i = 0; i < px.length; i += 4) { const wat = px[i + 2] === 255; a[i] = px[i]; a[i + 1] = px[i + 1]; a[i + 2] = wat ? 0 : px[i + 2]; a[i + 3] = wat ? 255 : 0; } return linTex(new THREE.DataTexture(a, w, w)); };

  // ================= höjder =================
  const M = data.meta, NX = M.nx, NZ = M.nz, SP = M.sp, WX = (NX - 1) * SP, WZ = (NZ - 1) * SP, LAKE = M.lake;
  const tp = pixels(bTer), HG = new Float32Array(NX * NZ);
  for (let i = 0; i < NX * NZ; i++) HG[i] = M.base + (tp[i * 4] * 256 + tp[i * 4 + 1]) / M.scale;
  const OM = M.outer, op = pixels(bOut), OHG = new Float32Array(OM.n * OM.n);
  for (let i = 0; i < OM.n * OM.n; i++) OHG[i] = OM.base + (op[i * 4] * 256 + op[i * 4 + 1]) / OM.scale;
  const hv = (i, j) => HG[clamp(j, 0, NZ - 1) * NX + clamp(i, 0, NX - 1)];
  function hLin(x, z) { const fx = clamp(x / SP, 0, NX - 1.001), fz = clamp(z / SP, 0, NZ - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j; return Math.max(LAKE, lerp(lerp(hv(i, j), hv(i + 1, j), tx), lerp(hv(i, j + 1), hv(i + 1, j + 1), tx), tz)); }
  const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  function hBase(x, z) { const fx = clamp(x / SP, 0, NX - 1.001), fz = clamp(z / SP, 0, NZ - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j; const r = k => cr(hv(i - 1, j + k), hv(i, j + k), hv(i + 1, j + k), hv(i + 2, j + k), tx); return Math.max(cr(r(-1), r(0), r(1), r(2), tz), LAKE); }

  // ================= marktäcke & ljus (CPU) =================
  const LW = bLand.width, landPx = pixels(bLand), lightPx = pixels(bLight);
  const lidx = (x, z) => (clamp((z / WZ * LW) | 0, 0, LW - 1) * LW + clamp((x / WX * LW) | 0, 0, LW - 1)) * 4;
  const forestAt = (x, z) => landPx[lidx(x, z)] / 255, builtAt = (x, z) => landPx[lidx(x, z) + 1] / 255;
  const waterAt = (x, z) => landPx[lidx(x, z) + 2] === 255;

  // ================= snowpark =================
  const PK = data.park, PO = PK.origin, PD = PK.dir, PR = [-PD[1], PD[0]], PL = PK.len, PH = PK.half;
  const toPark = (x, z) => { const dx = x - PO[0], dz = z - PO[1]; return [dx * PD[0] + dz * PD[1], dx * PR[0] + dz * PR[1]]; };
  const fromPark = (u, v) => [PO[0] + PD[0] * u + PR[0] * v, PO[1] + PD[1] * u + PR[1] * v];
  // plan anpassat till sluttningen (preparerad park)
  let plane;
  { const s = [[0, 0, 0], [0, 0, 0], [0, 0, 0]], b = [0, 0, 0];
    for (let u = 0; u <= PL; u += 10) for (let v = -PH; v <= PH; v += 6) { const [x, z] = fromPark(u, v), h = hBase(x, z), r = [1, u, v]; for (let i = 0; i < 3; i++) { b[i] += r[i] * h; for (let k = 0; k < 3; k++) s[i][k] += r[i] * r[k]; } }
    const det = m => m[0][0] * (m[1][1] * m[2][2] - m[1][2] * m[2][1]) - m[0][1] * (m[1][0] * m[2][2] - m[1][2] * m[2][0]) + m[0][2] * (m[1][0] * m[2][1] - m[1][1] * m[2][0]);
    const D = det(s); plane = [0, 1, 2].map(c => det(s.map((row, i) => row.map((val, k) => k === c ? b[i] : val))) / D);
    plane[2] = 0; } // parken är plan i sidled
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
  const PIPE = { u0: 300, u1: 470, v: 0, F: 4, R: 4.2 };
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
    for (const r of RAMPS) {
      const s = u - r.u; if (s < 0 || s > r.L + 0.8) continue;
      const h = s <= r.L ? r.H * (s / r.L) ** 1.5 : r.H * (1 - (s - r.L) / 0.8);
      f += h * latFade(v - r.v, 1.1, 0.8);
    }
    if (u > PIPE.u0 && u < PIPE.u1) {
      const m = smooth(PIPE.u0, PIPE.u0 + 22, u) * (1 - smooth(PIPE.u1 - 22, PIPE.u1, u));
      const s = Math.abs(v - PIPE.v) - PIPE.F;
      let g = 0;
      if (s < 0) g = -PIPE.D; else if (s < PIPE.S) g = -PIPE.D + PIPE.R - Math.sqrt(PIPE.R * PIPE.R - s * s);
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
  const _n = new THREE.Vector3();
  function normalAt(x, z, out = _n) { const d = 0.6; return out.set(hAt(x - d, z) - hAt(x + d, z), 2 * d, hAt(x, z - d) - hAt(x, z + d)).normalize(); }
  // lutningen bakåt längs färdriktningen: hoppkanter jämnas inte ut innan man passerat dem
  function trailNormal(x, z, vx, vz, out) {
    const hs = Math.hypot(vx, vz); if (hs < 1) return normalAt(x, z, out);
    const dx = vx / hs, dz = vz / hs, rx = -dz, rz = dx, d = 0.35, hc = hAt(x, z);
    const sA = (hc - hAt(x - dx * d, z - dz * d)) / d, sL = (hAt(x + rx * d, z + rz * d) - hAt(x - rx * d, z - rz * d)) / (2 * d);
    return out.set(-(sA * dx + sL * rx), 1, -(sA * dz + sL * rz)).normalize();
  }
  function downhillYaw(x, z) { const n = normalAt(x, z, new THREE.Vector3()); return Math.atan2(n.x, n.z); }
  const inPipe = (x, z) => { const [u, v] = toPark(x, z); return u > PIPE.u0 && u < PIPE.u1 && Math.abs(v - PIPE.v) < PIPE.F + PIPE.S + 1.5; };

  // ================= pistmask (canvas) =================
  const MW = 1024, CX = WX / MW, CZ = WZ / MW;
  const pisteCv = document.createElement('canvas'); pisteCv.width = pisteCv.height = MW;
  const pg = pisteCv.getContext('2d', { willReadFrequently: true });
  pg.fillStyle = '#000'; pg.fillRect(0, 0, MW, MW); pg.lineCap = pg.lineJoin = 'round';
  const runW = r => r.color === 'green' ? 42 : r.color === 'black' ? 36 : 46;
  function strokePts(pts, w, col) { pg.strokeStyle = col; pg.lineWidth = w / CX; pg.beginPath(); pts.forEach((p, k) => k ? pg.lineTo(p[0] / CX, p[1] / CZ) : pg.moveTo(p[0] / CX, p[1] / CZ)); pg.stroke(); }
  pg.globalCompositeOperation = 'lighter'; pg.filter = 'blur(1.5px)';
  data.runs.forEach(r => strokePts(r.pts, runW(r), '#ff0000'));
  data.lifts.forEach(l => strokePts([l.a, l.b], 24, '#0000ff'));
  pg.fillStyle = '#ff0000'; pg.beginPath(); [[-8, -PH - 8], [PL + 8, -PH - 8], [PL + 8, PH + 8], [-8, PH + 8]].forEach(([u, v], k) => { const [x, z] = fromPark(u, v); k ? pg.lineTo(x / CX, z / CZ) : pg.moveTo(x / CX, z / CZ); }); pg.fill();
  pg.filter = 'none'; pg.globalCompositeOperation = 'source-over';
  const pd = pg.getImageData(0, 0, MW, MW).data;
  const midx = (x, z) => (clamp((z / CZ) | 0, 0, MW - 1) * MW + clamp((x / CX) | 0, 0, MW - 1)) * 4;
  const pisteAt = (x, z) => pd[midx(x, z)] / 255, liftAt = (x, z) => pd[midx(x, z) + 2] / 255;
  const pisteTex = new THREE.CanvasTexture(pisteCv); pisteTex.flipY = false; pisteTex.colorSpace = THREE.NoColorSpace;

  // ================= renderer & scen =================
  const canvas = $('#gl');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !Q.post, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, Q.dpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.95;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const SUN = new THREE.Vector3(...M.sun).normalize();
  const HOR = new THREE.Color().setRGB(0.5, 0.62, 0.8);
  scene.fog = new THREE.FogExp2(HOR.clone(), 0.000046);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.25, 90000);
  const landTex = landTexFrom(landPx, LW), oLandTex = landTexFrom(pixels(bOLand), bOLand.width);
  const lightTex = linTex(new THREE.Texture(bLight)), oLightTex = linTex(new THREE.Texture(bOLight));
  const black = new THREE.DataTexture(new Uint8Array(4), 1, 1); black.needsUpdate = true;
  const U = { time: { value: 0 } };

  // ---------- himmel ----------
  const NOISE_GLSL = `
    float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
    float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
      return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
    float fbm3(vec2 p){ return vn(p)*0.5 + vn(p*2.03+7.1)*0.27 + vn(p*4.1+3.3)*0.15 + vn(p*8.3+1.7)*0.08; }`;
  const skyMat = clouds => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: SUN }, time: U.time },
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec3 sun; uniform float time; ${NOISE_GLSL}
      void main(){ vec3 d = normalize(vD); float y = d.y; float sd = max(dot(d, sun), 0.);
        vec3 zen = vec3(0.035,0.11,0.36), hor = vec3(0.5,0.62,0.8), warm = vec3(1.0,0.66,0.38);
        float h = pow(clamp(y,0.,1.), 0.42);
        vec3 c = mix(hor, zen, h);
        c = mix(c, warm, pow(sd, 5.)*0.55*(1.-h));
        c += vec3(1.0,0.82,0.6)*pow(sd, 48.)*0.55;
        c += vec3(1.0,0.9,0.75)*smoothstep(0.99955,0.9998,sd)*40.;
        ${clouds ? `if (y > 0.0) {
          vec2 p = d.xz/(y+0.06)*1.3 + vec2(time*0.006, time*0.0025);
          float cl = fbm3(p);
          float cov = smoothstep(0.5, 0.78, cl) * smoothstep(0.0, 0.1, y);
          float cir = smoothstep(0.55,0.8, fbm3(vec2(p.x*0.6, p.y*3.)*0.7+11.)) * 0.35 * smoothstep(0.05,0.3,y);
          vec3 cc = mix(vec3(0.62,0.66,0.75), vec3(1.15,1.0,0.85), pow(sd,2.)*0.8+0.2);
          c = mix(c, cc, clamp(cov*0.9 + cir, 0., 1.)); }` : ''}
        if (y < 0.) c = mix(hor, hor*vec3(0.92,0.95,1.0), clamp(-y*3.,0.,1.));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(80000, 48, 24), skyMat(true)); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
  { const pm = new THREE.PMREMGenerator(renderer), es = new THREE.Scene(); es.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat(false)));
    scene.environment = pm.fromScene(es, 0.04, 0.1, 200).texture; pm.dispose(); }

  // ---------- ljus ----------
  const sun = new THREE.DirectionalLight(new THREE.Color().setRGB(1.0, 0.84, 0.66), 4.2);
  sun.castShadow = true; sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  Object.assign(sun.shadow.camera, { left: -Q.shadowR, right: Q.shadowR, top: Q.shadowR, bottom: -Q.shadowR, near: 1, far: 900 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = Q.shadowR * 2 / Q.shadow * 3;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xa9c4e8, 0xe8edf3, 0.3); scene.add(hemi);

  // ---------- gemensam ljuspåverkan: bakade bergsskuggor ----------
  const LIGHT_PARS = `uniform sampler2D lightTex; uniform vec4 tb;`;
  function bakedLight(sh, tex, bounds, aoAmt) {
    sh.uniforms.lightTex = { value: tex }; sh.uniforms.tb = { value: bounds };
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      { vec4 lt = texture2D(lightTex, (vWb.xz - tb.xy)/tb.zw);
        float sv = lt.r; reflectedLight.directDiffuse *= sv; reflectedLight.directSpecular *= sv;
        float ao = mix(1.0, lt.g, ${aoAmt.toFixed(2)}); reflectedLight.indirectDiffuse *= ao; reflectedLight.indirectSpecular *= ao; }`);
  }
  const WPOS_V = `
    #ifdef USE_INSTANCING
      vWb = (modelMatrix * instanceMatrix * vec4(transformed,1.0)).xyz;
    #else
      vWb = (modelMatrix * vec4(transformed,1.0)).xyz;
    #endif`;
  const innerB = new THREE.Vector4(0, 0, WX, WZ), outerB = new THREE.Vector4(OM.x0, OM.z0, (OM.n - 1) * OM.sp, (OM.n - 1) * OM.sp);
  function lit(mat, key, aoAmt = 0.6, extra) {
    mat.onBeforeCompile = sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWb;').replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + WPOS_V);
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vWb;\n' + LIGHT_PARS + NOISE_GLSL);
      bakedLight(sh, lightTex, innerB, aoAmt);
      if (extra) extra(sh);
    };
    mat.customProgramCacheKey = () => key;
    return mat;
  }

  // ---------- terrängmaterial ----------
  function terrainMat(o) {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.78, metalness: 0, envMapIntensity: 1.0 });
    const defs = (o.outer ? '#define OUTER\n' : '') + (o.hole ? '#define HOLE\n' : '') + (o.parkHole ? '#define PARKHOLE\n' : '') + (o.patch ? '#define PATCH\n' : '');
    if (o.patch) { m.polygonOffset = true; m.polygonOffsetFactor = -2; m.polygonOffsetUnits = -4; }
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, { landTex: { value: o.outer ? oLandTex : landTex }, pisteTex: { value: o.outer ? black : pisteTex }, innerB: { value: innerB },
        parkO: { value: new THREE.Vector2(PO[0], PO[1]) }, parkD: { value: new THREE.Vector2(PD[0], PD[1]) }, parkLH: { value: new THREE.Vector2(PL, PH) },
        farR: { value: o.outer ? 0 : Q.farR }, nearR: { value: o.outer ? 0 : Q.nearR } });
      sh.vertexShader = sh.vertexShader.replace('#include <common>', defs + '#include <common>\nvarying vec3 vWb; varying vec3 vNw;\n#ifdef PATCH\nattribute vec2 aPaint; varying vec2 vPaint;\n#endif')
        .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\n' + WPOS_V + '\nvNw = normalize(mat3(modelMatrix)*objectNormal);\n#ifdef PATCH\nvPaint = aPaint;\n#endif');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', defs + `#include <common>
        varying vec3 vWb; varying vec3 vNw; uniform sampler2D landTex; uniform sampler2D pisteTex; uniform vec4 innerB; uniform vec2 parkO; uniform vec2 parkD; uniform vec2 parkLH; uniform float farR; uniform float nearR;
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
        float pis = texture2D(pisteTex, vWb.xz / innerB.zw).r;
        #ifdef OUTER
          pis = 0.0;
        #endif
        #ifdef PATCH
          pis = 1.0;
        #endif
        float water = smoothstep(0.45, 0.6, lc.a);
        float rockF = lc.b * (1.0 - water);
        float dist = length(vWb - cameraPosition);
        vec3 N = normalize(vNw); float slope = 1.0 - N.y;
        float n1 = vn(vWb.xz*0.011), n2 = vn(vWb.xz*0.29), n3 = vn(vWb.xz*2.7);
        vec3 snow = vec3(0.9,0.925,0.97) * (0.955 + 0.045*n2) * (0.985 + 0.015*n3);
        vec2 fall = length(N.xz) > 0.01 ? normalize(N.xz) : vec2(0.,1.);
        float cord = sin(dot(vWb.xz, vec2(-fall.y, fall.x))*14.0);
        float nearF = 1.0 - smoothstep(4.0, 16.0, dist);
        vec3 groomed = vec3(0.94,0.955,0.985) * (1.0 - 0.04*cord*nearF);
        vec3 col = mix(snow, groomed, pis);
        float alp = smoothstep(1000., 1250., vWb.y);
        float rockA = smoothstep(0.42, 0.66, slope + (n1-.5)*0.22 + (n2-.5)*0.08);
        rockA = max(rockA, rockF * smoothstep(0.35, 0.75, n1*0.6 + n3*0.4 + 0.15));
        rockA = max(rockA, alp * smoothstep(0.66, 0.82, n1*0.7 + n3*0.3) * 0.5);
        rockA *= (1.0 - pis) * (1.0 - water);
        vec3 rock = mix(vec3(0.05,0.045,0.042), vec3(0.16,0.15,0.14), n2) * (0.8 + 0.4*n3);
        col = mix(col, rock, rockA);
        float fo = lc.r * (1.0 - pis) * (1.0 - water);
        col *= mix(1.0, 0.84, fo);
        col = mix(col, vec3(0.42,0.41,0.4)*(0.85+0.15*n3), lc.g * 0.45 * smoothstep(0.25, 0.75, n2 + lc.g*0.4) * (1.0 - pis));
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
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.55, pis*0.7), 0.22, water);')
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        { vec2 q = vWb.xz*0.07; float a = vn(q), bx = vn(q+vec2(0.04,0.)), bz = vn(q+vec2(0.,0.04));
          vec2 q2 = vWb.xz*0.6; float c = vn(q2), cx2 = vn(q2+vec2(0.05,0.)), cz2 = vn(q2+vec2(0.,0.05));
          vec3 pw = vec3(a-bx, 0., a-bz)*9.0*(1.0 - pis*0.7)*(1.0 - water)*(1.0 - smoothstep(600., 2500., dist)) + vec3(c-cx2, 0., c-cz2)*2.0*(1.0 - smoothstep(15.,60.,dist));
          normal = normalize(normal + (viewMatrix*vec4(pw,0.)).xyz); }`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        { vec2 cell = floor(vWb.xz*5.0); float hh = h21(cell);
          vec3 vd = normalize(cameraPosition - vWb);
          float tw = pow(max(0., sin(hh*80.0 + dot(vd, vec3(31.,17.,23.)))), 60.0);
          float dotm = 1.0 - smoothstep(0.08, 0.16, length(fract(vWb.xz*5.0) - 0.5));
          float svs = texture2D(lightTex, (vWb.xz - tb.xy)/tb.zw).r;
          totalEmissiveRadiance += vec3(1.0,0.95,0.85) * tw * dotm * step(0.86, hh) * (1.0 - rockA) * (1.0 - smoothstep(8.,35.,dist)) * 1.6 * svs; }`);
      bakedLight(sh, o.outer ? oLightTex : lightTex, o.outer ? outerB : innerB, 0.85);
    };
    m.customProgramCacheKey = () => 'terrain' + defs;
    return m;
  }

  // ---------- inre terräng + kjol ----------
  {
    const tg = new THREE.PlaneGeometry(WX, WZ, NX - 1, NZ - 1); tg.rotateX(-Math.PI / 2); tg.translate(WX / 2, 0, WZ / 2);
    const p = tg.attributes.position; for (let k = 0; k < p.count; k++) p.setY(k, Math.max(HG[k], LAKE));
    tg.computeVertexNormals();
    const terrain = new THREE.Mesh(tg, terrainMat({ parkHole: true })); terrain.receiveShadow = true; scene.add(terrain);
    const skirt = [], edge = [];
    for (let i = 0; i < NX; i++) edge.push([i * SP, 0]); for (let j = 1; j < NZ; j++) edge.push([WX, j * SP]);
    for (let i = NX - 2; i >= 0; i--) edge.push([i * SP, WZ]); for (let j = NZ - 2; j >= 0; j--) edge.push([0, j * SP]);
    for (let k = 0; k < edge.length - 1; k++) { const [x0, z0] = edge[k], [x1, z1] = edge[k + 1], y0 = hLin(x0, z0), y1 = hLin(x1, z1); skirt.push(x0, y0, z0, x1, y1, z1, x1, y1 - 120, z1, x0, y0, z0, x1, y1 - 120, z1, x0, y0 - 120, z0); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3)); sg.computeVertexNormals();
    const skm = terrainMat({}); skm.side = THREE.DoubleSide; scene.add(new THREE.Mesh(sg, skm));
  }
  // ---------- omgivande riktiga fjäll ----------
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
      parts.push(paintGeo(cg, (x, y, z) => { const a = (y - y0) / h, sn = smooth(0.3, 0.8, a + (hash2(x * 900, z * 900 + i) - 0.5) * 0.4) * (detail ? 0.9 : 0.6);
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
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d'), r = rng(5);
    g.lineCap = 'round';
    const br = (x, y, a, len, w, d) => { if (d > 7 || len < 3) return; const x2 = x + Math.sin(a) * len, y2 = y - Math.cos(a) * len;
      g.strokeStyle = d < 2 ? 'rgba(112,94,80,1)' : 'rgba(104,84,76,' + (0.95 - d * 0.06) + ')'; g.lineWidth = w; g.beginPath(); g.moveTo(x, y); g.lineTo(x2, y2); g.stroke();
      const n = d < 2 ? 3 : 2; for (let i = 0; i < n; i++) br(x2, y2, a + (r() - 0.5) * 1.3, len * (0.62 + r() * 0.2), w * 0.66, d + 1); };
    for (let i = 0; i < 5; i++) br(128 + (r() - 0.5) * 30, 250, (r() - 0.5) * 0.7, 60 + r() * 20, 4, 0);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  })();
  const treeMat = lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 }), 'tree', 0.5);
  const crownMat = lit(new THREE.MeshStandardMaterial({ map: twigTex, alphaTest: 0.35, side: THREE.DoubleSide, vertexColors: true, roughness: 0.95, metalness: 0 }), 'crown', 0.5);
  const mkInst = (g, m, n, shadow) => { const im = new THREE.InstancedMesh(g, m, n); im.count = 0; im.frustumCulled = false; im.castShadow = shadow; scene.add(im); return im; };
  const spruceN = mkInst(spruceGeo(true), treeMat, Q.maxNear, Q.treeShadow), birchN = mkInst(birchGeo(), treeMat, Math.ceil(Q.maxNear / 2), Q.treeShadow), crownN = mkInst(crownGeo(), crownMat, Math.ceil(Q.maxNear / 2), Q.treeShadow);
  const spruceF = mkInst(spruceGeo(false), treeMat, Q.maxFar, false);
  const birchFarGeo = new THREE.IcosahedronGeometry(0.27, 0); birchFarGeo.scale(1, 1.15, 1); birchFarGeo.translate(0, 0.55, 0);
  const birchF = mkInst(paintGeo(birchFarGeo, () => [0.36, 0.3, 0.27]), treeMat, Math.ceil(Q.maxFar / 2), false);
  const CH = 200, chunkCache = new Map();
  function chunkTrees(ci, cj) {
    const key = ci + ',' + cj; if (chunkCache.has(key)) return chunkCache.get(key);
    const r = rng(ci * 7919 + cj * 104729 + 17), out = [], cell = 6.5;
    for (let z = cj * CH; z < (cj + 1) * CH; z += cell) for (let x = ci * CH; x < (ci + 1) * CH; x += cell) {
      const tx = x + r() * cell, tz = z + r() * cell, rr = r(), a = r(), b = r(), c = r();
      if (tx < 5 || tz < 5 || tx > WX - 5 || tz > WZ - 5) continue;
      let f = forestAt(tx, tz); if (f < 0.05) continue;
      f *= clamp(1 - pisteAt(tx, tz) * 2.2, 0, 1) * clamp(1 - liftAt(tx, tz) * 2, 0, 1) * clamp(1 - builtAt(tx, tz) * 2.5, 0, 1);
      if (rr > f * 0.88) continue;
      const h = hLin(tx, tz), birch = c < clamp((h - 520) / 230, 0, 1) * 0.85 + 0.08;
      const sz = birch ? 3.6 + a * 3.8 * clamp((900 - h) / 260, 0.45, 1) : (8 + a * 12) * clamp((880 - h) / 300, 0.35, 1);
      out.push(tx, h - 0.4, tz, sz, b * TAU, birch ? 1 : 0, hash2(tx * 13 | 0, tz * 7 | 0) < 0.3 ? 1 : 0);
    }
    const arr = new Float32Array(out); chunkCache.set(key, arr); return arr;
  }
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  const treeAt = new THREE.Vector2(1e9, 1e9);
  function updateTrees(x, z, force) {
    if (!force && Math.hypot(x - treeAt.x, z - treeAt.y) < 90) return; treeAt.set(x, z);
    const R = Q.farR, ci0 = Math.floor((x - R) / CH), ci1 = Math.floor((x + R) / CH), cj0 = Math.floor((z - R) / CH), cj1 = Math.floor((z + R) / CH);
    let ns = 0, nb = 0, fs = 0, fb = 0; const nr2 = Q.nearR * Q.nearR, fr2 = R * R;
    const mS = spruceN.instanceMatrix.count, mB = birchN.instanceMatrix.count, mSF = spruceF.instanceMatrix.count, mBF = birchF.instanceMatrix.count;
    for (let cj = cj0; cj <= cj1; cj++) for (let ci = ci0; ci <= ci1; ci++) {
      if (ci < 0 || cj < 0 || ci * CH > WX || cj * CH > WZ) continue;
      const a = chunkTrees(ci, cj);
      for (let k = 0; k < a.length; k += 7) {
        const dx = a[k] - x, dz = a[k + 2] - z, d2 = dx * dx + dz * dz; if (d2 > fr2) continue;
        const near = d2 < nr2; if (!near && !a[k + 6]) continue;
        const sc = near ? a[k + 3] : a[k + 3] * 1.08;
        _q.setFromAxisAngle(_up, a[k + 4]); _s.set(sc, sc * (0.92 + (a[k + 4] % 1) * 0.2), sc); _p.set(a[k], a[k + 1], a[k + 2]); _m4.compose(_p, _q, _s);
        if (a[k + 5]) { if (near) { if (nb < mB) { birchN.setMatrixAt(nb, _m4); crownN.setMatrixAt(nb++, _m4); } } else if (fb < mBF) birchF.setMatrixAt(fb++, _m4); }
        else if (near) { if (ns < mS) spruceN.setMatrixAt(ns++, _m4); } else if (fs < mSF) spruceF.setMatrixAt(fs++, _m4);
      }
    }
    spruceN.count = ns; birchN.count = crownN.count = nb; spruceF.count = fs; birchF.count = fb;
    [spruceN, birchN, crownN, spruceF, birchF].forEach(m => m.instanceMatrix.needsUpdate = true);
  }
  function treeHit(x, z, y) {
    const ci = Math.floor(x / CH), cj = Math.floor(z / CH);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const a = chunkCache.get(i + ',' + j); if (!a) continue;
      for (let k = 0; k < a.length; k += 7) { const dx = a[k] - x, dz = a[k + 2] - z, rr = a[k + 5] ? 0.35 : 0.8; if (dx * dx + dz * dz < rr * rr && y < a[k + 1] + a[k + 3] * 0.85) return true; }
    }
    return false;
  }

  // ================= hus från satellitdata =================
  {
    const B = data.buildings, n = B.length;
    const wallG = new THREE.BoxGeometry(1, 1, 1); wallG.translate(0, 0.5, 0);
    const info = new Float32Array(n * 3);
    const wallMat = lit(new THREE.MeshStandardMaterial({ roughness: 0.85, metalness: 0 }), 'wall', 0.7, sh => {
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aInfo; varying vec3 vLoc; varying vec3 vScl; varying vec3 vNl; varying vec3 vInfo;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLoc = position; vNl = normal; vInfo = aInfo; vScl = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLoc; varying vec3 vScl; varying vec3 vNl; varying vec3 vInfo;')
        .replace('#include <color_fragment>', `#include <color_fragment>
        float glassF = 0.0, litW = 0.0;
        { bool side = abs(vNl.x) > 0.5; bool topF = abs(vNl.y) > 0.5;
          float u = side ? vLoc.z * vScl.z : vLoc.x * vScl.x; float halfL = side ? 0.5*vScl.z : 0.5*vScl.x;
          float vv = vLoc.y * vScl.y; float kind = vInfo.x, v0 = vInfo.y, seed = vInfo.z;
          if (!topF) {
            if (kind < 0.5) diffuseColor.rgb *= 0.86 + 0.14*smoothstep(0.75, 0.95, fract(u/0.21));
            else diffuseColor.rgb *= 0.95 + 0.05*step(0.92, fract(vv/0.6));
            if (vv < v0 + 0.45) diffuseColor.rgb = vec3(0.09,0.085,0.08);
            float fv = vv - v0 - 0.45; float fl = floor(fv/2.9); float fy = fv - fl*2.9;
            float cw = kind > 1.5 ? 3.1 : 2.6; float ci = floor(u/cw + 0.5); float fx = u - ci*cw;
            float hw = kind > 1.5 ? 0.72 : 0.55;
            bool inside = fv > 0. && vv < vScl.y - 0.3 && abs(u) < halfL - 0.7;
            if (inside && abs(fx) < hw + 0.09 && fy > 0.78 && fy < 2.32) {
              diffuseColor.rgb = vec3(0.85,0.85,0.83);
              if (abs(fx) < hw && fy > 0.86 && fy < 2.24) {
                diffuseColor.rgb = vec3(0.025,0.032,0.045); glassF = 1.0;
                float sI = floor(seed*97.0 + 0.5); litW = step(0.78, h21(vec2(ci*1.37 + sI*0.61 + 0.5, fl*2.11 + sI*0.29 + 0.5)));
                if (abs(fx) < 0.035 || abs(fy - 1.55) < 0.03) { diffuseColor.rgb = vec3(0.8); glassF = 0.0; }
              }
            }
          }
        }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.06, glassF);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += vec3(1.0,0.62,0.3) * litW * glassF * 0.55;');
    });
    const walls = new THREE.InstancedMesh(wallG, wallMat, n);
    // tak: snötäckt sadeltak med mörk undersida
    const roofG = (() => {
      const P = [], C = [], tri = (a, b, c, col) => { P.push(...a, ...b, ...c); C.push(...col, ...col, ...col); };
      const sn = [0.92, 0.95, 1.0], dk = [0.05, 0.04, 0.035], t = 0.14, d = v => [v[0], v[1] - t, v[2]];
      for (const s of [-1, 1]) {
        const e0 = [-0.5, 0, 0.5 * s], e1 = [0.5, 0, 0.5 * s], r0 = [-0.5, 1, 0], r1 = [0.5, 1, 0];
        tri(e0, e1, r1, sn); tri(e0, r1, r0, sn);
        tri(d(e0), d(r1), d(e1), dk); tri(d(e0), d(r0), d(r1), dk);
        tri(e0, d(e0), d(e1), dk); tri(e0, d(e1), e1, dk);
        for (const xx of [-0.5, 0.5]) { const a = [xx, 0, 0.5 * s], b = [xx, 1, 0]; tri(a, b, d(b), dk); tri(a, d(b), d(a), dk); }
      }
      const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.computeVertexNormals(); return g;
    })();
    const gableG = (() => { const P = [-0.5, 0, -0.5, -0.5, 0, 0.5, -0.5, 1, 0, 0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 1, 0]; const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.computeVertexNormals(); return g; })();
    const roofs = new THREE.InstancedMesh(roofG, lit(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide }), 'roof', 0.6), n);
    const gables = new THREE.InstancedMesh(gableG, lit(new THREE.MeshStandardMaterial({ roughness: 0.85, side: THREE.DoubleSide }), 'gable', 0.6), n);
    const chimG = new THREE.BoxGeometry(0.7, 1.8, 0.7); chimG.translate(0, 0.9, 0);
    const chims = new THREE.InstancedMesh(chimG, lit(new THREE.MeshStandardMaterial({ color: 0x3a3532, roughness: 0.9 }), 'chim', 0.6), n);
    const PAL = [['#4b3424', '#8a2b1f', '#2c2a28', '#5b6b78', '#8a6a48', '#e8e4da', '#8a2b1f'], ['#c8a04a', '#e6e2d6', '#8a2b1f', '#5a3d2b', '#b9b5ad', '#d6cfc0'], ['#ebe7de', '#d8cbb0', '#c9c6c0', '#4b3424', '#e9e3d3']];
    const col = new THREE.Color(); let nc = 0;
    B.forEach(([x, z, w, d, fl, kind, ang, seed], k) => {
      if (d > w) { const t = w; w = d; d = t; ang += Math.PI / 2; } // nocken längs långsidan
      const ca = Math.cos(ang), sa = Math.sin(ang); let gmin = 1e9, gmax = -1e9;
      for (const [a, b] of [[-.5, -.5], [.5, -.5], [.5, .5], [-.5, .5], [0, 0]]) { const lx = a * w, lz = b * d, h = hLin(x + lx * ca + lz * sa, z - lx * sa + lz * ca); gmin = Math.min(gmin, h); gmax = Math.max(gmax, h); }
      const yb = gmin - 0.6, v0 = gmax - yb, wallH = v0 + 0.45 + fl * 2.9 + 0.3, roofH = d * (kind === 0 ? 0.42 : kind === 1 ? 0.32 : 0.22);
      _q.setFromAxisAngle(_up, ang);
      walls.setMatrixAt(k, _m4.compose(_p.set(x, yb, z), _q, _s.set(w, wallH, d)));
      const pal = PAL[kind]; col.set(pal[seed % pal.length]); walls.setColorAt(k, col); gables.setColorAt(k, col);
      info.set([kind, v0, (seed % 97) / 97], k * 3);
      gables.setMatrixAt(k, _m4.compose(_p.set(x, yb + wallH, z), _q, _s.set(w, roofH, d)));
      roofs.setMatrixAt(k, _m4.compose(_p.set(x, yb + wallH - 0.05, z), _q, _s.set(w + 0.9, roofH + 0.12, d + 1.1)));
      if (kind < 2 && seed % 3 !== 0) { const off = ((seed % 7) / 7 - 0.5) * w * 0.6; chims.setMatrixAt(nc++, _m4.compose(_p.set(x + off * ca, yb + wallH + roofH * 0.55, z - off * sa), _q, _s.set(1, 1, 1))); }
    });
    chims.count = nc;
    walls.geometry.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 3));
    [walls, roofs, gables, chims].forEach(m => { m.castShadow = true; m.receiveShadow = true; scene.add(m); });
  }

  // ================= skyltar, pistmarkering =================
  function textSprite(text, bg, w = 512, fg = '#fff') {
    const c = document.createElement('canvas'); c.width = w; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, 128); g.fillStyle = 'rgba(255,255,255,.9)'; g.fillRect(0, 112, w, 16);
    g.font = '700 70px "Barlow Condensed", "Arial Narrow", sans-serif'; g.fillStyle = fg; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, 58);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t })); s.scale.set(w / 128 * 2.6, 2.6, 1); return s;
  }
  const postMat = new THREE.MeshStandardMaterial({ color: 0x3a3f46, roughness: 0.6, metalness: 0.4 });
  {
    const poles = [];
    data.runs.forEach(r => {
      const w = runW(r) / 2 - 3;
      for (let k = 2; k < r.pts.length - 2; k += 3) {
        const [x0, z0] = r.pts[k - 1], [x1, z1] = r.pts[k + 1], dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1, [x, z] = r.pts[k];
        for (const s of [-1, 1]) { const a = x - dz / l * w * s, b = z + dx / l * w * s; poles.push([a, hLin(a, b), b, r.color]); }
      }
      const [sx, sz] = r.pts[0], [nx2, nz2] = r.pts[Math.min(4, r.pts.length - 1)];
      const sg = textSprite(r.name, COLORS[r.color]); const ox = sx - (nz2 - sz) * 0.6, oz = sz + (nx2 - sx) * 0.6;
      sg.position.set(ox, hLin(ox, oz) + 4.2, oz); scene.add(sg);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3), postMat); post.position.set(ox, hLin(ox, oz) + 1.5, oz); scene.add(post);
    });
    const pgm = new THREE.CylinderGeometry(0.035, 0.035, 1.8, 5); pgm.translate(0, 0.9, 0);
    const pm = new THREE.InstancedMesh(pgm, new THREE.MeshLambertMaterial(), poles.length), c = new THREE.Color();
    poles.forEach((p, k) => { pm.setMatrixAt(k, _m4.makeTranslation(p[0], p[1], p[2])); pm.setColorAt(k, c.set(COLORS[p[3]])); });
    scene.add(pm);
  }

  // ================= liftar =================
  const mergeBoxes = list => mergeGeos(list.map(([w, h, d, x, y, z, c]) => paintGeo(new THREE.BoxGeometry(w, h, d).translate(x, y, z), () => c || [1, 1, 1])));
  const RED = [0.55, 0.04, 0.03], GL = [0.03, 0.05, 0.07], MET = [0.3, 0.31, 0.33];
  const chairG = mergeBoxes([[2.2, 0.12, 0.6, 0, 0, 0.05, RED], [2.2, 0.6, 0.08, 0, 0.32, -0.25, RED], [0.07, 2.45, 0.07, 0, 1.2, -0.25, MET], [2.2, 0.05, 0.05, 0, 0.55, 0.45, MET]]);
  const gondG = mergeBoxes([[2.2, 1.0, 2.6, 0, -0.55, 0, RED], [2.22, 0.9, 2.62, 0, 0.4, 0, GL], [2.3, 0.25, 2.7, 0, 0.95, 0, RED], [0.1, 1.5, 0.1, 0, 1.8, 0, MET]]);
  const carMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, metalness: 0.3 });
  const lifts = data.lifts.map(L => {
    const [ax, az] = L.a, [bx, bz] = L.b, len = Math.hypot(bx - ax, bz - az), N = Math.max(2, Math.ceil(len / 140));
    const dx = (bx - ax) / len, dz = (bz - az) / len, rx = -dz, rz = dx, ya = hLin(ax, az) + 8, yb = hLin(bx, bz) + 8, tow = [];
    for (let k = 0; k <= N; k++) { const t = k / N, x = ax + (bx - ax) * t, z = az + (bz - az) * t, g = hLin(x, z); tow.push([x, g, z, (k === 0 || k === N) ? g + 8 : Math.max(g + 11, lerp(ya, yb, t))]); }
    const cum = [0]; for (let k = 1; k < tow.length; k++) cum.push(cum[k - 1] + Math.hypot(tow[k][0] - tow[k - 1][0], tow[k][3] - tow[k - 1][3], tow[k][2] - tow[k - 1][2]));
    const total = cum[cum.length - 1], off = L.type === 'gondola' ? 3.2 : 2.6;
    const at = (s, side, out) => { s = clamp(s, 0, total); let k = 1; while (k < cum.length - 1 && cum[k] < s) k++; const t = (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1), A = tow[k - 1], Bt = tow[k]; return out.set(lerp(A[0], Bt[0], t) + rx * off * side, lerp(A[3], Bt[3], t), lerp(A[2], Bt[2], t) + rz * off * side); };
    return { ...L, dx, dz, rx, rz, tow, total, at, off, yaw: Math.atan2(dx, dz), spacing: L.type === 'gondola' ? 70 : 32 };
  });
  let rideChair, rideGond;
  {
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x5d6670, roughness: 0.45, metalness: 0.7 });
    const nT = lifts.reduce((a, l) => a + l.tow.length - 2, 0);
    const tgeo = new THREE.CylinderGeometry(0.26, 0.42, 1, 8); tgeo.translate(0, 0.5, 0);
    const tm = new THREE.InstancedMesh(tgeo, towerMat, nT), am = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 0.3, 0.3), towerMat, nT); let k = 0;
    const cableMat = new THREE.LineBasicMaterial({ color: 0x1b1f25 });
    const stMat = new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.85 }), glassMat = new THREE.MeshStandardMaterial({ color: 0x0b1118, roughness: 0.08, metalness: 0.2 }), roofMat = new THREE.MeshStandardMaterial({ color: 0xe9eef5, roughness: 0.6 });
    lifts.forEach(l => {
      l.tow.forEach((t, i) => { if (i === 0 || i === l.tow.length - 1) return;
        tm.setMatrixAt(k, _m4.compose(_p.set(t[0], t[1] - 1, t[2]), _q.identity(), _s.set(1, t[3] - t[1] + 1.4, 1)));
        am.setMatrixAt(k++, _m4.compose(_p.set(t[0], t[3] + 0.3, t[2]), _q.setFromAxisAngle(_up, l.yaw), _s.set(l.off * 2.6, 1, 1))); });
      for (const side of [1, -1]) scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(l.tow.map(t => new THREE.Vector3(t[0] + l.rx * l.off * side, t[3] + 0.5, t[2] + l.rz * l.off * side))), cableMat));
      [l.tow[0], l.tow[l.tow.length - 1]].forEach((t, i) => {
        const g = new THREE.Group(), sgn = i ? -1 : 1;
        const body = new THREE.Mesh(new THREE.BoxGeometry(9, 5, 12), stMat); body.position.y = 2.5;
        const win = new THREE.Mesh(new THREE.BoxGeometry(9.1, 1.6, 12.1), glassMat); win.position.y = 3.3;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(11, 0.7, 14), roofMat); roof.position.y = 5.3;
        const wheel = new THREE.Mesh(new THREE.CylinderGeometry(l.off, l.off, 0.4, 24), towerMat); wheel.position.set(0, 8.1, 6 * sgn);
        [body, win, roof, wheel].forEach(o => { o.castShadow = o.receiveShadow = true; g.add(o); });
        g.position.set(t[0] - l.dx * 6 * sgn, t[1] - 0.5, t[2] - l.dz * 6 * sgn); g.rotation.y = l.yaw; scene.add(g);
      });
      const sg = textSprite(l.name, '#0b1f3a'), b0 = l.tow[0]; sg.position.set(b0[0] - l.dx * 6, b0[1] + 9.5, b0[2] - l.dz * 6); scene.add(sg);
    });
    tm.count = am.count = k; tm.castShadow = am.castShadow = true; scene.add(tm, am);
    lifts.forEach(l => { const n = Math.floor(l.total / l.spacing) * 2; l.carriers = new THREE.InstancedMesh(l.type === 'gondola' ? gondG : chairG, carMat, n); l.carriers.castShadow = true; l.carriers.frustumCulled = false; l.nc = n; scene.add(l.carriers); });
    rideChair = new THREE.Mesh(chairG, carMat); rideGond = new THREE.Mesh(gondG, carMat); rideChair.visible = rideGond.visible = false; rideChair.castShadow = rideGond.castShadow = true; scene.add(rideChair, rideGond);
  }
  const _v = new THREE.Vector3();
  function animateLifts(time) {
    for (const l of lifts) {
      const half = l.nc / 2, sp = l.type === 'gondola' ? 6 : 4.5; _q.setFromAxisAngle(_up, l.yaw);
      for (let k = 0; k < l.nc; k++) { const up = k < half, s0 = (time * sp + (k % half) * l.spacing) % l.total; l.at(up ? s0 : l.total - s0, up ? 1 : -1, _v); _v.y -= l.type === 'gondola' ? 2.6 : 2.4; l.carriers.setMatrixAt(k, _m4.compose(_v, _q, _s.set(1, 1, 1))); }
      l.carriers.instanceMatrix.needsUpdate = true;
    }
  }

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
    // staket, flaggor och portal
    const fence = []; for (let u = 0; u <= PL; u += 9) for (const s of [-1, 1]) { const [x, z] = fromPark(u, s * (PH + 1)); fence.push([x, hAt(x, z), z]); }
    const fg = new THREE.CylinderGeometry(0.04, 0.04, 1.4, 5); fg.translate(0, 0.7, 0);
    const fm = new THREE.InstancedMesh(fg, new THREE.MeshLambertMaterial({ color: 0xf07c12 }), fence.length);
    fence.forEach((p, k) => fm.setMatrixAt(k, _m4.makeTranslation(p[0], p[1], p[2]))); scene.add(fm);
    for (const s of [-1, 1]) { const pts = []; for (let u = 0; u <= PL; u += 9) { const [x, z] = fromPark(u, s * (PH + 1)); pts.push(new THREE.Vector3(x, hAt(x, z) + 1.25, z)); } scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: 0xf07c12 }))); }
    const ban = (() => { const c = document.createElement('canvas'); c.width = 1024; c.height = 192; const g = c.getContext('2d'); g.fillStyle = '#0b1f3a'; g.fillRect(0, 0, 1024, 192); g.fillStyle = '#f08a1c'; g.fillRect(0, 0, 1024, 14); g.fillRect(0, 178, 1024, 14);
      g.font = '800 120px "Barlow Condensed", "Arial Narrow", sans-serif'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('ÅRE SNOWPARK', 512, 100); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t; })();
    const [bx, bz] = fromPark(18, 0), by = planeH(18, 0);
    const bm = new THREE.Mesh(new THREE.PlaneGeometry(16, 3), new THREE.MeshStandardMaterial({ map: ban, side: THREE.DoubleSide, roughness: 0.7 })); bm.position.set(bx, by + 5.5, bz); bm.rotation.y = Math.atan2(PD[0], PD[1]); bm.castShadow = true; scene.add(bm);
    for (const s of [-1, 1]) { const [x, z] = fromPark(18, s * 8.2); const p = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.12, 7.2, 8), postMat); p.position.set(x, hAt(x, z) + 3.6, z); p.castShadow = true; scene.add(p); }
  }

  // ================= åkaren (ledad modell) =================
  const sk = (() => {
    const mat = (c, r = 0.6, m = 0) => new THREE.MeshStandardMaterial({ color: c, roughness: r, metalness: m });
    const jacket = mat(0xd7261e, 0.55), stripe = mat(0xf2f2f2), pants = mat(0x16233a, 0.7), boot = mat(0x1a1a1a, 0.4), helmet = mat(0xf4f6f8, 0.25), skin = mat(0xe8b896, 0.7), glove = mat(0x111111, 0.6);
    const gog = mat(0xff9a1a, 0.05, 0.9), skiM = mat(0x1b5fd1, 0.3), skiTop = mat(0xf0f0f0, 0.3), pole = mat(0xb8bec7, 0.3, 0.9);
    const add = (geo, m, parent, x = 0, y = 0, z = 0) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = true; parent.add(o); return o; };
    const root = new THREE.Group(), pivot = new THREE.Group(), inner = new THREE.Group(), lean = new THREE.Group(), skis = new THREE.Group(), body = new THREE.Group();
    root.add(pivot); pivot.position.y = 0.9; pivot.add(inner); inner.position.y = -0.9; inner.add(lean); lean.add(skis, body);
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.095, 0.03, 1.62), skiM, skis, s * 0.12, 0.015, 0);
      add(new THREE.BoxGeometry(0.096, 0.008, 1.2), skiTop, skis, s * 0.12, 0.034, -0.1);
      const tip = add(new THREE.BoxGeometry(0.095, 0.03, 0.2), skiM, skis, s * 0.12, 0.045, 0.88); tip.rotation.x = -0.38;
      add(new THREE.BoxGeometry(0.08, 0.05, 0.3), mat(0x333333, 0.4, 0.5), skis, s * 0.12, 0.05, 0);
    }
    const legs = [];
    for (const s of [-1, 1]) {
      const hip = new THREE.Group(); hip.position.set(s * 0.11, 0.9, 0); body.add(hip);
      add(new THREE.CapsuleGeometry(0.075, 0.28, 4, 10), pants, hip, 0, -0.2, 0);
      const knee = new THREE.Group(); knee.position.y = -0.4; hip.add(knee);
      add(new THREE.CapsuleGeometry(0.065, 0.24, 4, 10), pants, knee, 0, -0.17, 0);
      const ankle = new THREE.Group(); ankle.position.y = -0.38; knee.add(ankle);
      add(new THREE.BoxGeometry(0.12, 0.17, 0.3), boot, ankle, 0, -0.03, 0.04);
      legs.push({ hip, knee, ankle });
    }
    const pelvis = new THREE.Group(); pelvis.position.y = 0.92; body.add(pelvis);
    add(new THREE.CapsuleGeometry(0.15, 0.08, 4, 12), pants, pelvis, 0, 0, 0).scale.set(1.15, 1, 0.85);
    const torso = new THREE.Group(); pelvis.add(torso);
    add(new THREE.CapsuleGeometry(0.165, 0.3, 4, 14), jacket, torso, 0, 0.3, 0).scale.set(1.15, 1, 0.85);
    add(new THREE.CylinderGeometry(0.19, 0.19, 0.05, 14), stripe, torso, 0, 0.25, 0).scale.set(1.15, 1, 0.85);
    const head = new THREE.Group(); head.position.y = 0.66; torso.add(head);
    add(new THREE.SphereGeometry(0.105, 16, 12), skin, head, 0, 0, 0.01);
    add(new THREE.SphereGeometry(0.125, 18, 12, 0, TAU, 0, Math.PI * 0.62), helmet, head, 0, 0.02, -0.005);
    add(new THREE.CylinderGeometry(0.118, 0.118, 0.06, 18, 1, true, -1.2, 2.4), gog, head, 0, 0, 0);
    const arms = [];
    for (const s of [-1, 1]) {
      const sh = new THREE.Group(); sh.position.set(s * 0.22, 0.5, 0); torso.add(sh);
      add(new THREE.CapsuleGeometry(0.055, 0.2, 4, 8), jacket, sh, 0, -0.14, 0);
      const el = new THREE.Group(); el.position.y = -0.29; sh.add(el);
      add(new THREE.CapsuleGeometry(0.05, 0.18, 4, 8), jacket, el, 0, -0.12, 0);
      const hand = new THREE.Group(); hand.position.y = -0.27; el.add(hand);
      add(new THREE.SphereGeometry(0.058, 10, 8), glove, hand);
      const pl = new THREE.Group(); hand.add(pl);
      add(new THREE.CylinderGeometry(0.011, 0.011, 1.2, 6), pole, pl, 0, -0.55, 0);
      add(new THREE.CylinderGeometry(0.05, 0.05, 0.01, 10), boot, pl, 0, -1.05, 0);
      arms.push({ sh, el, pl });
    }
    return { root, pivot, inner, lean, skis, body, legs, pelvis, torso, head, arms };
  })();
  scene.add(sk.root);

  // ================= skidspår =================
  const TRN = 500, trPts = [];
  const trPos = new Float32Array(TRN * 4 * 3), trCol = new Float32Array(TRN * 4 * 3), trIdx = [];
  for (let s = 0; s < 2; s++) for (let i = 0; i < TRN - 1; i++) { const a = (s * TRN + i) * 2; trIdx.push(a, a + 1, a + 2, a + 2, a + 1, a + 3); }
  const trGeo = new THREE.BufferGeometry(); trGeo.setAttribute('position', new THREE.BufferAttribute(trPos, 3)); trGeo.setAttribute('color', new THREE.BufferAttribute(trCol, 3)); trGeo.setIndex(trIdx);
  trGeo.setAttribute('normal', new THREE.BufferAttribute(new Float32Array(TRN * 4 * 3).map((_, i) => i % 3 === 1 ? 1 : 0), 3));
  const tracks = new THREE.Mesh(trGeo, new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true, opacity: 0.55, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8 }));
  tracks.frustumCulled = false; scene.add(tracks);
  function addTrack(gap) {
    const rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw);
    trPts.push([S.p.x, S.p.y + 0.03, S.p.z, rx, rz, gap ? 1 : 0]); if (trPts.length > TRN) trPts.shift();
    const n = trPts.length;
    for (let s = 0; s < 2; s++) for (let i = 0; i < TRN; i++) {
      const p = trPts[Math.min(i, n - 1)], so = (s ? 1 : -1) * 0.12, w = (p[5] || i >= n) ? 0 : 0.05, age = 1 - i / Math.max(1, n - 1);
      const base = ((s * TRN + i) * 2) * 3;
      for (let e = 0; e < 2; e++) { const o = so + (e ? w : -w); trPos[base + e * 3] = p[0] + p[3] * o; trPos[base + e * 3 + 1] = p[1]; trPos[base + e * 3 + 2] = p[2] + p[4] * o;
        const c = lerp(0.5, 0.9, age * age); trCol[base + e * 3] = c * 0.9; trCol[base + e * 3 + 1] = c * 0.95; trCol[base + e * 3 + 2] = c; }
    }
    trGeo.attributes.position.needsUpdate = true; trGeo.attributes.color.needsUpdate = true;
  }

  // ================= partiklar =================
  const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.5, 'rgba(255,255,255,.5)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const SPN = 900, spPos = new Float32Array(SPN * 3).fill(-9999), spVel = new Float32Array(SPN * 3), spLife = new Float32Array(SPN);
  const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  const spray = new THREE.Points(spGeo, new THREE.PointsMaterial({ size: 0.4, map: dotTex, transparent: true, depthWrite: false, opacity: 0.8, color: 0xf4f8ff }));
  spray.frustumCulled = false; scene.add(spray); let spI = 0;
  const emit = (x, y, z, vx, vy, vz) => { const i = spI++ % SPN; spPos[i * 3] = x; spPos[i * 3 + 1] = y; spPos[i * 3 + 2] = z; spVel[i * 3] = vx; spVel[i * 3 + 1] = vy; spVel[i * 3 + 2] = vz; spLife[i] = 0.5 + Math.random() * 0.6; };
  const SFN = Q.flakes, sf = new Float32Array(SFN * 3);
  for (let i = 0; i < SFN; i++) sf.set([(Math.random() - .5) * 100, Math.random() * 50, (Math.random() - .5) * 100], i * 3);
  const sfGeo = new THREE.BufferGeometry(); sfGeo.setAttribute('position', new THREE.BufferAttribute(sf, 3));
  const dust = new THREE.Points(sfGeo, new THREE.PointsMaterial({ size: 0.07, map: dotTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: new THREE.Color(2.2, 2.0, 1.7) }));
  dust.frustumCulled = false; scene.add(dust);

  // ================= ljud =================
  let audio = null;
  function initAudio() {
    if (audio) return; try {
      const ac = new (window.AudioContext || window.webkitAudioContext)(), buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0); let b = 0;
      for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6 + (Math.random() * 2 - 1) * 0.02; }
      const mk = (type, f, q) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(ac.destination); s.start(); return { g, fl }; };
      audio = { ac, wind: mk('bandpass', 500, 0.6), scrape: mk('highpass', 2500, 0.7), grind: mk('bandpass', 3200, 8) };
    } catch (e) { audio = null; }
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
          c = mix(vec3(l), c, 1.14); c = mix(c, c*c*(3.0-2.0*c), 0.22);
          c += vec3(-0.012,-0.004,0.018)*(1.0-l) + vec3(0.012,0.004,-0.012)*l;
          vec2 q = vUv - 0.5; c *= 1.0 - dot(q,q)*0.42;
          gl_FragColor = vec4(c, 1.0); }`
    }));
  }

  // ================= spelstatus =================
  const S = {
    p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: 0, air: false, airT: 0, mode: 'ski', crashT: 0, lift: null, liftS: 0, crumbs: [], crumbT: 0,
    tuck: 0, slip: 0, run: null, timing: false, t0: 0, armed: null, offT: 0, aReq: 0, jumpHeld: false, airUp: new THREE.Vector3(0, 1, 0),
    pitch: 0, pitchRate: 0, pitchTot: 0, spinRate: 0, spinTot: 0, grabT: 0, flipF: false, flipB: false, rail: null, railS: 0, railV: 0, railT: 0, railCool: 0, railSide: 0,
    score: 0, park: false, trackD: 0
  };
  const input = { l: 0, r: 0, fwd: 0, back: 0, jump: 0, stick: 0 };
  let camInit = true;
  function placeAt(x, z, yaw) { S.p.set(x, hAt(x, z), z); S.v.set(0, 0, 0); S.yaw = yaw; S.air = false; S.mode = 'ski'; S.crumbs = []; S.lift = null; S.pitch = 0; trPts.length = 0; addTrack(true); updateTrees(x, z, true); camInit = true; }
  function startRun(r) {
    const [x, z] = r.pts[0], [x2, z2] = r.pts[Math.min(5, r.pts.length - 1)];
    placeAt(x, z, Math.atan2(x2 - x, z2 - z)); S.armed = r; S.timing = false; S.run = r; timerEl.style.display = 'none';
    setChip(r, 'Åk igenom starten'); hideMenu();
    toast(r.name, LEVEL[r.color] + ' · ' + (r.len / 1000).toFixed(1).replace('.', ',') + ' km · ' + r.drop + ' m fallhöjd');
  }
  function startPark() {
    const [x, z] = fromPark(4, 0); placeAt(x, z, Math.atan2(PD[0], PD[1])); S.run = null; S.armed = null; S.timing = false; timerEl.style.display = 'none';
    setChip({ color: 'park', name: 'Snowpark' }, 'Hopp till vänster · rails till höger · halfpipe nederst'); hideMenu();
    toast('Åre Snowpark', coarse ? 'I luften: HUKA = framåtvolt · BROMS = bakåtvolt · dra = spin' : 'I luften: ↑ framåtvolt · ↓ bakåtvolt · ← → spin · håll Space = grab', 4);
  }

  // ================= HUD =================
  const chipDot = $('#chipDot'), runName = $('#runName'), runSub = $('#runSub'), timerEl = $('#timer'), spdEl = $('#spd'), altEl = $('#alt'), toastEl = $('#toast'), promptEl = $('#prompt'), scoreEl = $('#score'), bLift = $('#bLift');
  function setChip(r, sub) { chipDot.style.background = r ? COLORS[r.color] : '#888'; runName.textContent = r ? r.name : 'Åreskutan'; runSub.textContent = sub; }
  let toastTimer = 0;
  function toast(a, b, dur = 2.4) { toastEl.textContent = a; if (b) { const s = document.createElement('small'); s.textContent = b; toastEl.appendChild(s); } toastEl.style.opacity = 1; toastTimer = dur; }
  const updateScore = () => { scoreEl.style.display = S.score > 0 ? 'block' : 'none'; scoreEl.textContent = 'Trickpoäng ' + fmtNum(S.score); };

  // ---- karta ----
  const mapBase = document.createElement('canvas'); mapBase.width = mapBase.height = MW;
  {
    const g = mapBase.getContext('2d'), im = g.createImageData(MW, MW);
    for (let j = 0; j < MW; j++) for (let i = 0; i < MW; i++) {
      const x = (i + .5) * CX, z = (j + .5) * CZ, k = j * MW + i, li = lidx(x, z);
      const sx = (hLin(x + CX, z) - hLin(x - CX, z)) / (2 * CX), sz = (hLin(x, z + CZ) - hLin(x, z - CZ)) / (2 * CZ);
      const shade = clamp(0.78 + (sx * 0.7 - sz * 0.7) * -1.0, 0.4, 1.08) * (0.72 + 0.28 * lightPx[li] / 255);
      const f = landPx[li] / 255; let r = lerp(240, 96, f * 0.7), gg = lerp(245, 128, f * 0.7), b = lerp(250, 112, f * 0.7);
      if (landPx[li + 2] === 255) { r = 172; gg = 200; b = 228; }
      im.data[k * 4] = r * shade; im.data[k * 4 + 1] = gg * shade; im.data[k * 4 + 2] = b * Math.min(shade + 0.06, 1.12); im.data[k * 4 + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    g.fillStyle = 'rgba(70,30,25,.85)'; data.buildings.forEach(b => g.fillRect(b[0] / CX - 1, b[1] / CZ - 1, Math.max(2, b[2] / CX), Math.max(2, b[3] / CZ)));
    g.lineCap = g.lineJoin = 'round'; g.setLineDash([10, 7]); g.strokeStyle = '#1a1a1a'; g.lineWidth = 2.2;
    lifts.forEach(l => { g.beginPath(); g.moveTo(l.a[0] / CX, l.a[1] / CZ); g.lineTo(l.b[0] / CX, l.b[1] / CZ); g.stroke(); }); g.setLineDash([]);
    data.runs.forEach(r => { g.beginPath(); r.pts.forEach((p, k) => k ? g.lineTo(p[0] / CX, p[1] / CZ) : g.moveTo(p[0] / CX, p[1] / CZ)); g.strokeStyle = '#fff'; g.lineWidth = 8; g.stroke(); g.strokeStyle = COLORS[r.color]; g.lineWidth = 4.5; g.stroke(); });
    g.beginPath(); [[0, -PH], [PL, -PH], [PL, PH], [0, PH]].forEach(([u, v], k) => { const [x, z] = fromPark(u, v); k ? g.lineTo(x / CX, z / CZ) : g.moveTo(x / CX, z / CZ); }); g.closePath(); g.fillStyle = 'rgba(240,138,28,.55)'; g.fill(); g.strokeStyle = '#f08a1c'; g.lineWidth = 3; g.stroke();
    g.font = '700 22px "Barlow Condensed", sans-serif'; g.textBaseline = 'middle';
    const label = (t, x, y, c) => { g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(t, x, y); g.fillStyle = c; g.fillText(t, x, y); };
    data.runs.forEach((r, i) => { const p = r.pts[Math.floor(r.pts.length * [0.3, 0.55, 0.75][i % 3])]; label(r.name, p[0] / CX + 10, p[1] / CZ, COLORS[r.color]); });
    { const [x, z] = fromPark(PL / 2, PH + 14); label('Snowpark', x / CX, z / CZ, '#c25e00'); }
    g.font = '800 30px "Barlow Condensed", sans-serif'; g.fillStyle = '#0b1f3a';
    let si = 0; for (let k = 1; k < HG.length; k++) if (HG[k] > HG[si]) si = k;
    const sx = (si % NX) * SP / CX, sz2 = Math.floor(si / NX) * SP / CZ; g.beginPath(); g.moveTo(sx, sz2 - 9); g.lineTo(sx + 9, sz2 + 7); g.lineTo(sx - 9, sz2 + 7); g.fill();
    g.fillText('Åreskutan 1420', sx + 14, sz2); g.fillText('Åre by', 2620 / CX, 5330 / CZ); g.fillText('Björnen', 5650 / CX, 6050 / CZ); g.fillStyle = '#35618f'; g.fillText('Åresjön', 1350 / CX, 5600 / CZ);
  }
  const bigmap = $('#bigmap'), bg2 = bigmap.getContext('2d'), mini = $('#mini'), mg = mini.getContext('2d');
  function marker(g, x, y, yaw, s) { g.save(); g.translate(x, y); g.rotate(-yaw + Math.PI); g.beginPath(); g.moveTo(0, -11 * s); g.lineTo(7 * s, 8 * s); g.lineTo(0, 4 * s); g.lineTo(-7 * s, 8 * s); g.closePath(); g.fillStyle = '#e03a2f'; g.strokeStyle = '#fff'; g.lineWidth = 2.5 * s; g.fill(); g.stroke(); g.restore(); }
  let started = false, paused = true;
  function drawBigMap() { bg2.drawImage(mapBase, 0, 0); if (started) marker(bg2, S.p.x / CX, S.p.z / CZ, S.yaw, 1.6); }
  function drawMini() { const W = mini.width, span = 240; mg.save(); mg.clearRect(0, 0, W, W); mg.beginPath(); mg.arc(W / 2, W / 2, W / 2, 0, 7); mg.clip(); mg.fillStyle = '#e8eef5'; mg.fillRect(0, 0, W, W); mg.drawImage(mapBase, S.p.x / CX - span / 2, S.p.z / CZ - span / 2, span, span, 0, 0, W, W); marker(mg, W / 2, W / 2, S.yaw, 1.4); mg.restore(); }
  const menu = $('#menu');
  function showMenu() { drawBigMap(); menu.classList.remove('hide'); paused = true; }
  function hideMenu() { menu.classList.add('hide'); paused = false; started = true; initAudio(); if (audio && audio.ac.state === 'suspended') audio.ac.resume(); }
  const runList = $('#runList'), order = ['black', 'red', 'blue', 'green'];
  const runMeta = r => (r.len / 1000).toFixed(1).replace('.', ',') + ' km · ' + r.drop + ' m' + (best[r.name] ? ' · ' + fmtTime(best[r.name]) : '');
  [...data.runs].sort((a, b) => order.indexOf(a.color) - order.indexOf(b.color) || b.len - a.len).forEach(r => {
    const li = document.createElement('li'), b = document.createElement('button'), i = document.createElement('i'), n = document.createElement('span'), m = document.createElement('span');
    i.style.background = COLORS[r.color]; n.className = 'n'; n.textContent = r.name; m.className = 'm'; m.textContent = runMeta(r); b.dataset.run = r.name;
    b.append(i, n, m); b.addEventListener('click', () => startRun(r)); li.appendChild(b); runList.appendChild(li);
  });
  $('#parkBtn').addEventListener('click', startPark);
  document.querySelectorAll('#qual button').forEach(b => { b.classList.toggle('on', b.dataset.q === qKey); b.setAttribute('aria-pressed', b.dataset.q === qKey); b.addEventListener('click', () => { if (b.dataset.q === qKey) return; store.set('are-q', b.dataset.q); location.reload(); }); });
  bigmap.addEventListener('click', e => {
    const rc = bigmap.getBoundingClientRect(), x = (e.clientX - rc.left) / rc.width * WX, z = (e.clientY - rc.top) / rc.height * WZ;
    const [u, v] = toPark(x, z); if (u > -20 && u < PL && Math.abs(v) < PH + 20) return startPark();
    let br = null, bd = 60; data.runs.forEach(r => { const d = Math.hypot(r.pts[0][0] - x, r.pts[0][1] - z); if (d < bd) { bd = d; br = r; } });
    if (br) return startRun(br);
    placeAt(clamp(x, 30, WX - 30), clamp(z, 30, WZ - 30), downhillYaw(x, z)); S.run = S.armed = null; S.timing = false; timerEl.style.display = 'none'; setChip(null, 'Fri åkning'); hideMenu();
  });
  $('#menuBtn').addEventListener('click', showMenu); mini.addEventListener('click', showMenu);

  // ================= styrning =================
  const keymap = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'fwd', KeyW: 'fwd', ArrowDown: 'back', KeyS: 'back', Space: 'jump' };
  const press = k => { input[k] = 1; if (S.air && k === 'fwd') S.flipF = true; if (S.air && k === 'back') S.flipB = true; };
  const release = k => { input[k] = 0; if (k === 'fwd') S.flipF = false; if (k === 'back') S.flipB = false; };
  let camMode = 0;
  addEventListener('keydown', e => {
    if (keymap[e.code]) { if (!e.repeat) press(keymap[e.code]); e.preventDefault(); }
    if (e.code === 'KeyM' || e.code === 'Escape') { if (menu.classList.contains('hide')) showMenu(); else if (started) hideMenu(); }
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
    if (nearLift && S.mode === 'ski' && !S.air) { S.mode = 'lift'; S.lift = nearLift; S.liftS = 0; S.v.set(0, 0, 0); S.timing = false; timerEl.style.display = 'none'; S.armed = null; setChip(null, nearLift.name + ' · tryck E för att hoppa fram'); toast(nearLift.name, 'Ny åktur uppåt'); }
  }
  function respawn() {
    if (S.mode === 'lift') return;
    const c = S.crumbs.length > 6 ? S.crumbs[S.crumbs.length - 6] : S.crumbs[0];
    if (c) { S.crumbs.length = Math.max(0, S.crumbs.length - 6); S.p.set(c[0], hAt(c[0], c[1]), c[1]); S.yaw = c[2]; } else S.p.y = hAt(S.p.x, S.p.z);
    S.v.set(0, 0, 0); S.air = false; S.mode = 'ski'; S.pitch = 0; S.pitchRate = 0; S.spinRate = 0; addTrack(true);
  }
  function crash(msg) { if (S.mode === 'crash') return; S.mode = 'crash'; S.crashT = 2.3; S.air = false; toast(msg, 'Tillbaka om ett ögonblick'); if (S.timing) { S.timing = false; timerEl.style.display = 'none'; setChip(S.run, 'Åket avbröts'); } }

  // ================= fysik =================
  const n = new THREE.Vector3(), f = new THREE.Vector3(), vl = new THREE.Vector3(), tmp = new THREE.Vector3(), gt = new THREE.Vector3(), _c = new THREE.Vector3();
  const PR3 = new THREE.Vector3(PR[0], 0, PR[1]);
  function takeoff() { S.air = true; S.airT = 0; S.spinTot = 0; S.pitchTot = 0; S.pitch = 0; S.pitchRate = 0; S.spinRate = 0; S.grabT = 0; S.flipF = S.flipB = false; S.airUp.copy(n); addTrack(true); }
  function landTrick() {
    const flips = Math.round(Math.abs(S.pitchTot) / TAU), half = Math.round(Math.abs(S.spinTot) / Math.PI), grab = S.grabT > 0.25;
    if (!flips && !half && !grab) { if (S.airT > 0.9) toast('Luftfärd ' + S.airT.toFixed(1).replace('.', ',') + ' s', null, 1.4); return; }
    const parts = [];
    if (flips) parts.push((['', 'dubbel ', 'trippel ', 'fyrdubbel '][Math.min(flips, 4) - 1]) + (S.pitchTot > 0 ? 'frontflip' : 'backflip'));
    if (half) parts.push(half * 180 + (flips ? '' : '°'));
    if (grab) parts.push('grab');
    let pts = half * 90 + flips * 500 + (grab ? 150 : 0) + Math.round(S.airT * 40); if (flips && half) pts = Math.round(pts * 1.5);
    S.score += pts; updateScore();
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
    if (pop) { S.v.y += 3.6; S.jumpHeld = true; }
    S.yaw = Math.atan2(S.v.x, S.v.z);
    const pts = Math.round(S.railT * 160) + 60; S.score += pts; updateScore();
    toast((r.type === 'box' ? 'Box' : 'Rail') + (S.railSide ? ' slide ' : ' 50-50 ') + S.railT.toFixed(1).replace('.', ',') + ' s', '+' + fmtNum(pts) + ' poäng', 1.8);
  }
  function physics(dt) {
    S.railCool -= dt;
    if (S.mode === 'lift') {
      const l = S.lift; S.liftS += dt * (l.type === 'gondola' ? 14 : 10); l.at(S.liftS, 1, S.p); S.p.y -= l.type === 'gondola' ? 3.6 : 2.9; S.yaw = l.yaw;
      if (S.liftS >= l.total) {
        if (l.name === 'Parkliften') { const [x, z] = fromPark(4, 0); placeAt(x, z, Math.atan2(PD[0], PD[1])); setChip({ color: 'park', name: 'Snowpark' }, 'Hopp till vänster · rails till höger · halfpipe nederst'); S.armed = S.run = null; return; }
        const x = l.b[0] + l.dx * 18, z = l.b[1] + l.dz * 18; placeAt(x, z, downhillYaw(x, z));
        let nr = null, bd = 140; data.runs.forEach(r => { const d = Math.hypot(r.pts[0][0] - x, r.pts[0][1] - z); if (d < bd) { bd = d; nr = r; } });
        setChip(nr, nr ? 'Startar här i närheten' : 'Fri åkning'); S.armed = nr; S.run = nr;
      }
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
    const sp0 = S.v.length();
    if (S.air) {
      S.v.y -= G * dt; S.v.addScaledVector(S.v, -0.5 * 1.2 * 0.45 / 80 * sp0 * dt);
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
          landTrick(); if (hs > 2) S.yaw = vy; S.pitch = 0; // landar man switch vänder man direkt framåt S.pitchRate = 0; S.spinRate = 0;
          S.v.multiplyScalar(1 - clamp(-vn / 45, 0, 0.22));
          for (let i = 0; i < 34; i++) emit(S.p.x, S.p.y + 0.1, S.p.z, S.v.x * 0.3 + (Math.random() - .5) * 4, Math.random() * 3, S.v.z * 0.3 + (Math.random() - .5) * 4);
        }
      }
    } else {
      S.tuck += ((input.fwd && !input.back ? 1 : 0) - S.tuck) * Math.min(1, dt * 6);
      const onPiste = pisteAt(S.p.x, S.p.z) > 0.4, ice = waterAt(S.p.x, S.p.z), pipe = S.park && inPipe(S.p.x, S.p.z);
      if (S.park) trailNormal(S.p.x, S.p.z, S.v.x, S.v.z, n); else normalAt(S.p.x, S.p.z, n);
      gt.set(0, -G, 0); gt.addScaledVector(n, G * n.y); S.v.addScaledVector(gt, dt); S.v.addScaledVector(n, -S.v.dot(n));
      const sp = S.v.length();
      // halfpipe: vänd med farten på väggarna
      if (pipe && n.y < 0.9 && Math.hypot(S.v.x, S.v.z) > 1 && Math.sin(S.yaw) * S.v.x + Math.cos(S.yaw) * S.v.z < 0) S.yaw += wrapPi(Math.atan2(S.v.x, S.v.z) - S.yaw) * Math.min(1, dt * 10);
      S.yaw += steer * lerp(2.3, 1.25, clamp(sp / 30, 0, 1)) * (input.back ? 1.4 : 1) * dt;
      f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); f.addScaledVector(n, -f.dot(n)).normalize();
      // skidorna glider åt båda håll längs sin axel: vid baklängesåkning vänds axeln
      let vf = S.v.dot(f); const backw = vf < 0; if (backw) { f.negate(); vf = -vf; }
      vl.copy(S.v).addScaledVector(f, -vf); const lat = vl.length();
      if (lat > 1e-4) {
        const k = input.back ? 3 : (onPiste ? 10 : 7), grip = ice ? 7 : onPiste ? 15 : 11;
        const dl = Math.min(lat * (1 - Math.exp(-k * dt)), grip * dt), lat2 = lat - dl, slip = Math.atan2(lat, vf + 0.01);
        const eff = input.back ? 0 : 0.95 * clamp(1 - slip / 0.55, 0, 1);
        vf = Math.sqrt(vf * vf + (lat * lat - lat2 * lat2) * eff);
        S.v.copy(f).multiplyScalar(vf).addScaledVector(vl, lat2 / lat);
        S.slip = lerp(S.slip, lat2 + (1 - eff) * dl / dt * 0.15, 0.2);
      } else S.slip *= 0.8;
      // åker baklänges långsamt: vänd runt
      if (backw && vf > 0.5 && sp < 4 && !steer) S.yaw += wrapPi(Math.atan2(S.v.x, S.v.z) - S.yaw) * Math.min(1, dt * 1.5);
      const spd = S.v.length();
      if (spd > 1e-3) {
        const mu = ice ? 0.022 : onPiste ? 0.045 : 0.075, cda = lerp(0.6, 0.27, S.tuck) + (input.back ? 0.25 : 0);
        let dec = mu * G * Math.max(n.y, 0.2) + 0.5 * 1.2 * cda / 80 * spd * spd + (onPiste ? 0 : 0.0007 * spd * spd);
        if (input.back) dec += 5.5; dec += Math.min(S.slip, 4) * (pipe ? 0.12 : 0.35);
        S.v.multiplyScalar(Math.max(0, spd - dec * dt) / spd);
      }
      if (input.fwd && spd < 5 && !input.back) S.v.addScaledVector(f, backw ? -1.8 * dt : 1.8 * dt);
      S.p.addScaledVector(S.v, dt);
      const gh = hAt(S.p.x, S.p.z), gap = S.p.y - gh, aReq = gap > 0 ? 2 * gap / (dt * dt) : 0;
      S.aReq = lerp(S.aReq, aReq, 0.35);
      if (input.jump && !S.jumpHeld) { takeoff(); S.v.addScaledVector(n, 4.6); S.jumpHeld = true; }
      else if (gap > 0.03 && S.aReq > G * n.y * 1.05 && spd > 6) {
        takeoff();
        if (pipe) { // håll åkaren över röret
          const [, pv] = toPark(S.p.x, S.p.z), out = S.v.dot(PR3) * Math.sign(pv - PIPE.v);
          if (out > 0) S.v.addScaledVector(PR3, -Math.sign(pv - PIPE.v) * out * 1.15);
        }
      }
      else { S.p.y = gh; if (S.park) trailNormal(S.p.x, S.p.z, S.v.x, S.v.z, n); else normalAt(S.p.x, S.p.z, n); const s0 = S.v.length(); S.v.addScaledVector(n, -S.v.dot(n)); const s1 = S.v.length(); if (s1 > 1e-4) S.v.multiplyScalar(lerp(s1, s0, 0.985) / s1); }
      const sprayAmt = (input.back ? 1 : 0) + clamp(S.slip / 3, 0, 1) + (onPiste ? 0 : clamp(spd / 30, 0, 0.7));
      if (spd > 3 && Math.random() < sprayAmt * 0.9) { const rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw), side = steer >= 0 ? -1 : 1;
        for (let i = 0; i < 2; i++) emit(S.p.x + rx * 0.2 * side, S.p.y + 0.05, S.p.z + rz * 0.2 * side, S.v.x * 0.35 + rx * side * 2 + (Math.random() - .5) * 2, 1 + Math.random() * 2.2, S.v.z * 0.35 + rz * side * 2 + (Math.random() - .5) * 2); }
      S.trackD += spd * dt; if (S.trackD > 0.8 && S.mode === 'ski' && !S.air) { S.trackD = 0; addTrack(false); }
    }
    if (!input.jump) S.jumpHeld = false;
    const [pu, pv] = toPark(S.p.x, S.p.z); S.park = pu > -10 && pu < PL + 10 && Math.abs(pv) < PH + 10;
    if (S.park && S.mode === 'ski') tryRail();
    if (S.p.x < 15 || S.p.x > WX - 15 || S.p.z < 15 || S.p.z > WZ - 15) { S.p.x = clamp(S.p.x, 15, WX - 15); S.p.z = clamp(S.p.z, 15, WZ - 15); S.v.multiplyScalar(-0.3); }
    if (S.mode === 'ski' && treeHit(S.p.x, S.p.z, S.p.y)) { if (S.v.length() > 4.5) crash('Rakt in i en gran!'); else S.v.multiplyScalar(-0.2); }
  }

  // ================= kamera =================
  const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camDir = new THREE.Vector3(0, 0, 1);
  function updateCamera(dt) {
    const sp = S.v.length(); tmp.set(S.v.x, 0, S.v.z);
    const want = (sp > 2 && tmp.length() > 1 && S.mode !== 'lift') ? tmp.normalize() : _v.set(Math.sin(S.yaw), 0, Math.cos(S.yaw));
    camDir.lerp(want, 1 - Math.exp(-dt * (S.air ? 1.5 : 3))).normalize();
    const dist = [8.5, 4.6, 0][camMode], hgt = [3.4, 2, 1.65][camMode];
    let target;
    if (S.mode === 'lift') target = tmp.copy(S.p).addScaledVector(camDir, -10).add(_v.set(S.lift.rx * 9, 4, S.lift.rz * 9));
    else target = tmp.copy(S.p).addScaledVector(camDir, -dist).setY(S.p.y + hgt);
    if (camMode === 2 && S.mode !== 'lift') target.addScaledVector(camDir, 0.3);
    const minY = hAt(target.x, target.z) + 1.4; if (target.y < minY) target.y = minY;
    if (camInit) { camPos.copy(target); camInit = false; } else camPos.lerp(target, camMode === 2 ? 1 : 1 - Math.exp(-dt * 7));
    camera.position.copy(camPos);
    camLook.copy(S.p).addScaledVector(camDir, camMode === 2 ? 20 : 4.5); camLook.y += camMode === 2 ? 0.6 : 1.3; camera.lookAt(camLook);
    camera.fov = lerp(camera.fov, 60 + clamp(sp / 35, 0, 1) * 14, 0.05); camera.updateProjectionMatrix();
    // skuggkameran följer åkaren, låst till texelrutnätet
    const tx = Q.shadowR * 2 / Q.shadow; sun.target.position.set(Math.round(S.p.x / tx) * tx, Math.round(S.p.y / tx) * tx, Math.round(S.p.z / tx) * tx); sun.position.copy(sun.target.position).addScaledVector(SUN, 400);
    sk.root.visible = (camMode !== 2 || S.mode === 'crash') && !(S.mode === 'lift' && S.lift.type === 'gondola');
  }

  // ================= pose =================
  const qb = new THREE.Quaternion(), mb = new THREE.Matrix4(), right = new THREE.Vector3(), upv = new THREE.Vector3();
  function pose(dt, time) {
    sk.root.position.copy(S.p);
    rideChair.visible = rideGond.visible = false;
    const k = 1 - Math.exp(-dt * 12);
    if (S.mode === 'lift') {
      const car = S.lift.type === 'gondola' ? rideGond : rideChair; car.visible = true; car.position.copy(S.p); car.position.y += S.lift.type === 'gondola' ? 1.0 : 0.45; car.rotation.set(0, S.yaw, 0);
      sk.root.quaternion.setFromAxisAngle(_up, S.yaw); sk.pivot.rotation.set(0, 0, 0); sk.body.rotation.set(0, 0, 0); sk.lean.rotation.set(0, 0, 0);
      setLimbs(0.9, 0.1, 0, 0, time, true); return;
    }
    normalAt(S.p.x, S.p.z, n);
    upv.copy(S.air ? S.airUp : S.mode === 'grind' ? _up : n);
    f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); f.addScaledVector(upv, -f.dot(upv)).normalize();
    right.crossVectors(upv, f).normalize(); mb.makeBasis(right, upv, f); qb.setFromRotationMatrix(mb);
    sk.root.quaternion.slerp(qb, S.mode === 'grind' || S.air ? 1 : 1 - Math.exp(-dt * 14));
    const steer = clamp(input.l - input.r + input.stick, -1, 1), sp = S.v.length();
    if (S.mode === 'crash') { sk.pivot.rotation.x += dt * 7; sk.pivot.rotation.z += dt * 3; setLimbs(0.5, 0.2, 0, 0, time * 3, false, true); return; }
    sk.pivot.rotation.x = S.air ? S.pitch : lerp(wrapPi(sk.pivot.rotation.x), 0, k); sk.pivot.rotation.z = lerp(wrapPi(sk.pivot.rotation.z), 0, k);
    sk.body.rotation.x = lerp(sk.body.rotation.x, S.air || S.mode === 'grind' ? 0 : Math.asin(clamp(f.y, -1, 1)) * 0.8, k);
    sk.body.rotation.z = lerp(sk.body.rotation.z, S.air || S.mode === 'grind' ? 0 : -Math.asin(clamp(right.y, -1, 1)) * 0.6, k);
    const flipping = S.air && Math.abs(S.pitchRate) > 1.5, grabbing = S.air && input.jump && S.airT > 0.15;
    const crouch = Math.max(S.tuck, input.back && !S.air ? 0.35 : 0.15, S.air ? 0.45 : 0, flipping || grabbing ? 0.95 : 0, S.mode === 'grind' ? 0.4 : 0);
    setLimbs(crouch, S.air ? 0 : S.tuck, grabbing ? 1 : 0, S.mode === 'grind' ? 1 : 0, time, false);
    sk.lean.rotation.z = lerp(sk.lean.rotation.z, S.air || S.mode === 'grind' ? 0 : -steer * clamp(sp / 14, 0, 1) * 0.55, 1 - Math.exp(-dt * 6));
    sk.lean.rotation.y = lerp(sk.lean.rotation.y, input.back && sp > 2 && !S.air ? (steer >= 0 ? 0.9 : -0.9) : 0, 1 - Math.exp(-dt * 8));
  }
  function setLimbs(c, tuck, grab, balance, time, sitting, flail) {
    const th = sitting ? 1.45 : 0.25 + c * 0.85, L = 0.4;
    sk.legs.forEach((l, i) => { l.hip.rotation.x = -th; l.knee.rotation.x = sitting ? 1.5 : th * 2; l.ankle.rotation.x = sitting ? 0 : -th; l.hip.position.y = sitting ? 0.62 : 0.12 + 2 * L * Math.cos(th) * 0.98; if (flail) l.hip.rotation.x += Math.sin(time * 2 + i) * 0.6; });
    sk.pelvis.position.y = sitting ? 0.62 : 0.14 + 2 * L * Math.cos(th);
    sk.torso.rotation.x = sitting ? -0.1 : 0.15 + c * 0.75 + tuck * 0.2;
    sk.arms.forEach((a, i) => {
      const s = i ? 1 : -1;
      if (grab && i === 1) { a.sh.rotation.set(-0.3, 0, 0.35); a.el.rotation.x = -0.2; a.pl.rotation.x = 1.1; return; }
      a.sh.rotation.x = lerp(-0.45, -1.35, tuck) + (flail ? Math.sin(time * 3 + i) * 1.2 : 0); a.sh.rotation.y = 0; a.sh.rotation.z = s * -lerp(0.18, 0.06, tuck) + (balance ? s * -1.1 : 0);
      a.el.rotation.x = lerp(-0.55, -1.1, tuck); a.pl.rotation.x = lerp(0.55, 1.75, tuck);
    });
  }

  // ================= huvudloop =================
  let last = performance.now(), simTime = 0, hudT = 0, nearT = 0, lastPrompt = null;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    U.time.value = now / 1000;
    if (!paused && !api.freeze) {
      simTime += dt;
      const steps = Math.ceil(dt / (1 / 120)); for (let i = 0; i < steps; i++) physics(dt / steps);
      S.crumbT += dt; if (S.crumbT > 0.5 && S.mode === 'ski' && !S.air && S.v.length() > 1) { S.crumbT = 0; S.crumbs.push([S.p.x, S.p.z, S.yaw]); if (S.crumbs.length > 60) S.crumbs.shift(); }
      if (S.armed && S.mode === 'ski') {
        const r = S.armed, d0 = Math.hypot(S.p.x - r.pts[0][0], S.p.z - r.pts[0][1]);
        if (d0 > 18 && d0 < 90) { S.timing = true; S.run = r; S.t0 = simTime; S.armed = null; S.offT = 0; timerEl.style.display = 'block'; setChip(r, LEVEL[r.color] + (best[r.name] ? ' · rekord ' + fmtTime(best[r.name]) : '')); }
        else if (d0 >= 90) S.armed = null;
      }
      if (S.timing) {
        const r = S.run, t = simTime - S.t0; timerEl.textContent = fmtTime(t); const e = r.pts[r.pts.length - 1];
        if (Math.hypot(S.p.x - e[0], S.p.z - e[1]) < 35) {
          S.timing = false; const rec = !best[r.name] || t < best[r.name]; if (rec) { best[r.name] = t; store.set('are-best', best); }
          toast('Mål! ' + fmtTime(t), rec ? 'Nytt rekord i ' + r.name : 'Rekord ' + fmtTime(best[r.name]), 4); setChip(r, 'I mål · ' + fmtTime(t));
          const b = runList.querySelector(`button[data-run="${CSS.escape(r.name)}"] .m`); if (b) b.textContent = runMeta(r);
        } else if ((nearT += dt) > 0.25) {
          nearT = 0; let md = 1e9; for (let k = 0; k < r.pts.length; k += 2) md = Math.min(md, Math.hypot(r.pts[k][0] - S.p.x, r.pts[k][1] - S.p.z));
          S.offT = md > 110 ? S.offT + 0.25 : 0; if (S.offT > 3) { S.timing = false; timerEl.style.display = 'none'; toast('Utanför banan', 'Tidtagningen stoppad'); setChip(r, 'Diskad'); }
        }
      }
      nearLift = null; if (S.mode === 'ski' && !S.air) for (const l of lifts) if (Math.hypot(S.p.x - l.a[0], S.p.z - l.a[1]) < 26) nearLift = l;
      const pr = S.mode === 'lift' ? 'Hoppa fram till toppen' : nearLift ? 'Åk ' + nearLift.name : '';
      if (pr !== lastPrompt) { lastPrompt = pr; promptEl.style.display = pr ? 'block' : 'none'; promptEl.textContent = ''; if (pr) { const b = document.createElement('b'); b.textContent = 'E'; promptEl.append(b, pr); } bLift.style.display = pr ? 'block' : 'none'; }
      updateTrees(S.p.x, S.p.z, false);
    }
    for (let i = 0; i < SPN; i++) if (spLife[i] > 0) { spLife[i] -= dt; spVel[i * 3 + 1] -= 6 * dt; spPos[i * 3] += spVel[i * 3] * dt; spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt; spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt; if (spLife[i] <= 0) spPos[i * 3 + 1] = -9999; }
    spGeo.attributes.position.needsUpdate = true;
    for (let i = 0; i < SFN; i++) { let y = sf[i * 3 + 1] - dt * 0.35; if (y < 0) y += 50; sf[i * 3 + 1] = y; sf[i * 3] += Math.sin(simTime * 0.5 + i) * dt * 0.3; }
    sfGeo.attributes.position.needsUpdate = true;
    dust.position.set(Math.floor(camera.position.x / 100) * 100, camera.position.y - 20, Math.floor(camera.position.z / 100) * 100);
    animateLifts(simTime); pose(dt, simTime); updateCamera(dt); sky.position.copy(camera.position);
    if ((hudT += dt) > 0.08) { hudT = 0; spdEl.firstChild.nodeValue = S.mode === 'lift' ? 0 : Math.round(S.v.length() * 3.6); altEl.textContent = fmtNum(S.p.y) + ' m ö.h.'; drawMini(); }
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) toastEl.style.opacity = 0; }
    if (audio) {
      const sp = S.mode === 'ski' ? S.v.length() : 0, t = audio.ac.currentTime;
      audio.wind.g.gain.setTargetAtTime(clamp(sp / 40, 0, 1) ** 1.6 * 0.5 + (S.air ? 0.05 : 0), t, 0.1); audio.wind.fl.frequency.setTargetAtTime(300 + sp * 22, t, 0.1);
      audio.scrape.g.gain.setTargetAtTime(S.mode === 'ski' && !S.air ? clamp(S.slip / 5 + (input.back && sp > 2 ? 0.4 : 0), 0, 0.6) * 0.25 : 0, t, 0.05);
      audio.grind.g.gain.setTargetAtTime(S.mode === 'grind' ? 0.12 : 0, t, 0.03);
    }
    if (composer) composer.render(dt); else renderer.render(scene, camera);
  }
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); if (composer) { composer.setPixelRatio(renderer.getPixelRatio()); composer.setSize(w, h); } }
  addEventListener('resize', resize); resize();
  const st = data.runs[0]; placeAt(st.pts[0][0], st.pts[0][1], Math.atan2(st.pts[5][0] - st.pts[0][0], st.pts[5][1] - st.pts[0][1])); S.run = st; setChip(st, 'Välj backe');
  updateScore(); loadEl.remove(); drawBigMap();
  const api = window.__are = { freeze: false, S, input, placeAt, setCam: m => { camMode = m; }, camera, startRun, startPark, data, toPark, fromPark, hAt, press, release, sim: t => { for (let i = 0; i < t * 120; i++) { physics(1 / 120); if (i % 60 === 0) updateTrees(S.p.x, S.p.z, false); } } };
  requestAnimationFrame(frame);
}
main().catch(e => { showErr('Kunde inte starta: ' + e.message); console.error(e); });

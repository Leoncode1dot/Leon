// Åre skidspel — terräng från riktig höjddata (Terrarium DEM), backar/liftar ungefärliga.
(() => {
'use strict';
const $ = s => document.querySelector(s);
const errBox = $('#err');
window.addEventListener('error', e => { errBox.style.display = 'block'; errBox.textContent = 'Fel: ' + e.message; });
if (matchMedia('(pointer: coarse)').matches) document.documentElement.classList.add('coarse');

const COLORS = { green: '#2a9d48', blue: '#1f6fd1', red: '#d9302c', black: '#141414' };
const LEVEL = { green: 'Grön', blue: 'Blå', red: 'Röd', black: 'Svart' };
const G = 9.81;

// ---------- small helpers ----------
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
function hash2(x, y) { let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function vnoise(x, y) {
  const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  return lerp(lerp(hash2(xi, yi), hash2(xi + 1, yi), u), lerp(hash2(xi, yi + 1), hash2(xi + 1, yi + 1), u), v);
}
const fbm = (x, y) => vnoise(x, y) * 0.55 + vnoise(x * 2.1, y * 2.1) * 0.3 + vnoise(x * 4.3, y * 4.3) * 0.15;
function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const fmtTime = t => { const m = Math.floor(t / 60), s = t - m * 60; return m + ':' + (s < 10 ? '0' : '') + s.toFixed(1); };

let best = {};
try { best = JSON.parse(localStorage.getItem('are-best') || '{}') || {}; } catch (e) { best = {}; }
const saveBest = () => { try { localStorage.setItem('are-best', JSON.stringify(best)); } catch (e) {} };

async function main() {
  const [data, bmp] = await Promise.all([
    fetch('are.json').then(r => r.json()),
    fetch('terrain.png').then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }))
  ]);
  const M = data.meta, NX = M.nx, NZ = M.nz, SP = M.sp, WX = (NX - 1) * SP, WZ = (NZ - 1) * SP, LAKE = M.lake;
  // decode heights
  const cv = document.createElement('canvas'); cv.width = NX; cv.height = NZ;
  const cx = cv.getContext('2d', { willReadFrequently: true }); cx.drawImage(bmp, 0, 0);
  const px = cx.getImageData(0, 0, NX, NZ).data;
  const HG = new Float32Array(NX * NZ);
  for (let i = 0; i < NX * NZ; i++) HG[i] = M.base + (px[i * 4] * 256 + px[i * 4 + 1]) / M.scale;
  const hv = (i, j) => HG[clamp(j, 0, NZ - 1) * NX + clamp(i, 0, NX - 1)];
  function hLin(x, z) {
    const fx = clamp(x / SP, 0, NX - 1.001), fz = clamp(z / SP, 0, NZ - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
    return lerp(lerp(hv(i, j), hv(i + 1, j), tx), lerp(hv(i, j + 1), hv(i + 1, j + 1), tx), tz);
  }
  const cr = (p0, p1, p2, p3, t) => p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
  function hAt(x, z) { // bicubic: smooth for physics
    const fx = clamp(x / SP, 0, NX - 1.001), fz = clamp(z / SP, 0, NZ - 1.001), i = fx | 0, j = fz | 0, tx = fx - i, tz = fz - j;
    const r = k => cr(hv(i - 1, j + k), hv(i, j + k), hv(i + 1, j + k), hv(i + 2, j + k), tx);
    return Math.max(cr(r(-1), r(0), r(1), r(2), tz), LAKE);
  }
  const _n = new THREE.Vector3();
  function normalAt(x, z, out = _n) { const d = 1.2; return out.set(hAt(x - d, z) - hAt(x + d, z), 2 * d, hAt(x, z - d) - hAt(x, z + d)).normalize(); }
  function downhillYaw(x, z) { const n = normalAt(x, z, new THREE.Vector3()); return Math.atan2(n.x, n.z); }

  // ---------- masks: pistes, lift corridors, forest ----------
  const MW = 1024, CX = WX / MW, CZ = WZ / MW;
  const mask = document.createElement('canvas'); mask.width = mask.height = MW;
  const mx = mask.getContext('2d');
  mx.fillStyle = '#000'; mx.fillRect(0, 0, MW, MW);
  mx.lineCap = mx.lineJoin = 'round';
  const toM = (x, z) => [x / CX, z / CZ];
  function strokePath(pts, w, col) { mx.strokeStyle = col; mx.lineWidth = w / CX; mx.beginPath(); pts.forEach((p, k) => { const [a, b] = toM(p[0], p[1]); k ? mx.lineTo(a, b) : mx.moveTo(a, b); }); mx.stroke(); }
  mx.globalCompositeOperation = 'lighter';
  mx.filter = 'blur(1.5px)';
  data.runs.forEach(r => strokePath(r.pts, r.color === 'green' ? 40 : r.color === 'black' ? 34 : 44, '#ff0000'));
  data.lifts.forEach(l => strokePath([l.a, l.b], 22, '#0000ff'));
  mx.filter = 'none'; mx.globalCompositeOperation = 'source-over';
  const md = mx.getImageData(0, 0, MW, MW);
  const PISTE = new Float32Array(MW * MW), FOREST = new Float32Array(MW * MW);
  for (let j = 0; j < MW; j++) for (let i = 0; i < MW; i++) {
    const k = j * MW + i, x = (i + .5) * CX, z = (j + .5) * CZ, h = hLin(x, z);
    const p = md.data[k * 4] / 255, l = md.data[k * 4 + 2] / 255;
    PISTE[k] = p;
    const tl = 790 + 90 * (fbm(x / 600, z / 600) - .5);
    let f = clamp((tl - h) / 70, 0, 1) * clamp(fbm(x / 160 + 7, z / 160) * 1.7 - 0.25, 0, 1);
    if (h < LAKE + 1.5) f = 0;
    const vil = Math.hypot((x - 2800) / 700, (z - 4980) / 260); if (vil < 1) f *= vil * vil;
    f *= clamp(1 - p * 1.8, 0, 1) * clamp(1 - l * 1.8, 0, 1);
    FOREST[k] = f;
    md.data[k * 4 + 1] = f * 255; md.data[k * 4 + 3] = 255;
  }
  mx.putImageData(md, 0, 0);
  const maskAt = (arr, x, z) => arr[clamp((z / CZ) | 0, 0, MW - 1) * MW + clamp((x / CX) | 0, 0, MW - 1)];

  // ---------- renderer / scene ----------
  const canvas = $('#gl');
  const mobile = document.documentElement.classList.contains('coarse');
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: !mobile, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio, mobile ? 1.5 : 2));
  renderer.outputEncoding = THREE.sRGBEncoding;
  renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene();
  const FOGC = new THREE.Color('#c9dced');
  scene.fog = new THREE.FogExp2(FOGC, 0.00021);
  const camera = new THREE.PerspectiveCamera(62, 1, 0.3, 40000);
  const SUN = new THREE.Vector3(-0.75, 0.4, 0.45).normalize(); // låg vintersol från sydväst

  // sky dome
  const sky = new THREE.Mesh(new THREE.SphereGeometry(30000, 32, 16), new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    uniforms: { sun: { value: SUN } },
    vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); vec4 p = modelViewMatrix*vec4(position,1.); gl_Position = projectionMatrix*p; gl_Position.z = gl_Position.w; }',
    fragmentShader: `varying vec3 vD; uniform vec3 sun;
      void main(){ float y = max(vD.y, -0.1);
        vec3 top = vec3(0.13,0.33,0.66), hor = vec3(0.79,0.87,0.94);
        vec3 c = mix(hor, top, pow(clamp(y,0.,1.), 0.55));
        float s = max(dot(normalize(vD), sun), 0.);
        c += vec3(1.0,0.85,0.6)*pow(s, 8.)*0.35 + vec3(1.,.95,.85)*pow(s, 900.)*3.;
        gl_FragColor = vec4(c,1.); }`
  }));
  sky.renderOrder = -1; scene.add(sky);

  scene.add(new THREE.HemisphereLight(0x9fc2ee, 0xdfe6ef, 0.42));
  const sun = new THREE.DirectionalLight(0xffeedd, 2.5);
  sun.castShadow = true;
  sun.shadow.mapSize.set(mobile ? 1024 : 2048, mobile ? 1024 : 2048);
  Object.assign(sun.shadow.camera, { left: -55, right: 55, top: 55, bottom: -55, near: 1, far: 600 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.04;
  scene.add(sun, sun.target);

  // ---------- terrain mesh ----------
  const tg = new THREE.PlaneGeometry(WX, WZ, NX - 1, NZ - 1);
  tg.rotateX(-Math.PI / 2); tg.translate(WX / 2, 0, WZ / 2);
  const tp = tg.attributes.position;
  for (let k = 0; k < tp.count; k++) tp.setY(k, Math.max(HG[k], LAKE));
  tg.computeVertexNormals();
  const maskTex = new THREE.CanvasTexture(mask); maskTex.flipY = false; maskTex.anisotropy = 4;
  const tmat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.82, metalness: 0 });
  tmat.onBeforeCompile = sh => {
    sh.uniforms.maskTex = { value: maskTex }; sh.uniforms.wsize = { value: new THREE.Vector2(WX, WZ) }; sh.uniforms.lakeH = { value: LAKE };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec3 vNw;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvW = (modelMatrix*vec4(transformed,1.0)).xyz; vNw = normalize(mat3(modelMatrix)*objectNormal);');
    sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      { vec2 q = vW.xz*0.07; float a = vn(q), bx = vn(q+vec2(0.04,0.)), bz = vn(q+vec2(0.,0.04));
        vec2 q2 = vW.xz*0.6; float c = vn(q2), cx2 = vn(q2+vec2(0.05,0.)), cz2 = vn(q2+vec2(0.,0.05));
        vec3 pw = vec3(a-bx, 0., a-bz)*9.0*(1.0 - texture2D(maskTex, vW.xz/wsize).r*0.65) + vec3(c-cx2, 0., c-cz2)*2.2*(1.0 - smoothstep(15.,60.,length(vW-cameraPosition)));
        normal = normalize(normal + (viewMatrix*vec4(pw,0.)).xyz); }`)
      .replace('#include <common>', `#include <common>
      varying vec3 vW; varying vec3 vNw; uniform sampler2D maskTex; uniform vec2 wsize; uniform float lakeH;
      float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
      float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
        return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }`)
      .replace('#include <map_fragment>', `
      vec4 mk = texture2D(maskTex, vW.xz / wsize);
      float dist = length(vW - cameraPosition);
      vec3 N = normalize(vNw);
      float slope = 1.0 - N.y;
      float n1 = vn(vW.xz*0.012), n2 = vn(vW.xz*0.35), n3 = vn(vW.xz*3.1);
      vec3 snow = vec3(0.9,0.925,0.97) * (0.95 + 0.05*n2) * (0.985 + 0.015*n3);
      // pist: preparerad manchester längs fallinjen
      vec2 fall = length(N.xz) > 0.01 ? normalize(N.xz) : vec2(0.,1.);
      float cord = sin(dot(vW.xz, vec2(-fall.y, fall.x))*14.0);
      float near = 1.0 - smoothstep(4.0, 16.0, dist);
      vec3 groomed = vec3(0.965,0.975,1.0) * (1.0 - 0.035*cord*near);
      vec3 col = mix(snow, groomed, mk.r);
      // vindblåst fjäll ovan trädgränsen
      float alp = smoothstep(1050., 1300., vW.y);
      float rockA = smoothstep(0.40, 0.62, slope + (n1-.5)*0.25 + (n2-.5)*0.08);
      rockA = max(rockA, alp * smoothstep(0.62, 0.8, n1*0.7 + n3*0.3) * 0.55);
      rockA *= (1.0 - mk.r);
      vec3 rock = mix(vec3(0.30,0.29,0.29), vec3(0.47,0.45,0.42), n2) * (0.85 + 0.3*n3);
      col = mix(col, rock, rockA);
      // skog: mörkare snö under träd, grön ton på avstånd där inga träd ritas
      col = mix(col, col*vec3(0.86,0.9,0.93), mk.g*0.55);
      vec3 forestFar = mix(vec3(0.16,0.24,0.21), vec3(0.85,0.88,0.9), 0.28 + 0.12*n2);
      col = mix(col, forestFar, mk.g * smoothstep(800.0, 1200.0, dist) * 0.9);
      // isad sjö
      float ice = 1.0 - smoothstep(lakeH + 0.05, lakeH + 0.6, vW.y);
      vec3 iceC = mix(vec3(0.78,0.86,0.93), vec3(0.9,0.94,0.98), smoothstep(0.4,0.7,n1 + n3*0.2));
      col = mix(col, iceC, ice);
      diffuseColor.rgb = col;`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, 0.62, mk.r*0.6), 0.28, ice);')
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
      { vec2 cell = floor(vW.xz*5.0); float hh = h21(cell);
        vec3 vd = normalize(cameraPosition - vW);
        float tw = pow(max(0., sin(hh*80.0 + dot(vd, vec3(31.,17.,23.)))), 60.0);
        float dotm = 1.0 - smoothstep(0.08, 0.16, length(fract(vW.xz*5.0) - 0.5));
        totalEmissiveRadiance += vec3(1.0,0.98,0.95) * tw * dotm * step(0.85, hh) * (1.0 - rockA) * (1.0 - smoothstep(8.,35.,dist)) * 0.8; }`);
  };
  const terrain = new THREE.Mesh(tg, tmat); terrain.receiveShadow = true; scene.add(terrain);

  // omgivande fjäll (horisont) — fantasifjäll i dimman runt kartan
  {
    const S = 46000, N = 120, og = new THREE.PlaneGeometry(S, S, N, N);
    og.rotateX(-Math.PI / 2); og.translate(WX / 2, 0, WZ / 2);
    const p = og.attributes.position, cols = new Float32Array(p.count * 3);
    for (let k = 0; k < p.count; k++) {
      const x = p.getX(k), z = p.getZ(k);
      const ex = clamp(x, 0, WX), ez = clamp(z, 0, WZ), d = Math.hypot(x - ex, z - ez);
      const edge = hLin(ex, ez) - 4;
      const mtn = LAKE + Math.pow(fbm(x / 5200 + 3, z / 5200 + 9), 2.2) * 2300 * smoothstep(1500, 6000, d);
      const lakeBand = (z > WZ * 0.72 && z < WZ * 1.05) ? 0.25 : 1;
      let y = lerp(edge, LAKE + (mtn - LAKE) * lakeBand, smoothstep(0, 5000, d));
      if (d === 0) y = Math.min(edge, LAKE + 200) - 30;
      p.setY(k, y);
    }
    og.computeVertexNormals();
    for (let k = 0; k < p.count; k++) {
      const ny = og.attributes.normal.getY(k), y = p.getY(k);
      const r = clamp((0.86 - ny) * 5, 0, 1) * 0.6, f = clamp((780 - y) / 200, 0, 1) * 0.5;
      const c = new THREE.Color(0.93, 0.95, 0.98).lerp(new THREE.Color(0.35, 0.36, 0.38), r).lerp(new THREE.Color(0.22, 0.3, 0.27), f);
      cols.set([c.r, c.g, c.b], k * 3);
    }
    og.setAttribute('color', new THREE.BufferAttribute(cols, 3));
    const outer = new THREE.Mesh(og, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }));
    outer.position.y = -2; scene.add(outer);
    function smoothstep(a, b, v) { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); }
  }

  // ---------- träd (granar, laddas i bitar runt åkaren) ----------
  function treeGeometry() {
    const parts = [];
    const add = (g, c0, c1, yMid) => {
      g = g.toNonIndexed(); const p = g.attributes.position, c = new Float32Array(p.count * 3);
      for (let k = 0; k < p.count; k++) { const t = clamp((p.getY(k) - yMid) * 6 + 0.5, 0, 1); const r = lerp(c0[0], c1[0], t), gg = lerp(c0[1], c1[1], t), b = lerp(c0[2], c1[2], t); c.set([r, gg, b], k * 3); }
      g.setAttribute('color', new THREE.BufferAttribute(c, 3)); parts.push(g);
    };
    const trunk = new THREE.CylinderGeometry(0.018, 0.03, 0.2, 5); trunk.translate(0, 0.1, 0);
    add(trunk, [0.25, 0.17, 0.12], [0.25, 0.17, 0.12], 0);
    [[0.27, 0.42, 0.12], [0.22, 0.36, 0.36], [0.16, 0.3, 0.58], [0.09, 0.22, 0.78]].forEach(([r, h, y]) => {
      const cg = new THREE.ConeGeometry(r, h, 7, 1, false); cg.translate(0, y + h / 2, 0);
      add(cg, [0.07, 0.15, 0.11], [0.88, 0.92, 0.96], y + h * 0.62);
    });
    let n = 0; parts.forEach(g => n += g.attributes.position.count);
    const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3); let o = 0;
    parts.forEach(g => { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); col.set(g.attributes.color.array, o * 3); o += g.attributes.position.count; });
    const out = new THREE.BufferGeometry();
    out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); out.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return out;
  }
  const MAXT = mobile ? 9000 : 20000, CH = 250, TREE_R = mobile ? 850 : 1150;
  const trees = new THREE.InstancedMesh(treeGeometry(), new THREE.MeshLambertMaterial({ vertexColors: true }), MAXT);
  trees.castShadow = true; trees.frustumCulled = false; trees.count = 0; scene.add(trees);
  const chunkCache = new Map(); let chunkKey = '';
  function chunkTrees(ci, cj) {
    const key = ci + ',' + cj; if (chunkCache.has(key)) return chunkCache.get(key);
    const r = rng(ci * 7919 + cj * 104729 + 17), list = [], cell = 9;
    for (let z = cj * CH; z < (cj + 1) * CH; z += cell) for (let x = ci * CH; x < (ci + 1) * CH; x += cell) {
      const tx = x + r() * cell, tz = z + r() * cell, rr = r(), hs = r(), rot = r();
      if (tx < 0 || tz < 0 || tx > WX || tz > WZ) continue;
      const f = maskAt(FOREST, tx, tz); if (rr > f * 0.9) continue;
      const h = 6 + hs * 11 * (0.5 + f * 0.5);
      list.push(tx, hLin(tx, tz) - 0.3, tz, h, rot * 6.28);
    }
    const arr = new Float32Array(list); chunkCache.set(key, arr); return arr;
  }
  const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _up = new THREE.Vector3(0, 1, 0);
  function updateTrees(x, z, force) {
    const ci = Math.floor(x / CH), cj = Math.floor(z / CH), key = ci + ',' + cj;
    if (key === chunkKey && !force) return; chunkKey = key;
    const R = Math.ceil(TREE_R / CH), cand = [];
    for (let j = cj - R; j <= cj + R; j++) for (let i = ci - R; i <= ci + R; i++) {
      const d = Math.hypot((i + .5) * CH - x, (j + .5) * CH - z); if (d < TREE_R + CH * .7) cand.push([d, i, j]);
    }
    cand.sort((a, b) => a[0] - b[0]); let n = 0;
    for (const [, i, j] of cand) {
      const a = chunkTrees(i, j);
      for (let k = 0; k < a.length && n < MAXT; k += 5) {
        _q.setFromAxisAngle(_up, a[k + 4]); _s.set(a[k + 3], a[k + 3] * (0.9 + (a[k + 4] % 1) * 0.25), a[k + 3]); _p.set(a[k], a[k + 1], a[k + 2]);
        trees.setMatrixAt(n++, _m4.compose(_p, _q, _s));
      }
    }
    trees.count = n; trees.instanceMatrix.needsUpdate = true;
  }
  function treeHit(x, z, y) {
    const ci = Math.floor(x / CH), cj = Math.floor(z / CH);
    for (let j = cj - 1; j <= cj + 1; j++) for (let i = ci - 1; i <= ci + 1; i++) {
      const key = i + ',' + j; if (!chunkCache.has(key)) continue; const a = chunkCache.get(key);
      for (let k = 0; k < a.length; k += 5) {
        const dx = a[k] - x, dz = a[k + 2] - z; if (dx * dx + dz * dz < 0.85 && y < a[k + 1] + a[k + 3] * 0.8) return true;
      }
    }
    return false;
  }

  // ---------- pistmarkeringar & skyltar ----------
  function textSprite(text, bg, w = 512) {
    const c = document.createElement('canvas'); c.width = w; c.height = 128; const g = c.getContext('2d');
    g.fillStyle = bg; g.fillRect(0, 0, w, 128); g.fillStyle = '#fff'; g.fillRect(0, 108, w, 20);
    g.font = '700 70px "Barlow Condensed", "Arial Narrow", sans-serif'; g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(text, w / 2, 56);
    const t = new THREE.CanvasTexture(c); t.encoding = THREE.sRGBEncoding;
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: t, fog: true })); s.scale.set(w / 128 * 2.6, 2.6, 1); return s;
  }
  {
    const poles = [];
    data.runs.forEach(r => {
      const w = (r.color === 'green' ? 40 : r.color === 'black' ? 34 : 44) / 2 - 2;
      for (let k = 2; k < r.pts.length - 2; k += 3) {
        const [x0, z0] = r.pts[k - 1], [x1, z1] = r.pts[k + 1], dx = x1 - x0, dz = z1 - z0, l = Math.hypot(dx, dz) || 1;
        const [x, z] = r.pts[k];
        for (const s of [-1, 1]) { const px2 = x - dz / l * w * s, pz2 = z + dx / l * w * s; poles.push([px2, hLin(px2, pz2), pz2, r.color]); }
      }
      const [sx, sz] = r.pts[0], [nx2, nz2] = r.pts[Math.min(4, r.pts.length - 1)];
      const sg = textSprite(r.name, COLORS[r.color]);
      const ox = sx - (nz2 - sz) * 0.6, oz = sz + (nx2 - sx) * 0.6;
      sg.position.set(ox, hLin(ox, oz) + 4.2, oz); scene.add(sg);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3), new THREE.MeshLambertMaterial({ color: 0x444444 }));
      post.position.set(ox, hLin(ox, oz) + 1.5, oz); scene.add(post);
    });
    const pg = new THREE.CylinderGeometry(0.035, 0.035, 1.8, 5); pg.translate(0, 0.9, 0);
    const pm = new THREE.InstancedMesh(pg, new THREE.MeshLambertMaterial(), poles.length);
    const col = new THREE.Color();
    poles.forEach((p, k) => { _p.set(p[0], p[1], p[2]); pm.setMatrixAt(k, _m4.makeTranslation(p[0], p[1], p[2])); pm.setColorAt(k, col.set(COLORS[p[3]]).convertSRGBToLinear()); });
    scene.add(pm);
  }

  // ---------- liftar ----------
  let rideChair = null, rideGond = null;
  const lifts = data.lifts.map(L => {
    const [ax, az] = L.a, [bx, bz] = L.b, len = Math.hypot(bx - ax, bz - az), N = Math.max(2, Math.ceil(len / 140));
    const dx = (bx - ax) / len, dz = (bz - az) / len, rx = -dz, rz = dx;
    const ya = hLin(ax, az) + 8, yb = hLin(bx, bz) + 8, tow = [];
    for (let k = 0; k <= N; k++) {
      const t = k / N, x = ax + (bx - ax) * t, z = az + (bz - az) * t, g = hLin(x, z);
      const top = (k === 0 || k === N) ? g + 8 : Math.max(g + 11, lerp(ya, yb, t));
      tow.push([x, g, z, top]);
    }
    const cum = [0]; for (let k = 1; k < tow.length; k++) cum.push(cum[k - 1] + Math.hypot(tow[k][0] - tow[k - 1][0], tow[k][3] - tow[k - 1][3], tow[k][2] - tow[k - 1][2]));
    const total = cum[cum.length - 1], off = L.type === 'gondola' ? 3.2 : 2.6;
    const at = (s, side, out) => { // s längs kabeln, side +1 upp, -1 ner
      s = clamp(s, 0, total); let k = 1; while (k < cum.length - 1 && cum[k] < s) k++;
      const t = (s - cum[k - 1]) / (cum[k] - cum[k - 1] || 1), A = tow[k - 1], B = tow[k];
      return out.set(lerp(A[0], B[0], t) + rx * off * side, lerp(A[3], B[3], t), lerp(A[2], B[2], t) + rz * off * side);
    };
    return { ...L, dx, dz, rx, rz, tow, total, at, yaw: Math.atan2(dx, dz), spacing: L.type === 'gondola' ? 70 : 32 };
  });
  {
    const towerMat = new THREE.MeshStandardMaterial({ color: 0x5d6670, roughness: 0.5, metalness: 0.6 });
    const nT = lifts.reduce((a, l) => a + l.tow.length - 2, 0);
    const tgeo = new THREE.CylinderGeometry(0.28, 0.4, 1, 6); tgeo.translate(0, 0.5, 0);
    const tm = new THREE.InstancedMesh(tgeo, towerMat, nT); let k = 0;
    const armG = new THREE.BoxGeometry(1, 0.3, 0.3); const am = new THREE.InstancedMesh(armG, towerMat, nT); let ka = 0;
    const cableMat = new THREE.LineBasicMaterial({ color: 0x222831 });
    const stMat = new THREE.MeshStandardMaterial({ color: 0x8a5a3b, roughness: 0.8 }), roofMat = new THREE.MeshStandardMaterial({ color: 0x2b3440, roughness: 0.6 });
    lifts.forEach(l => {
      l.tow.forEach((t, i) => {
        if (i === 0 || i === l.tow.length - 1) return;
        tm.setMatrixAt(k++, _m4.compose(_p.set(t[0], t[1] - 1, t[2]), _q.identity(), _s.set(1, t[3] - t[1] + 1.4, 1)));
        am.setMatrixAt(ka++, _m4.compose(_p.set(t[0], t[3] + 0.3, t[2]), _q.setFromAxisAngle(_up, l.yaw), _s.set(l.type === 'gondola' ? 8 : 6.5, 1, 1)));
      });
      for (const side of [1, -1]) {
        const pts = l.tow.map(t => new THREE.Vector3(t[0] + l.rx * 2.6 * side * (l.type === 'gondola' ? 1.23 : 1), t[3] + 0.5, t[2] + l.rz * 2.6 * side * (l.type === 'gondola' ? 1.23 : 1)));
        scene.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), cableMat));
      }
      [l.tow[0], l.tow[l.tow.length - 1]].forEach((t, i) => {
        const g = new THREE.Group();
        const body = new THREE.Mesh(new THREE.BoxGeometry(11, 5, 9), stMat); body.position.y = 2.5; body.castShadow = true; body.receiveShadow = true;
        const roof = new THREE.Mesh(new THREE.BoxGeometry(13, 0.8, 11), roofMat); roof.position.y = 5.4; roof.castShadow = true;
        g.add(body, roof); g.position.set(t[0] - l.dx * 6 * (i ? -1 : 1), t[1] - 0.5, t[2] - l.dz * 6 * (i ? -1 : 1)); g.rotation.y = l.yaw; scene.add(g);
      });
      const sg = textSprite(l.name, '#0b1f3a'); const b0 = l.tow[0];
      sg.position.set(b0[0] - l.dx * 6, b0[1] + 8.5, b0[2] - l.dz * 6); scene.add(sg);
    });
    tm.count = k; am.count = ka; scene.add(tm, am);
    // åkdon
    const mergeBoxes = list => { const gs = list.map(([w, h, d, x, y, z]) => new THREE.BoxGeometry(w, h, d).translate(x, y, z).toNonIndexed());
      let n = 0; gs.forEach(g => n += g.attributes.position.count); const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3); let o = 0;
      gs.forEach(g => { pos.set(g.attributes.position.array, o * 3); nor.set(g.attributes.normal.array, o * 3); o += g.attributes.position.count; });
      const out = new THREE.BufferGeometry(); out.setAttribute('position', new THREE.BufferAttribute(pos, 3)); out.setAttribute('normal', new THREE.BufferAttribute(nor, 3)); return out; };
    const chairG = mergeBoxes([[2.2, 0.12, 0.6, 0, 0, 0.05], [2.2, 0.6, 0.08, 0, 0.32, -0.25], [0.07, 2.45, 0.07, 0, 1.2, -0.25], [2.2, 0.05, 0.05, 0, 0.55, 0.45]]);
    const gondG = mergeBoxes([[2.2, 2.2, 2.6, 0, 0, 0], [2.3, 0.25, 2.7, 0, 1.15, 0], [0.1, 1.5, 0.1, 0, 1.9, 0]]);
    const barG = chairG;
    const red = new THREE.MeshStandardMaterial({ color: 0xc8322a, roughness: 0.4, metalness: 0.2 });
    rideChair = new THREE.Mesh(chairG, red); rideGond = new THREE.Mesh(gondG, red); rideChair.visible = rideGond.visible = false; rideChair.castShadow = rideGond.castShadow = true; scene.add(rideChair, rideGond);
    lifts.forEach(l => {
      const n = Math.floor(l.total / l.spacing) * 2;
      const g = l.type === 'gondola' ? gondG : l.type === 'tbar' ? barG : chairG;
      l.carriers = new THREE.InstancedMesh(g, red, n); l.carriers.castShadow = true; l.carriers.frustumCulled = false; scene.add(l.carriers);
      l.nc = n;
    });
  }
  const _v = new THREE.Vector3();
  function animateLifts(time) {
    for (const l of lifts) {
      const half = l.nc / 2, sp = l.type === 'gondola' ? 6 : 4.5;
      _q.setFromAxisAngle(_up, l.yaw);
      for (let k = 0; k < l.nc; k++) {
        const up = k < half, s0 = ((time * sp + (k % half) * l.spacing) % l.total);
        const s = up ? s0 : l.total - s0;
        l.at(s, up ? 1 : -1, _v);
        _v.y -= l.type === 'gondola' ? 2.6 : l.type === 'tbar' ? 4.5 : 2.4;
        if (l.type === 'tbar') _v.y = Math.max(_v.y, hLin(_v.x, _v.z) + 1);
        l.carriers.setMatrixAt(k, _m4.compose(_v, _q, _s.set(1, 1, 1)));
      }
      l.carriers.instanceMatrix.needsUpdate = true;
    }
  }

  // ---------- byn: röda och gula hus vid sjön ----------
  {
    const r = rng(42), houses = [];
    for (let t = 0; t < 900 && houses.length < 160; t++) {
      const x = 2050 + r() * 1700, z = 4650 + r() * 560, h = hLin(x, z);
      if (h < LAKE + 2 || h > 470 || maskAt(PISTE, x, z) > 0.05) continue;
      const n = normalAt(x, z, new THREE.Vector3()); if (n.y < 0.93) continue;
      if (houses.some(q => Math.hypot(q[0] - x, q[2] - z) < 22)) continue;
      houses.push([x, h, z, r(), 7 + r() * 9, 6 + r() * 4, Math.atan2(n.x, n.z) + (r() < .5 ? 0 : Math.PI / 2)]);
    }
    const bg = new THREE.BoxGeometry(1, 1, 1); bg.translate(0, 0.5, 0);
    const rg = new THREE.CylinderGeometry(0.72, 0.72, 1, 3, 1); rg.rotateZ(Math.PI / 2); rg.rotateY(Math.PI / 2); rg.scale(1, 0.55, 1);
    const hb = new THREE.InstancedMesh(bg, new THREE.MeshStandardMaterial({ roughness: 0.85 }), houses.length);
    const hr = new THREE.InstancedMesh(rg, new THREE.MeshStandardMaterial({ color: 0xeef2f7, roughness: 0.7 }), houses.length);
    const pal = ['#8e2219', '#8e2219', '#9c2a1f', '#d9b25a', '#e9e4da', '#6b3a2a'], c = new THREE.Color();
    houses.forEach((q, k) => {
      const w = q[4], d = q[5], hh = 4 + q[3] * 4;
      _q.setFromAxisAngle(_up, q[6]);
      hb.setMatrixAt(k, _m4.compose(_p.set(q[0], q[1] - 1.5, q[2]), _q, _s.set(w, hh + 1.5, d)));
      hb.setColorAt(k, c.set(pal[(q[3] * pal.length) | 0]).convertSRGBToLinear());
      hr.setMatrixAt(k, _m4.compose(_p.set(q[0], q[1] + hh + d * 0.18, q[2]), _q, _s.set(d * 1.05, d * 0.8, w * 1.08)));
    });
    hb.castShadow = hr.castShadow = true; hb.receiveShadow = true; scene.add(hb, hr);
  }

  // ---------- åkaren ----------
  const skier = new THREE.Group(), lean = new THREE.Group(), body = new THREE.Group();
  skier.add(lean); lean.add(body);
  const mat = c => new THREE.MeshStandardMaterial({ color: c, roughness: 0.55 });
  const box = (w, h, d, m, x, y, z, parent) => { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); o.castShadow = true; (parent || body).add(o); return o; };
  const jacket = mat(0xe03a2f), pants = mat(0x15263f), dark = mat(0x111111), white = mat(0xf2f2f2), skiM = mat(0x1d6fd1);
  const skis = new THREE.Group(); lean.add(skis);
  [-0.13, 0.13].forEach(x => { box(0.095, 0.035, 1.75, skiM, x, 0.02, 0.05, skis); box(0.1, 0.012, 0.25, white, x, 0.045, 0.85, skis); });
  const legs = new THREE.Group(); body.add(legs);
  [-0.13, 0.13].forEach(x => { box(0.13, 0.2, 0.3, dark, x, 0.12, 0, legs); box(0.15, 0.45, 0.17, pants, x, 0.44, 0.02, legs); box(0.16, 0.42, 0.18, pants, x, 0.84, -0.02, legs); });
  const upper = new THREE.Group(); upper.position.y = 1.02; body.add(upper);
  box(0.42, 0.6, 0.26, jacket, 0, 0.32, 0, upper);
  box(0.44, 0.12, 0.28, white, 0, 0.12, 0, upper);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.13, 14, 10), mat(0xf0c8a8)); head.position.set(0, 0.76, 0.02); upper.add(head);
  const helmet = new THREE.Mesh(new THREE.SphereGeometry(0.145, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.6), mat(0xf4f6f8)); helmet.position.set(0, 0.78, 0); upper.add(helmet);
  box(0.24, 0.07, 0.06, new THREE.MeshStandardMaterial({ color: 0xffa21a, roughness: 0.15, metalness: 0.6 }), 0, 0.77, 0.13, upper);
  const arms = [];
  [-1, 1].forEach(s => {
    const a = new THREE.Group(); a.position.set(0.25 * s, 0.55, 0); upper.add(a);
    box(0.11, 0.5, 0.12, jacket, 0, -0.25, 0.05, a); box(0.1, 0.1, 0.1, dark, 0, -0.52, 0.08, a);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 1.25, 5), mat(0x999999)); pole.position.set(0, -0.98, -0.05); pole.rotation.x = 0.25; a.add(pole);
    a.rotation.x = -0.5; arms.push(a);
  });
  skier.traverse(o => { if (o.isMesh) o.castShadow = true; });
  scene.add(skier);

  // ---------- partiklar: snörök & snöfall ----------
  const SPN = 600, spPos = new Float32Array(SPN * 3), spVel = new Float32Array(SPN * 3), spLife = new Float32Array(SPN);
  const spGeo = new THREE.BufferGeometry(); spGeo.setAttribute('position', new THREE.BufferAttribute(spPos, 3));
  const dotTex = (() => { const c = document.createElement('canvas'); c.width = c.height = 64; const g = c.getContext('2d'); const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(1, 'rgba(255,255,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); })();
  const spray = new THREE.Points(spGeo, new THREE.PointsMaterial({ size: 0.35, map: dotTex, transparent: true, depthWrite: false, opacity: 0.85 }));
  spray.frustumCulled = false; scene.add(spray); let spI = 0;
  for (let i = 0; i < SPN; i++) spPos[i * 3 + 1] = -9999;
  function emit(x, y, z, vx, vy, vz) { const i = spI++ % SPN; spPos.set([x, y, z], i * 3); spVel.set([vx, vy, vz], i * 3); spLife[i] = 0.5 + Math.random() * 0.5; }
  const SFN = mobile ? 1500 : 3500, sf = new Float32Array(SFN * 3);
  for (let i = 0; i < SFN; i++) sf.set([(Math.random() - .5) * 120, Math.random() * 60, (Math.random() - .5) * 120], i * 3);
  const sfGeo = new THREE.BufferGeometry(); sfGeo.setAttribute('position', new THREE.BufferAttribute(sf, 3));
  const snowfall = new THREE.Points(sfGeo, new THREE.PointsMaterial({ size: 0.12, map: dotTex, transparent: true, depthWrite: false, opacity: 0.9 }));
  snowfall.frustumCulled = false; scene.add(snowfall);

  // ---------- ljud (vind + kantskrap) ----------
  let audio = null;
  function initAudio() {
    if (audio) return; try {
      const ac = new (window.AudioContext || window.webkitAudioContext)();
      const buf = ac.createBuffer(1, ac.sampleRate * 2, ac.sampleRate), d = buf.getChannelData(0); let b = 0;
      for (let i = 0; i < d.length; i++) { b = b * 0.97 + (Math.random() * 2 - 1) * 0.03; d[i] = b * 6 + (Math.random() * 2 - 1) * 0.02; }
      const mk = (type, f, q) => { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; const fl = ac.createBiquadFilter(); fl.type = type; fl.frequency.value = f; fl.Q.value = q; const g = ac.createGain(); g.gain.value = 0; s.connect(fl).connect(g).connect(ac.destination); s.start(); return { g, fl }; };
      audio = { ac, wind: mk('bandpass', 500, 0.6), scrape: mk('highpass', 2500, 0.7) };
    } catch (e) { audio = null; }
  }

  // ---------- spelstatus ----------
  const S = {
    p: new THREE.Vector3(), v: new THREE.Vector3(), yaw: 0, air: false, airT: 0, spin: 0, mode: 'ski', // ski | lift | crash
    crashT: 0, lift: null, liftS: 0, crumbs: [], crumbT: 0, tuck: 0, slip: 0, run: null, timing: false, t0: 0, armed: null, offT: 0, aReq: 0
  };
  const input = { l: 0, r: 0, tuck: 0, brake: 0, jump: 0, stick: 0 };
  function placeAt(x, z, yaw) {
    S.p.set(x, hAt(x, z), z); S.v.set(0, 0, 0); S.yaw = yaw; S.air = false; S.mode = 'ski'; S.crumbs = []; S.lift = null;
    updateTrees(x, z, true); camInit = true;
  }
  function startRun(r) {
    const [x, z] = r.pts[0], [x2, z2] = r.pts[Math.min(5, r.pts.length - 1)];
    placeAt(x, z, Math.atan2(x2 - x, z2 - z));
    S.armed = r; S.timing = false; S.run = r; setChip(r, 'Åk igenom starten'); hideMenu();
    toast(r.name, LEVEL[r.color] + ' · ' + (r.len / 1000).toFixed(1).replace('.', ',') + ' km · ' + r.drop + ' m fallhöjd');
  }

  // ---------- HUD ----------
  const chipDot = $('#chipDot'), runName = $('#runName'), runSub = $('#runSub'), timerEl = $('#timer'), spdEl = $('#spd'), altEl = $('#alt'), toastEl = $('#toast'), promptEl = $('#prompt');
  function setChip(r, sub) { chipDot.style.background = r ? COLORS[r.color] : '#888'; runName.textContent = r ? r.name : 'Åreskutan'; runSub.textContent = sub; }
  let toastTimer = 0;
  function toast(a, b, dur = 2.4) { toastEl.textContent = a; if (b) { const s = document.createElement('small'); s.textContent = b; toastEl.appendChild(s); } toastEl.style.opacity = 1; toastTimer = dur; }

  // karta
  const mapBase = document.createElement('canvas'); mapBase.width = mapBase.height = MW;
  {
    const g = mapBase.getContext('2d'), im = g.createImageData(MW, MW);
    for (let j = 0; j < MW; j++) for (let i = 0; i < MW; i++) {
      const x = (i + .5) * CX, z = (j + .5) * CZ, h = hLin(x, z), k = j * MW + i;
      const sx = (hLin(x + CX, z) - hLin(x - CX, z)) / (2 * CX), sz = (hLin(x, z + CZ) - hLin(x, z - CZ)) / (2 * CZ);
      const shade = clamp(0.82 + (sx * 0.7 + sz * -0.7) * -1.1, 0.35, 1.1);
      let r = 236, gg = 242, b = 249;
      const f = FOREST[k]; r = lerp(r, 120, f * 0.6); gg = lerp(gg, 150, f * 0.6); b = lerp(b, 132, f * 0.6);
      if (h <= LAKE + 0.2) { r = 176; gg = 204; b = 230; }
      im.data[k * 4] = r * shade; im.data[k * 4 + 1] = gg * shade; im.data[k * 4 + 2] = b * Math.min(shade + 0.05, 1.12); im.data[k * 4 + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    g.lineCap = g.lineJoin = 'round';
    g.setLineDash([10, 7]); g.strokeStyle = '#1a1a1a'; g.lineWidth = 2.2;
    lifts.forEach(l => { g.beginPath(); g.moveTo(l.a[0] / CX, l.a[1] / CZ); g.lineTo(l.b[0] / CX, l.b[1] / CZ); g.stroke(); });
    g.setLineDash([]);
    data.runs.forEach(r => {
      g.beginPath(); r.pts.forEach((p, k) => k ? g.lineTo(p[0] / CX, p[1] / CZ) : g.moveTo(p[0] / CX, p[1] / CZ));
      g.strokeStyle = '#fff'; g.lineWidth = 8; g.stroke(); g.strokeStyle = COLORS[r.color]; g.lineWidth = 4.5; g.stroke();
    });
    g.font = '700 22px "Barlow Condensed", sans-serif'; g.textBaseline = 'middle';
    data.runs.forEach((r, i) => {
      const p = r.pts[Math.floor(r.pts.length * [0.3, 0.55, 0.75][i % 3])], x = p[0] / CX + 10, y = p[1] / CZ;
      g.lineWidth = 4; g.strokeStyle = 'rgba(255,255,255,.95)'; g.strokeText(r.name, x, y); g.fillStyle = COLORS[r.color] === '#141414' ? '#111' : COLORS[r.color]; g.fillText(r.name, x, y);
    });
    g.font = '800 30px "Barlow Condensed", sans-serif'; g.fillStyle = '#0b1f3a';
    const sx = 3652 / CX, sz2 = 1531 / CZ; g.beginPath(); g.moveTo(sx, sz2 - 9); g.lineTo(sx + 9, sz2 + 7); g.lineTo(sx - 9, sz2 + 7); g.fill();
    g.fillText('Åreskutan 1420', sx + 14, sz2); g.fillText('Åre by', 2700 / CX, 5250 / CZ); g.fillStyle = '#35618f'; g.fillText('Åresjön', 1350 / CX, 5600 / CZ);
  }
  const bigmap = $('#bigmap'), bg2 = bigmap.getContext('2d'), mini = $('#mini'), mg = mini.getContext('2d');
  function drawSkierMarker(g, x, y, yaw, s) {
    g.save(); g.translate(x, y); g.rotate(-yaw + Math.PI); g.beginPath(); g.moveTo(0, -11 * s); g.lineTo(7 * s, 8 * s); g.lineTo(0, 4 * s); g.lineTo(-7 * s, 8 * s); g.closePath();
    g.fillStyle = '#e03a2f'; g.strokeStyle = '#fff'; g.lineWidth = 2.5 * s; g.fill(); g.stroke(); g.restore();
  }
  function drawBigMap() { bg2.drawImage(mapBase, 0, 0); if (started) drawSkierMarker(bg2, S.p.x / CX, S.p.z / CZ, S.yaw, 1.6); }
  function drawMini() {
    const W = mini.width, span = 260; // kartpixlar runt åkaren
    mg.save(); mg.clearRect(0, 0, W, W); mg.beginPath(); mg.arc(W / 2, W / 2, W / 2, 0, 7); mg.clip();
    mg.fillStyle = '#e8eef5'; mg.fillRect(0, 0, W, W);
    mg.drawImage(mapBase, S.p.x / CX - span / 2, S.p.z / CZ - span / 2, span, span, 0, 0, W, W);
    drawSkierMarker(mg, W / 2, W / 2, S.yaw, 1.4); mg.restore();
  }
  const menu = $('#menu'); let started = false, paused = true;
  function showMenu() { drawBigMap(); menu.classList.remove('hide'); paused = true; }
  function hideMenu() { menu.classList.add('hide'); paused = false; started = true; initAudio(); if (audio && audio.ac.state === 'suspended') audio.ac.resume(); }
  const list = $('#runList');
  const order = ['black', 'red', 'blue', 'green'];
  [...data.runs].sort((a, b) => order.indexOf(a.color) - order.indexOf(b.color) || b.len - a.len).forEach(r => {
    const li = document.createElement('li'), b = document.createElement('button');
    const i = document.createElement('i'); i.style.background = COLORS[r.color];
    const n = document.createElement('span'); n.className = 'n'; n.textContent = r.name;
    const m = document.createElement('span'); m.className = 'm';
    m.textContent = (r.len / 1000).toFixed(1).replace('.', ',') + ' km · ' + r.drop + ' m' + (best[r.name] ? ' · ' + fmtTime(best[r.name]) : '');
    b.append(i, n, m); b.addEventListener('click', () => startRun(r)); li.appendChild(b); list.appendChild(li);
  });
  bigmap.addEventListener('click', e => {
    const rc = bigmap.getBoundingClientRect(), x = (e.clientX - rc.left) / rc.width * WX, z = (e.clientY - rc.top) / rc.height * WZ;
    let bestR = null, bd = 60; data.runs.forEach(r => { const d = Math.hypot(r.pts[0][0] - x, r.pts[0][1] - z); if (d < bd) { bd = d; bestR = r; } });
    if (bestR) return startRun(bestR);
    placeAt(clamp(x, 30, WX - 30), clamp(z, 30, WZ - 30), downhillYaw(x, z)); S.run = null; S.armed = null; S.timing = false; timerEl.style.display = 'none'; setChip(null, 'Fri åkning'); hideMenu();
  });
  $('#menuBtn').addEventListener('click', showMenu); mini.addEventListener('click', showMenu);

  // ---------- input ----------
  const keymap = { ArrowLeft: 'l', KeyA: 'l', ArrowRight: 'r', KeyD: 'r', ArrowUp: 'tuck', KeyW: 'tuck', ArrowDown: 'brake', KeyS: 'brake', Space: 'jump' };
  addEventListener('keydown', e => {
    if (keymap[e.code]) { input[keymap[e.code]] = 1; e.preventDefault(); }
    if (e.code === 'KeyM' || e.code === 'Escape') { menu.classList.contains('hide') ? showMenu() : (started && hideMenu()); }
    if (e.code === 'KeyE') useLift();
    if (e.code === 'KeyR') respawn();
    if (e.code === 'KeyC') camMode = (camMode + 1) % 3;
  });
  addEventListener('keyup', e => { if (keymap[e.code]) input[keymap[e.code]] = 0; });
  const stick = $('#stick'), knob = $('#stickKnob'); let sid = null, sx0 = 0;
  stick.addEventListener('pointerdown', e => { sid = e.pointerId; sx0 = e.clientX; stick.setPointerCapture(sid); knob.style.display = 'block'; knob.style.left = e.clientX + 'px'; knob.style.top = (e.clientY - stick.getBoundingClientRect().top) + 'px'; });
  stick.addEventListener('pointermove', e => { if (e.pointerId !== sid) return; input.stick = clamp((sx0 - e.clientX) / 70, -1, 1); knob.style.transform = `translateX(${-input.stick * 40}px)`; });
  const stickEnd = e => { if (e.pointerId !== sid) return; sid = null; input.stick = 0; knob.style.display = 'none'; knob.style.transform = ''; };
  stick.addEventListener('pointerup', stickEnd); stick.addEventListener('pointercancel', stickEnd);
  const hold = (id, key) => { const b = $(id); b.addEventListener('pointerdown', e => { e.preventDefault(); input[key] = 1; b.classList.add('on'); }); ['pointerup', 'pointercancel', 'pointerleave'].forEach(t => b.addEventListener(t, () => { input[key] = 0; b.classList.remove('on'); })); };
  hold('#bTuck', 'tuck'); hold('#bBrake', 'brake'); hold('#bJump', 'jump');
  $('#bLift').addEventListener('click', () => useLift());

  let nearLift = null;
  function useLift() {
    if (S.mode === 'lift') { S.liftS = S.lift.total; return; } // hoppa fram till toppen
    if (nearLift && S.mode === 'ski' && !S.air) {
      S.mode = 'lift'; S.lift = nearLift; S.liftS = 0; S.v.set(0, 0, 0); S.timing = false; timerEl.style.display = 'none'; S.armed = null;
      setChip(null, nearLift.name + ' · tryck E för att hoppa fram'); toast(nearLift.name, 'Ny åktur uppåt');
    }
  }
  function respawn() {
    if (S.mode === 'lift') return;
    const c = S.crumbs.length > 6 ? S.crumbs[S.crumbs.length - 6] : S.crumbs[0];
    if (c) { S.crumbs.length = Math.max(0, S.crumbs.length - 6); S.p.set(c[0], hAt(c[0], c[1]), c[1]); S.yaw = c[2]; }
    else S.p.y = hAt(S.p.x, S.p.z);
    S.v.set(0, 0, 0); S.air = false; S.mode = 'ski'; body.rotation.set(0, 0, 0); skier.position.copy(S.p);
  }
  function crash(msg) {
    if (S.mode === 'crash') return; S.mode = 'crash'; S.crashT = 2.3; toast(msg, 'Tillbaka om ett ögonblick'); if (S.timing) { S.timing = false; timerEl.style.display = 'none'; setChip(S.run, 'Åket avbröts'); }
  }

  // ---------- fysik ----------
  const n = new THREE.Vector3(), f = new THREE.Vector3(), vl = new THREE.Vector3(), tmp = new THREE.Vector3(), gt = new THREE.Vector3();
  function physics(dt) {
    if (S.mode === 'lift') {
      const l = S.lift; S.liftS += dt * (l.type === 'gondola' ? 14 : 10);
      l.at(S.liftS, 1, S.p); S.p.y -= l.type === 'gondola' ? 3.6 : 2.9;
      if (l.type === 'tbar') S.p.y = hAt(S.p.x, S.p.z);
      S.yaw = l.yaw;
      if (S.liftS >= l.total) {
        const x = l.b[0] + l.dx * 18, z = l.b[1] + l.dz * 18; placeAt(x, z, downhillYaw(x, z));
        let nr = null, bd = 140; data.runs.forEach(r => { const d = Math.hypot(r.pts[0][0] - x, r.pts[0][1] - z); if (d < bd) { bd = d; nr = r; } });
        setChip(nr, nr ? 'Startar här i närheten' : 'Fri åkning'); S.armed = nr; S.run = nr;
      }
      return;
    }
    if (S.mode === 'crash') {
      S.crashT -= dt; S.v.multiplyScalar(Math.exp(-2.5 * dt)); S.p.addScaledVector(S.v, dt); S.p.y = hAt(S.p.x, S.p.z);
      if (S.crashT <= 0) respawn(); return;
    }
    const steer = clamp(input.l - input.r + input.stick, -1, 1);
    const tuckT = input.tuck && !input.brake ? 1 : 0; S.tuck += (tuckT - S.tuck) * Math.min(1, dt * 6);
    const speed0 = S.v.length();
    const onPiste = maskAt(PISTE, S.p.x, S.p.z) > 0.4;
    if (S.air) {
      S.v.y -= G * dt;
      S.v.addScaledVector(S.v, -0.5 * 1.2 * lerp(0.55, 0.3, S.tuck) / 80 * speed0 * dt);
      S.yaw += steer * 4.2 * dt; S.spin += steer * 4.2 * dt; S.airT += dt;
      S.p.addScaledVector(S.v, dt);
      const gh = hAt(S.p.x, S.p.z);
      if (S.p.y <= gh) { // landning
        S.p.y = gh; normalAt(S.p.x, S.p.z, n);
        const vn = S.v.dot(n);
        f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); tmp.copy(S.v).setY(0);
        const mis = tmp.length() > 6 ? Math.abs(Math.asin(clamp(tmp.normalize().cross(f).y, -1, 1))) + (tmp.dot(f) < 0 ? 0 : 0) : 0;
        S.v.addScaledVector(n, -vn); S.air = false;
        const turns = Math.round(Math.abs(S.spin) / (Math.PI * 2));
        if (-vn > 13) crash('Hård landning!');
        else if (mis > 1.0 && Math.cos(S.yaw - Math.atan2(S.v.x, S.v.z)) > -0.5) crash('Snett nedslag!');
        else {
          if (turns >= 1) { toast(turns * 360 + '°', 'Snyggt!'); S.yaw = Math.atan2(S.v.x, S.v.z) + (Math.cos(S.yaw - Math.atan2(S.v.x, S.v.z)) < 0 ? Math.PI : 0); }
          else if (S.airT > 0.9) toast('Luftfärd ' + S.airT.toFixed(1).replace('.', ',') + ' s');
          S.v.multiplyScalar(1 - clamp(-vn / 40, 0, 0.25));
          for (let i = 0; i < 30; i++) emit(S.p.x, S.p.y + 0.1, S.p.z, S.v.x * 0.3 + (Math.random() - .5) * 4, Math.random() * 3, S.v.z * 0.3 + (Math.random() - .5) * 4);
        }
      }
    } else {
      normalAt(S.p.x, S.p.z, n);
      f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); f.addScaledVector(n, -f.dot(n)).normalize();
      // gravitation längs ytan
      gt.set(0, -G, 0); gt.addScaledVector(n, G * n.y); S.v.addScaledVector(gt, dt);
      S.v.addScaledVector(n, -S.v.dot(n));
      const sp = S.v.length();
      // styrning
      const rate = lerp(2.3, 1.25, clamp(sp / 30, 0, 1)) * (input.brake ? 1.4 : 1);
      S.yaw += steer * rate * dt;
      f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); f.addScaledVector(n, -f.dot(n)).normalize();
      // skären: carving (behåller fart) eller sladd (tappar fart)
      let vf = S.v.dot(f); vl.copy(S.v).addScaledVector(f, -vf);
      const lat = vl.length();
      if (lat > 1e-4) {
        const k = input.brake ? 3 : (onPiste ? 10 : 7), grip = (onPiste ? 15 : 11);
        const dl = Math.min(lat * (1 - Math.exp(-k * dt)), grip * dt);
        const lat2 = lat - dl, slip = Math.atan2(lat, Math.abs(vf) + 0.01);
        const eff = input.brake ? 0 : 0.95 * clamp(1 - slip / 0.55, 0, 1);
        const sgn = vf < 0 && Math.abs(vf) > lat ? -1 : 1;
        vf = sgn * Math.sqrt(vf * vf + (lat * lat - lat2 * lat2) * eff);
        S.v.copy(f).multiplyScalar(vf).addScaledVector(vl, lat2 / lat);
        S.slip = lerp(S.slip, lat2 + (1 - eff) * dl / dt * 0.15, 0.2);
      } else S.slip *= 0.8;
      // friktion, luftmotstånd, broms
      const spd = S.v.length();
      if (spd > 1e-3) {
        const mu = S.p.y <= LAKE + 0.3 ? 0.025 : onPiste ? 0.045 : 0.075;
        const cda = lerp(0.6, 0.27, S.tuck) + (input.brake ? 0.25 : 0);
        let dec = mu * G * n.y + 0.5 * 1.2 * cda / 80 * spd * spd + (onPiste ? 0 : 0.0035 * spd * spd * 0.2);
        if (input.brake) dec += 5.5;
        dec += Math.min(S.slip, 4) * 0.35;
        S.v.multiplyScalar(Math.max(0, spd - dec * dt) / spd);
      }
      // staka på flacken
      if (input.tuck && spd < 5 && !input.brake) S.v.addScaledVector(f, 1.8 * dt);
      // förflyttning och kontakt med marken
      S.p.addScaledVector(S.v, dt);
      const gh = hAt(S.p.x, S.p.z), gap = S.p.y - gh;
      const aReq = gap > 0 ? 2 * gap / (dt * dt) : 0;
      S.aReq = lerp(S.aReq, aReq, 0.35);
      if (input.jump && !S.jumpHeld) { S.air = true; S.v.addScaledVector(n, 4.6); S.airT = 0; S.spin = 0; S.jumpHeld = true; }
      else if (gap > 0.04 && S.aReq > G * n.y * 1.05 && spd > 9) { S.air = true; S.airT = 0; S.spin = 0; }
      else {
        S.p.y = gh; normalAt(S.p.x, S.p.z, n);
        const s0 = S.v.length(); S.v.addScaledVector(n, -S.v.dot(n));
        const s1 = S.v.length(); if (s1 > 1e-4) S.v.multiplyScalar(lerp(s1, s0, 0.985) / s1);
      }
      // snörök
      const sprayAmt = (input.brake ? 1 : 0) + clamp(S.slip / 3, 0, 1) + (onPiste ? 0 : clamp(spd / 30, 0, 0.6));
      if (spd > 3 && Math.random() < sprayAmt * 0.9) {
        const rx = Math.cos(S.yaw), rz = -Math.sin(S.yaw), side = steer >= 0 ? -1 : 1;
        for (let i = 0; i < 2; i++) emit(S.p.x + rx * 0.2 * side, S.p.y + 0.05, S.p.z + rz * 0.2 * side, S.v.x * 0.35 + rx * side * 2 + (Math.random() - .5) * 2, 1 + Math.random() * 2.2, S.v.z * 0.35 + rz * side * 2 + (Math.random() - .5) * 2);
      }
    }
    if (!input.jump) S.jumpHeld = false;
    // gränser & träd
    if (S.p.x < 15 || S.p.x > WX - 15 || S.p.z < 15 || S.p.z > WZ - 15) { S.p.x = clamp(S.p.x, 15, WX - 15); S.p.z = clamp(S.p.z, 15, WZ - 15); S.v.multiplyScalar(-0.3); }
    if (S.v.length() > 4.5 && treeHit(S.p.x, S.p.z, S.p.y)) crash('Rakt in i en gran!');
    else if (treeHit(S.p.x, S.p.z, S.p.y)) S.v.multiplyScalar(-0.2);
  }

  // ---------- kamera ----------
  let camMode = 0, camInit = true; const camPos = new THREE.Vector3(), camLook = new THREE.Vector3(), camDir = new THREE.Vector3(0, 0, 1);
  function updateCamera(dt) {
    const sp = S.v.length();
    tmp.set(S.v.x, 0, S.v.z);
    const want = (sp > 2 && S.mode !== 'lift') ? tmp.normalize() : _v.set(Math.sin(S.yaw), 0, Math.cos(S.yaw));
    camDir.lerp(want, 1 - Math.exp(-dt * 3)).normalize();
    const dist = [8.5, 4.6, 0][camMode], hgt = [3.4, 2, 1.65][camMode];
    let target;
    if (S.mode === 'lift') target = tmp.copy(S.p).addScaledVector(camDir, -10).add(_v.set(S.lift.rx * 9, 4, S.lift.rz * 9));
    else target = tmp.copy(S.p).addScaledVector(camDir, -dist).setY(S.p.y + hgt + (camMode === 2 ? -S.tuck * 0.5 : 0));
    if (camMode === 2 && S.mode !== 'lift') target.addScaledVector(camDir, 0.3);
    const minY = hAt(target.x, target.z) + 1.4; if (target.y < minY) target.y = minY;
    if (camInit) { camPos.copy(target); camInit = false; } else camPos.lerp(target, camMode === 2 ? 1 : 1 - Math.exp(-dt * 7));
    camera.position.copy(camPos);
    camLook.copy(S.p).addScaledVector(camDir, camMode === 2 ? 20 : 4.5); camLook.y += camMode === 2 ? 0.6 : 1.3;
    camera.lookAt(camLook);
    camera.fov = lerp(camera.fov, 60 + clamp(sp / 35, 0, 1) * 14, 0.05); camera.updateProjectionMatrix();
    sun.position.copy(S.p).addScaledVector(SUN, 250); sun.target.position.copy(S.p);
    skier.visible = (camMode !== 2 || S.mode === 'crash') && !(S.mode === 'lift' && S.lift.type === 'gondola');
  }

  // ---------- åkarens pose ----------
  const qb = new THREE.Quaternion(), mb = new THREE.Matrix4(), right = new THREE.Vector3();
  function pose(dt, time) {
    skier.position.copy(S.p);
    rideChair.visible = rideGond.visible = false;
    if (S.mode === 'lift') { const car = S.lift.type === 'gondola' ? rideGond : rideChair; car.visible = true; car.position.copy(S.p).y += S.lift.type === 'gondola' ? 1.0 : 0.45; car.rotation.set(0, S.yaw, 0); skier.visible = S.lift.type !== 'gondola';
      skier.quaternion.setFromAxisAngle(_up, S.yaw); body.rotation.set(0, 0, 0); upper.rotation.x = 0.1; legs.scale.y = S.lift.type === 'tbar' ? 1 : 0.7; lean.rotation.set(0, 0, 0); return; }
    normalAt(S.p.x, S.p.z, n);
    const up = S.air ? _v.set(0, 1, 0).lerp(n, 0.3).normalize() : n;
    f.set(Math.sin(S.yaw), 0, Math.cos(S.yaw)); f.addScaledVector(up, -f.dot(up)).normalize();
    right.crossVectors(up, f).normalize();
    mb.makeBasis(right, up, f); qb.setFromRotationMatrix(mb);
    skier.quaternion.slerp(qb, 1 - Math.exp(-dt * 14));
    const sp = S.v.length(), steer = clamp(input.l - input.r + input.stick, -1, 1);
    if (S.mode === 'crash') { body.rotation.x += dt * 7; body.rotation.z += dt * 3; return; }
    body.rotation.x = lerp(body.rotation.x, Math.asin(clamp(f.y, -1, 1)) * 0.8, 1 - Math.exp(-dt * 10));
    body.rotation.z = lerp(body.rotation.z, -Math.asin(clamp(right.y, -1, 1)) * 0.6, 1 - Math.exp(-dt * 10));
    const crouch = Math.max(S.tuck, input.brake ? 0.35 : 0.15, S.air ? 0.4 : 0);
    upper.position.y = 1.02 - crouch * 0.32; upper.rotation.x = 0.2 + crouch * 0.75;
    legs.scale.y = 1 - crouch * 0.3;
    arms.forEach((a, i) => { a.rotation.x = lerp(-0.5, -1.35, S.tuck) + (S.tuck < .5 && !S.air ? Math.sin(time * 2 + i) * 0.04 : 0); a.rotation.z = (i ? -1 : 1) * lerp(0.15, 0.05, S.tuck); });
    const leanT = -steer * clamp(sp / 14, 0, 1) * 0.55;
    lean.rotation.z = lerp(lean.rotation.z, leanT, 1 - Math.exp(-dt * 6));
    lean.rotation.y = lerp(lean.rotation.y, input.brake && sp > 2 ? (steer >= 0 ? 0.9 : -0.9) : 0, 1 - Math.exp(-dt * 8));
  }

  // ---------- loop ----------
  let last = performance.now(), simTime = 0, hudT = 0, nearT = 0;
  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!paused) {
      simTime += dt;
      const steps = Math.ceil(dt / (1 / 120)); for (let i = 0; i < steps; i++) physics(dt / steps);
      // brödsmulor för respawn
      S.crumbT += dt; if (S.crumbT > 0.5 && S.mode === 'ski' && !S.air && S.v.length() > 1) { S.crumbT = 0; S.crumbs.push([S.p.x, S.p.z, S.yaw]); if (S.crumbs.length > 60) S.crumbs.shift(); }
      // tidtagning
      if (S.armed && S.mode === 'ski') {
        const r = S.armed, d0 = Math.hypot(S.p.x - r.pts[0][0], S.p.z - r.pts[0][1]);
        if (d0 > 18 && d0 < 90) { S.timing = true; S.run = r; S.t0 = simTime; S.armed = null; S.offT = 0; timerEl.style.display = 'block'; setChip(r, LEVEL[r.color] + (best[r.name] ? ' · rekord ' + fmtTime(best[r.name]) : '')); }
        else if (d0 >= 90) S.armed = null;
      }
      if (S.timing) {
        const r = S.run, t = simTime - S.t0; timerEl.textContent = fmtTime(t);
        const e = r.pts[r.pts.length - 1];
        if (Math.hypot(S.p.x - e[0], S.p.z - e[1]) < 35) {
          S.timing = false; const rec = !best[r.name] || t < best[r.name]; if (rec) { best[r.name] = t; saveBest(); }
          toast('Mål! ' + fmtTime(t), rec ? 'Nytt rekord i ' + r.name : 'Rekord ' + fmtTime(best[r.name]), 4); setChip(r, 'I mål · ' + fmtTime(t));
          const m = [...list.querySelectorAll('button')].find(b => b.querySelector('.n').textContent === r.name); if (m) m.querySelector('.m').textContent = (r.len / 1000).toFixed(1).replace('.', ',') + ' km · ' + r.drop + ' m · ' + fmtTime(best[r.name]);
        } else if ((nearT += dt) > 0.25) {
          nearT = 0; let md = 1e9; for (let k = 0; k < r.pts.length; k += 2) md = Math.min(md, Math.hypot(r.pts[k][0] - S.p.x, r.pts[k][1] - S.p.z));
          S.offT = md > 110 ? S.offT + 0.25 : 0;
          if (S.offT > 3) { S.timing = false; timerEl.style.display = 'none'; toast('Utanför banan', 'Tidtagningen stoppad'); setChip(r, 'Diskad'); }
        }
      }
      // lift i närheten?
      nearLift = null;
      if (S.mode === 'ski' && !S.air) for (const l of lifts) if (Math.hypot(S.p.x - l.a[0], S.p.z - l.a[1]) < 26) nearLift = l;
      const pr = S.mode === 'lift' ? 'Hoppa fram till toppen' : nearLift ? 'Åk ' + nearLift.name : '';
      promptEl.style.display = pr ? 'block' : 'none';
      if (pr) { promptEl.innerHTML = '<b>E</b>'; promptEl.append(pr); }
      $('#bLift').style.display = pr ? 'block' : 'none';
      updateTrees(S.p.x, S.p.z, false);
    }
    // partiklar
    for (let i = 0; i < SPN; i++) if (spLife[i] > 0) {
      spLife[i] -= dt; spVel[i * 3 + 1] -= 6 * dt;
      spPos[i * 3] += spVel[i * 3] * dt; spPos[i * 3 + 1] += spVel[i * 3 + 1] * dt; spPos[i * 3 + 2] += spVel[i * 3 + 2] * dt;
      if (spLife[i] <= 0) spPos[i * 3 + 1] = -9999;
    }
    spGeo.attributes.position.needsUpdate = true;
    for (let i = 0; i < SFN; i++) {
      let y = sf[i * 3 + 1] - dt * 1.6; if (y < 0) y += 60; sf[i * 3 + 1] = y;
      sf[i * 3] += Math.sin(simTime * 0.7 + i) * dt * 0.4;
    }
    sfGeo.attributes.position.needsUpdate = true;
    snowfall.position.set(Math.floor(camera.position.x / 120) * 120, camera.position.y - 30, Math.floor(camera.position.z / 120) * 120);
    animateLifts(simTime);
    pose(dt, simTime);
    updateCamera(dt);
    sky.position.copy(camera.position);
    // HUD
    if ((hudT += dt) > 0.08) {
      hudT = 0; const kmh = S.mode === 'lift' ? 0 : Math.round(S.v.length() * 3.6);
      spdEl.firstChild.nodeValue = kmh; altEl.textContent = Math.round(S.p.y).toLocaleString('sv-SE') + ' m ö.h.';
      drawMini();
    }
    if (toastTimer > 0) { toastTimer -= dt; if (toastTimer <= 0) toastEl.style.opacity = 0; }
    if (audio) {
      const sp = S.mode === 'ski' ? S.v.length() : 0, t = audio.ac.currentTime;
      audio.wind.g.gain.setTargetAtTime(clamp(sp / 40, 0, 1) ** 1.6 * 0.5, t, 0.1);
      audio.wind.fl.frequency.setTargetAtTime(300 + sp * 22, t, 0.1);
      audio.scrape.g.gain.setTargetAtTime(S.mode === 'ski' && !S.air ? clamp(S.slip / 5 + (input.brake && sp > 2 ? 0.4 : 0), 0, 0.6) * 0.25 : 0, t, 0.05);
    }
    renderer.render(scene, camera);
  }
  function resize() { const w = innerWidth, h = innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); }
  addEventListener('resize', resize); resize();
  // börja på Störtloppets topp bakom menyn
  const st = data.runs[0]; placeAt(st.pts[0][0], st.pts[0][1], Math.atan2(st.pts[5][0] - st.pts[0][0], st.pts[5][1] - st.pts[0][1]));
  S.run = st; setChip(st, 'Välj backe');
  $('#load').remove();
  drawBigMap();
  requestAnimationFrame(frame);
  window.__are = { S, input, startRun, data };
}
main().catch(e => { errBox.style.display = 'block'; errBox.textContent = 'Kunde inte starta: ' + e.message; });
})();

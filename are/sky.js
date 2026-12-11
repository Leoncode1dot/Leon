// Himmel, dygnsrytm, väder och dynamiska bergsskuggor.
// Solens bana räknas fram för Åres latitud den 15 mars (deklination −2,4°). Vädret är spelets simulering, inte en prognos.
import * as THREE from 'three';

export const NOISE_GLSL = `
  float h21(vec2 p){ p = fract(p*vec2(123.34,456.21)); p += dot(p,p+45.32); return fract(p.x*p.y); }
  float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
    return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }
  float fbm3(vec2 p){ return vn(p)*0.5 + vn(p*2.03+7.1)*0.27 + vn(p*4.1+3.3)*0.15 + vn(p*8.3+1.7)*0.08; }`;

const DEG = Math.PI / 180;
const LAT = 63.415 * DEG, DECL = -2.4 * DEG;
const clamp = (v, a, b) => v < a ? a : v > b ? b : v;
const lerp = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

// klockslag (svensk normaltid) -> riktning mot solen i världen (x öst, z syd)
export function sunAt(clock, out = new THREE.Vector3()) {
  const solar = clock - 1 + 13.0 / 15 - 9 / 60; // UTC+1, longitud 13° Ö, tidsekvationen i mars
  const H = (solar - 12) * 15 * DEG;
  const sinEl = Math.sin(LAT) * Math.sin(DECL) + Math.cos(LAT) * Math.cos(DECL) * Math.cos(H);
  const el = Math.asin(sinEl);
  const az = Math.atan2(-Math.cos(DECL) * Math.sin(H), Math.sin(DECL) * Math.cos(LAT) - Math.cos(DECL) * Math.sin(LAT) * Math.cos(H));
  return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
}

// väderlägen: molnighet, dis, snöfall, vind (m/s), molnbas (m ö.h., 0 = inga låga moln)
export const WEATHER = {
  klart: { name: 'Klart', cover: 0.04, haze: 0.000040, snow: 0, wind: 3, base: 0 },
  moln: { name: 'Växlande molnighet', cover: 0.42, haze: 0.000055, snow: 0, wind: 5, base: 0 },
  mulet: { name: 'Mulet', cover: 0.92, haze: 0.00011, snow: 0, wind: 6, base: 1250 },
  toppmoln: { name: 'Moln på toppen', cover: 0.75, haze: 0.00007, snow: 0.08, wind: 9, base: 1020 },
  snofall: { name: 'Snöfall', cover: 1, haze: 0.00034, snow: 1, wind: 6, base: 900 },
  blast: { name: 'Hård vind', cover: 0.8, haze: 0.00020, snow: 0.45, wind: 17, base: 1100 }
};
const NEXT = { klart: ['klart', 'klart', 'moln'], moln: ['klart', 'moln', 'mulet', 'toppmoln'], mulet: ['moln', 'mulet', 'snofall', 'toppmoln'], toppmoln: ['moln', 'toppmoln', 'mulet', 'blast'], snofall: ['mulet', 'snofall', 'moln'], blast: ['toppmoln', 'mulet'] };

export function createSky(o) {
  const { renderer, scene, Q, HG, NX, NZ, WX, WZ, OHG, OM } = o;
  const U = { time: { value: 0 }, sunVis: { value: null }, sunVisO: { value: null }, night: { value: 0 } };
  const st = { clock: 10.0, rate: 20, wKey: 'klart', wAuto: true, wT: 0, p: { ...WEATHER.klart }, target: WEATHER.klart, windDir: 1.2, gust: 0 };
  const SUN = sunAt(st.clock), lastSun = new THREE.Vector3(9, 9, 9), lastEnv = new THREE.Vector3(9, 9, 9);
  let lastEnvCover = -1;

  // ---------------- himmel ----------------
  const skyU = { sun: { value: SUN }, time: U.time, cover: { value: 0 }, zen: { value: new THREE.Color() }, hor: { value: new THREE.Color() }, warm: { value: new THREE.Color() }, sunUp: { value: 1 }, ovc: { value: new THREE.Color() } };
  const skyMat = clouds => new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false, uniforms: skyU,
    vertexShader: 'varying vec3 vD; void main(){ vD = position; vec4 p = projectionMatrix*modelViewMatrix*vec4(position,1.); gl_Position = p.xyww; }',
    fragmentShader: `varying vec3 vD; uniform vec3 sun; uniform float time; uniform float cover; uniform float sunUp; uniform vec3 zen; uniform vec3 hor; uniform vec3 warm; uniform vec3 ovc; ${NOISE_GLSL}
      void main(){ vec3 d = normalize(vD); float y = d.y; float sd = max(dot(d, sun), 0.);
        float h = pow(clamp(y,0.,1.), 0.42);
        vec3 c = mix(hor, zen, h);
        c = mix(c, warm, pow(sd, 4.)*0.6*(1.-h)*sunUp);
        c += warm*pow(sd, 40.)*0.5*sunUp*(1.-cover);
        c += vec3(1.0,0.9,0.75)*smoothstep(0.99955,0.9998,sd)*40.*sunUp*(1.-cover*0.97);
        ${clouds ? `if (y > 0.0) {
          vec2 p = d.xz/(y+0.06)*1.3 + vec2(time*0.006, time*0.0025);
          float cl = fbm3(p);
          float cov = smoothstep(mix(0.62,0.12,cover), mix(0.86,0.5,cover), cl) * smoothstep(0.0, 0.1, y);
          float cir = smoothstep(0.55,0.8, fbm3(vec2(p.x*0.6, p.y*3.)*0.7+11.)) * 0.35 * smoothstep(0.05,0.3,y) * (1.-cover);
          vec3 lit = mix(ovc*1.05, warm*1.1 + vec3(0.25), pow(sd,2.)*0.7*sunUp*(1.-cover*0.8));
          vec3 cc = mix(ovc*0.82, lit, 0.35 + 0.65*cl);
          c = mix(c, cc, clamp(cov*0.95 + cir, 0., 1.)); }` : ''}
        c = mix(c, ovc*(0.9+0.15*h), cover*cover*0.75);
        if (y < 0.) c = mix(c, hor*vec3(0.9,0.93,0.98), clamp(-y*3.,0.,1.));
        gl_FragColor = vec4(c, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(80000, 48, 24), skyMat(true)); sky.frustumCulled = false; sky.renderOrder = -1; scene.add(sky);
  const pm = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(); envScene.add(new THREE.Mesh(new THREE.SphereGeometry(50, 32, 16), skyMat(false)));
  let envRT = null;
  function regenEnv() { const rt = pm.fromScene(envScene, 0.04, 0.1, 200); scene.environment = rt.texture; if (envRT) envRT.dispose(); envRT = rt; }

  // ---------------- ljus & dimma ----------------
  const sun = new THREE.DirectionalLight(0xffffff, 4.2);
  sun.castShadow = true; sun.shadow.mapSize.set(Q.shadow, Q.shadow);
  Object.assign(sun.shadow.camera, { left: -Q.shadowR, right: Q.shadowR, top: Q.shadowR, bottom: -Q.shadowR, near: 1, far: 900 });
  sun.shadow.bias = -0.0004; sun.shadow.normalBias = Q.shadowR * 2 / Q.shadow * 3;
  scene.add(sun, sun.target);
  const hemi = new THREE.HemisphereLight(0xa9c4e8, 0xe8edf3, 0.3); scene.add(hemi);
  scene.fog = new THREE.FogExp2(new THREE.Color(), 0.00005);

  // ---------------- låga moln (molndäck) ----------------
  const deckU = { time: U.time, sun: { value: SUN }, col: { value: new THREE.Color() }, lit: { value: new THREE.Color() }, dens: { value: 0 } };
  const deckMat = new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, fog: true, uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, {}]),
    vertexShader: `varying vec3 vW; #include <fog_pars_vertex>
      void main(){ vec4 w = modelMatrix*vec4(position,1.); vW = w.xyz; vec4 mvPosition = viewMatrix*w; gl_Position = projectionMatrix*mvPosition; #include <fog_vertex>
      }`.replace(/#include/g, '\n#include'),
    fragmentShader: `varying vec3 vW; uniform float time; uniform vec3 col; uniform vec3 lit; uniform float dens; uniform float layer; ${NOISE_GLSL}
      #include <fog_pars_fragment>
      void main(){ vec2 p = vW.xz*0.00042 + vec2(time*0.004, time*0.0016) + layer*3.1;
        float n = fbm3(p) + 0.35*fbm3(p*3.7+layer);
        float a = smoothstep(0.42, 0.9, n*dens + dens*0.35) * 0.62;
        vec3 c = mix(col, lit, smoothstep(0.5, 1.1, n));
        gl_FragColor = vec4(c, a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`
  });
  const deck = new THREE.Group(); const deckLayers = [];
  for (let k = 0; k < 3; k++) {
    const m = deckMat.clone(); m.uniforms = { ...m.uniforms, time: U.time, col: deckU.col, lit: deckU.lit, dens: deckU.dens, layer: { value: k } };
    const pl = new THREE.Mesh(new THREE.PlaneGeometry(60000, 60000), m); pl.rotation.x = -Math.PI / 2; pl.position.y = k * 28; pl.renderOrder = 2; pl.frustumCulled = false; deck.add(pl); deckLayers.push(pl);
  }
  deck.visible = false; scene.add(deck);

  // ---------------- snöfall ----------------
  const FN = Math.round(Q.flakes * 2.2), fl = new Float32Array(FN * 3), fspd = new Float32Array(FN);
  for (let i = 0; i < FN; i++) { fl.set([(Math.random() - .5) * 70, Math.random() * 40, (Math.random() - .5) * 70], i * 3); fspd[i] = 0.8 + Math.random() * 0.7; }
  const flGeo = new THREE.BufferGeometry(); flGeo.setAttribute('position', new THREE.BufferAttribute(fl, 3));
  const flMat = new THREE.PointsMaterial({ size: 0.09, map: o.dotTex, transparent: true, depthWrite: false, opacity: 0, color: 0xffffff });
  const flakes = new THREE.Points(flGeo, flMat); flakes.frustumCulled = false; scene.add(flakes);

  // ---------------- bergsskuggor: strålgång i höjdkartan på grafikkortet ----------------
  const half = a => { const o2 = new Uint16Array(a.length); for (let i = 0; i < a.length; i++) o2[i] = THREE.DataUtils.toHalfFloat(a[i]); return o2; };
  const hTex = (a, w, h) => { const t = new THREE.DataTexture(half(a), w, h, THREE.RedFormat, THREE.HalfFloatType); t.magFilter = t.minFilter = THREE.LinearFilter; t.needsUpdate = true; return t; };
  const hIn = hTex(HG, NX, NZ), hOut = hTex(OHG, OM.n, OM.n);
  const inB = new THREE.Vector4(0, 0, WX, WZ), outB = new THREE.Vector4(OM.x0, OM.z0, (OM.n - 1) * OM.sp, (OM.n - 1) * OM.sp);
  const passMat = new THREE.ShaderMaterial({
    uniforms: { hIn: { value: hIn }, hOut: { value: hOut }, inB: { value: inB }, outB: { value: outB }, region: { value: new THREE.Vector4() }, sun: { value: new THREE.Vector3() } },
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }',
    fragmentShader: `varying vec2 vUv; uniform sampler2D hIn; uniform sampler2D hOut; uniform vec4 inB; uniform vec4 outB; uniform vec4 region; uniform vec3 sun;
      float H(vec2 p){ vec2 u = (p - inB.xy)/inB.zw; if (u.x > 0.002 && u.x < 0.998 && u.y > 0.002 && u.y < 0.998) return texture2D(hIn, u).r; return texture2D(hOut, (p - outB.xy)/outB.zw).r; }
      void main(){ vec2 p = region.xy + vUv*region.zw; float h0 = H(p) + 2.0;
        float hl = length(sun.xz); vec2 dir = sun.xz/max(hl,1e-4); float tanE = sun.y/max(hl,1e-4);
        float ma = -1.0, d = 10.0;
        for (int i = 0; i < 100; i++) { float a = (H(p + dir*d) - h0)/d; ma = max(ma, a); d *= 1.075; }
        float v = clamp((tanE - ma)/0.035 + 0.5, 0., 1.);
        gl_FragColor = vec4(v, v, v, 1.); }`,
    depthTest: false, depthWrite: false
  });
  const passScene = new THREE.Scene(), passCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  passScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), passMat));
  const RS = Q.sunRes, mkRT = (w, h) => new THREE.WebGLRenderTarget(w, h, { magFilter: THREE.LinearFilter, minFilter: THREE.LinearFilter, depthBuffer: false });
  const rtIn = [mkRT(RS[0], RS[1]), mkRT(RS[0], RS[1])], rtOut = mkRT(256, 256);
  let front = 0, job = null; // job: {strip, sun}
  const STRIPS = 4;
  function renderPass(rt, region, y0, y1) {
    passMat.uniforms.region.value.copy(region);
    rt.scissor.set(0, y0, rt.width, y1 - y0); rt.scissorTest = true; rt.viewport.set(0, 0, rt.width, rt.height);
    const prev = renderer.getRenderTarget(); renderer.setRenderTarget(rt); renderer.render(passScene, passCam); renderer.setRenderTarget(prev); rt.scissorTest = false;
  }
  function computeAll() {
    passMat.uniforms.sun.value.copy(SUN);
    const b = rtIn[front]; renderPass(b, inB, 0, b.height); renderPass(rtOut, outB, 0, rtOut.height);
    U.sunVis.value = b.texture; U.sunVisO.value = rtOut.texture; lastSun.copy(SUN);
  }
  function stepJob() {
    if (!job) return;
    const b = rtIn[1 - front], h = b.height, y0 = Math.floor(job.strip * h / STRIPS), y1 = Math.floor((job.strip + 1) * h / STRIPS);
    passMat.uniforms.sun.value.copy(job.sun); renderPass(b, inB, y0, y1);
    if (++job.strip >= STRIPS) { renderPass(rtOut, outB, 0, rtOut.height); front = 1 - front; U.sunVis.value = rtIn[front].texture; U.sunVisO.value = rtOut.texture; lastSun.copy(job.sun); job = null; }
  }

  // ---------------- färger efter solhöjd och väder ----------------
  const C = (r, g, b) => new THREE.Color().setRGB(r, g, b);
  const ZEN = [[-0.12, C(0.004, 0.006, 0.016)], [-0.03, C(0.012, 0.02, 0.06)], [0.05, C(0.02, 0.06, 0.2)], [0.25, C(0.035, 0.11, 0.36)]];
  const HORc = [[-0.12, C(0.02, 0.025, 0.05)], [-0.03, C(0.16, 0.13, 0.18)], [0.02, C(0.62, 0.48, 0.42)], [0.12, C(0.55, 0.6, 0.72)], [0.25, C(0.5, 0.62, 0.8)]];
  const WARM = [[-0.05, C(0.6, 0.25, 0.15)], [0.03, C(1.0, 0.45, 0.2)], [0.25, C(1.0, 0.68, 0.42)]];
  const SUNC = [[0.0, C(1.0, 0.42, 0.16)], [0.06, C(1.0, 0.66, 0.42)], [0.25, C(1.0, 0.84, 0.66)], [0.45, C(1.0, 0.92, 0.82)]];
  const ramp = (tab, x, out) => { if (x <= tab[0][0]) return out.copy(tab[0][1]); for (let i = 1; i < tab.length; i++) if (x <= tab[i][0]) return out.copy(tab[i - 1][1]).lerp(tab[i][1], (x - tab[i - 1][0]) / (tab[i][0] - tab[i - 1][0])); return out.copy(tab[tab.length - 1][1]); };
  const tc = new THREE.Color(), grey = new THREE.Color();

  let rngS = 12345; const rnd = () => { rngS = (rngS * 16807) % 2147483647; return rngS / 2147483647; };
  function setWeather(k, instant) {
    if (k === 'auto') { st.wAuto = true; return; }
    st.wAuto = false; st.wKey = k; st.target = WEATHER[k]; if (instant) st.p = { ...WEATHER[k] };
  }
  function seedDay(seed) { rngS = (seed % 2147483646) + 1; const keys = ['klart', 'klart', 'moln', 'moln', 'mulet', 'toppmoln', 'snofall']; st.wKey = keys[Math.floor(rnd() * keys.length)]; st.target = WEATHER[st.wKey]; st.p = { ...st.target }; st.wT = 1.5 + rnd() * 2; st.windDir = 0.6 + rnd() * 1.4; }

  const camOff = new THREE.Vector3();
  let envT = 0, inCloud = 0;
  function update(dt, cam, running) {
    // tid
    if (running) st.clock += dt * st.rate / 3600;
    if (st.wAuto && running) { st.wT -= dt * st.rate / 3600; if (st.wT <= 0) { const nx = NEXT[st.wKey]; st.wKey = nx[Math.floor(rnd() * nx.length)]; st.target = WEATHER[st.wKey]; st.wT = 0.6 + rnd() * 1.6; } }
    const k = 1 - Math.exp(-dt / 25);
    for (const key of ['cover', 'haze', 'snow', 'wind']) st.p[key] = lerp(st.p[key], st.target[key], k);
    st.p.base = st.target.base ? (st.p.base ? lerp(st.p.base, st.target.base, k) : st.target.base) : 0;
    st.gust = lerp(st.gust, (Math.sin(U.time.value * 0.7) * 0.5 + Math.sin(U.time.value * 1.9 + 1) * 0.3) * 0.25, 0.05);
    sunAt(st.clock, SUN);
    const el = SUN.y, cov = st.p.cover, up = smooth(-0.035, 0.03, el);
    // himmelsfärger
    ramp(ZEN, el, skyU.zen.value); ramp(HORc, el, skyU.hor.value); ramp(WARM, el, skyU.warm.value);
    const dayL = smooth(-0.12, 0.1, el);
    grey.setRGB(0.55, 0.6, 0.66).multiplyScalar(0.08 + 0.92 * dayL);
    skyU.ovc.value.copy(grey); skyU.cover.value = cov; skyU.sunUp.value = up;
    skyU.hor.value.lerp(grey, cov * 0.55);
    // ljus
    ramp(SUNC, el, sun.color);
    sun.intensity = 4.4 * up * smooth(0.0, 0.2, el + 0.06) * (1 - 0.88 * Math.pow(cov, 1.4));
    hemi.intensity = (0.3 + cov * 0.9) * (0.05 + 0.95 * dayL);
    hemi.color.setRGB(0.66, 0.77, 0.91).lerp(tc.setRGB(0.85, 0.87, 0.9), cov);
    hemi.groundColor.setRGB(0.91, 0.93, 0.95);
    renderer.toneMappingExposure = 0.95 + (1 - dayL) * 1.1 + cov * 0.15;
    U.night.value = 1 - smooth(-0.06, 0.06, el);
    // dimma: dis + snöfall + molnlager kring kameran
    const camY = cam.position.y, base = st.p.base;
    inCloud = base ? smooth(base - 40, base + 10, camY) * (1 - smooth(base + 150, base + 260, camY)) : 0;
    scene.fog.density = Math.sqrt(st.p.haze * st.p.haze + Math.pow(inCloud * 0.009, 2) + Math.pow(st.p.snow * 0.0016, 2));
    scene.fog.color.copy(skyU.hor.value).lerp(tc.copy(grey).multiplyScalar(1.1), Math.max(cov * 0.6, inCloud)).multiplyScalar(0.92);
    // molndäck
    deck.visible = base > 0 && cov > 0.3;
    if (deck.visible) {
      deck.position.set(cam.position.x, base, cam.position.z);
      deckU.dens.value = 0.75 + cov * 0.6;
      deckU.col.value.copy(grey).multiplyScalar(0.95); deckU.lit.value.copy(sun.color).multiplyScalar(0.25 * up + 0.1).add(grey);
      deckLayers.forEach(l => { l.material.uniforms.dens.value = deckU.dens.value; });
    }
    // snöflingor
    flMat.opacity = clamp(st.p.snow * 1.2, 0, 0.9); flakes.visible = flMat.opacity > 0.02;
    if (flakes.visible) {
      const wx = Math.cos(st.windDir) * st.p.wind * 0.25, wz = Math.sin(st.windDir) * st.p.wind * 0.25;
      for (let i = 0; i < FN; i++) {
        let x = fl[i * 3] + wx * dt, y = fl[i * 3 + 1] - fspd[i] * dt * (1 + st.p.wind * 0.04), z = fl[i * 3 + 2] + wz * dt;
        if (y < 0) y += 40; if (x > 35) x -= 70; if (x < -35) x += 70; if (z > 35) z -= 70; if (z < -35) z += 70;
        fl[i * 3] = x; fl[i * 3 + 1] = y; fl[i * 3 + 2] = z;
      }
      flGeo.attributes.position.needsUpdate = true;
      flakes.position.set(cam.position.x, cam.position.y - 18, cam.position.z);
    }
    // skuggor från bergen
    if (U.sunVis.value === null) computeAll();
    else if (!job && el > -0.02 && SUN.angleTo(lastSun) > 0.0035) job = { strip: 0, sun: SUN.clone() };
    stepJob();
    // omgivningsljus (PMREM) när himlen ändrats märkbart
    envT -= dt;
    if (envT <= 0 && (SUN.angleTo(lastEnv) > 0.015 || Math.abs(cov - lastEnvCover) > 0.04)) { regenEnv(); lastEnv.copy(SUN); lastEnvCover = cov; envT = 2; }
    sky.position.copy(cam.position);
  }
  const windVec = new THREE.Vector3();
  function wind(h) { const s = st.p.wind * (1 + st.gust) * (0.55 + 0.45 * smooth(500, 1100, h)); return windVec.set(Math.cos(st.windDir) * s, 0, Math.sin(st.windDir) * s); }
  const fmtClock = () => { const h = Math.floor(st.clock), m = Math.floor((st.clock - h) * 60); return (h < 10 ? '0' : '') + h + ':' + (m < 10 ? '0' : '') + m; };
  return { U, SUN, sun, hemi, sky, st, update, setWeather, seedDay, wind, fmtClock, inCloud: () => inCloud, weatherName: () => WEATHER[st.wKey].name };
}

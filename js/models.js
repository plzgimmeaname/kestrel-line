// Procedural aircraft, ships and structures plus the PBR skin material.
import * as THREE from '../vendor/three.module.min.js';
import { FSQ_VERT, NOISE } from './glsl.js';
import { fsq, pass } from './env.js';
import { rng } from './world.js';

// Part ids drive per-surface material response in the skin shader.
export const PART = { HULL: 0, WING: 1, FIN: 2, DARK: 3, NOZZLE: 4, NOSE: 5, ORD: 6, STEEL: 7, DECK: 8, CONC: 9, GLOW: 10, WINDOW: 11 };

export class Geo {
  constructor() { this.p = []; this.i = []; this.a = []; }
  v(x, y, z, part) { this.p.push(x, y, z); this.a.push(part); return this.a.length - 1; }
  strip(rows, part, close, flip) { // rows: array of point rows
    const n = rows[0].length, base = this.a.length; for (const r of rows) for (const q of r) this.v(q[0], q[1], q[2], part);
    for (let j = 0; j < rows.length - 1; j++) for (let i = 0; i < (close ? n : n - 1); i++) { const a = base + j * n + i, b = base + j * n + (i + 1) % n, c = a + n, d = b + n; flip ? this.i.push(a, b, c, b, d, c) : this.i.push(a, c, b, b, c, d); }
  }
  fan(row, part, flip) { const c = row.reduce((s, q) => [s[0] + q[0] / row.length, s[1] + q[1] / row.length, s[2] + q[2] / row.length], [0, 0, 0]); const b = this.v(...c, part), f = this.a.length; for (const q of row) this.v(...q, part); for (let i = 0; i < row.length; i++) { const a = f + i, d = f + (i + 1) % row.length; flip ? this.i.push(b, d, a) : this.i.push(b, a, d); } }
  // Fuselage loft from superellipse sections: [z, halfWidth, topHeight, bottomHeight, yOffset, exponent]
  loft(secs, part = 0, ox = 0, seg = 28, sub = 4) {
    const S = []; for (let k = 0; k < secs.length - 1; k++) { const p0 = secs[Math.max(0, k - 1)], p1 = secs[k], p2 = secs[k + 1], p3 = secs[Math.min(secs.length - 1, k + 2)]; for (let s = 0; s < sub; s++) { const t = s / sub; S.push(p1.map((_, j) => { if (j === 0 || j === 5) return p1[j] + (p2[j] - p1[j]) * t; const m1 = (p2[j] - p0[j]) * .5, m2 = (p3[j] - p1[j]) * .5, t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * p1[j] + (t3 - 2 * t2 + t) * m1 + (-2 * t3 + 3 * t2) * p2[j] + (t3 - t2) * m2; })); } } S.push(secs[secs.length - 1]);
    const rows = S.map(([z, w, ht, hb, y, n = 2]) => { const r = []; for (let i = 0; i < seg; i++) { const t = i / seg * Math.PI * 2, c = Math.cos(t), s = Math.sin(t), e = 2 / n; r.push([ox + Math.sign(c) * Math.abs(c) ** e * Math.max(w, .001), y + Math.sign(s) * Math.abs(s) ** e * Math.max(s > 0 ? ht : hb, .001), z]); } return r; });
    this.strip(rows, part, true, true); this.fan(rows[0], part, true); this.fan(rows[rows.length - 1], part, false);
  }
  // Tapered airfoil panel. root/tip leading edge positions, chords; `ax` is the thickness axis.
  wing({ root, tip, rc, tc, th = .05, part = 1, up = [0, 1, 0], mirror = true, sweepTE = 0, bend = 0 }) {
    const prof = [[1, 0], [.72, .42], [.42, .9], [.2, 1], [.07, .66], [.015, .28], [0, 0], [.015, -.24], [.07, -.5], [.2, -.7], [.42, -.6], [.72, -.28], [1, 0]];
    for (const s of mirror ? [1, -1] : [1]) { const rows = []; const N = 5; for (let k = 0; k <= N; k++) { const t = k / N, c = rc + (tc - rc) * t, T = th * c * (1 - .35 * t); const x = root[0] + (tip[0] - root[0]) * t, y = root[1] + (tip[1] - root[1]) * t + bend * t * t, z = root[2] + (tip[2] - root[2]) * t; rows.push(prof.map(([u, v]) => [s * (x + up[0] * v * T), y + up[1] * v * T, z + u * c])); }
      if (s < 0) rows.forEach(r => r.reverse()); const upright = Math.abs(up[0]) > .5; if (upright) rows.forEach(r => r.reverse()); this.strip(rows, part, false); this.fan(rows[N].slice(0, -1), part, true); }
  }
  tube(z0, z1, r0, r1, x, y, part, seg = 20, inner = false) { const mk = (z, r) => Array.from({ length: seg }, (_, i) => { const t = (inner ? -1 : 1) * i / seg * 6.28318; return [x + Math.cos(t) * r, y + Math.sin(t) * r, z]; }); this.strip([mk(z0, r0), mk(z1, r1)], part, true, true); }
  box(x, y, z, w, h, d, part, taper = 1, ry = 0) { const c = Math.cos(ry), s = Math.sin(ry); const P = (a, b, e) => { const k = b > 0 ? taper : 1, px = a * w / 2 * k, pz = e * d / 2 * k; return [x + px * c + pz * s, y + b * h / 2, z - px * s + pz * c]; };
    const f = [[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]];
    for (const q of f) { const b = this.a.length; q.forEach(v => this.v(...P(...v), part)); this.i.push(b, b + 1, b + 2, b, b + 2, b + 3); } }
  cyl(x, y0, y1, z, r0, r1, part, seg = 14) { const mk = (y, r) => Array.from({ length: seg }, (_, i) => { const t = -i / seg * 6.28318; return [x + Math.cos(t) * r, y, z + Math.sin(t) * r]; }); const a = mk(y0, r0), b = mk(y1, r1); this.strip([b, a], part, true); this.fan(b, part, false); }
  dome(x, y, z, r, part, seg = 18, k = 1) { const rows = []; for (let j = 0; j <= 8; j++) { const p = j / 8 * Math.PI / 2, rr = Math.cos(p) * r; rows.push(Array.from({ length: seg }, (_, i) => { const t = -i / seg * 6.28318; return [x + Math.cos(t) * rr, y + Math.sin(p) * r * k, z + Math.sin(t) * rr]; })); } this.strip(rows.reverse(), part, true); }
  build() { const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(this.p, 3)); g.setAttribute('aPart', new THREE.Float32BufferAttribute(this.a, 1)); g.setIndex(this.i); g.computeVertexNormals(); g.computeBoundingSphere(); return g; }
}

// ---------- skins ----------
export const SKINS = {
  fleet:   { name: 'Fleet Grey', cost: 0, c: ['#8b949c', '#737c85', '#c9ced2'], mode: 1, scale: .22, metal: .35, rough: .46, accent: '#e2572b' },
  desert:  { name: 'Dust Devil', cost: 600, c: ['#b89468', '#8a6a45', '#d4bd94'], mode: 1, scale: .30, metal: .15, rough: .62, accent: '#3b2a1c' },
  arctic:  { name: 'Whiteout', cost: 600, c: ['#d9e0e4', '#8f9ea9', '#eef2f3'], mode: 2, scale: .42, metal: .15, rough: .5, accent: '#1b6fa8' },
  jungle:  { name: 'Mangrove', cost: 600, c: ['#4e5b3a', '#2f3b2c', '#7a7a50'], mode: 1, scale: .34, metal: .12, rough: .64, accent: '#d8b13c' },
  navy:    { name: 'Deep Water', cost: 900, c: ['#1d3a55', '#12263b', '#5c86a3'], mode: 2, scale: .30, metal: .45, rough: .36, accent: '#f0b43a' },
  digital: { name: 'Bitmap', cost: 1200, c: ['#6b7780', '#3e4850', '#a4afb5'], mode: 3, scale: 1.6, metal: .25, rough: .52, accent: '#c8ff4d' },
  dazzle:  { name: 'Dazzle Ship', cost: 1500, c: ['#e7e6df', '#15181b', '#e7e6df'], mode: 4, scale: .34, metal: .2, rough: .42, accent: '#e0322b' },
  tiger:   { name: 'Tiger Meet', cost: 1800, c: ['#e08a1e', '#17120d', '#f3c25d'], mode: 5, scale: .55, metal: .25, rough: .4, accent: '#ffffff' },
  crimson: { name: 'Red Letter', cost: 2200, c: ['#8f1414', '#5e0b0d', '#c42a22'], mode: 0, scale: .2, metal: .55, rough: .28, accent: '#f2e6cf' },
  carbon:  { name: 'Bare Carbon', cost: 2600, c: ['#1b1d20', '#111214', '#2a2d31'], mode: 6, scale: 9, metal: .5, rough: .3, accent: '#ff5a1f' },
  chrome:  { name: 'Bare Metal', cost: 3400, c: ['#d2d5d8', '#aab0b5', '#eceef0'], mode: 7, scale: .8, metal: 1, rough: .16, accent: '#1c4fa0' },
  sunset:  { name: 'Last Light', cost: 4200, c: ['#f07a2c', '#3a1650', '#ffc65a'], mode: 8, scale: .1, metal: .7, rough: .22, accent: '#ffe0a8' },
  padre:   { name: "Dunmore's Colours", cost: -1, c: ['#23303a', '#e9e2cf', '#c23b2a'], mode: 9, scale: .2, metal: .4, rough: .35, accent: '#e9e2cf' },
  sable:   { name: 'Sable', cost: -1, c: ['#17171b', '#24242b', '#6a1020'], mode: 1, scale: .2, metal: .6, rough: .3, accent: '#d01f35', hidden: 1 },
  corp:    { name: 'Aegir', cost: -1, c: ['#5c6157', '#454a43', '#7d8274'], mode: 2, scale: .22, metal: .3, rough: .5, accent: '#e6b800', hidden: 1 },
  drone:   { name: 'Lodestar', cost: -1, c: ['#c9ccd0', '#9da3a9', '#e8eaec'], mode: 0, scale: .2, metal: .5, rough: .3, accent: '#39d6ff', hidden: 1 }
};

const PANEL_FRAG = /* glsl */`
in vec2 vUv; out vec4 o; uniform float uPx; ${NOISE}
float per(vec2 p,float k){ p*=k; vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash12(mod(i,k)+k),hash12(mod(i+vec2(1,0),k)+k),f.x),mix(hash12(mod(i+vec2(0,1),k)+k),hash12(mod(i+vec2(1,1),k)+k),f.x),f.y); }
vec2 pan(vec2 p){ // recursive panel split: x = distance to line, y = panel id
  vec2 c=floor(p*4.), f=fract(p*4.); float id=hash12(c+3.), d=1.; vec2 lo=vec2(0.),hi=vec2(1.);
  for(int i=0;i<3;i++){ float h=hash12(c+float(i)*7.3+id*31.); float s=.3+.4*hash12(c+float(i)*3.7+id*17.);
    if(h>.5){ float m=mix(lo.x,hi.x,s); if(f.x<m) hi.x=m; else { lo.x=m; id+=.37; } } else { float m=mix(lo.y,hi.y,s); if(f.y<m) hi.y=m; else { lo.y=m; id+=.61; } } }
  d=min(min(f.x-lo.x,hi.x-f.x),min(f.y-lo.y,hi.y-f.y)); return vec2(d,fract(id*7.13)); }
float H(vec2 p){ vec2 a=pan(p); float h=smoothstep(.004,.018,a.x); vec2 r=fract(p*64.)-.5; float edge=step(.03,a.x)*step(a.x,.055); h-=edge*smoothstep(.22,.1,length(r))*.35; return h; }
void main(){ vec2 e=vec2(uPx,0.); float hx=H(vUv+e.xy)-H(vUv-e.xy), hy=H(vUv+e.yx)-H(vUv-e.yx); vec2 a=pan(vUv); float w=per(vUv,6.)*.5+per(vUv,17.)*.3+per(vUv*vec2(1.,1.),61.)*.2;
  o=vec4(-hx*.5+.5,-hy*.5+.5,H(vUv)*.8+a.y*.2,w); }`;

export class Models {
  constructor(renderer, env) {
    this.r = renderer; this.env = env; this.cache = {};
    const rt = new THREE.WebGLRenderTarget(1024, 1024, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 16 });
    const m = pass(PANEL_FRAG, { uPx: { value: 1 / 1024 } }); fsq(renderer, m, rt); renderer.setRenderTarget(null); this.panel = rt.texture; m.dispose();
    this.glass = new THREE.MeshStandardMaterial({ color: '#2b1d0c', metalness: .92, roughness: .06, envMapIntensity: 1.5 }); this.mask(this.glass, 0);
    this.glassFar = this.glass.clone(); this.mask(this.glassFar, 0);
    this.mats = {};
  }
  mask(mat, a) { mat.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', `#include <opaque_fragment>\n gl_FragColor.a=${a.toFixed(2)};`); }; mat.customProgramCacheKey = () => 'mask' + a; }
  // mask: 0 = player (no motion blur), 0 = every aircraft, 1 = static scenery
  skin(key, mask = 0, scale = 1) {
    const id = key + mask + '/' + scale; if (this.mats[id]) return this.mats[id]; const s = SKINS[key] || SKINS.fleet, col = i => new THREE.Color(s.c[i]);
    const m = new THREE.MeshStandardMaterial({ metalness: s.metal, roughness: s.rough });
    const u = { uC1: { value: col(0) }, uC2: { value: col(1) }, uC3: { value: col(2) }, uAcc: { value: new THREE.Color(s.accent) }, uMode: { value: s.mode }, uScl: { value: s.scale }, tPanel: { value: this.panel }, uPS: { value: scale }, uTime: this.env.u.uTime };
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, u);
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aPart; varying float vPart; varying vec3 vO; varying vec3 vON;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvPart=aPart; vO=position; vON=normal;');
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>
varying float vPart; varying vec3 vO; varying vec3 vON; uniform vec3 uC1,uC2,uC3,uAcc; uniform float uMode,uScl,uPS,uTime; uniform sampler2D tPanel; ${NOISE}
float n3(vec3 p){ return mix(vnoise(p.xz+floor(p.y)*7.7),vnoise(p.xz+floor(p.y+1.)*7.7),smoothstep(0.,1.,fract(p.y))); }
float fb(vec3 p){ return n3(p)*.55+n3(p*2.1+3.)*.3+n3(p*4.3+9.)*.15; }
vec4 gPan; vec2 gUv; float gId;
vec3 paint(){ vec3 p=vO; vec3 q=vec3(abs(p.x),p.y,p.z); float a;
  if(uMode<.5) return mix(uC1,uC2,smoothstep(.1,-.5,vON.y)*.7);
  if(uMode<1.5){ a=fb(p*uScl+2.); vec3 c=mix(uC1,uC2,smoothstep(.49,.53,a)); return mix(c,uC3,smoothstep(.15,-.45,vON.y)); }
  if(uMode<2.5){ a=fb(p*uScl); float b=fb(p.zyx*uScl+11.); vec3 c=mix(uC1,uC2,step(.52,a)); return mix(c,uC3,step(.60,b)); }
  if(uMode<3.5){ vec3 g=floor(p*uScl*2.)/(uScl*2.); a=fb(g*.55); float b=hash12(g.xz*9.+g.y); vec3 c=mix(uC1,uC2,step(.52,a+(b-.5)*.18)); return mix(c,uC3,step(.62,fb(g*.4+20.)+(b-.5)*.1)); }
  if(uMode<4.5){ float id=floor(p.z*uScl*.8); float ang=hash12(vec2(id,3.))*2.4-1.2; float w=fract((q.x*sin(ang)+p.z*cos(ang)+p.y)*uScl*2.6); return mix(uC1,uC2,step(.5,w)); }
  if(uMode<5.5){ float w=sin((p.z+fb(p*.9)*3.2)*uScl*5.+q.x*1.4); vec3 c=mix(uC1,uC2,smoothstep(.35,.5,w)); return mix(c,uC3,smoothstep(-.2,-.7,vON.y)); }
  if(uMode<6.5){ vec2 w=floor(gUv*uScl*10.); float k=mod(w.x+w.y,2.); return mix(uC1,uC3,k*.5); }
  if(uMode<7.5) return mix(uC1,uC2,gId*.8);
  if(uMode<8.5){ float t=clamp(p.z*uScl*.55+.45+fb(p*.35)*.16,0.,1.); return t<.5?mix(uC3,uC1,smoothstep(0.,.5,t)):mix(uC1,uC2,smoothstep(.5,.95,t)); }
  float ch=abs(p.z*.55-q.x*.6); vec3 c=mix(uC1,uC2,step(fract(ch*.24),.09)); return mix(c,uC3,step(p.z,-6.2)); }`)
      .replace('#include <color_fragment>', `vec3 an=abs(vON); gUv=(an.y>.55?vO.xz:(an.x>an.z?vO.zy:vO.xy))*uPS/5.; gPan=texture2D(tPanel,gUv); gId=(gPan.b-.8*step(.5,gPan.b))*5.; float pLine=1.-smoothstep(.3,.75,gPan.b); float wear=gPan.a;
 vec3 pc; float mt=metalness, rg=roughness, em=0.;
 if(vPart<2.5){ pc=paint(); if(vPart>1.5) { float b=step(fract(vO.y*.55),.32)*step(.9,vO.y); pc=mix(pc,uAcc,b); } }
 else if(vPart<3.5){ pc=vec3(.012); mt=.1; rg=.8; }
 else if(vPart<4.5){ pc=mix(vec3(.20,.17,.15),vec3(.33,.27,.22),fract(vO.z*4.)); mt=.95; rg=.38; }
 else if(vPart<5.5){ pc=mix(uC2*.55,vec3(.10),.5); mt=.05; rg=.42; }
 else if(vPart<6.5){ pc=mix(vec3(.72),uAcc,step(fract(vO.z*.45),.12)); mt=.2; rg=.4; }
 else if(vPart<7.5){ pc=vec3(.20,.225,.245); mt=.25; rg=.55; }
 else if(vPart<8.5){ pc=vec3(.055,.06,.065); mt=.05; rg=.85; }
 else if(vPart<9.5){ pc=vec3(.36,.34,.31); mt=0.; rg=.9; }
 else if(vPart<10.5){ pc=uAcc*.2; em=6.; }
 else { vec2 w=floor(vec2(vO.x+vO.z,vO.y)/vec2(3.4,3.8)); vec2 f=fract(vec2(vO.x+vO.z,vO.y)/vec2(3.4,3.8)); float on=step(.15,f.x)*step(f.x,.85)*step(.25,f.y)*step(f.y,.8)*step(abs(vON.y),.5); pc=mix(vec3(.24,.24,.25),vec3(.03,.04,.05),on); rg=mix(.8,.12,on); em=-on*step(.58,hash12(w+3.)); }
 pc*=(.9+.2*gId)*(1.-.40*pLine)*(.86+.22*wear); rg=clamp(rg+(wear-.5)*.28+pLine*.25,.05,1.); 
 diffuseColor.rgb=pc;`)
      .replace('float metalnessFactor = metalness;', 'float metalnessFactor = mt;').replace('#include <metalnessmap_fragment>', 'float metalnessFactor=mt;').replace('#include <roughnessmap_fragment>', 'float roughnessFactor=rg;')
      .replace('#include <normal_fragment_maps>', `{ vec3 dpx=dFdx(-vViewPosition),dpy=dFdy(-vViewPosition); vec2 du=dFdx(gUv),dv=dFdy(gUv); float det=du.x*dv.y-du.y*dv.x; if(abs(det)>1e-12){ vec3 T=(dpx*dv.y-dpy*du.y)*sign(det),B=(dpy*du.x-dpx*dv.x)*sign(det); T/=max(length(T),1e-9); B/=max(length(B),1e-9); vec2 nn=gPan.xy*2.-1.; float fd=vPart<3.?1.:.5; normal=normalize(normal+(T*nn.x+B*nn.y)*.45*fd); } }`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n if(em>0.) totalEmissiveRadiance+=uAcc*em; if(em<0.) totalEmissiveRadiance+=vec3(1.,.72,.38)*1.1;')
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>\n gl_FragColor.a=${mask.toFixed(2)};`);
    };
    m.customProgramCacheKey = () => 'skin' + mask; return this.mats[id] = m;
  }
  aircraft(type, skinKey, isPlayer = false) {
    const d = AIR[type]; if (!this.cache[type]) this.cache[type] = buildAircraft(d); const c = this.cache[type]; const g = new THREE.Group(); const mat = this.skin(skinKey || d.skin || 'corp', 0, d.big ? .35 : 1);
    const hull = new THREE.Mesh(c.hull, mat); hull.castShadow = hull.receiveShadow = isPlayer; g.add(hull); g.userData.hull = hull;
    if (c.glass) { const m = new THREE.Mesh(c.glass, isPlayer ? this.glass : this.glassFar); m.castShadow = isPlayer; g.add(m); }
    g.userData.stabs = (c.stabs || []).map(s => { const m = new THREE.Mesh(s.g, mat); m.position.set(...s.p); m.castShadow = isPlayer; m.receiveShadow = isPlayer; g.add(m); m.userData.s = s.side; return m; });
    g.userData.nozzles = d.nozzles; return g;
  }
  structure(kind) { if (!this.cache[kind]) this.cache[kind] = STRUCT[kind](); const c = this.cache[kind]; const m = new THREE.Mesh(c, this.skin('corp', 1, .35)); m.matrixAutoUpdate = true; return m; }
}

function buildAircraft(d) {
  const g = new Geo(); d.make(g); const out = { hull: g.build() };
  if (d.canopy) { const c = new Geo(); c.loft(d.canopy, 0, 0, 20, 4); out.glass = c.build(); }
  if (d.stab) { out.stabs = [1, -1].map(s => { const q = new Geo(), t = d.stab; const tip = [t.span, t.dy || 0, t.sweep]; q.wing({ root: [0, 0, -t.rc * .5], tip: [tip[0], tip[1], tip[2] - t.rc * .5], rc: t.rc, tc: t.tc, th: .04, mirror: false }); const G = q.build(); if (s < 0) { G.scale(-1, 1, 1); const ix = G.index.array; for (let i = 0; i < ix.length; i += 3) { const a = ix[i]; ix[i] = ix[i + 1]; ix[i + 1] = a; } G.computeVertexNormals(); } return { g: G, p: [s * t.at[0], t.at[1], t.at[2]], side: s }; }); }
  return out;
}
const nozzle = (g, x, y, z, r, len = 1.3) => { g.tube(z, z + len * .55, r, r * 1.02, x, y, PART.NOZZLE); g.tube(z + len * .55, z + len, r * 1.02, r * .82, x, y, PART.NOZZLE); g.tube(z + len, z + len * .2, r * .78, r * .6, x, y, PART.DARK); g.tube(z + len * .99, z + len, r * .78, r * .83, x, y, PART.NOZZLE); };
const missile = (g, x, y, z, L = 2.9, r = .1) => { g.loft([[z, .01, .01, .01, y, 2], [z + .35, r, r, r, y, 2], [z + L, r, r, r, y, 2]], PART.ORD, x, 8, 1); g.wing({ root: [x, y, z + L - .45], tip: [x + .28, y, z + L - .2], rc: .42, tc: .2, th: .03, part: PART.ORD, mirror: false }); g.wing({ root: [x, y, z + L - .45], tip: [x, y + .28, z + L - .2], rc: .42, tc: .2, th: .03, part: PART.ORD, mirror: false, up: [1, 0, 0] }); };
const intake = (g, x, y, z, w, h, len, n = 5) => { for (const s of [1, -1]) { g.loft([[z, w, h, h, y, n], [z + len * .3, w * 1.03, h, h, y, n], [z + len, w * .7, h * .8, h * .6, y, 3]], 0, s * x, 20, 3); g.loft([[z - .03, w * .84, h * .84, h * .84, y, n], [z + .02, w * .84, h * .84, h * .84, y, n]], PART.DARK, s * x, 16, 1); } };

// speeds in m/s, rates in rad/s
export const AIR = {
  kestrel: { name: 'F-7 Kestrel', role: 'Multirole', blurb: 'The squadron namesake. Honest handling, no bad habits.', cost: 0, hp: 100, min: 75, max: 400, boost: 590, accel: 1, pitch: 1.05, roll: 3.4, yaw: .35, grip: 2.7, slots: 2, stats: [6, 6, 6, 6], len: 15,
    nozzles: [[-.62, 0, 7.6, .55], [.62, 0, 7.6, .55]], canopy: [[-4.9, .02, .02, .1, .52, 2], [-4.1, .40, .46, .2, .50, 2], [-3, .47, .72, .2, .50, 2], [-1.9, .42, .58, .2, .52, 2], [-.4, .10, .12, .1, .62, 2]], stab: { at: [1.25, .05, 6.6], span: 2.4, sweep: 1.5, rc: 2.2, tc: .9 },
    make(g) { g.loft([[-7.4, .27, .25, .24, -.03, 2], [-6.9, .34, .31, .29, -.02, 2], [-5.8, .50, .46, .42, 0, 2.1], [-4, .68, .62, .58, 0, 2.3], [-2, .86, .74, .62, 0, 2.6], [1, 1.12, .72, .60, 0, 3], [4.5, 1.22, .62, .56, 0, 3.2], [7.4, 1.05, .46, .46, 0, 3.2]], 0); g.loft([[-9, .01, .01, .01, -.06, 2], [-8.3, .15, .14, .14, -.05, 2], [-7.4, .27, .25, .24, -.03, 2]], PART.NOSE); intake(g, 1.12, -.08, -1.9, .42, .52, 5.5);
      g.wing({ root: [.95, .1, -1.5], tip: [5.4, -.05, 3.2], rc: 5.6, tc: 1.25, th: .045 }); g.wing({ root: [.55, .28, -4.4], tip: [1.6, .12, -.9], rc: 4, tc: 1.6, th: .03 }); g.wing({ root: [1.05, .4, 3.6], tip: [1.85, 2.9, 5.9], rc: 2.9, tc: 1.1, th: .05, part: 2, up: [1, 0, 0] }); nozzle(g, .62, 0, 6.9, .56); nozzle(g, -.62, 0, 6.9, .56); for (const s of [1, -1]) { missile(g, s * 5.45, -.05, 2.4); missile(g, s * 3.6, -.42, .6); } } },
  mule: { name: 'A-12 Mule', role: 'Strike', blurb: 'Armour, straight wings and patience. Brings the tank home.', cost: 2500, hp: 175, min: 55, max: 310, boost: 420, accel: .8, pitch: .98, roll: 2.5, yaw: .5, grip: 3.2, slots: 3, stats: [3, 5, 10, 8], len: 15,
    nozzles: [[-1.35, .95, 4.4, .6], [1.35, .95, 4.4, .6]], canopy: [[-6.1, .02, .02, .1, .5, 2], [-5.3, .44, .55, .2, .48, 2], [-4.2, .5, .8, .2, .46, 2], [-3, .4, .5, .2, .5, 2], [-2, .08, .1, .1, .6, 2]], stab: { at: [.4, .15, 7], span: 3, sweep: .3, rc: 1.7, tc: 1.3 },
    make(g) { g.loft([[-8, .28, .26, .3, -.2, 2.4], [-7, .52, .5, .55, -.12, 2.5], [-4.5, .74, .66, .72, 0, 2.8], [-1, .84, .72, .72, 0, 3], [3, .72, .62, .52, .05, 2.8], [6.4, .42, .4, .3, .15, 2.4], [8.4, .14, .16, .14, .2, 2]], 0); g.tube(-9, -7.6, .11, .13, 0, -.34, PART.NOZZLE, 10); for (const s of [1, -1]) { g.loft([[.2, .62, .62, .62, .95, 2.2], [1.2, .72, .72, .72, .95, 2.2], [3.6, .62, .62, .62, .95, 2.2]], 0, s * 1.35, 20, 3); g.loft([[.16, .52, .52, .52, .95, 2.2], [.22, .52, .52, .52, .95, 2.2]], PART.DARK, s * 1.35, 16, 1); nozzle(g, s * 1.35, .95, 3.5, .58, 1); }
      g.wing({ root: [.6, -.22, -1.4], tip: [7.6, .25, -.6], rc: 2.9, tc: 1.6, th: .09 }); g.wing({ root: [3.2, .1, 6.3], tip: [3.3, 2.3, 6.9], rc: 1.9, tc: 1.2, th: .06, part: 2, up: [1, 0, 0] }); for (const s of [1, -1]) for (const x of [2.1, 3.3, 4.5, 5.7]) missile(g, s * x, -.55, -1.7, 2.6, .15); } },
  stiletto: { name: 'VX-9 Stiletto', role: 'Interceptor', blurb: 'Two engines with a pilot strapped on as an afterthought.', cost: 4200, hp: 80, min: 95, max: 500, boost: 780, accel: 1.5, pitch: .86, roll: 3, yaw: .25, grip: 2.2, slots: 2, stats: [10, 4, 4, 6], len: 18,
    nozzles: [[-.8, 0, 8.8, .72], [.8, 0, 8.8, .72]], canopy: [[-6.2, .02, .02, .1, .38, 2], [-5, .32, .4, .2, .38, 2], [-3.9, .36, .52, .2, .4, 2], [-2.2, .22, .34, .2, .44, 2], [0, .05, .08, .1, .5, 2]],
    make(g) { g.loft([[-9, .12, .11, .11, -.1, 2], [-7.4, .32, .28, .28, -.06, 2], [-4.8, .5, .44, .42, 0, 2.2], [-1.5, .82, .56, .5, 0, 3.2], [3, 1.45, .66, .6, 0, 4], [8.2, 1.45, .62, .6, 0, 4]], 0); g.loft([[-11.4, .01, .01, .01, -.13, 2], [-10, .07, .07, .07, -.12, 2], [-8.9, .13, .12, .12, -.1, 2]], PART.NOSE); intake(g, 1.15, 0, -1.6, .42, .6, 6, 8);
      g.wing({ root: [1, 0, -2.2], tip: [5, -.12, 6.2], rc: 9.6, tc: 1, th: .028 }); g.wing({ root: [.4, .16, -5.8], tip: [1.7, .1, -3.9], rc: 1.7, tc: .6, th: .03 }); g.wing({ root: [1.1, .45, 3.8], tip: [1.7, 3, 7], rc: 4.2, tc: 1.4, th: .035, part: 2, up: [1, 0, 0] }); nozzle(g, .8, 0, 8, .72, 1.5); nozzle(g, -.8, 0, 8, .72, 1.5); for (const s of [1, -1]) { missile(g, s * 2.7, -.36, 1.4, 3.6, .13); missile(g, s * 3.7, -.36, 3.2, 3, .1); } } },
  corsair: { name: 'SK-4 Swift', role: 'Dogfighter', blurb: 'Forward-swept, unstable, held in the air by software and nerve.', cost: 6000, hp: 90, min: 55, max: 410, boost: 600, accel: 1.15, pitch: 1.42, roll: 4.4, yaw: .6, grip: 3.1, slots: 2, tvc: 1, stats: [7, 10, 5, 6], len: 15,
    nozzles: [[0, .02, 7.7, .78]], canopy: [[-5.3, .02, .02, .1, .5, 2], [-4.3, .4, .48, .2, .5, 2], [-3.2, .46, .7, .2, .5, 2], [-2, .36, .5, .2, .55, 2], [-.6, .08, .1, .1, .65, 2]], stab: { at: [1, 0, 6.6], span: 1.9, sweep: 1.1, rc: 1.9, tc: .7 },
    make(g) { g.loft([[-7.9, .2, .18, .18, -.05, 2], [-6, .5, .44, .42, 0, 2.2], [-3.5, .72, .64, .66, 0, 2.5], [0, .98, .78, .8, 0, 2.8], [4, 1.02, .74, .7, .02, 2.6], [7.1, .84, .78, .74, .02, 2.1]], 0); g.loft([[-9.2, .01, .01, .01, -.08, 2], [-8.4, .13, .12, .12, -.06, 2], [-7.8, .21, .19, .19, -.05, 2]], PART.NOSE); intake(g, .86, -.3, -1.7, .4, .46, 5, 3);
      g.wing({ root: [.85, .08, 1], tip: [5.6, .1, -1.7], rc: 3.8, tc: 1.3, th: .045 }); g.wing({ root: [.62, .3, -4.4], tip: [2.6, .42, -3], rc: 2, tc: .7, th: .035 }); g.wing({ root: [.72, .55, 3.7], tip: [1.6, 2.7, 5.8], rc: 2.7, tc: 1, th: .05, part: 2, up: [1, 0, 0] }); nozzle(g, 0, .02, 6.9, .8, 1.4); for (const s of [1, -1]) { missile(g, s * 5.62, .1, -2.1); missile(g, s * 3.1, -.3, -.2); } } },
  nocturne: { name: 'YF-0 Nocturne', role: 'Stealth', blurb: 'Enemy missiles take twice as long to find it. So do its mechanics.', cost: 8500, hp: 95, min: 75, max: 440, boost: 640, accel: 1.15, pitch: 1.12, roll: 3.3, yaw: .35, grip: 2.7, slots: 3, stealth: .5, stats: [8, 7, 5, 8], len: 16,
    nozzles: [[-.75, .05, 6.9, .5], [.75, .05, 6.9, .5]], canopy: [[-5.4, .02, .02, .1, .42, 1.6], [-4.2, .44, .5, .2, .4, 1.7], [-2.9, .5, .62, .2, .42, 1.7], [-1, .3, .3, .2, .5, 1.8], [.4, .05, .06, .1, .55, 2]],
    make(g) { g.loft([[-8.8, .02, .02, .02, 0, 1.4], [-7, .52, .30, .24, 0, 1.4], [-4.4, .98, .50, .42, 0, 1.45], [-1.4, 1.7, .62, .52, 0, 1.6], [2.5, 1.95, .60, .5, 0, 1.8], [6.4, 1.4, .36, .34, .04, 2.4]], 0); for (const s of [1, -1]) g.loft([[-2.7, .34, .24, .24, .02, 1.6], [-2.6, .34, .24, .24, .02, 1.6]], PART.DARK, s * 1.35, 12, 1);
      g.wing({ root: [1.2, .02, -2.9], tip: [6, -.02, 3.9], rc: 8, tc: 1, th: .035 }); g.wing({ root: [1.25, .3, 3], tip: [2.9, 2, 5.9], rc: 3.2, tc: 1.2, th: .04, part: 2, up: [.85, -.5, 0] }); g.box(.75, .05, 6.5, .95, .4, 1, PART.NOZZLE); g.box(-.75, .05, 6.5, .95, .4, 1, PART.NOZZLE); } },
  halcyon: { name: 'X-77 Halcyon', role: 'Prototype', blurb: 'What Maddox built before he built Lodestar. It listens better.', cost: 14000, hp: 125, min: 60, max: 480, boost: 740, accel: 1.45, pitch: 1.36, roll: 4.1, yaw: .6, grip: 3.2, slots: 3, tvc: 1, stealth: .75, stats: [9, 9, 7, 9], len: 17,
    nozzles: [[-1, 0, 7, .52], [1, 0, 7, .52], [0, .32, 7.6, .4]], canopy: [[-6.4, .02, .02, .1, .36, 2], [-5, .34, .46, .2, .38, 2], [-3.6, .42, .62, .2, .42, 2], [-1.6, .26, .4, .2, .52, 2], [.6, .05, .08, .1, .62, 2]],
    make(g) { g.loft([[-10, .01, .01, .01, -.1, 2], [-8, .32, .24, .22, -.06, 1.8], [-5, .62, .48, .42, 0, 2], [-1.5, 1, .66, .5, 0, 2.4], [2.5, 1.35, .7, .5, .02, 2.8], [6.6, 1.35, .5, .42, .04, 3], [7.4, .5, .5, .3, .2, 2]], 0); intake(g, 1.3, -.05, -.9, .46, .4, 5.4, 3); g.wing({ root: [1, .06, -1.4], tip: [4.2, .02, 4], rc: 6.8, tc: 2.4, th: .035 }); g.wing({ root: [4.1, .02, 3.9], tip: [6.4, 1.1, 5.9], rc: 2.5, tc: .8, th: .04 }); g.wing({ root: [.6, .16, -6.2], tip: [2.7, .3, -4.2], rc: 1.9, tc: .6, th: .035 });
      g.wing({ root: [0, .55, 2.6], tip: [0, 2.7, 6.2], rc: 4, tc: 1.2, th: .05, part: 2, up: [1, 0, 0], mirror: false }); nozzle(g, 1, 0, 6.3, .54); nozzle(g, -1, 0, 6.3, .54); nozzle(g, 0, .32, 6.9, .4, 1); g.box(0, -.62, -1.5, .26, .3, 6, PART.DARK); for (const s of [1, -1]) g.box(s * 1.1, .52, 1, .08, .05, 4.5, PART.GLOW); } },
  // opposition
  drake: { name: 'Drake', hp: 55, min: 75, max: 360, boost: 480, accel: .9, pitch: .82, roll: 2.6, yaw: .3, grip: 2.4, skin: 'corp', len: 14, nozzles: [[0, 0, 6.9, .7]], canopy: [[-4.6, .02, .02, .1, .5, 2], [-3.6, .42, .6, .2, .48, 2], [-2.2, .4, .56, .2, .5, 2], [-.6, .08, .1, .1, .6, 2]], stab: { at: [.8, 0, 6.1], span: 1.9, sweep: 1.2, rc: 1.6, tc: .8 },
    make(g) { g.loft([[-7, .42, .42, .42, 0, 2], [-4, .66, .62, .66, 0, 2.1], [0, .82, .78, .78, 0, 2.2], [4, .82, .78, .72, 0, 2.1], [6.6, .7, .7, .68, 0, 2]], 0); g.loft([[-7.2, .34, .34, .34, 0, 2], [-6.98, .34, .34, .34, 0, 2]], PART.DARK, 0, 20, 1); g.loft([[-8, .01, .01, .01, 0, 2], [-7, .2, .2, .2, 0, 2]], PART.NOSE, 0, 14, 1); g.wing({ root: [.7, 0, -2.4], tip: [4.6, -.15, 2.2], rc: 4.6, tc: 1.6, th: .05 }); g.wing({ root: [0, .6, 3], tip: [0, 3.1, 5.6], rc: 3.2, tc: 1.3, th: .05, part: 2, up: [1, 0, 0], mirror: false }); nozzle(g, 0, 0, 6.2, .7); for (const s of [1, -1]) missile(g, s * 3, -.45, -.4); } },
  viper: { name: 'Sable Falcata', hp: 95, min: 65, max: 430, boost: 620, accel: 1.2, pitch: 1.12, roll: 3.6, yaw: .4, grip: 2.8, skin: 'sable', len: 16, nozzles: [[-.7, 0, 7.7, .6], [.7, 0, 7.7, .6]], canopy: [[-5.6, .02, .02, .1, .45, 2], [-4.4, .4, .5, .2, .45, 2], [-3.1, .44, .66, .2, .48, 2], [-1, .16, .2, .1, .6, 2]], stab: { at: [1.6, 0, 6.5], span: 2.1, sweep: 1.4, rc: 2, tc: .8 },
    make(g) { g.loft([[-9.4, .01, .01, .01, -.25, 2], [-7.4, .38, .32, .34, -.15, 2], [-5, .6, .54, .5, 0, 2.2], [-2, .9, .72, .5, .05, 2.4], [2, 1.3, .62, .44, .05, 3], [7, 1.3, .5, .46, 0, 3.4]], 0); intake(g, 1, -.45, -2, .42, .4, 5.4, 6); g.wing({ root: [1, .1, -1.8], tip: [5.6, .4, 3.8], rc: 5.8, tc: 1, th: .04, bend: -.4 }); g.wing({ root: [.6, .2, -5], tip: [2.2, .3, -3.2], rc: 1.9, tc: .6, th: .035 }); g.wing({ root: [1.5, .3, 3.8], tip: [2.3, 3, 6.2], rc: 2.9, tc: 1.1, th: .05, part: 2, up: [1, 0, 0] }); nozzle(g, .7, 0, 6.9, .6); nozzle(g, -.7, 0, 6.9, .6); for (const s of [1, -1]) { missile(g, s * 2.8, -.3, .4); missile(g, s * 4.1, -.2, 1.9); } } },
  wisp: { name: 'Lodestar Wisp', hp: 34, min: 60, max: 400, boost: 560, accel: 1.5, pitch: 1.35, roll: 4.6, yaw: .8, grip: 3.6, skin: 'drone', drone: 1, len: 8, nozzles: [[0, .02, 2.9, .36]],
    make(g) { g.loft([[-3.6, .02, .02, .02, 0, 1.6], [-2.4, .42, .26, .2, 0, 1.6], [0, .8, .46, .32, 0, 1.7], [2.4, .5, .36, .3, 0, 2]], 0); g.wing({ root: [.4, 0, -1.4], tip: [3.3, -.35, 2], rc: 3.6, tc: .8, th: .05 }); g.wing({ root: [.4, .2, 1], tip: [1.1, 1.3, 2.4], rc: 1.4, tc: .6, th: .05, part: 2, up: [1, 0, 0] }); nozzle(g, 0, .02, 2.2, .36, .8); g.box(0, .12, -2.95, .5, .07, .12, PART.GLOW); } },
  lodestar: { name: 'LODESTAR', hp: 620, min: 55, max: 480, boost: 720, accel: 1.6, pitch: 1.4, roll: 4.2, yaw: .8, grip: 3.4, skin: 'drone', drone: 1, len: 18, nozzles: [[-1.1, 0, 7.6, .6], [1.1, 0, 7.6, .6]],
    make(g) { g.loft([[-10, .01, .01, .01, 0, 1.6], [-7, .6, .3, .26, 0, 1.6], [-3, 1.1, .6, .44, 0, 1.6], [2, 1.7, .66, .5, 0, 1.8], [7, 1.6, .46, .42, 0, 2.6]], 0); g.wing({ root: [1, 0, 1.4], tip: [6.4, .3, -2.4], rc: 5, tc: 1.2, th: .04 }); g.wing({ root: [1, 0, 2.4], tip: [5.4, -.5, 6.4], rc: 4.4, tc: 1.2, th: .04 }); g.wing({ root: [1.3, .3, 3.6], tip: [2.6, 3, 6.4], rc: 3, tc: 1, th: .05, part: 2, up: [1, 0, 0] }); nozzle(g, 1.1, 0, 6.8, .62); nozzle(g, -1.1, 0, 6.8, .62); for (const s of [1, -1]) g.box(s * .7, .5, -2.5, .12, .08, 6, PART.GLOW); g.box(0, .24, -7.6, .7, .1, .3, PART.GLOW); } },
  heavy: { name: 'Ox Bomber', hp: 260, min: 60, max: 210, boost: 230, accel: .3, pitch: .16, roll: .5, yaw: .1, grip: 1.4, skin: 'corp', big: 1, len: 44, nozzles: [[-7, -1, 1, .9], [7, -1, 1, .9], [-12, -.6, 3, .9], [12, -.6, 3, .9]], canopy: [[-20.3, .1, .1, .1, 1.1, 2], [-19, 1.2, .8, .3, 1, 2.4], [-17.4, 1.3, .9, .3, 1.1, 2.4], [-15.8, .6, .4, .3, 1.7, 2]], stab: { at: [1, 1.2, 18], span: 7.5, sweep: 3.4, rc: 4, tc: 1.8 },
    make(g) { g.loft([[-22, .3, .3, .3, -.3, 2], [-20, 1.4, 1.3, 1.3, 0, 2.1], [-15, 2.1, 2.1, 2, 0, 2.3], [6, 2.2, 2.2, 2.1, 0, 2.4], [15, 1.3, 1.6, 1.1, .5, 2.2], [22, .3, .4, .3, 1.4, 2]], 0); g.wing({ root: [1.8, .8, -7], tip: [22, .2, 6.5], rc: 9, tc: 3, th: .1, bend: 1 }); g.wing({ root: [0, 1.8, 13], tip: [0, 8.4, 19], rc: 7, tc: 3, th: .07, part: 2, up: [1, 0, 0], mirror: false }); for (const s of [1, -1]) for (const [x, y, z] of [[7, -1, -5.5], [12, -.6, -3]]) { g.loft([[z, .9, .9, .9, y, 2], [z + 1.5, 1.1, 1.1, 1.1, y, 2], [z + 6, .8, .8, .8, y, 2]], 0, s * x, 16, 2); g.loft([[z - .05, .78, .78, .78, y, 2], [z + .05, .78, .78, .78, y, 2]], PART.DARK, s * x, 16, 1); } } },
  hauler: { name: 'C-9 Tern', hp: 420, min: 50, max: 170, boost: 185, accel: .3, pitch: .2, roll: .5, yaw: .1, grip: 1.6, skin: 'fleet', big: 1, len: 40, nozzles: [[-7, 2, 2, .8], [7, 2, 2, .8]], canopy: [[-17.6, .1, .1, .1, 1.3, 2], [-16.6, 1.3, .8, .3, 1.2, 2.4], [-15.2, 1.5, .8, .3, 1.5, 2.4], [-14, .6, .3, .3, 2.1, 2]], stab: { at: [.6, 7.6, 18], span: 6.4, sweep: 1.6, rc: 3, tc: 1.8 },
    make(g) { g.loft([[-19, .5, .5, .4, -.4, 2], [-17, 1.8, 1.7, 1.6, 0, 2.2], [-13, 2.5, 2.5, 2.1, 0, 2.6], [5, 2.5, 2.5, 2.1, 0, 2.6], [14, 1.4, 1.9, .3, .7, 2.3], [20, .4, .6, .2, 1.8, 2]], 0); g.wing({ root: [1.5, 2.4, -4], tip: [20, 2, -1], rc: 5.4, tc: 2.4, th: .12 }); g.wing({ root: [0, 2.2, 13], tip: [0, 8, 17], rc: 6, tc: 3.6, th: .08, part: 2, up: [1, 0, 0], mirror: false }); for (const s of [1, -1]) { g.loft([[-6.5, .8, .8, .8, 2, 2], [-5, 1.05, 1.05, 1.05, 2, 2], [1.5, .7, .7, .7, 2, 2]], 0, s * 7, 16, 2); g.loft([[-6.56, .7, .7, .7, 2, 2], [-6.4, .7, .7, .7, 2, 2]], PART.DARK, s * 7, 14, 1); } } },
  colossus: { name: 'COLOSSUS', hp: 2600, min: 40, max: 95, boost: 95, accel: .1, pitch: .05, roll: .1, yaw: .05, grip: 1, skin: 'corp', big: 1, len: 210, nozzles: [-88, -62, -36, 36, 62, 88].map(x => [x, 3, 42, 5]),
    make(g) { g.loft([[-105, 1, 1, 1, 0, 2.4], [-92, 14, 6, 5, 0, 2.6], [-55, 24, 12, 10, 0, 3], [20, 26, 13, 11, 0, 3.4], [70, 18, 9, 7, 2, 3], [98, 3, 2, 2, 4, 2]], 0, 0, 40, 4); g.wing({ root: [16, 0, -48], tip: [150, 6, 34], rc: 92, tc: 26, th: .11 }); g.wing({ root: [48, 5, 28], tip: [62, 44, 58], rc: 34, tc: 15, th: .07, part: 2, up: [1, 0, 0] }); for (const x of [-88, -62, -36, 36, 62, 88]) { g.loft([[-16, 6, 5, 5, 3, 4], [10, 7, 6, 6, 3, 3], [34, 5.4, 5.4, 5.4, 3, 2]], 0, x, 20, 3); g.loft([[-16.4, 5, 4, 4, 3, 4], [-16, 5, 4, 4, 3, 4]], PART.DARK, x, 16, 1); nozzle(g, x, 3, 32, 5.2, 10); }
      g.box(0, 14, -30, 16, 9, 34, PART.WINDOW, .8); g.box(0, 20, -26, 9, 6, 16, PART.STEEL, .7); g.box(0, -11, 30, 26, 5, 70, PART.DARK); for (const s of [1, -1]) { g.box(s * 13, 12.6, 25, .8, .6, 80, PART.GLOW); g.box(s * 100, 9, 10, 12, 4, 12, PART.STEEL, .7); g.box(s * 44, 8.8, -10, 10, 4, 10, PART.STEEL, .7); } g.cyl(0, 22, 32, -26, 1, .3, PART.STEEL); } }
};

const hullShip = (g, L, W, H, part) => { const rows = []; for (let k = 0; k <= 14; k++) { const t = k / 14, z = (t - .5) * L, b = Math.min(1, Math.pow(t * 3.2, .62)) * (t > .9 ? 1 - (t - .9) * 1.2 : 1); const fl = 1 + (1 - Math.min(1, t * 2.4)) * .5, rise = (1 - Math.min(1, t * 2.6)) * H * .35; rows.push([[W / 2 * b, H + rise, z - (1 - t) * 0], [W / 2 * b * .92 / fl, H * .3, z], [W / 2 * b * .7 / fl, -4, z], [-W / 2 * b * .7 / fl, -4, z], [-W / 2 * b * .92 / fl, H * .3, z], [-W / 2 * b, H + rise, z]]); } rows.forEach(r => r.reverse()); g.strip(rows, part, false, true); g.strip(rows.map(r => [r[0], r[5]]), PART.DECK, false); const e = rows[14]; g.fan(e, part, false); };
export const STRUCT = {
  destroyer() { const g = new Geo(); hullShip(g, 150, 19, 8, PART.STEEL); g.box(0, 14, -14, 15, 12, 30, PART.STEEL, .82); g.box(0, 23, -16, 10, 7, 14, PART.WINDOW, .85); g.box(0, 12.5, 24, 13, 9, 26, PART.STEEL, .85); g.box(0, 20, 6, 6, 9, 9, PART.DARK, .75); g.box(0, 19, 28, 5, 7, 8, PART.DARK, .75); g.cyl(0, 26, 44, -10, 1.6, .5, PART.STEEL, 8); g.box(0, 36, -10, 9, .7, .7, PART.STEEL); g.box(0, 40, -10, 6, .7, .7, PART.STEEL); g.box(0, 11, -46, 6, 4, 7, PART.STEEL, .7); g.tube(-59, -48, .35, .45, 0, 11.6, PART.NOZZLE, 8); g.dome(0, 27, -18, 2.4, PART.CONC); g.box(0, 10, 50, 7, 3, 7, PART.STEEL, .7); g.box(0, 8.6, -34, 8, 1.2, 9, PART.DARK); return g.build(); },
  carrier() { const g = new Geo(); hullShip(g, 320, 42, 15, PART.STEEL); g.box(0, 18.4, 2, 66, 3.2, 318, PART.DECK); g.box(-38, 18.4, 25, 18, 3.2, 170, PART.DECK, 1, .06); g.box(27, 27, 26, 10, 16, 34, PART.WINDOW, .9); g.box(27, 38, 22, 8, 7, 18, PART.WINDOW, .85); g.cyl(27, 41, 62, 24, 1.8, .5, PART.STEEL, 8); g.box(27, 50, 24, 10, .8, .8, PART.STEEL); g.box(27, 43, 14, 7, 4, 1.4, PART.STEEL); for (let i = 0; i < 14; i++) g.box(-4, 20.06, -140 + i * 21, .9, .06, 10, PART.CONC); for (const x of [-33, 32.4]) g.box(x, 20.06, 0, .5, .06, 300, PART.CONC); for (const z of [90, 102, 114, 126]) g.box(-8, 20.1, z, 40, .12, .2, PART.CONC); g.box(34, 17, -60, 10, 4, 18, PART.STEEL); return g.build(); },
  sam() { const g = new Geo(); g.box(0, 1.5, 0, 12, 3, 12, PART.CONC, .9); g.box(0, 4.4, 0, 4, 3, 7, PART.STEEL, .8); for (const x of [-1.6, 0, 1.6]) g.loft([[-6, .1, .1, .1, 9, 2], [-4.6, .5, .5, .5, 8.4, 2], [3, .5, .5, .5, 5.6, 2]], PART.ORD, x, 10, 1); return g.build(); },
  aaa() { const g = new Geo(); g.box(0, 1.4, 0, 9, 2.8, 9, PART.CONC, .9); g.box(0, 4, 0, 4, 3, 5, PART.STEEL, .75); for (const x of [-1, 1]) g.loft([[-6.4, .16, .16, .16, 7.4, 2], [0, .24, .24, .24, 4.4, 2]], PART.NOZZLE, x, 8, 1); return g.build(); },
  radar() { const g = new Geo(); g.box(0, 5, 0, 22, 10, 22, PART.WINDOW, .94); g.cyl(0, 10, 15, 0, 7, 7, PART.CONC, 20); g.dome(0, 15, 0, 13, PART.ORD, 24, 1.05); g.box(20, 3, 6, 12, 6, 18, PART.CONC); return g.build(); },
  tower() { const g = new Geo(); g.box(0, 3, 0, 16, 6, 16, PART.CONC, .8); for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) for (let k = 0; k < 6; k++) { const r0 = 5.5 - k * .85, r1 = 4.65 - k * .85, y = 6 + k * 13; g.strip([0, 1].map(e => { const r = e ? r1 : r0, Y = y + e * 13, cx = a * r, cz = b * r; return [[cx - .35, Y, cz - .35], [cx - .35, Y, cz + .35], [cx + .35, Y, cz + .35], [cx + .35, Y, cz - .35]]; }), PART.STEEL, true, true); } for (let k = 1; k < 7; k++) { const r = 5.9 - k * .85; g.box(0, 6 + k * 13, 0, r * 2, .8, r * 2, PART.STEEL); } g.cyl(0, 84, 112, 0, .5, .15, PART.STEEL, 6); g.dome(4, 66, 0, 3.2, PART.ORD); g.dome(-4, 48, 0, 3.6, PART.ORD); g.box(0, 112, 0, 1.4, 1.4, 1.4, PART.GLOW); return g.build(); },
  hangar() { const g = new Geo(); const rows = [-26, 26].map(z => Array.from({ length: 13 }, (_, i) => { const t = i / 12 * Math.PI; return [-Math.cos(t) * 20, Math.sin(t) * 13, z]; })); g.strip(rows, PART.STEEL, false); g.fan(rows[1], PART.CONC, true); g.fan(rows[0], PART.DARK, false); g.box(0, .3, -44, 34, .6, 40, PART.CONC); return g.build(); },
  depot() { const g = new Geo(); for (const [x, z] of [[-16, -12], [16, -12], [-16, 16], [16, 16]]) { g.cyl(x, 0, 14, z, 11, 11, PART.ORD, 24); g.dome(x, 14, z, 11, PART.ORD, 24, .18); } g.box(0, 2, 2, 5, 4, 46, PART.STEEL); g.box(0, 6, 36, 20, 12, 9, PART.WINDOW); return g.build(); },
  runway() { const g = new Geo(); g.box(0, .25, 0, 46, .7, 1500, PART.DECK); for (let i = 0; i < 24; i++) g.box(0, .63, -690 + i * 60, 1.2, .06, 30, PART.CONC); for (const s of [1, -1]) for (let i = 0; i < 5; i++) g.box(-14 + i * 7, .63, s * 715, 3, .06, 36, PART.CONC); g.box(90, .2, 0, 70, .6, 420, PART.CONC); g.box(140, 12, -120, 12, 24, 12, PART.CONC); g.box(140, 27, -120, 17, 6, 17, PART.WINDOW, 1.15); return g.build(); },
  city() { const g = new Geo(), r = rng(77); for (let i = 0; i < 120; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 620, x = Math.round(Math.cos(a) * d / 62) * 62 + (r() - .5) * 8, z = Math.round(Math.sin(a) * d / 62) * 62 + (r() - .5) * 8; const h = 18 + Math.pow(r(), 2.4) * 190 * (1 - d / 900), w = 24 + r() * 16, e = 24 + r() * 16; g.box(x, h / 2 - 3, z, w, h + 6, e, PART.WINDOW); if (h > 70) { g.box(x, h + 5, z, w * .6, 14, e * .6, PART.WINDOW); if (r() > .5) g.cyl(x, h + 12, h + 34, z, .8, .2, PART.STEEL, 5); } else g.box(x + 4, h + 1, z, 6, 3, 6, PART.STEEL); } return g.build(); },
  lighthouse() { const g = new Geo(); g.cyl(0, 0, 38, 0, 5.4, 3.4, PART.ORD, 18); g.cyl(0, 38, 39.5, 0, 5, 5, PART.STEEL, 18); g.cyl(0, 39.5, 45, 0, 2.6, 2.6, PART.GLOW, 12); g.dome(0, 45, 0, 3.4, PART.STEEL); g.box(16, 4, 5, 18, 8, 11, PART.CONC); g.box(34, 9, -8, 5, 18, 5, PART.STEEL, .5); g.dome(34, 18, -8, 5, PART.ORD); return g.build(); },
  turret() { const g = new Geo(); g.cyl(0, 0, 2.6, 0, 4, 3.6, PART.STEEL, 14); g.dome(0, 2.6, 0, 3.2, PART.STEEL, 14, .9); for (const x of [-1, 1]) g.loft([[-8, .3, .3, .3, 5.4, 2], [0, .42, .42, .42, 3.8, 2]], PART.NOZZLE, x, 8, 1); return g.build(); }
};
export const ringGate = () => new THREE.TorusGeometry(46, 1.6, 8, 48);

// Time-of-day presets, sky scattering LUT, cloud noise bakes and the CPU mirror of the scattering maths.
import * as THREE from '../vendor/three.module.min.js';
import { FSQ_VERT, NOISE } from './glsl.js';

export const TIMES = {
  dawn:   { el: 6,  az: 70,  haze: 1.6, exposure: .56, label: 'Dawn' },
  day:    { el: 42, az: 140, haze: .9,  exposure: .36, label: 'Midday' },
  gold:   { el: 11, az: 215, haze: 1.7, exposure: .46, label: 'Golden hour' },
  sunset: { el: 2.4,az: 262, haze: 2.4, exposure: .74, label: 'Sunset' },
  storm:  { el: 24, az: 190, haze: 4.2, exposure: .5, label: 'Overcast' },
  night:  { el: 34, az: 120, haze: 1.0, exposure: 3.4, label: 'Night', night: true }
};
export const WEATHERS = {
  clear:    { base: 2600, thick: 700,  cover: .30, dens: .8, label: 'Clear' },
  scattered:{ base: 1700, thick: 1500, cover: .47, dens: 1.0, label: 'Scattered' },
  towers:   { base: 1500, thick: 2900, cover: .52, dens: 1.1, label: 'Towering cumulus' },
  sea:      { base: 1100, thick: 1100, cover: .88, dens: 1.1, label: 'Sea of cloud' },
  overcast: { base: 1500, thick: 1300, cover: .84, dens: .9, label: 'Overcast' }
};

export function fsq(renderer, mat, target, layer = 0) {
  if (!fsq.scene) {
    fsq.scene = new THREE.Scene(); fsq.cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    fsq.mesh = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)); fsq.mesh.frustumCulled = false; fsq.scene.add(fsq.mesh);
    fsq.scene.matrixWorldAutoUpdate = false;
  }
  fsq.mesh.material = mat; renderer.setRenderTarget(target, layer); renderer.render(fsq.scene, fsq.cam);
}
export const pass = (fragmentShader, uniforms, extra = {}) => new THREE.ShaderMaterial({
  glslVersion: THREE.GLSL3, vertexShader: FSQ_VERT, fragmentShader, uniforms, depthTest: false, depthWrite: false, ...extra
});

const RG = 6360e3, RA = 6460e3, BR = [5.8e-6, 13.5e-6, 33.1e-6], BM = 4e-6, BO = [.65e-6, 1.88e-6, .085e-6];

const SKY_FRAG = /* glsl */`
in vec2 vUv; out vec4 o; uniform float uSunEl, uAlt, uHaze, uSunE;
const float RG=6360e3, RA=6460e3; const vec3 BR=vec3(5.8,13.5,33.1)*1e-6, BO=vec3(.65,1.88,.085)*1e-6;
float sph(vec3 ro, vec3 rd, float r){ float b=dot(ro,rd), c=dot(ro,ro)-r*r, d=b*b-c; if(d<0.) return -1.; d=sqrt(d); return (-b-d>0.)?-b-d:-b+d; }
vec3 dens(float h){ h=max(h,0.); return vec3(exp(-h/8000.), exp(-h/1200.), max(0.,1.-abs(h-25000.)/15000.)); }
vec3 ext(vec3 od){ return BR*od.x + 4.4e-6*uHaze*od.y + BO*od.z; }
vec3 toSun(vec3 p, vec3 s){
  float t=sph(p,s,RA)/6.; vec3 od=vec3(0.);
  for(int i=0;i<6;i++) od+=dens(length(p+s*t*(float(i)+.5))-RG)*t;
  float b=dot(p,s), dmin=sqrt(max(dot(p,p)-b*b,0.))-RG;
  float shadow=b<0.?smoothstep(-12000.,4000.,dmin):1.;
  return exp(-ext(od))*shadow;
}
void main(){
  float az=(vUv.x-.5/160.)*(160./159.)*3.14159265, k=(vUv.y-.5)*2.*(96./95.);
  float el=sign(k)*k*k*1.5707963;
  vec3 d=vec3(cos(el)*cos(az), sin(el), cos(el)*sin(az)), s=vec3(cos(uSunEl), sin(uSunEl), 0.);
  vec3 ro=vec3(0.,RG+max(uAlt,30.),0.);
  float tg=-1.; { float b=dot(ro,d), c=dot(ro,ro)-RG*RG, q=b*b-c; if(q>0.&&b<0.) tg=-b-sqrt(q); }
  float tm=tg>0.?tg:sph(ro,d,RA);
  float mu=dot(d,s), pr=3./(16.*3.14159265)*(1.+mu*mu), g=.78;
  float pm=3./(8.*3.14159265)*((1.-g*g)*(1.+mu*mu))/((2.+g*g)*pow(1.+g*g-2.*g*mu,1.5));
  vec3 L=vec3(0.), od=vec3(0.); float prev=0.;
  for(int i=0;i<28;i++){
    float u=(float(i)+1.)/28.; float t=tm*u*u; float dt=t-prev; vec3 p=ro+d*(prev+dt*.5); prev=t;
    vec3 r=dens(length(p)-RG); od+=r*dt;
    vec3 T=exp(-ext(od)), ts=toSun(p,s);
    vec3 sR=BR*r.x, sM=vec3(4e-6*uHaze)*r.y;
    L+=T*dt*(ts*(sR*pr+sM*pm) + (sR+sM)*(ts*.045+vec3(.010,.013,.02)*smoothstep(-.15,.3,s.y)));
  }
  o=vec4(L*uSunE,1.);
}`;

const NOISE3D_FRAG = /* glsl */`
in vec2 vUv; out vec4 o; uniform float uZ; ${NOISE}
vec3 h3(vec3 p,float per){ return hash33(mod(p,per)+vec3(per*1.7)); }
float worley(vec3 p,float per){ p*=per; vec3 i=floor(p),f=fract(p); float m=1.;
  for(int x=-1;x<2;x++)for(int y=-1;y<2;y++)for(int z=-1;z<2;z++){ vec3 g=vec3(x,y,z); vec3 r=g+h3(i+g,per)-f; m=min(m,dot(r,r)); } return 1.-min(sqrt(m),1.); }
float perlin(vec3 p,float per){ p*=per; vec3 i=floor(p),f=fract(p),u=f*f*f*(f*(f*6.-15.)+10.); float r=0.;
  for(int x=0;x<2;x++)for(int y=0;y<2;y++)for(int z=0;z<2;z++){ vec3 g=vec3(x,y,z); vec3 gr=h3(i+g,per)*2.-1.;
    vec3 w=mix(1.-u,u,g); r+=dot(gr,f-g)*w.x*w.y*w.z; } return r; }
void main(){ vec3 p=vec3(vUv,uZ);
  float pf=0.,a=1.,s=0.; for(int i=0;i<4;i++){ float f=4.*exp2(float(i)); pf+=perlin(p,f)*a; s+=a; a*=.55; }
  pf=clamp(pf/s*1.3+.5,0.,1.);
  float w1=worley(p,4.)*.6+worley(p,8.)*.28+worley(p,16.)*.12;
  float w2=worley(p,8.)*.6+worley(p,16.)*.28+worley(p,28.)*.12;
  float pw=clamp((pf-(1.-w1))/(w1+1e-3)*.75+.42*w1+.1,0.,1.);
  o=vec4(pw,w1,w2,pf); }`;

const WEATHER_FRAG = /* glsl */`
in vec2 vUv; out vec4 o; ${NOISE}
float pn(vec2 p,float per){ p*=per; vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  #define H(v) hash12(mod(v,per)+per*3.1)
  return mix(mix(H(i),H(i+vec2(1,0)),f.x),mix(H(i+vec2(0,1)),H(i+vec2(1,1)),f.x),f.y); }
void main(){ float a=0.,b=0.,k=.5; for(int i=0;i<5;i++){ float f=5.*exp2(float(i)); a+=pn(vUv,f)*k; b+=pn(vUv+.37,f*2.)*k; k*=.5; }
  a=smoothstep(.22,.78,a); b=smoothstep(.2,.8,b); o=vec4(a,b,0.,1.); }`;

export class Environment {
  constructor(renderer) {
    this.r = renderer;
    this.skyRT = new THREE.WebGLRenderTarget(160, 96, { type: THREE.HalfFloatType, depthBuffer: false });
    this.sunDir = new THREE.Vector3(0, 1, 0); this.sunColor = new THREE.Color(); this.ambient = new THREE.Color(); this.ground = new THREE.Color();
    this.wind = new THREE.Vector2(); this.cloud = new THREE.Vector4();
    this.u = { // uniforms shared by reference across every world material
      tSky: { value: this.skyRT.texture }, uSunDir: { value: this.sunDir }, uSunCol: { value: this.sunColor }, uAmb: { value: this.ambient },
      uHaze: { value: 1 }, tNoise: { value: null }, tWeather: { value: null }, uCloud: { value: this.cloud }, uWind: { value: this.wind },
      uTime: { value: 0 }, uNight: { value: 0 }
    };
    this.skyMat = pass(SKY_FRAG, { uSunEl: { value: 1 }, uAlt: { value: 1000 }, uHaze: this.u.uHaze, uSunE: { value: 20 } });
    this.bakeNoise(); this.lastAlt = -1e9;
  }
  bakeNoise() {
    const N = 64, rt = new THREE.WebGL3DRenderTarget(N, N, N, { depthBuffer: false });
    Object.assign(rt.texture, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, wrapR: THREE.RepeatWrapping });
    const m = pass(NOISE3D_FRAG, { uZ: { value: 0 } });
    for (let i = 0; i < N; i++) { m.uniforms.uZ.value = (i + .5) / N; fsq(this.r, m, rt, i); }
    m.dispose(); this.u.tNoise.value = rt.texture;
    const w = new THREE.WebGLRenderTarget(512, 512, { depthBuffer: false, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping });
    const wm = pass(WEATHER_FRAG, {}); fsq(this.r, wm, w); wm.dispose(); this.u.tWeather.value = w.texture;
    this.r.setRenderTarget(null);
  }
  set(time, weather) {
    const t = this.t = TIMES[time] || TIMES.day, w = WEATHERS[weather] || WEATHERS.scattered;
    const el = t.el * Math.PI / 180, az = t.az * Math.PI / 180;
    this.sunDir.set(Math.cos(el) * Math.sin(az), Math.sin(el), Math.cos(el) * Math.cos(az));
    this.cloud.set(w.base, w.thick, w.cover, w.dens);
    this.night = !!t.night; this.u.uNight.value = this.night ? 1 : 0; this.exposure = t.exposure; this.u.uHaze.value = t.haze;
    const E = this.E = this.night ? .55 : 20;
    this.skyMat.uniforms.uSunEl.value = el; this.skyMat.uniforms.uSunE.value = E;
    const T = this.trans(el, t.haze), tint = this.night ? [.62, .78, 1.15] : [1, 1, 1];
    this.sunColor.setRGB(T[0] * E * tint[0], T[1] * E * tint[1], T[2] * E * tint[2]);
    // Hemispheric irradiance estimate: scattered blue plus what the sun loses to haze.
    const k = E * (.05 + .10 * Math.sin(el));
    this.ambient.setRGB(k * (.62 + .5 * (1 - T[2]) * T[0]), k * (.86 + .15 * T[1]), k * 1.28);
    if (time === 'storm') { this.sunColor.multiplyScalar(.5); this.ambient.setRGB(k * .95, k * 1.05, k * 1.2); }
    this.ambient.multiplyScalar(Math.PI * .8);
    this.lastAlt = -1e9;
  }
  trans(el, haze) {
    const od = [0, 0, 0], N = 40, sy = Math.sin(el), cx = Math.cos(el), y0 = RG + 800;
    const b = y0 * sy, tm = -b + Math.sqrt(b * b - y0 * y0 + RA * RA);
    let prev = 0; for (let i = 0; i < N; i++) { const u = (i + 1) / N, t = tm * u * u, dt = t - prev, m = prev + dt / 2; prev = t;
      const h = Math.hypot(cx * m, y0 + sy * m) - RG; od[0] += Math.exp(-h / 8000) * dt; od[1] += Math.exp(-h / 1200) * dt; od[2] += Math.max(0, 1 - Math.abs(h - 25000) / 15000) * dt; }
    return BR.map((br, i) => Math.exp(-(br * od[0] + BM * 1.1 * haze * od[1] + BO[i] * od[2])));
  }
  update(dt, alt) {
    this.u.uTime.value += dt; this.wind.x += dt * 14; this.wind.y += dt * 6;
    if (Math.abs(alt - this.lastAlt) > 60) { this.lastAlt = alt; this.skyMat.uniforms.uAlt.value = alt; fsq(this.r, this.skyMat, this.skyRT); this.r.setRenderTarget(null); }
  }
}

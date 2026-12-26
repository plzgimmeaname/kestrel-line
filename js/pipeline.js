// Frame graph: scene (HDR + depth) -> half-res volumetric clouds (temporal) -> half-res soft particles
// -> composite (aerial perspective) -> motion blur -> bloom -> tonemap -> FXAA/upscale. Resolution is governed at runtime.
import * as THREE from '../vendor/three.module.min.js';
import { NOISE, SKY_LOOKUP, AERIAL, DEPTH, CLOUD_DENSITY } from './glsl.js';
import { fsq, pass } from './env.js';

export const QUALITY = {
  low:      { label: 'Low',      maxScale: .85, minScale: .55, dpr: 1,    cloudDiv: 3.5, steps: 22, light: 3, particles: 6000,  trees: 3000,  mb: 5, shadow: 512,  bloom: 4 },
  balanced: { label: 'Balanced', maxScale: 1.0, minScale: .68, dpr: 1.5,  cloudDiv: 3.6, steps: 32, light: 4, particles: 10000, trees: 7000,  mb: 7, shadow: 1024, bloom: 5 },
  high:     { label: 'High',     maxScale: 1.0, minScale: .70, dpr: 2,    cloudDiv: 3.6, steps: 42, light: 4, particles: 16000, trees: 12000, mb: 9, shadow: 1024, bloom: 5 },
  ultra:    { label: 'Ultra',    maxScale: 1.0, minScale: .75, dpr: 2,    cloudDiv: 2.8, steps: 60, light: 5, particles: 24000, trees: 18000, mb: 12, shadow: 2048, bloom: 6 }
};

const CLOUD_FRAG = /* glsl */`
layout(location=0) out vec4 o; layout(location=1) out vec4 oD; in vec2 vUv;
uniform sampler2D tScene; uniform float uFrame; uniform vec3 uSunCol, uAmb, uCam; uniform vec2 uRes;
uniform sampler2D tHist, tHistD; uniform mat4 uPrevVP; uniform float uReset, uNight;
${NOISE}${SKY_LOOKUP}${DEPTH}${CLOUD_DENSITY}
float rm(float v,float a,float b){ return clamp((v-a)/(b-a),0.,1.); }
float density(vec3 p, bool fine){
  float h=(p.y-uCloud.x)/uCloud.y; if(h<=0.||h>=1.) return 0.;
  float w=weatherAt(p.xz); if(w<=0.) return 0.;
  float top=mix(.25,1.,smoothstep(.05,.75,w));
  float prof=smoothstep(0.,.10,h)*(1.-smoothstep(top*.45,top,h));
  vec3 q=vec3(p.xz+uWind,p.y).xzy/5200.;
  vec4 n=textureLod(tNoise,q,0.);
  float cov=clamp(w*1.05,0.,1.)*prof;
  float d=rm(n.r*.72+n.a*.28, 1.-cov, 1.);
  if(d<=0.) return 0.;
  if(fine){ vec4 e=textureLod(tNoise,q*6.7+vec3(0.,uWind.x*.00002,0.),0.); float er=mix(e.g,1.-e.b,clamp(h*3.,0.,1.)); d=rm(d, er*.34*(1.-d*.6), 1.); }
  return d*uCloud.w;
}
float hg(float m,float g){ return (1.-g*g)/(12.566*pow(1.+g*g-2.*g*m,1.5)); }
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  vec3 vr=viewRay(vUv), rd=normalize((uCamWorld*vec4(vr,0.)).xyz), ro=uCam;
  float raw=texture(tDepth,vUv).r, mask=texture(tScene,vUv).a;
  float maxT=(isSky(raw)||mask<.8)?60000.:-viewZ(raw)*length(vr);
  float t0=(uCloud.x-ro.y)/rd.y, t1=(uCloud.x+uCloud.y-ro.y)/rd.y;
  if(t0>t1){ float s=t0; t0=t1; t1=s; }
  if(abs(rd.y)<1e-4){ bool ins=ro.y>uCloud.x&&ro.y<uCloud.x+uCloud.y; t0=ins?0.:1e9; t1=ins?60000.:0.; }
  t0=max(t0,0.); t1=min(min(t1,maxT),60000.);
  vec4 res=vec4(0.,0.,0.,1.); float wd=0.,wz=0.;
  if(t1>t0 && uCloud.z>.02){
    float jit=fract(ign(gl_FragCoord.xy)+uFrame*.61803399);
    float mu=dot(rd,uSunDir); float ph=mix(hg(mu,.62),hg(mu,-.22),.42)+.22*hg(mu,.93);
    float span=t1-t0, pw=mix(1.,2.1,smoothstep(3000.,30000.,span)), prev=0.;
    vec3 ambTop=uAmb*.32, ambBot=uAmb*.13; const float SIG=.0125;
    for(int i=0;i<STEPS;i++){
      float a=pow((float(i)+1.)/float(STEPS),pw)*span, dt=a-prev, t=t0+prev+dt*jit; prev=a;
      vec3 p=ro+rd*t; float d=density(p,t<16000.);
      if(d>.004){
        float od=0., st=uCloud.y*.045, lt=st*.5;
        for(int j=0;j<LSTEPS;j++){ od+=density(p+uSunDir*lt,j<2)*st; st*=1.9; lt+=st*.8; }
        od*=SIG; float h=(p.y-uCloud.x)/uCloud.y;
        // multi-octave scattering approximation
        float sun=exp(-od)*ph + .38*exp(-od*.32)*mix(ph,.0796,.6) + .16*exp(-od*.09)*.0796;
        float powder=mix(1.,1.-exp(-d*5.5),.55*(.5-.5*mu));
        vec3 L=uSunCol*sun*powder*1.9+mix(ambBot,ambTop,h);
        float Tr=exp(-d*SIG*dt);
        res.rgb+=res.a*L*(1.-Tr); float w=res.a*(1.-Tr); wd+=w; wz+=w*t; res.a*=Tr;
        if(res.a<.015){ res.a=0.; break; }
      }
    }
  }
  float depth=wd>1e-3?wz/wd:min(maxT,60000.);
  // temporal reprojection using the mean cloud depth
  vec4 c=uPrevVP*vec4(ro+rd*depth,1.); vec2 pu=c.xy/c.w*.5+.5;
  float keep=(uReset>.5||c.w<=0.||any(lessThan(pu,vec2(0.)))||any(greaterThan(pu,vec2(1.))))?0.:.91;
  if(keep>0.){
    vec4 h=texture(tHist,pu); float hd=texture(tHistD,pu).r;
    float diff=abs(h.a-res.a); keep*=1.-smoothstep(.7,1.,diff); 
    if(!isSky(raw)&&mask>.8&&hd>maxT*1.3) keep*=.4;
    res=mix(res,h,keep); depth=mix(depth,hd,keep*.8);
  }
  o=res; oD=vec4(depth,0.,0.,1.);
}`;

const COMP_FRAG = /* glsl */`
out vec4 o; in vec2 vUv; uniform sampler2D tScene,tCloud,tCloudD,tPart; uniform vec3 uCam,uSunCol; uniform float uNight,uTime;
${NOISE}${SKY_LOOKUP}${AERIAL}${DEPTH}
vec3 stars(vec3 d){ vec3 q=d*190.; vec3 i=floor(q); vec3 h=hash33(i+7.); float s=step(.985,h.x); vec3 c=fract(q)-.5-(h.yzx-.5)*.6;
  return mix(vec3(1.,.85,.7),vec3(.7,.85,1.),h.y)*s*smoothstep(.16,.0,length(c))*h.z*.35; }
void main(){
  vec4 sc=texture(tScene,vUv); float raw=texture(tDepth,vUv).r;
  vec3 vr=viewRay(vUv), rd=normalize((uCamWorld*vec4(vr,0.)).xyz); vec3 col; float dist;
  if(isSky(raw)){
    dist=1e9; col=skyColor(rd); float mu=dot(rd,uSunDir);
    if(uNight>.5){ col+=stars(rd)*smoothstep(-.02,.2,rd.y); float disc=smoothstep(.99985,.99991,mu); float cr=.7+.3*vnoise(rd.xy*420.); col=mix(col,vec3(1.5,1.6,1.8)*cr,disc); col+=vec3(.05,.06,.08)*pow(max(mu,0.),500.); }
    else { col+=uSunCol*(smoothstep(.99990,.99996,mu)*55.); col+=uSunCol*.05*pow(max(mu,0.),900.); }
  } else { dist=-viewZ(raw)*length(vr); col=applyAerial(sc.rgb,uCam,rd,dist); }
  vec4 cl=texture(tCloud,vUv); float cd=texture(tCloudD,vUv).r;
  float vis=dist>1e8?1.:smoothstep(cd*.75,cd*1.05,dist);
  float a=(1.-cl.a);
  if(a>.001){ vec3 T=aerialT(uCam,rd,cd); vec3 cc=cl.rgb*T+skyColor(normalize(vec3(rd.x,max(rd.y,.004),rd.z)))*(1.-T)*a; col=mix(col,col*cl.a+cc,vis); }
  vec4 p=texture(tPart,vUv); col=col*(1.-p.a)+p.rgb;
  o=vec4(min(col,vec3(400.)),sc.a);
}`;

const MB_FRAG = /* glsl */`
out vec4 o; in vec2 vUv; uniform sampler2D tCol; uniform mat4 uPrevVP; uniform vec3 uCam; uniform float uAmt,uFrame; ${DEPTH}
float ign(vec2 p){ return fract(52.9829189*fract(dot(p,vec2(.06711056,.00583715)))); }
void main(){
  vec4 c=texture(tCol,vUv); float raw=texture(tDepth,vUv).r; vec3 vr=viewRay(vUv); vec3 w=(uCamWorld*vec4(vr,0.)).xyz;
  float z=isSky(raw)?60000.:-viewZ(raw); vec4 pc=uPrevVP*vec4(uCam+w*z,1.); vec2 v=(vUv-(pc.xy/pc.w*.5+.5))*uAmt*c.a;
  float l=length(v); if(pc.w<=0.||l<.0006){ o=c; return; }
  v*=min(1.,.045/l); vec3 s=c.rgb; float n=1., j=ign(gl_FragCoord.xy+uFrame*5.588)-.5;
  for(int i=0;i<MBS;i++){ float t=(float(i)+.5+j)/float(MBS)-.5; vec4 q=texture(tCol,vUv+v*t); float k=step(.4,q.a); s+=min(q.rgb,vec3(30.))*k; n+=k; }
  o=vec4(s/n,c.a);
}`;
const DOWN_FRAG = /* glsl */`
out vec4 o; in vec2 vUv; uniform sampler2D tCol; uniform vec2 uPx; uniform float uTh;
void main(){ vec3 a=texture(tCol,vUv).rgb*4.; a+=texture(tCol,vUv+uPx*vec2(-1,-1)).rgb+texture(tCol,vUv+uPx*vec2(1,-1)).rgb+texture(tCol,vUv+uPx*vec2(-1,1)).rgb+texture(tCol,vUv+uPx).rgb; a/=8.;
  if(uTh>0.){ a=min(a,vec3(60.)); float l=max(a.r,max(a.g,a.b)); a*=smoothstep(uTh*.6,uTh*2.2,l); } o=vec4(a,1.); }`;
const UP_FRAG = /* glsl */`
out vec4 o; in vec2 vUv; uniform sampler2D tCol; uniform vec2 uPx;
void main(){ vec3 a=texture(tCol,vUv).rgb*4.; vec2 d=uPx; a+=2.*(texture(tCol,vUv+vec2(d.x,0)).rgb+texture(tCol,vUv-vec2(d.x,0)).rgb+texture(tCol,vUv+vec2(0,d.y)).rgb+texture(tCol,vUv-vec2(0,d.y)).rgb);
  a+=texture(tCol,vUv+d).rgb+texture(tCol,vUv-d).rgb+texture(tCol,vUv+vec2(d.x,-d.y)).rgb+texture(tCol,vUv+vec2(-d.x,d.y)).rgb; o=vec4(a/16.*.86,1.); }`;
const TONE_FRAG = /* glsl */`
out vec4 o; in vec2 vUv; uniform sampler2D tCol,tBloom; uniform float uExp,uGrey,uHurt,uTime,uFade; uniform vec2 uSunUv; uniform float uSunVis; uniform vec3 uSunCol; uniform float uAspect;
vec3 aces(vec3 v){ v=mat3(.59719,.07600,.02840,.35458,.90834,.13383,.04823,.01566,.83777)*v; v=(v*(v+.0245786)-.000090537)/(v*(.983729*v+.4329510)+.238081);
  return clamp(mat3(1.60475,-.10208,-.00327,-.53108,1.10813,-.07276,-.07367,-.00605,1.07602)*v,0.,1.); }
void main(){
  vec3 c=texture(tCol,vUv).rgb+texture(tBloom,vUv).rgb*.10;
  if(uSunVis>0.){ vec2 q=(vUv-uSunUv)*vec2(uAspect,1.); vec3 sc=uSunCol*.05*uSunVis; float r=length(q); c+=sc*exp(-r*6.)*.5;
    c+=sc*vec3(1.,.55,.3)*exp(-abs(q.y)*90.)*exp(-abs(q.x)*2.8)*.35;
    vec2 ax=(vec2(.5)-uSunUv); for(int i=1;i<5;i++){ float k=float(i)*.52; vec2 g=(vUv-(uSunUv+ax*k))*vec2(uAspect,1.); float R=.02+.022*float(i); c+=sc*mix(vec3(.3,.7,1.),vec3(1.,.5,.25),fract(k*1.7))*smoothstep(R,R*.86,length(g))*.05; } }
  c=aces(c*uExp*1.25); 
  c=pow(c,vec3(1./2.2));
  float l=dot(c,vec3(.3,.59,.11)); c=mix(vec3(l),c,1.08); c=mix(c,vec3(l),uGrey);
  vec2 v=vUv-.5; float d=dot(v,v); c*=max(0.,1.-d*(.55+uGrey*1.9)); c=mix(c,vec3(.75,.06,.03)*(.4+l),clamp(uHurt*d*2.6,0.,.85));
  c+=(fract(sin(dot(gl_FragCoord.xy+uTime,vec2(12.9898,78.233)))*43758.5453)-.5)*.006;
  o=vec4(c*uFade,dot(c,vec3(.299,.587,.114)));
}`;
const FXAA_FRAG = /* glsl */`
out vec4 o; in vec2 vUv; uniform sampler2D tCol; uniform vec2 uPx; uniform float uSharp;
void main(){
  vec3 m=texture(tCol,vUv).rgb; vec3 L=vec3(.299,.587,.114);
  vec3 a=texture(tCol,vUv+vec2(-1,-1)*uPx).rgb,b=texture(tCol,vUv+vec2(1,-1)*uPx).rgb,c=texture(tCol,vUv+vec2(-1,1)*uPx).rgb,d=texture(tCol,vUv+uPx).rgb;
  float lm=dot(m,L),la=dot(a,L),lb=dot(b,L),lc=dot(c,L),ld=dot(d,L); float mn=min(lm,min(min(la,lb),min(lc,ld))),mx=max(lm,max(max(la,lb),max(lc,ld)));
  if(mx-mn>max(.045,mx*.14)){
    vec2 dir=vec2(-((la+lb)-(lc+ld)),((la+lc)-(lb+ld))); float r=max((la+lb+lc+ld)*.03125,.0078125); dir=clamp(dir/(min(abs(dir.x),abs(dir.y))+r),-8.,8.)*uPx;
    vec3 A=.5*(texture(tCol,vUv+dir*(1./3.-.5)).rgb+texture(tCol,vUv+dir*(2./3.-.5)).rgb), B=A*.5+.25*(texture(tCol,vUv-dir*.5).rgb+texture(tCol,vUv+dir*.5).rgb);
    float lB=dot(B,L); m=(lB<mn||lB>mx)?A:B;
  }
  // contrast-adaptive sharpening on every pixel, strongest where local contrast is low
  vec3 av=(a+b+c+d)*.25; float amt=uSharp*(1.-smoothstep(.15,.6,mx-mn)*.6); m=clamp(m+(m-av)*amt,vec3(mn)*.0,vec3(1.));
  o=vec4(m,1.);
}`;

export class Pipeline {
  constructor(renderer, env, scene, camera) {
    this.r = renderer; this.env = env; this.scene = scene; this.camera = camera; this.reversed = renderer.capabilities.reversedDepthBuffer;
    this.particleScene = new THREE.Scene(); this.particleScene.matrixWorldAutoUpdate = true;
    this.scale = .9; this.frame = 0; this.prevVP = new THREE.Matrix4(); this.vp = new THREE.Matrix4(); this.reset = true;
    this.blur = 1; this.grey = 0; this.hurt = 0; this.fade = 1; this.targetFps = 60; this.w = 1; this.h = 1;
    this.cam = { tDepth: { value: null }, uProj: { value: camera.projectionMatrix }, uProjInv: { value: camera.projectionMatrixInverse }, uCamWorld: { value: camera.matrixWorld }, uCam: { value: camera.position } };
    this.initTimer();
  }
  setQuality(key) {
    const q = this.q = QUALITY[key]; const R = { REVERSED: this.reversed ? 1 : 0 }, e = this.env.u, c = this.cam;
    for (const m of Object.values(this.m || {})) m.dispose();
    const prev = { value: this.prevVP };
    this.m = {
      cloud: pass(CLOUD_FRAG, { ...e, ...c, tScene: { value: null }, uFrame: { value: 0 }, uRes: { value: new THREE.Vector2() }, tHist: { value: null }, tHistD: { value: null }, uPrevVP: prev, uReset: { value: 1 } }, { defines: { ...R, STEPS: q.steps, LSTEPS: q.light } }),
      comp: pass(COMP_FRAG, { ...e, ...c, tScene: { value: null }, tCloud: { value: null }, tCloudD: { value: null }, tPart: { value: null } }, { defines: R }),
      mb: pass(MB_FRAG, { ...c, tCol: { value: null }, uPrevVP: prev, uAmt: { value: 1 }, uFrame: { value: 0 } }, { defines: { ...R, MBS: q.mb } }),
      down: pass(DOWN_FRAG, { tCol: { value: null }, uPx: { value: new THREE.Vector2() }, uTh: { value: 0 } }),
      up: pass(UP_FRAG, { tCol: { value: null }, uPx: { value: new THREE.Vector2() } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true }),
      tone: pass(TONE_FRAG, { tCol: { value: null }, tBloom: { value: null }, uExp: { value: 1 }, uGrey: { value: 0 }, uHurt: { value: 0 }, uTime: e.uTime, uFade: { value: 1 }, uSunUv: { value: new THREE.Vector2() }, uSunVis: { value: 0 }, uSunCol: e.uSunCol, uAspect: { value: 1 } }),
      fxaa: pass(FXAA_FRAG, { tCol: { value: null }, uPx: { value: new THREE.Vector2() }, uSharp: { value: .7 } })
    };
    this.scale = Math.min(this.scale, q.maxScale); this.resize();
  }
  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, this.q.dpr);
    // Never exceed ~4.5 MP output however large the monitor is.
    let W = innerWidth * dpr, H = innerHeight * dpr; const cap = Math.sqrt(Math.min(1, 4.5e6 / (W * H))); W *= cap; H *= cap;
    this.r.setPixelRatio(1); this.r.setSize(Math.round(W), Math.round(H), false);
    this.outW = Math.round(W); this.outH = Math.round(H); this.camera.aspect = innerWidth / innerHeight; this.camera.updateProjectionMatrix(); this.alloc();
  }
  alloc() {
    const w = this.w = Math.max(320, Math.round(this.outW * this.scale)), h = this.h = Math.max(180, Math.round(this.outH * this.scale));
    const half = THREE.HalfFloatType, opt = { type: half, depthBuffer: false };
    for (const t of Object.values(this.t || {})) Array.isArray(t) ? t.forEach(x => x.dispose()) : t.dispose();
    const dt = new THREE.DepthTexture(w, h, THREE.FloatType); dt.minFilter = dt.magFilter = THREE.NearestFilter;
    const cw = Math.round(w / this.q.cloudDiv), ch = Math.round(h / this.q.cloudDiv);
    const cl = () => new THREE.WebGLRenderTarget(cw, ch, { ...opt, count: 2 });
    const bloom = []; let bw = w >> 1, bh = h >> 1; for (let i = 0; i < this.q.bloom && bw > 4 && bh > 4; i++) { bloom.push(new THREE.WebGLRenderTarget(bw, bh, opt)); bw >>= 1; bh >>= 1; }
    this.t = { scene: new THREE.WebGLRenderTarget(w, h, { type: half, depthTexture: dt, depthBuffer: true }), clouds: [cl(), cl()], part: new THREE.WebGLRenderTarget(Math.round(Math.min(w, Math.max(w * .5, this.outW * .45))), Math.round(Math.min(h, Math.max(h * .5, this.outH * .45))), opt), a: new THREE.WebGLRenderTarget(w, h, opt), b: new THREE.WebGLRenderTarget(w, h, opt), ldr: new THREE.WebGLRenderTarget(w, h, { depthBuffer: false }), bloom };
    this.reset = true;
  }
  initTimer() { const gl = this.gl = this.r.getContext(); this.ext = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.queries = []; this.gpuMs = 0; this.frameMs = 16; this.gov = { t: 0, bad: 0, good: 0, hold: 0 }; }
  beginTimer() { if (this.ext && !this.activeQ && this.queries.length < 4 && this.frame % 4 === 0) { this.activeQ = this.gl.createQuery(); this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.activeQ); } }
  endTimer() {
    const gl = this.gl; if (this.activeQ) { gl.endQuery(this.ext.TIME_ELAPSED_EXT); this.queries.push(this.activeQ); this.activeQ = null; }
    if (this.queries.length && gl.getQueryParameter(this.queries[0], gl.QUERY_RESULT_AVAILABLE)) { const q = this.queries.shift(); if (!gl.getParameter(this.ext.GPU_DISJOINT_EXT)) { const ms = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; if (ms < 200) this.gpuMs = this.gpuMs ? this.gpuMs * .85 + ms * .15 : ms; } gl.deleteQuery(q); }
  }
  govern(dtMs) {
    // Hold the GPU near 70% of the frame budget by trading resolution, so the machine stays cool.
    this.frameMs = this.frameMs * .94 + Math.min(dtMs, 100) * .06; const g = this.gov, budget = 1000 / this.targetFps; if ((g.t += dtMs) < 700) return; g.t = 0;
    const useGpu = this.gpuMs > 0; const over = useGpu ? this.gpuMs > budget * .82 || (this.frameMs > budget * 1.3 && this.gpuMs > budget * .55) : this.frameMs > budget * 1.22; const under = this.frameMs < budget * 1.25 && (useGpu ? this.gpuMs < budget * .48 : ++g.hold > 12);
    if (over) { g.good = 0; g.hold = 0; if (++g.bad >= 2 && this.scale > this.q.minScale) { this.scale = Math.max(this.q.minScale, this.scale * .88); this.alloc(); g.bad = 0; } }
    else if (under) { g.bad = 0; if (++g.good >= 5 && this.scale < this.q.maxScale) { this.scale = Math.min(this.q.maxScale, this.scale * 1.08); this.alloc(); g.good = 0; g.hold = 0; } }
    else { g.bad = 0; g.good = 0; }
  }
  render(dt) {
    const { r, t, m, camera } = this; this.frame++; camera.updateMatrixWorld(); this.beginTimer();
    r.setRenderTarget(t.scene); r.setClearColor(0, 1); r.clear(); r.render(this.scene, camera);
    this.cam.tDepth.value = t.scene.depthTexture; this.cam.uProj.value = camera.projectionMatrix; this.cam.uProjInv.value = camera.projectionMatrixInverse;
    this.vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); if (this.reset) this.prevVP.copy(this.vp);
    const A = t.clouds[this.frame & 1], B = t.clouds[1 - (this.frame & 1)]; let u = m.cloud.uniforms;
    u.tScene.value = t.scene.texture; u.uFrame.value = this.frame % 64; u.tHist.value = B.textures[0]; u.tHistD.value = B.textures[1]; u.uReset.value = this.reset ? 1 : 0; fsq(r, m.cloud, A);
    r.setRenderTarget(t.part); r.setClearColor(0, 0); r.clear(); 
    for (const o of this.particleScene.children) { const pu = o.material.uniforms; if (pu.tCloud) { pu.tCloud.value = A.textures[0]; pu.tCloudD.value = A.textures[1]; } }
    r.render(this.particleScene, camera);
    u = m.comp.uniforms; u.tScene.value = t.scene.texture; u.tCloud.value = A.textures[0]; u.tCloudD.value = A.textures[1]; u.tPart.value = t.part.texture; fsq(r, m.comp, t.a);
    let src = t.a;
    if (this.blur > .01 && !this.reset) { u = m.mb.uniforms; u.tCol.value = t.a.texture; u.uAmt.value = this.blur * .62 * Math.min(2, (1 / 60) / Math.max(dt, .004)); u.uFrame.value = this.frame % 16; fsq(r, m.mb, t.b); src = t.b; }
    for (let i = 0; i < t.bloom.length; i++) { const s = i ? t.bloom[i - 1] : src; u = m.down.uniforms; u.tCol.value = s.texture; u.uPx.value.set(1 / s.width, 1 / s.height); u.uTh.value = i ? 0 : 1.1 / this.env.exposure; fsq(r, m.down, t.bloom[i]); }
    r.autoClear = false; for (let i = t.bloom.length - 1; i > 0; i--) { const s = t.bloom[i]; u = m.up.uniforms; u.tCol.value = s.texture; u.uPx.value.set(1 / s.width, 1 / s.height); fsq(r, m.up, t.bloom[i - 1]); }
    u = m.tone.uniforms; u.tCol.value = src.texture; u.tBloom.value = t.bloom[0].texture; u.uExp.value = this.env.exposure; u.uGrey.value = this.grey; u.uHurt.value = this.hurt; u.uFade.value = this.fade; u.uAspect.value = camera.aspect;
    const s = this._s || (this._s = new THREE.Vector4()); s.set(this.env.sunDir.x * 1e5 + camera.position.x, this.env.sunDir.y * 1e5 + camera.position.y, this.env.sunDir.z * 1e5 + camera.position.z, 1).applyMatrix4(this.vp);
    let vis = 0; if (s.w > 0 && !this.env.night) { const x = s.x / s.w * .5 + .5, y = s.y / s.w * .5 + .5; u.uSunUv.value.set(x, y); vis = Math.max(0, 1 - Math.max(0, Math.max(Math.abs(x - .5), Math.abs(y - .5)) - .5) * 5); }
    u.uSunVis.value = vis * (this.sunOcc ?? 1); fsq(r, m.tone, t.ldr);
    u = m.fxaa.uniforms; u.tCol.value = t.ldr.texture; u.uPx.value.set(1 / this.w, 1 / this.h); fsq(r, m.fxaa, null); r.autoClear = true;
    this.endTimer(); this.prevVP.copy(this.vp); this.reset = false;
  }
}

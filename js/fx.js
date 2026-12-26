// GPU particles: the CPU only writes spawn records into a ring buffer; motion, growth, colour and lighting all run in shaders.
import * as THREE from '../vendor/three.module.min.js';
import { NOISE, DEPTH, AERIAL, SKY_LOOKUP } from './glsl.js';
export const FX = { SMOKE: 0, FIRE: 1, SPARK: 2, VAPOR: 3, GLOW: 4, DUST: 5, BLACK: 6, FLARE: 7, TRACER: 8, TRACER_E: 9, BEAM: 10, LASER: 11 };
const VERT = /* glsl */`
in vec4 iPos; in vec4 iVel; in vec4 iMisc; uniform float uT; uniform vec3 uCam; uniform vec2 uWind0;
out vec2 vP; flat out vec4 vI; out float vZ; out vec3 vW; ${NOISE}
void main(){
  float t=uT-iPos.w, a=t/iVel.w, ty=iMisc.z; if(a<0.||a>=1.){ gl_Position=vec4(2.,2.,2.,1.); return; }
  vec3 v=iVel.xyz, p=iPos.xyz, c; vP=position.xy; vI=vec4(a,ty,iMisc.w,length(v)); float s=mix(iMisc.x,iMisc.y,1.-pow(1.-a,2.2));
  bool line=ty==2.||ty>=8.;
  if(line){
    vec3 d; float L;
    if(ty>=10.){ d=v; L=length(d); d/=L; c=p+v*.5; L*=.5; s=iMisc.x*(1.-a*.5); }
    else { float k=ty==2.?1.6:0.; vec3 q=k>0.?v*(1.-exp(-k*t))/k:v*t; if(ty==2.) q.y-=9.*t*t; c=p+q; vec3 vv=k>0.?v*exp(-k*t)-vec3(0.,18.*t,0.):v; L=length(vv); d=vv/max(L,.001); L=ty==2.?max(s,L*.018):min(9.,L*t*.5+1.); }
    vec3 tc=uCam-c; float dist=length(tc); vec3 side=normalize(cross(d,tc)); s=max(s,dist*(ty>=8.?.0011:.0007));
    c+=d*position.y*L+side*position.x*s;
  } else {
    float k=ty==1.?3.2:ty==7.?.9:ty==5.?2.:1.3; c=p+v*(1.-exp(-k*t))/k; 
    float h=iMisc.w*61.; c+=vec3(sin(h+t*.8),cos(h*1.7+t*.6),sin(h*2.3+t*.7))*s*.12;
    if(ty==1.||ty==6.) c.y+=t*t*1.4+t*2.; if(ty==7.) c.y-=5.*t*t; if(ty==5.) c.y-=2.*t*t; if(ty==3.||ty==0.) c.xz+=uWind0*t;
    if(ty==4.||ty==7.) s*=.8+.4*hash12(vec2(h,floor(uT*40.)));
    float r=h+t*(iMisc.w-.5)*.9; vec2 q=mat2(cos(r),-sin(r),sin(r),cos(r))*position.xy;
    vec3 R=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]),U=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]); c+=(R*q.x+U*q.y)*s; vP=position.xy;
  }
  vW=c; vec4 mv=viewMatrix*vec4(c,1.); vZ=-mv.z; gl_Position=projectionMatrix*mv;
}`;
const FRAG = /* glsl */`
precision highp sampler3D; in vec2 vP; flat in vec4 vI; in float vZ; in vec3 vW; out vec4 o;
uniform sampler3D tNoise; uniform sampler2D tCloud,tCloudD; uniform vec2 uRes; uniform vec3 uSunCol,uAmb,uCam; uniform float uNight;
${SKY_LOOKUP}${AERIAL}${DEPTH}
void main(){
  vec2 uv=gl_FragCoord.xy/uRes; float raw=texture(tDepth,uv).r; float sz=isSky(raw)?1e7:-viewZ(raw); float a=vI.x,ty=vI.y,r=length(vP); 
  bool line=ty==2.||ty>=8.; float soft=line?step(vZ,sz):clamp((sz-vZ)/(ty==4.||ty==7.?1.5:4.),0.,1.); soft*=(ty==0.||ty==3.||ty==6.)?smoothstep(4.,18.,vZ):smoothstep(.6,3.,vZ); if(soft<=0.) discard;
  vec3 col; float al=0.; float gain=uNight>.5?.32:1.;
  if(line){ float w=pow(max(1.-abs(vP.x),0.),1.6); float e=ty>=10.?1.:smoothstep(1.,.2,abs(vP.y));
    col=ty==2.?mix(vec3(9.,5.,1.8),vec3(4.,1.,.15),a)*(1.-a):ty==8.?vec3(16.,11.,4.):ty==9.?vec3(20.,3.2,1.6):ty==10.?vec3(9.,14.,26.)*(1.-a):vec3(3.,18.,9.); col*=w*e*gain; }
  else { if(r>1.) discard;
    float body=1.-r*r;
    if(ty==4.){ col=vec3(13.,8.,3.6)*pow(body,3.)*(1.-a)*gain; }
    else if(ty==7.){ col=(vec3(34.,26.,17.)*pow(body,14.)+vec3(5.,2.4,1.)*pow(body,3.))*(1.-a*a)*gain; }
    else {
      vec3 q=vec3(vP*.2+vI.z*7.,vI.z*3.+a*.12); vec4 n=texture(tNoise,q); vec4 n2=texture(tNoise,q*3.1); float d=clamp(body*1.25-(1.-(n.g*.55+n2.g*.45))*1.25,0.,1.);
      vec3 N=normalize(vec3(vP+(n.rb-.5)*1.1,sqrt(max(0.,1.-r*r))+.15)); N=normalize(mat3(uCamWorld)*N); float lit=.55+.45*clamp(dot(N,uSunDir)*.7+.5,0.,1.);
      vec3 V=normalize(vW-uCam); float fwd=pow(max(dot(V,uSunDir),0.),6.); vec3 L=uSunCol*(lit*.30+fwd*.10)+uAmb*.34; float edge=smoothstep(0.,.55,body);
      if(ty==0.){ al=smoothstep(0.,.6,d)*edge*.62*pow(1.-a,1.4); col=vec3(.74)*L; }
      else if(ty==3.){ al=edge*(.35+.65*d)*.24*(1.-a)*smoothstep(0.,.04,a); col=vec3(.95)*L; }
      else if(ty==5.){ al=smoothstep(0.,.5,d)*edge*.62*(1.-a); col=vec3(.62,.58,.52)*L; }
      else if(ty==6.){ al=smoothstep(0.,.5,d)*edge*.78*(1.-a); col=vec3(.045,.042,.04)*L; }
      else { float heat=clamp((1.-a*2.3)*1.15+d*.35-.12,0.,1.2); al=smoothstep(0.,.35,d)*edge*(1.-smoothstep(.5,1.,a)); vec3 bb=vec3(24.,8.5,1.9)*pow(heat,2.2)+vec3(12.,9.,5.)*pow(heat,7.); col=vec3(.06,.055,.05)*L+bb*gain; }
    }
  }
  float cd=texture(tCloudD,uv).r; float ct=texture(tCloud,uv).a; float dist=distance(vW,uCam); float vis=mix(1.,ct,smoothstep(cd*.8,cd*1.05,dist))*soft;
  vec3 rd=(vW-uCam)/dist; bool solid=!line&&ty!=4.&&ty!=7.; if(solid&&al<=.002) discard; if(solid) col=applyAerial(col,uCam,rd,dist);
  o=solid?vec4(col*al*vis,al*vis):vec4(col*vis,0.);
}`;
export class Particles {
  constructor(pipe, env, max = 16000) {
    this.pipe = pipe; this.max = max; this.head = 0; this.t = 0; this.dirtyLo = 1e9; this.dirtyHi = -1; this.used = 0;
    this.d = new Float32Array(max * 12); for (let i = 0; i < max; i++) this.d[i * 12 + 3] = -1e6;
    const ib = this.ib = new THREE.InstancedInterleavedBuffer(this.d, 12); ib.setUsage(THREE.DynamicDrawUsage);
    const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3)); g.setIndex([0, 1, 2, 0, 2, 3]);
    ['iPos', 'iVel', 'iMisc'].forEach((n, i) => g.setAttribute(n, new THREE.InterleavedBufferAttribute(ib, 4, i * 4)));
    this.mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT, fragmentShader: FRAG, defines: { REVERSED: pipe.reversed ? 1 : 0 }, depthTest: false, depthWrite: false, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { ...env.u, ...pipe.cam, uT: { value: 0 }, uWind0: { value: new THREE.Vector2(3, 1) }, tCloud: { value: null }, tCloudD: { value: null }, uRes: { value: new THREE.Vector2() } } });
    this.mesh = new THREE.Mesh(g, this.mat); this.mesh.frustumCulled = false; g.instanceCount = 0; pipe.particleScene.add(this.mesh);
  }
  emit(type, x, y, z, vx, vy, vz, life, s0, s1) {
    const i = this.head, o = i * 12, d = this.d; d[o] = x; d[o + 1] = y; d[o + 2] = z; d[o + 3] = this.t; d[o + 4] = vx; d[o + 5] = vy; d[o + 6] = vz; d[o + 7] = life; d[o + 8] = s0; d[o + 9] = s1; d[o + 10] = type; d[o + 11] = Math.random();
    if (i < this.dirtyLo) this.dirtyLo = i; if (i > this.dirtyHi) this.dirtyHi = i; this.head = (i + 1) % this.max; if (this.head === 0) { this.wrapped = true; } this.used = this.wrapped ? this.max : this.head;
  }
  burst(type, p, n, spd, life, s0, s1, bias) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, c = Math.random() * 2 - 1, s = Math.sqrt(1 - c * c), v = spd * (.35 + .65 * Math.random()); this.emit(type, p.x, p.y, p.z, Math.cos(a) * s * v + (bias ? bias.x : 0), c * v + (bias ? bias.y : 0), Math.sin(a) * s * v + (bias ? bias.z : 0), life * (.6 + .6 * Math.random()), s0 * (.7 + .6 * Math.random()), s1 * (.7 + .6 * Math.random())); } }
  explosion(p, k = 1, v) { const b = v ? { x: v.x * .35, y: v.y * .35, z: v.z * .35 } : null; this.emit(FX.GLOW, p.x, p.y, p.z, 0, 0, 0, .22, 26 * k, 44 * k); this.burst(FX.FIRE, p, 12 + 5 * k | 0, 26 * k, 1.5 + .35 * k, 5 * k, 15 * k, b); this.burst(FX.BLACK, p, 6 + 3 * k | 0, 16 * k, 4 + k, 6 * k, 24 * k, b); this.burst(FX.SPARK, p, 20 + 10 * k | 0, 110 * Math.sqrt(k), 1.5, .28, .1, b); }
  update(dt) {
    this.t += dt; this.mat.uniforms.uT.value = this.t; this.mat.uniforms.uRes.value.set(this.pipe.t.part.width, this.pipe.t.part.height); this.mesh.geometry.instanceCount = this.used;
    if (this.dirtyHi >= 0) { this.ib.clearUpdateRanges(); this.ib.addUpdateRange(this.dirtyLo * 12, (this.dirtyHi - this.dirtyLo + 1) * 12); this.ib.needsUpdate = true; this.dirtyLo = 1e9; this.dirtyHi = -1; }
  }
  clear() { for (let i = 0; i < this.max; i++) this.d[i * 12 + 3] = -1e6; this.t = 0; this.head = 0; this.used = 0; this.wrapped = false; this.ib.clearUpdateRanges(); this.ib.needsUpdate = true; this.dirtyHi = -1; this.dirtyLo = 1e9; }
}
// Afterburner plume with shock diamonds. Alpha is preserved so the motion blur mask survives.
const FV = 'out vec3 vO; out vec3 vN; out vec3 vV; uniform float uP; void main(){ vec3 p=position; p.z*=mix(.25,1.,uP); vO=vec3(position.xy,position.z); vec4 m=modelViewMatrix*vec4(p,1.); vN=normalMatrix*normal; vV=-m.xyz; gl_Position=projectionMatrix*m; }';
const FF = 'in vec3 vO; in vec3 vN; in vec3 vV; out vec4 o; uniform float uP,uTime,uG; uniform vec3 uCol; void main(){ float z=vO.z; float f=abs(dot(normalize(vN),normalize(vV))); float d=.55+.45*sin(z*26.-uTime*60.)*exp(-z*1.5); float a=pow(1.-z,1.7)*f*f*d; vec3 c=mix(vec3(1.,.42,.12),uCol,exp(-z*4.))*a*(2.+15.*uP)*smoothstep(.0,.15,uP+.1)*uG; o=vec4(c,0.); }';
let plumeGeo;
export function makePlumes(nozzles, scale = 1, blue = [.45, .6, 1]) {
  if (!plumeGeo) { plumeGeo = new THREE.CylinderGeometry(.12, 1, 1, 14, 8, true); plumeGeo.rotateX(Math.PI / 2); plumeGeo.translate(0, 0, .5); }
  const mat = new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: FV, fragmentShader: FF, uniforms: { uP: { value: 0 }, uTime: { value: 0 }, uG: { value: 1 }, uCol: { value: new THREE.Vector3(...blue) } }, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor });
  const g = new THREE.Group(); for (const [x, y, z, r] of nozzles) { const m = new THREE.Mesh(plumeGeo, mat); m.position.set(x, y, z); m.scale.set(r * .8, r * .8, r * 9 * scale); g.add(m); } g.userData.mat = mat; return g;
}

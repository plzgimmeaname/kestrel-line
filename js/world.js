// Procedural world: heightfield (CPU, shared with collision), CDLOD terrain, GPU-baked PBR material arrays, ocean, forests.
import * as THREE from '../vendor/three.module.min.js';
import { NOISE, SKY_LOOKUP, CLOUD_DENSITY } from './glsl.js';
import { fsq, pass } from './env.js';

export const MAP = 40960, RES = 1024;

// ---------- noise ----------
export function rng(seed) { let s = seed >>> 0 || 1; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = s; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }
const P = new Float32Array(65536);
function reseed(seed) { const r = rng(seed); for (let i = 0; i < 65536; i++) P[i] = r(); }
const D = [0, 0, 0];
function nd(x, y) { // value noise with analytic derivatives
  const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
  const ux = fx * fx * fx * (fx * (fx * 6 - 15) + 10), uy = fy * fy * fy * (fy * (fy * 6 - 15) + 10);
  const dx = 30 * fx * fx * (fx * (fx - 2) + 1), dy = 30 * fy * fy * (fy * (fy - 2) + 1);
  const X = ix & 255, Y = (iy & 255) << 8, X1 = (ix + 1) & 255, Y1 = ((iy + 1) & 255) << 8;
  const a = P[X + Y], b = P[X1 + Y], c = P[X + Y1], d = P[X1 + Y1], k1 = b - a, k2 = c - a, k3 = a - b - c + d;
  D[0] = a + k1 * ux + k2 * uy + k3 * ux * uy; D[1] = dx * (k1 + k3 * uy); D[2] = dy * (k2 + k3 * ux); return D[0];
}
function fbm(x, y, o) { let a = .5, s = 0; for (let i = 0; i < o; i++) { s += a * nd(x, y); const nx = 1.6 * x + 1.2 * y; y = -1.2 * x + 1.6 * y + 17.3; x = nx; a *= .5; } return s; }
function eroded(x, y, o) { let a = .5, s = 0, dx = 0, dy = 0; for (let i = 0; i < o; i++) { const n = nd(x, y); dx += D[1]; dy += D[2]; s += a * n / (1 + dx * dx + dy * dy); const nx = 1.6 * x + 1.2 * y; y = -1.2 * x + 1.6 * y + 17.3; x = nx; a *= .5; } return s; }
function ridged(x, y, o) { let a = .5, s = 0, w = 1; for (let i = 0; i < o; i++) { let n = 1 - Math.abs(nd(x, y) * 2 - 1); n *= n * w; w = Math.min(1, n * 2); s += n * a; const nx = 1.6 * x + 1.2 * y; y = -1.2 * x + 1.6 * y + 9.1; x = nx; a *= .5; } return s; }
const ss = (a, b, x) => { x = Math.min(1, Math.max(0, (x - a) / (b - a))); return x * x * (3 - 2 * x); };

export const canyonX = z => 1900 * Math.sin(z / 3100) + 900 * Math.sin(z / 1330 + 1.3);

export const BIOMES = {
  isles: { sea: true, seed: 11, tree: 1, layers: [0, 2, 1], tints: [[.17, .23, .085], [.76, .66, .46], [.36, .31, .25]], bands: [26, 60], snow: 1e6,
    h: (x, z) => { const u = x / 9000, v = z / 9000, m = fbm(u + 3.1, v + 7.7, 5); const l = ss(.475, .70, m); return -90 + 120 * ss(.40, .52, m) + l * (1500 * eroded(u * 2.6, v * 2.6, 7) + 260); } },
  atoll: { sea: true, seed: 47, tree: .8, layers: [0, 2, 1], tints: [[.19, .26, .09], [.82, .74, .55], [.38, .33, .27]], bands: [14, 34], snow: 1e6,
    h: (x, z) => { const m = fbm(x / 5200 + 9, z / 5200 + 2, 5); return -70 + 95 * ss(.52, .64, m) + ss(.60, .8, m) * 900 * eroded(x / 2600, z / 2600, 6); } },
  canyon: { sea: false, seed: 23, tree: .12, layers: [2, 4, 1], tints: [[.60, .36, .20], [.52, .31, .19], [.56, .29, .17]], bands: [120, 520], snow: 1e6, strata: 1,
    h: (x, z) => { const w = 260 * (fbm(x / 1500, z / 1500, 3) - .5); const d = Math.abs(x - canyonX(z) + w); const d2 = Math.abs(z - 5200 * Math.sin(x / 6100 + 2) + w * 1.4);
      const plate = 640 + 520 * (fbm(x / 5200, z / 5200, 5) - .4) + 420 * ss(.56, .62, fbm(x / 3800 + 5, z / 3800, 4)); let c = Math.min(ss(210, 560, d) * .62 + ss(700, 1300, d) * .38, .12 + ss(150, 700, d2));
      const n = eroded(x / 1500, z / 1500, 6) * 160; return 40 + n * .5 + plate * Math.min(1, c); } },
  arctic: { sea: true, seed: 5, tree: .5, layers: [3, 3, 1], tints: [[.82, .88, .95], [.72, .80, .88], [.30, .31, .34]], bands: [20, 200], snow: 300, ice: 1,
    h: (x, z) => { const m = fbm(x / 11000 + 1.7, z / 11000 + 4, 4); const l = ss(.36, .62, m); return -60 + 130 * ss(.33, .45, m) + l * l * 3300 * ridged(x / 7600, z / 7600, 7) * (.5 + eroded(x / 3000, z / 3000, 5)); } },
  coast: { sea: true, seed: 71, tree: .7, layers: [0, 2, 1], tints: [[.19, .23, .10], [.68, .60, .44], [.35, .31, .26]], bands: [16, 40], snow: 1e6,
    h: (x, z) => { const e = x / 9000 + 1.4 * (fbm(x / 7000 + 4, z / 7000, 5) - .5); return -110 + 150 * ss(-.32, .06, e) + ss(.12, 1.2, e) * 1900 * eroded(x / 4300, z / 4300, 7); } }
};

// ---------- PBR texture bake ----------
const MAT_FRAG = /* glsl */`
layout(location=0) out vec4 oA; layout(location=1) out vec4 oN; in vec2 vUv; uniform float uL; uniform float uPx; ${NOISE}
float n(vec2 p,float per){ p*=per; vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(mod(i,per)+per),hash12(mod(i+vec2(1,0),per)+per),f.x),mix(hash12(mod(i+vec2(0,1),per)+per),hash12(mod(i+vec2(1,1),per)+per),f.x),f.y); }
float f4(vec2 p,float per){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*n(p,per); per*=2.; a*=.5; } return s; }
float rd(vec2 p,float per){ float s=0.,a=.5; for(int i=0;i<6;i++){ s+=a*(1.-abs(n(p,per)*2.-1.)); per*=2.; a*=.5; } return s; }
vec2 wor(vec2 p,float per){ p*=per; vec2 i=floor(p),f=fract(p); float a=9.,b=9.; for(int x=-1;x<2;x++)for(int y=-1;y<2;y++){ vec2 g=vec2(x,y); vec2 r=g+hash22(mod(i+g,per)+per)-f; float d=dot(r,r); if(d<a){b=a;a=d;}else if(d<b)b=d; } return sqrt(vec2(a,b)); }
float H(vec2 p){
  if(uL<.5){ vec2 w=wor(p+.02*f4(p,8.),42.); return f4(p,12.)*.55+(1.-w.x)*.45; }           // grass / canopy
  if(uL<1.5){ vec2 w=wor(p+.06*f4(p,6.),7.); return rd(p,5.)*.55+smoothstep(0.,.35,w.y-w.x)*.3+f4(p,32.)*.15; } // rock
  if(uL<2.5){ float r=sin((p.y*26.+f4(p,4.)*3.)*6.2831853)*.5+.5; return r*.35+f4(p,10.)*.45+f4(p,64.)*.2; } // sand
  if(uL<3.5){ return f4(p*vec2(1.,1.),5.)*.75+f4(p,48.)*.12; }                               // snow
  if(uL<4.5){ vec2 w=wor(p,18.); return f4(p,8.)*.6+(1.-smoothstep(.0,.5,w.x))*.4; }         // scree
  if(uL<5.5){ vec2 g=abs(fract(p*4.)-.5); return f4(p,40.)*.15+.7*smoothstep(.5,.485,max(g.x,g.y)); } // concrete
  float s=0.; for(int i=0;i<9;i++){ float a=float(i)*2.399, k=2.+float(i)*1.7; vec2 d=floor(vec2(cos(a),sin(a))*k+.5); s+=pow(.5+.5*sin(6.2831853*dot(p,d)+f4(p,4.)*4.+a),1.6)/k; } return s*.45+f4(p,16.)*.25; // water
}
void main(){ vec2 e=vec2(uPx,0.); float h=H(vUv), hx=H(vUv+e.xy)-H(vUv-e.xy), hy=H(vUv+e.yx)-H(vUv-e.yx);
  float k=uL<.5?3.:uL<1.5?5.:uL<2.5?2.:uL<3.5?1.6:uL<4.5?3.:uL<5.5?2.:3.5; vec2 g=-vec2(hx,hy)/(2.*uPx)*.012*k; vec3 N=normalize(vec3(g,1.));
  float ao=clamp(.45+h*.8,0.,1.); float v=f4(vUv+.31,3.); vec3 c=vec3(.35+h*.45+(v-.5)*.35);
  if(uL<.5) c*=mix(vec3(.85,.95,.7),vec3(1.2,1.05,.9),v); if(uL>.5&&uL<1.5) c*=mix(vec3(.92,.96,1.05),vec3(1.1,1.,.88),v); if(uL>2.5&&uL<3.5) c=vec3(.47+h*.08);
  float ro=uL<.5?.92:uL<1.5?.86-h*.12:uL<2.5?.95:uL<3.5?.62:uL<4.5?.93:.8;
  oA=vec4(clamp(c,0.,1.),ro); oN=vec4(N.xy*.5+.5,ao,h); }`;
export function bakeMaterials(renderer) {
  const S = 512, rt = new THREE.WebGLArrayRenderTarget(S, S, 7, { count: 2, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.RepeatWrapping, wrapT: THREE.RepeatWrapping, anisotropy: 8 });
  const m = pass(MAT_FRAG, { uL: { value: 0 }, uPx: { value: 1 / S } });
  // Mips are rebuilt from the whole array, so only generate them after the final layer.
  for (let i = 0; i < 7; i++) { m.uniforms.uL.value = i; rt.textures.forEach(t => { t.generateMipmaps = i === 6; }); fsq(renderer, m, rt, i); }
  renderer.setRenderTarget(null); m.dispose(); return rt.textures;
}

const HEIGHT_GLSL = /* glsl */`
uniform highp sampler2D tHeight; uniform sampler2D tNrm;
vec2 mirrorUv(vec2 p){ vec2 u=p/MAPS+.5; return 1.-abs(mod(u,2.)-1.); }
float heightAt(vec2 p){ vec2 t=mirrorUv(p)*(RESN-1.); vec2 i=floor(t), f=t-i; ivec2 a=ivec2(i), m=ivec2(int(RESN)-1);
  float h0=texelFetch(tHeight,min(a,m),0).r,h1=texelFetch(tHeight,min(a+ivec2(1,0),m),0).r,h2=texelFetch(tHeight,min(a+ivec2(0,1),m),0).r,h3=texelFetch(tHeight,min(a+ivec2(1,1),m),0).r;
  return mix(mix(h0,h1,f.x),mix(h2,h3,f.x),f.y); }
vec4 nrmAt(vec2 p){ vec2 u=p/MAPS+.5; vec2 k=mod(u,2.); vec4 n=texture(tNrm,1.-abs(k-1.)); n.xy=n.xy*2.-1.; if(k.x>1.) n.x=-n.x; if(k.y>1.) n.y=-n.y; return n; }
`;
const LIGHT_GLSL = /* glsl */`
uniform vec3 uSunCol,uAmb; 
vec3 shade(vec3 alb,float rough,vec3 N,vec3 V,float ao,float sh,vec3 L){
  float nl=max(dot(N,L),0.),nv=max(dot(N,V),.02); vec3 H=normalize(L+V); float nh=max(dot(N,H),0.),vh=max(dot(V,H),0.);
  float a=rough*rough,a2=a*a,d=nh*nh*(a2-1.)+1.; float Dg=a2/(3.14159*d*d); float k=(rough+1.)*(rough+1.)/8.; float G=1./((nl*(1.-k)+k)*(nv*(1.-k)+k)*4.);
  float F=.04+.96*pow(1.-vh,5.); vec3 amb=uAmb*(.55+.45*N.y)*ao + uSunCol*.035*(1.-N.y*.5)*ao;
  return (alb/3.14159+Dg*G*F)*uSunCol*nl*sh + alb/3.14159*amb; }
`;
const TERRAIN_VERT = /* glsl */`
in vec4 aPatch; uniform vec3 uCam; uniform float uLodK; out vec3 vW; out float vDist; ${HEIGHT_GLSL}
void main(){
  vec2 g=position.xz; float s=aPatch.z; vec2 p=aPatch.xy+g*s; float h=heightAt(p);
  float d=distance(vec3(p.x,h,p.y),uCam); float far=s*uLodK; float k=clamp((d/far-.78)/.2,0.,1.);
  vec2 fr=fract(g*GRID*.5)*2./GRID; p-=fr*s*k; h=heightAt(p);
  vW=vec3(p.x,h,p.y); vDist=d; gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`;
const TERRAIN_FRAG = /* glsl */`
precision highp sampler2DArray; precision highp sampler3D;
in vec3 vW; in float vDist; out vec4 o; uniform vec3 uCam,uTintA,uTintB,uTintC; uniform vec3 uLayers; uniform vec2 uBands; uniform float uSnow,uSea,uStrata,uTime,uForest; uniform sampler2DArray tAlb,tNor;
${NOISE}${SKY_LOOKUP}${CLOUD_DENSITY}${HEIGHT_GLSL}${LIGHT_GLSL}
void lay(float l,vec2 p,vec3 tint,out vec3 a,out float r,out vec3 n){
  // Two rotated, incommensurate scales cross-faded by noise hide the tiling; detail fades to macro tone far away.
  vec2 q=mat2(.8,.6,-.6,.8)*p; float mixn=smoothstep(.3,.7,vnoise(p/370.)); float farK=smoothstep(4000.,14000.,vDist);
  vec4 A=mix(texture(tAlb,vec3(p/210.,l)),texture(tAlb,vec3(q/337.,l)),mixn); a=mix(A.rgb*2.,vec3(.98),.35+.6*farK); r=A.a;
  vec4 N=mix(texture(tNor,vec3(p/210.,l)),texture(tNor,vec3(q/337.,l)),mixn); n=N.xyz; n.xy=mix(n.xy,vec2(.5),.25+.7*farK);
  if(vDist<5000.){ float k=1.-smoothstep(2500.,5000.,vDist); vec4 B=texture(tAlb,vec3(q/23.,l)); vec4 M=texture(tNor,vec3(q/23.,l)); a*=mix(vec3(1.),B.rgb*2.,k); n.xy=mix(n.xy,(n.xy+M.xy)*.5+(M.xy-.5)*.35,k); n.z*=mix(1.,M.z*1.2,k); }
  a*=tint; }
void main(){
  vec4 g=nrmAt(vW.xz); vec3 N=normalize(vec3(g.x,sqrt(max(0.,1.-dot(g.xy,g.xy))),g.y)); float slope=N.y;
  float mac=vnoise(vW.xz/900.)*.6+vnoise(vW.xz/260.)*.4; float hh=vW.y+(mac-.5)*uBands.y;
  vec3 a1,a2,a3,n1,n2,n3; float r1,r2,r3;
  float wB=1.-smoothstep(uBands.x*.4,uBands.x*1.5,hh); float wR=1.-smoothstep(.72,.88,slope+(mac-.5)*.12);
  lay(uLayers.x,vW.xz,uTintA,a1,r1,n1); if(wB>.01){ lay(uLayers.y,vW.xz,uTintB,a2,r2,n2); a1=mix(a1,a2,wB); r1=mix(r1,r2,wB); n1=mix(n1,n2,wB); }
  a1*=.70+.5*mac; if(uForest>.0){ float f=smoothstep(.42,.62,vnoise(vW.xz/420.)*.65+vnoise(vW.xz/130.)*.35)*(1.-wB); a1=mix(a1,a1*vec3(.42,.50,.36),f*uForest); }
  if(wR>.01){ vec3 w=abs(N); vec2 pr=w.x>w.z?vW.zy:vW.xy; lay(uLayers.z,pr,uTintC,a3,r3,n3);
    if(uStrata>.5){ float y=vW.y+22.*vnoise(vW.xz/320.); float s=fract(sin(floor(y/19.)*12.9)*437.5); float s2=fract(sin(floor(y/6.3)*7.1)*137.5); a3*=mix(vec3(.72,.60,.55),vec3(1.32,1.16,1.),s)*(.86+.28*s2); }
    a1=mix(a1,a3,wR); r1=mix(r1,r3,wR); n1=mix(n1,n3,wR); }
  if(uSnow<1e5){ float s=smoothstep(uSnow*.3,uSnow,vW.y+(mac-.5)*300.)*smoothstep(.62,.82,slope); a1=mix(a1,vec3(.86,.90,.96),s); r1=mix(r1,.5,s); }
  vec2 t=(n1.xy*2.-1.)*(vDist<9000.?1.:.5); vec3 T=normalize(vec3(N.y,-N.x,0.)), Bt=cross(N,T); N=normalize(N+(T*t.x+Bt*t.y)*.85);
  if(uSea>.5){ float wet=1.-smoothstep(.5,5.,vW.y); a1*=1.-.55*wet; r1=mix(r1,.25,wet); }
  float sh=g.z*cloudShadow(vW,uSunDir); vec3 V=normalize(uCam-vW);
  o=vec4(shade(a1,r1,N,V,g.w*n1.z,sh,uSunDir),1.); }`;

const OCEAN_VERT = /* glsl */`uniform vec3 uCam; out vec3 vW; void main(){ vW=vec3(position.x+uCam.x,0.,position.z+uCam.z); gl_Position=projectionMatrix*viewMatrix*vec4(vW,1.); }`;
const OCEAN_FRAG = /* glsl */`
precision highp sampler2DArray; precision highp sampler3D;
in vec3 vW; out vec4 o; uniform vec3 uCam; uniform float uTime,uIce; uniform sampler2DArray tNor;
${NOISE}${SKY_LOOKUP}${CLOUD_DENSITY}${HEIGHT_GLSL}${LIGHT_GLSL}
void main(){
  float d=distance(vW,uCam); vec3 V=(uCam-vW)/d; vec2 p=vW.xz; float t=uTime;
  vec2 n=vec2(0.); float foamN=0.; vec4 a=texture(tNor,vec3(p/1450.+t*vec2(.0035,.002),6.)); n+=(a.xy*2.-1.)*.55; foamN+=a.a;
  a=texture(tNor,vec3(p.yx/410.-t*vec2(.009,.006),6.)); n+=(a.xy*2.-1.)*.75; foamN*=a.a*2.;
  float k=1.-smoothstep(1500.,9000.,d); if(k>0.){ a=texture(tNor,vec3(p/83.+t*vec2(.03,-.02),6.)); n+=(a.xy*2.-1.)*.8*k; a=texture(tNor,vec3(p.yx/21.+t*vec2(-.06,.05),6.)); n+=(a.xy*2.-1.)*.5*k*k; }
  float gust=.5+.5*vnoise(p/2600.+t*.01); vec3 N=normalize(vec3(n.x*.30*gust,1.,n.y*.30*gust));
  float nv=max(dot(N,V),.03); float F=.02+.98*pow(1.-nv,5.); F*=mix(1.,.72,smoothstep(0.,6000.,d));
  vec3 R=reflect(-V,N); R.y=abs(R.y)+.02; vec3 sky=skyColor(normalize(R)); float cs=cloudShadow(vW,uSunDir);
  float ov=uCloud.z*uCloud.z; sky=mix(sky,(uSunCol*.055+uAmb*.22),ov*.7);
  float depth=-heightAt(p); vec4 g=nrmAt(p); float sh=cs;
  vec3 light=uSunCol*max(uSunDir.y,.05)*sh+uAmb; vec3 deep=vec3(.004,.022,.036), shal=vec3(.05,.24,.23); float dk=exp(-max(depth,0.)*.055);
  vec3 body=mix(deep,shal,dk)*light*.34; body+=vec3(.0,.035,.03)*light*pow(max(dot(-V,uSunDir)*.5+.5,0.),4.)*max(n.x,0.);
  float rough=mix(.10,.24,smoothstep(0.,12000.,d)); vec3 H=normalize(uSunDir+V); float nh=max(dot(N,H),0.),a2=rough*rough; a2*=a2; float dd=nh*nh*(a2-1.)+1.; float spec=a2/(3.14159*dd*dd)*.25;
  float FH=.02+.98*pow(1.-max(dot(V,H),0.),5.);
  vec3 c=mix(body,sky,F)+uSunCol*sh*min(spec,60.)*FH*max(uSunDir.y,.08)*2.;
  float shore=smoothstep(9.,0.,depth+sin(t*.6+vnoise(p/60.)*9.)*2.2)*smoothstep(.35,.75,foamN+vnoise(p/9.+t*.2)*.5);
  float caps=smoothstep(.80,1.02,foamN*gust*1.35)*k*.55; float fm=clamp(shore*.85+caps,0.,1.); 
  if(uIce>.5){ vec2 q=p/420.; vec2 i=floor(q),f=fract(q); float m1=9.,m2=9.; vec2 id; for(int x=-1;x<2;x++)for(int y=-1;y<2;y++){ vec2 gg=vec2(x,y); vec2 r=gg+hash22(i+gg)-f; float e=dot(r,r); if(e<m1){m2=m1;m1=e;id=i+gg;}else m2=min(m2,e); }
    float ice=smoothstep(.02,.05,sqrt(m2)-sqrt(m1))*step(hash12(id),.35+.5*vnoise(p/5000.)); c=mix(c,shade(vec3(.74,.82,.88)*(.85+.2*vnoise(p/30.)),.6,normalize(vec3(n.x*.08,1.,n.y*.08)),V,1.,sh,uSunDir),ice); fm*=1.-ice; }
  c=mix(c,vec3(.75)*light/3.14,fm); o=vec4(c,1.); }`;

const TREE_VERT = /* glsl */`
in vec2 aCell; uniform vec3 uCam; uniform float uSpan,uDens,uTreeSnow,uMinH; out vec3 vN; out vec3 vC; out vec3 vW; ${NOISE}${HEIGHT_GLSL}
void main(){
  vec2 base=floor(uCam.xz/uSpan)*uSpan+aCell*uSpan; vec2 dlt=uCam.xz-base; base+=floor(dlt/uSpan+.5)*uSpan;
  vec2 id=floor(base/7.); vec2 r=hash22(mod(id,4096.)+3.); vec2 p=base+(r-.5)*40.; float h=heightAt(p); vec4 g=nrmAt(p); float up=sqrt(max(0.,1.-dot(g.xy,g.xy)));
  float d=distance(p,uCam.xz); float cl=vnoise(p/420.)*.65+vnoise(p/130.)*.35; float ok=step(1.-uDens*.62,cl)*step(uMinH,h)*step(.80,up)*step(h,1100.);
  float s=(8.+9.*r.x)*ok*(1.-smoothstep(uSpan*.40,uSpan*.5,d)); 
  float an=r.y*6.28; mat2 R=mat2(cos(an),-sin(an),sin(an),cos(an)); vec3 q=position; q.xz=R*q.xz; vec3 nn=normal; nn.xz=R*nn.xz;
  vW=vec3(p.x,h-.5,p.y)+q*s*vec3(.95,1.,.95); vN=nn; float sn=uTreeSnow*smoothstep(.1,.8,nn.y+.25*q.y);
  vC=mix(mix(vec3(.035,.075,.022),vec3(.085,.115,.03),hash12(id+9.))*(.55+.75*q.y),vec3(.75,.8,.88),sn); if(q.y<.13) vC=vec3(.05,.035,.022);
  gl_Position=s<.01?vec4(2.,2.,2.,1.):projectionMatrix*viewMatrix*vec4(vW,1.); }`;
const TREE_FRAG = /* glsl */`
precision highp sampler3D; in vec3 vN; in vec3 vC; in vec3 vW; out vec4 o; uniform vec3 uCam; ${SKY_LOOKUP}${CLOUD_DENSITY}${HEIGHT_GLSL}${LIGHT_GLSL}
void main(){ vec4 g=nrmAt(vW.xz); o=vec4(shade(vC,.9,normalize(vN),normalize(uCam-vW),.8,g.z*cloudShadow(vW,uSunDir),uSunDir),1.); }`;

const GRID = 32;
export class World {
  constructor(renderer, scene, env, camera) {
    this.r = renderer; this.scene = scene; this.env = env; this.camera = camera; this.h = new Float32Array(RES * RES);
    this.tex = bakeMaterials(renderer); const e = env.u;
    this.hTex = new THREE.DataTexture(this.h, RES, RES, THREE.RedFormat, THREE.FloatType); this.hTex.minFilter = this.hTex.magFilter = THREE.NearestFilter;
    this.nData = new Uint8Array(RES * RES * 4); this.nTex = new THREE.DataTexture(this.nData, RES, RES); this.nTex.minFilter = THREE.LinearMipmapLinearFilter; this.nTex.magFilter = THREE.LinearFilter; this.nTex.generateMipmaps = true; this.nTex.anisotropy = 4;
    const defines = { MAPS: MAP.toFixed(1), RESN: RES.toFixed(1), GRID: GRID.toFixed(1) };
    const cam = { value: camera.position }; const shared = { ...e, uCam: cam, tHeight: { value: this.hTex }, tNrm: { value: this.nTex }, tAlb: { value: this.tex[0] }, tNor: { value: this.tex[1] } };
    this.lodK = 2.6;
    this.tu = { ...shared, uLodK: { value: this.lodK * 1 }, uTintA: { value: new THREE.Vector3() }, uTintB: { value: new THREE.Vector3() }, uTintC: { value: new THREE.Vector3() }, uLayers: { value: new THREE.Vector3() }, uBands: { value: new THREE.Vector2() }, uSnow: { value: 1e6 }, uSea: { value: 1 }, uStrata: { value: 0 }, uForest: { value: 0 } };
    const mk = (vs, fs, u, o = {}) => new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: vs, fragmentShader: fs, uniforms: u, defines, ...o });
    // CDLOD patches, a single instanced draw.
    const g = new THREE.InstancedBufferGeometry(), pos = [], idx = [];
    for (let j = 0; j <= GRID; j++) for (let i = 0; i <= GRID; i++) pos.push(i / GRID, 0, j / GRID);
    for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) { const a = j * (GRID + 1) + i; idx.push(a, a + GRID + 1, a + 1, a + 1, a + GRID + 1, a + GRID + 2); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.patch = new THREE.InstancedBufferAttribute(new Float32Array(1400 * 4), 4).setUsage(THREE.DynamicDrawUsage); g.setAttribute('aPatch', this.patch);
    this.terrain = new THREE.Mesh(g, mk(TERRAIN_VERT, TERRAIN_FRAG, this.tu)); this.terrain.frustumCulled = false; scene.add(this.terrain);
    const og = new THREE.RingGeometry(1, 130000, 64, 24); og.rotateX(-Math.PI / 2);
    this.ou = { ...shared, uIce: { value: 0 } }; this.ocean = new THREE.Mesh(og, mk(OCEAN_VERT, OCEAN_FRAG, this.ou)); this.ocean.frustumCulled = false; this.ocean.renderOrder = 1; scene.add(this.ocean);
    // Trees: one low-poly conifer, wrapped around the camera in the vertex shader.
    const c1 = new THREE.ConeGeometry(.26, .62, 6, 1, true).translate(0, .43, 0).toNonIndexed(), c2 = new THREE.ConeGeometry(.17, .46, 6, 1, true).translate(0, .77, 0).toNonIndexed(), c3 = new THREE.CylinderGeometry(.035, .05, .14, 4, 1, true).translate(0, .06, 0).toNonIndexed();
    const tg = new THREE.InstancedBufferGeometry(); for (const n of ['position', 'normal']) { const a = [c1, c2, c3].flatMap(x => Array.from(x.attributes[n].array)); tg.setAttribute(n, new THREE.Float32BufferAttribute(a, 3)); }
    const cells = 150, order = []; for (let j = 0; j < cells; j++) for (let i = 0; i < cells; i++) order.push([i / cells, j / cells]);
    const rr = rng(4); for (let i = order.length - 1; i > 0; i--) { const k = Math.floor(rr() * (i + 1)); [order[i], order[k]] = [order[k], order[i]]; }
    tg.setAttribute('aCell', new THREE.InstancedBufferAttribute(new Float32Array(order.flat()), 2));
    this.treeU = { ...shared, uSpan: { value: 4200 }, uDens: { value: 1 }, uTreeSnow: { value: 0 }, uMinH: { value: 12 } };
    this.trees = new THREE.Mesh(tg, mk(TREE_VERT, TREE_FRAG, this.treeU, { side: THREE.DoubleSide })); this.trees.frustumCulled = false; scene.add(this.trees);
    this.frustum = new THREE.Frustum(); this.pm = new THREE.Matrix4(); this.box = new THREE.Box3(); this.treeCount = 7000;
    // coarse min/max tree for culling
    this.mm = null;
  }
  async generate(biome, pads = [], onProgress = () => {}) {
    const B = this.biome = BIOMES[biome]; this.biomeKey = biome; reseed(B.seed); const h = this.h, cell = MAP / (RES - 1); let last = performance.now();
    const seaPads = pads.filter(p => p.sea), land = pads.filter(p => !p.sea);
    for (const p of land) { const c = B.h(p.x, p.z); p.y = p.h ?? Math.max(B.sea ? 16 : 60, Math.min(c, 900)); }
    for (let j = 0; j < RES; j++) {
      const z = -MAP / 2 + j * cell;
      for (let i = 0; i < RES; i++) { const x = -MAP / 2 + i * cell; let v = B.h(x, z);
        for (const p of land) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r * 3) { const k = 1 - ss(p.r, p.r * 3, d); v += (p.y - v) * k; } }
        for (const p of seaPads) { const d = Math.hypot(x - p.x, z - p.z); if (d < p.r * 1.8) { const k = 1 - ss(p.r, p.r * 1.8, d); v += (Math.min(v, -45) - v) * k; } }
        h[j * RES + i] = v; }
      if (performance.now() - last > 24) { onProgress(j / RES * .75); await new Promise(r => setTimeout(r)); last = performance.now(); }
    }
    // normals, baked sun shadow and ambient occlusion
    const S = this.env.sunDir, n = this.nData, at = (i, j) => h[Math.min(RES - 1, Math.max(0, j)) * RES + Math.min(RES - 1, Math.max(0, i))];
    const hl = Math.hypot(S.x, S.z) || 1, sx = S.x / hl, sz = S.z / hl, tan = S.y / hl;
    for (let j = 0; j < RES; j++) {
      for (let i = 0; i < RES; i++) { const c = h[j * RES + i], dx = at(i + 1, j) - at(i - 1, j), dz = at(i, j + 1) - at(i, j - 1), l = Math.hypot(dx, 2 * cell, dz), k = (j * RES + i) * 4;
        let occ = 1; if (c > -5) for (let s = 1.2, m = 0; m < 26; m++, s *= 1.17) { const q = at(Math.round(i + sx * s), Math.round(j + sz * s)) - (c + s * cell * tan + 6); if (q > 0) { occ = Math.min(occ, 1 - q / (s * cell * .05 + 18)); if (occ <= 0) { occ = 0; break; } } }
        const R = 4, avg = (at(i + R, j) + at(i - R, j) + at(i, j + R) + at(i, j - R)) / 4; const ao = Math.min(1, Math.max(.35, 1 - (avg - c) / 260));
        n[k] = (-dx / l * .5 + .5) * 255; n[k + 1] = (-dz / l * .5 + .5) * 255; n[k + 2] = occ * 255; n[k + 3] = ao * 255; }
      if (performance.now() - last > 24) { onProgress(.75 + j / RES * .25); await new Promise(r => setTimeout(r)); last = performance.now(); }
    }
    this.hTex.needsUpdate = true; this.nTex.needsUpdate = true;
    const T = this.tu; T.uTintA.value.set(...B.tints[0]); T.uTintB.value.set(...B.tints[1]); T.uTintC.value.set(...B.tints[2]); T.uLayers.value.set(...B.layers); T.uBands.value.set(...B.bands); T.uSnow.value = B.snow; T.uSea.value = B.sea ? 1 : 0; T.uStrata.value = B.strata || 0; T.uForest.value = B.tree > .6 ? B.tree : 0;
    this.ocean.visible = B.sea; this.ou.uIce.value = B.ice || 0; this.treeU.uDens.value = B.tree; this.treeU.uTreeSnow.value = B.snow < 1e5 ? .8 : 0; this.treeU.uMinH.value = B.sea ? B.bands[0] + 4 : 60;
    this.buildMinMax();
  }
  buildMinMax() { // 64x64 max grid at 640 m for conservative patch culling
    const N = this.mmN = 64, mm = this.mm = new Float32Array(N * N).fill(-1e9), k = RES / N; for (let j = 0; j < RES; j++) for (let i = 0; i < RES; i++) { const q = Math.min(N - 1, j / k | 0) * N + Math.min(N - 1, i / k | 0); if (this.h[j * RES + i] > mm[q]) mm[q] = this.h[j * RES + i]; }
    this.maxH = mm.reduce((a, b) => Math.max(a, b), 0);
  }
  height(x, z) { // bilinear with mirrored wrap, matches the shader
    let u = (x / MAP + .5) % 2, v = (z / MAP + .5) % 2; if (u < 0) u += 2; if (v < 0) v += 2; u = (1 - Math.abs(u - 1)) * (RES - 1); v = (1 - Math.abs(v - 1)) * (RES - 1);
    const i = Math.min(RES - 2, u | 0), j = Math.min(RES - 2, v | 0), fx = u - i, fy = v - j, h = this.h, a = j * RES + i;
    return (h[a] * (1 - fx) + h[a + 1] * fx) * (1 - fy) + (h[a + RES] * (1 - fx) + h[a + RES + 1] * fx) * fy;
  }
  surface(x, z) { const h = this.height(x, z); return this.biome.sea ? Math.max(0, h) : h; }
  update() {
    const c = this.camera; this.pm.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse); this.frustum.setFromProjectionMatrix(this.pm, THREE.WebGLCoordinateSystem, c.reversedDepth);
    let n = 0; const arr = this.patch.array, cp = c.position, K = this.lodK, top = this.maxH + 20, sea = this.biome.sea, B = this.box, MIN = 640;
    const rec = (x, z, s) => {
      B.min.set(x, -120, z); B.max.set(x + s, top, z + s);
      if (s <= 2560) { let m = -1e9; for (let b = z + 320; b < z + s; b += 640) for (let a = x + 320; a < x + s; a += 640) { let u = (a / MAP + .5) % 2, v = (b / MAP + .5) % 2; if (u < 0) u += 2; if (v < 0) v += 2; u = 1 - Math.abs(u - 1); v = 1 - Math.abs(v - 1); const N = this.mmN, q = this.mm[Math.min(N - 1, v * N | 0) * N + Math.min(N - 1, u * N | 0)]; if (q > m) m = q; }
        if (sea && m < -25) return; B.max.y = Math.max(m + 60, -100); }
      if (!this.frustum.intersectsBox(B)) return;
      const d = B.distanceToPoint(cp); if (s > MIN && d < s * K * .5) { const h = s / 2; rec(x, z, h); rec(x + h, z, h); rec(x, z + h, h); rec(x + h, z + h, h); return; }
      if (n < 1400) { const o = n++ * 4; arr[o] = x; arr[o + 1] = z; arr[o + 2] = s; }
    };
    const R = MAP / 2, bx = Math.floor(cp.x / R) * R, bz = Math.floor(cp.z / R) * R; for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) rec(bx + i * R, bz + j * R, R);
    this.terrain.geometry.instanceCount = n; this.patch.clearUpdateRanges(); this.patch.addUpdateRange(0, n * 4); this.patch.needsUpdate = true; this.patches = n;
    this.trees.visible = this.biome.tree > .05 && cp.y - Math.max(0, this.height(cp.x, cp.z)) < 1800; this.trees.geometry.instanceCount = this.treeCount;
  }
}

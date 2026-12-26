// Shared GLSL chunks.
export const FSQ_VERT = /* glsl */`
out vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

export const NOISE = /* glsl */`
float hash12(vec2 p){ vec3 p3=fract(vec3(p.xyx)*.1031); p3+=dot(p3,p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
vec2 hash22(vec2 p){ vec3 p3=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yzx+33.33); return fract((p3.xx+p3.yz)*p3.zy); }
vec3 hash33(vec3 p3){ p3=fract(p3*vec3(.1031,.1030,.0973)); p3+=dot(p3,p3.yxz+33.33); return fract((p3.xxy+p3.yxx)*p3.zyx); }
float vnoise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash12(i),hash12(i+vec2(1,0)),f.x),mix(hash12(i+vec2(0,1)),hash12(i+vec2(1,1)),f.x),f.y); }
`;

// Sky view lookup: x = azimuth away from the sun (0..PI), y = elevation packed towards the horizon.
export const SKY_LOOKUP = /* glsl */`
uniform sampler2D tSky; uniform vec3 uSunDir;
vec2 skyUv(vec3 d){
  vec2 s=normalize(uSunDir.xz+vec2(1e-5,0.)), h=normalize(d.xz+vec2(1e-6,0.));
  float az=acos(clamp(dot(s,h),-1.,1.))/3.14159265;
  float el=asin(clamp(d.y,-1.,1.))/1.5707963;
  return vec2(az*(159./160.)+.5/160., .5+.5*sign(el)*sqrt(abs(el))*(95./96.));
}
vec3 skyColor(vec3 d){ return textureLod(tSky, skyUv(d), 0.).rgb; }
`;

// Aerial perspective: Rayleigh + Mie extinction with exponential height falloff.
export const AERIAL = /* glsl */`
uniform float uHaze;
vec3 aerialT(vec3 ro, vec3 rd, float dist){
  float y0=max(ro.y,0.), dy=rd.y;
  float kR=dy/8000., kM=dy/1500.;
  float iR=exp(-y0/8000.)*(abs(kR*dist)<1e-4?dist:(1.-exp(-clamp(kR*dist,-30.,30.)))/kR);
  float iM=exp(-y0/1500.)*(abs(kM*dist)<1e-4?dist:(1.-exp(-clamp(kM*dist,-30.,30.)))/kM);
  return exp(-(vec3(5.8,13.5,33.1)*1e-6*1.25*iR + 5e-6*uHaze*iM));
}
vec3 applyAerial(vec3 col, vec3 ro, vec3 rd, float dist){
  vec3 T=aerialT(ro,rd,dist);
  vec3 ins=skyColor(normalize(vec3(rd.x,max(rd.y,.004),rd.z)));
  return col*T+ins*(1.-T);
}
`;

export const DEPTH = /* glsl */`
uniform sampler2D tDepth; uniform mat4 uProj, uProjInv, uCamWorld;
float viewZ(float d){
#if REVERSED
  float n=d;
#else
  float n=d*2.-1.;
#endif
  return -uProj[3][2]/(uProj[2][2]+n);
}
vec3 viewRay(vec2 uv){ vec2 n=uv*2.-1.; return vec3(n.x/uProj[0][0], n.y/uProj[1][1], -1.); }
bool isSky(float d){
#if REVERSED
  return d<=1e-7;
#else
  return d>=.9999999;
#endif
}
`;

export const CLOUD_DENSITY = /* glsl */`
uniform sampler3D tNoise; uniform sampler2D tWeather;
uniform vec4 uCloud; // base, thickness, coverage, density
uniform vec2 uWind;
float weatherAt(vec2 p){
  vec4 w=textureLod(tWeather,(p+uWind)/42000.,0.);
  return clamp(w.r*.75+w.g*.35-(1.-uCloud.z),0.,1.)/max(uCloud.z,.05);
}
float cloudShadow(vec3 p, vec3 sun){
  if(uCloud.z<.02) return 1.;
  float t=(uCloud.x+uCloud.y*.35-p.y)/max(sun.y,.12);
  if(t<0.) return 1.;
  float w=weatherAt(p.xz+sun.xz*t);
  return mix(1.,.28,smoothstep(.12,.6,w)*min(1.,uCloud.w));
}
`;

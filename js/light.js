import * as THREE from '../vendor/three.module.min.js';
import { SKY_LOOKUP } from './glsl.js';
// Sun light with a tight shadow frustum around the player, plus an image-based ambient probe captured from the sky LUT.
export function lightRig(renderer, scene, env) {
  const sun = new THREE.DirectionalLight(0xffffff, 1); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); const c = sun.shadow.camera; c.left = c.bottom = -22; c.right = c.top = 22; c.near = 10; c.far = 200; sun.shadow.bias = -.0006; sun.shadow.normalBias = .04; scene.add(sun, sun.target);
  const pm = new THREE.PMREMGenerator(renderer), ps = new THREE.Scene(); let rt = null;
  const dome = new THREE.Mesh(new THREE.SphereGeometry(50, 48, 32), new THREE.ShaderMaterial({ glslVersion: THREE.GLSL3, side: THREE.BackSide, depthWrite: false, uniforms: { ...env.u, uG: { value: new THREE.Color() } }, vertexShader: 'out vec3 d; void main(){ d=position; gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.); }', fragmentShader: `in vec3 d; out vec4 o; uniform vec3 uG; ${SKY_LOOKUP} void main(){ vec3 n=normalize(d); vec3 s=skyColor(normalize(vec3(n.x,max(n.y,.01),n.z))); o=vec4(min(mix(uG,s,smoothstep(-.12,.02,n.y)),vec3(12.)),1.); }` })); ps.add(dome);
  return { sun,
    refresh(ground = [.10, .12, .12]) { const m = Math.max(env.sunColor.r, env.sunColor.g, env.sunColor.b, 1e-4); sun.color.copy(env.sunColor).multiplyScalar(1 / m); sun.intensity = m; const k = (m * env.sunDir.y + env.ambient.g) / Math.PI; dome.material.uniforms.uG.value.setRGB(ground[0] * k, ground[1] * k, ground[2] * k); const old = rt; rt = pm.fromScene(ps, 0, .1, 100); scene.environment = rt.texture; scene.environmentIntensity = env.night ? 3.0 : 2.5; if (old) old.dispose(); },
    follow(p) { sun.target.position.copy(p); sun.position.copy(p).addScaledVector(env.sunDir, 90); sun.target.updateMatrixWorld(); } };
}

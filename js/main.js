import * as THREE from '../vendor/three.module.min.js';
import { Environment } from './env.js';
import { World } from './world.js';
import { Pipeline, QUALITY } from './pipeline.js';
import { Models } from './models.js';
import { lightRig } from './light.js';
import { Particles, makePlumes } from './fx.js';
import { AIR } from './models.js';
import { Input } from './input.js';
import { Game, padFor } from './game.js';
import { Hud } from './hud.js';
import { Audio } from './audio.js';
import { UI } from './ui.js';
import { MISSIONS, UNLOCK, skirmish } from './story.js';
import { load, store } from './save.js';
const $ = id => document.getElementById(id);
const loadUi = (t, k) => { $('load').classList.remove('off'); if (t) $('load').querySelector('p').textContent = t; $('load').querySelector('i').style.width = (k * 100) + '%'; };
const nextFrame = () => new Promise(r => { let d = 0; const f = () => { if (!d++) r(); }; requestAnimationFrame(f); setTimeout(f, 60); });

class App {
  async boot() {
    this.save = load(); const S = this.save.settings; let r; try { r = this.r = new THREE.WebGLRenderer({ canvas: $('gl'), antialias: false, reversedDepthBuffer: !/[?&]std\b/.test(location.search), powerPreference: 'high-performance', stencil: false }); } catch { loadUi('This browser could not start WebGL 2. Try a current version of Chrome, Edge, Firefox or Safari.', 0); return; }
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = true; loadUi('Mixing sky', .1); await nextFrame();
    this.camera = new THREE.PerspectiveCamera(62, 1, 1, 150000); this.scene = new THREE.Scene(); this.env = new Environment(r); this.world = new World(r, this.scene, this.env, this.camera); this.pipe = new Pipeline(r, this.env, this.scene, this.camera); this.models = new Models(r, this.env); this.light = lightRig(r, this.scene, this.env);
    this.pipe.setQuality(S.quality); this.audio = new Audio(S); this.fx = new Particles(this.pipe, this.env, QUALITY[S.quality].particles); this.input = new Input($('gl')); this.hud = new Hud({ canvas: $('hud'), radio: $('radio'), choice: $('choice') }); this.hud.audio = this.audio; this.hud.onChoice = id => { this.game.choice = id; this.input.lock(); };
    this.game = new Game({ scene: this.scene, camera: this.camera, env: this.env, world: this.world, pipe: this.pipe, models: this.models, fx: this.fx, audio: this.audio, hud: this.hud }); this.ui = new UI(this); this.state = 'menu'; this.applySettings(); this.heroT = 0; this.hz = 0;
    await this.build({ biome: 'isles', time: 'gold', weather: 'scattered' }, []); this.refreshHero(); this.ui.title(); this.last = performance.now(); requestAnimationFrame(t => this.loop(t)); setTimeout(() => $('load').classList.add('off'), 250);
    addEventListener('resize', () => { this.pipe.resize(); this.hud.resize(); }); document.addEventListener('visibilitychange', () => { if (document.hidden) this.pause(); }); addEventListener('blur', () => this.pause()); document.addEventListener('pointerlockchange', () => { if (!this.input.locked && this.state === 'play' && !this.hud.choices && this.hadLock) this.pause(); this.hadLock = this.input.locked; });
    addEventListener('keydown', e => { if (e.code === 'Escape' || e.code === 'KeyP') { if (this.state === 'play') this.pause(); else if (this.state === 'pause' && !e.repeat) this.resume(); } if (this.hud.choices) { const i = { Digit1: 0, Digit2: 1 }[e.code]; if (i !== undefined) this.hud.pick(this.hud.choices[i][0]); } });
    $('gl').addEventListener('webglcontextlost', e => { e.preventDefault(); loadUi('The graphics driver reset. Reload the page to keep flying.', 0); });
  }
  applySettings(k) { const S = this.save.settings; if (k === 'quality') { this.pipe.setQuality(S.quality); this.pipe.particleScene.remove(this.fx.mesh); this.fx = this.game.fx = new Particles(this.pipe, this.env, QUALITY[S.quality].particles); } const q = QUALITY[S.quality]; this.world.treeCount = q.trees; this.light.sun.shadow.mapSize.set(q.shadow, q.shadow); if (this.light.sun.shadow.map) { this.light.sun.shadow.map.dispose(); this.light.sun.shadow.map = null; } this.pipe.targetFps = Math.min(S.fps, 120); this.pipe.blur = S.blur; this.audio.volumes(); this.hud.resize(); }
  // World builds share one heightfield, so they run strictly one after another.
  build(m, pads, quiet) { return this.queue = (this.queue || Promise.resolve()).catch(() => {}).then(() => this.buildNow(m, pads, quiet)); }
  async fadeTo(v) { const a = this.pipe.fade, t0 = performance.now(); for (let k = 0; k < 1;) { await nextFrame(); k = Math.min(1, (performance.now() - t0) / 180); this.pipe.fade = a + (v - a) * k; } }
  // Live backdrop for the skirmish screen. Rapid changes collapse to the latest choice.
  async previewEnv(o) {
    this.want = { ...o }; if (this.previewing) return; this.previewing = true;
    try { while (this.want && this.state === 'menu') { const w = this.want; this.want = null; if ([w.biome, w.time, w.weather, '[]'].join() === this.key) continue; this.ui.envStatus('Changing location'); await this.fadeTo(0); if (this.state === 'menu') { await this.build(w, [], true); this.hy = 0; } await this.fadeTo(1); } }
    finally { this.pipe.fade = 1; this.previewing = false; this.want = null; this.ui.envStatus(''); }
  }
  async buildNow(m, pads, quiet) { const key = [m.biome, m.time, m.weather, JSON.stringify(pads)].join(); if (key === this.key) return; this.state2 = 'load'; this.env.set(m.time, m.weather); await this.world.generate(m.biome, pads, k => { if (!quiet || this.state === 'load') loadUi('Raising terrain', k); }); this.key = key; this.env.update(0, 1000); this.light.refresh({ canyon: [.30, .19, .12], arctic: [.55, .6, .68] }[m.biome]); this.pipe.reset = true; this.state2 = null; }
  // ---------- menu backdrop ----------
  refreshHero() { if (this.hero) this.scene.remove(this.hero); const L = this.save.loadout; this.hero = this.models.aircraft(L.air, L.skin, true); this.plume = makePlumes(AIR[L.air].nozzles); this.hero.add(this.plume); this.scene.add(this.hero); this.hero.visible = this.state !== 'play' && this.state !== 'pause'; }
  preview(skin) { const L = this.save.loadout, k = L.skin; L.skin = skin; this.refreshHero(); L.skin = k; }
  showcase(on) { this.shop = on; if (!on) this.refreshHero(); }
  toMenu() { if (this.state !== 'menu') { this.game.clear(); this.pipe.reset = true; } this.state = 'menu'; this.input.active = false; this.input.showTouch(false); document.exitPointerLock?.(); $('hud').hidden = true; $('radio').hidden = true; $('choice').hidden = true; this.hud.choices = null; this.pipe.grey = this.pipe.hurt = 0; this.audio.mood = 'menu'; this.audio.level = .3; this.audio.engine(null, false); if (this.hero) this.hero.visible = true; }
  menuCam(dt) {
    this.heroT += dt; const t = this.heroT, h = this.hero; this.hz -= dt * 190; if (this.hz < -15000) this.hz = 15000; const x = 0, base = Math.max(900, this.world.surface(x, this.hz - 500) + 420, this.world.surface(x, this.hz) + 420); this.hy = this.hy ? this.hy + (base - this.hy) * Math.min(1, dt * .8) : base; const bank = Math.sin(t * .23) * .22; h.position.set(x, this.hy + Math.sin(t * .5) * 2, this.hz); h.rotation.set(Math.sin(t * .4) * .03, 0, bank);
    const narrow = innerWidth < 900; const a = this.shop ? 2.5 + t * .16 : 2.35 + Math.sin(t * .07) * .55, R = (this.shop ? 24 : 23) * AIR[this.save.loadout.air].len / 15, H = this.shop ? 6.5 : 2.2 + Math.sin(t * .11) * 2.6; const c = this.camera; c.fov = narrow ? 64 : 44; c.updateProjectionMatrix(); const p = h.position; c.position.set(p.x + Math.sin(a) * R, p.y + H, p.z - Math.cos(a) * R); const f = new THREE.Vector3().copy(p).sub(c.position).normalize(), r = new THREE.Vector3(-f.z, 0, f.x).normalize(); const side = narrow ? 0 : (this.shop || this.ui.el.querySelector('.panel:not(.left)') ? 1 : this.ui.el.querySelector('.panel.left') ? -1.6 : -1) * R * .24; c.lookAt(p.x + r.x * side, p.y + (this.ui.el.querySelector('.dlg') ? -3 : 0), p.z + r.z * side); c.updateMatrixWorld(); const u = this.plume.userData.mat.uniforms; u.uP.value = .32; u.uTime.value = t; return p; }
  prepare(m) { this.toMenu(); this.pending = m; }
  async start(m) {
    this.state = 'load'; this.ui.clear(); this.input.showTouch(false); this.audio.init(); loadUi('Raising terrain', 0); this.game.clear(); this.fx.clear(); const pads = [...(m.extra || []), ...m.phases.flatMap(p => p.spawn || [])].map(padFor).filter(Boolean); await nextFrame(); await this.build(m, pads); loadUi('Launching', 1); await nextFrame(); if (this.hero) this.hero.visible = false; $('hud').hidden = false; this.hud.resize(); this.hud.pilot = this.save.pilot; const P = (await import('./data.js')).PILOTS; this.hud.reset(P[this.save.pilot].call); this.save.loadout.ords = this.ui.ords(); this.game.start(m, this.save); this.audio.mood = m.time === 'night' || m.id === 'white' ? 'dark' : m.id === 'lastlight' ? 'end' : 'fight'; this.state = 'play'; this.input.active = true; this.input.showTouch(true); this.input.k.clear(); this.endT = 0; this.pipe.reset = true; this.input.lock(); if (!this.save.done.quals && m.id === 'quals') this.game.message('TAKE THE STICK'); this.last = performance.now(); this.pipe.frameMs = 1000 / this.pipe.targetFps; setTimeout(() => $('load').classList.add('off'), 120);
  }
  launch(m) { this.start(m); } skirmish(o) { this.start(skirmish(o)); }
  pause() { if (this.state !== 'play' || this.game.over) return; this.state = 'pause'; this.input.active = false; this.input.showTouch(false); document.exitPointerLock?.(); this.audio.engine(null, false); this.ui.pause(); }
  resume() { if (this.state !== 'pause') return; this.ui.clear(); this.state = 'play'; this.input.active = true; this.input.showTouch(true); this.input.lock(); this.last = performance.now(); }
  end() {
    const G = this.game, m = G.mission, s = this.save, o = G.over, st = G.stats; this.state = 'over'; this.input.active = false; this.input.showTouch(false); document.exitPointerLock?.(); this.audio.engine(null, false); $('hud').hidden = true; $('radio').hidden = true; let pay = 0, grade = '', gift = '';
    if (m.skirmish) { st.wave = G.phase + 1; pay = st.kills * 60; s.best = Math.max(s.best || 0, st.wave); } else if (o.win) { const score = 100 - Math.min(40, st.dmg * .35) - Math.max(0, st.t - 420) * .05 + Math.min(20, (st.kills + st.ground) * 1.2); grade = score > 105 ? 'S' : score > 92 ? 'A' : score > 76 ? 'B' : 'C'; const first = !s.done[m.id]; pay = Math.round(m.pay * (first ? 1 : .4) * { S: 1.4, A: 1.2, B: 1, C: .85 }[grade]) + (st.kills + st.ground) * 40; const rank = 'SABC'; if (first || rank.indexOf(grade) < rank.indexOf(s.done[m.id])) s.done[m.id] = grade; const U = UNLOCK[m.unlock]; if (U && !s.own[U[0]].includes(U[1])) { s.own[U[0]].push(U[1]); gift = U[2]; } if (m.outroFor) s.ending = G.choice; } else pay = st.kills * 15;
    s.credits += pay; store(s); this.audio.play(o.win ? 'win' : 'lose'); this.audio.level = .1; if (o.win && !m.skirmish) { this.ui.mi = MISSIONS.indexOf(m); const lines = m.outroFor ? m.outroFor(G) : m.outro; const last = !!m.outroFor; const old = this.ui.after; this.ui.after = () => { this.ui.after = old; this.toMenu(); this.ui.talk(lines, m, () => last ? this.ui.credits() : this.ui.brief(this.ui.mi + 1), 'Skip'); }; this.ui.toHangar = () => { delete this.ui.toHangar; this.toMenu(); this.ui.ret = 'title'; this.ui.inH = true; this.ui.hangar('air'); }; } this.ui.debrief(m, o.win, o.why, st, pay, grade, gift);
  }
  loop(t) {
    requestAnimationFrame(q => this.loop(q)); const cap = this.save.settings.fps, el = t - this.last; if (el < 1000 / cap - 2.5 || document.hidden || this.state === 'load' || this.state2 === 'load') return; this.last = t; const c0 = performance.now(); this.step(el); this.cpuMs = (this.cpuMs || 5) * .95 + (performance.now() - c0) * .05;
  }
  step(el) {
    const dt = Math.min(.05, el / 1000), G = this.game, S = this.save.settings; this.audio.fps = el; let focus;
    if (this.state === 'menu') { this.env.update(dt, this.camera.position.y); focus = this.menuCam(dt); this.fx.update(dt); }
    else { const play = this.state === 'play' || this.state === 'over'; const inp = this.input.poll(); if (play) { if (inp.hit('PadStart')) { this.pause(); } const sub = dt > .026 ? 2 : 1; for (let i = 0; i < sub; i++) { G.update(dt / sub, inp, S); if (i === 0) { const h = inp.hit; inp.hit = () => false; inp.mx = inp.my = inp.wheel = 0; } } this.fx.update(dt); G.camera3(dt, inp, S); this.env.update(dt, this.camera.position.y); this.hud.radioTick(dt, this.audio, this.state === 'over'); if (this.state === 'play') { this.hud.draw(G, dt, S); this.audio.engine(G.player, G.player.alive, G.player.firing); const foes = G.units.filter(u => u.alive && u.team === 1 && !u.inert && u.pos.distanceToSquared(G.player.pos) < 3.6e7).length; this.audio.level += ((foes ? .55 + Math.min(.45, foes * .08) : .15) - this.audio.level) * dt * .5; if (G.over && (this.endT += dt) > (G.over.win ? 5 : 3.2)) this.end(); } } focus = G.player.pos; }
    this.light.follow(focus); this.world.update(); this.pipe.render(this.state === 'pause' ? 1 : dt); this.pipe.govern(el);
  }
}
const app = window.KL = new App(); app.boot().catch(e => { console.error(e); loadUi('Something broke while starting: ' + e.message, 0); });

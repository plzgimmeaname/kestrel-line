import * as THREE from '../vendor/three.module.min.js';
import { AIR, ringGate } from './models.js';
import { FX, makePlumes } from './fx.js';
import { GUNS, ORDS, PILOTS, DIFF } from './data.js';
import { canyonX } from './world.js';

const V3 = THREE.Vector3, Q = THREE.Quaternion, clamp = (v, a, b) => v < a ? a : v > b ? b : v, lerp = (a, b, t) => a + (b - a) * t, damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt)), rnd = (a = 1, b) => b === undefined ? Math.random() * a : a + Math.random() * (b - a);
const t1 = new V3(), t2 = new V3(), t3 = new V3(), t4 = new V3(), tq = new Q(), UP = new V3(0, 1, 0), X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);
export const hdgVec = (h, o = new V3()) => o.set(Math.sin(h * Math.PI / 180), 0, -Math.cos(h * Math.PI / 180));
const GROUND = { // hp, radius, label, pad radius
  sam: [70, 13, 'SAM', 90], aaa: [50, 11, 'AAA', 80], radar: [150, 24, 'RADAR', 130], tower: [140, 40, 'RELAY', 100], hangar: [120, 26, 'HANGAR', 150], depot: [130, 32, 'DEPOT', 150], runway: [1e9, 10, 'AIRFIELD', 900], city: [1e9, 10, 'CITY', 800], lighthouse: [600, 28, 'CAPE SORROW', 160] };
const SHIPS = { destroyer: [420, 60, 'DESTROYER', [11, 26, 76]], carrier: [2600, 120, 'PERPETUA', [38, 40, 160]] };
export const padFor = s => GROUND[s.t] ? { x: s.at[0], z: s.at[1], r: GROUND[s.t][3] } : SHIPS[s.t] ? { x: s.at[0], z: s.at[1], r: 700, sea: true } : null;

class Unit {
  constructor(game, o) { Object.assign(this, { game, team: 1, hp: 100, radius: 9, alive: true, pos: new V3(), vel: new V3(), q: new Q(), spd: 0, flash: 0 }, o); this.maxHp = this.hp; }
  hitSeg(a, b) { // segment vs box or sphere
    if (this.box) { tq.copy(this.q).invert(); const p = t1.copy(a).sub(this.pos).applyQuaternion(tq), d = t2.copy(b).sub(this.pos).applyQuaternion(tq).sub(p); let t0 = 0, tm = 1; const c = this.boxC || 0; for (const [ax, i] of [['x', 0], ['y', 1], ['z', 2]]) { const lo = -this.box[i] + (i === 1 ? c : 0), hi = this.box[i] + (i === 1 ? c : 0); if (Math.abs(d[ax]) < 1e-6) { if (p[ax] < lo || p[ax] > hi) return false; continue; } let u = (lo - p[ax]) / d[ax], v = (hi - p[ax]) / d[ax]; if (u > v) [u, v] = [v, u]; t0 = Math.max(t0, u); tm = Math.min(tm, v); if (t0 > tm) return false; } return true; }
    const d = t1.copy(b).sub(a), l = d.lengthSq(); const t = l ? clamp(t2.copy(this.pos).sub(a).dot(d) / l, 0, 1) : 0; return t2.copy(a).addScaledVector(d, t).distanceToSquared(this.pos) < this.radius * this.radius;
  }
  fwd(o = new V3()) { return o.set(0, 0, -1).applyQuaternion(this.q); }
}

class Aircraft extends Unit {
  constructor(game, o) {
    const s = AIR[o.type]; super(game, { kind: 'air', hp: s.hp, radius: s.big ? 16 : s.drone ? 6 : 8, spec: s, name: s.name, ...o, hp: o.hp || s.hp });
    this.mesh = game.models.aircraft(o.type, o.skin, !!o.player); this.plumes = makePlumes(s.nozzles, 1, s.drone ? [.2, .8, 1] : undefined); this.mesh.add(this.plumes); game.scene.add(this.mesh);
    this.av = new V3(); this.thr = .65; this.ctrl = { pitch: 0, roll: 0, yaw: 0, brake: false, boost: false }; this.spd = o.speed || 240; this.g = 1; this.trail = 0; this.flares = o.player ? 12 : 3; this.flareT = 0; this.ai = { t: rnd(1), state: 'go', gun: 0, msl: rnd(5, 11), jink: 0 }; this.skill = o.skill ?? .6; this.dirV = new V3(); this.fwd(this.dirV); this.f = new V3();
    if (s.big && o.type !== 'colossus') this.box = o.type === 'heavy' ? [21, 5, 21] : [19, 5, 19]; if (o.type === 'colossus') { this.box = [30, 14, 100]; this.radius = 90; }
    this.vel.copy(this.dirV).multiplyScalar(this.spd); this.steerDir = new V3().copy(this.dirV);
  }
  fly(dt) {
    const s = this.spec, c = this.ctrl, m = this.mod || {}, f = this.fwd(this.f); const corner = s.max * .55, v = this.spd;
    let eff = clamp((v - s.min * .55) / (corner - s.min * .55), .12, 1) * (v > corner ? clamp(1 - (v - corner) / (s.boost * 2.6), .66, 1) : 1); if (c.brake) eff *= s.tvc ? 1.45 : 1.18;
    const pr = s.pitch * (m.pitch || 1) * eff * (c.pitch < 0 ? .55 : 1);
    this.av.x = damp(this.av.x, clamp(c.pitch, -1, 1) * pr, 5.5, dt); this.av.z = damp(this.av.z, -clamp(c.roll, -1, 1) * s.roll * clamp(eff * 1.3, .3, 1), 7, dt); this.av.y = damp(this.av.y, -clamp(c.yaw, -1, 1) * s.yaw * eff, 4, dt);
    const stall = v < s.min; if (stall) { t1.set(0, -1, 0).applyQuaternion(tq.copy(this.q).invert()); this.av.x += clamp(t1.y, -1, 1) * (s.min - v) / s.min * 3.4 * dt * (t1.z > 0 ? 1 : 1); }
    this.q.multiply(tq.setFromAxisAngle(X, this.av.x * dt)).multiply(tq.setFromAxisAngle(Z, this.av.z * dt)).multiply(tq.setFromAxisAngle(Y, this.av.y * dt)).normalize(); this.fwd(f);
    const boost = c.boost && (this.fuel === undefined || this.fuel > 0); this.boosting = boost; const want = boost ? s.boost : lerp(s.min * .95, s.max, this.thr); const slip = 1 - this.dirV.dot(f);
    this.spd += (want - v) * (want > v ? .42 * s.accel : .24) * dt - f.y * 9.8 * 1.15 * dt - Math.abs(this.av.x) * v * .10 * dt - slip * v * .9 * dt; if (c.brake) this.spd -= (55 + v * .16) * dt; this.spd = Math.max(this.spd, 30);
    this.dirV.lerp(f, 1 - Math.exp(-s.grip * (c.brake && s.tvc ? .45 : 1) * dt)).normalize(); this.vel.copy(this.dirV).multiplyScalar(this.spd); if (stall) this.vel.y -= (s.min - v) * .6; this.pos.addScaledVector(this.vel, dt); this.stalled = stall;
    this.g = damp(this.g, 1 + this.av.x * this.spd / 9.8 * .22, 5, dt);
  }
  // Shared instructor: turns a desired world direction into stick input. Used by mouse aim and every AI pilot.
  steer(dir, agg = 1) {
    tq.copy(this.q).invert(); const l = t1.copy(dir).applyQuaternion(tq); const off = Math.acos(clamp(-l.z, -1, 1)); const c = this.ctrl; t2.set(1, 0, 0).applyQuaternion(this.q); t3.set(0, 1, 0).applyQuaternion(this.q);
    const level = t3.y < -.2 ? Math.sign(t2.y || 1) * .8 : t2.y * 1.3; const want = Math.atan2(l.x, l.y); const k = clamp((off - .035) / .13, 0, 1); c.roll = clamp(lerp(level, want * 1.5, k) - this.av.z * -.12, -1, 1);
    const pe = Math.atan2(l.y, Math.max(.02, -l.z)), align = clamp(Math.cos(want) * 1.4, -.35, 1); c.pitch = clamp(off > .12 ? (Math.min(off, 1.2) * 4.2 * align) : pe * 6.5, -1, 1) * agg; c.yaw = clamp(Math.atan2(l.x, Math.max(.05, -l.z)) * 3, -1, 1);
  }
  visuals(dt) {
    const m = this.mesh; m.position.copy(this.pos); m.quaternion.copy(this.q); const c = this.ctrl; for (const s of m.userData.stabs) s.rotation.x = damp(s.rotation.x, clamp(-c.pitch * .3 + s.userData.s * c.roll * .16, -.4, .4) * -1, 10, dt);
    const u = this.plumes.userData.mat.uniforms; u.uP.value = damp(u.uP.value, this.boosting ? 1 : this.thr * .22, 6, dt); u.uTime.value = this.game.time; u.uG.value = this.game.env.night ? .4 : 1;
    const cd = this.pos.distanceTo(this.game.camera.position); if (!this.player) m.scale.setScalar(this.spec.big ? 1 : 1 + clamp((cd - 250) / 1100, 0, 1.5)); const near = cd < 3000; // distant fighters are drawn larger so they stay readable
    if (near) { this.trail += dt; if (this.g > 4.2 && this.trail > .012 && !this.spec.big) { this.trail = 0; const w = this.spec.drone ? 3 : 5.2; for (const sx of [1, -1]) { t1.set(sx * w, 0, 2.5).applyQuaternion(this.q).add(this.pos); this.game.fx.emit(FX.VAPOR, t1.x, t1.y, t1.z, 0, 0, 0, 1.1, .8, 2.2); } } }
    if (this.hp < this.maxHp * .4 && near) { this.smk = (this.smk || 0) + dt; if (this.smk > .045) { this.smk = 0; t1.set(0, 0, this.spec.big ? 10 : 6).applyQuaternion(this.q).add(this.pos); this.game.fx.emit(this.hp < this.maxHp * .2 ? FX.BLACK : FX.SMOKE, t1.x, t1.y, t1.z, this.vel.x * .1, this.vel.y * .1, this.vel.z * .1, 2.4, 1.4, 7); if (this.hp < this.maxHp * .2) this.game.fx.emit(FX.FIRE, t1.x, t1.y, t1.z, this.vel.x * .7, this.vel.y * .7, this.vel.z * .7, .4, 1.2, 2.4); } }
  }
}

export class Game {
  constructor(ctx) { Object.assign(this, ctx); this.units = []; this.bullets = []; this.missiles = []; this.time = 0; this.camQ = new Q(); this.shake = 0; this.camMode = 0; this.mission = null; this.running = false; this.fovK = 0; this.gate = null; this.timers = []; this.camPos = new V3(); this.events = {}; }
  clear() { for (const u of this.units) this.scene.remove(u.mesh); for (const m of this.missiles) this.scene.remove(m.mesh); if (this.gate) this.scene.remove(this.gate); this.gate = null; this.units = []; this.bullets = []; this.missiles = []; this.timers = []; this.fx.clear(); this.player = null; this.target = null; this.running = false; }
  start(mission, save) {
    this.clear(); this.mission = mission; this.save = save; this.time = 0; this.phase = -1; this.over = null; this.stats = { kills: 0, ground: 0, shots: 0, hits: 0, dmg: 0, t: 0 }; this.diff = DIFF[save.settings.difficulty] || DIFF.pilot; const L = save.loadout, P = PILOTS[save.pilot], s = mission.start;
    const p = this.player = new Aircraft(this, { type: L.air, skin: L.skin, team: 0, player: true, speed: s.speed || 250, name: P.call, mod: P.mod, q: new Q().setFromAxisAngle(UP, -s.hdg * Math.PI / 180) }); { const x = s.canyon ? canyonX(s.z) : s.x, g = this.world.surface(x, s.z); p.pos.set(x, s.agl ? g + s.agl : Math.max(s.alt, g + 250), s.z); if (s.canyon) p.q.setFromUnitVectors(new V3(0, 0, -1), t1.set(canyonX(s.z - 700) - x, 0, -700).normalize()); p.fwd(p.dirV); } this.units.push(p);
    p.fuel = 1; p.heat = 0; p.gun = GUNS[L.gun]; p.gunId = L.gun; p.ords = L.ords.slice(0, p.spec.slots).filter(o => ORDS[o]).map(id => ({ id, ...ORDS[id], n: Math.round(ORDS[id].ammo * (ORDS[id].multi || ORDS[id].swarm || ORDS[id].dumb ? 1 : (P.mod.ammo || 1))), t: 0 })); p.oi = 0; p.lock = 0; p.charge = 0; p.regen = 0;
    this.camQ.copy(p.q); this.camUp = p.q.clone(); this.camPos.copy(p.pos); this.gunT = 0; this.idle = 9;
    (mission.wing || []).forEach((w, i) => { const u = this.spawnAir({ type: w.type || 'kestrel', skin: w.skin || 'fleet', team: 0, name: w.name, skill: .75, pos: p.pos.clone().add(t1.set((i % 2 ? -1 : 1) * (45 + i * 20), 8, 40 + i * 25).applyQuaternion(p.q)), hdg: s.hdg, speed: p.spd, essential: true, who: w.who }); u.hp = u.maxHp = 260; u.wingman = i + 1; });
    for (const e of mission.extra || []) this.spawn(e); this.choice = null; this.out = 0; this.streak = 0; this.exposed = 0; this.pipe.hurt = this.pipe.grey = 0; this.running = true; this.next();
  }
  spawnAir(o) { const u = new Aircraft(this, { ...o, q: new Q().setFromAxisAngle(UP, -(o.hdg || 0) * Math.PI / 180) }); u.pos.copy(o.pos); if (o.hp) u.hp = u.maxHp = o.hp; this.units.push(u); u.mesh.position.copy(u.pos); return u; }
  spawn(s) {
    const out = []; if (s.t === 'air') { const n = s.n || 1, d = hdgVec(s.hdg || 0, new V3()), r = new V3(-d.z, 0, d.x); const base = s.near ? this.player.pos.clone().addScaledVector(this.player.f, s.near[0]).add(t1.set(s.near[1] || 0, 0, s.near[2] || 0)) : new V3(s.at[0], s.at[2], s.at[1]); if (s.near) base.y = Math.max(base.y + (s.up || 0), this.world.surface(base.x, base.z) + 500);
      for (let i = 0; i < n; i++) { const k = (i + 1) >> 1, side = i % 2 ? 1 : -1; const p = base.clone().addScaledVector(r, side * k * (s.gap || 90)).addScaledVector(d, -k * (s.gap || 90)); if (!s.near) p.y = Math.max(p.y, this.world.surface(p.x, p.z) + 120); const u = this.spawnAir({ ...s, pos: p, team: s.team ?? 1, speed: s.speed || AIR[s.type].max * .65, hp: s.hp, name: s.name || AIR[s.type].name }); out.push(u); } }
    else if (GROUND[s.t]) { const [hp, r, label] = GROUND[s.t]; const u = new Unit(this, { kind: 'ground', type: s.t, team: s.team ?? 1, hp: s.hp || hp, radius: r, name: s.name || label, group: s.group, inert: hp > 1e8 }); const y = Math.max(this.world.height(s.at[0], s.at[1]), 0); u.pos.set(s.at[0], y, s.at[1]); u.mesh = this.models.structure(s.t); u.mesh.position.copy(u.pos); u.mesh.rotation.y = -(s.hdg || 0) * Math.PI / 180; this.scene.add(u.mesh); u.base = y; if (!u.inert) u.pos.y += s.t === 'tower' ? 45 : s.t === 'lighthouse' ? 18 : r * .4; if (s.t === 'tower') { u.box = [9, 60, 9]; u.boxC = 8; } this.units.push(u); u.wt = rnd(2, 5); out.push(u); }
    else if (SHIPS[s.t]) { const [hp, r, label, box] = SHIPS[s.t]; const u = new Unit(this, { kind: 'ship', type: s.t, team: s.team ?? 1, hp: s.hp || hp, radius: r, name: s.name || label, box, boxC: box[1] * .7, group: s.group, speed: s.speed ?? 9, q: new Q().setFromAxisAngle(UP, -(s.hdg || 0) * Math.PI / 180) }); u.pos.set(s.at[0], 0, s.at[1]); u.mesh = this.models.structure(s.t); u.mesh.quaternion.copy(u.q); this.scene.add(u.mesh); this.units.push(u); u.wt = rnd(2, 5); u.gt = 0; out.push(u); }
    if (s.t === 'air' && s.type === 'colossus') { const b = out[0]; b.shielded = true; b.parts = []; [-88, -62, -36, 36, 62, 88].forEach((x, i) => b.parts.push(this.part(b, 'engine', [x, 3, 24], 170, 13, 'ENGINE ' + (i + 1)))); [[-100, 11, 10], [100, 11, 10], [-44, 11, -10], [44, 11, -10], [0, 25, -26], [0, 13, 52]].forEach(p => b.parts.push(this.part(b, 'turret', p, 90, 9, 'TURRET'))); }
    return out;
  }
  part(par, type, off, hp, r, name) { const u = new Unit(this, { kind: 'part', type, team: par.team, hp, radius: r, name, parent: par, off: new V3(...off), group: 'parts-' + type }); u.mesh = type === 'turret' ? this.models.structure('turret') : new THREE.Group(); this.scene.add(u.mesh); u.wt = rnd(3, 7); u.gt = 0; this.units.push(u); return u; }

  // ---------- mission script ----------
  next() {
    const M = this.mission; const prev = M.phases[this.phase]; if (prev?.done) this.say(prev.done); for (const u of this.units) if (u.retreat && u.alive) { u.route = [u.pos.x * 4 + 9000, u.pos.z * 4 - 30000, 6000]; u.inert = true; u.group = null; } this.phase++; if (this.gate) { this.scene.remove(this.gate); this.gate = null; }
    const P = this.ph = M.phases[this.phase]; if (!P) { this.finish(true); return; } this.phT = 0; this.gi = 0; this.formT = 0; if (this.phase > 0 && this.player) { this.player.hp = Math.min(this.player.maxHp, this.player.hp + this.player.maxHp * .35); this.player.flares = 12; for (const o of this.player.ords) o.n = Math.max(o.n, Math.round(o.ammo * .5)); }
    this.phTotal = 0; for (const s of P.spawn || []) { if (s.after) this.timers.push([this.time + s.after, () => this.spawn(s)]); else this.spawn(s); } if (P.say) this.say(P.say); if (P.act) P.act(this);
    if (P.until.gates) { this.gate = new THREE.Mesh(ringGate(), new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 3.2, .7) })); this.scene.add(this.gate); this.setGate(); }
    this.phTotal = P.until.kill ? this.aliveIn(P.until.kill) + (P.spawn || []).filter(s => s.after && s.group === P.until.kill).reduce((a, s) => a + (s.n || 1), 0) : 0; this.pending = (P.spawn || []).filter(s => s.after && s.group === P.until.kill).length; this.pendT = Math.max(0, ...(P.spawn || []).filter(s => s.after).map(s => s.after)); this.hud?.objective(P.text); this.audio?.play('obj');
  }
  setGate() { const g = this.ph.until.gates[this.gi]; const y = g[2] ?? 0, x = g[0] === 'c' ? canyonX(g[1]) : g[0]; this.gate.position.set(x, g[3] ? this.world.surface(x, g[1]) + y : y, g[1]); }
  aliveIn(g) { let n = 0; for (const u of this.units) if (u.alive && u.group === g) n++; return n; }
  find(g) { return this.units.find(u => u.alive && u.group === g); }
  say(lines) { for (const [t, who, text] of lines) this.timers.push([this.time + t, () => this.hud?.radio(who, text)]); }
  script(dt) {
    for (let i = this.timers.length - 1; i >= 0; i--) if (this.timers[i][0] <= this.time) { const f = this.timers[i][1]; this.timers.splice(i, 1); f(); }
    const P = this.ph, u = P?.until, p = this.player; if (!P || this.over) return; this.phT += dt; let ok = false;
    if (u.kill) { const n = this.aliveIn(u.kill); this.progress = `${Math.max(0, this.phTotal - n - 0)}/${this.phTotal}`; ok = n === 0 && this.phT > this.pendT + .3; if (this.phT <= this.pendT) this.progress = `${n} hostile`; }
    else if (u.gates) { const g = this.gate; g.rotation.y = Math.atan2(p.pos.x - g.position.x, p.pos.z - g.position.z); this.progress = `${this.gi}/${u.gates.length}`; if (p.pos.distanceTo(g.position) < 62) { this.audio.play('gate'); this.fx.burst(FX.SPARK, g.position, 40, 90, 1, .5, .2); if (++this.gi >= u.gates.length) ok = true; else this.setGate(); } }
    else if (u.time) { this.progress = Math.max(0, Math.ceil(u.time - this.phT)) + 's'; ok = this.phT > u.time; }
    else if (u.reach) { const d = Math.hypot(p.pos.x - u.reach[0], p.pos.z - u.reach[1]); this.progress = (d / 1000).toFixed(1) + ' km'; this.way = t4.set(u.reach[0], 600, u.reach[1]).clone(); ok = d < u.reach[2]; }
    else if (u.hurt) { const b = this.find(u.hurt[0]); this.progress = b ? Math.round(b.hp / b.maxHp * 100) + '%' : ''; ok = !b || b.hp < b.maxHp * u.hurt[1]; }
    else if (u.escort) { const b = this.find(u.escort[0]); if (b) { const d = Math.hypot(b.pos.x - u.escort[1], b.pos.z - u.escort[2]); this.progress = (d / 1000).toFixed(1) + ' km to safety'; ok = d < 1500; } }
    else if (u.choice) { this.progress = ''; ok = !!this.choice; }
    if (!u.reach) this.way = null;
    if (P.ceil) { const agl = p.pos.y - this.world.surface(p.pos.x, p.pos.z); this.exposed = clamp((this.exposed || 0) + (agl > P.ceil ? dt / 7 : -dt / 4), 0, 1); if (this.exposed >= 1) { this.exposed = 0; this.hud.radio('static', 'They painted you! Missile up — get back down in the weeds!'); this.fireMissile({ pos: t1.set(p.pos.x + rnd(-3000, 3000), 900, p.pos.z - 3500).clone(), team: 1, vel: new V3(0, 100, 0) }, p, { speed: 640, turn: 1.1, dmg: 30, life: 11 }); } } else this.exposed = 0;
    for (const g of this.mission.protect || []) { const b = this.units.find(q => q.group === g); if (b && !b.alive) { this.finish(false, `${b.name} was lost.`); return; } }
    if (P.fail && P.fail(this)) return; if (ok) { if (u.kill && this.phT < 2) return; this.next(); }
  }
  finish(win, why) { if (this.over) return; this.over = { win, why, t: 0 }; }
  message(t) { this.hud?.flashText(t); }

  // ---------- weapons ----------
  shoot(u, dir, g, dmgK = 1, from) { const n = g.pellets || 1; for (let i = 0; i < n; i++) { const v = t3.copy(dir).add(t4.set(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(g.spread)).normalize().multiplyScalar(g.speed).add(u.vel); if (this.bullets.length > 700) this.bullets.shift(); this.bullets.push({ x: from.x, y: from.y, z: from.z, vx: v.x, vy: v.y, vz: v.z, t: g.life, team: u.team, dmg: g.dmg * dmgK, sp: g.splash || 0, own: u }); this.fx.emit(u.team ? FX.TRACER_E : FX.TRACER, from.x, from.y, from.z, v.x, v.y, v.z, g.life, g.dmg > 15 ? .42 : .2, .2); } }
  damage(u, d, by, at) {
    if (!u.alive || u.inert || (u.player && this.over?.win)) return; if (u.shielded) { if (by === this.player) this.hud?.hit(0); return; } if (u.team === 0 && by?.team === 0) return;
    if (u === this.player) { d *= this.diff.dmg; this.shake = Math.min(1.4, this.shake + d * .025); this.pipe.hurt = Math.min(1, this.pipe.hurt + d * .03); u.regen = 0; this.audio.play('hurt'); this.stats.dmg += d; } else if (u.essential) d *= .35;
    u.hp -= d; if (by === this.player) { this.hud?.hit(u.hp <= 0 ? 2 : 1); this.stats.hits++; } if (u.essential && u.hp < 40 && !u.player) { u.hp = Math.max(u.hp, 40); } if (u.floor && u.hp < u.maxHp * u.floor) u.hp = u.maxHp * u.floor; if (u.hp <= 0) this.kill(u, by);
  }
  kill(u, by) {
    u.alive = false; const k = u.kind === 'ship' ? 5 : u.type === 'colossus' ? 9 : u.spec?.big ? 3.4 : u.kind === 'ground' ? 2.4 : u.kind === 'part' ? 2.6 : 1; this.fx.explosion(u.pos, k, u.kind === 'air' ? u.vel : null); const d = u.pos.distanceTo(this.camera.position); this.audio.play(k > 2 ? 'bigboom' : 'boom', clamp(1 - d / 6000, .08, 1)); if (d < 500 * k) this.shake = Math.min(1.3, this.shake + (1 - d / (500 * k)) * .8);
    if (by === this.player) { if (u.kind === 'air') this.stats.kills++; else this.stats.ground++; this.hud?.killMsg(u.name); this.streak = (this.streak || 0) + 1; }
    if (u.kind === 'ground' || u.kind === 'ship') { for (let i = 0; i < 5; i++) this.timers.push([this.time + rnd(.2, 2.4), () => { const p = u.pos.clone().add(new V3(rnd(-1, 1), rnd(.2), rnd(-1, 1)).multiplyScalar(u.radius * .7)); this.fx.explosion(p, k * .4); }]); u.burn = 26; u.sink = u.kind === 'ship'; if (!u.sink) u.mesh.visible = false; }
    else if (u.kind === 'part') { u.mesh.visible = false; const b = u.parent; if (u.type === 'engine' && !b.parts.some(p => p.alive && p.type === 'engine')) { b.shielded = false; b.hp = b.maxHp = 900; } }
    else if (u.kind === 'air') { if (u.type === 'colossus') { for (const p of u.parts) if (p.alive) this.kill(p); for (let i = 0; i < 26; i++) this.timers.push([this.time + i * .22, () => { this.fx.explosion(u.pos.clone().add(new V3(rnd(-120, 120), rnd(-10, 14), rnd(-90, 90)).applyQuaternion(u.q)), rnd(1.6, 4)); this.audio.play('bigboom', .7); }]); u.fall = 9; } else if (u.player) { this.scene.remove(u.mesh); this.finish(false, this.crash ? this.crash : by ? `${by.name || 'Enemy fire'} got you.` : 'You flew into the ground.'); } else if (Math.random() < .45 || u.spec.big) u.fall = rnd(2.5, 5); else this.scene.remove(u.mesh); }
    if (this.target === u) this.target = null;
  }
  fireMissile(from, target, spec, opts = {}) {
    const mesh = this.missileMesh(); const m = { pos: from.pos.clone(), vel: from.vel.clone(), dir: opts.dir?.clone() || (from.fwd ? from.fwd() : target ? target.pos.clone().sub(from.pos).normalize() : new V3(0, 1, 0)), target, team: from.team, own: from.kind ? from : null, spd: Math.max(from.vel.length(), 120), sp: spec, t: spec.life, mesh, tr: 0, arm: opts.delay || 0 }; mesh.scale.setScalar(spec.k || 1); this.scene.add(mesh); this.missiles.push(m); if (target === this.player) this.audio.play('warn'); const d = m.pos.distanceTo(this.camera.position); this.audio.play('missile', clamp(1 - d / 4000, .05, 1)); return m;
  }
  missileMesh() { if (!this.mGeo) { const g = new THREE.CylinderGeometry(.13, .13, 2.8, 8); g.rotateX(Math.PI / 2); this.mGeo = g; this.mMat = new THREE.MeshStandardMaterial({ color: '#c9ccd0', roughness: .5, metalness: .2 }); } return new THREE.Mesh(this.mGeo, this.mMat); }
  splash(p, r, dmg, by, team) { for (const u of this.units) { if (!u.alive || u.team === team || u.inert) continue; const d = u.pos.distanceTo(p) - u.radius * .6; if (d < r) this.damage(u, dmg * clamp(1 - Math.max(0, d) / r, .15, 1), by); } }
  updateMissiles(dt) {
    for (let i = this.missiles.length - 1; i >= 0; i--) {
      const m = this.missiles[i], s = m.sp; m.t -= dt; m.arm -= dt; let boom = false, T = m.target; if (T && !T.alive) T = m.target = s.swarm ? this.nearest(m.pos, 1 - m.team, 1800) : null;
      if (s.bomb) { m.vel.y -= 9.8 * 1.6 * dt; m.pos.addScaledVector(m.vel, dt); m.dir.copy(m.vel).normalize(); }
      else { m.spd = Math.min(s.speed, m.spd + 520 * dt); if (T && m.arm <= 0) { const d = m.pos.distanceTo(T.pos), tt = d / Math.max(200, m.spd); t1.copy(T.pos).addScaledVector(T.vel, Math.min(tt, 3)).sub(m.pos).normalize(); const a = m.dir.angleTo(t1), k = Math.min(1, (s.turn * (T.spec?.stealth && m.team ? T.spec.stealth : 1)) * dt / Math.max(a, 1e-4)); m.dir.lerp(t1, k).normalize(); if (a > 1.7 && d < 900) m.target = null; } m.vel.copy(m.dir).multiplyScalar(m.spd); m.pos.addScaledVector(m.vel, dt); }
      m.mesh.position.copy(m.pos); m.mesh.lookAt(t1.copy(m.pos).add(m.dir)); m.tr += dt; const camD = m.pos.distanceTo(this.camera.position);
      if (!s.bomb && m.tr > (camD > 3500 ? .05 : .008)) { const far = camD > 3500, b = m.pos, k = s.k || 1, len = m.spd * m.tr, n = far ? 1 : Math.min(6, Math.ceil(len / (4.4 * k))); m.tr = 0; for (let j = 0; j < n; j++) { const o = 2 + len * j / n; this.fx.emit(FX.SMOKE, b.x - m.dir.x * o, b.y - m.dir.y * o, b.z - m.dir.z * o, 0, 0, 0, s.swarm ? 1.1 : 2.1, (far ? 9 : 2) * k, (far ? 16 : 6.5) * k); } this.fx.emit(FX.GLOW, b.x - m.dir.x * 1.6, b.y - m.dir.y * 1.6, b.z - m.dir.z * 1.6, m.vel.x, m.vel.y, m.vel.z, .05, 1.6 * (s.k || 1), 1); }
      const seg = t2.copy(m.pos).addScaledVector(m.vel, -dt).clone(); for (const u of this.units) { if (!u.alive || u.team === m.team || u.inert || (u === m.own)) continue; if (u.pos.distanceToSquared(m.pos) > (u.radius + 400) ** 2) continue; if (u.pos.distanceTo(m.pos) < u.radius + 7 || u.hitSeg(seg, m.pos)) { boom = true; if (!s.splash) this.damage(u, s.dmg, m.own || { name: 'A missile' }); else { this.damage(u, s.dmg * .5, m.own); } break; } }
      const gy = this.world.surface(m.pos.x, m.pos.z); if (m.pos.y < gy + 1) { boom = true; m.pos.y = gy + 1; this.dust(m.pos, 1.6 * (s.k || 1)); }
      if (boom || m.t <= 0) { if (boom) { if (s.splash) this.splash(m.pos, s.splash, s.dmg, m.own, m.team); this.fx.explosion(m.pos, s.bomb ? 3.4 : s.splash ? 1.2 : s.swarm ? .45 : .75); this.audio.play(s.bomb ? 'bigboom' : 'boom', clamp(1 - camD / 5000, .05, .9)); if (camD < 400) this.shake = Math.min(1.2, this.shake + .4); } this.scene.remove(m.mesh); this.missiles.splice(i, 1); }
    }
  }
  dust(p, k) { const sea = this.world.biome.sea && this.world.height(p.x, p.z) < 0; for (let i = 0; i < 5 * k; i++) this.fx.emit(FX.DUST, p.x + rnd(-2, 2) * k, p.y, p.z + rnd(-2, 2) * k, rnd(-6, 6) * k, rnd(12, 34) * k * (sea ? 1.3 : .8), rnd(-6, 6) * k, rnd(.8, 1.9), 1.6 * k, 7 * k); }
  updateBullets(dt) {
    const B = this.bullets, a = this._a || (this._a = new V3()), b = this._b || (this._b = new V3()); let w = 0;
    for (let i = 0; i < B.length; i++) { const o = B[i]; o.t -= dt; a.set(o.x, o.y, o.z); o.x += o.vx * dt; o.y += o.vy * dt; o.z += o.vz * dt; b.set(o.x, o.y, o.z); let dead = o.t <= 0;
      for (const u of this.units) { if (!u.alive || u.team === o.team || u.inert) continue; const R = u.radius + 60; const dx = u.pos.x - o.x, dy = u.pos.y - o.y, dz = u.pos.z - o.z; if (dx * dx + dy * dy + dz * dz > R * R + 2500) continue; if (u.hitSeg(a, b)) { this.damage(u, o.dmg, o.own); this.fx.burst(FX.SPARK, b, 4, 60, .35, .16, .05, { x: u.vel.x * .8, y: u.vel.y * .8, z: u.vel.z * .8 }); this.fx.emit(FX.GLOW, b.x, b.y, b.z, u.vel.x, u.vel.y, u.vel.z, .09, 2.2, 3); if (o.sp) this.fx.explosion(b, .35); dead = true; break; } }
      if (!dead && o.y < 3000 && o.y < this.world.surface(o.x, o.z)) { dead = true; if (Math.random() < .5) { b.y = this.world.surface(o.x, o.z); this.dust(b, o.sp ? 1.2 : .5); } if (o.sp) this.splash(b, o.sp, o.dmg, o.own, o.team); } if (!dead) B[w++] = o; } B.length = w;
  }
  flare(u) { if (u.flares <= 0 || u.flareT > 0) return; u.flares--; u.flareT = 1.1; for (let i = 0; i < 9; i++) { t1.set(rnd(-26, 26), rnd(-30, -6), rnd(5, 25)).applyQuaternion(u.q).addScaledVector(u.vel, .75); this.fx.emit(FX.FLARE, u.pos.x, u.pos.y - 2, u.pos.z, t1.x, t1.y, t1.z, rnd(1.8, 2.8), 3, 2); this.fx.emit(FX.SMOKE, u.pos.x, u.pos.y - 2, u.pos.z, t1.x, t1.y, t1.z, 3, 1, 5); } for (const m of this.missiles) if (m.target === u && m.pos.distanceTo(u.pos) < 2600 && Math.random() < .85) m.target = null; if (u.player) this.audio.play('flare'); }
  nearest(p, team, r, f) { let b = null, bd = r * r; for (const u of this.units) { if (!u.alive || u.team !== team || u.inert || u.shielded || (f && !f(u))) continue; const d = u.pos.distanceToSquared(p); if (d < bd) { bd = d; b = u; } } return b; }
  lead(from, vel, u, speed) { const r = t4.copy(u.pos).sub(from), rv = t3.copy(u.vel).sub(vel); let t = r.length() / speed; for (let i = 0; i < 3; i++) t = t2.copy(r).addScaledVector(rv, t).length() / speed; return { p: new V3().copy(u.pos).addScaledVector(rv, t), t }; }

  // ---------- player ----------
  valid(u, vs) { return u && u.alive && u.team === 1 && !u.inert && !u.shielded && (!vs || vs === 'all' || (vs === 'air' ? u.kind === 'air' : u.kind !== 'air')); }
  updatePlayer(dt, inp, set) {
    const p = this.player, P = p.mod; if (!p.alive) return; const f = p.f;
    // mouse steers a free aim point; the instructor flies the jet onto it. Direct stick input takes over while held.
    const sens = .00125 * set.sens, inv = set.invert ? -1 : 1; const stick = Math.abs(inp.pitch) + Math.abs(inp.roll) > .01;
    this.camQ.multiply(tq.setFromAxisAngle(Y, -inp.mx * sens)).multiply(tq.setFromAxisAngle(X, -inp.my * sens * inv));
    if (Math.abs(inp.mx) + Math.abs(inp.my) > .5) this.idle = 0; else this.idle += dt;
    const aim = this.aim = (this.aim || new V3()).set(0, 0, -1).applyQuaternion(this.camQ); const ang = aim.angleTo(f); if (ang > 1.15) this.camQ.slerp(tq.setFromUnitVectors(aim, t1.copy(aim).lerp(f, (ang - 1.15) / ang).normalize()).multiply(this.camQ), 1);
    if (stick) { p.ctrl.pitch = inp.pitch * inv * (set.invert ? -1 : 1); p.ctrl.roll = inp.roll; p.ctrl.yaw = inp.yaw; const k = 1 - Math.exp(-4.5 * dt); this.camQ.slerp(p.q, k); this.stickT = .35; }
    else { p.steer(aim); if (inp.yaw) p.ctrl.yaw = inp.yaw; if ((this.stickT = (this.stickT || 0) - dt) > 0) { p.ctrl.pitch *= .3; this.camQ.slerp(p.q, 1 - Math.exp(-5 * dt)); } }
    // roll the view back towards the horizon, with a hint of the aircraft's bank
    { const r = t1.set(1, 0, 0).applyQuaternion(this.camQ), u = t2.set(0, 1, 0).applyQuaternion(this.camQ), lookY = Math.abs(aim.y); const pr = t3.set(1, 0, 0).applyQuaternion(p.q); const bank = clamp(pr.y * .30, -.3, .3); const err = u.y < 0 ? Math.sign(r.y || 1) * 1.2 : r.y - bank; const a = -err * clamp(1.15 - lookY, 0, 1) * 2.4 * dt * (stick ? .35 : 1); this.camQ.multiply(tq.setFromAxisAngle(Z, a)).normalize(); }
    p.thr = clamp(p.thr + inp.thr * dt * .7 - inp.wheel * .06, 0, 1); p.ctrl.boost = inp.boost; p.ctrl.brake = inp.brake; const FK = P.fuel || 1; p.fuel = clamp(p.fuel + (p.boosting ? -dt / (9 * FK) : dt / (13 / FK)), 0, 1); if (p.fuel <= 0) p.fuelLock = true; if (p.fuel > .25) p.fuelLock = false; if (p.fuelLock) p.ctrl.boost = false;
    p.fly(dt); p.regen += dt; if (p.regen > 9 && p.hp < p.maxHp * .5) p.hp += dt * 2.2;
    // G effects
    const gl = 8 * (P.gtol || 1); p.strain = clamp((p.strain || 0) + (p.g > gl ? (p.g - gl) * .07 : -.55) * dt, 0, 1); this.pipe.grey = damp(this.pipe.grey, p.strain * .7, 3, dt);
    // targeting
    if (inp.hit('KeyT') || inp.hit('Tab') || inp.hit('KeyR')) this.cycle(aim); if (!this.valid(this.target)) { this.target = this.pick(aim, .6, 9000) || null; p.lock = 0; }
    const slot = inp.hit('Digit1') ? 0 : inp.hit('Digit2') ? 1 : inp.hit('Digit3') ? 2 : inp.hit('KeyX') ? (p.oi + 1) % Math.max(1, p.ords.length) : -1; if (slot >= 0 && slot < p.ords.length) { p.oi = slot; p.lock = 0; this.audio.play('click'); } if (inp.hit('KeyV')) this.camMode = (this.camMode + 1) % 3; if (inp.hit('KeyG')) this.flare(p); p.flareT -= dt;
    this.guns(dt, inp, aim); this.ordnance(dt, inp, f);
  }
  pick(aim, cone, range) { let b = null, bs = 1e9; for (const u of this.units) { if (!this.valid(u)) continue; const d = t1.copy(u.pos).sub(this.player.pos), l = d.length(); if (l > range) continue; const a = d.angleTo(aim); if (a > cone) continue; const s = a * 3 + l / range; if (s < bs) { bs = s; b = u; } } return b || (cone < 3 ? this.pickNear(range) : null); }
  pickNear(r) { return this.nearest(this.player.pos, 1, r); }
  cycle(aim) { const c = this.units.filter(u => this.valid(u)).map(u => ({ u, a: t1.copy(u.pos).sub(this.player.pos).angleTo(aim) + u.pos.distanceTo(this.player.pos) / 12000 })).sort((a, b) => a.a - b.a); if (!c.length) return; const first = c[0].u; this.target = first !== this.target ? first : (c[1] || c[0]).u; this.player.lock = 0; this.audio.play('click'); }
  guns(dt, inp, aim) {
    const p = this.player, g = p.gun, P = p.mod; this.gunT -= dt; const cool = (P.cool || 1) * .34; p.firing = false; if (p.hot && p.heat < .35) p.hot = false; const fire = inp.fire && !p.hot;
    this.leadP = null; if (this.target && !g.beam && !g.rail && this.target.pos.distanceTo(p.pos) < g.speed * g.life * 1.25) this.leadP = this.lead(p.pos, p.vel, this.target, g.speed).p;
    let dir = p.f; const assist = () => { const tp = this.leadP || (this.target && (g.beam || g.rail) ? this.target.pos : null); if (tp) { const d = t1.copy(tp).sub(p.pos).normalize(); const a = d.angleTo(p.f); const lim = .075; if (a < lim) return d.clone(); } return aim.angleTo(p.f) < .06 ? aim.clone() : p.f.clone(); };
    if (g.rail) { if (fire && p.heat < .6) { p.charge = Math.min(1, p.charge + dt / g.charge); if (p.charge >= 1) { dir = assist(); this.ray(p, dir, g.range, g.dmg * (P.gun || 1), FX.BEAM); p.charge = 0; p.heat += g.heat; this.audio.play('rail'); this.shake += .35; } } else p.charge = Math.max(0, p.charge - dt * 2); }
    else if (g.beam) { if (fire) { dir = assist(); this.ray(p, dir, g.range, g.dps * dt * (P.gun || 1), FX.LASER); p.heat += g.heat * dt; p.firing = true; } }
    else if (fire) { p.firing = true; while (this.gunT <= 0) { this.gunT += 1 / g.rate; dir = assist(); p.side = -(p.side || 1); const from = t1.set(g.twin ? p.side * .9 : .5, -.15, -7).applyQuaternion(p.q).add(p.pos).clone(); this.shoot(p, dir, g, P.gun || 1, from); this.fx.emit(FX.GLOW, from.x, from.y, from.z, p.vel.x, p.vel.y, p.vel.z, .045, g.dmg > 15 ? 2.4 : 1.3, .7); p.heat += g.heat; this.stats.shots++; this.audio.play(g.snd); this.shake = Math.min(this.shake + (g.dmg > 15 ? .10 : .012), .5); } } if (this.gunT < 0) this.gunT = 0;
    if (!fire || g.rail) p.heat = Math.max(0, p.heat - cool * dt); if (p.heat >= 1) { p.heat = 1; p.hot = true; this.audio.play('hot'); }
  }
  ray(u, dir, range, dmg, type) { const a = t1.set(0, -.3, -7).applyQuaternion(u.q).add(u.pos).clone(); let end = a.clone().addScaledVector(dir, range), best = null, bd = 1e12; for (const q of this.units) { if (!q.alive || q.team === u.team || q.inert) continue; if (q.hitSeg(a, end)) { const d = q.pos.distanceToSquared(a); if (d < bd) { bd = d; best = q; } } } let hit = best ? Math.sqrt(bd) : range; for (let d = 100; d < hit; d += 120) { const x = a.x + dir.x * d, y = a.y + dir.y * d, z = a.z + dir.z * d; if (y < this.world.surface(x, z)) { hit = d; best = null; this.dust(t2.set(x, y, z), type === FX.BEAM ? 2 : .4); break; } }
    end = a.clone().addScaledVector(dir, hit); this.fx.emit(type, a.x, a.y, a.z, end.x - a.x, end.y - a.y, end.z - a.z, type === FX.BEAM ? .5 : .034, type === FX.BEAM ? 1.3 : .28, .1); if (type === FX.BEAM) this.fx.emit(FX.LASER, a.x, a.y, a.z, end.x - a.x, end.y - a.y, end.z - a.z, .12, .4, .1); if (best) { this.damage(best, dmg, u); this.fx.burst(FX.SPARK, end, type === FX.BEAM ? 30 : 2, 90, .5, .2, .05); if (type === FX.BEAM) this.fx.explosion(end, .6); else this.fx.emit(FX.GLOW, end.x, end.y, end.z, best.vel.x, best.vel.y, best.vel.z, .06, 3, 4); } }
  ordnance(dt, inp, f) {
    const p = this.player, o = p.ords[p.oi]; for (const q of p.ords) q.t -= dt; this.locks = []; this.ccip = null; if (!o) return; const T = this.target;
    if (o.bomb) { let x = p.pos.x, y = p.pos.y, z = p.pos.z, vy = p.vel.y, s = .1; for (let i = 0; i < 300; i++) { vy -= 9.8 * 1.6 * s; x += p.vel.x * s; y += vy * s; z += p.vel.z * s; if (y < this.world.surface(x, z)) break; } this.ccip = new V3(x, y, z); }
    else if (!o.dumb) { const inCone = u => { const d = t1.copy(u.pos).sub(p.pos); return d.length() < o.range && d.angleTo(this.aim.angleTo(f) < .5 ? this.aim : f) < o.cone; }; if (T && this.valid(T, o.vs) && inCone(T)) { p.lock = Math.min(1, p.lock + dt / (o.lock * (p.mod.lock || 1))); if (p.lock < 1) { this.beep = (this.beep || 0) - dt; if (this.beep < 0) { this.beep = .22 - .14 * p.lock; this.audio.play('beep', .5); } } } else p.lock = Math.max(0, p.lock - dt * 2.5);
      if (p.lock >= 1) { this.locks = [T]; if (!p.wasLock) this.audio.play('locked'); if (o.multi) this.locks.push(...this.units.filter(u => u !== T && this.valid(u, o.vs) && inCone(u)).sort((a, b) => a.pos.distanceToSquared(p.pos) - b.pos.distanceToSquared(p.pos)).slice(0, o.multi - 1)); if (o.swarm) this.locks.push(...this.units.filter(u => u !== T && this.valid(u, o.vs) && inCone(u)).slice(0, 7)); } p.wasLock = p.lock >= 1; }
    if ((inp.hit('RMB') || inp.hit('Enter')) && o.t <= 0) { if (o.n <= 0) { this.audio.play('empty'); this.message('OUT OF ' + o.name.toUpperCase()); return; }
      const drop = (tgt, i, k = 0) => { t1.set((i % 2 ? 1 : -1) * 3.2, -.9, .5).applyQuaternion(p.q); const spread = o.swarm ? f.clone().add(new V3(rnd(-.5, .5), rnd(-.1, .5), rnd(-.5, .5))).normalize() : f.clone(); const m = this.fireMissile({ pos: p.pos.clone().add(t1), vel: p.vel, team: 0, kind: 'air', fwd: () => spread }, tgt, o, { delay: o.swarm ? .12 : .1 }); m.own = p; };
      if (o.bomb) { drop(null, o.n); o.n--; } else if (o.dumb) { for (let i = 0; i < Math.min(o.salvo, o.n); i++) this.timers.push([this.time + i * .06, () => { if (p.alive) { const d = drop; d(null, i); const m = this.missiles.at(-1); m.dir.copy(this.aim.angleTo(p.f) < .07 ? this.aim : p.f).add(new V3(rnd(-1, 1), rnd(-1, 1), rnd(-1, 1)).multiplyScalar(.008)).normalize(); } }]); o.n -= Math.min(o.salvo, o.n); }
      else if (o.swarm) { const L = this.locks.length ? this.locks : [this.nearest(p.pos, 1, o.range)]; for (let i = 0; i < Math.min(8, o.n); i++) this.timers.push([this.time + i * .05, () => p.alive && drop(L[i % L.length], i)]); o.n -= Math.min(8, o.n); }
      else if (this.locks.length) { this.locks.slice(0, o.n).forEach((u, i) => drop(u, i)); o.n -= Math.min(this.locks.length, o.n); } else { drop(null, o.n); o.n--; } o.t = o.cd; }
  }

  // ---------- AI ----------
  aiAir(u, dt) {
    const A = u.ai, w = this.world, p = u.pos, s = u.spec; A.t -= dt; u.flareT -= dt; const K = u.team ? this.diff.ai : 1; const dir = u.steerDir; u.ctrl.boost = false; u.ctrl.brake = false;
    if (u.follow) { const L = this.player; t1.set(70, 4, 90).applyQuaternion(L.q).add(L.pos); const d = t1.distanceTo(p); dir.copy(t1).sub(p); if (d < 400) dir.addScaledVector(L.f, 500); dir.normalize(); u.thr = clamp((L.spd - s.min) / (s.max - s.min) + (d - 60) / 500, 0, 1); u.ctrl.boost = d > 700; }
    else if (u.route) { t1.set(u.route[0], u.route[2] ?? p.y, u.route[1]); dir.copy(t1).sub(p); if (dir.length() < 700) { if (u.bomber) { u.bomber = 0; this.bombsAway(u); u.route = [p.x + u.f.x * 30000, p.z + u.f.z * 30000, 2600]; } else u.route = null; } dir.normalize(); u.thr = u.cruise ?? .6; }
    else {
      if (A.t <= 0 || !A.tgt?.alive) { A.t = rnd(2, 5); let T = null; if (u.team === 1) { T = u.prey ? this.find(u.prey) : null; if (!T) { const pl = this.player; T = pl?.alive && (Math.random() < .62 || u.ace) ? pl : this.nearest(p, 0, 14000, q => q.kind === 'air') || pl; } } else { const pt = this.target; T = pt?.kind === 'air' && Math.random() < .5 ? pt : this.nearest(p, 1, 9000, q => q.kind === 'air'); } A.tgt = T; }
      const T = A.tgt, chased = this.missiles.some(m => m.target === u && m.pos.distanceTo(p) < 1500);
      if (chased && u.flares > 0 && Math.random() < dt * 1.3 * u.skill) this.flare(u);
      if (chased) { A.jink += dt * 2.2; dir.set(Math.sin(A.jink * 1.7), Math.sin(A.jink) * .5, Math.cos(A.jink * 1.7)).applyQuaternion(tq.identity()).normalize(); u.ctrl.boost = true; }
      else if (!T) { if (u.wingman && this.player.alive) { t1.set((u.wingman % 2 ? 1 : -1) * 55, 6, 60 * u.wingman).applyQuaternion(this.player.q).add(this.player.pos); const d = t1.distanceTo(p); dir.copy(t1).sub(p); if (d < 350) dir.addScaledVector(this.player.f, 450); dir.normalize(); u.thr = clamp((this.player.spd - s.min) / (s.max - s.min) + (d - 40) / 450, 0, 1); u.ctrl.boost = d > 900 || this.player.boosting; } else { A.wa = (A.wa || rnd(6)) + dt * .12; dir.set(Math.sin(A.wa), 0, Math.cos(A.wa)); u.thr = .5; } }
      else {
        const d = T.pos.distanceTo(p); const ground = T.kind !== 'air'; if (A.state === 'ext') { if ((A.ext -= dt) < 0) A.state = 'go'; dir.copy(A.extDir); u.thr = 1; }
        else { const L = this.lead(p, u.vel, T, 950); dir.copy(L.p).sub(p).normalize(); t1.set(Math.sin(this.time * .9 + u.skill * 40), Math.cos(this.time * .7 + u.hp), Math.sin(this.time * 1.1)).multiplyScalar((1 - Math.min(1, u.skill * K)) * .085); dir.add(t1).normalize(); u.thr = clamp(d / 1500, .45, 1); u.ctrl.boost = d > 3000; if (d < 650 && T.spd < u.spd - 25) u.ctrl.brake = true;
          const off = u.f.angleTo(L.p.sub(p)); if (d < (ground ? 1500 : 1100) && off < .07) { A.burst = .5; } if (A.burst > 0 && off < .2) { A.burst -= dt; A.gun -= dt; if (A.gun <= 0) { A.gun = s.drone ? .13 : .1; const sp = { spread: .016 / Math.max(.4, u.skill * K), speed: 950, life: 1.5, dmg: u.ace ? 4 : 3 }; this.shoot(u, dir, sp, 1, t1.set(0, 0, -7).applyQuaternion(u.q).add(p).clone()); if (d < 1500) this.audio.play('gunfar', .3); } }
          A.msl -= dt * K; if (A.msl <= 0 && d > 700 && d < 4200 && off < .4 && !s.drone && this.missiles.filter(m => m.target === T).length < 2) { A.msl = rnd(11, 19) / (u.ace ? 1.7 : 1); this.fireMissile(u, T, { speed: 610, turn: .92, dmg: 30, life: 9 }); }
          if (d < (ground ? 420 : 210)) { A.state = 'ext'; A.ext = rnd(1.6, 3.4); A.extDir = u.f.clone().add(t1.set(rnd(-1, 1), rnd(.05, .6), rnd(-1, 1)).multiplyScalar(.8)).normalize(); } } }
    }
    // terrain and boundary avoidance
    let need = 0; for (const t of [1.2, 2.6, 4.2]) { const h = w.surface(p.x + u.vel.x * t, p.z + u.vel.z * t) + (s.big ? 260 : 130); const y = p.y + u.vel.y * t; if (y < h) need = Math.max(need, (h - y) / (u.spd * t * .5)); } if (need > 0) { dir.y = Math.max(dir.y, Math.min(.85, .12 + need)); dir.normalize(); } if (p.y > 7500) dir.y = Math.min(dir.y, -.15); if (Math.hypot(p.x, p.z) > 17500) { dir.x -= p.x / 17500; dir.z -= p.z / 17500; dir.normalize(); }
    u.steer(dir, .72 + .28 * Math.min(1, u.skill * K)); u.fly(dt);
    if (p.y < w.surface(p.x, p.z) + 4) { this.kill(u, null); }
  }
  aiGun(u, dt, range, o) { u.wt -= dt; const T = u.team ? (this.player.alive && this.player.pos.distanceTo(u.pos) < range ? this.player : this.nearest(u.pos, 0, range, q => q.kind === 'air')) : this.nearest(u.pos, 1, range, q => q.kind === 'air'); if (!T) return; const d = T.pos.distanceTo(u.pos); const from = t4.copy(u.pos).add(t1.set(0, o.y || 8, 0)).clone(); const agl = T.pos.y - this.world.surface(T.pos.x, T.pos.z);
    if (o.msl && u.wt <= 0 && d > 900 && (agl > 90 || u.kind === 'ship') && this.missiles.filter(m => m.target === T && m.team === u.team).length < 2) { u.wt = rnd(9, 15) / (u.team ? this.diff.ai : 1); this.fireMissile({ pos: from, vel: new V3(0, 90, 0), team: u.team, kind: u.kind, name: u.name }, T, { speed: 600, turn: .95, dmg: 28, life: 11 }, { dir: T.pos.clone().sub(from).normalize().add(new V3(0, .7, 0)).normalize() }); }
    if (o.gun && d < o.gun) { u.gt = (u.gt || 0) - dt; u.bt = (u.bt ?? 0) - dt; if (u.bt < -1.6) u.bt = rnd(.8, 1.5); if (u.bt > 0 && u.gt <= 0) { u.gt = .11; const L = this.lead(from, t2.set(0, 0, 0).clone(), T, 850); this.shoot({ team: u.team, vel: new V3(), name: u.name, kind: u.kind }, L.p.sub(from).normalize(), { spread: .022, speed: 850, life: o.gun / 850 + .3, dmg: 3 }, 1, from); this.audio.play('gunfar', clamp(.4 - d / 5000, .02, .4)); } } }
  bombsAway(u) { const b = (this.mission.protect || []).map(g => this.units.find(q => q.group === g)).find(Boolean); for (let i = 0; i < 10; i++) this.timers.push([this.time + 3 + i * .16, () => { const c = b ? b.pos : u.pos, r = b ? b.radius : 400; const x = c.x + rnd(-r, r), z = c.z + rnd(-r, r); this.fx.explosion(t1.set(x, this.world.surface(x, z) + 4, z).clone(), 2.4); this.audio.play('bigboom', .5); }]); this.timers.push([this.time + 3.8, () => { if (b) this.damage(b, b.maxHp * .4, { name: 'A bomber' }); else this.finish(false, 'The bombers got through.'); }]); this.message('BOMBS AWAY'); }
  updateUnits(dt) {
    for (let i = this.units.length - 1; i >= 0; i--) { const u = this.units[i];
      if (!u.alive) { if (u.burn > 0) { u.burn -= dt; u.smk = (u.smk || 0) - dt; if (u.smk < 0) { u.smk = .16; const r = u.radius * .4; this.fx.emit(FX.BLACK, u.pos.x + rnd(-r, r), (u.base ?? u.pos.y) + 3, u.pos.z + rnd(-r, r), 3, 13, 1, 7, 5, 26); if (Math.random() < .5) this.fx.emit(FX.FIRE, u.pos.x + rnd(-r, r), (u.base ?? u.pos.y) + 2, u.pos.z + rnd(-r, r), 0, 8, 0, 1, 4, 9); } if (u.sink) { u.mesh.position.y -= dt * 1.6; u.mesh.rotateZ(dt * .012); u.mesh.rotateX(dt * .008); if (u.burn <= 0) this.scene.remove(u.mesh); } }
        else if (u.fall > 0) { u.fall -= dt; u.vel.y -= 14 * dt; if (u.type === 'colossus') { u.vel.y += 9 * dt; u.q.multiply(tq.setFromAxisAngle(Z, .05 * dt)).multiply(tq.setFromAxisAngle(X, -.035 * dt)); } else u.q.multiply(tq.setFromAxisAngle(Z, 3.4 * dt)); u.pos.addScaledVector(u.vel, dt); u.mesh.position.copy(u.pos); u.mesh.quaternion.copy(u.q); u.smk = (u.smk || 0) - dt; if (u.smk < 0) { u.smk = .035; const k = u.spec.big ? 4 : 1; this.fx.emit(FX.BLACK, u.pos.x, u.pos.y, u.pos.z, 0, 0, 0, 4, 2 * k, 10 * k); this.fx.emit(FX.FIRE, u.pos.x, u.pos.y, u.pos.z, u.vel.x * .8, u.vel.y * .8, u.vel.z * .8, .5, 2 * k, 4 * k); } if (u.pos.y < this.world.surface(u.pos.x, u.pos.z)) { u.fall = 0; this.dust(u.pos, 2.5); } if (u.fall <= 0) { this.fx.explosion(u.pos, u.spec.big ? 4 : 1.3); this.scene.remove(u.mesh); } }
        else if (!u.player && u.kind === 'air') this.units.splice(i, 1); continue; }
      if (u.kind === 'air') { if (!u.player) this.aiAir(u, dt); if (u.alive) u.visuals(dt); }
      else if (u.kind === 'ship') { u.pos.addScaledVector(u.fwd(t1), u.speed * dt); u.vel.copy(t1).multiplyScalar(u.speed); u.pos.y = Math.sin(this.time * .5 + u.wt) * .5; u.mesh.position.copy(u.pos); this.aiGun(u, dt, 5200, { y: 24, msl: u.type === 'destroyer' || this.time % 3 < 1, gun: u.type === 'destroyer' ? 1700 : 1400 }); u.wk = (u.wk || 0) - dt; if (u.wk < 0 && u.pos.distanceToSquared(this.camera.position) < 2.5e7) { u.wk = .22; t1.set(0, 1, u.box[2]).applyQuaternion(u.q).add(u.pos); this.fx.emit(FX.DUST, t1.x + rnd(-6, 6), 1, t1.z + rnd(-6, 6), 0, 2, 0, 5, 5, 16); } }
      else if (u.kind === 'ground') { if (u.type === 'sam') this.aiGun(u, dt, 5200, { y: 8, msl: 1 }); else if (u.type === 'aaa') this.aiGun(u, dt, 1900, { y: 7, gun: 1900 }); }
      else if (u.kind === 'part') { const b = u.parent; u.pos.copy(u.off).applyQuaternion(b.q).add(b.pos); u.vel.copy(b.vel); u.mesh.position.copy(u.pos); u.mesh.quaternion.copy(b.q); if (u.type === 'turret') this.aiGun(u, dt, 4200, { y: 4, gun: 1300, msl: 1 }); } }
  }
  update(dt, inp, set) {
    if (!this.running) return; this.time += dt; this.stats.t += dt; const p = this.player; if (p.alive) this.updatePlayer(dt, inp, set); this.updateUnits(dt); this.updateMissiles(dt); this.updateBullets(dt); if (!this.over) this.script(dt); else { this.over.t += dt; for (let i = this.timers.length - 1; i >= 0; i--) if (this.timers[i][0] <= this.time) { const f = this.timers[i][1]; this.timers.splice(i, 1); f(); } }
    if (p.alive) { const h = this.world.surface(p.pos.x, p.pos.z); if (this.over?.win) p.pos.y = Math.max(p.pos.y, h + 60); if (p.pos.y < h + 2.5) { p.hp = 0; this.kill(p, null); } for (const u of this.units) if (u !== p && u.alive && u.team === 1 && (u.kind === 'air' || u.kind === 'ship') && !u.follow && u.pos.distanceToSquared(p.pos) < (u.radius + 40) ** 2 && (u.box ? u.hitSeg(p.pos, t4.copy(p.pos).add(t3.set(.1, 0, 0))) : u.pos.distanceTo(p.pos) < 11)) { this.crash = `You collided with ${u.name}.`; this.damage(p, 60, u); this.crash = null; if (!u.box) this.damage(u, 80, p); }
      const r = Math.hypot(p.pos.x, p.pos.z); this.out = r > 17000 ? (this.out || 0) + dt : 0; if (this.out > 14) this.finish(false, 'You left the operating area.'); if (p.pos.y > 9000) p.pos.y = 9000; }
    this.pipe.hurt = Math.max(0, this.pipe.hurt - dt * 1.1); if (p.alive && p.hp < p.maxHp * .25) this.pipe.hurt = Math.max(this.pipe.hurt, .28 + .14 * Math.sin(this.time * 6)); this.shake = Math.max(0, this.shake - dt * 1.9);
  }
  camera3(dt, inp, set) {
    const c = this.camera, p = this.player, near = p.spec.len / 15; let q = this._cq || (this._cq = new Q()); q.copy(this.camQ);
    if (inp.look && this.target?.alive && p.alive) { t1.copy(this.target.pos).sub(p.pos).normalize(); const m = new THREE.Matrix4().lookAt(t2.set(0, 0, 0), t1, UP); q.setFromRotationMatrix(m); this.lookK = damp(this.lookK || 0, 1, 7, dt); } else this.lookK = damp(this.lookK || 0, 0, 7, dt); this._lq = this._lq || new Q().copy(q); if (this.lookK > .01) { this._lq.slerp(q, 1 - Math.exp(-9 * dt)); q.copy(this._lq); } else this._lq.copy(q);
    if (p.alive) { this.fovK = damp(this.fovK, p.boosting ? 1 : clamp((p.spd - 200) / 500, 0, .5), 2.4, dt); this.lag = damp(this.lag || 0, p.boosting ? 5 : p.ctrl.brake ? -4 : 0, 2, dt);
      if (this.camMode === 2) { c.position.set(0, .95, -4.4 * near).applyQuaternion(p.q).add(p.pos); this._nq = (this._nq || new Q().copy(p.q)); this._nq.copy(p.q); c.quaternion.copy(this.lookK > .1 ? q : p.q).slerp(q, this.lookK > .1 ? 1 : .35); p.mesh.visible = false; }
      else { p.mesh.visible = true; const D = (this.camMode ? 36 : 23) * near + this.lag, H = (this.camMode ? 9 : 5.6) * near; t1.set(0, H, D).applyQuaternion(q); c.position.copy(p.pos).add(t1); const h = this.world.surface(c.position.x, c.position.z) + 3; if (c.position.y < h) c.position.y = h; c.quaternion.copy(q); } }
    else { c.position.y = Math.max(c.position.y + 6 * dt, this.world.surface(c.position.x, c.position.z) + 30); t1.copy(p.pos); const m = new THREE.Matrix4().lookAt(c.position, t1, UP); c.quaternion.slerp(tq.setFromRotationMatrix(m), 1 - Math.exp(-3 * dt)); this.fovK = 0; }
    const sk = this.shake * this.shake * (set.shake ?? 1) + (p.boosting ? .012 : 0) * (set.shake ?? 1); if (sk > 0) { const T = this.time * 34; c.quaternion.multiply(tq.setFromEuler(new THREE.Euler(Math.sin(T * 1.1) * sk * .02, Math.sin(T * 1.3 + 2) * sk * .02, Math.sin(T * .9 + 4) * sk * .03))); }
    c.fov = 62 + this.fovK * 17; c.updateProjectionMatrix(); c.updateMatrixWorld();
  }
}

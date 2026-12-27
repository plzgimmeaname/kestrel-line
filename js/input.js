// Keyboard, mouse (pointer lock), touch and gamepad folded into one control state.
export class Input {
  constructor(canvas) {
    this.k = new Set(); this.mx = 0; this.my = 0; this.lmb = false; this.rmb = false; this.pressed = new Set(); this.canvas = canvas; this.pad = null; this.padPrev = []; this.active = false; this.wheel = 0; this.touch = new Set(); this.pitch = 0; this.roll = 0;
    addEventListener('keydown', e => { if (!this.active) return; if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault(); if (!e.repeat) this.pressed.add(e.code); this.k.add(e.code); });
    addEventListener('keyup', e => this.k.delete(e.code)); addEventListener('blur', () => { this.k.clear(); this.lmb = this.rmb = false; });
    addEventListener('mousemove', e => { if (document.pointerLockElement === canvas) { this.mx += Math.max(-120, Math.min(120, e.movementX)); this.my += Math.max(-120, Math.min(120, e.movementY)); } });
    canvas.addEventListener('mousedown', e => { if (!this.active) return; if (document.pointerLockElement !== canvas) { this.lock(); return; } if (e.button === 0) this.lmb = true; if (e.button === 2) { this.rmb = true; this.pressed.add('RMB'); } if (e.button === 1) { e.preventDefault(); this.pressed.add('KeyT'); } });
    addEventListener('mouseup', e => { if (e.button === 0) this.lmb = false; if (e.button === 2) this.rmb = false; }); canvas.addEventListener('contextmenu', e => e.preventDefault());
    addEventListener('wheel', e => { if (this.active) this.wheel += Math.sign(e.deltaY); }, { passive: true });
    this.touchControls = document.getElementById('touch-controls'); this.touchStick = document.getElementById('touch-stick'); this.touchKnob = this.touchStick.querySelector('span');
    this.touchEnabled = navigator.maxTouchPoints > 0 || matchMedia('(pointer: coarse)').matches;
    if (this.touchEnabled) this.touchControls.classList.add('available');
    this.touchStick.addEventListener('pointerdown', e => { if (!this.active) return; e.preventDefault(); this.touchStick.setPointerCapture(e.pointerId); this.stickPointer = e.pointerId; this.moveStick(e); });
    this.touchStick.addEventListener('pointermove', e => { if (e.pointerId === this.stickPointer) this.moveStick(e); });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) this.touchStick.addEventListener(name, e => { if (e.pointerId === this.stickPointer) { this.stickPointer = null; this.pitch = this.roll = 0; this.touchKnob.style.transform = ''; } });
    const aim = document.getElementById('touch-aim');
    aim.addEventListener('pointerdown', e => { if (!this.active) return; e.preventDefault(); aim.setPointerCapture(e.pointerId); this.aimPointer = e.pointerId; this.aimX = e.clientX; this.aimY = e.clientY; });
    aim.addEventListener('pointermove', e => { if (e.pointerId !== this.aimPointer) return; this.mx += e.clientX - this.aimX; this.my += e.clientY - this.aimY; this.aimX = e.clientX; this.aimY = e.clientY; });
    for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) aim.addEventListener(name, e => { if (e.pointerId === this.aimPointer) this.aimPointer = null; });
    this.touchControls.querySelectorAll('[data-touch]').forEach(button => {
      const action = button.dataset.touch, held = ['fire', 'boost', 'brake', 'throttle-up', 'throttle-down'].includes(action);
      button.addEventListener('pointerdown', e => { if (!this.active) return; e.preventDefault(); button.setPointerCapture(e.pointerId); if (held) this.touch.add(action); else this.pressed.add({ ordnance: 'RMB', flare: 'KeyG', target: 'KeyT', weapon: 'KeyX', pause: 'PadStart' }[action]); });
      const release = () => { this.touch.delete(action); };
      for (const name of ['pointerup', 'pointercancel', 'lostpointercapture']) button.addEventListener(name, release);
    });
  }
  moveStick(e) {
    const r = this.touchStick.getBoundingClientRect(), limit = r.width * .35, dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 2), x = Math.max(-limit, Math.min(limit, dx)), y = Math.max(-limit, Math.min(limit, dy));
    this.roll = x / limit; this.pitch = -y / limit; this.touchKnob.style.transform = `translate(${x}px,${y}px)`;
  }
  showTouch(visible) {
    this.touchControls.hidden = !(this.touchEnabled && visible);
    if (!visible) { this.touch.clear(); this.pitch = this.roll = 0; this.stickPointer = this.aimPointer = null; this.touchKnob.style.transform = ''; }
  }
  lock() { if (this.touchEnabled) return; try { const p = this.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch {} }
  get locked() { return document.pointerLockElement === this.canvas; }
  poll() {
    const K = this.k, dz = v => Math.abs(v) < .14 ? 0 : (v - Math.sign(v) * .14) / .86; const p = [...(navigator.getGamepads?.() || [])].find(q => q && q.connected && q.mapping === 'standard'); const b = i => p ? p.buttons[i]?.value || 0 : 0;
    const hit = (i, code) => { const on = b(i) > .5; if (on && !this.padPrev[i]) this.pressed.add(code); this.padPrev[i] = on; };
    if (p) { hit(0, 'RMB'); hit(1, 'KeyG'); hit(2, 'KeyX'); hit(3, 'KeyT'); hit(9, 'PadStart'); hit(12, 'KeyV'); hit(11, 'KeyV'); }
    const s = { pitch: this.pitch + (K.has('ArrowDown') ? 1 : 0) - (K.has('ArrowUp') ? 1 : 0), roll: this.roll + (K.has('KeyD') || K.has('ArrowRight') ? 1 : 0) - (K.has('KeyA') || K.has('ArrowLeft') ? 1 : 0), yaw: (K.has('KeyE') ? 1 : 0) - (K.has('KeyQ') ? 1 : 0), thr: (K.has('KeyW') ? 1 : 0) - (K.has('KeyS') ? 1 : 0) + (this.touch.has('throttle-up') ? 1 : 0) - (this.touch.has('throttle-down') ? 1 : 0), boost: K.has('ShiftLeft') || K.has('ShiftRight') || b(5) > .5 || this.touch.has('boost'), brake: K.has('KeyC') || b(4) > .5 || this.touch.has('brake'), fire: this.lmb || K.has('Space') || b(7) > .3 || this.touch.has('fire'), look: K.has('KeyF') || b(10) > .5, mx: this.mx, my: this.my, wheel: this.wheel };
    if (p) { s.roll += dz(p.axes[0]); s.pitch += dz(p.axes[1]); s.yaw += dz(p.axes[2]); const t = dz(-p.axes[3]); if (t) s.thr += t; s.padSteer = Math.abs(dz(p.axes[0])) + Math.abs(dz(p.axes[1])) > 0; }
    s.hit = c => this.pressed.has(c); this.mx = this.my = this.wheel = 0; const pressed = this.pressed; this.pressed = new Set(); s.hit = c => pressed.has(c); return s;
  }
}

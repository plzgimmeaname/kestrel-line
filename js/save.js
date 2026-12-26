const KEY = 'kestrel-line-v1';
const base = () => ({ credits: 500, done: {}, own: { air: ['kestrel'], skin: ['fleet'], gun: ['vulcan'], ord: ['rattler'] }, loadout: { air: 'kestrel', skin: 'fleet', gun: 'vulcan', ords: ['rattler', 'ripple', 'longbow'] }, pilot: 'wren', ending: null, best: 0, settings: { quality: 'balanced', fps: 60, blur: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : .8, shake: matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : 1, sens: 1, invert: false, sfx: .7, music: .5, difficulty: 'pilot' } });
export function load() { const b = base(); try { const s = JSON.parse(localStorage.getItem(KEY)); if (s) { return { ...b, ...s, own: { ...b.own, ...s.own }, loadout: { ...b.loadout, ...s.loadout }, settings: { ...b.settings, ...s.settings } }; } } catch {} return b; }
export function store(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }
export function wipe() { try { localStorage.removeItem(KEY); } catch {} }

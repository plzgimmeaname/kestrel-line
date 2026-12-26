export const GUNS = {
  vulcan:  { name: 'M-20 Vulcan', desc: 'Six-barrel rotary. Forgiving, relentless.', cost: 0, rate: 26, dmg: 4, speed: 1150, spread: .0045, heat: .020, life: 1.5, snd: 'gun' },
  revolver:{ name: 'Twin 27 Mauler', desc: 'Two revolver cannon. Fewer rounds, each one felt.', cost: 1200, rate: 13, dmg: 9.5, speed: 1050, spread: .0035, heat: .034, life: 1.6, twin: 1, snd: 'gun2' },
  hammer:  { name: '37mm Hammer', desc: 'Slow explosive shells. Opens ships like tins.', cost: 2200, rate: 5, dmg: 30, speed: 860, spread: .002, heat: .075, life: 2.3, splash: 14, snd: 'cannon' },
  shredder:{ name: 'Scattergun 40', desc: 'Proximity flak. Be close, be rude.', cost: 2800, rate: 3.6, dmg: 7, speed: 900, spread: .022, pellets: 9, heat: .10, life: .85, snd: 'cannon' },
  lance:   { name: 'Lance Laser', desc: 'Continuous beam. No lead required, runs hot.', cost: 5200, beam: 1, dps: 78, range: 1900, heat: .34, snd: 'laser' },
  rail:    { name: 'Longinus Railgun', desc: 'Hold to charge. One slug, no argument.', cost: 7600, rail: 1, dmg: 190, range: 6000, charge: .85, heat: .42, snd: 'rail' }
};
export const ORDS = {
  rattler: { name: 'Rattler', tag: 'IR', desc: 'Heat-seeking all-rounder.', cost: 0, ammo: 26, range: 3800, cone: .34, lock: .9, dmg: 60, speed: 700, turn: 2.1, life: 7, vs: 'all', cd: .45 },
  longbow: { name: 'Longbow', tag: 'RADAR x4', desc: 'Locks four aircraft at once, a long way out.', cost: 1500, ammo: 20, range: 9500, cone: .42, lock: 1.7, multi: 4, dmg: 52, speed: 950, turn: 1.7, life: 12, vs: 'air', cd: 1.2 },
  halberd: { name: 'Halberd', tag: 'AGM', desc: 'Heavy guided missile for ships and hard targets.', cost: 1400, ammo: 12, range: 8500, cone: .36, lock: 1.2, dmg: 190, splash: 60, speed: 560, turn: 1.4, life: 17, vs: 'ground', cd: .7, k: 1.6 },
  ripple:  { name: 'Ripple', tag: 'ROCKETS', desc: 'Unguided rockets in fours.', cost: 700, ammo: 72, salvo: 4, dmg: 40, splash: 34, speed: 780, life: 5, cd: .32, dumb: 1 },
  slab:    { name: 'Slab', tag: 'BOMB', desc: 'A tonne of falling consequence. Follow the pipper.', cost: 900, ammo: 14, dmg: 300, splash: 130, bomb: 1, life: 30, cd: .4, k: 2.4 },
  hornet:  { name: 'Hornets', tag: 'SWARM', desc: 'Eight micro-missiles that pick their own friends.', cost: 4600, ammo: 80, salvo: 8, range: 2800, cone: .6, lock: .55, dmg: 17, speed: 560, turn: 3.2, life: 5, vs: 'all', cd: 1.3, swarm: 1, k: .5 }
};
export const PILOTS = {
  wren:   { name: 'Jo Halloran', call: 'Wren', perk: 'Steady hands', perkText: 'Pulls harder and greys out later.', mod: { pitch: 1.1, gtol: 1.35 }, bio: 'Crop-duster at fourteen, test pilot at thirty. Hates being called a natural.' },
  comet:  { name: 'Idris Fall', call: 'Comet', perk: 'Heavy foot', perkText: 'Afterburner lasts 50% longer and refills faster.', mod: { fuel: 1.5 }, bio: 'Raced reno pylons for rent money. Still flies like the rent is due.' },
  ledger: { name: 'Mika Sorensen', call: 'Ledger', perk: 'Marksman', perkText: 'Guns hit 25% harder and cool faster.', mod: { gun: 1.25, cool: 1.35 }, bio: 'Counts every round. Can tell you where each one went.' },
  halfl:  { name: 'Priya Nair', call: 'Halflight', perk: 'Quick lock', perkText: 'Missiles lock 40% sooner, and she carries 25% more.', mod: { lock: .6, ammo: 1.25 }, bio: 'Night-fighter instructor. Sees the shape of a fight before it happens.' }
};
export const DIFF = { cadet: { name: 'Cadet', dmg: .45, ai: .55 }, pilot: { name: 'Pilot', dmg: .8, ai: .8 }, ace: { name: 'Ace', dmg: 1.25, ai: 1.1 } };

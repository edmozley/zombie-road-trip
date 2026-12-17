// Weapons on foot: what each one costs and does, its ammo, and its wireframe
// model. The same model is drawn in the player's hands (into the FX buffer)
// and on the turntable in the gun shop (its own little renderer), so a
// shotgun looks the same in both places.
//
// Model space: metres, +z along the barrel, +y up, +x to the LEFT (the same
// handedness as the player and the car). The origin is where the right hand
// holds it: the grip, or the middle of a grenade.
//
// Balance rules:
//  - money comes from kills (a runner is worth more than a walker)
//  - shops buy back at half price (SELL_RATE), weapons and ammo alike
//  - the dearer the gun, the better it is per pound of ammo
import * as THREE from 'three';
import { rgb } from './geo.js';

export const SELL_RATE = 0.5;
export const KILL_CASH = { walker: 10, runner: 15 };
export const START_CASH = 100;

// Ammo is bought in packs. Grenades are their own ammo: owning the "weapon"
// just means you have at least one grenade.
export const AMMO = {
  '9mm':    { name: '9mm rounds',      pack: 24, price: 20 },
  shells:   { name: 'Shotgun shells',  pack: 8,  price: 30 },
  rounds:   { name: '5.56 rounds',     pack: 60, price: 45 },
  grenades: { name: 'Hand grenades',   pack: 3,  price: 75 },
  cells:    { name: 'Power cells',     pack: 12, price: 90 },
  rifle:    { name: '.308 rounds',     pack: 10, price: 60 },
};

// kind: 'ray'     one hitscan shot (pistol, machine gun, sniper rifle);
//                 `pierce`: it goes on through that many zombies in line
//                 `scope`: hold the right mouse button to look down a scope this many times closer
//       'spread'  several pellets at once (shotgun)
//       'beam'    passes through every zombie in line (laser)
//       'throw'   a thrown grenade with a fuse and a blast
export const WEAPONS = {
  pistol: {
    name: 'Pistol', kind: 'ray', ammo: '9mm', price: 150,
    damage: 1, head: 3, cooldown: 0.22, range: 80, spread: 0,
    blurb: 'Reliable, light and quiet-ish. Two body shots drop a walker; one to the head drops anything.',
    stats: { damage: 0.3, rate: 0.45, range: 0.6, area: 0.05 },
  },
  shotgun: {
    name: 'Shotgun', kind: 'spread', ammo: 'shells', price: 450,
    pellets: 8, damage: 1, head: 2, cooldown: 0.85, range: 35, spread: 0.07, knock: 14,
    blurb: 'Pump action. Eight pellets in a cone: devastating up close, useless past a few car lengths.',
    stats: { damage: 0.9, rate: 0.15, range: 0.25, area: 0.45 },
  },
  mg: {
    name: 'Machine gun', kind: 'ray', ammo: 'rounds', price: 900,
    damage: 1, head: 2, cooldown: 0.075, range: 90, spread: 0.022,
    blurb: 'Hold the trigger and keep it there. Eats ammo, but nothing clears a street faster.',
    stats: { damage: 0.35, rate: 1, range: 0.7, area: 0.1 },
  },
  grenade: {
    name: 'Hand grenades', kind: 'throw', ammo: 'grenades', price: 0,
    damage: 99, cooldown: 0.9, range: 30, fuse: 2.2, radius: 7.5,
    blurb: 'Pull the pin, count to two, throw. Kills everything within seven metres, including you.',
    stats: { damage: 1, rate: 0.1, range: 0.35, area: 1 },
  },
  laser: {
    name: 'Laser rifle', kind: 'beam', ammo: 'cells', price: 2000,
    damage: 3, head: 3, cooldown: 0.32, range: 140, spread: 0,
    blurb: 'Military prototype, liberated from a base that no longer needs it. The beam goes through a whole queue of zombies.',
    stats: { damage: 1, rate: 0.35, range: 1, area: 0.6 },
  },
  sniper: {
    name: 'Sniper rifle', kind: 'ray', ammo: 'rifle', price: 1400,
    damage: 4, head: 8, cooldown: 1.4, range: 500, spread: 0, knock: 22, pierce: 3, scope: 6,
    blurb: 'Bolt action, with a 6x scope (hold the right mouse button). One shot drops anything, out to half a kilometre, and the round goes on through the next two in line.',
    stats: { damage: 1, rate: 0.08, range: 1, area: 0.3 },
  },
};
export const WEAPON_ORDER = ['pistol', 'shotgun', 'mg', 'grenade', 'laser', 'sniper'];

// ---------------------------------------------------------------- models
// Each model is a list of [ax, ay, az, bx, by, bz, colour] segments.
const C = {
  steel: rgb(0xd8dcf0), dark: rgb(0x8a90b0), wood: rgb(0xd0864a), gold: rgb(0xffe23c),
  olive: rgb(0x9acd32), red: rgb(0xff3b3b), laser: rgb(0xff3bd8), glow: rgb(0x3ce8ff),
};
function builder() {
  const s = [];
  const seg = (a, b, c) => s.push([a[0], a[1], a[2], b[0], b[1], b[2], c]);
  const box = (x0, y0, z0, x1, y1, z1, c) => {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
    const w = v.map(([a, , b]) => [a, y1, b]);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; seg(v[i], v[j], c); seg(w[i], w[j], c); seg(v[i], w[i], c); }
  };
  // ring of n points round the z axis at z, radius r, centred on (x, y)
  const ringZ = (x, y, z, r, n, c) => {
    const p = [];
    for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2; p.push([x + Math.cos(a) * r, y + Math.sin(a) * r, z]); }
    for (let i = 0; i < n; i++) seg(p[i], p[(i + 1) % n], c);
    return p;
  };
  // tube along z from z0 to z1
  const tube = (x, y, z0, z1, r, n, c) => {
    const a = ringZ(x, y, z0, r, n, c), b = ringZ(x, y, z1, r, n, c);
    for (let i = 0; i < n; i++) seg(a[i], b[i], c);
  };
  return { s, seg, box, ringZ, tube };
}

const MODELS = {
  pistol() {
    const { s, box, seg, tube } = builder();
    box(-0.016, 0.03, -0.05, 0.016, 0.075, 0.17, C.steel);        // slide
    tube(0, 0.052, 0.17, 0.19, 0.009, 6, C.dark);                  // muzzle
    box(-0.015, -0.1, -0.05, 0.015, 0.03, -0.005, C.dark);        // grip
    seg([0, 0.03, 0.0], [0, 0.0, 0.0], C.dark);                     // trigger guard
    seg([0, 0.0, 0.0], [0, 0.0, 0.05], C.dark);
    seg([0, 0.0, 0.05], [0, 0.03, 0.06], C.dark);
    seg([0, 0.075, 0.15], [0, 0.088, 0.15], C.gold);                // front sight
    return s;
  },
  shotgun() {
    const { s, box, seg, tube } = builder();
    tube(0.012, 0.03, 0.05, 0.72, 0.012, 6, C.steel);              // barrel
    tube(-0.012, 0.03, 0.05, 0.72, 0.012, 6, C.steel);             // second barrel
    box(-0.03, 0.0, 0.25, 0.03, 0.035, 0.42, C.wood);             // pump
    box(-0.025, -0.01, -0.12, 0.025, 0.05, 0.08, C.dark);         // receiver
    box(-0.015, -0.1, -0.08, 0.015, -0.01, -0.04, C.wood);        // grip
    // stock sweeps down and back
    seg([-0.022, 0.04, -0.12], [-0.025, 0.02, -0.48], C.wood); seg([0.022, 0.04, -0.12], [0.025, 0.02, -0.48], C.wood);
    seg([-0.022, -0.01, -0.12], [-0.025, -0.1, -0.48], C.wood); seg([0.022, -0.01, -0.12], [0.025, -0.1, -0.48], C.wood);
    box(-0.025, -0.1, -0.5, 0.025, 0.02, -0.48, C.wood);
    return s;
  },
  mg() {
    const { s, box, seg, tube } = builder();
    box(-0.025, -0.02, -0.12, 0.025, 0.06, 0.2, C.olive);         // receiver
    tube(0, 0.025, 0.2, 0.55, 0.011, 6, C.steel);                  // barrel
    for (let z = 0.24; z < 0.42; z += 0.045) tube(0, 0.025, z, z + 0.02, 0.022, 6, C.dark);   // cooling shroud fins
    box(-0.018, -0.17, 0.02, 0.018, -0.02, 0.08, C.dark);         // magazine
    seg([0, -0.17, 0.02], [0, -0.15, -0.02], C.dark);
    box(-0.015, -0.1, -0.08, 0.015, -0.02, -0.04, C.olive);       // grip
    box(-0.02, 0.06, -0.02, 0.02, 0.1, 0.1, C.dark);              // sight rail + scope
    tube(0, 0.12, -0.02, 0.1, 0.02, 6, C.dark);
    box(-0.02, -0.06, -0.42, 0.02, 0.05, -0.12, C.olive);         // stock
    return s;
  },
  grenade() {
    const { s, seg, ringZ } = builder();
    // pineapple: stacked rings with a lever and a pin ring on top
    const rings = [];
    const prof = [[-0.045, 0.018], [-0.03, 0.032], [-0.01, 0.038], [0.012, 0.038], [0.032, 0.03], [0.046, 0.016]];
    for (const [y, r] of prof) {
      const p = [];
      for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2; p.push([Math.cos(a) * r, y, Math.sin(a) * r]); }
      for (let i = 0; i < 8; i++) seg(p[i], p[(i + 1) % 8], C.olive);
      rings.push(p);
    }
    for (let k = 0; k < rings.length - 1; k++) for (let i = 0; i < 8; i++) seg(rings[k][i], rings[k + 1][i], C.olive);
    seg([0.01, 0.046, 0], [0.01, 0.07, 0], C.steel);                // fuse
    seg([0.01, 0.07, 0], [-0.04, 0.03, 0.0], C.steel);              // lever
    ringZ(0.03, 0.07, 0, 0.012, 6, C.gold);                          // pin ring
    return s;
  },
  sniper() {
    const { s, box, seg, tube, ringZ } = builder();
    box(-0.03, -0.035, -0.12, 0.03, 0.04, 0.22, C.dark);           // receiver
    tube(0, 0.01, 0.22, 1.02, 0.013, 8, C.steel);                    // the long barrel
    ringZ(0, 0.01, 1.02, 0.02, 8, C.steel); ringZ(0, 0.01, 1.07, 0.02, 8, C.steel);   // muzzle brake
    tube(0, 0.01, 1.02, 1.07, 0.02, 8, C.dark);
    box(-0.028, -0.04, 0.22, 0.028, 0.0, 0.62, C.olive);             // fore-end
    tube(0, 0.1, -0.06, 0.26, 0.022, 10, C.dark);                    // the scope
    ringZ(0, 0.1, 0.3, 0.03, 10, C.glow); tube(0, 0.1, 0.26, 0.3, 0.03, 10, C.dark);   // objective lens
    ringZ(0, 0.1, -0.1, 0.026, 10, C.dark); tube(0, 0.1, -0.1, -0.06, 0.026, 10, C.dark);
    for (const z of [0.02, 0.18]) { seg([-0.02, 0.04, z], [-0.02, 0.078, z], C.steel); seg([0.02, 0.04, z], [0.02, 0.078, z], C.steel); }   // scope rings
    seg([0, 0.122, 0.08], [0, 0.14, 0.08], C.steel); seg([0.022, 0.1, 0.08], [0.04, 0.1, 0.08], C.steel);   // turrets
    seg([-0.03, 0.02, 0.02], [-0.07, 0.0, 0.0], C.steel); ringZ(-0.075, 0.0, 0.0, 0.01, 6, C.steel);         // bolt handle
    box(-0.016, -0.1, 0.02, 0.016, -0.035, 0.1, C.dark);             // magazine
    box(-0.015, -0.12, -0.12, 0.015, -0.035, -0.07, C.dark);         // grip
    seg([-0.012, -0.05, -0.02], [-0.012, -0.07, 0.03], C.steel);     // trigger
    box(-0.028, -0.09, -0.5, 0.028, 0.05, -0.12, C.olive);           // stock
    seg([-0.028, 0.05, -0.36], [0.028, 0.065, -0.24], C.olive);      // cheek rest
    seg([-0.028, -0.09, -0.5], [0.028, 0.05, -0.5], C.dark);         // butt pad
    for (const x of [-0.02, 0.02]) seg([x, -0.04, 0.55], [x * 2, -0.06, 0.82], C.steel);   // bipod, folded
    return s;
  },
  laser() {
    const { s, box, seg, tube, ringZ } = builder();
    box(-0.035, -0.03, -0.2, 0.035, 0.07, 0.18, C.steel);         // body
    tube(0, 0.02, 0.18, 0.62, 0.016, 8, C.dark);                   // barrel
    for (let z = 0.24; z <= 0.52; z += 0.07) ringZ(0, 0.02, z, 0.04, 10, C.laser);   // focusing coils
    ringZ(0, 0.02, 0.62, 0.026, 10, C.glow);                       // emitter
    ringZ(0, 0.02, 0.645, 0.012, 8, C.glow);
    box(-0.03, 0.07, -0.08, 0.03, 0.1, 0.12, C.dark);             // top rail
    box(-0.028, -0.14, -0.04, 0.028, -0.03, 0.06, C.glow);        // power cell
    seg([-0.028, -0.085, 0.06], [0.028, -0.085, 0.06], C.glow);
    box(-0.015, -0.11, -0.12, 0.015, -0.03, -0.08, C.dark);       // grip
    box(-0.025, -0.05, -0.42, 0.025, 0.06, -0.2, C.steel);        // stock
    seg([-0.025, -0.05, -0.42], [0.025, 0.06, -0.2], C.laser);
    return s;
  },
};
const cache = {};
export function weaponModel(id) { return cache[id] || (cache[id] = MODELS[id]()); }

// A Three.js object for the shop turntable (one LineSegments, vertex colours)
export function weaponMesh(id, scale = 1) {
  const segs = weaponModel(id);
  const pos = new Float32Array(segs.length * 6), col = new Float32Array(segs.length * 6);
  segs.forEach((s, i) => {
    pos.set([s[0] * scale, s[1] * scale, s[2] * scale, s[3] * scale, s[4] * scale, s[5] * scale], i * 6);
    col.set([...s[6], ...s[6]], i * 6);
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true }));
}

// ---------------------------------------------------------------- inventory
export function newInventory() {
  return {
    cash: START_CASH,
    owned: new Set(['pistol']),
    ammo: { '9mm': 48, shells: 0, rounds: 0, grenades: 0, cells: 0, rifle: 0 },
    current: 'pistol',
  };
}
// ---- saving: the inventory to and from plain JSON ----
// Version 1. Loading checks everything, so an old, damaged or hand-edited
// save can never break the game: unknown weapons and ammo are dropped,
// numbers are clamped, and anything unreadable gives a fresh inventory.
export function inventoryToSave(inv) {
  return { v: 1, cash: inv.cash, owned: [...inv.owned], ammo: { ...inv.ammo }, current: inv.current };
}
export function inventoryFromSave(data) {
  const inv = newInventory();
  if (!data || data.v !== 1) return inv;
  const num = (n) => (Number.isFinite(n) && n >= 0 ? Math.floor(n) : 0);
  inv.cash = num(data.cash);
  if (Array.isArray(data.owned)) inv.owned = new Set(data.owned.filter((id) => WEAPONS[id] && id !== 'grenade'));
  for (const t of Object.keys(inv.ammo)) inv.ammo[t] = num(data.ammo && data.ammo[t]);
  inv.current = owns(inv, data.current) ? data.current : WEAPON_ORDER.find((id) => owns(inv, id)) || 'pistol';
  return inv;
}

// Grenades are "owned" while you have any
export function owns(inv, id) { return id === 'grenade' ? inv.ammo.grenades > 0 : inv.owned.has(id); }
export function sellPrice(id) { return Math.round(WEAPONS[id].price * SELL_RATE); }
export function ammoSellPrice(type) { return Math.round(AMMO[type].price * SELL_RATE); }

// ---------------------------------------------------------------- grenades
// Thrown grenades: a ballistic arc that bounces off the ground, a fuse, and a
// blast. Drawn into the FX buffer like everything else that moves.
export class Grenades {
  constructor(world, chunks) { this.world = world; this.chunks = chunks; this.list = []; this.blasts = []; this.pending = []; }

  // A tank shell: fast, nearly flat, and it goes off on whatever it hits
  // first - the ground, a wall, or a zombie (`near` says if one's in reach)
  fire(from, dir, speed, radius) {
    this.list.push({ x: from.x, y: from.y, z: from.z, vx: dir.x * speed, vy: dir.y * speed, vz: dir.z * speed, t: 3, spin: 0, shell: true, r: radius });
  }

  // Something big going up (a crashed helicopter): reported by the next update()
  explode(x, y, z, r) { this.pending.push({ x, y, z, r }); }

  throw(from, dir, speed = 17) {
    this.list.push({
      x: from.x, y: from.y, z: from.z,
      vx: dir.x * speed, vy: dir.y * speed + 6.5, vz: dir.z * speed,     // +6.5: a lob, not a toss
      t: WEAPONS.grenade.fuse, spin: 0,
    });
  }

  // returns blast centres that went off this frame
  update(dt, near = null) {
    const out = [];
    for (const b of this.pending) { out.push(b); this.blasts.push({ ...b, t: 0 }); }
    this.pending.length = 0;
    for (let i = this.list.length - 1; i >= 0; i--) {
      const g = this.list[i];
      if (g.shell) {
        g.t -= dt; g.vy -= 4 * dt;
        g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt;
        if (g.t <= 0 || g.y < this.world.height(g.x, g.z) + 0.2 || this.chunks.blocked(g.x, g.z) || (near && near(g.x, g.y, g.z))) {
          const b = { x: g.x, y: Math.max(g.y, this.world.height(g.x, g.z)), z: g.z, r: g.r };
          out.push(b); this.blasts.push({ ...b, t: 0 }); this.list.splice(i, 1);
        }
        continue;
      }
      g.t -= dt; g.spin += dt * 12;
      g.vy -= 22 * dt;
      g.x += g.vx * dt; g.y += g.vy * dt; g.z += g.vz * dt;
      const h = this.world.height(g.x, g.z) + 0.06;
      if (g.y < h) { g.y = h; g.vy = Math.abs(g.vy) * 0.35; g.vx *= 0.6; g.vz *= 0.6; }   // bounce, losing speed
      // walls stop it dead (it drops at the foot of the wall)
      if (this.chunks.blocked(g.x, g.z)) { g.x -= g.vx * dt; g.z -= g.vz * dt; g.vx *= -0.3; g.vz *= -0.3; }
      const R = WEAPONS.grenade.radius;
      if (g.t <= 0) { out.push({ x: g.x, y: g.y, z: g.z, r: R }); this.blasts.push({ x: g.x, y: g.y, z: g.z, r: R, t: 0 }); this.list.splice(i, 1); }
    }
    for (let i = this.blasts.length - 1; i >= 0; i--) { this.blasts[i].t += dt; if (this.blasts[i].t > 0.6) this.blasts.splice(i, 1); }
    return out;
  }

  draw(fx) {
    const model = weaponModel('grenade');
    for (const g of this.list) {
      if (g.shell) {
        // a shell is a short bright streak along its flight
        const k = 0.03;
        fx.seg(g.x, g.y, g.z, g.x - g.vx * k, g.y - g.vy * k, g.z - g.vz * k, [1, 0.85, 0.4]);
        continue;
      }
      const c = Math.cos(g.spin), s = Math.sin(g.spin);
      for (const m of model) {
        const r = (x, y, z) => [g.x + (x * c - y * s) * 2.5, g.y + (x * s + y * c) * 2.5, g.z + z * 2.5];
        const a = r(m[0], m[1], m[2]), b = r(m[3], m[4], m[5]);
        fx.seg(a[0], a[1], a[2], b[0], b[1], b[2], m[6]);
      }
    }
    // blast: an expanding fireball of rings, orange to red, fading
    for (const b of this.blasts) {
      const k = b.t / 0.6, R = (b.r || WEAPONS.grenade.radius) * (0.3 + 0.9 * Math.sqrt(k));
      const fade = 1 - k;
      const col = [1 * fade, (0.75 - 0.6 * k) * fade, 0.15 * fade];
      for (let ring = 0; ring < 5; ring++) {
        const el = (ring / 4 - 0.15) * Math.PI / 2, ry = Math.sin(el) * R, rr = Math.cos(el) * R;
        let prev = null;
        for (let i = 0; i <= 16; i++) {
          const a = i / 16 * Math.PI * 2 + ring;
          const p = [b.x + Math.cos(a) * rr, b.y + 0.5 + ry, b.z + Math.sin(a) * rr];
          if (prev) fx.seg(prev[0], prev[1], prev[2], p[0], p[1], p[2], col);
          prev = p;
        }
      }
      for (let i = 0; i < 10; i++) {
        const a = i / 10 * Math.PI * 2, L = R * 1.1;
        fx.seg(b.x, b.y + 0.3, b.z, b.x + Math.cos(a) * L, b.y + 0.3 + (i % 3) * R * 0.25, b.z + Math.sin(a) * L, col);
      }
    }
  }
}

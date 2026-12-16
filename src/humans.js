// People: other survivors, out on the streets of the towns near you - men and
// women, going about what's left of their lives.
//
// Rules:
//  - they live in towns: they turn up on town ground (not the countryside)
//    60-300 m from you, up to 22 at a time, and drift away past 420 m
//  - most POTTER: walk to somewhere nearby, stop, look about, walk on; a
//    zombie within 15 m and they run (4.6 m/s - quicker than any zombie)
//  - ARMED survivors (1 in 4, in olive, with a rifle) stand their ground and
//    shoot zombies within 40 m (about two hits in three); their kills aren't
//    yours (no cash)
//  - some are IN DISTRESS (1 in 7, at most two at a time): a red "!" bobbing
//    over their head and a red beam up into the sky, waving their arms, with
//    zombies hemming them in. Clear the zombies round them (within 12 m), walk
//    up and press E: they thank you and pay you (£150-400, sometimes ammo or
//    a first-aid kit) and go on their way - some pick up a gun and join the fight
//  - cars never hit them: anyone in the way of a moving vehicle jumps aside
//  - the nearest 6 are drawn in full (your own figure's body, in their own
//    clothes, skin, hair and shape); the rest as simple figures - level of
//    detail, like the zombies
import { rgb } from './geo.js';
import { buildParts, drawFigure } from './figure.js';
import { weaponModel } from './weapons.js';

export const PEOPLE = {
  max: 22, keep: 420, spawn: [60, 300], detail: 6, near: 30, far: 34,
  armed: 0.25, distress: 0.14, maxDistress: 2, reward: [150, 400],
  walk: 1.3, run: 4.6, sense: 15, shoot: 40, clear: 12, help: 3,
};

// ---- who they are: palettes and shapes, built once
const SKIN = [0xffdcc4, 0xe8b088, 0xc08860, 0x9a6a48];
const HAIR = [0x8a7a9a, 0x9a6a3a, 0xffe08a, 0xff7a3a, 0xc8c8d0];
const TOPS = [0xff8a00, 0xb04dff, 0xf0f0f4, 0x3cff7a, 0xffe23c, 0xff4fd8, 0x3d8bff];
const BOTTOMS = [0x3d6bff, 0x8a8aa0, 0x9a6a3a, 0x6a6a88];
function pal(top, bottom, skin, hairCol) {
  return { body: rgb(top), face: rgb(skin), trousers: rgb(bottom), boot: rgb(0xa8a8bc), glove: rgb(skin), hair: rgb(hairCol),
    eye: rgb(0xffffff), belt: rgb(0x6a6a88), buckle: rgb(0xffe23c), pack: rgb(0xff8a00), glass: rgb(0xffe23c), roll: rgb(0x3cff7a) };
}
let seed = 12345;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
const pick = (a) => a[Math.floor(rnd() * a.length)];
// 12 civilians (6 men, 6 women) and 2 armed (a man and a woman), each its own look
const SETS = [];
for (let k = 0; k < 12; k++) {
  const female = k >= 6;
  const hair = female ? pick(['bob', 'ponytail', 'ponytail', 'bob']) : pick(['short', 'short', 'none']);
  SETS.push({ female, armed: false, parts: buildParts(pal(pick(TOPS), pick(BOTTOMS), pick(SKIN), pick(HAIR)), { goggles: false, female, hair, skirt: female && k % 3 === 0, belt: false }) });
}
for (const female of [false, true]) {
  SETS.push({ female, armed: true, parts: buildParts(pal(0x9acd32, 0x6a7a3a, pick(SKIN), pick(HAIR)), { goggles: false, female, hair: female ? 'ponytail' : 'short', belt: true, pack: false }) });
}
const RED = [1, 0.2, 0.25], WHITE = [1, 1, 1], TRACE = [1, 0.95, 0.6];
const THANKS = [
  "Thank you! They had me trapped for hours",
  "You came back for me. Nobody comes back",
  "I'd run out of bullets and ideas. Thank you",
  "I owe you my life. Take this",
  "Are you real? Thank you, thank you",
];

export class Humans {
  constructor(world, chunks) {
    this.world = world;
    this.chunks = chunks;
    this.list = [];
    this.n = 0;
    this.spawnT = 0;
  }

  add(x, z) {
    const distressed = this.list.filter((h) => h.kind === 'distress').length;
    const r = Math.random();
    const kind = r < PEOPLE.distress && distressed < PEOPLE.maxDistress ? 'distress' : r < PEOPLE.distress + PEOPLE.armed ? 'armed' : 'walker';
    const female = Math.random() < 0.5;
    const set = kind === 'armed' ? (female ? 13 : 12) : (female ? 6 : 0) + Math.floor(Math.random() * 6);
    const h = { id: `h${this.n++}`, x, z, y: this.world.height(x, z), yaw: Math.random() * 6.28, kind, set, female,
      speed: PEOPLE.walk * (0.85 + Math.random() * 0.3), phase: Math.random() * 10, idle: Math.random() * 3, tx: null, tz: null,
      flee: 0, cool: Math.random(), besieged: false, shooting: null, lod: false };
    this.list.push(h);
    return h;
  }

  // town ground: somewhere a person might be
  spot(x, z) { return this.world.density(x, z) >= 0.15 && !this.chunks.blocked(x, z) && !this.world.wet(x, z, 2); }

  // Each frame. g: { x, z (you), vehicle (the car), driving, zombies, fx }
  update(dt, g) {
    const { x: px, z: pz, zombies } = g;
    // drift away when far, turn up nearby in towns
    for (let i = this.list.length - 1; i >= 0; i--) if (Math.hypot(this.list[i].x - px, this.list[i].z - pz) > PEOPLE.keep) this.list.splice(i, 1);
    this.spawnT -= dt;
    if (this.spawnT <= 0 && this.list.length < PEOPLE.max) {
      this.spawnT = 0.25;
      const a = Math.random() * Math.PI * 2, d = PEOPLE.spawn[0] + Math.random() * (PEOPLE.spawn[1] - PEOPLE.spawn[0]);
      const x = px + Math.cos(a) * d, z = pz + Math.sin(a) * d;
      if (this.spot(x, z)) this.add(x, z);
    }
    const live = zombies.list.filter((z) => z.state !== 'dead');
    for (const h of this.list) {
      h.shooting = null;
      // the nearest zombie (only ones close enough to matter)
      let zn = null, zd = Infinity;
      for (const z of live) { const d = Math.hypot(z.x - h.x, z.z - h.z); if (d < zd) { zd = d; zn = z; } }
      let spd = 0;
      if (h.kind === 'distress') {
        // hemmed in: a few zombies come for them when they turn up
        if (!h.besieged) {
          h.besieged = true;
          for (let k = 0, n = 3 + Math.floor(Math.random() * 3); k < n; k++) {
            const a = Math.random() * Math.PI * 2, r = 6 + Math.random() * 6;
            zombies.add(h.x + Math.cos(a) * r, h.z + Math.sin(a) * r, a + Math.PI);
          }
        }
        h.phase += dt * 6;                                     // waving
      } else if (h.kind === 'armed' && zn && zd < PEOPLE.shoot) {
        // stand and shoot
        h.yaw = Math.atan2(zn.x - h.x, zn.z - h.z);
        h.cool -= dt;
        if (h.cool <= 0) {
          h.cool = 0.6 + Math.random() * 0.3;
          const hit = Math.random() < 0.65;
          h.shooting = { x: zn.x + (hit ? 0 : (Math.random() - 0.5) * 3), y: zn.y + 1.2, z: zn.z + (hit ? 0 : (Math.random() - 0.5) * 3), t: 0.08 };
          if (hit) zombies.hit(zn, 1, Math.sin(h.yaw) * 6, 3, Math.cos(h.yaw) * 6, false);
          h.lastShot = h.shooting;
        }
      } else if (h.kind !== 'armed' && zn && zd < PEOPLE.sense) {
        // run!
        h.flee = 3;
        h.yaw = Math.atan2(h.x - zn.x, h.z - zn.z);
      }
      if (h.flee > 0) { h.flee -= dt; spd = PEOPLE.run; }
      else if (h.kind !== 'distress' && !(h.kind === 'armed' && zn && zd < PEOPLE.shoot)) {
        // potter: walk somewhere nearby, stop, look about, walk on
        if (h.tx === null) {
          h.idle -= dt;
          if (h.idle <= 0) {
            const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 22, tx = h.x + Math.cos(a) * r, tz = h.z + Math.sin(a) * r;
            if (this.spot(tx, tz)) { h.tx = tx; h.tz = tz; } else h.idle = 0.5;
          }
        } else {
          h.yaw = Math.atan2(h.tx - h.x, h.tz - h.z);
          spd = h.speed;
          if (Math.hypot(h.tx - h.x, h.tz - h.z) < 1) { h.tx = null; h.idle = 1 + Math.random() * 5; }
        }
      }
      // a vehicle coming: jump aside
      const v = g.vehicle;
      if (g.driving && v.speed > 3) {
        const fx = Math.sin(v.heading), fz = Math.cos(v.heading), dx = h.x - v.pos.x, dz = h.z - v.pos.z;
        const ahead = dx * fx + dz * fz, side = dx * fz - dz * fx;
        if (ahead > -2 && ahead < 10 && Math.abs(side) < 3) { const s = side >= 0 ? 1 : -1; h.x += fz * s * 6 * dt; h.z -= fx * s * 6 * dt; }
      }
      if (spd > 0) {
        const nx = h.x + Math.sin(h.yaw) * spd * dt, nz = h.z + Math.cos(h.yaw) * spd * dt;
        if (!this.chunks.blocked(nx, nz) && !this.world.wet(nx, nz, 1)) { h.x = nx; h.z = nz; } else { h.tx = null; h.idle = 0.3; h.yaw += 1.5; }
        h.phase += dt * spd * 2.1;
      }
      h.speedNow = spd;
      h.y = this.world.height(h.x, h.z);
    }
    // level of detail: the nearest few in full
    const near = this.list.map((h) => [Math.hypot(h.x - px, h.z - pz), h]).filter(([d, h]) => d < (h.lod ? PEOPLE.far : PEOPLE.near)).sort((a, b) => a[0] - b[0]);
    for (const h of this.list) h.lod = false;
    for (let i = 0; i < near.length && i < PEOPLE.detail; i++) near[i][1].lod = true;
  }

  // the person in distress you're standing next to, if any, and whether it's safe yet
  helpable(x, z, zombies) {
    for (const h of this.list) {
      if (h.kind !== 'distress' || Math.hypot(h.x - x, h.z - z) > PEOPLE.help) continue;
      const left = zombies.list.filter((q) => q.state !== 'dead' && Math.hypot(q.x - h.x, q.z - h.z) < PEOPLE.clear).length;
      return { h, left };
    }
    return null;
  }
  // you helped: the reward, and they go on their way (some to fight)
  help(h, inv) {
    const [lo, hi] = PEOPLE.reward, cash = Math.round((lo + Math.random() * (hi - lo)) / 10) * 10;
    inv.cash += cash;
    let extra = '';
    const r = Math.random();
    if (r < 0.3) { const t = { pistol: '9mm', shotgun: 'shells', mg: 'rounds', grenade: 'grenades', laser: 'cells' }[inv.current] || '9mm'; inv.ammo[t] = (inv.ammo[t] || 0) + 24; extra = ' and some ammo'; }
    h.kind = Math.random() < 0.35 ? 'armed' : 'walker';
    if (h.kind === 'armed') h.set = h.female ? 13 : 12;
    h.idle = 2;
    return `"${THANKS[Math.floor(Math.random() * THANKS.length)]}" +£${cash}${extra}`;
  }
  // for NEARBY: the people who need you
  sos() { return this.list.filter((h) => h.kind === 'distress'); }

  // ---- drawing (into the FX buffer)
  draw(f, time) {
    for (const h of this.list) {
      const cy = Math.cos(h.yaw), sy = Math.sin(h.yaw), X = h.x, Y = h.y, Z = h.z;
      const tf = (x, y, z) => [X + x * cy + z * sy, Y + y, Z - x * sy + z * cy];
      const set = SETS[h.set], moving = h.speedNow > 0.3, running = h.speedNow > 3;
      const sw = moving ? Math.sin(h.phase) * (running ? 0.7 : 0.4) : 0;
      const hip = 0.92 + (set.female ? -0.03 : 0) + (moving ? Math.abs(Math.sin(h.phase)) * 0.04 : 0), shY = hip + 0.54;
      const legs = [[-0.1, sw], [0.1, -sw]].map(([lx, s]) => {
        const ky = hip - 0.46 * Math.cos(s), kz = 0.46 * Math.sin(s);
        const fy = Math.max(0.09, ky - 0.42), fz = kz + (s > 0 ? -0.05 : 0.05);
        return { hip: [lx, hip, 0], knee: [lx, ky, kz], ankle: [lx, fy, fz], toe: -s * 0.3, side: lx > 0 ? -1 : 1 };
      });
      let arms;
      const gun = h.kind === 'armed';
      if (h.kind === 'distress') {
        // waving both arms over their head
        const w = Math.sin(h.phase) * 0.12;
        arms = [1, -1].map((s) => ({ shoulder: [s * 0.22, shY - 0.04, 0], elbow: [s * 0.36, shY + 0.18, 0.04], wrist: [s * (0.3 + w * s), shY + 0.5, 0.06], side: s }));
      } else if (gun) {
        const gy = hip + 0.44;
        arms = [{ shoulder: [0.22, shY - 0.04, 0], elbow: [0.2, gy - 0.12, 0.25], wrist: [0.02, gy - 0.03, 0.5], side: 1 },
          { shoulder: [-0.22, shY - 0.04, 0], elbow: [-0.24, gy - 0.12, 0.25], wrist: [-0.1, gy - 0.03, 0.5], side: -1 }];
      } else {
        // arms swinging as they walk
        arms = [1, -1].map((s) => ({ shoulder: [s * 0.22, shY - 0.04, 0], elbow: [s * 0.25, hip + 0.18, -sw * s * 0.12], wrist: [s * 0.25, hip - 0.08, -sw * s * 0.3 + 0.05], side: s }));
      }
      if (h.lod) drawFigure(f, { hip: [0, hip, 0], left: legs[1], right: legs[0], armL: arms[0], armR: arms[1] }, tf, running ? 0.16 : 0.04, 0, set.parts);
      else {
        // far away: a simple figure in their colours
        const c = set.parts.torso.l.length ? set.parts.torso.l[2] : WHITE, k = set.parts.hips.l.length ? set.parts.hips.l[2] : c;
        const seg = (a, b, col) => { const p = tf(...a), q = tf(...b); f.seg(p[0], p[1], p[2], q[0], q[1], q[2], col); };
        seg([-0.2, shY, 0], [0.2, shY, 0], c); seg([-0.15, hip, 0], [0.15, hip, 0], c); seg([-0.2, shY, 0], [-0.15, hip, 0], c); seg([0.2, shY, 0], [0.15, hip, 0], c);
        seg([0, shY + 0.05, 0], [0, shY + 0.3, 0], c);
        for (const L of legs) { seg(L.hip, L.knee, k); seg(L.knee, L.ankle, k); }
        for (const A of arms) { seg(A.shoulder, A.elbow, c); seg(A.elbow, A.wrist, c); }
      }
      if (gun) {
        // the rifle in their hands, and the shot as it's fired
        for (const m of weaponModel('mg')) { const a = tf(-0.04 + m[0] * 1.3, hip + 0.44 + m[1] * 1.3, 0.52 + m[2] * 1.3), b = tf(-0.04 + m[3] * 1.3, hip + 0.44 + m[4] * 1.3, 0.52 + m[5] * 1.3); f.seg(a[0], a[1], a[2], b[0], b[1], b[2], m[6]); }
        const s = h.lastShot;
        if (s && s.t > 0) { s.t -= 1 / 60; const m = tf(-0.04, hip + 0.47, 1.4); f.seg(m[0], m[1], m[2], s.x, s.y, s.z, TRACE); }
      }
      if (h.kind === 'distress') {
        // the red "!" bobbing over their head, and a beam up into the sky
        const y = Y + 2.7 + Math.sin(time * 3) * 0.15, r = 0.55, on = Math.sin(time * 8) > -0.3;
        const col = on ? RED : [0.5, 0.1, 0.12];
        f.seg(X - r, y, Z, X, y + r, Z, col); f.seg(X, y + r, Z, X + r, y, Z, col); f.seg(X + r, y, Z, X, y - r, Z, col); f.seg(X, y - r, Z, X - r, y, Z, col);
        f.seg(X, y + 0.32, Z, X, y - 0.08, Z, WHITE); f.seg(X, y - 0.2, Z, X, y - 0.28, Z, WHITE);
        f.seg(X, y + r + 0.1, Z, X, y + 80, Z, [0.75, 0.1, 0.16]);
      }
    }
  }
}

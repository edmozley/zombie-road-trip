// Traffic: a few cars, vans and delivery lorries going about their business,
// so the towns don't feel dead. Not many - a handful round you at a time.
//
// Rules:
//  - they drive the real roads: highways on the 800 m grid, town streets on
//    the 50 m grid wherever the town is (roadKind mirrors chunks.js: no
//    street through water or a government district, no road into the sea)
//  - on the correct side of the road for the country they're in
//  - at each junction a car picks straight on, left or right among the roads
//    that are there (U-turn only at a dead end); they slow for the corner
//  - they keep their distance: slow down and stop behind each other, behind
//    your vehicle, and for you on foot
//  - zombies in the road get knocked down (not your kills: no cash)
//  - delivery lorries have somewhere to go: a food depot or a harbour. At
//    each junction they take the road that heads that way; there they stop at
//    the kerb with the hazards on to unload, then set off for the next one
//  - they appear out of your sight (behind you, or beyond the fog) and are
//    dropped when they get far away; nothing about them is saved
//  - a traffic vehicle that's stopped next to you can be taken (E): the
//    driver legs it
//  - TRAP: the display position chases the logical one (lane position on the
//    grid). That's what rounds the corners off: turning is a jump from one
//    lane line to another at the junction, smoothed over the next second
import { HIGHWAY, BLOCK, ZONE, STREET_HALF } from './world.js';
import { SPECS, drawVehicle, writer } from './vehicles.js';
import { harbourFor } from './seaside.js';
import { rgb } from './geo.js';

export const TRAFFIC = {
  max: { low: 6, medium: 9, high: 12 },   // vehicles round you at once
  lorries: 3,                              // of which delivery lorries (if there's anywhere to deliver)
  spawnMin: 90, keep: 1.3,                 // appear at least this far away; dropped beyond view x keep
  every: 0.6,                              // seconds between spawn attempts
  speed: { st: 10, hw: 21 }, turn: 5, accel: 3, brake: 9,   // m/s, m/s/s
  gap: 6, look: 20,                        // stop this far behind; look this far ahead
  lane: { st: 2.0, hw: 3.0 },              // lane centre off the road's centre line
  follow: 4,                               // how fast the drawn car catches its lane position (1/s)
  unload: 12, reach: { depot: 45, harbour: 90 },   // a lorry's stop: seconds; how close counts as there
  hit: 1.8,                                // a zombie this close to the bumper goes down
};
const mod = (a, n) => ((a % n) + n) % n;
const COLS = {
  hatch: [0xff3b3b, 0x3d8bff, 0xffe23c, 0xf0f0f4, 0x3cff7a, 0xb04dff, 0x00e5ff],
  van: [0xf0f0f4, 0xffcc00, 0x3d8bff, 0xff4a2a],
  bike: [0xff2a2a, 0x00e5ff, 0xffe23c, 0xff4fd8],
  supercar: [0xff2a2a, 0xffe23c, 0x00e5ff],
  lorry: [0xff3b3b, 0x3d8bff, 0x3cff7a, 0xffa020, 0xb04dff],
};
const HAZARD = rgb(0xffa020), BRAKE = rgb(0xff2020);

// What road runs along line c (vertical: the line x = c) at v? 'hw', 'st' or null
export function roadKind(world, vertical, c, v) {
  const x = vertical ? c : v, z = vertical ? v : c;
  if (world.roadEnds(x, z)) return null;          // the coast, a mountain range
  if (mod(c, HIGHWAY) === 0) return 'hw';
  if (mod(c, BLOCK) !== 0) return null;
  if (world.density(x, z) < ZONE.SUBURB) return null;
  if (world.wet(x, z, STREET_HALF + 4) || world.govAt(x, z, 3)) return null;
  return 'st';
}
// the road from junction J to the next one, in direction dir (null: none)
function stretch(world, vertical, c, J, dir) {
  let kind = null;
  for (const t of [6, 25, 44]) {
    const k = roadKind(world, vertical, c, J + dir * t);
    if (!k) return null;
    kind = k;
  }
  return kind;
}

export class Traffic {
  constructor(world) {
    this.world = world;
    this.cars = [];
    this.colliders = [];          // main.js puts these with the world's (you bump into them)
    this.spawnT = 0;
    this.n = 0;
    this.time = 0;
  }

  // somewhere for a lorry to go: food depots and harbours within 4 km, not `not`
  targets(x, z, not) {
    const w = this.world, out = [];
    for (const p of w.placesNear(x, z, 4000)) if (p.type === 'depot') out.push({ kind: 'depot', x: p.x, z: p.z, name: p.name });
    const i0 = Math.floor(x / HIGHWAY), j0 = Math.floor(z / HIGHWAY);
    for (let i = i0 - 5; i <= i0 + 5; i++) for (let j = j0 - 5; j <= j0 + 5; j++) {
      const H = harbourFor(w, w.settlementAt(i, j));
      if (H && Math.hypot(H.x - x, H.z - z) < 4000) out.push({ kind: 'harbour', x: H.x, z: H.z, name: H.name });
    }
    return out.filter((t) => !not || t.name !== not.name);
  }

  // a new vehicle somewhere on a road out of your sight
  spawn(px, pz, fx, fz, view, lorry) {
    const w = this.world;
    for (let tries = 0; tries < 8; tries++) {
      const r = TRAFFIC.spawnMin + Math.random() * (view - TRAFFIC.spawnMin), a = Math.random() * Math.PI * 2;
      const dx = Math.sin(a), dz = Math.cos(a);
      if (dx * fx + dz * fz > 0.35 && r < view * 0.9) continue;          // in front of you, in sight
      const x = px + dx * r, z = pz + dz * r;
      const vertical = Math.random() < 0.5;
      // the nearest street line, or the highway if it's close
      const along = vertical ? x : z, hw = Math.round(along / HIGHWAY) * HIGHWAY;
      const c = Math.abs(along - hw) < 150 && Math.random() < 0.6 ? hw : Math.round(along / BLOCK) * BLOCK;
      const v = vertical ? z : x;
      const kind = roadKind(w, vertical, c, v);
      if (!kind) continue;
      const J = Math.floor(v / BLOCK) * BLOCK;
      const dirs = [-1, 1].filter((d) => stretch(w, vertical, c, d > 0 ? J : J + BLOCK, d));
      if (!dirs.length) continue;
      const dir = dirs[Math.floor(Math.random() * dirs.length)];
      const t = { id: `t${this.n++}`, vertical, c, v, dir, kind, speed: kind === 'hw' ? TRAFFIC.speed.hw * 0.8 : TRAFFIC.speed.st * 0.8, plan: null, wait: 0, brake: false };
      const p = this.lanePos(t);
      if (this.cars.some((o) => Math.hypot(o.x - p[0], o.z - p[1]) < 20)) continue;
      // what it is
      let type;
      if (lorry) {
        const goals = this.targets(p[0], p[1], null);
        if (!goals.length) return false;
        type = 'lorry';
        t.goal = goals[Math.floor(Math.random() * Math.min(3, goals.length))];
      } else {
        const q = Math.random();
        type = kind === 'hw' && q < 0.15 ? 'lorry' : q < 0.62 ? 'hatch' : q < 0.84 ? 'van' : q < 0.95 ? 'bike' : 'supercar';
      }
      const cols = COLS[type];
      Object.assign(t, { type, col: cols[Math.floor(Math.random() * cols.length)], x: p[0], z: p[1], yaw: Math.atan2(vertical ? 0 : dir, vertical ? dir : 0) });
      t.y = w.height(t.x, t.z);
      this.cars.push(t);
      return true;
    }
    return false;
  }

  // where on the road a car should be: its lane, on this country's side
  lanePos(t) {
    const fx = t.vertical ? 0 : t.dir, fz = t.vertical ? t.dir : 0;
    if (t.side === undefined) t.side = this.world.countryAt(t.vertical ? t.c : t.v, t.vertical ? t.v : t.c).drive === 'right' ? -1 : 1;
    const lane = TRAFFIC.lane[t.kind] * t.side;          // + is to the left of the way it's going
    const x = t.vertical ? t.c : t.v, z = t.vertical ? t.v : t.c;
    return [x + fz * lane, z - fx * lane];
  }

  // which way at junction J: straight on, left or right (a U-turn at a dead end)
  decide(t, J) {
    const w = this.world, opts = [];
    const s = stretch(w, t.vertical, t.c, J, t.dir);
    if (s) opts.push({ J, turn: false, kind: s, vertical: t.vertical, c: t.c, dir: t.dir });
    for (const d of [-1, 1]) {
      const k = stretch(w, !t.vertical, J, t.c, d);
      if (k) opts.push({ J, turn: true, kind: k, vertical: !t.vertical, c: J, dir: d });
    }
    if (!opts.length) return { J, turn: true, uturn: true, kind: t.kind, vertical: t.vertical, c: t.c, dir: -t.dir };
    if (t.goal) {
      // a delivery: the way that ends up nearest the depot or harbour (with a little doubt, so they don't loop)
      let best = null, bd = Infinity;
      for (const o of opts) {
        // one block along the option's line, from the junction
        const end = (o.turn ? t.c : J) + o.dir * BLOCK, ex = o.vertical ? o.c : end, ez = o.vertical ? end : o.c;
        const d = Math.hypot(ex - t.goal.x, ez - t.goal.z) + Math.random() * 40;
        if (d < bd) { bd = d; best = o; }
      }
      return best;
    }
    // everyone else: mostly straight on (nearly always on a highway)
    const straight = opts.find((o) => !o.turn);
    if (straight && Math.random() < (t.kind === 'hw' && straight.kind === 'hw' ? 0.85 : 0.55)) return straight;
    const turns = opts.filter((o) => o.turn);
    return turns.length ? turns[Math.floor(Math.random() * turns.length)] : straight;
  }

  // each frame. me: where you are ({x, z}), fwd: the camera's flat forward,
  // view: how far you see, blockers: [{x, z, r}] (you, your vehicle),
  // zombies: the Zombies (traffic knocks them down)
  update(dt, me, fwd, view, quality, blockers, zombies) {
    this.time += dt;
    const max = TRAFFIC.max[quality] ?? TRAFFIC.max.medium, w = this.world;
    // drop the far ones, add new ones out of sight (a full set at the start)
    this.cars = this.cars.filter((t) => Math.hypot(t.x - me.x, t.z - me.z) < view * TRAFFIC.keep);
    this.spawnT -= dt;
    let fill = this.cars.length === 0 ? max : 1;
    while (fill-- > 0 && this.spawnT <= 0 && this.cars.length < max) {
      const lorries = this.cars.filter((t) => t.goal).length;
      this.spawn(me.x, me.z, fwd.x, fwd.z, view, lorries < TRAFFIC.lorries && Math.random() < 0.3);
    }
    if (this.spawnT <= 0) this.spawnT = TRAFFIC.every;

    for (const t of this.cars) {
      const fx = t.vertical ? 0 : t.dir, fz = t.vertical ? t.dir : 0, len = SPECS[t.type].size[3] - SPECS[t.type].size[1];
      // a delivery stop: wait with the hazards on, then the next one
      if (t.wait > 0) {
        t.wait -= dt; t.speed = 0;
        if (t.wait <= 0) { const next = this.targets(t.x, t.z, t.goal); t.goal = next.length ? next.find((g) => g.kind !== t.goal.kind) || next[0] : null; }
      } else {
        if (t.goal && Math.hypot(t.x - t.goal.x, t.z - t.goal.z) < TRAFFIC.reach[t.goal.kind]) t.wait = TRAFFIC.unload;
        // the next junction ahead, and what to do there
        const J = t.dir > 0 ? (Math.floor(t.v / BLOCK) + 1) * BLOCK : (Math.ceil(t.v / BLOCK) - 1) * BLOCK;
        const toJ = (J - t.v) * t.dir;
        if (toJ < 20 && (!t.plan || t.plan.J !== J)) t.plan = this.decide(t, J);
        let target = TRAFFIC.speed[t.kind];
        if (t.plan && t.plan.J === J && t.plan.turn && toJ < 18) target = Math.min(target, t.plan.uturn ? 3 : TRAFFIC.turn);
        // a dead end: turn round before it, not in it
        if (t.plan && t.plan.uturn && t.plan.J === J && toJ < 4) { t.dir = -t.dir; t.plan = null; t.side = undefined; continue; }
        // give way at a junction to whoever's nearer to its middle (ties: the older one goes)
        if (toJ > 0 && toJ < 14) {
          const jx = t.vertical ? t.c : J, jz = t.vertical ? J : t.c, mine = Math.hypot(t.x - jx, t.z - jz);
          for (const o of this.cars) {
            if (o === t || (o.vertical === t.vertical && o.c === t.c)) continue;      // same road: the following rule
            const d = Math.hypot(o.x - jx, o.z - jz);
            if (d < 11 && (d < mine - 0.5 || (Math.abs(d - mine) <= 0.5 && o.id < t.id))) { target = 0; break; }
          }
        }
        // keep your distance: other traffic, you, your vehicle
        let gap = Infinity;
        const look = (ox, oz, olen) => {
          const rx = ox - t.x, rz = oz - t.z, along = rx * fx + rz * fz, lat = Math.abs(rx * fz - rz * fx);
          if (along > 0 && along < TRAFFIC.look + olen && lat < 2.4) gap = Math.min(gap, along - len / 2 - olen / 2);
        };
        for (const o of this.cars) if (o !== t) look(o.x, o.z, SPECS[o.type].size[3] - SPECS[o.type].size[1]);
        for (const b of blockers) look(b.x, b.z, b.r * 2);
        if (gap < Infinity) target = Math.min(target, Math.max(0, (gap - TRAFFIC.gap) * 1.5));
        t.brake = target < t.speed - 0.5;
        t.speed = target < t.speed ? Math.max(target, t.speed - TRAFFIC.brake * dt) : Math.min(target, t.speed + TRAFFIC.accel * dt);
        // along the road; through the junction, the plan takes over
        const v0 = t.v;
        t.v += t.dir * t.speed * dt;
        if (t.plan && t.plan.J === J && (t.v - J) * t.dir >= 0 && (v0 - J) * t.dir < 0) {
          const p = t.plan, over = Math.abs(t.v - J);
          if (p.turn && !p.uturn) { t.v = t.c + p.dir * over; t.c = p.c; t.vertical = p.vertical; }
          t.dir = p.dir; t.kind = p.kind; t.plan = null;
          t.side = undefined;                // (a border can be crossed)
        }
        // knock zombies over
        if (zombies && t.speed > 2) {
          const bx = t.x + fx * len / 2, bz = t.z + fz * len / 2;
          for (const zb of zombies.list) {
            if (zb.state !== 'dead' && Math.abs(zb.x - bx) < TRAFFIC.hit && Math.abs(zb.z - bz) < TRAFFIC.hit) zombies.hit(zb, 99, fx * t.speed, 3, fz * t.speed, false);
          }
        }
      }
      // the drawn car chases its lane position: that rounds the corners off
      const [lx, lz] = this.lanePos(t), k = Math.min(1, dt * TRAFFIC.follow);
      const ox = t.x, oz = t.z;
      t.x += (lx - t.x) * k; t.z += (lz - t.z) * k;
      const mx = t.x - ox, mz = t.z - oz;
      if (Math.hypot(mx, mz) > 0.02) {
        const want = Math.atan2(mx, mz);
        let d = want - t.yaw; d = Math.atan2(Math.sin(d), Math.cos(d));
        t.yaw += d * Math.min(1, dt * 6);
      }
      t.y = w.height(t.x, t.z);
    }
    // what you bump into
    this.colliders.length = 0;
    for (const t of this.cars) {
      const [x0, z0, x1, z1] = SPECS[t.type].size, c = Math.cos(t.yaw), s = Math.sin(t.yaw);
      let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
      for (const [lx, lz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
        const wx = t.x + lx * c + lz * s, wz = t.z - lx * s + lz * c;
        ax = Math.min(ax, wx); bx = Math.max(bx, wx); az = Math.min(az, wz); bz = Math.max(bz, wz);
      }
      this.colliders.push({ x0: ax, z0: az, x1: bx, z1: bz, top: t.y + SPECS[t.type].height, traffic: t.id });
    }
  }

  // the record to take a stopped one (main.js vehicleNearby/takeVehicle)
  stopped() {
    return this.cars.filter((t) => t.speed < 0.5).map((t) => ({
      id: t.id, type: t.type, col: t.col, x: t.x, y: t.y, z: t.z, yaw: t.yaw,
      fuel: 40 + (parseInt(t.id.slice(1), 10) * 37) % 55, health: 100, ammo: SPECS[t.type].ammo,
    }));
  }
  remove(id) { this.cars = this.cars.filter((t) => t.id !== id); }

  // into the FX buffer, near you
  draw(f, me, view) {
    for (const t of this.cars) {
      if (Math.hypot(t.x - me.x, t.z - me.z) > view + 40) continue;
      const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
      const P = ([x, y, z]) => [t.x + x * c + z * s, t.y + y, t.z - x * s + z * c];
      const b = { line: (a, d, col) => f.seg(a[0], a[1], a[2], d[0], d[1], d[2], col), tri: (a, d, e) => f.tri(a, d, e), quad: (a, d, e, g) => f.quad(a, d, e, g) };
      const wr = writer(b, P);
      drawVehicle(wr, t.type, t.col, true);
      const [x0, z0, x1] = SPECS[t.type].size;
      // brake lights, and a lorry's hazards while it unloads
      if (t.brake || t.speed < 0.3) wr.line([x0 * 0.85, 0.9, z0 - 0.05], [x1 * 0.85, 0.9, z0 - 0.05], BRAKE);
      if (t.wait > 0 && (this.time % 0.8) < 0.4) {
        const [, , , z1] = SPECS[t.type].size;
        for (const zz of [z0 - 0.05, z1 + 0.05]) for (const xx of [x0, x1]) wr.line([xx, 0.8, zz], [xx, 1.1, zz], HAZARD);
      }
    }
  }
}

// Fortified compounds and food depots: how they're built into a chunk, and
// the compounds' automatic gun turrets. world.placeForBlock decides WHERE
// (pure rules, so missions can find them far away); this file decides WHAT.
//
// Compound rules:
//  - A whole town block behind a 4.5 m wall, with one gate onto a street
//    (the side with a street, as front doors do - see buildings.js).
//  - A watchtower on each corner, each with an automatic turret.
//  - Tents along the back wall, a water tower in a back corner, sandbags
//    either side of the gate, survivors round a fire: the middle of the yard
//    stays clear so a lorry can turn in it and a helicopter can land.
//  - Zombies can't get in, even through the open gate (the guards see to
//    that): the walls' area is in `out.compounds`, and ChunkManager.blocked
//    treats it as solid for zombies only. The turrets shoot those that crowd
//    the gate.
//
// Depot rules: a warehouse across the back of the block with roller doors
// and a raised loading dock; a hatched loading bay in front where you stop to
// load; pallets of crates at the sides; a tall sign so you can find it.
//
// Turrets: up to 4 per compound, only the compounds within ~250 m run, each
// scans the zombie list a few times a second and draws ~20 lines into the
// FX buffer. That's the whole cost: no draw calls, no per-frame scans of
// everything.
import * as THREE from 'three';
import { rgb, circlePoly } from './geo.js';

const C = {
  wall: rgb(0xc8c8d8), wire: rgb(0x8a8aa0), gate: rgb(0xffcc00), tower: rgb(0xb0b0c4), tent: rgb(0xd8b878),
  tank: rgb(0x7fd0ff), sand: rgb(0xb89a60), flag: rgb(0x3cff7a), fire: rgb(0xff8a00), person: rgb(0xffe23c),
  shed: rgb(0x5ce1ff), door: rgb(0xffcc00), dock: rgb(0x8a8aa0), crate: rgb(0xd89a5a), sign: rgb(0xffe23c), hatch: rgb(0xffcc00),
};
const TURRET = rgb(0x3cff7a), TRACER = [0.5, 1, 0.6];
const _a = new THREE.Vector3(), _b = new THREE.Vector3();
export const TURRET_RANGE = 42;

// A local frame on the lot: u along the front (gate) side, v inward from it.
// Every box is turned into an axis-aligned world box, since the frame only
// ever turns by right angles.
function frame(lx0, lz0, lx1, lz1, front) {
  const W = front === 'n' || front === 's' ? lx1 - lx0 : lz1 - lz0;
  const D = front === 'n' || front === 's' ? lz1 - lz0 : lx1 - lx0;
  const L = (u, v) => front === 'n' ? [lx0 + u, lz0 + v] : front === 's' ? [lx1 - u, lz1 - v]
    : front === 'w' ? [lx0 + v, lz1 - u] : [lx1 - v, lz0 + u];
  const rect = (u0, v0, u1, v1) => {
    const [ax, az] = L(u0, v0), [bx, bz] = L(u1, v1);
    return { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) };
  };
  return { W, D, L, rect };
}

function solid(b, out, r, y0, y1, col, faces = true, collide = true) {
  b.box(r.x0, y0, r.z0, r.x1, y1, r.z1, col, faces);
  if (collide) out.colliders.push({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, top: y1 });
}

// a simple standing figure (survivors): 6 boxes, baked like the buildings
function person(b, x, y, z, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const P = (lx, ly, lz) => [x + lx * c + lz * s, y + ly, z - lx * s + lz * c];
  const box = (x0, y0, z0, x1, y1, z1) => {
    const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]].map((p) => P(...p));
    const w = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]].map((p) => P(...p));
    b.ring(v, C.person); b.ring(w, C.person);
    for (let i = 0; i < 4; i++) b.line(v[i], w[i], C.person);
  };
  box(-0.2, 0.9, -0.1, 0.2, 1.45, 0.1);            // body
  box(-0.1, 1.5, -0.1, 0.1, 1.72, 0.1);            // head
  box(-0.16, 0, -0.07, -0.04, 0.9, 0.07); box(0.04, 0, -0.07, 0.16, 0.9, 0.07);   // legs
}

export function buildCompound(world, b, out, place, lx0, lz0, lx1, lz1, front) {
  const F = frame(lx0, lz0, lx1, lz1, front), { W, D } = F;
  const cx = (lx0 + lx1) / 2, cz = (lz0 + lz1) / 2;
  const h = [world.height(lx0, lz0), world.height(lx1, lz0), world.height(lx1, lz1), world.height(lx0, lz1), world.height(cx, cz)];
  const y0 = Math.min(...h) - 0.5, y = Math.max(...h), top = y + 4.5;
  const m = 1, gate = 10, g0 = W / 2 - gate / 2, g1 = W / 2 + gate / 2, t = 0.7;
  // walls: front (with the gate gap), back, sides
  for (const [u0, v0, u1, v1] of [[m, m, g0, m + t], [g1, m, W - m, m + t], [m, D - m - t, W - m, D - m], [m, m, m + t, D - m], [W - m - t, m, W - m, D - m]]) {
    const r = F.rect(u0, v0, u1, v1);
    solid(b, out, r, y0, top, C.wall);
    // razor wire along the top
    const len = Math.max(r.x1 - r.x0, r.z1 - r.z0), alongX = r.x1 - r.x0 > r.z1 - r.z0, n = Math.floor(len / 0.8);
    for (let i = 0; i < n; i++) {
      const a = i / n, a2 = (i + 1) / n;
      const p = alongX ? [r.x0 + (r.x1 - r.x0) * a, (r.z0 + r.z1) / 2] : [(r.x0 + r.x1) / 2, r.z0 + (r.z1 - r.z0) * a];
      const q = alongX ? [r.x0 + (r.x1 - r.x0) * a2, (r.z0 + r.z1) / 2] : [(r.x0 + r.x1) / 2, r.z0 + (r.z1 - r.z0) * a2];
      b.line([p[0], top + (i % 2 ? 0.1 : 0.45), p[1]], [q[0], top + (i % 2 ? 0.45 : 0.1), q[1]], C.wire);
    }
  }
  // gate posts and the beam over the gate, with a row of lights
  for (const u of [g0, g1 - 1.2]) solid(b, out, F.rect(u, m - 0.3, u + 1.2, m + t + 0.3), y0, top + 1.5, C.gate);
  const beam = F.rect(g0, m, g1, m + t);
  b.box(beam.x0, top + 0.6, beam.z0, beam.x1, top + 1.5, beam.z1, C.gate);
  for (let k = 1; k < 6; k++) { const [x, z] = F.L(g0 + (gate * k) / 6, m - 0.05); b.line([x, top + 0.45, z], [x, top + 0.6, z], C.gate); }
  // watchtowers on the corners, each with a turret
  const turrets = [];
  for (const [u, v] of [[m, m], [W - m, m], [m, D - m], [W - m, D - m]]) {
    const r = F.rect(u - 1.4, v - 1.4, u + 1.4, v + 1.4);
    const ph = top + 2.2;
    for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]]) b.line([x, y0, z], [x, ph, z], C.tower);
    b.box(r.x0, ph, r.z0, r.x1, ph + 0.4, r.z1, C.tower);
    b.rect(r.x0, ph + 1.3, r.z0, r.x1, r.z1, C.tower);                                   // hand rail
    for (const [x, z] of [[r.x0, r.z0], [r.x1, r.z0], [r.x1, r.z1], [r.x0, r.z1]]) b.line([x, ph + 0.4, z], [x, ph + 2.6, z], C.tower);
    b.box(r.x0 - 0.3, ph + 2.6, r.z0 - 0.3, r.x1 + 0.3, ph + 2.8, r.z1 + 0.3, C.tower);  // roof
    out.colliders.push({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, top: ph + 0.4 });
    const [x, z] = F.L(u, v);
    turrets.push({ x, y: ph + 0.4, z, yaw: Math.random() * 6.28, cool: Math.random(), target: null });
  }
  // tents along the back wall
  const nt = Math.max(2, Math.floor((W - 16) / 7));
  for (let k = 0; k < nt; k++) {
    const u = 6 + k * 7, r = F.rect(u, D - m - t - 6.5, u + 5, D - m - t - 1);
    b.box(r.x0, y0, r.z0, r.x1, y + 1.4, r.z1, C.tent);
    b.gable(r.x0, y + 1.4, r.z0, r.x1, r.z1, 1.3, C.tent);
    out.colliders.push({ x0: r.x0, z0: r.z0, x1: r.x1, z1: r.z1, top: y + 2.7 });
  }
  // water tower in the back corner by the last tent
  {
    const [x, z] = F.L(W - 6, D - 6);
    for (const [dx, dz] of [[-1.3, -1.3], [1.3, -1.3], [1.3, 1.3], [-1.3, 1.3]]) b.line([x + dx, y0, z + dz], [x + dx * 0.8, y + 7, z + dz * 0.8], C.tank);
    b.prism(circlePoly(x, z, 2.2, 10), y + 7, y + 10, C.tank, true, 1);
    b.cone(x, y + 10, z, 2.3, 1, 10, C.tank);
    out.colliders.push({ x0: x - 1.4, z0: z - 1.4, x1: x + 1.4, z1: z + 1.4, top: y + 10 });
  }
  // sandbags either side of the gate, a flagpole, survivors round a fire
  for (const [u0, u1] of [[g0 - 7, g0 - 1], [g1 + 1, g1 + 7]]) solid(b, out, F.rect(u0, m + t + 2, u1, m + t + 3), y0, y + 0.9, C.sand);
  {
    const [x, z] = F.L(g0 - 3, m + t + 5);
    b.line([x, y, z], [x, y + 11, z], C.wire);
    for (let k = 0; k < 3; k++) b.line([x, y + 10.6 - k * 0.6, z], [x + 2.6, y + 10.5 - k * 0.6, z], k === 1 ? C.wall : C.flag);
  }
  {
    const [fx, fz] = F.L(10, D - 16);
    for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2; b.line([fx, y + 0.1, fz], [fx + Math.cos(a) * 0.5, y + 0.9 + (k % 2) * 0.3, fz + Math.sin(a) * 0.5], C.fire); }
    for (let k = 0; k < 4; k++) { const a = (k / 4) * Math.PI * 2 + 0.4; person(b, fx + Math.cos(a) * 1.8, world.height(fx, fz), fz + Math.sin(a) * 1.8, a + Math.PI / 2 * 3 + Math.PI); }
  }
  const zone = F.rect(m, m, W - m, D - m);
  const [gx, gz] = F.L(W / 2, -3);
  out.compounds.push({ ...place, ...zone, gx, gz, turrets });
}

export function buildDepot(world, b, out, place, lx0, lz0, lx1, lz1, front) {
  const F = frame(lx0, lz0, lx1, lz1, front), { W, D } = F;
  const cx = (lx0 + lx1) / 2, cz = (lz0 + lz1) / 2;
  const h = [world.height(lx0, lz0), world.height(lx1, lz0), world.height(lx1, lz1), world.height(lx0, lz1), world.height(cx, cz)];
  const y0 = Math.min(...h) - 0.5, y = Math.max(...h);
  // the shed: across the back, 18 m deep, 9 m tall, ribbed walls, low roof
  const shed = F.rect(3, D - 20, W - 3, D - 2);
  solid(b, out, shed, y0, y + 9, C.shed);
  b.gable(shed.x0, y + 9, shed.z0, shed.x1, shed.z1, 1.4, C.shed);
  const alongX = front === 'n' || front === 's';
  for (let k = 1; k < 12; k++) {
    const a = k / 12;
    if (alongX) { const x = shed.x0 + (shed.x1 - shed.x0) * a; const zf = front === 'n' ? shed.z0 : shed.z1; b.line([x, y + 6.2, zf], [x, y + 9, zf], C.shed); }
    else { const z = shed.z0 + (shed.z1 - shed.z0) * a; const xf = front === 'w' ? shed.x0 : shed.x1; b.line([xf, y + 6.2, z], [xf, y + 9, z], C.shed); }
  }
  // roller doors above a raised loading dock
  const dock = F.rect(4, D - 22, W - 4, D - 20);
  solid(b, out, dock, y0, y + 1.2, C.dock);
  const nd = 3;
  for (let k = 0; k < nd; k++) {
    const u0 = 6 + k * ((W - 12) / nd), u1 = u0 + (W - 12) / nd - 2;
    const [ax, az] = F.L(u0, D - 20.05), [bx, bz] = F.L(u1, D - 20.05);
    for (let s = 0; s <= 8; s++) { const yy = y + 1.2 + s * 0.6; b.line([ax, yy, az], [bx, yy, bz], s === 8 ? C.door : C.dock); }
    b.line([ax, y + 1.2, az], [ax, y + 6, az], C.door); b.line([bx, y + 1.2, bz], [bx, y + 6, bz], C.door);
  }
  // the loading bay: a hatched box in front of the dock where you stop
  const bay = F.rect(W / 2 - 9, D - 36, W / 2 + 9, D - 23);
  const by = y + 0.15;
  b.rect(bay.x0, by, bay.z0, bay.x1, bay.z1, C.hatch);
  for (let k = 0; k < 9; k++) {
    const a = k / 9;
    if (alongX) b.line([bay.x0 + (bay.x1 - bay.x0) * a, by, bay.z0], [bay.x0 + (bay.x1 - bay.x0) * (a + 0.08), by, bay.z1], C.hatch);
    else b.line([bay.x0, by, bay.z0 + (bay.z1 - bay.z0) * a], [bay.x1, by, bay.z0 + (bay.z1 - bay.z0) * (a + 0.08)], C.hatch);
  }
  // pallets of crates at the sides of the yard
  for (const u of [3, W - 7]) {
    for (let k = 0; k < 3; k++) {
      const r = F.rect(u, D - 34 + k * 4, u + 3.4, D - 31 + k * 4);
      const hh = 1 + ((k + u) % 3) * 0.9;
      solid(b, out, r, y0, y + hh, C.crate);
      b.line([r.x0, y + hh / 2, r.z0], [r.x1, y + hh / 2, r.z1], C.crate);
    }
  }
  // a tall sign by the entrance: a crate on a yellow board
  {
    const [x, z] = F.L(2.5, 3);
    b.line([x, y, z], [x, y + 8, z], C.wire);
    b.box(x - 1.6, y + 8, z - 1.6, x + 1.6, y + 11, z + 1.6, C.sign, false);
    b.box(x - 0.8, y + 8.8, z - 0.8, x + 0.8, y + 10.2, z + 0.8, C.crate, false);
  }
  out.depots.push({ ...place, ...bay });
}

// ---------------------------------------------------------------- turrets
export class Turrets {
  constructor(chunks, zombies, fx) {
    this.chunks = chunks; this.zombies = zombies; this.fx = fx;
    this.active = [];
  }

  // only compounds near you run their turrets
  update(dt, px, pz) {
    this.active.length = 0;
    for (const ch of this.chunks.chunks.values()) for (const c of ch.compounds) {
      if (Math.hypot(c.x - px, c.z - pz) < 250) for (const t of c.turrets) this.active.push(t);
    }
    const Z = this.zombies;
    for (const t of this.active) {
      t.cool -= dt;
      if (t.target && (t.target.state === 'dead' || Math.hypot(t.target.x - t.x, t.target.z - t.z) > TURRET_RANGE)) t.target = null;
      if (!t.target && t.cool <= 0) {
        // the nearest zombie in range that it has a clear shot at
        let best = null, bd = TURRET_RANGE;
        for (const z of Z.list) {
          if (z.state === 'dead') continue;
          const d = Math.hypot(z.x - t.x, z.z - t.z);
          if (d < bd) { bd = d; best = z; }
        }
        if (best && this.clear(t, best)) t.target = best;
        else t.cool = 0.25;                       // look again in a moment
      }
      if (t.target) {
        let want = Math.atan2(t.target.x - t.x, t.target.z - t.z) - t.yaw;
        want = Math.atan2(Math.sin(want), Math.cos(want));
        t.yaw += want * Math.min(1, dt * 8);
        if (t.cool <= 0 && Math.abs(want) < 0.2) {
          t.cool = 0.32;
          const z = t.target;
          const dx = z.x - t.x, dz = z.z - t.z, L = Math.hypot(dx, dz) || 1;
          Z.hit(z, 1, (dx / L) * 7, 3, (dz / L) * 7, false);
          this.fx.tracer(this.muzzle(t, _a), _b.set(z.x, z.y + 1.2, z.z), TRACER);
        }
      }
    }
  }

  clear(t, z) {
    const o = { x: t.x, y: t.y + 0.7, z: t.z }, dx = z.x - o.x, dy = z.y + 1.2 - o.y, dz = z.z - o.z;
    const L = Math.hypot(dx, dy, dz);
    return this.chunks.rayBlock(o, { x: dx / L, y: dy / L, z: dz / L }, L) >= L - 0.5;
  }

  muzzle(t, out) {
    out.x = t.x + Math.sin(t.yaw) * 1.5; out.y = t.y + 0.75; out.z = t.z + Math.cos(t.yaw) * 1.5;
    return out;
  }

  // a squat drum on a post with twin barrels, turning to track its target
  draw(fx) {
    for (const t of this.active) {
      const s = Math.sin(t.yaw), c = Math.cos(t.yaw);
      const P = (lx, ly, lz) => [t.x + lx * c + lz * s, t.y + ly, t.z - lx * s + lz * c];
      const seg = (a, b) => fx.seg(a[0], a[1], a[2], b[0], b[1], b[2], TURRET);
      seg(P(0, 0, 0), P(0, 0.45, 0));
      const lo = [P(-0.45, 0.45, -0.5), P(0.45, 0.45, -0.5), P(0.45, 0.45, 0.5), P(-0.45, 0.45, 0.5)];
      const hi = [P(-0.4, 1.0, -0.45), P(0.4, 1.0, -0.45), P(0.4, 1.0, 0.45), P(-0.4, 1.0, 0.45)];
      for (let i = 0; i < 4; i++) { seg(lo[i], lo[(i + 1) % 4]); seg(hi[i], hi[(i + 1) % 4]); seg(lo[i], hi[i]); }
      for (const x of [-0.15, 0.15]) seg(P(x, 0.75, 0.5), P(x, 0.75, 1.5));
    }
  }
}

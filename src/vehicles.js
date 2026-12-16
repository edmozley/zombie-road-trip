// Every vehicle you can drive or fly: their handling (SPECS), their guns
// (GUNS), their wireframe models, and how a parked one is baked into a chunk.
//
// Rules:
//  - Parked vehicles are part of the chunk's merged geometry (bakeVehicle),
//    exactly like the airliners at the airport: no extra draw calls, however
//    many tanks a base has. Taking one adds its id to TAKEN and rebuilds that
//    one chunk without it (ChunkManager.rebuildAt).
//  - The vehicle you drive is the one Car object (car.js), re-dressed with
//    setSpec(), so everything that already follows "the car" (camera, HUD,
//    zombies, refuelling) follows a tank or a helicopter too.
//  - A vehicle you leave behind for another one goes into the Fleet: its own
//    small mesh, rebuilt only when that list changes, plus colliders.
//  - Models are written in vehicle space: +z forward, +x the vehicle's LEFT,
//    y up, ground at y = 0 (the same frame as the car and the player).
import * as THREE from 'three';
import { GeoBuilder, rgb } from './geo.js';
import { hash32, mulberry32 } from './noise.js';

// Spawn ids you've driven away in. The chunk that owned one leaves it out
// when it's rebuilt, so it doesn't reappear behind you.
export const TAKEN = new Set();

const STEEL = rgb(0x9a9ab0), GLASS = rgb(0xffe0b0), LIGHT = rgb(0xfff6a0), DARK = rgb(0x6f9a2a), TYRE = rgb(0x9a9ab0);
// the detail on civilian vehicles: tail lights, number plates, indicators, a lorry's white box
const TAIL = rgb(0xff3030), PLATE = rgb(0xe8e8e8), INDIC = rgb(0xffa020), BOX = rgb(0xe8ecf4);
// the rider on two wheels and in the buggy: the on-foot colours (player.js)
const R_BODY = rgb(0x3ce8ff), R_HEAD = rgb(0xb8f6ff), R_LEGS = rgb(0x3d6bff);

// Handling. accel/top in m/s, grip = how fast sideways slide dies, armour
// divides every bit of damage (crashes, claws, blasts). size = local footprint
// [x0, z0, x1, z1] for the parked collider; height = its top.
//   wheels: [x, z, radius, width, steers]
//   gun: a GUNS key, at turret [x, y, z]; cam: chase-camera distance scale
//   cargo: crates of supplies it carries; seats: passengers (missions.js).
//   Rules: the back of a van is for cargo (2 seats); a lorry takes the most
//   of both; a motorbike carries one person and no cargo; a tank, nothing.
export const SPECS = {
  car: {
    name: 'Car', cargo: 2, seats: 3, col: 0xff8a00, radius: 1.9, wheelbase: 2.7, accel: 16, top: 48, grip: 7, steer: 0.55, armour: 1,
    burn: 1, gun: 'mg', ammo: 120, turret: [0, 1.6, -0.4], cam: 1, size: [-1.05, -2.3, 1.05, 2.4], height: 1.6, cockpit: true,
    wheels: [[-1.05, 1.45, 0.42, 0.28, 1], [1.05, 1.45, 0.42, 0.28, 1], [-1.05, -1.45, 0.42, 0.28, 0], [1.05, -1.45, 0.42, 0.28, 0]],
  },
  hatch: {
    name: 'Hatchback', cargo: 3, seats: 4, col: 0xff3b3b, radius: 1.9, wheelbase: 2.7, accel: 17, top: 46, grip: 7, steer: 0.55, armour: 0.9,
    burn: 0.9, gun: null, ammo: 0, cam: 1, size: [-1.05, -2.3, 1.05, 2.3], height: 1.6,
    wheels: [[-1.05, 1.45, 0.42, 0.28, 1], [1.05, 1.45, 0.42, 0.28, 1], [-1.05, -1.45, 0.42, 0.28, 0], [1.05, -1.45, 0.42, 0.28, 0]],
  },
  // a billionaire's toy: the fastest thing on wheels, low and twitchy, and
  // it won't take much of a beating
  supercar: {
    name: 'Supercar', cargo: 1, seats: 2, col: 0xff2a2a, radius: 1.9, wheelbase: 2.6, accel: 30, top: 75, grip: 8.5, steer: 0.55, armour: 0.7,
    burn: 1.4, gun: null, ammo: 0, cam: 0.9, size: [-1.1, -2.3, 1.1, 2.35], height: 1.15,
    wheels: [[-1.05, 1.45, 0.36, 0.3, 1], [1.05, 1.45, 0.36, 0.3, 1], [-1.08, -1.4, 0.38, 0.36, 0], [1.08, -1.4, 0.38, 0.36, 0]],
  },
  bike: {
    name: 'Motorbike', cargo: 0, seats: 1, col: 0xff2a2a, radius: 0.9, wheelbase: 1.45, accel: 26, top: 60, grip: 9, steer: 0.6, armour: 0.5,
    burn: 0.5, gun: null, ammo: 0, cam: 0.8, size: [-0.4, -1.1, 0.4, 1.1], height: 1.1, rider: true, lean: true,
    wheels: [[0, 0.72, 0.34, 0.12, 1], [0, -0.72, 0.34, 0.14, 0]],
  },
  van: {
    name: 'Van', cargo: 8, seats: 2, col: 0xf0f0f4, radius: 2.2, wheelbase: 3.4, accel: 11, top: 38, grip: 6, steer: 0.5, armour: 1.4,
    burn: 1.2, gun: null, ammo: 0, cam: 1.15, size: [-1.05, -2.65, 1.05, 2.55], height: 2.4,
    wheels: [[-1.0, 1.7, 0.45, 0.3, 1], [1.0, 1.7, 0.45, 0.3, 1], [-1.0, -1.7, 0.45, 0.3, 0], [1.0, -1.7, 0.45, 0.3, 0]],
  },
  buggy: {
    name: 'Dune buggy', cargo: 1, seats: 1, col: 0xff8a00, radius: 1.7, wheelbase: 2.3, accel: 21, top: 52, grip: 5, steer: 0.6, armour: 0.8,
    burn: 0.8, gun: 'mg', ammo: 160, turret: [0, 1.78, -0.35], cam: 1, size: [-1.3, -1.8, 1.3, 1.6], height: 1.8, rider: true,
    wheels: [[-0.95, 1.2, 0.45, 0.25, 1], [0.95, 1.2, 0.45, 0.25, 1], [-1.05, -1.1, 0.55, 0.4, 0], [1.05, -1.1, 0.55, 0.4, 0]],
  },
  truck: {
    name: 'Army lorry', cargo: 12, seats: 12, col: 0x9acd32, radius: 2.6, wheelbase: 4.4, accel: 9, top: 34, grip: 6, steer: 0.45, armour: 2,
    burn: 1.4, gun: null, ammo: 0, cam: 1.35, size: [-1.3, -4.1, 1.3, 4.0], height: 3.1,
    wheels: [[-1.15, 2.6, 0.55, 0.35, 1], [1.15, 2.6, 0.55, 0.35, 1], [-1.15, -1.6, 0.55, 0.35, 0], [1.15, -1.6, 0.55, 0.35, 0],
      [-1.15, -3.0, 0.55, 0.35, 0], [1.15, -3.0, 0.55, 0.35, 0]],
  },
  // a delivery lorry (traffic.js drives them between depots and harbours):
  // a cab-over and a white box; the colour is the firm's
  lorry: {
    name: 'Delivery lorry', cargo: 16, seats: 2, col: 0xff3b3b, radius: 2.7, wheelbase: 5.4, accel: 7, top: 30, grip: 6, steer: 0.42, armour: 1.6,
    burn: 1.5, gun: null, ammo: 0, cam: 1.45, size: [-1.3, -4.4, 1.3, 4.15], height: 3.6,
    wheels: [[-1.1, 2.8, 0.55, 0.35, 1], [1.1, 2.8, 0.55, 0.35, 1], [-1.1, -2.6, 0.55, 0.35, 0], [1.1, -2.6, 0.55, 0.35, 0],
      [-1.1, -3.5, 0.55, 0.35, 0], [1.1, -3.5, 0.55, 0.35, 0]],
  },
  armoured: {
    name: 'Armoured car', cargo: 3, seats: 6, col: 0x9acd32, radius: 2.3, wheelbase: 3.5, accel: 12, top: 42, grip: 7, steer: 0.5, armour: 3,
    burn: 1.5, gun: 'heavy', ammo: 300, turret: [0, 2.3, -0.3], cam: 1.25, size: [-1.4, -3.1, 1.4, 3.1], height: 2.9,
    wheels: [[-1.3, 2.1, 0.55, 0.35, 1], [1.3, 2.1, 0.55, 0.35, 1], [-1.3, 0.7, 0.55, 0.35, 1], [1.3, 0.7, 0.55, 0.35, 1],
      [-1.3, -0.7, 0.55, 0.35, 0], [1.3, -0.7, 0.55, 0.35, 0], [-1.3, -2.1, 0.55, 0.35, 0], [1.3, -2.1, 0.55, 0.35, 0]],
  },
  // tanks turn on the spot (tracks), crawl, and shrug off almost anything
  tank: {
    name: 'Tank', cargo: 0, seats: 0, col: 0x9acd32, radius: 2.4, wheelbase: 4, accel: 7, top: 18, grip: 12, steer: 0, armour: 6, tracks: true,
    burn: 2, gun: 'cannon', ammo: 20, turret: [0, 1.7, -0.2], cam: 1.3, size: [-2.0, -3.9, 2.0, 3.9], height: 2.7,
    wheels: [-2.6, -1.3, 0, 1.3, 2.6].flatMap((z) => [[-1.7, z, 0.38, 0.3, 0], [1.7, z, 0.38, 0.3, 0]]),
  },
  // speedboats only go on water; a rudder needs speed to turn, and they slide
  boat: {
    name: 'Speedboat', cargo: 1, seats: 4, col: 0xf0f4ff, radius: 1.6, wheelbase: 3, accel: 14, top: 30, grip: 2.2, steer: 0.6,
    armour: 0.8, burn: 0.8, gun: null, ammo: 0, cam: 1.1, size: [-1.15, -3.5, 1.15, 3.5], height: 1.5, boat: true, rider: true, wheels: [],
  },
  heli: {
    name: 'Helicopter', cargo: 4, seats: 4, col: 0xffd23c, radius: 2.2, armour: 1, fly: true, burn: 1, gun: null, ammo: 0, cam: 2.3,
    size: [-1.4, -9.7, 1.4, 3.4], height: 4, rotor: [0, 3.6, 0], wheels: [],
  },
  // a golf cart: slow, quiet, two seats and room for the clubs
  cart: {
    name: 'Golf cart', cargo: 1, seats: 2, col: 0xf0f0f4, radius: 1.4, wheelbase: 1.7, accel: 6, top: 11, grip: 7, steer: 0.6, armour: 0.6,
    burn: 0.25, gun: null, ammo: 0, cam: 0.85, size: [-0.7, -1.3, 0.7, 1.3], height: 2,
    wheels: [[-0.6, 0.85, 0.22, 0.16, 1], [0.6, 0.85, 0.22, 0.16, 1], [-0.6, -0.8, 0.22, 0.16, 0], [0.6, -0.8, 0.22, 0.16, 0]],
  },
  // a fast jet: off the ground at 70 m/s, past Mach 1 flat out, a long-range
  // cannon; it can't hover and it stalls if it's too slow (car.js jetFly)
  jet: {
    name: 'Fighter jet', cargo: 0, seats: 1, col: 0xb8c4d8, radius: 3.2, armour: 1.5, fly: true, jet: true, burn: 0.6, gun: 'jetgun', ammo: 500,
    turret: [0, 2.0, 8.5], cam: 2.6, size: [-1.4, -7.8, 1.4, 9], height: 5.3, wheels: [], military: true,   // (parked: the fuselage blocks you, you can duck under the wings to climb in)
  },
  gunship: {
    name: 'Army helicopter', cargo: 2, seats: 2, col: 0x9acd32, radius: 2.2, armour: 2, fly: true, burn: 1.2, gun: 'chain', ammo: 400,
    turret: [0, 0.75, 2.7], cam: 2.3, size: [-2.9, -9.7, 2.9, 3.4], height: 4, rotor: [0, 3.6, 0], wheels: [], military: true,
  },
};

// Vehicle guns. All auto-aim like the car's turret; the cannon fires a shell
// that explodes where it lands (weapons.js Grenades.fire).
export const GUNS = {
  mg: { damage: 1, cooldown: 0.1, range: 110, label: 'AMMO', crate: 60 },
  heavy: { damage: 2, cooldown: 0.085, range: 120, label: 'AMMO', crate: 120 },
  chain: { damage: 2, cooldown: 0.06, range: 150, label: 'AMMO', crate: 150 },
  cannon: { cannon: true, cooldown: 1.3, range: 140, blast: 6, speed: 75, label: 'SHELLS', crate: 5 },
  jetgun: { damage: 4, cooldown: 0.05, range: 700, label: 'ROUNDS', crate: 200 },     // the jet's cannon: strafing runs, dragons
};

// ---------------------------------------------------------------- models
const rect = (x0, z0, x1, z1, y) => [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]];

// Model writer: the same model code draws a parked vehicle into a chunk (P
// moves it into place) and the one you drive (P leaves it alone).
export function writer(b, P = (p) => p) {
  const w = {
    line(a, c, col) { b.line(P(a), P(c), col); },
    tri(a, c, d) { b.tri(P(a), P(c), P(d)); },
    quad(a, c, d, e) { b.quad(P(a), P(c), P(d), P(e)); },
    ring(pts, col) { for (let i = 0; i < pts.length; i++) w.line(pts[i], pts[(i + 1) % pts.length], col); },
    // two rings of 4 (listed the same way round) joined into a solid: a box
    // with a tapered or sloped top
    hull(lo, hi, col, faces = true, cap = true) {
      w.ring(lo, col); w.ring(hi, col);
      for (let i = 0; i < 4; i++) {
        const j = (i + 1) % 4;
        w.line(lo[i], hi[i], col);
        if (faces) w.quad(lo[i], lo[j], hi[j], hi[i]);
      }
      if (faces && cap) w.quad(hi[0], hi[1], hi[2], hi[3]);
    },
    box(x0, y0, z0, x1, y1, z1, col, faces = true) { w.hull(rect(x0, z0, x1, z1, y0), rect(x0, z0, x1, z1, y1), col, faces); },
    // cross-sections (each a ring of the same number of points) joined into
    // a solid: shaped bodies - noses, tails, shoulders, sloping glass - for
    // a few lines more than a box. The ends are capped
    loft(secs, col, faces = true) {
      for (const S of secs) w.ring(S, col);
      for (let k = 1; k < secs.length; k++) {
        const A = secs[k - 1], B = secs[k];
        for (let i = 0; i < A.length; i++) {
          const j = (i + 1) % A.length;
          w.line(A[i], B[i], col);
          if (faces) w.quad(A[i], A[j], B[j], B[i]);
        }
      }
      if (faces) for (const S of [secs[0], secs[secs.length - 1]]) for (let i = 1; i + 1 < S.length; i++) w.tri(S[0], S[i], S[i + 1]);
    },
    // a thin square tube (exhausts, roll-cage bars, barrels)
    tube(a, c, r, col) {
      const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2];
      const L = Math.hypot(dx, dy, dz) || 1;
      let ux = 0, uy = 1, uz = 0;
      if (Math.abs(dy / L) > 0.9) { ux = 1; uy = 0; }
      // side = up x dir, up2 = dir x side
      let sx = uy * dz - uz * dy, sy = uz * dx - ux * dz, sz = ux * dy - uy * dx;
      const sl = Math.hypot(sx, sy, sz) || 1; sx /= sl; sy /= sl; sz /= sl;
      const tx = (dy * sz - dz * sy) / L, ty = (dz * sx - dx * sz) / L, tz = (dx * sy - dy * sx) / L;
      const ringAt = (p) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => [p[0] + (sx * i + tx * j) * r, p[1] + (sy * i + ty * j) * r, p[2] + (sz * i + tz * j) * r]);
      const A = ringAt(a), B = ringAt(c);
      w.ring(A, col); w.ring(B, col);
      for (let i = 0; i < 4; i++) w.line(A[i], B[i], col);
    },
  };
  return w;
}

// a wheel: two 8-sided rims across the axle (x), tread faces and two spokes
export function wheel(w, x, y, z, r, width, col = TYRE, outer = Math.sign(x) || 1) {
  const n = 8, A = [], B = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    A.push([x - width / 2, y + Math.cos(a) * r, z + Math.sin(a) * r]);
    B.push([x + width / 2, y + Math.cos(a) * r, z + Math.sin(a) * r]);
  }
  w.ring(A, col); w.ring(B, col);
  for (let i = 0; i < n; i += 2) w.line(A[i], B[i], col);
  for (let i = 0; i < n; i++) w.quad(A[i], A[(i + 1) % n], B[(i + 1) % n], B[i]);
  const S = outer < 0 ? A : B;        // spokes on the outside face, so you see it turn
  w.line(S[0], S[4], col); w.line(S[2], S[6], col);
}

// someone sitting astride (bike) or in a bucket seat (buggy), hands on the bars
export function riderModel(w, seatY, seatZ, handY, handZ, astride) {
  const sh = seatY + 0.58, lean = (handZ - seatZ) * 0.35;
  w.hull(rect(-0.16, seatZ - 0.1, 0.16, seatZ + 0.1, seatY), rect(-0.24, seatZ - 0.1 + lean, 0.24, seatZ + 0.1 + lean, sh), R_BODY, true, false);
  w.box(-0.11, sh + 0.06, seatZ + lean - 0.1, 0.11, sh + 0.32, seatZ + lean + 0.13, R_HEAD);
  for (const s of [-1, 1]) {
    w.tube([s * 0.22, sh - 0.05, seatZ + lean], [s * 0.26, handY, handZ - 0.05], 0.045, R_BODY);           // arms to the bars
    const knee = astride ? [s * 0.2, seatY + 0.05, seatZ + 0.45] : [s * 0.18, seatY + 0.28, seatZ + 0.5];
    w.tube([s * 0.1, seatY, seatZ], knee, 0.06, R_LEGS);                                                    // thigh
    w.tube(knee, [s * 0.2, astride ? seatY - 0.45 : seatY - 0.05, knee[2] + (astride ? -0.05 : 0.35)], 0.05, R_LEGS);
  }
}

// a wheel arch on a body side: the top half of an octagon round the wheel
function arch(w, x, z, r, col) {
  const pts = [];
  for (let i = 0; i <= 4; i++) { const a = Math.PI * (i / 4); pts.push([x, r + Math.sin(a) * (r + 0.1), z + Math.cos(a) * (r + 0.12)]); }
  for (let i = 0; i < 4; i++) w.line(pts[i], pts[i + 1], col);
}
// a flat outline on a side (x fixed), points as [y, z]
const sideRing = (w, x, pts, col) => w.ring(pts.map(([y, z]) => [x, y, z]), col);
// a flat outline on the front or back (z fixed), points as [x, y]
const endRing = (w, z, pts, col) => w.ring(pts.map(([x, y]) => [x, y, z]), col);

// The hatchback (yours has the bull bar and the turret you bolted on).
// A lofted body: cross-sections from the rear bumper to the nose (sill,
// flank, shoulder, beltline), then a glasshouse lofted the same way (hatch,
// roof, a raked windscreen), doors, arches, lights and the small things.
function carModel(w, col, mine) {
  // body section at z: half width, sill, shoulder, beltline heights
  const sec = (z, hw, sill, sh, belt) => [
    [-hw * 0.93, sill, z], [-hw, sill + 0.15, z], [-hw, sh, z], [-(hw - 0.07), belt, z],
    [hw - 0.07, belt, z], [hw, sh, z], [hw, sill + 0.15, z], [hw * 0.93, sill, z]];
  w.loft([
    sec(-2.25, 0.92, 0.45, 0.82, 0.96), sec(-2.1, 1.0, 0.36, 0.9, 1.02), sec(-1.0, 1.0, 0.33, 0.9, 1.0),
    sec(0.6, 1.0, 0.33, 0.9, 1.0), sec(1.6, 0.99, 0.35, 0.87, 0.95), sec(2.05, 0.95, 0.38, 0.78, 0.83), sec(2.25, 0.88, 0.45, 0.7, 0.74)], col);
  // the glasshouse: hatch glass, roof, windscreen (sections: belt corners, roof corners)
  const gl = (z, w0, yb, wt, yt) => [[-w0, yb, z], [-wt, yt, z], [wt, yt, z], [w0, yb, z]];
  w.loft([gl(-2.08, 0.9, 1.0, 0.72, 1.42), gl(-1.75, 0.92, 1.0, 0.78, 1.57), gl(0.3, 0.92, 1.0, 0.8, 1.6), gl(1.5, 0.9, 0.95, 0.9, 0.96)], GLASS);
  for (const s of [-1, 1]) {
    // pillars and the side windows (front and rear, split by the B pillar)
    w.line([s * 0.92, 1.0, -0.45], [s * 0.79, 1.59, -0.45], col);
    w.line([s * 0.92, 1.0, -1.75], [s * 0.78, 1.57, -1.75], col);
    // the windows lie on the sloping glass (0.92 wide at the belt, 0.8 at the roof)
    const on = (y, z) => [s * (0.925 - (y - 1.0) * 0.21), y, z];
    w.ring([on(1.05, 1.32), on(1.52, 0.4), on(1.52, -0.38), on(1.05, -0.38)], GLASS);
    w.ring([on(1.05, -0.52), on(1.52, -0.52), on(1.5, -1.62), on(1.05, -1.62)], GLASS);
    // door shut lines and handles
    const x = s * 1.005;
    w.line([x, 0.48, 1.25], [x, 0.98, 1.3], col); w.line([x, 0.48, -0.45], [x, 0.99, -0.45], col); w.line([x, 0.5, -1.6], [x, 0.99, -1.65], col);
    w.line([x, 0.48, 1.25], [x, 0.48, -1.6], col);
    w.line([x, 0.86, 0.1], [x, 0.86, -0.15], STEEL); w.line([x, 0.86, -1.15], [x, 0.86, -1.4], STEEL);
    // wheel arches, mirror, the side repeater
    arch(w, x, 1.45, 0.42, STEEL); arch(w, x, -1.45, 0.42, STEEL);
    w.box(s * 1.0, 0.98, 1.18, s * 1.16, 1.12, 1.32, col);
    w.line([x, 0.8, 1.75], [x, 0.8, 1.85], LIGHT);
  }
  // front: wraparound headlights, grille with slats, number plate, bumper
  for (const s of [-1, 1]) endRing(w, 2.255, [[s * 0.5, 0.62], [s * 0.86, 0.62], [s * 0.82, 0.72], [s * 0.55, 0.72]], LIGHT);
  endRing(w, 2.27, [[-0.42, 0.5], [0.42, 0.5], [0.42, 0.64], [-0.42, 0.64]], STEEL);
  for (const y of [0.55, 0.59]) w.line([-0.4, y, 2.27], [0.4, y, 2.27], STEEL);
  endRing(w, 2.27, [[-0.25, 0.4], [0.25, 0.4], [0.25, 0.47], [-0.25, 0.47]], PLATE);
  w.line([-0.86, 0.47, 2.26], [0.86, 0.47, 2.26], col);
  // wipers on the windscreen's foot, an aerial on the roof
  w.line([-0.65, 0.98, 1.4], [-0.1, 1.06, 1.32], STEEL); w.line([0.1, 0.98, 1.4], [0.6, 1.06, 1.32], STEEL);
  w.line([0.3, 1.58, -1.4], [0.42, 1.95, -1.6], STEEL);
  // back: tail lights, the hatch's shut line, plate, bumper, exhaust
  for (const s of [-1, 1]) endRing(w, -2.255, [[s * 0.62, 0.68], [s * 0.88, 0.68], [s * 0.88, 0.92], [s * 0.66, 0.92]], TAIL);
  w.line([-0.88, 0.62, -2.26], [0.88, 0.62, -2.26], col);
  endRing(w, -2.26, [[-0.25, 0.68], [0.25, 0.68], [0.25, 0.76], [-0.25, 0.76]], PLATE);
  w.tube([-0.55, 0.32, -2.1], [-0.55, 0.32, -2.32], 0.04, STEEL);
  if (mine) {
    w.line([-1.05, 0.4, 2.35], [1.05, 0.4, 2.35], col);
    w.line([-1.05, 0.9, 2.35], [1.05, 0.9, 2.35], col);
    for (const x of [-0.9, -0.3, 0.3, 0.9]) w.line([x, 0.4, 2.35], [x, 0.9, 2.35], col);
  }
}

// Supercar: a low wedge - nose almost on the road, glass canopy set back,
// air intakes in the flanks and a wing at the tail
function supercarModel(w, col) {
  w.hull([[-1.05, 0.3, -2.3], [1.05, 0.3, -2.3], [1.05, 0.3, 2.35], [-1.05, 0.3, 2.35]],
    [[-1.0, 0.85, -2.2], [1.0, 0.85, -2.2], [0.95, 0.55, 2.3], [-0.95, 0.55, 2.3]], col);
  w.hull([[-0.85, 0.82, -1.2], [0.85, 0.82, -1.2], [0.85, 0.7, 0.9], [-0.85, 0.7, 0.9]],
    [[-0.6, 1.15, -0.9], [0.6, 1.15, -0.9], [0.6, 1.12, -0.1], [-0.6, 1.12, -0.1]], GLASS);
  for (const x of [-1.06, 1.06]) w.ring([[x, 0.45, -1.0], [x, 0.45, 0.0], [x, 0.75, -0.3], [x, 0.75, -0.9]], col);
  // the rear wing on two struts
  w.line([-0.6, 0.85, -2.1], [-0.6, 1.2, -2.2], col); w.line([0.6, 0.85, -2.1], [0.6, 1.2, -2.2], col);
  w.hull([[-1.0, 1.2, -2.4], [1.0, 1.2, -2.4], [1.0, 1.2, -1.95], [-1.0, 1.2, -1.95]],
    [[-1.0, 1.28, -2.4], [1.0, 1.28, -2.4], [1.0, 1.25, -1.95], [-1.0, 1.25, -1.95]], col);
  w.ring([[-0.95, 0.5, 2.31], [-0.45, 0.5, 2.31], [-0.45, 0.55, 2.31], [-0.95, 0.55, 2.31]], LIGHT);
  w.ring([[0.45, 0.5, 2.31], [0.95, 0.5, 2.31], [0.95, 0.55, 2.31], [0.45, 0.55, 2.31]], LIGHT);
}

function bikeModel(w, col) {
  const rear = [0, 0.34, -0.72], front = [0, 0.34, 0.72];
  w.box(-0.15, 0.28, -0.25, 0.15, 0.62, 0.25, STEEL);                     // engine
  w.hull(rect(-0.16, -0.02, 0.16, 0.42, 0.68), rect(-0.12, 0.02, 0.12, 0.36, 0.92), col);   // tank
  w.box(-0.13, 0.82, -0.62, 0.13, 0.9, -0.04, col);                       // seat
  for (const s of [-1, 1]) {
    w.line([s * 0.07, rear[1], rear[2]], [s * 0.1, 0.82, -0.3], col);       // swing arm + rear frame
    w.line([s * 0.07, front[1], front[2]], [s * 0.08, 1.0, 0.42], STEEL);    // forks
  }
  w.line([0, 0.92, 0.38], [0, 0.55, -0.1], col);
  w.line([-0.36, 1.06, 0.42], [0.36, 1.06, 0.42], STEEL);                  // handlebars
  w.ring([[-0.08, 0.86, 0.5], [0.08, 0.86, 0.5], [0.08, 0.98, 0.5], [-0.08, 0.98, 0.5]], LIGHT);   // headlight
  w.line([0.18, 0.35, 0.1], [0.2, 0.45, -0.85], STEEL);                    // exhaust
}

// The panel van: a lofted cab nose on a tall load box, a sliding side door
// on its track, split rear doors with windows and handles, steps, mirrors
// on arms, a roof rack, and lights all round
function vanModel(w, col) {
  w.box(-1, 0.45, -2.6, 1, 2.4, 0.9, col);                                 // load box
  // the cab: lofted from the box's front to the bumper
  const sec = (z, hw, lo, belt, top, tw) => [[-hw, lo, z], [-hw, belt, z], [-tw, top, z], [tw, top, z], [hw, belt, z], [hw, lo, z]];
  w.loft([sec(0.9, 1.0, 0.45, 1.3, 2.38, 0.97), sec(1.35, 1.0, 0.45, 1.3, 2.3, 0.96), sec(2.25, 0.99, 0.45, 1.2, 1.42, 0.94), sec(2.5, 0.93, 0.5, 1.05, 1.12, 0.9)], col);
  w.ring([[0.85, 1.45, 2.3], [-0.85, 1.45, 2.3], [-0.85, 2.22, 1.42], [0.85, 2.22, 1.42]], GLASS);   // windscreen
  w.line([0, 1.45, 2.3], [0, 2.22, 1.42], col);
  for (const s of [-1, 1]) {
    const x = s * 1.005;
    sideRing(w, x, [[1.42, 1.0], [1.42, 2.0], [2.18, 1.4], [2.22, 1.0]], GLASS);          // door window
    w.line([x, 0.5, 0.95], [x, 2.2, 0.95], col); w.line([x, 0.5, 2.05], [x, 1.35, 2.15], col);   // cab door
    w.line([x, 1.2, 1.15], [x, 1.2, 1.35], STEEL);
    arch(w, x, 1.7, 0.45, STEEL); arch(w, x, -1.7, 0.45, STEEL);
    // mirror on an arm
    w.line([x, 1.6, 1.85], [s * 1.25, 1.65, 1.8], STEEL); w.box(s * 1.22, 1.45, 1.74, s * 1.32, 1.85, 1.86, col);
    w.box(s * 0.75, 0.32, 0.95, s * 1.0, 0.42, 1.45, STEEL);                // the step
    w.line([x, 0.85, -2.45], [x, 0.85, -2.3], TAIL);                        // side marker
  }
  // the sliding door (near side) and its track
  const sd = -1.005;
  sideRing(w, sd, [[0.5, 0.75], [2.25, 0.75], [2.25, -0.6], [0.5, -0.6]], col);
  w.line([sd, 1.5, 0.55], [sd, 1.5, 0.3], STEEL);
  w.line([sd, 2.28, 0.8], [sd, 2.28, -2.5], STEEL);
  // the other side: a stripe and a panel line
  w.line([1.005, 1.2, -2.4], [1.005, 1.2, 0.7], LIGHT); w.line([1.005, 0.5, -0.6], [1.005, 2.25, -0.6], col);
  // rear: two doors with windows and handles, tail lights up the corners, bumper, plate
  w.line([0, 0.5, -2.61], [0, 2.35, -2.61], col);
  for (const s of [-1, 1]) {
    endRing(w, -2.61, [[s * 0.15, 1.55], [s * 0.8, 1.55], [s * 0.8, 2.2], [s * 0.15, 2.2]], GLASS);
    w.line([s * 0.12, 1.2, -2.62], [s * 0.12, 1.35, -2.62], STEEL);
    endRing(w, -2.615, [[s * 0.86, 0.8], [s * 0.98, 0.8], [s * 0.98, 1.4], [s * 0.86, 1.4]], TAIL);
  }
  w.box(-1.0, 0.35, -2.72, 1.0, 0.55, -2.6, STEEL);
  endRing(w, -2.73, [[-0.25, 0.38], [0.25, 0.38], [0.25, 0.5], [-0.25, 0.5]], PLATE);
  // front: grille and badge, headlights, indicators, bumper, plate
  endRing(w, 2.51, [[-0.5, 0.75], [0.5, 0.75], [0.5, 0.98], [-0.5, 0.98]], STEEL);
  for (const y of [0.82, 0.9]) w.line([-0.48, y, 2.515], [0.48, y, 2.515], STEEL);
  for (const s of [-1, 1]) {
    endRing(w, 2.51, [[s * 0.58, 0.84], [s * 0.88, 0.84], [s * 0.86, 1.0], [s * 0.6, 1.0]], LIGHT);
    w.line([s * 0.62, 0.78, 2.51], [s * 0.85, 0.78, 2.51], INDIC);
  }
  w.box(-1.0, 0.4, 2.5, 1.0, 0.62, 2.62, STEEL);
  endRing(w, 2.63, [[-0.25, 0.44], [0.25, 0.44], [0.25, 0.56], [-0.25, 0.56]], PLATE);
  // a roof rack
  for (const s of [-1, 1]) w.line([s * 0.8, 2.55, -2.3], [s * 0.8, 2.55, 0.6], STEEL);
  for (const z of [-2.3, -1.2, -0.1, 0.6]) { w.line([-0.8, 2.55, z], [0.8, 2.55, z], STEEL); for (const s of [-1, 1]) w.line([s * 0.8, 2.4, z], [s * 0.8, 2.55, z], STEEL); }
}

// The delivery lorry: a cab-over with a split windscreen, sun visor, door
// and steps, mirrors on arms, grille and bumper; a chassis with a fuel tank,
// side guards and mudflaps; a ribbed box body with a roller shutter at the
// back and the firm's colour band along the side
function lorryModel(w, col) {
  // cab
  const sec = (z, hw, top, tw) => [[-hw, 0.75, z], [-hw, 2.2, z], [-tw, top, z], [tw, top, z], [hw, 2.2, z], [hw, 0.75, z]];
  w.loft([sec(2.0, 1.2, 3.15, 1.1), sec(3.6, 1.2, 3.15, 1.1), sec(3.95, 1.18, 2.95, 1.05)], col);
  for (const s of [-1, 1]) endRing(w, 3.96, [[s * 0.05, 1.85], [s * 1.0, 1.85], [s * 0.98, 2.75], [s * 0.05, 2.75]], GLASS);
  w.box(-1.1, 2.82, 3.9, 1.1, 2.95, 4.15, col);                             // sun visor
  endRing(w, 3.97, [[-0.75, 1.0], [0.75, 1.0], [0.75, 1.65], [-0.75, 1.65]], STEEL);   // grille
  for (const y of [1.15, 1.3, 1.45]) w.line([-0.72, y, 3.98], [0.72, y, 3.98], STEEL);
  for (const s of [-1, 1]) {
    endRing(w, 3.97, [[s * 0.8, 1.0], [s * 1.1, 1.0], [s * 1.1, 1.25], [s * 0.8, 1.25]], LIGHT);
    const x = s * 1.205;
    sideRing(w, x, [[1.9, 3.5], [2.75, 3.5], [2.75, 2.4], [1.9, 2.4]], GLASS);       // door window
    w.line([x, 0.8, 3.6], [x, 2.85, 3.6], col); w.line([x, 0.8, 2.3], [x, 2.85, 2.3], col);
    w.line([x, 1.6, 2.5], [x, 1.6, 2.7], STEEL);
    for (const y of [0.45, 0.75]) w.box(s * 0.95, y, 2.6, s * 1.22, y + 0.06, 3.3, STEEL);   // steps
    w.line([x, 2.6, 3.7], [s * 1.55, 2.6, 3.8], STEEL); w.box(s * 1.48, 2.1, 3.72, s * 1.62, 2.75, 3.88, col);   // mirror
  }
  w.box(-1.25, 0.45, 3.95, 1.25, 0.85, 4.15, STEEL);                         // bumper
  endRing(w, 4.16, [[-0.3, 0.55], [0.3, 0.55], [0.3, 0.7], [-0.3, 0.7]], PLATE);
  // chassis rails, fuel tank, side guards, mudflaps
  for (const s of [-1, 1]) w.box(s * 0.45, 0.55, -4.2, s * 0.8, 0.8, 2.0, STEEL, false);
  w.tube([1.0, 0.75, 1.2], [1.0, 0.75, 0.1], 0.28, STEEL);
  for (const s of [-1, 1]) {
    for (const y of [0.5, 0.8]) w.line([s * 1.2, y, -1.95], [s * 1.2, y, 2.1], STEEL);
    for (const z of [-1.95, 0.1, 2.1]) w.line([s * 1.2, 0.5, z], [s * 1.2, 0.8, z], STEEL);
    w.box(s * 0.9, 0.2, -4.0, s * 1.2, 0.9, -3.95, STEEL, false);
  }
  // the box body, ribbed, with the colour band and a roller shutter
  w.box(-1.3, 1.0, -4.25, 1.3, 3.6, 1.9, BOX);
  for (let z = -3.75; z < 1.9; z += 0.75) for (const s of [-1, 1]) w.line([s * 1.31, 1.0, z], [s * 1.31, 3.6, z], BOX);
  for (const s of [-1, 1]) { w.line([s * 1.31, 2.4, -4.2], [s * 1.31, 2.4, 1.85], col); w.line([s * 1.31, 2.8, -4.2], [s * 1.31, 2.8, 1.85], col); }
  for (let y = 1.2; y < 3.5; y += 0.22) w.line([-1.15, y, -4.26], [1.15, y, -4.26], STEEL);
  for (const s of [-1, 1]) {
    w.line([s * 1.15, 1.05, -4.26], [s * 1.15, 3.5, -4.26], STEEL);
    endRing(w, -4.27, [[s * 0.95, 0.6], [s * 1.25, 0.6], [s * 1.25, 0.85], [s * 0.95, 0.85]], TAIL);
  }
  w.box(-1.25, 0.55, -4.4, 1.25, 0.7, -4.25, STEEL);                        // rear underrun bar
}

function buggyModel(w, col) {
  w.hull(rect(-0.8, -1.5, 0.8, 1.2, 0.45), rect(-0.8, -1.5, 0.8, 1.2, 0.7), col);       // floor pan
  w.hull(rect(-0.6, 1.2, 0.6, 1.2, 0.45), rect(-0.6, 1.2, 0.6, 1.2, 0.7), col, false);
  w.line([-0.6, 0.7, 1.2], [0, 0.55, 1.75], col); w.line([0.6, 0.7, 1.2], [0, 0.55, 1.75], col);   // nose wedge
  w.box(-0.5, 0.7, -1.65, 0.5, 1.1, -1.0, STEEL);                          // engine
  // roll cage
  const roof = [[0.62, 1.75, -0.75], [-0.62, 1.75, -0.75], [-0.62, 1.75, 0.15], [0.62, 1.75, 0.15]];
  w.ring(roof, col);
  for (const [x, z, rx, rz] of [[0.75, -1.0, 0.62, -0.75], [-0.75, -1.0, -0.62, -0.75], [0.7, 0.55, 0.62, 0.15], [-0.7, 0.55, -0.62, 0.15]]) {
    w.tube([x, 0.7, z], [rx, 1.75, rz], 0.04, col);
  }
  w.line([0.62, 1.75, 0.15], [0.55, 0.75, 1.15], col); w.line([-0.62, 1.75, 0.15], [-0.55, 0.75, 1.15], col);
  w.line([0.62, 1.75, -0.3], [-0.62, 1.75, -0.3], col);
  w.box(-0.3, 0.7, -0.9, 0.3, 1.25, -0.6, STEEL, false);                  // seat back
  w.ring([[-0.2, 1.1, 0.35], [0.2, 1.1, 0.35], [0.2, 1.0, 0.45], [-0.2, 1.0, 0.45]], STEEL);   // steering wheel
  w.line([0, 1.05, 0.4], [0, 0.75, 0.9], STEEL);
}

function truckModel(w, col) {
  w.box(-1.2, 0.7, 1.7, 1.2, 2.9, 3.95, col);                              // cab (cab-over)
  w.ring([[1.0, 1.9, 3.96], [-1.0, 1.9, 3.96], [-1.0, 2.7, 3.96], [1.0, 2.7, 3.96]], GLASS);
  w.line([0, 1.9, 3.96], [0, 2.7, 3.96], GLASS);
  w.box(-1.25, 0.9, -4.0, 1.25, 1.5, 1.4, col);                            // bed
  // canvas tilt over hoops: solid, so you can't see through it
  const hoops = [-3.8, -2.3, -0.8, 1.2].map((z) => Array.from({ length: 6 }, (_, i) => {
    const t = (i / 5) * Math.PI; return [Math.cos(t) * 1.25, 1.5 + Math.sin(t) * 1.5, z];
  }));
  for (let k = 0; k < hoops.length; k++) {
    for (let i = 0; i < 5; i++) {
      w.line(hoops[k][i], hoops[k][i + 1], DARK);
      if (k) w.quad(hoops[k - 1][i], hoops[k - 1][i + 1], hoops[k][i + 1], hoops[k][i]);
    }
    if (k) for (const i of [0, 5]) w.line(hoops[k - 1][i], hoops[k][i], DARK);
  }
  w.line(hoops[0][2], hoops[3][2], DARK); w.line(hoops[0][3], hoops[3][3], DARK);
  w.ring([[-0.95, 1.0, 3.96], [-0.6, 1.0, 3.96], [-0.6, 1.2, 3.96], [-0.95, 1.2, 3.96]], LIGHT);
  w.ring([[0.6, 1.0, 3.96], [0.95, 1.0, 3.96], [0.95, 1.2, 3.96], [0.6, 1.2, 3.96]], LIGHT);
}

function armouredModel(w, col) {
  const lo = rect(-1.25, -3.0, 1.25, 3.0, 0.7);
  const mid = [[-1.35, 1.6, -3.0], [1.35, 1.6, -3.0], [1.35, 1.6, 2.4], [-1.35, 1.6, 2.4]];
  const top = [[-1.05, 2.3, -2.6], [1.05, 2.3, -2.6], [1.05, 2.3, 1.5], [-1.05, 2.3, 1.5]];
  w.hull(lo, mid, col, true, false);
  w.hull(mid, top, col);
  for (const s of [-1, 1]) w.line([s * 1.36, 1.3, -2.6], [s * 1.36, 1.3, 2.2], DARK);    // armour seam
  w.ring([[-0.7, 1.95, 1.9], [0.7, 1.95, 1.9], [0.7, 2.05, 1.8], [-0.7, 2.05, 1.8]], GLASS);  // vision slit
  w.ring([[-0.5, 1.6, -3.01], [0.5, 1.6, -3.01], [0.5, 0.9, -3.01], [-0.5, 0.9, -3.01]], DARK);   // rear door
}

function tankModel(w, col) {
  w.hull(rect(-1.5, -3.4, 1.5, 3.3, 0.55), [[-1.45, 1.7, -3.2], [1.45, 1.7, -3.2], [1.45, 1.7, 2.5], [-1.45, 1.7, 2.5]], col);
  // tracks: the classic rounded-off outline, solid, with tread bars on top
  const prof = [[-3.85, 0.55], [-3.4, 0.05], [3.4, 0.05], [3.95, 0.6], [3.45, 0.95], [-3.45, 0.95]];
  for (const s of [-1, 1]) {
    const A = prof.map(([z, y]) => [s * 1.45, y, z]), B = prof.map(([z, y]) => [s * 2.0, y, z]);
    w.ring(A, DARK); w.ring(B, DARK);
    for (let i = 0; i < prof.length; i++) {
      const j = (i + 1) % prof.length;
      w.quad(A[i], A[j], B[j], B[i]);
      if (i % 2 === 0) w.line(A[i], B[i], DARK);
    }
    for (let z = -3.2; z <= 3.2; z += 0.8) w.line([s * 1.45, 0.96, z], [s * 2.0, 0.96, z], DARK);
  }
}

// A golf cart: a low tub with a bench seat, a canopy on four posts, a bag of clubs on the back
function cartModel(w, col) {
  const GREEN = rgb(0x3cff7a);
  w.hull(rect(-0.65, -1.2, 0.65, 1.25, 0.3), rect(-0.68, -1.25, 0.68, 1.3, 0.75), col);
  w.hull(rect(-0.6, 0.6, 0.6, 1.3, 0.75), rect(-0.55, 0.85, 0.55, 1.3, 1.0), col);           // the bonnet
  w.box(-0.6, 0.75, -0.55, 0.6, 0.95, 0.05, GREEN);                                          // the seat
  w.box(-0.6, 0.95, -0.6, 0.6, 1.5, -0.5, GREEN, false);                                    // the seat back
  for (const [x, z] of [[-0.6, 0.55], [0.6, 0.55], [-0.6, -0.95], [0.6, -0.95]]) w.line([x, 0.75, z], [x, 1.95, z], STEEL);
  w.hull(rect(-0.7, -1.05, 0.7, 0.65, 1.95), rect(-0.68, -1.0, 0.68, 0.6, 2.02), col);      // the canopy
  w.line([-0.45, 0.95, 0.55], [-0.35, 1.2, 0.3], STEEL); ringXZ(w, -0.33, 0.28, 0.14, 1.2, STEEL);   // the steering wheel
  // a golf bag with clubs sticking out
  w.box(-0.2, 0.75, -1.2, 0.2, 1.5, -0.9, rgb(0xff3b3b));
  for (const x of [-0.12, 0, 0.12]) w.line([x, 1.5, -1.05], [x + 0.04, 1.75, -1.02], STEEL);
}

// A fighter: a six-sided fuselage tapering to a pointed nose, the canopy,
// swept wings with a missile under each, tailplanes, twin fins leaning out,
// intakes either side and the nozzle; a nose wheel and two main legs.
// Local: +z forward (the nose at z 9), +x the left, the wheels on y = 0.
function jetModel(w, col) {
  const y = 2.2, RED = rgb(0xff3b3b);
  const ring = (z, r, k = 0.8) => Array.from({ length: 6 }, (_, i) => { const t = (i / 6) * Math.PI * 2; return [Math.cos(t) * r, y + Math.sin(t) * r * k, z]; });
  const st = [ring(-7.5, 0.7), ring(-3.5, 1.05), ring(3.5, 0.95), ring(6.5, 0.45)];
  for (let k = 0; k < st.length; k++) {
    w.ring(st[k], col);
    if (k) for (let i = 0; i < 6; i++) { w.quad(st[k - 1][i], st[k - 1][(i + 1) % 6], st[k][(i + 1) % 6], st[k][i]); if (i % 2 === 0) w.line(st[k - 1][i], st[k][i], col); }
  }
  const nose = [0, y - 0.05, 9];
  for (let i = 0; i < 6; i++) { w.line(st[3][i], nose, col); w.tri(st[3][i], st[3][(i + 1) % 6], nose); }
  w.quad(...st[0]); w.quad(st[0][0], st[0][3], st[0][4], st[0][5]);
  ringXZ(w, 0, -7.55, 0.5, y, LIGHT);                                         // the nozzle
  // canopy: a bubble frame over the cockpit
  const cp = [[0.5, y + 0.7, 2.4], [0.42, y + 0.62, 5.4], [-0.42, y + 0.62, 5.4], [-0.5, y + 0.7, 2.4]];
  w.ring(cp, GLASS); w.line([0, y + 1.15, 2.8], [0, y + 0.75, 5.2], GLASS); w.line([0.5, y + 0.7, 2.4], [0, y + 1.15, 2.8], GLASS); w.line([-0.5, y + 0.7, 2.4], [0, y + 1.15, 2.8], GLASS);
  for (const sd of [-1, 1]) {
    const wing = [[sd * 0.9, y - 0.1, 1.5], [sd * 0.9, y - 0.1, -4.5], [sd * 5.8, y - 0.25, -5.6], [sd * 5.8, y - 0.25, -3.8]];
    w.ring(wing, col); w.quad(...wing);
    const tp = [[sd * 0.7, y, -5.8], [sd * 0.7, y, -7.6], [sd * 2.9, y, -7.9], [sd * 2.9, y, -7.1]];
    w.ring(tp, col); w.quad(...tp);
    const fin = [[sd * 0.75, y + 0.5, -5.2], [sd * 0.75, y + 0.5, -7.4], [sd * 1.4, y + 3.1, -7.9], [sd * 1.4, y + 3.1, -6.7]];
    w.ring(fin, col); w.quad(...fin);
    w.ring([[sd * 0.95, y - 0.4, 2.6], [sd * 1.35, y - 0.4, 2.6], [sd * 1.35, y + 0.35, 2.6], [sd * 0.95, y + 0.35, 2.6]], col);   // intake
    w.line([sd * 1.35, y - 0.4, 2.6], [sd * 1.0, y - 0.3, -1.5], col);
    w.line([sd * 3.4, y - 0.6, -0.6], [sd * 3.4, y - 0.6, -4.4], RED);                 // missile
    w.line([sd * 3.4, y - 0.25, -2.2], [sd * 3.4, y - 0.6, -2.4], STEEL);
    w.line([sd * 1.5, 0, -1], [sd * 1.0, y - 0.6, -1], STEEL);                          // main gear
    ringYZ(w, sd * 1.5, 0.35, -1, 0.35, TYRE);
  }
  w.line([0, 0, 5.6], [0, y - 0.7, 5.6], STEEL);                                        // nose gear
  ringYZ(w, 0, 0.3, 5.6, 0.3, TYRE);
}
function ringXZ(w, x, z, r, y, col) { w.ring(Array.from({ length: 8 }, (_, i) => { const t = (i / 8) * Math.PI * 2; return [x + Math.cos(t) * r, y + Math.sin(t) * r, z]; }), col); }
function ringYZ(w, x, y, z, r, col) { w.ring(Array.from({ length: 8 }, (_, i) => { const t = (i / 8) * Math.PI * 2; return [x, y + Math.sin(t) * r, z + Math.cos(t) * r]; }), col); }

function heliModel(w, col, military) {
  const lo = [[1.0, 0.9, -2.4], [-1.0, 0.9, -2.4], [-1.0, 0.9, 2.6], [1.0, 0.9, 2.6]];
  const belt = [[1.25, 1.9, -2.6], [-1.25, 1.9, -2.6], [-1.25, 1.9, 3.0], [1.25, 1.9, 3.0]];
  const hi = [[0.85, 3.0, -2.2], [-0.85, 3.0, -2.2], [-0.85, 3.0, 1.4], [0.85, 3.0, 1.4]];
  w.hull(lo, belt, col, true, false);
  w.hull(belt, hi, col);
  w.quad(lo[0], lo[1], lo[2], lo[3]);
  // the big windscreen on the sloping nose, and door frames
  w.ring([[1.1, 1.95, 2.9], [-1.1, 1.95, 2.9], [-0.8, 2.9, 1.5], [0.8, 2.9, 1.5]], GLASS);
  w.line([0, 1.95, 2.95], [0, 2.9, 1.5], GLASS);
  for (const s of [-1, 1]) w.ring([[s * 1.2, 1.1, 0.2], [s * 1.2, 1.1, 1.7], [s * 1.0, 2.8, 1.3], [s * 1.0, 2.8, 0.2]], GLASS);
  // tail boom (tapering), fin
  const b0 = [[0.4, 1.8, -2.5], [-0.4, 1.8, -2.5], [-0.4, 2.6, -2.5], [0.4, 2.6, -2.5]];
  const b1 = [[0.12, 2.5, -9], [-0.12, 2.5, -9], [-0.12, 2.8, -9], [0.12, 2.8, -9]];
  w.ring(b0, col); w.ring(b1, col);
  for (let i = 0; i < 4; i++) { w.line(b0[i], b1[i], col); w.quad(b0[i], b0[(i + 1) % 4], b1[(i + 1) % 4], b1[i]); }
  const fin = [[0, 2.4, -8.4], [0, 2.4, -9.5], [0, 4.6, -9.7], [0, 4.6, -9.1]];
  w.ring(fin, col); w.quad(fin[0], fin[1], fin[2], fin[3]);
  // skids with upturned toes
  for (const s of [-1.3, 1.3]) {
    w.line([s, 0, -2.6], [s, 0, 2.6], STEEL); w.line([s, 0, 2.6], [s, 0.35, 3.1], STEEL);
    w.line([s, 0, -1.5], [s * 0.8, 0.9, -1.4], STEEL); w.line([s, 0, 1.5], [s * 0.8, 0.9, 1.4], STEEL);
  }
  w.line([0, 3.0, 0], [0, 3.6, 0], STEEL);                                  // rotor mast
  if (military) {
    // stub wings with rocket pods
    for (const s of [-1, 1]) {
      w.line([s * 1.2, 1.6, 0.2], [s * 2.8, 1.5, 0.2], col);
      w.line([s * 1.2, 1.6, -0.6], [s * 2.8, 1.5, -0.6], col);
      w.line([s * 2.8, 1.5, -0.6], [s * 2.8, 1.5, 0.2], col);
      w.tube([s * 2.8, 1.2, -0.9], [s * 2.8, 1.2, 0.7], 0.22, col);
    }
  }
}

// Speedboat: y = 0 is the waterline. A pointed bow, a deck at 0.9 m, a
// windscreen, two seats, an outboard motor; the hull is solid
function boatModel(w, col) {
  const deck = [[0, 0.95, 3.5], [-0.95, 0.9, 2.1], [-1.12, 0.9, -0.4], [-1.05, 0.9, -3.0], [1.05, 0.9, -3.0], [1.12, 0.9, -0.4], [0.95, 0.9, 2.1]];
  const keel = [[0, -0.05, 3.1], [-0.6, -0.3, 1.8], [-0.85, -0.35, -0.4], [-0.8, -0.3, -3.0], [0.8, -0.3, -3.0], [0.85, -0.35, -0.4], [0.6, -0.3, 1.8]];
  w.ring(deck, col); w.ring(keel, col);
  for (let i = 0; i < 7; i++) {
    const j = (i + 1) % 7;
    w.line(deck[i], keel[i], col);
    w.quad(deck[i], deck[j], keel[j], keel[i]);
  }
  for (let i = 1; i < 6; i++) w.tri(deck[0], deck[i], deck[i + 1]);                 // the deck
  for (const s of [-1, 1]) w.line([s * 1.02, 0.55, 2.0], [s * 1.06, 0.55, -2.95], STEEL);   // rubbing strake
  // windscreen and its frame
  w.ring([[-0.85, 0.92, 0.7], [0.85, 0.92, 0.7], [0.7, 1.5, 0.3], [-0.7, 1.5, 0.3]], GLASS);
  w.line([0, 0.92, 0.75], [0, 1.5, 0.3], GLASS);
  for (const x of [-0.45, 0.45]) w.box(x - 0.28, 0.9, -1.1, x + 0.28, 1.25, -0.5, STEEL, false);   // seats
  // the outboard: a box on the transom with its leg down into the water
  w.box(-0.28, 0.6, -3.45, 0.28, 1.45, -3.0, STEEL);
  w.line([0, 0.6, -3.25], [0, -0.55, -3.25], STEEL);
  w.ring([[-0.3, 0.92, 3.0], [0.3, 0.92, 3.0], [0, 0.92, 3.3]], LIGHT);              // nav light
}

// rotor blades (the moving rotor in car.js uses this at the mast top)
export function rotorBlades(w, y, angle, col = STEEL, r = 6) {
  for (let k = 0; k < 4; k++) {
    const t = angle + k * Math.PI / 2, c = Math.cos(t), s = Math.sin(t);
    const nx = -s * 0.22, nz = c * 0.22;          // blade width
    w.line([0, y, 0], [c * r + nx, y - 0.05, s * r + nz], col);
    w.line([nx, y, nz], [c * r + nx, y - 0.05, s * r + nz], col);
    w.line([0, y, 0], [c * r, y - 0.05, s * r], col);
  }
}
export function tailRotor(w, col = STEEL) {
  w.line([0.25, 3.4 - 1.1, -9.2], [0.25, 3.4 + 1.1, -9.2], col);
  w.line([0.25, 3.4, -9.2 - 1.1], [0.25, 3.4, -9.2 + 1.1], col);
}

// Turret models, origin at the turret's pivot, barrel along +z
export function turretModel(w, gun, col) {
  const red = rgb(0xff3b3b);
  if (gun === 'mg') {
    w.box(-0.35, 0, -0.4, 0.35, 0.35, 0.4, red);
    w.box(-0.07, 0.1, 0.4, 0.07, 0.24, 1.6, red, false);
  } else if (gun === 'heavy') {
    w.hull(rect(-0.6, -0.7, 0.6, 0.6, 0), rect(-0.45, -0.55, 0.45, 0.45, 0.5), col);
    for (const x of [-0.14, 0.14]) w.tube([x, 0.25, 0.5], [x, 0.25, 2.0], 0.06, STEEL);
  } else if (gun === 'cannon') {
    w.hull(rect(-1.3, -1.6, 1.3, 1.2, 0), rect(-1.1, -1.4, 1.1, 1.0, 0.9), col);
    w.tube([0, 0.45, 1.0], [0, 0.5, 5.2], 0.12, col);
    w.box(-0.18, 0.32, 5.0, 0.18, 0.66, 5.45, col, false);                 // muzzle brake
    w.ring([[-0.35, 0.91, -0.8], [0.35, 0.91, -0.8], [0.35, 0.91, -0.1], [-0.35, 0.91, -0.1]], DARK);   // hatch
  } else if (gun === 'chain') {
    w.box(-0.25, -0.35, -0.25, 0.25, 0, 0.25, STEEL);
    for (const x of [-0.08, 0, 0.08]) w.line([x, -0.18, 0.25], [x, -0.18, 1.4], STEEL);
  }
}

// The whole vehicle, every part in place. `parked`: wheels, turret and rotor
// are drawn too (static); the driven one adds those as moving parts itself.
export function drawVehicle(w, type, colHex, parked) {
  const s = SPECS[type], col = rgb(colHex ?? s.col);
  if (type === 'car' || type === 'hatch') carModel(w, col, type === 'car');
  else if (type === 'supercar') supercarModel(w, col);
  else if (type === 'bike') bikeModel(w, col);
  else if (type === 'van') vanModel(w, col);
  else if (type === 'buggy') buggyModel(w, col);
  else if (type === 'truck') truckModel(w, col);
  else if (type === 'lorry') lorryModel(w, col);
  else if (type === 'armoured') armouredModel(w, col);
  else if (type === 'tank') tankModel(w, col);
  else if (type === 'boat') boatModel(w, col);
  else if (s.jet) jetModel(w, col);
  else if (type === 'cart') cartModel(w, col);
  else if (s.fly) heliModel(w, col, !!s.military);
  if (!parked) return;
  for (const [x, z, r, wd] of s.wheels) wheel(w, x, r, z, r, wd);
  if (s.gun) {
    const [tx, ty, tz] = s.turret;
    turretModel(writer({ line: (a, c, k) => w.line(a, c, k), tri: (a, c, d) => w.tri(a, c, d), quad: (a, c, d, e) => w.quad(a, c, d, e) },
      ([x, y, z]) => [x + tx, y + ty, z + tz]), s.gun, col);
  }
  if (s.rotor) { rotorBlades(w, s.rotor[1], 0.4); tailRotor(w); }
}

// A parked vehicle record. Rules for what's in the tank: the army keeps its
// vehicles fuelled and armed; anything abandoned has whatever was left.
export function makeVehicle(id, type, x, z, yaw, colHex = null, military = false) {
  const s = SPECS[type];
  const r = mulberry32(hash32(Math.round(x * 10), Math.round(z * 10), 811))();
  return {
    id, type, x, z, yaw, col: colHex ?? s.col,
    fuel: military ? 100 : Math.round(20 + r * 60), health: 100, ammo: s.ammo,
  };
}

// The world-space box a parked vehicle takes up (its rotated footprint)
function footprint(rec, y) {
  const [x0, z0, x1, z1] = SPECS[rec.type].size, c = Math.cos(rec.yaw), s = Math.sin(rec.yaw);
  let ax = Infinity, az = Infinity, bx = -Infinity, bz = -Infinity;
  for (const [lx, lz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) {
    const wx = rec.x + lx * c + lz * s, wz = rec.z - lx * s + lz * c;
    ax = Math.min(ax, wx); bx = Math.max(bx, wx); az = Math.min(az, wz); bz = Math.max(bz, wz);
  }
  return { x0: ax, z0: az, x1: bx, z1: bz, top: y + SPECS[rec.type].height };
}

// local -> world for a parked vehicle sitting on the ground at its spot
const placer = (rec, y) => {
  const c = Math.cos(rec.yaw), s = Math.sin(rec.yaw);
  return ([x, yy, z]) => [rec.x + x * c + z * s, y + yy, rec.z - x * s + z * c];
};

// Bake a parked vehicle into a chunk being built
export function bakeVehicle(b, out, world, rec) {
  // boats float: they sit at the water's surface, not on the river bed
  // (rec.deck: parked on a deck above the ground - a carrier's flight deck)
  const y = rec.deck ?? (SPECS[rec.type].boat ? (world.waterAt(rec.x, rec.z) ?? world.height(rec.x, rec.z)) : world.height(rec.x, rec.z));
  rec.y = y;
  drawVehicle(writer(b, placer(rec, y)), rec.type, rec.col, true);
  const c = footprint(rec, y);
  c.vehicle = rec.id;
  out.colliders.push(c);
  out.vehicles.push(rec);
}

// ---------------------------------------------------------------- the Fleet
// Vehicles you drove and then swapped for another. A wreck stays a wreck.
// At most MAX_LEFT are kept: older ones are "towed away" (quietly dropped).
const MAX_LEFT = 8;
export class Fleet {
  constructor(scene, world, faceMat, lineMat) {
    this.scene = scene; this.world = world;
    this.faceMat = faceMat; this.lineMat = lineMat;
    this.left = [];
    this.colliders = [];
    this.group = new THREE.Group();
    scene.add(this.group);
    this.n = 0;
  }

  // the car you're stepping out of for good
  leave(car) {
    this.left.push({
      id: 'left' + (this.n++), type: car.type, col: car.col, x: car.pos.x, z: car.pos.z, y: car.pos.y,
      yaw: car.heading, fuel: car.fuel, health: car.health, ammo: car.ammo,
    });
    if (this.left.length > MAX_LEFT) this.left.shift();
    this.rebuild();
  }

  take(rec) {
    this.left = this.left.filter((r) => r !== rec);
    this.rebuild();
  }

  rebuild() {
    for (const o of this.group.children) o.geometry.dispose();
    this.group.clear();
    this.colliders.length = 0;
    if (!this.left.length) return;
    const b = new GeoBuilder();
    for (const rec of this.left) {
      // a burnt-out wreck is drawn dull
      const col = rec.health > 0 ? rec.col : 0x555560;
      drawVehicle(writer(b, placer(rec, rec.y)), rec.type, col, true);
      const c = footprint(rec, rec.y);
      c.vehicle = rec.id;
      this.colliders.push(c);
    }
    const g = b.build();
    if (g.faces) this.group.add(new THREE.Mesh(g.faces, this.faceMat));
    if (g.lines) this.group.add(new THREE.LineSegments(g.lines, this.lineMat));
  }
}

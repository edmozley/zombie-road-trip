// Farm animals: cows, sheep, pigs and chickens.
//
// Chunks list the pens (out.animals: kind, a rectangle, how many); this file
// keeps the animals of the pens near you alive and draws them into the FX
// buffer each frame, so they cost nothing in the static chunk meshes.
// Nothing about an animal is saved: a pen's animals are made from its id
// when you come near and forgotten when its chunk unloads.
//
// Rules:
//  - they wander inside their pen: pick a spot, walk there, graze a while
//  - they run from you - on foot when you get close, much sooner from a
//    vehicle (and the faster it's going, the sooner)
//  - sheep keep together: each one's next spot is pulled towards the flock
//  - chickens dart about in short quick bursts, pecking in between
//  - only pens within 160 m are animated, and animals are drawn within 120 m
//    (chickens, being small, within 60 m)
import { mulberry32, hash32 } from './noise.js';
import { rgb } from './geo.js';

// len/wid/body: body box (m); leg: leg length; head: head box size; walk/run:
// speeds (m/s); turn: rad/s; scare: how close you get on foot before it runs
export const KINDS = {
  cow: { len: 2.2, wid: 0.8, body: 0.85, leg: 0.75, head: 0.5, walk: 1.0, run: 4.5, turn: 1.6, scare: 9, graze: [4, 12], hop: 14, col: rgb(0xf0f0f4), patch: rgb(0x8a8aa8) },
  sheep: { len: 1.25, wid: 0.75, body: 0.65, leg: 0.45, head: 0.32, walk: 0.8, run: 4.0, turn: 2.2, scare: 14, graze: [3, 9], hop: 8, col: rgb(0xfff3c4), face: rgb(0x9a9ab8) },
  pig: { len: 1.35, wid: 0.62, body: 0.6, leg: 0.28, head: 0.34, walk: 0.7, run: 3.0, turn: 2.0, scare: 6, graze: [3, 10], hop: 5, col: rgb(0xff8fc8) },
  chicken: { len: 0.38, wid: 0.26, body: 0.28, leg: 0.22, head: 0.15, walk: 0.8, run: 3.2, turn: 7, scare: 4, graze: [0.4, 1.8], hop: 2.5, col: rgb(0xf8f8ff), comb: rgb(0xff3b3b), beak: rgb(0xffd23c) },
};
const ACTIVE = 160, DRAW = 120, SMALL = 60, FACES = 80;   // solid within 80 m, wireframe beyond
const INSET = 1;                                  // keep clear of the fence

export class Animals {
  constructor(world) {
    this.world = world;
    this.pens = new Map();      // chunk -> its pens
    this.herds = new Map();     // pen id -> { pen, list, rnd }
  }

  addChunk(ch) { if (ch.animals && ch.animals.length) this.pens.set(ch, ch.animals); }
  removeChunk(ch) {
    const list = this.pens.get(ch);
    if (!list) return;
    for (const p of list) this.herds.delete(p.id);
    this.pens.delete(ch);
  }

  // every animal near (x, z): for tests and the debug line
  near(x, z, r) {
    const got = [];
    for (const h of this.herds.values()) for (const a of h.list) if (Math.hypot(a.x - x, a.z - z) < r) got.push(a);
    return got;
  }

  herd(pen) {
    let h = this.herds.get(pen.id);
    if (h) return h;
    const rnd = mulberry32(hash32(Math.round(pen.x0 * 10), Math.round(pen.z0 * 10), 4242));
    const list = [];
    for (let i = 0; i < pen.n; i++) {
      const x = pen.x0 + INSET + rnd() * (pen.x1 - pen.x0 - 2 * INSET), z = pen.z0 + INSET + rnd() * (pen.z1 - pen.z0 - 2 * INSET);
      list.push({ kind: pen.kind, x, z, h: rnd() * Math.PI * 2, tx: x, tz: z, wait: rnd() * 6, speed: 0, step: rnd() * 6, y: this.world.height(x, z), yx: x, yz: z });
    }
    h = { pen, list, rnd };
    this.herds.set(pen.id, h);
    return h;
  }

  // me: { x, z, vehicle, speed } - who the animals are afraid of
  update(dt, me, f) {
    dt = Math.min(dt, 0.1);
    for (const pens of this.pens.values()) {
      for (const pen of pens) {
        const cx = (pen.x0 + pen.x1) / 2, cz = (pen.z0 + pen.z1) / 2;
        const far = Math.hypot(cx - me.x, cz - me.z) - Math.hypot(pen.x1 - pen.x0, pen.z1 - pen.z0) / 2;
        if (far > ACTIVE) continue;
        const h = this.herd(pen);
        const k = KINDS[pen.kind];
        let fx = 0, fz = 0;
        if (pen.kind === 'sheep') { for (const a of h.list) { fx += a.x; fz += a.z; } fx /= h.list.length; fz /= h.list.length; }
        for (const a of h.list) {
          this.move(a, k, pen, h.rnd, me, dt, fx, fz);
          if (f) {
            const d = Math.hypot(a.x - me.x, a.z - me.z);
            if (d < (pen.kind === 'chicken' ? SMALL : DRAW)) drawAnimal(f, a, k, d < FACES);
          }
        }
      }
    }
  }

  move(a, k, pen, rnd, me, dt, fx, fz) {
    const x0 = pen.x0 + INSET, x1 = pen.x1 - INSET, z0 = pen.z0 + INSET, z1 = pen.z1 - INSET;
    const dx = a.x - me.x, dz = a.z - me.z, d = Math.hypot(dx, dz);
    // a vehicle scares them from further off, more so the faster it goes
    const scare = me.vehicle ? k.scare * 1.6 + me.speed * 1.2 : k.scare;
    let want = null, speed = 0;
    if (d < scare && d > 0.01) {
      // run directly away - and if that's into the fence, along it instead
      let ax = dx / d, az = dz / d;
      if ((a.x <= x0 + 0.5 && ax < 0) || (a.x >= x1 - 0.5 && ax > 0)) ax = 0;
      if ((a.z <= z0 + 0.5 && az < 0) || (a.z >= z1 - 0.5 && az > 0)) az = 0;
      if (ax === 0 && az === 0) { ax = a.x < (x0 + x1) / 2 ? 1 : -1; }      // cornered: bolt across
      want = Math.atan2(ax, az);
      speed = k.run * (1 - d / scare * 0.4);
      a.wait = 0.5 + rnd() * 1.5;          // then stop and stare a moment
      a.tx = a.x; a.tz = a.z;
      a.scared = true;
    } else if (a.wait > 0) {
      a.wait -= dt;
      a.scared = false;
    } else {
      const ddx = a.tx - a.x, ddz = a.tz - a.z, dd = Math.hypot(ddx, ddz);
      if (dd < 0.4) {
        // arrived: graze, then choose the next spot (sheep drift towards the flock)
        a.wait = k.graze[0] + rnd() * (k.graze[1] - k.graze[0]);
        let nx = a.x + (rnd() - 0.5) * 2 * k.hop, nz = a.z + (rnd() - 0.5) * 2 * k.hop;
        if (a.kind === 'sheep') { nx = nx * 0.6 + fx * 0.4; nz = nz * 0.6 + fz * 0.4; }
        a.tx = Math.min(x1, Math.max(x0, nx)); a.tz = Math.min(z1, Math.max(z0, nz));
      } else { want = Math.atan2(ddx, ddz); speed = k.walk; }
    }
    if (want !== null) {
      let dh = want - a.h;
      dh = Math.atan2(Math.sin(dh), Math.cos(dh));
      const turn = k.turn * (a.scared ? 2 : 1) * dt;
      a.h += Math.max(-turn, Math.min(turn, dh));
      // slow down for a sharp turn rather than walking sideways
      const go = speed * Math.max(0.15, Math.cos(dh));
      a.x = Math.min(x1, Math.max(x0, a.x + Math.sin(a.h) * go * dt));
      a.z = Math.min(z1, Math.max(z0, a.z + Math.cos(a.h) * go * dt));
      a.step += go * dt * (a.kind === 'chicken' ? 9 : 2.2);
    }
    a.speed = speed;
    // the ground under it, looked up again only once it has moved a bit
    if (Math.abs(a.x - a.yx) + Math.abs(a.z - a.yz) > 0.7) { a.y = this.world.height(a.x, a.z); a.yx = a.x; a.yz = a.z; }
  }
}

// ---------------------------------------------------------------- drawing
// P(along, side, up) in the animal's frame: forward is (sin h, cos h), and
// local +side is LEFT, as everywhere else in the game
function framer(a) {
  const s = Math.sin(a.h), c = Math.cos(a.h);
  return (al, sd, up) => [a.x + s * al + c * sd, a.y + up, a.z + c * al - s * sd];
}

// a solid box in the animal's frame: lines for the edges, black faces
function box(f, P, a0, a1, s0, s1, u0, u1, col, faces) {
  const b = [P(a0, s0, u0), P(a1, s0, u0), P(a1, s1, u0), P(a0, s1, u0)];
  const t = [P(a0, s0, u1), P(a1, s0, u1), P(a1, s1, u1), P(a0, s1, u1)];
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    f.seg(...b[i], ...b[j], col); f.seg(...t[i], ...t[j], col); f.seg(...b[i], ...t[i], col);
    if (faces) f.quad(b[i], b[j], t[j], t[i]);
  }
  if (faces) f.quad(t[0], t[1], t[2], t[3]);
}

export function drawAnimal(f, a, k, close) {
  const P = framer(a), L2 = k.len / 2, W2 = k.wid / 2, leg = k.leg, top = leg + k.body;
  const moving = a.speed > 0.05;
  // trot: diagonal pairs of legs swing together
  const sw = moving ? Math.sin(a.step) * leg * 0.35 : 0;
  // a hop in the stride when running; chickens bob all the time they walk
  const bob = moving ? Math.abs(Math.sin(a.step)) * (a.scared ? 0.12 : 0.03) * (a.kind === 'chicken' ? 2 : 1) : 0;
  const Pb = (al, sd, up) => P(al, sd, up + bob);
  box(f, Pb, -L2, L2, -W2, W2, leg, top, k.col, close);
  for (const [al, sd, ph] of [[L2 - 0.15, W2 - 0.1, 1], [L2 - 0.15, -W2 + 0.1, -1], [-L2 + 0.15, W2 - 0.1, -1], [-L2 + 0.15, -W2 + 0.1, 1]]) {
    if (a.kind === 'chicken' && al < 0) continue;            // two legs, under the middle
    const at = a.kind === 'chicken' ? 0 : al;
    f.seg(...Pb(at, sd, leg), ...P(at + sw * ph, sd, 0), a.kind === 'chicken' ? k.beak : k.col);
  }
  // the head: down in the grass while grazing, up when walking or alarmed
  const hs = k.head, grazing = !moving && !a.scared && a.wait > 0 && a.kind !== 'chicken';
  const peck = a.kind === 'chicken' && !moving && Math.sin(a.step * 3 + a.wait * 9) > 0.6;
  const hy = grazing ? 0.15 : peck ? leg * 0.6 : top - hs * 0.3;
  const h0 = L2 - 0.05, h1 = L2 + hs * 1.1;
  const hcol = a.kind === 'sheep' ? k.face : k.col;
  box(f, Pb, h0, h1, -hs / 2, hs / 2, hy, hy + hs, hcol, close);
  if (!grazing && !peck) f.seg(...Pb(L2 - 0.1, 0, top - 0.1), ...Pb(h0 + 0.05, 0, hy + hs * 0.6), hcol);   // neck
  if (a.kind === 'cow') {
    // patches on the flanks, horns, a tail with a tuft
    for (const sd of [W2 + 0.02, -W2 - 0.02]) {
      for (const [a0, a1, u0, u1] of [[-0.75, -0.2, leg + 0.2, top - 0.1], [0.25, 0.7, leg + 0.35, top - 0.25]]) {
        const q = [Pb(a0, sd, u0), Pb(a1, sd, u0), Pb(a1, sd, u1), Pb(a0, sd, u1)];
        for (let i = 0; i < 4; i++) f.seg(...q[i], ...q[(i + 1) % 4], k.patch);
      }
    }
    f.seg(...Pb(-L2, 0, top - 0.05), ...Pb(-L2 - 0.12, 0, leg + 0.1), k.col);
    for (const sd of [-1, 1]) f.seg(...Pb(h1 - 0.1, sd * hs * 0.4, hy + hs), ...Pb(h1 - 0.2, sd * hs * 0.9, hy + hs + 0.2), k.patch);
  } else if (a.kind === 'pig') {
    box(f, Pb, h1, h1 + 0.1, -0.09, 0.09, hy + 0.05, hy + 0.18, k.col, close);    // snout
    for (const sd of [-1, 1]) f.seg(...Pb(h0 + 0.1, sd * hs * 0.35, hy + hs), ...Pb(h0 + 0.22, sd * hs * 0.5, hy + hs + 0.12), k.col);   // ears
    f.seg(...Pb(-L2, 0, top - 0.1), ...Pb(-L2 - 0.15, 0, top + 0.05), k.col);     // curly tail
  } else if (a.kind === 'chicken') {
    f.seg(...Pb(h0 + 0.05, 0, hy + hs), ...Pb(h1 - 0.02, 0, hy + hs + 0.07), k.comb);
    f.seg(...Pb(h1, 0, hy + hs * 0.5), ...Pb(h1 + 0.08, 0, hy + hs * 0.4), k.beak);
    f.seg(...Pb(-L2, 0, top - 0.05), ...Pb(-L2 - 0.1, 0, top + 0.12), k.col);     // tail
  } else if (a.kind === 'sheep') {
    for (const sd of [-1, 1]) f.seg(...Pb(h0 + 0.1, sd * hs / 2, hy + hs * 0.8), ...Pb(h0, sd * (hs / 2 + 0.15), hy + hs * 0.6), k.face);   // ears
  }
}

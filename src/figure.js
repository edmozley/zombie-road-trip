// The figure you play, in detail - without costing anything.
//
// Every body part is built ONCE, when the game loads, as a template: points,
// triangles and outline edges in the part's own frame. Each frame the parts
// are only MOVED - each placed on its bone (thigh from hip to knee, forearm
// from elbow to wrist...) or on the body - and written into the FX buffer:
// about 900 triangles and 700 lines, a few thousand vertex sums, no draw
// calls of its own. (The old figure was 150 lines.)
//
// Rules for how it reads (you see it from 3 m behind your shoulder, mostly
// from behind):
//  - solid black faces, like the vehicles, so it's a body, not a bundle of
//    sticks, and things behind it are hidden
//  - outlines only where a real seam or edge would be: hems, cuffs, the belt,
//    pockets, the zip, straps, laces - not every polygon edge, or it's noise
//  - colour by part (jacket, face, trousers, boots, backpack...), as before
//  - the silhouette that says "person": shoulders wider than hips, a waist,
//    a rounded head, tapering limbs, boots with toes
import { rgb } from './geo.js';

export const FIG = {
  body: rgb(0x3ce8ff), face: rgb(0xb8f6ff), trousers: rgb(0x3d6bff), boot: rgb(0xa8a8bc), pack: rgb(0xff8a00),
  belt: rgb(0x6a6a88), buckle: rgb(0xffe23c), glass: rgb(0xffe23c), eye: rgb(0xffffff), roll: rgb(0x3cff7a), glove: rgb(0x8a8aa0),
};

// ---- the template builder
export class Part {
  constructor() { this.p = []; this.t = []; this.l = []; }
  v(x, y, z) { this.p.push([x, y, z]); return this.p.length - 1; }
  tri(a, b, c) { this.t.push(a, b, c); }
  quad(a, b, c, d) { this.t.push(a, b, c, a, c, d); }
  line(a, b, col) { this.l.push(a, b, col); }
  path(pts, col) { const ids = pts.map((q) => this.v(...q)); for (let i = 1; i < ids.length; i++) this.line(ids[i - 1], ids[i], col); return ids; }
  // an elliptical ring of n points at height y round (cx, cz)
  ring(n, y, rx, rz, cx = 0, cz = 0) {
    return Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; return this.v(cx + Math.cos(t) * rx, y, cz + Math.sin(t) * rz); });
  }
  outline(r, col) { for (let i = 0; i < r.length; i++) this.line(r[i], r[(i + 1) % r.length], col); }
  // join rings with faces; outline the rings flagged in `drawn`, and every
  // `every`-th side line along the length
  loft(rings, col, drawn = null, every = 0) {
    for (let k = 0; k < rings.length; k++) {
      const r = rings[k];
      if (!drawn || drawn[k]) this.outline(r, col);
      if (!k) continue;
      const q = rings[k - 1];
      for (let i = 0; i < r.length; i++) {
        const j = (i + 1) % r.length;
        this.quad(q[i], q[j], r[j], r[i]);
        if (every && i % every === 0) this.line(q[i], r[i], col);
      }
    }
  }
  cap(r, x, y, z) { const c = this.v(x, y, z); for (let i = 0; i < r.length; i++) this.tri(c, r[i], r[(i + 1) % r.length]); }
  // a small box (pouches, buckles)
  box(x0, y0, z0, x1, y1, z1, col) {
    const a = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]].map((q) => this.v(...q));
    const b = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]].map((q) => this.v(...q));
    this.loft([a, b], col, null, 1);
    this.quad(b[0], b[1], b[2], b[3]); this.quad(a[0], a[1], a[2], a[3]);
  }
}

// ---- the parts. Frames: x = the figure's LEFT, y = up, z = forward.
// Rigid parts are in metres from their origin; limbs run along y from 0 (the
// joint they hang from) to 1 (the next joint), with real radii.

// hair: short (a cap over the crown), a bob (to the jaw), a ponytail, or none
function hair(P, pal, kind, y0) {
  if (!kind || kind === 'none') return;
  const H = pal.hair || pal.face, n = 10;
  if (kind === 'short') {
    const r = [P.ring(n, y0 + 0.19, 0.103, 0.11, 0, 0.005), P.ring(n, y0 + 0.235, 0.08, 0.087, 0, 0.0)];
    P.loft(r, H, [1, 0], 2); P.cap(r[1], 0, y0 + 0.265, 0);
  } else if (kind === 'bob') {
    const r = [P.ring(n, y0 + 0.05, 0.118, 0.12, 0, -0.01), P.ring(n, y0 + 0.17, 0.118, 0.128, 0, 0.0), P.ring(n, y0 + 0.245, 0.07, 0.08, 0, 0.0)];
    P.loft(r, H, [1, 0, 0], 2); P.cap(r[2], 0, y0 + 0.27, 0);
  } else if (kind === 'ponytail') {
    const r = [P.ring(n, y0 + 0.18, 0.106, 0.113, 0, 0.004), P.ring(n, y0 + 0.24, 0.078, 0.085, 0, 0.0)];
    P.loft(r, H, [1, 0], 2); P.cap(r[1], 0, y0 + 0.265, 0);
    P.path([[0, y0 + 0.2, -0.115], [0, y0 + 0.17, -0.15], [0, y0 + 0.08, -0.16], [0, y0 + 0.0, -0.13]], H);
    P.path([[0.02, y0 + 0.17, -0.14], [0.015, y0 + 0.06, -0.155]], H); P.path([[-0.02, y0 + 0.17, -0.14], [-0.015, y0 + 0.06, -0.155]], H);
  }
}

// torso: from the jacket hem at the hips up to the collar, with a zip, chest
// pockets and side seams; origin at the hips
function torso(pal = FIG, o = {}) {
  const P = new Part(), C = pal.body, n = 12;
  const rings = (o.female ? [[0, 0.175, 0.11], [0.12, 0.135, 0.095], [0.25, 0.16, 0.11], [0.38, 0.19, 0.13], [0.5, 0.21, 0.105], [0.56, 0.175, 0.095], [0.6, 0.08, 0.07]]
    : [[0, 0.165, 0.105], [0.1, 0.158, 0.1], [0.25, 0.19, 0.115], [0.4, 0.222, 0.125], [0.5, 0.245, 0.115], [0.56, 0.2, 0.1], [0.6, 0.085, 0.075]])
    .map(([y, rx, rz]) => P.ring(n, y, rx, rz));
  P.loft(rings, C, [1, 0, 0, 1, 0, 0, 0], 0);
  // seams: down each side and the back (ring point 0 = left side, 3 = front, 6 = right, 9 = back)
  for (const i of [0, 6, 9]) for (let k = 1; k < 6; k++) P.line(rings[k - 1][i], rings[k][i], C);
  const col = [P.ring(n, 0.6, 0.085, 0.075), P.ring(n, 0.66, 0.095, 0.085)];      // the collar, turned up
  P.loft(col, C, [0, 1], 3);
  // the zip, and two chest pockets with flaps
  P.path([[0, 0.02, 0.106], [0, 0.25, 0.117], [0, 0.4, 0.127], [0, 0.55, 0.104]], C);
  for (const s of o.female ? [] : [-1, 1]) {
    const z = 0.128, x0 = s * 0.05, x1 = s * 0.15;
    P.path([[x0, 0.31, z - 0.004], [x1, 0.31, z - 0.012], [x1, 0.42, z - 0.008], [x0, 0.42, z], [x0, 0.31, z - 0.004]], C);
    P.path([[x0, 0.4, z + 0.006], [x1, 0.4, z - 0.004]], C);
  }
  return P;
}

// hips and seat of the trousers, the belt with its buckle and pouches
function hips(pal = FIG, o = {}) {
  const P = new Part(), T = pal.trousers, n = 12;
  const w = o.female ? 1.08 : 1;
  const r = [[0.01, 0.168 * w, 0.108], [-0.06, 0.165 * w, 0.11], [-0.14, 0.15 * w, 0.1]].map(([y, rx, rz]) => P.ring(n, y, rx, rz));
  P.loft(r, T, [0, 0, 1], 0);
  P.cap(r[2], 0, -0.16, 0);
  if (o.skirt) {
    // a skirt to just above the knee
    const k = [P.ring(n, 0.01, 0.18 * w, 0.115), P.ring(n, -0.4, 0.24, 0.17)];
    P.loft(k, T, [1, 1], 3);
    return P;
  }
  if (!o.belt) { P.outline(P.ring(n, 0.0, 0.172 * w, 0.112), T); return P; }
  const b = [P.ring(n, 0.0, 0.172, 0.112), P.ring(n, -0.045, 0.172, 0.112)];        // the belt
  P.loft(b, pal.belt, [1, 1], 0);
  P.box(-0.025, -0.04, 0.11, 0.025, -0.005, 0.118, pal.buckle);
  for (const s of [-1, 1]) P.box(s * 0.12, -0.075, -0.06, s * 0.18, -0.005, 0.03, pal.boot);   // pouches
  P.box(-0.06, -0.08, -0.125, 0.06, -0.005, -0.105, pal.boot);                                // and one at the back
  return P;
}

// the head: a rounded, slightly long head with a face, ears, and goggles
// pushed up on a strap; origin at the bottom of the neck
function head(pal = FIG, o = {}) {
  const P = new Part(), F = pal.face, n = 10, y0 = 0.07;
  const neck = [P.ring(8, 0, 0.055, 0.055), P.ring(8, y0 + 0.02, 0.055, 0.055)];
  P.loft(neck, F, [0, 0], 0);
  const rings = [[0, 0.06, 0.065], [0.045, 0.085, 0.095], [0.1, 0.1, 0.11], [0.16, 0.105, 0.116], [0.21, 0.09, 0.1], [0.245, 0.05, 0.056]]
    .map(([y, rx, rz]) => P.ring(n, y0 + y, rx, rz, 0, 0.012));
  P.loft(rings, F, [0, 1, 0, 0, 1, 1], 2);
  P.cap(rings[5], 0, y0 + 0.26, 0.012);
  P.cap(rings[0], 0, y0 - 0.005, 0.01);
  // the face: eyes, a nose, a mouth
  for (const s of [-1, 1]) P.path([[s * 0.025, y0 + 0.13, 0.126], [s * 0.058, y0 + 0.13, 0.12]], pal.eye);
  P.path([[0, y0 + 0.135, 0.128], [0, y0 + 0.095, 0.142], [0.012, y0 + 0.085, 0.13]], F);
  P.path([[-0.03, y0 + 0.055, 0.108], [0.03, y0 + 0.055, 0.108]], F);
  // ears
  for (const s of [-1, 1]) P.path([[s * 0.1, y0 + 0.14, 0.02], [s * 0.112, y0 + 0.13, 0.005], [s * 0.11, y0 + 0.085, 0.0], [s * 0.098, y0 + 0.075, 0.015]], F);
  hair(P, pal, o.hair, y0);
  if (o.goggles === false) return P;
  // the goggles: a strap round the head and two lenses up on the forehead
  const strap = P.ring(n, y0 + 0.175, 0.109, 0.12, 0, 0.012);
  P.outline(strap, pal.pack);
  for (const s of [-1, 1]) {
    const l = Array.from({ length: 8 }, (_, i) => { const t = (i / 8) * Math.PI * 2; return P.v(s * 0.047 + Math.cos(t) * 0.033, y0 + 0.182 + Math.sin(t) * 0.026, 0.126); });
    P.outline(l, pal.glass);
  }
  return P;
}

// a limb: a tapering tube along y from 0 to 1 with outlines at `bands` (u, r)
function limb(n, r0, r1, col, bands = [], every = 0) {
  const P = new Part();
  const rings = [P.ring(n, 0, r0, r0), P.ring(n, 0.5, (r0 + r1) / 2, (r0 + r1) / 2), P.ring(n, 1, r1, r1)];
  P.loft(rings, col, [0, 0, 1], every);
  P.cap(rings[2], 0, 1, 0);
  for (const [u, r, c] of bands) P.outline(P.ring(n, u, r, r), c || col);
  return P;
}

// thigh: trousers with a cargo pocket on the outside (+x; mirrored for the other leg)
function thigh(pal = FIG) {
  const P = limb(8, 0.088, 0.068, pal.trousers, [], 4);
  P.path([[0.078, 0.35, 0.03], [0.083, 0.35, -0.04], [0.08, 0.62, -0.04], [0.074, 0.62, 0.03], [0.078, 0.35, 0.03]], pal.trousers);
  P.path([[0.081, 0.42, 0.03], [0.085, 0.42, -0.04]], pal.trousers);
  return P;
}
// shin: the trouser leg down to the cuff, with a knee pad at the top
function shin(pal = FIG) {
  const P = limb(8, 0.07, 0.054, pal.trousers, [[0.86, 0.06]], 4);
  const pad = [[-0.05, -0.1], [0.05, -0.1], [0.055, 0.25], [-0.055, 0.25]];     // (y is along the shin: x 0.42 m)
  const a = pad.map(([x, y]) => P.v(x, y, 0.075)), b = pad.map(([x, y]) => P.v(x * 0.8, y, 0.092));
  P.loft([a, b], pal.boot, [0, 1], 1);
  P.quad(b[0], b[1], b[2], b[3]);
  return P;
}
// upper arm: the jacket sleeve, a shoulder pad at the top
function upperArm(pal = FIG) {
  const P = limb(8, 0.06, 0.05, pal.body, [], 4);
  const pad = [P.ring(8, -0.03, 0.075, 0.075), P.ring(8, 0.08, 0.068, 0.068)];
  P.loft(pad, pal.body, [0, 1], 0);
  P.cap(pad[0], 0, -0.07, 0);
  return P;
}
// forearm: the sleeve, its cuff at the wrist
function forearm(pal = FIG) { return limb(8, 0.05, 0.042, pal.body, [[0.82, 0.05], [0.95, 0.05]], 4); }
// a gloved hand: along y from the wrist - palm, curled fingers, a thumb
function hand(pal = FIG) {
  const P = new Part(), G = pal.glove;
  const wrist = P.ring(6, 0, 0.035, 0.025), knuck = P.ring(6, 0.08, 0.045, 0.022), tips = P.ring(6, 0.13, 0.04, 0.02, 0, -0.025);
  P.loft([wrist, knuck, tips], G, [1, 1, 0], 3);
  P.cap(tips, 0, 0.13, -0.03);
  for (const x of [-0.022, 0, 0.022]) P.path([[x, 0.08, 0.023], [x, 0.11, 0.008], [x, 0.125, -0.02]], G);   // fingers
  P.path([[0.03, 0.02, 0.015], [0.05, 0.06, 0.03], [0.045, 0.09, 0.035]], G);                             // thumb
  return P;
}
// a boot: origin at the ankle, toe forward - sole, toe box, the ankle cuff, laces
function boot(pal = FIG) {
  const P = new Part(), B = pal.boot, n = 10;
  const rings = [[-0.09, 0.066, 0.14, 0.055], [-0.06, 0.068, 0.145, 0.06], [-0.01, 0.06, 0.1, 0.03], [0.06, 0.055, 0.06, 0.0]]
    .map(([y, rx, rz, cz]) => P.ring(n, y, rx, rz, 0, cz));
  P.loft(rings, B, [1, 1, 0, 1], 0);
  P.cap(rings[0], 0, -0.09, 0.055);
  P.cap(rings[3], 0, 0.06, 0);
  for (let k = 0; k < 3; k++) { const y = 0.0 + k * 0.022; P.path([[-0.03, y, 0.075 - k * 0.012], [0.03, y, 0.075 - k * 0.012]], pal.face); }   // laces
  P.path([[-0.055, -0.06, 0.16], [0, -0.055, 0.2], [0.055, -0.06, 0.16]], B);                                                                   // toe cap
  return P;
}
// the backpack: a rounded pack on your back with a top flap, side pockets and a
// bedroll strapped on top; origin at the hips, in the torso's frame
function pack(pal = FIG) {
  const P = new Part(), K = pal.pack, z0 = -0.11;
  const shape = (y, w, d) => [[-w, z0], [-w + 0.03, z0 - d], [w - 0.03, z0 - d], [w, z0], [w, z0 - 0.02], [-w, z0 - 0.02]].map(([x, z]) => P.v(x, y, z));
  const r = [shape(0.12, 0.17, 0.15), shape(0.3, 0.18, 0.18), shape(0.48, 0.17, 0.16)];
  P.loft(r, K, [1, 0, 1], 1);
  P.quad(r[2][0], r[2][1], r[2][2], r[2][3]); P.quad(r[0][0], r[0][1], r[0][2], r[0][3]);
  P.path([[-0.17, 0.48, z0 - 0.16], [-0.16, 0.36, z0 - 0.19], [0.16, 0.36, z0 - 0.19], [0.17, 0.48, z0 - 0.16]], K);       // the flap
  P.box(-0.05, 0.16, z0 - 0.2, 0.05, 0.28, z0 - 0.17, K);                                                                  // front pocket
  for (const s of [-1, 1]) P.box(s * 0.18, 0.14, z0 - 0.13, s * 0.22, 0.32, z0 - 0.03, K);                                   // side pockets
  // the bedroll across the top
  const roll = [];
  for (const x of [-0.21, 0.21]) roll.push(Array.from({ length: 8 }, (_, i) => { const t = (i / 8) * Math.PI * 2; return P.v(x, 0.545 + Math.sin(t) * 0.06, z0 - 0.09 + Math.cos(t) * 0.06); }));
  P.loft(roll, pal.roll, [1, 1], 2);
  P.cap(roll[0], -0.21, 0.545, z0 - 0.09); P.cap(roll[1], 0.21, 0.545, z0 - 0.09);
  // the straps: over each shoulder and down the chest
  for (const s of [-1, 1]) P.path([[s * 0.12, 0.48, z0], [s * 0.15, 0.6, -0.04], [s * 0.15, 0.58, 0.07], [s * 0.12, 0.45, 0.13], [s * 0.12, 0.2, 0.118]], K);
  P.path([[-0.12, 0.33, 0.128], [0.12, 0.33, 0.128]], K);                                                                   // chest strap
  return P;
}

// A set of parts in a palette and a shape: yours (goggles, a belt with
// pouches, the backpack) or anyone else's (people: humans.js)
export function buildParts(pal = FIG, o = { goggles: true, belt: true, pack: true }) {
  return {
    torso: torso(pal, o), hips: hips(pal, o), head: head(pal, o), thigh: thigh(pal), shin: shin(pal),
    upper: upperArm(pal), fore: forearm(pal), hand: hand(pal), boot: boot(pal), pack: o.pack ? pack(pal) : null,
  };
}
const PARTS = buildParts();
export const FIGURE_SIZE = Object.values(PARTS).filter(Boolean).reduce((a, p) => [a[0] + p.t.length / 3, a[1] + p.l.length / 3], [0, 0]);

// ---- posing
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]) || 1;
const norm = (a) => { const l = len(a); return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

// a frame along a bone from a to b: Y runs the bone's length, Z faces the way
// `ref` says (forward for legs, up for arms - whichever isn't along the bone),
// X = the side (times `side`, so a left leg's pocket is on its outside too)
export function boneFrame(a, b, side = 1) {
  const Y = sub(b, a), u = norm(Y);
  let ref = [0, 0, 1];
  if (Math.abs(dot(u, ref)) > 0.8) ref = [0, 1, 0];
  const Z = norm(sub(ref, u.map((c) => c * dot(ref, u))));
  const X = cross(u, Z).map((c) => c * side);
  return { O: a, X, Y, Z };
}

// Write one part, placed in frame F (body-local), through `tf` (body-local ->
// world: the heading, and the lying-down pose when you're dead), into the FX buffer
const _w = [];
function put(f, part, F, tf) {
  const { O, X, Y, Z } = F, p = part.p;
  for (let i = 0; i < p.length; i++) {
    const [x, y, z] = p[i];
    _w[i] = tf(O[0] + X[0] * x + Y[0] * y + Z[0] * z, O[1] + X[1] * x + Y[1] * y + Z[1] * z, O[2] + X[2] * x + Y[2] * y + Z[2] * z);
  }
  const t = part.t;
  for (let i = 0; i < t.length; i += 3) f.tri(_w[t[i]], _w[t[i + 1]], _w[t[i + 2]]);
  const l = part.l;
  for (let i = 0; i < l.length; i += 3) { const a = _w[l[i]], b = _w[l[i + 1]]; f.seg(a[0], a[1], a[2], b[0], b[1], b[2], l[i + 2]); }
}

// The whole figure. `j` holds the joints (body-local) from the player's walk
// and aim; `lean` tips the body forward (running), `look` the head (aiming
// up or down).
export function drawFigure(f, j, tf, lean, look, parts = PARTS) {
  const PARTS_ = parts;
  const rigid = (o, a) => ({ O: o, X: [1, 0, 0], Y: [0, Math.cos(a), Math.sin(a)], Z: [0, -Math.sin(a), Math.cos(a)] });
  const T = rigid(j.hip, lean);
  put(f, PARTS_.hips, rigid(j.hip, 0), tf);
  put(f, PARTS_.torso, T, tf);
  if (PARTS_.pack) put(f, PARTS_.pack, T, tf);
  const neck = [j.hip[0], j.hip[1] + T.Y[1] * 0.6, j.hip[2] + T.Y[2] * 0.6];
  put(f, PARTS_.head, rigid(neck, lean - look), tf);
  for (const L of [j.left, j.right]) {
    put(f, PARTS_.thigh, boneFrame(L.hip, L.knee, L.side), tf);
    put(f, PARTS_.shin, boneFrame(L.knee, L.ankle, L.side), tf);
    put(f, PARTS_.boot, rigid(L.ankle, L.toe), tf);
  }
  for (const A of [j.armL, j.armR]) {
    // the shoulders move with the lean
    const sh = [A.shoulder[0], j.hip[1] + (A.shoulder[1] - j.hip[1]) * T.Y[1] + A.shoulder[2] * T.Z[1], j.hip[2] + (A.shoulder[1] - j.hip[1]) * T.Y[2] + A.shoulder[2] * T.Z[2]];
    put(f, PARTS_.upper, boneFrame(sh, A.elbow, A.side), tf);
    put(f, PARTS_.fore, boneFrame(A.elbow, A.wrist, A.side), tf);
    const d = norm(sub(A.wrist, A.elbow));
    put(f, PARTS_.hand, boneFrame(A.wrist, [A.wrist[0] + d[0], A.wrist[1] + d[1], A.wrist[2] + d[2]], A.side), tf);
  }
}

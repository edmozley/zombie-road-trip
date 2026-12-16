// The billionaire's house, and the luxuries round it.
//
// A classical country house built the way the town buildings are (a wall
// frame: metres along the wall, height, metres out from it), but with all
// the trimmings: a rusticated ground floor, string courses, quoins, a deep
// cornice with dentils, a balustrade with urns along the roof, sash windows
// in moulded surrounds with pediments, a hipped slate roof with dormers and
// chimney stacks, a dome on a windowed drum with a lantern, a portico of six
// fluted columns on a flight of steps, and pavilion wings with pilasters.
//
// Everything is drawn in the site's local frame through T.P(u, y, v) (see
// sites.js). Rules:
//  - the front faces the gate (small v); the house is centred on the drive
//  - windows sit in an odd number of bays so a middle bay lines up with the
//    door, and nothing is drawn where the portico stands
//  - the first floor is the grand one (piano nobile): tallest windows, each
//    under a pediment, triangular and segmental in turn
//  - most windows are lit (the family is home); glass is a lit decal
//  - the big parts are separate items anchored where they stand, so a chunk
//    only builds its share of the house
import { SURF, circlePoly, rgb } from './geo.js';
import { lerp } from './noise.js';

const K = {
  stone: rgb(0xf4e6c8), trim: rgb(0xfffaf0), slate: rgb(0x8a8ab8), gold: rgb(0xffd23c),
  frame: rgb(0xffe0b0), dark: rgb(0x9a8a70), marble: rgb(0xf0f0ff), lamp: rgb(0xfff0b0),
};
export const FH = 4.5;           // floor height
const LIT = 0.75;                // share of windows lit

// ---------------------------------------------------------------- wall frames
// The four faces of an axis-aligned rectangle in (u, v): o = start corner,
// d = along the wall, n = out of the wall
export function faces(u0, v0, u1, v1) {
  return {
    front: { o: [u0, v0], d: [1, 0], n: [0, -1], len: u1 - u0 },
    back: { o: [u1, v1], d: [-1, 0], n: [0, 1], len: u1 - u0 },
    left: { o: [u0, v1], d: [0, -1], n: [-1, 0], len: v1 - v0 },
    right: { o: [u1, v0], d: [0, 1], n: [1, 0], len: v1 - v0 },
  };
}
// point on a wall: a metres along, height y, out metres in front of it
export const at = (T, F, a, y, out = 0.05) => T.P(F.o[0] + F.d[0] * a + F.n[0] * out, y, F.o[1] + F.d[1] * a + F.n[1] * out);
export function rect(b, T, F, a0, a1, y0, y1, out, col) {
  b.ring([at(T, F, a0, y0, out), at(T, F, a1, y0, out), at(T, F, a1, y1, out), at(T, F, a0, y1, out)], col);
}
// a box standing out from the wall (o0..o1 out), faces optional
export function slab(b, T, F, a0, a1, y0, y1, o0, o1, col, solid = true) {
  const lo = [at(T, F, a0, y0, o0), at(T, F, a1, y0, o0), at(T, F, a1, y0, o1), at(T, F, a0, y0, o1)];
  const hi = [at(T, F, a0, y1, o0), at(T, F, a1, y1, o0), at(T, F, a1, y1, o1), at(T, F, a0, y1, o1)];
  b.ring(lo, col); b.ring(hi, col);
  for (let i = 0; i < 4; i++) {
    b.line(lo[i], hi[i], col);
    if (solid) b.quad(lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]);
  }
  if (solid) b.quad(hi[0], hi[1], hi[2], hi[3]);
}
export function glass(b, T, F, a0, a1, y0, y1) {
  b.mat = SURF.LIT;
  b.quad(at(T, F, a0, y0, 0.07), at(T, F, a1, y0, 0.07), at(T, F, a1, y1, 0.07), at(T, F, a0, y1, 0.07));
  b.mat = SURF.NONE;
}

// a sash window: lit glass, glazing bars (six over six), a moulded surround,
// a sill, and (piano nobile) a pediment: 'tri' or 'seg'
export function sash(b, T, F, a, w, y0, y1, lit, ped) {
  const a0 = a - w / 2, a1 = a + w / 2;
  if (lit) glass(b, T, F, a0, a1, y0, y1);
  const fc = lit ? K.lamp : K.frame;
  rect(b, T, F, a0, a1, y0, y1, 0.09, fc);
  b.line(at(T, F, a, y0, 0.09), at(T, F, a, y1, 0.09), fc);
  for (const t of [1 / 3, 2 / 3]) b.line(at(T, F, a0, lerp(y0, y1, t), 0.09), at(T, F, a1, lerp(y0, y1, t), 0.09), fc);
  rect(b, T, F, a0 - 0.25, a1 + 0.25, y0 - 0.1, y1 + 0.25, 0.14, K.trim);           // the surround
  slab(b, T, F, a0 - 0.4, a1 + 0.4, y0 - 0.3, y0 - 0.1, 0, 0.3, K.trim, false);     // the sill
  if (ped === 'tri') {
    const l = at(T, F, a0 - 0.45, y1 + 0.35, 0.2), r = at(T, F, a1 + 0.45, y1 + 0.35, 0.2), top = at(T, F, a, y1 + 1.05, 0.2);
    b.line(l, r, K.trim); b.line(l, top, K.trim); b.line(top, r, K.trim);
  } else if (ped === 'seg') {
    let prev = at(T, F, a0 - 0.45, y1 + 0.35, 0.2);
    for (let i = 1; i <= 6; i++) {
      const t = i / 6, ang = Math.PI * (1 - t);
      const p = at(T, F, a + Math.cos(ang) * (w / 2 + 0.45), y1 + 0.35 + Math.sin(ang) * 0.6, 0.2);
      b.line(prev, p, K.trim); prev = p;
    }
    b.line(at(T, F, a0 - 0.45, y1 + 0.35, 0.2), at(T, F, a1 + 0.45, y1 + 0.35, 0.2), K.trim);
  }
}

// odd number of bays of about `bay` metres, with `margin` at each end
function bays(len, bay, margin) {
  let n = Math.max(1, Math.floor((len - 2 * margin) / bay));
  if (n % 2 === 0) n -= 1;
  const w = (len - 2 * margin) / n;
  return Array.from({ length: n }, (_, i) => margin + w * (i + 0.5));
}

// One face of a block: rustication, string courses, quoins, windows,
// cornice and dentils, the roof balustrade with urns.
// skip(a, floor) leaves a window out (the portico, a door).
export function facade(b, T, F, y, floors, rnd, o = {}) {
  const top = y + floors * FH, L = F.len;
  // rusticated ground floor: deep horizontal joints
  for (let k = 1; k * 0.6 < FH - 0.3; k++) b.line(at(T, F, 0, y + k * 0.6, 0.04), at(T, F, L, y + k * 0.6, 0.04), K.dark);
  // string courses between floors
  for (let f = 1; f < floors; f++) slab(b, T, F, 0, L, y + f * FH - 0.1, y + f * FH + 0.2, 0, 0.18, K.trim, false);
  // quoins: alternate long and short blocks up both corners
  for (let k = 0; y + FH + k * 0.55 < top - 0.6; k++) {
    const yy = y + FH + k * 0.55, w = k % 2 ? 0.7 : 1.2;
    rect(b, T, F, 0, w, yy, yy + 0.5, 0.06, K.trim); rect(b, T, F, L - w, L, yy, yy + 0.5, 0.06, K.trim);
  }
  // giant pilasters (pavilions): flat columns up the upper floors
  if (o.pilasters) for (const a of o.pilasters) slab(b, T, F, a - 0.35, a + 0.35, y + FH, top - 0.2, 0, 0.12, K.trim, false);
  // windows
  for (const a of bays(L, o.bay ?? 3.4, o.margin ?? 2)) {
    for (let f = 0; f < floors; f++) {
      if (o.skip && o.skip(a, f)) continue;
      const fy = y + f * FH;
      const nobile = f === 1;
      const y0 = fy + (f === 0 && o.french ? 0.25 : 1.0), y1 = fy + (nobile ? 3.6 : f === 0 ? 3.1 : 2.9);
      const ped = nobile ? (Math.round(a / 3.4) % 2 ? 'tri' : 'seg') : null;
      sash(b, T, F, a, nobile ? 1.5 : 1.35, y0, y1, rnd() < LIT, ped);
    }
  }
  // the cornice, with dentils under it
  slab(b, T, F, -0.6, L + 0.6, top - 0.2, top + 0.5, 0, 0.7, K.trim);
  for (let a = 0.2; a < L; a += 0.45) b.line(at(T, F, a, top - 0.5, 0.2), at(T, F, a, top - 0.2, 0.2), K.trim);
  // the balustrade along the roof: rails, balusters, piers with urns
  if (o.balustrade !== false) {
    const by = top + 0.5, bh = 1.0, out = 0.35;
    b.line(at(T, F, 0, by + 0.12, out), at(T, F, L, by + 0.12, out), K.trim);
    slab(b, T, F, 0, L, by + bh - 0.15, by + bh, out - 0.15, out + 0.15, K.trim, false);
    for (let a = 0.3; a < L; a += 0.4) {
      const m = by + bh * 0.45;
      b.line(at(T, F, a, by + 0.12, out), at(T, F, a - 0.08, m, out), K.trim);
      b.line(at(T, F, a - 0.08, m, out), at(T, F, a, by + bh - 0.15, out), K.trim);
    }
    const nP = Math.max(1, Math.round(L / 6));
    for (let k = 0; k <= nP; k++) {
      const a = Math.min(L - 0.3, Math.max(0.3, L * k / nP));
      slab(b, T, F, a - 0.3, a + 0.3, by, by + bh + 0.15, out - 0.3, out + 0.3, K.trim);
      const [x, , z] = at(T, F, a, 0, out);
      urn(b, x, z, by + bh + 0.15);
    }
  }
}

export function urn(b, x, z, y, col = K.trim, s = 1) {
  b.prism(circlePoly(x, z, 0.18 * s, 6), y, y + 0.15 * s, col);
  b.cone(x, y + 0.15 * s, z, 0.3 * s, 0.35 * s, 6, col);
  b.prism(circlePoly(x, z, 0.3 * s, 6), y + 0.15 * s, y + 0.5 * s, col);
  b.cone(x, y + 0.5 * s, z, 0.12 * s, 0.25 * s, 6, K.gold);
}

// a hipped roof over a (u, v) rectangle: ridge along the long side
export function hipped(b, T, u0, v0, u1, v1, y, rise, col, dormers = 0) {
  const alongU = u1 - u0 >= v1 - v0, h = (alongU ? v1 - v0 : u1 - u0) / 2;
  const c = [T.P(u0, y, v0), T.P(u1, y, v0), T.P(u1, y, v1), T.P(u0, y, v1)];
  const r0 = alongU ? T.P(u0 + h, y + rise, (v0 + v1) / 2) : T.P((u0 + u1) / 2, y + rise, v0 + h);
  const r1 = alongU ? T.P(u1 - h, y + rise, (v0 + v1) / 2) : T.P((u0 + u1) / 2, y + rise, v1 - h);
  b.ring(c, col); b.line(r0, r1, col);
  if (alongU) {
    b.line(c[0], r0, col); b.line(c[3], r0, col); b.line(c[1], r1, col); b.line(c[2], r1, col);
    b.quad(c[0], c[1], r1, r0); b.quad(c[2], c[3], r0, r1); b.tri(c[3], c[0], r0); b.tri(c[1], c[2], r1);
  } else {
    b.line(c[0], r0, col); b.line(c[1], r0, col); b.line(c[2], r1, col); b.line(c[3], r1, col);
    b.quad(c[1], c[2], r1, r0); b.quad(c[3], c[0], r0, r1); b.tri(c[0], c[1], r0); b.tri(c[2], c[3], r1);
  }
  // slate courses: lines across each long slope
  for (let k = 1; k < 5; k++) {
    const t = k / 5;
    if (alongU) {
      for (const [va, vr] of [[v0, (v0 + v1) / 2], [v1, (v0 + v1) / 2]]) {
        const vv = lerp(va, vr, t), uu = h * t;
        b.line(T.P(u0 + uu, y + rise * t, vv), T.P(u1 - uu, y + rise * t, vv), col);
      }
    }
  }
  // dormers on the front and back slopes, each a little lit window under a gable
  if (dormers && alongU) {
    for (let k = 0; k < dormers; k++) {
      const u = lerp(u0 + h + 1.5, u1 - h - 1.5, dormers === 1 ? 0.5 : k / (dormers - 1));
      for (const [ve, dir] of [[v0, 1], [v1, -1]]) {
        const vf = ve + dir * h * 0.35, yb = y + rise * 0.35;
        const F = { o: [u - 0.9, vf], d: [1, 0], n: [0, -dir], len: 1.8 };
        if (dir < 0) { F.o = [u + 0.9, vf]; F.d = [-1, 0]; }
        slab(b, T, F, 0, 1.8, yb - 0.3, yb + 1.6, -1.6, 0, K.stone);
        glass(b, T, F, 0.4, 1.4, yb + 0.1, yb + 1.3);
        rect(b, T, F, 0.4, 1.4, yb + 0.1, yb + 1.3, 0.09, K.lamp);
        const l = at(T, F, -0.1, yb + 1.6, 0.05), r = at(T, F, 1.9, yb + 1.6, 0.05), tp = at(T, F, 0.9, yb + 2.3, 0.05);
        b.ring([l, r, tp], col); b.tri(l, r, tp);
      }
    }
  }
}

export function chimney(b, T, u, v, y, n = 3) {
  const [x, z] = [T.P(u, 0, v)[0], T.P(u, 0, v)[2]];
  const w = 0.5 * n + 0.3;
  b.box(x - w / 2, y, z - 0.6, x + w / 2, y + 3, z + 0.6, K.stone);
  b.box(x - w / 2 - 0.15, y + 3, z - 0.75, x + w / 2 + 0.15, y + 3.3, z + 0.75, K.trim);
  for (let k = 0; k < n; k++) b.prism(circlePoly(x - w / 2 + 0.4 + k * 0.5, z, 0.17, 6), y + 3.3, y + 4, K.dark);
}

// ---------------------------------------------------------------- the house
// Main block 52 x 22 m, three floors; pavilion wings 18 x 40 m, two floors;
// a portico of six columns on a podium; a dome over the middle.
// o (for the capitols built from it, capitol.js): floors, the portico's
// column count, a dome or not, wings or not. The defaults are the estate's house.
export function grandHouse(T, mu, rnd, o = {}) {
  const { floors = 3, cols: nCols = 6, dome: hasDome = true, wings = true } = o;
  const y = T.y0;
  const M = [mu - 26, 140, mu + 26, 162], top = y + floors * FH;
  const half = 11 * (nCols - 1) / 5;
  const P0 = mu - half, P1 = mu + half;                   // the portico's span
  const MF = faces(...M);
  const cols = [];
  // main block: the body, then each face as its own item (spreads the build)
  T.at(mu, 151, (b) => {
    const r = T.aabb(...M);
    b.box(r.x0, y - 0.5, r.z0, r.x1, top, r.z1, K.stone);
    // a plinth course round the bottom
    for (const F of Object.values(MF)) slab(b, T, F, -0.3, F.len + 0.3, y - 0.3, y + 0.5, 0, 0.3, K.trim, false);
  }, [T.col(...M, top + 1)]);
  T.at(mu, 140, (b) => facade(b, T, MF.front, y, floors, rnd, { skip: (a, f) => { const u = M[0] + a; return u > P0 - 0.5 && u < P1 + 0.5; } }));
  T.at(mu, 162, (b) => facade(b, T, MF.back, y, floors, rnd, { french: true }));
  for (const side of ['left', 'right']) T.at(side === 'left' ? M[0] : M[2], 151, (b) => facade(b, T, MF[side], y, floors, rnd, { bay: 3.6 }));
  // the roof, chimneys and the dome
  T.at(mu, 151, (b) => {
    hipped(b, T, M[0] + 0.6, M[1] + 0.6, M[2] - 0.6, M[3] - 0.6, top + 0.5, 6, K.slate, 4);
    for (const du of [-18, -8, 8, 18]) chimney(b, T, mu + du, 151, top + 5, 3);
    if (hasDome) dome(b, T, mu, 151, top + 4.5);
  });

  // pavilion wings, linked to the main block, with pilasters and a pediment
  for (const k of wings ? [-1, 1] : []) {
    const W = [Math.min(mu + k * 26, mu + k * 44), 138, Math.max(mu + k * 26, mu + k * 44), 178], wt = y + 2 * FH;
    const WF = faces(...W), wu = (W[0] + W[2]) / 2;
    T.at(wu, 158, (b) => {
      const r = T.aabb(...W);
      b.box(r.x0, y - 0.5, r.z0, r.x1, wt, r.z1, K.stone);
      for (const F of Object.values(WF)) slab(b, T, F, -0.3, F.len + 0.3, y - 0.3, y + 0.5, 0, 0.3, K.trim, false);
      const L = WF.front.len;
      facade(b, T, WF.front, y, 2, rnd, { bay: 3.6, pilasters: [0.6, L / 2 - 3.6, L / 2 + 3.6, L - 0.6], balustrade: false });
      pediment(b, T, WF.front, L / 2 - 6, L / 2 + 6, wt + 0.5, 2.6, 0.7);
      hipped(b, T, W[0] + 0.5, W[1] + 0.5, W[2] - 0.5, W[3] - 0.5, wt + 0.5, 4.5, K.slate, 0);
      chimney(b, T, wu, 170, wt + 2.5, 2);
    }, [T.col(...W, wt + 4)]);
    // the wing's long side (the one away from the house) and its back
    T.at(wu, 178, (b) => {
      facade(b, T, k > 0 ? WF.right : WF.left, y, 2, rnd, { bay: 3.6 });
      facade(b, T, WF.back, y, 2, rnd, { bay: 3.6, french: true });
    });
  }

  // the portico. TRAP: its colliders are made HERE, not inside the draw
  // callback - T.at only stores that callback (it runs when the chunk is
  // built), so colliders pushed from inside it arrived after T.add had
  // already gone through an empty list: you walked through the steps and
  // the columns, and there was no floor up to the front door
  porticoCols(T, mu, P0, P1, y, cols, nCols);
  T.at(mu, 134, (b) => portico(b, T, mu, P0, P1, y, nCols), null);
  for (const c of cols) T.add(c);
}

// a triangular pediment on a face, from a0 to a1, base at yb, rising `rise`
export function pediment(b, T, F, a0, a1, yb, rise, out) {
  const l = at(T, F, a0, yb, out), r = at(T, F, a1, yb, out), tp = at(T, F, (a0 + a1) / 2, yb + rise, out);
  const lb = at(T, F, a0, yb, 0), rb = at(T, F, a1, yb, 0), tb = at(T, F, (a0 + a1) / 2, yb + rise, 0);
  b.ring([l, r, tp], K.trim); b.tri(l, r, tp);
  b.line(l, lb, K.trim); b.line(r, rb, K.trim); b.line(tp, tb, K.trim);
  b.quad(l, tp, tb, lb); b.quad(tp, r, rb, tb);
  // raking cornice: a second line just above
  b.line(at(T, F, a0 - 0.3, yb + 0.25, out + 0.1), at(T, F, (a0 + a1) / 2, yb + rise + 0.3, out + 0.1), K.trim);
  b.line(at(T, F, (a0 + a1) / 2, yb + rise + 0.3, out + 0.1), at(T, F, a1 + 0.3, yb + 0.25, out + 0.1), K.trim);
}

// Hexastyle portico: a podium you climb by steps, six fluted columns with
// bases and capitals, an entablature (architrave, frieze, cornice with
// dentils), a pediment with a gold roundel, urns at its corners and peak,
// and the front door - double, gold, under a lit fanlight.
const PORTICO = { v0: 126, v1: 140, pod: 1.2, steps: 4, sv: 1.0, ch: 9.6 };
// a step's footprint: its tread at the front, then back under the steps
// above it to the house (the top step is the podium you walk to the door on)
const stepBox = (P0, P1, k) => { const { v0, v1, steps, sv } = PORTICO, w = 1 + (steps - k) * 0.3; return [P0 - w, v0 + k * sv, P1 + w, v1]; };
const columnU = (P0, P1, k, n) => lerp(P0 + 0.9, P1 - 0.9, k / (n - 1));
// What you bump into and stand on: each step a floor (stair: you can climb
// it), and the six columns
function porticoCols(T, mu, P0, P1, y, cols, n = 6) {
  const { v0, pod, steps, sv, ch } = PORTICO, ey = y + pod + ch, cv = v0 + steps * sv + 1.2;
  for (let k = 0; k < steps; k++) {
    const top = y + (k + 1) * (pod / steps);
    cols.push({ a: T.W(mu, v0 + k * sv + 0.5), cols: [Object.assign(T.col(...stepBox(P0, P1, k), top), { floor: true, stair: true })] });
  }
  for (let k = 0; k < n; k++) {
    const u = columnU(P0, P1, k, n), [x, z] = T.W(u, cv);
    cols.push({ a: [x, z], cols: [T.col(u - 0.7, cv - 0.7, u + 0.7, cv + 0.7, ey)] });
  }
}
function portico(b, T, mu, P0, P1, y, n = 6) {
  const { v0, v1, pod, steps, sv, ch } = PORTICO;
  // steps up to the podium (their colliders: porticoCols)
  for (let k = 0; k < steps; k++) {
    const top = y + (k + 1) * (pod / steps);
    const r = T.aabb(...stepBox(P0, P1, k));
    b.box(r.x0, y - 0.3, r.z0, r.x1, top, r.z1, K.trim);
  }
  const fy = y + pod, ey = fy + ch;
  const cv = v0 + steps * sv + 1.2;
  for (let k = 0; k < n; k++) {
    const u = columnU(P0, P1, k, n);
    const [x, , z] = T.P(u, 0, cv);
    b.prism(circlePoly(x, z, 0.85, 8), fy, fy + 0.35, K.trim);                  // base
    b.prism(circlePoly(x, z, 0.7, 8), fy + 0.35, fy + 0.6, K.trim);
    b.prism(circlePoly(x, z, 0.6, 12), fy + 0.6, ey - 0.9, K.trim, true, 2);    // fluted shaft
    b.box(x - 0.85, ey - 0.9, z - 0.85, x + 0.85, ey - 0.35, z + 0.85, K.trim); // capital
    b.box(x - 1.0, ey - 0.35, z - 1.0, x + 1.0, ey, z + 1.0, K.trim);           // abacus
    for (const sd of [-1, 1]) {                                                 // volutes
      const pts = circlePoly(0, 0, 0.28, 8).map(([p, q]) => T.P(u + sd * 0.75 + p * 0.2, ey - 0.62 + q, cv - 0.9));
      b.ring(pts, K.trim);
    }
  }
  // entablature over the columns, back to the house
  const E = faces(P0, cv - 1.1, P1, v1);
  const r = T.aabb(P0, cv - 1.1, P1, v1);
  b.box(r.x0, ey, r.z0, r.x1, ey + 2.2, r.z1, K.trim);
  b.line(at(T, E.front, 0, ey + 0.7, 0.05), at(T, E.front, E.front.len, ey + 0.7, 0.05), K.dark);       // architrave / frieze
  b.line(at(T, E.front, 0, ey + 1.5, 0.05), at(T, E.front, E.front.len, ey + 1.5, 0.05), K.dark);
  for (let a = 0.3; a < E.front.len; a += 0.45) b.line(at(T, E.front, a, ey + 1.6, 0.1), at(T, E.front, a, ey + 1.95, 0.1), K.trim);
  // triglyphs on the frieze
  for (let a = 0.9; a < E.front.len; a += 2.2) for (const da of [0, 0.25, 0.5]) b.line(at(T, E.front, a + da, ey + 0.75, 0.06), at(T, E.front, a + da, ey + 1.45, 0.06), K.trim);
  // the pediment, with its roof running back to the house
  const py = ey + 2.2, rise = 3.6;
  pediment(b, T, E.front, -0.3, E.front.len + 0.3, py, rise, 0.1);
  const pk0 = T.P(mu, py + rise, cv - 1.1), pk1 = T.P(mu, py + rise, v1 + 2);
  b.line(pk0, pk1, K.slate);
  b.quad(T.P(P0 - 0.3, py, cv - 1.1), pk0, pk1, T.P(P0 - 0.3, py, v1 + 2));
  b.quad(T.P(P1 + 0.3, py, cv - 1.1), T.P(P1 + 0.3, py, v1 + 2), pk1, pk0);
  // a gold roundel in the tympanum, with the family's initial (a star)
  const ring = circlePoly(0, 0, 0.9, 16).map(([p, q]) => at(T, E.front, E.front.len / 2 + p, py + 1.3 + q, 0.2));
  b.ring(ring, K.gold);
  for (let k = 0; k < 5; k++) {
    const a0 = k / 5 * Math.PI * 2 - Math.PI / 2, a1 = (k + 2) / 5 * Math.PI * 2 - Math.PI / 2;
    b.line(at(T, E.front, E.front.len / 2 + Math.cos(a0) * 0.6, py + 1.3 - Math.sin(a0) * 0.6, 0.22), at(T, E.front, E.front.len / 2 + Math.cos(a1) * 0.6, py + 1.3 - Math.sin(a1) * 0.6, 0.22), K.gold);
  }
  for (const [a, h] of [[-0.3, py], [E.front.len + 0.3, py], [E.front.len / 2, py + rise]]) {
    const [x, , z] = at(T, E.front, a, 0, 0.1);
    urn(b, x, z, h, K.gold, 1.6);
  }
  // the front door: double, gold, a lit fanlight over it
  const D = { o: [mu - 1.6, v1], d: [1, 0], n: [0, -1], len: 3.2 };
  glass(b, T, D, 0.1, 3.1, fy, fy + 4.2);
  rect(b, T, D, 0, 3.2, fy, fy + 4.4, 0.1, K.gold);
  b.line(at(T, D, 1.6, fy, 0.1), at(T, D, 1.6, fy + 4.4, 0.1), K.gold);
  for (const a of [0.5, 2.7]) rect(b, T, D, a - 0.4, a + 0.4, fy + 0.6, fy + 3.6, 0.12, K.gold);
  let prev = at(T, D, 0, fy + 4.4, 0.1);
  for (let i = 1; i <= 10; i++) {
    const ang = Math.PI * (1 - i / 10), p = at(T, D, 1.6 + Math.cos(ang) * 1.6, fy + 4.4 + Math.sin(ang) * 1.6, 0.1);
    b.line(prev, p, K.gold); b.line(at(T, D, 1.6, fy + 4.4, 0.1), p, K.gold); prev = p;
  }
  b.mat = SURF.LIT;
  const fan = Array.from({ length: 11 }, (_, i) => { const ang = Math.PI * (1 - i / 10); return at(T, D, 1.6 + Math.cos(ang) * 1.6, fy + 4.4 + Math.sin(ang) * 1.6, 0.07); });
  for (let i = 0; i < 10; i++) b.tri(at(T, D, 1.6, fy + 4.4, 0.07), fan[i], fan[i + 1]);
  b.mat = SURF.NONE;
  // two lanterns either side of the door
  for (const du of [-3.2, 3.2]) { const [x, , z] = T.P(mu + du, 0, v1 - 0.4); lantern(b, x, z, fy + 2.6, 0.35); }
}

// a dome: a drum of 16 sides with pilasters and lit windows, a ribbed dome,
// a lantern on top and a gold ball
export function dome(b, T, u, v, y) {
  const [cx, , cz] = T.P(u, 0, v), R = 5.5, n = 16, dh = 4.5;
  const ring = (r, yy) => circlePoly(cx, cz, r, n).map(([x, z]) => [x, yy, z]);
  b.prism(circlePoly(cx, cz, R + 0.4, n), y - 0.5, y, K.trim);
  b.prism(circlePoly(cx, cz, R, n), y, y + dh, K.stone);
  const base = ring(R + 0.06, y);
  for (let i = 0; i < n; i++) {
    const p = base[i], q = base[(i + 1) % n];
    const mx = (p[0] + q[0]) / 2, mz = (p[2] + q[2]) / 2, tx = (q[0] - p[0]) * 0.22, tz = (q[2] - p[2]) * 0.22;
    if (i % 2 === 0) {
      const w = [[mx - tx, y + 1, mz - tz], [mx + tx, y + 1, mz + tz], [mx + tx, y + 3.4, mz + tz], [mx - tx, y + 3.4, mz - tz]];
      b.mat = SURF.LIT; b.quad(...w); b.mat = SURF.NONE;
      b.ring(w, K.lamp);
    }
    b.line([p[0], y, p[2]], [p[0], y + dh, p[2]], K.trim);
  }
  b.prism(circlePoly(cx, cz, R + 0.3, n), y + dh, y + dh + 0.5, K.trim);
  // the dome: rings of latitude, ribs of longitude
  const top = y + dh + 0.5, rings = [];
  for (let k = 0; k <= 6; k++) {
    const t = k / 6 * Math.PI / 2;
    rings.push(ring(Math.max(0.9, R * Math.cos(t)), top + R * 0.9 * Math.sin(t)));
  }
  for (let k = 0; k < rings.length; k++) {
    b.ring(rings[k], K.slate);
    if (k) for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      if (i % 2 === 0) b.line(rings[k - 1][i], rings[k][i], K.gold);
      else b.line(rings[k - 1][i], rings[k][i], K.slate);
      b.quad(rings[k - 1][i], rings[k - 1][j], rings[k][j], rings[k][i]);
    }
  }
  // lantern, cap, gold ball and spike
  const ly = top + R * 0.9;
  b.prism(circlePoly(cx, cz, 1.0, 8), ly, ly + 2.2, K.trim, true, 2);
  b.mat = SURF.LIT;
  for (const [x, z] of circlePoly(cx, cz, 1.02, 4)) b.quad([x - 0.2, ly + 0.4, z - 0.2], [x + 0.2, ly + 0.4, z + 0.2], [x + 0.2, ly + 1.8, z + 0.2], [x - 0.2, ly + 1.8, z - 0.2]);
  b.mat = SURF.NONE;
  b.cone(cx, ly + 2.2, cz, 1.2, 1.4, 8, K.slate);
  ball(b, cx, ly + 4, cz, 0.45, K.gold);
  b.line([cx, ly + 4.45, cz], [cx, ly + 5.6, cz], K.gold);
}

export function ball(b, x, y, z, r, col) {
  for (const k of [-0.5, 0, 0.5]) b.ring(circlePoly(x, z, r * Math.sqrt(1 - k * k), 8).map(([p, q]) => [p, y + k * r, q]), col);
  const rr = circlePoly(0, 0, r, 8);
  for (let i = 0; i < 8; i += 2) b.ring(rr.map(([p, q]) => [x + p * Math.cos(i / 8 * Math.PI) , y + q, z + p * Math.sin(i / 8 * Math.PI)]), col);
}

// a lantern: a lit box with a gold frame and cap
export function lantern(b, x, z, y, s = 0.3) {
  b.mat = SURF.LIT;
  b.box(x - s, y, z - s, x + s, y + s * 2.2, z + s, K.lamp);
  b.mat = SURF.NONE;
  b.box(x - s * 1.15, y + s * 2.2, z - s * 1.15, x + s * 1.15, y + s * 2.5, z + s * 1.15, K.gold, false);
  b.cone(x, y + s * 2.5, z, s * 1.1, s * 1.3, 4, K.gold);
}

// ---------------------------------------------------------------- grounds
// a gold lamp post along the drive, its lantern lit
export function lampPost(T, u, v) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const [x, , z] = T.P(u, 0, v);
    b.prism(circlePoly(x, z, 0.3, 6), y, y + 0.6, K.gold);
    b.line([x, y + 0.6, z], [x, y + 3.6, z], K.gold);
    for (const d of [-1, 1]) b.line([x, y + 3.0, z], [x + d * 0.4, y + 3.5, z], K.gold);
    lantern(b, x, z, y + 3.6, 0.28);
  }, [T.col(u - 0.3, v - 0.3, u + 0.3, v + 0.3, y + 4.4)]);
}

// a marble figure on a plinth (a classical pose: one arm raised)
export function statue(T, u, v) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const [x, , z] = T.P(u, 0, v);
    b.box(x - 0.9, y - 0.2, z - 0.9, x + 0.9, y + 0.3, z + 0.9, K.trim);
    b.box(x - 0.7, y + 0.3, z - 0.7, x + 0.7, y + 1.8, z + 0.7, K.marble);
    b.box(x - 0.85, y + 1.8, z - 0.85, x + 0.85, y + 2.0, z + 0.85, K.trim);
    const f = y + 2.0;
    b.prism(circlePoly(x, z, 0.32, 6), f, f + 0.9, K.marble);                    // robe
    b.cone(x, f + 0.9, z, 0.32, -0.01, 6, K.marble, false);
    b.prism(circlePoly(x, z, 0.24, 6), f + 0.9, f + 1.55, K.marble);              // torso
    ball(b, x, f + 1.8, z, 0.2, K.marble);                                        // head
    b.line([x - 0.24, f + 1.5, z], [x - 0.45, f + 0.95, z], K.marble);            // arm down
    b.line([x + 0.24, f + 1.5, z], [x + 0.5, f + 2.2, z], K.marble);              // arm raised
    b.line([x + 0.5, f + 2.2, z], [x + 0.5, f + 2.6, z], K.gold);                 // a torch
  }, [T.col(u - 0.9, v - 0.9, u + 0.9, v + 0.9, y + 3.5)]);
}

// a stone balustrade on the ground from (u0, v) to (u1, v), with a gap
export function balustrade(T, u0, u1, v, gap0 = null, gap1 = null) {
  const y = T.y0;
  const runs = gap0 === null ? [[u0, u1]] : [[u0, gap0], [gap1, u1]];
  for (const [a0, a1] of runs) {
    for (let s = a0; s < a1 - 0.01; s += 12) {
      const e = Math.min(a1, s + 12);
      T.at((s + e) / 2, v, (b) => {
        const F = { o: [s, v], d: [1, 0], n: [0, -1], len: e - s };
        slab(b, T, F, 0, e - s, y - 0.2, y + 0.15, -0.3, 0.3, K.trim);
        slab(b, T, F, 0, e - s, y + 0.95, y + 1.1, -0.25, 0.25, K.trim);
        for (let a = 0.3; a < e - s; a += 0.4) {
          b.line(at(T, F, a, y + 0.15, 0), at(T, F, a - 0.07, y + 0.55, 0), K.trim);
          b.line(at(T, F, a - 0.07, y + 0.55, 0), at(T, F, a, y + 0.95, 0), K.trim);
        }
        for (const a of [0, e - s]) {
          slab(b, T, F, a - 0.3, a + 0.3, y - 0.2, y + 1.25, -0.3, 0.3, K.trim);
          const [x, , z] = at(T, F, a, 0, 0);
          urn(b, x, z, y + 1.25);
        }
      }, [T.col(s, v - 0.3, e, v + 0.3, y + 1.1)]);
    }
  }
}

// the pool house as a little temple: four columns, a pediment, a lit room
export function poolTemple(T, u0, v0, u1, v1) {
  const y = T.y0, cu = (u0 + u1) / 2;
  T.at(cu, (v0 + v1) / 2, (b) => {
    const r = T.aabb(u0, v0 + 3, u1, v1);
    b.box(r.x0, y - 0.3, r.z0, r.x1, y + 4.2, r.z1, K.stone);
    const F = faces(u0, v0 + 3, u1, v1);
    glass(b, T, F.back, 1, F.back.len - 1, y + 0.3, y + 3.4);
    rect(b, T, F.back, 1, F.back.len - 1, y + 0.3, y + 3.4, 0.09, K.lamp);
    for (let a = 1 + (F.back.len - 2) / 4; a < F.back.len - 1.1; a += (F.back.len - 2) / 4) b.line(at(T, F.back, a, y + 0.3, 0.09), at(T, F.back, a, y + 3.4, 0.09), K.lamp);
    // the porch faces the pool (+v): columns along v1 + 3
    const pv = v1 + 2.6;
    const pr = T.aabb(u0, v1, u1, pv + 0.6);
    b.box(pr.x0, y - 0.3, pr.z0, pr.x1, y + 0.3, pr.z1, K.trim);
    for (let k = 0; k < 4; k++) {
      const [x, , z] = T.P(lerp(u0 + 0.8, u1 - 0.8, k / 3), 0, pv);
      b.prism(circlePoly(x, z, 0.35, 10), y + 0.3, y + 3.9, K.trim, true, 2);
      b.box(x - 0.45, y + 3.9, z - 0.45, x + 0.45, y + 4.2, z + 0.45, K.trim);
    }
    const E = faces(u0, v0 + 3, u1, pv + 0.5);
    const er = T.aabb(u0, v1, u1, pv + 0.5);
    b.box(er.x0, y + 4.2, er.z0, er.x1, y + 5, er.z1, K.trim);
    pediment(b, T, E.back, -0.2, E.back.len + 0.2, y + 5, 2, 0.05);
    hipped(b, T, u0, v0 + 3, u1, v1, y + 5, 1.6, K.slate);
  }, [T.col(u0, v0 + 3, u1, v1, y + 5)]);
}

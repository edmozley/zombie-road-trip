// Golf courses: where they are, how each one is laid out, and what's under
// the ball anywhere on it. The game itself (clubs, the swing, the ball) is
// golfplay.js.
//
// Rules:
//  - a course takes a highway cell no other site wanted (its slice of the
//    roll used to mean "no site", so nothing else moved): near a town (golf
//    clubs are on the edge of town), not in the desert or the mountains, and
//    it keeps the natural lie of the land (it isn't levelled)
//  - 9 holes, one to a row, out and back across the course; every green is
//    at the far end of its row, so the next tee is beside the last green
//  - par 36: two par 3s, two par 5s, five par 4s, in an order from the seed;
//    par 3 130-185 m, par 4 280-390 m, par 5 440-525 m
//  - par 4s and 5s bend a little (a dogleg) and have a fairway bunker at
//    about 220 m; every green has a bunker or two beside it; one par 3 has a
//    pond to carry, and one par 4 a pond beside the fairway
//  - trees between the holes, never near a tee or a green
//  - the clubhouse by the gate with golf carts out front
import { rgb, circlePoly } from './geo.js';
import { perimeter } from './sites.js';
import { GOLF, courseOf, toSite, surfaceAt, pondLevel } from './golfcourse.js';
export { GOLF, courseOf, toSite, surfaceAt };

const C = {
  fairway: rgb(0x6aff8a), stripe: rgb(0x2a9a4a), green: rgb(0x3cff7a), fringe: rgb(0x2acc5a), sand: rgb(0xffe0a0), water: rgb(0x3d8bff),
  tee: rgb(0xf0f0f4), marker: rgb(0xff3b3b), pole: rgb(0xf0f0f4), flag: rgb(0xff2a2a), house: rgb(0xffd23c), roof: rgb(0xb06a3a),
  trunk: rgb(0x8a6a4a), tree: rgb(0x2acc5a), white: rgb(0xf0f0f4),
};
const SAND = [1, 0, 0, 1], WATER = [-2, 0, 0, 0];

// ---------------------------------------------------------------- drawing
export function golfLayout(T, s, rnd, out, world) {
  const course = courseOf(world, s), { L, gateU } = s;
  perimeter(T, s, 'fence');
  const g = (u, v) => T.gy(u, v);
  // the drive, the car park, the clubhouse with its veranda, the carts
  T.decal(gateU - 4, 0, gateU + 4, 60);
  const cu = gateU + (gateU < L / 2 ? 18 : -58);
  T.decal(cu - 6, 44, cu + 46, 58);
  for (let u = cu + 2; u <= cu + 38; u += 3.2) T.line(u, 4, u, 10, 0.12, C.white);        // the car park, in front of the clubhouse
  T.at(cu + 20, 30, (b) => {
    const y = g(cu + 20, 30), r = T.aabb(cu, 18, cu + 40, 40);
    b.box(r.x0, y - 1, r.z0, r.x1, y + 4.5, r.z1, C.house);
    // a pitched roof along u, a veranda on posts facing the course
    const [ax, az] = T.W(cu - 1, 29), [bx, bz] = T.W(cu + 41, 29);
    for (const [p, q] of [[T.P(cu - 1, y + 4.5, 17), T.P(cu + 41, y + 4.5, 17)], [T.P(cu - 1, y + 4.5, 41), T.P(cu + 41, y + 4.5, 41)]]) {
      b.line(p, q, C.roof); b.quad(p, q, [bx, y + 7.5, bz], [ax, y + 7.5, az]);
    }
    b.line([ax, y + 7.5, az], [bx, y + 7.5, bz], C.roof);
    for (let k = 0; k <= 8; k++) b.line(T.P(cu + k * 5, y, 44), T.P(cu + k * 5, y + 3.4, 44), C.house);
    b.line(T.P(cu, y + 3.4, 44), T.P(cu + 40, y + 3.4, 44), C.house);
    for (let k = 1; k < 8; k++) b.ring([T.P(cu + k * 5 - 1.2, y + 1.2, 40.05), T.P(cu + k * 5 + 1.2, y + 1.2, 40.05), T.P(cu + k * 5 + 1.2, y + 3, 40.05), T.P(cu + k * 5 - 1.2, y + 3, 40.05)], C.white);
  }, [T.col(cu, 18, cu + 40, 40, g(cu + 20, 30) + 7)]);
  for (const h of course.holes) hole(T, h, g, (p) => pondLevel(world, s, p));
  // trees: lines of them between the rows, and round the edge, kept clear of tees and greens
  const clear = (u, v) => course.holes.every((h) => Math.hypot(u - h.tee[0], v - h.tee[1]) > 22 && Math.hypot(u - h.green[0], v - h.green[1]) > h.r + 14);
  for (let k = 0; k <= GOLF.rows; k++) {
    const v = GOLF.top + course.rowH * k;
    for (let u = 14; u < L - 10; u += 13 + rnd() * 8) {
      const vv = v + (rnd() - 0.5) * 5;
      if (clear(u, vv) && rnd() < 0.8) tree(T, u, vv, rnd);
    }
  }
  // the carts, last, so nothing above them moved
  for (let k = 0; k < 3; k++) T.vehicle('cart', cu + 8 + k * 4, 50, 1, null);
}

function hole(T, h, g, level) {
  const lineAt = (pts, off, col, every = 1) => {
    // a curve offset sideways (in v, near enough: the holes run along u)
    for (let i = every; i < pts.length; i += every) {
      const [a0, b0] = pts[i - every], [a1, b1] = pts[i];
      T.line(a0, b0 + off, a1, b1 + off, 0.15, col);
    }
  };
  // the fairway: from 25 m off the tee to the front of the green, edges and mowing stripes
  const start = Math.max(1, Math.round(24 * 25 / h.len)), end = Math.max(start + 1, Math.round(24 * (h.len - h.r - 2) / h.len));
  const fw = h.line.slice(start, end + 1);
  lineAt(fw, -h.half, C.fairway); lineAt(fw, h.half, C.fairway);
  for (const f of [-1 / 3, 1 / 3]) lineAt(fw, h.half * f, C.stripe, 2);
  for (const p of [fw[0], fw[fw.length - 1]]) T.line(p[0], p[1] - h.half, p[0], p[1] + h.half, 0.15, C.fairway);
  // the tee: a box with two markers
  const [tu, tv] = h.tee;
  T.rectLines(tu - 5, tv - 3.5, tu + 5, tv + 3.5, 0.15, C.tee);
  for (const s of [-1, 1]) T.at(tu, tv + s * 2.5, (b) => { const [x, z] = T.W(tu + h.dir * 3, tv + s * 2.5), y = g(tu, tv); b.box(x - 0.2, y, z - 0.2, x + 0.2, y + 0.4, z + 0.2, C.marker); });
  // the green: its edge, the fringe, a fine grid, the flag in the cup
  const [gu, gv] = h.green;
  T.at(gu, gv, (b) => {
    const ring = (r, col, n = 24) => b.ring(circlePoly(0, 0, r, n).map(([a, c]) => T.P(gu + a, g(gu + a, gv + c) + 0.12, gv + c)), col);
    ring(h.r, C.green); ring(h.r + 1.6, C.fringe);
    for (let d = -h.r + 2.5; d < h.r; d += 2.5) {
      const w = Math.sqrt(h.r * h.r - d * d);
      b.line(T.P(gu + d, g(gu + d, gv - w) + 0.1, gv - w), T.P(gu + d, g(gu + d, gv + w) + 0.1, gv + w), C.fringe);
      b.line(T.P(gu - w, g(gu - w, gv + d) + 0.1, gv + d), T.P(gu + w, g(gu + w, gv + d) + 0.1, gv + d), C.fringe);
    }
    const [pu, pv] = h.pin, y = g(pu, pv);
    b.ring(circlePoly(0, 0, 0.3, 8).map(([a, c]) => T.P(pu + a, y + 0.13, pv + c)), C.white);
    const top = T.P(pu, y + 2.6, pv), [fx, fz] = T.W(pu + 0.9, pv);
    b.line(T.P(pu, y, pv), top, C.pole);
    const f1 = [fx, y + 2.6, fz], f2 = [fx, y + 2.1, fz], f0 = T.P(pu, y + 2.1, pv);
    b.ring([top, f1, f2, f0], C.flag); b.quad(top, f1, f2, f0);
  });
  // bunkers (sand) and ponds (water): decals with their outline
  for (const [kind, list] of [['sand', h.bunkers], ['water', h.ponds]]) for (const p of list) {
    const [cu, cv, ru, rv] = p, wy = kind === 'water' ? level(p) : 0;
    T.at(cu, cv, (b) => {
      const n = 18, pts = Array.from({ length: n }, (_, i) => { const t = (i / n) * Math.PI * 2; const u = cu + Math.cos(t) * ru, v = cv + Math.sin(t) * rv; return T.P(u, g(u, v) + (kind === 'water' ? 0.05 : 0.08), v); });
      // water lies flat in its hollow (golfcourse.js digs it), just below the lowest of the bank
      const yc = kind === 'water' ? wy : g(cu, cv) + 0.08;
      if (kind === 'water') for (const p of pts) p[1] = yc;
      b.decals(true); b.mat = kind === 'water' ? WATER : SAND;
      const c = T.P(cu, yc, cv);
      for (let i = 0; i < n; i++) b.tri(c, pts[i], pts[(i + 1) % n]);
      b.mat = [0, 0, 0, 0]; b.decals(false);
      b.ring(pts, kind === 'water' ? C.water : C.sand);
    });
  }
}

function tree(T, u, v, rnd) {
  const h = 6 + rnd() * 5, r = 1.8 + rnd() * 1.4, y = T.gy(u, v);
  T.at(u, v, (b) => {
    const [x, z] = T.W(u, v);
    b.line([x, y, z], [x, y + h * 0.35, z], C.trunk);
    b.cone(x, y + h * 0.35, z, r, h * 0.65, 6, C.tree);
  }, [T.col(u - 0.5, v - 0.5, u + 0.5, v + 0.5, y + h)]);
}

// The close-up detail layer for town and city buildings.
//
// Every building records what it is while its chunk is built (buildings.js:
// `record`) - its footprint, floors, colour, which wall faces the street.
// This file turns those records into extra geometry, but only for chunks
// near you (ChunkManager.updateDetail), and that geometry fades in with
// distance (ground.js: dithered faces, alpha lines). Rules:
//  - detail is only ever ADDED: the building you saw from afar is still
//    there, untouched, so nothing changes shape as you get close - things
//    just grow finer
//  - it's worked out from the same numbers as the building (the same window
//    bay grid, the same seed), so frames sit exactly round the windows and
//    you see the same balconies and fire escapes every time you come back
//  - it fades in between fadeFar and fadeNear (about 170 and 110 m on
//    medium), so even at speed it grows in over a couple of seconds
import { SURF, polyBounds, circlePoly } from './geo.js';
import { mulberry32, hash32, lerp } from './noise.js';
import { FLOOR, boxFaces } from './buildings.js';

const dim = (c, k = 0.6) => [c[0] * k, c[1] * k, c[2] * k];
const mix = (c, d, k) => [lerp(c[0], d[0], k), lerp(c[1], d[1], k), lerp(c[2], d[2], k)];
const WHITE = [0.94, 0.94, 0.96], GREEN = [0.18, 0.75, 0.31], STEEL = [0.6, 0.6, 0.69], LAMP = [1, 0.94, 0.69];
const NEON = [[1, 0.31, 0.85], [0, 0.9, 1], [1, 0.8, 0], [0.24, 1, 0.48]];

// a point on a wall (boxFaces frame): u along it, height y, `out` in front
const fp = (f, u, y, out = 0.05) => [f.o[0] + f.a[0] * u + f.n[0] * out, y, f.o[1] + f.a[1] * u + f.n[1] * out];
// the same odd/even bay grid the buildings use (so detail lines up with them)
function bays(len, bay, margin, odd = false) {
  let n = Math.floor((len - 2 * margin) / bay);
  if (odd && n % 2 === 0) n -= 1;
  if (n < 1) return null;
  return { n, w: (len - 2 * margin) / n, start: margin };
}
function litQuad(b, a, c, d, e) { b.mat = SURF.LIT; b.quad(a, c, d, e); b.mat = SURF.NONE; }
function wallRect(b, f, u0, u1, y0, y1, out, col) { b.ring([fp(f, u0, y0, out), fp(f, u1, y0, out), fp(f, u1, y1, out), fp(f, u0, y1, out)], col); }
// a small box standing out from a wall (sills, AC units), lines + faces
function wallBox(b, f, u0, u1, y0, y1, o0, o1, col, solid = true) {
  const lo = [fp(f, u0, y0, o0), fp(f, u1, y0, o0), fp(f, u1, y0, o1), fp(f, u0, y0, o1)];
  const hi = lo.map((p) => [p[0], y1, p[2]]);
  b.ring(lo, col); b.ring(hi, col);
  for (let i = 0; i < 4; i++) { b.line(lo[i], hi[i], col); if (solid) b.quad(lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]); }
  if (solid) b.quad(hi[0], hi[1], hi[2], hi[3]);
}
// a sill under and a lintel over a window, and (sometimes) glazing bars
function dressWindow(b, f, u0, u1, y0, y1, col, bars) {
  wallBox(b, f, u0 - 0.15, u1 + 0.15, y0 - 0.14, y0, 0, 0.22, col, false);
  b.line(fp(f, u0 - 0.2, y1 + 0.12, 0.12), fp(f, u1 + 0.2, y1 + 0.12, 0.12), col);
  b.line(fp(f, u0 - 0.2, y1 + 0.3, 0.12), fp(f, u1 + 0.2, y1 + 0.3, 0.12), col);
  if (bars) {
    const um = (u0 + u1) / 2;
    b.line(fp(f, um, y0, 0.07), fp(f, um, y1, 0.07), col);
    for (const t of [1 / 3, 2 / 3]) b.line(fp(f, u0, lerp(y0, y1, t), 0.07), fp(f, u1, lerp(y0, y1, t), 0.07), col);
  }
}

// ---------------------------------------------------------------- towers
// A section of a skyscraper: a mullion every ~1.6 m, a line at every floor
// slab, and here and there a lit office
function sec(b, r, rnd) {
  const { poly, yb, yt, base } = r, dc = dim(r.col, 0.55);
  let cx = 0, cz = 0;
  for (const [x, z] of poly) { cx += x; cz += z; }
  cx /= poly.length; cz /= poly.length;
  const y0 = Math.max(yb, base + FLOOR);
  const f0 = Math.ceil((y0 - base) / FLOOR), f1 = Math.floor((yt - base) / FLOOR);
  for (let i = 0; i < poly.length; i++) {
    const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % poly.length];
    const L = Math.hypot(bx - ax, bz - az);
    if (L < 1) continue;
    // outward normal (away from the middle)
    let nx = bz - az, nz = -(bx - ax); const nl = Math.hypot(nx, nz); nx /= nl; nz /= nl;
    if (nx * ((ax + bx) / 2 - cx) + nz * ((az + bz) / 2 - cz) < 0) { nx = -nx; nz = -nz; }
    const n = Math.max(1, Math.round(L / 1.6));
    const P = (t, y, o = 0.04) => [lerp(ax, bx, t) + nx * o, y, lerp(az, bz, t) + nz * o];
    for (let k = 1; k < n; k++) b.line(P(k / n, y0), P(k / n, yt), dc);
    for (let f = f0; f <= f1; f++) {
      const y = base + f * FLOOR;
      if (y < yt - 0.3) b.line(P(0, y), P(1, y), dc);
      if (f < f1) for (let k = 0; k < n; k++) if (rnd() < 0.035) litQuad(b, P(k / n + 0.06 / n, y + 0.5, 0.06), P((k + 1) / n - 0.06 / n, y + 0.5, 0.06), P((k + 1) / n - 0.06 / n, y + FLOOR - 0.6, 0.06), P(k / n + 0.06 / n, y + FLOOR - 0.6, 0.06));
    }
  }
}

// Rooftop plant on towers and offices: air handlers along one edge, vent
// stacks, and a cradle rail round the edge for the window cleaners
function roof(b, r, rnd) {
  const bb = polyBounds(r.poly), w = bb.x1 - bb.x0, d = bb.z1 - bb.z0, y = r.y;
  if (w < 5 || d < 5) return;
  const col = dim(r.col, 0.8);
  const alongX = w >= d, n = 2 + Math.floor(rnd() * 3);
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const x = alongX ? lerp(bb.x0 + 2, bb.x1 - 2, t) : bb.x0 + 1.6, z = alongX ? bb.z0 + 1.6 : lerp(bb.z0 + 2, bb.z1 - 2, t);
    b.box(x - 0.9, y, z - 0.6, x + 0.9, y + 1.3, z + 0.6, col);
    b.ring(circlePoly(x, z, 0.45, 8).map(([p, q]) => [p, y + 1.31, q]), col);          // its fan
  }
  for (let i = 0; i < 2; i++) {
    const x = lerp(bb.x0 + 1.5, bb.x1 - 1.5, rnd()), z = lerp(bb.z0 + 1.5, bb.z1 - 1.5, rnd());
    b.prism(circlePoly(x, z, 0.25, 6), y, y + 2.2, STEEL);
    b.cone(x, y + 2.2, z, 0.45, 0.35, 6, STEEL);
  }
  if (r.poly.length === 4) {
    const k = 0.6;
    b.ring([[bb.x0 + k, y + 1.1, bb.z0 + k], [bb.x1 - k, y + 1.1, bb.z0 + k], [bb.x1 - k, y + 1.1, bb.z1 - k], [bb.x0 + k, y + 1.1, bb.z1 - k]], STEEL);
    for (let x = bb.x0 + k; x <= bb.x1 - k; x += 3) for (const z of [bb.z0 + k, bb.z1 - k]) b.line([x, y, z], [x, y + 1.1, z], STEEL);
  }
}

// ---------------------------------------------------------------- offices and flats
function office(b, r, rnd) {
  const { x0, z0, x1, z1, base, floors, col, front, apt } = r;
  const faces = boxFaces(x0, z0, x1, z1), wcol = dim(col), dc = dim(col, 0.5);
  // ribbon walls: a mullion in the middle of every bay, a transom, the
  // spandrel panel's edge between floors, some lit desks
  const ribbon = (f, bay) => {
    const g = bays(f.len, bay, 0.6);
    if (!g) return;
    for (let fl = 1; fl < floors; fl++) {
      const y0 = base + fl * FLOOR + 0.9, y1 = base + (fl + 1) * FLOOR - 0.5;
      b.line(fp(f, g.start, y0 + 1.3), fp(f, f.len - g.start, y0 + 1.3), dc);
      b.line(fp(f, g.start, y1 + 0.25), fp(f, f.len - g.start, y1 + 0.25), dc);
      for (let i = 0; i < g.n; i++) {
        const u = g.start + g.w * (i + 0.5);
        b.line(fp(f, u, y0), fp(f, u, y1), dc);
        if (rnd() < 0.05) litQuad(b, fp(f, u - g.w / 2 + 0.1, y0, 0.06), fp(f, u + g.w / 2 - 0.1, y0, 0.06), fp(f, u + g.w / 2 - 0.1, y1, 0.06), fp(f, u - g.w / 2 + 0.1, y1, 0.06));
      }
    }
  };
  if (!apt) {
    for (const side of ['n', 's', 'w', 'e']) ribbon(faces[side], 3);
    return;
  }
  // flats: dress the balconies - a slab, glass-panel balusters, a divider,
  // plant pots, and air-conditioning units on the wall between them
  const alongX = (x1 - x0) >= (z1 - z0);
  const balconyWalls = alongX ? ['n', 's'] : ['w', 'e'];
  for (const side of balconyWalls) {
    const f = faces[side];
    const n = Math.min(6, Math.floor((f.len - 2) / 4.5)), s0 = (f.len - n * 4.5) / 2 + 1;
    for (let fl = 1; fl < floors; fl++) {
      const y = base + fl * FLOOR;
      for (let i = 0; i < n; i++) {
        const ua = s0 + i * 4.5, ub = ua + 2.6;
        b.quad(fp(f, ua, y - 0.15, 0), fp(f, ub, y - 0.15, 0), fp(f, ub, y - 0.15, 1.1), fp(f, ua, y - 0.15, 1.1));       // the slab
        b.line(fp(f, ua, y - 0.15, 1.1), fp(f, ub, y - 0.15, 1.1), col);
        for (let u = ua + 0.26; u < ub - 0.1; u += 0.26) b.line(fp(f, u, y, 1.1), fp(f, u, y + 1, 1.1), wcol);
        for (const u of [ua, ub]) for (let o = 0.27; o < 1.1; o += 0.27) b.line(fp(f, u, y, o), fp(f, u, y + 1, o), wcol);
        b.line(fp(f, ua, y + 1, 0), fp(f, ua, y + 1, 1.1), col); b.line(fp(f, ub, y + 1, 0), fp(f, ub, y + 1, 1.1), col);
        if (rnd() < 0.35) { const [px, py, pz] = fp(f, ua + 0.45, y, 0.75); b.cone(px, py, pz, 0.28, 0.9, 6, GREEN); }
        if (i < n - 1 && rnd() < 0.45) wallBox(b, f, ub + 0.4, ub + 1.3, y + 0.4, y + 1.1, 0, 0.55, STEEL);
      }
    }
  }
  for (const side of ['n', 's', 'w', 'e']) {
    if (balconyWalls.includes(side)) continue;
    const f = faces[side];
    if (floors <= 10) {
      const g = bays(f.len, 3.4, 0.8, side === front);
      if (!g) continue;
      const ww = g.w * 0.45;
      for (let fl = 1; fl < floors; fl++) {
        const y0 = base + fl * FLOOR + 0.9, y1 = Math.min(y0 + FLOOR * 0.42, base + (fl + 1) * FLOOR - 0.35);
        for (let i = 0; i < g.n; i++) { const uc = g.start + g.w * (i + 0.5); dressWindow(b, f, uc - ww / 2, uc + ww / 2, y0, y1, col, true); }
      }
    } else ribbon(f, 3.4);
  }
  // drainpipes down two corners
  const F = faces[front];
  for (const u of [0.25, F.len - 0.25]) b.beam(fp(F, u, base, 0.2), fp(F, u, base + floors * FLOOR, 0.2), 0.16, dc);
}

// ---------------------------------------------------------------- shops
function shop(b, r, rnd) {
  const { x0, z0, x1, z1, base, floors, col, front } = r;
  const faces = boxFaces(x0, z0, x1, z1), F = faces[front], wcol = dim(col), dc = dim(col, 0.5);
  // the awning: stripes down its slope in two colours, a scalloped valance
  const stripe = rnd() < 0.5 ? WHITE : mix(col, WHITE, 0.5);
  for (let u = 0.12, k = 0; u < F.len; u += 0.25, k++) b.line(fp(F, u, base + 3.88, 0.02), fp(F, u, base + 3.42, 1.58), k % 2 ? col : stripe);
  for (let u = 0; u < F.len - 0.1; u += 0.5) {
    b.line(fp(F, u, base + 3.4, 1.6), fp(F, u + 0.25, base + 3.15, 1.6), col);
    b.line(fp(F, u + 0.25, base + 3.15, 1.6), fp(F, u + 0.5, base + 3.4, 1.6), col);
  }
  // the shop window's transom bar and a step at the door
  const sg = bays(F.len, 4, 0.6, true);
  if (sg) {
    for (let i = 0; i < sg.n; i++) {
      const u0 = sg.start + sg.w * i;
      if (i === Math.floor(sg.n / 2)) { wallBox(b, F, u0 + 0.2, u0 + sg.w - 0.2, base - 0.1, base + 0.15, 0, 0.6, wcol); continue; }
      b.line(fp(F, u0 + 0.25, base + 2.15, 0.07), fp(F, u0 + sg.w - 0.25, base + 2.15, 0.07), wcol);
      b.line(fp(F, u0 + sg.w / 2, base + 0.5, 0.07), fp(F, u0 + sg.w / 2, base + 2.15, 0.07), wcol);
      wallBox(b, F, u0 + 0.1, u0 + sg.w - 0.1, base, base + 0.5, 0, 0.12, dc, false);   // stall riser
    }
  }
  // upstairs windows: sills and lintels on the same grid as the building's
  for (const side of ['n', 's', 'w', 'e']) {
    const f = faces[side], g = bays(f.len, 3, 0.8, side === front);
    if (!g) continue;
    const ww = g.w * 0.5;
    for (let fl = 1; fl < floors; fl++) {
      const y0 = base + fl * FLOOR + 0.9, y1 = Math.min(y0 + FLOOR * 0.45, base + (fl + 1) * FLOOR - 0.35);
      for (let i = 0; i < g.n; i++) { const uc = g.start + g.w * (i + 0.5); dressWindow(b, f, uc - ww / 2, uc + ww / 2, y0, y1, col, false); }
    }
  }
  // a blade sign sticking out at the corner, a drainpipe
  const nc = NEON[Math.floor(rnd() * NEON.length)];
  wallBox(b, F, 0.4, 0.55, base + 4.2, base + 6.4, 0.1, 1.4, nc);
  b.beam(fp(F, F.len - 0.2, base, 0.2), fp(F, F.len - 0.2, base + floors * FLOOR, 0.2), 0.15, dc);
  // an iron fire escape down a side wall of older, taller shops
  if (floors >= 3 && rnd() < 0.5) {
    const side = { n: 'e', s: 'w', e: 's', w: 'n' }[front], f = faces[side];
    if (f.len > 7) {
      const a0 = f.len / 2 - 2.5, a1 = f.len / 2 + 2.5;
      for (let fl = 1; fl < floors; fl++) {
        const y = base + fl * FLOOR;
        b.ring([fp(f, a0, y, 0), fp(f, a1, y, 0), fp(f, a1, y, 1.2), fp(f, a0, y, 1.2)], STEEL);
        b.ring([fp(f, a0, y + 1, 0), fp(f, a1, y + 1, 0), fp(f, a1, y + 1, 1.2), fp(f, a0, y + 1, 1.2)], STEEL);
        for (let u = a0; u <= a1 + 0.01; u += 1.25) b.line(fp(f, u, y, 1.2), fp(f, u, y + 1, 1.2), STEEL);
        for (let u = a0; u < a1; u += 0.3) b.line(fp(f, u, y, 0.05), fp(f, u, y, 1.2), STEEL);
        // the stair down to the platform below (the last one ends in a ladder)
        const ya = y - FLOOR, flip = fl % 2;
        const ua = flip ? a0 + 0.4 : a1 - 0.4, ub = flip ? a1 - 1.4 : a0 + 1.4;
        if (fl > 1) { b.line(fp(f, ua, y, 0.6), fp(f, ub, ya, 0.6), STEEL); b.line(fp(f, ua, y + 1, 0.6), fp(f, ub, ya + 1, 0.6), STEEL); }
        else { b.line(fp(f, a1 - 0.6, y, 0.9), fp(f, a1 - 0.6, base + 2.6, 0.9), STEEL); b.line(fp(f, a1 - 1.1, y, 0.9), fp(f, a1 - 1.1, base + 2.6, 0.9), STEEL); }
      }
    }
  }
}

// ---------------------------------------------------------------- houses
function house(b, r, rnd) {
  const { x0, z0, x1, z1, base, floors, rise, col, front, chim } = r;
  const fh = 3, top = base + floors * fh, faces = boxFaces(x0, z0, x1, z1), dc = dim(col, 0.55);
  const shutters = rnd() < 0.35, sc = rnd() < 0.5 ? [0.2, 0.6, 0.3] : [0.24, 0.4, 0.8];
  // every window: sill, lintel, and shutters on some houses
  for (const side of ['n', 's', 'w', 'e']) {
    const f = faces[side], g = bays(f.len, 2.8, 0.7, side === front);
    if (!g) continue;
    const ww = g.w * 0.5, doorBay = side === front ? Math.floor(g.n / 2) : -1;
    for (let fl = 0; fl < floors; fl++) {
      const y0 = base + fl * fh + 0.9, y1 = Math.min(y0 + fh * 0.42, base + (fl + 1) * fh - 0.35);
      for (let i = 0; i < g.n; i++) {
        if (fl === 0 && i === doorBay) continue;
        const uc = g.start + g.w * (i + 0.5);
        dressWindow(b, f, uc - ww / 2, uc + ww / 2, y0, y1, col, false);
        if (shutters) for (const sd of [-1, 1]) {
          const ua = uc + sd * (ww / 2 + 0.05), ub = uc + sd * (ww / 2 + 0.55);
          wallRect(b, f, Math.min(ua, ub), Math.max(ua, ub), y0, y1, 0.08, sc);
          for (let t = 0.2; t < 1; t += 0.2) b.line(fp(f, Math.min(ua, ub), lerp(y0, y1, t), 0.08), fp(f, Math.max(ua, ub), lerp(y0, y1, t), 0.08), sc);
        }
      }
    }
  }
  // the front door: a step, a lamp beside it (lit), a knocker
  const F = faces[front], du = F.len / 2;
  wallBox(b, F, du - 0.8, du + 0.8, base - 0.1, base + 0.18, 0, 0.5, dc);
  const lp = fp(F, du + 0.85, base + 1.8, 0.12);
  litQuad(b, [lp[0] - 0.1, lp[1], lp[2]], [lp[0] + 0.1, lp[1], lp[2]], [lp[0] + 0.1, lp[1] + 0.3, lp[2]], [lp[0] - 0.1, lp[1] + 0.3, lp[2]]);
  b.ring(circlePoly(0, 0, 0.07, 6).map(([p, q]) => fp(F, du + p, base + 1.3 + q, 0.08)), [1, 0.82, 0.24]);
  // roof: tiles in courses up both slopes, gutters and downpipes under the eaves
  const alongX = (x1 - x0) >= (z1 - z0);
  const eaves = alongX ? ['n', 's'] : ['w', 'e'];
  for (let t = 0.12; t < 1; t += 0.12) {
    const y = top + rise * t;
    if (alongX) { const zm = (z0 + z1) / 2; for (const zz of [lerp(z0, zm, t), lerp(z1, zm, t)]) b.line([x0, y, zz], [x1, y, zz], dc); }
    else { const xm = (x0 + x1) / 2; for (const xx of [lerp(x0, xm, t), lerp(x1, xm, t)]) b.line([xx, y, z0], [xx, y, z1], dc); }
  }
  for (const side of eaves) {
    const f = faces[side];
    b.line(fp(f, -0.2, top - 0.05, 0.25), fp(f, f.len + 0.2, top - 0.05, 0.25), STEEL);
    b.line(fp(f, -0.2, top - 0.25, 0.25), fp(f, f.len + 0.2, top - 0.25, 0.25), STEEL);
    b.line(fp(f, 0.3, top - 0.25, 0.25), fp(f, 0.3, base, 0.25), STEEL);
  }
  // chimney pots, and a TV aerial on some
  if (chim) for (const dx of [-0.17, 0.17]) b.prism(circlePoly(chim[0] + dx, chim[1], 0.12, 6), chim[2], chim[2] + 0.45, [0.69, 0.44, 0.31]);
  if (rnd() < 0.4) {
    const ax = alongX ? lerp(x0 + 1, x1 - 1, 0.7) : (x0 + x1) / 2, az = alongX ? (z0 + z1) / 2 : lerp(z0 + 1, z1 - 1, 0.7), ay = top + rise;
    b.line([ax, ay, az], [ax, ay + 2.2, az], STEEL);
    for (let k = 0; k < 4; k++) { const y = ay + 1.3 + k * 0.25, w = 0.7 - k * 0.12; b.line([ax - w, y, az], [ax + w, y, az], STEEL); }
  }
}

// Build the detail of one chunk from its buildings' records
export function buildDetail(b, records) {
  for (const r of records) {
    const k = r.poly ? r.poly[0] : [r.x0, r.z0];
    const rnd = mulberry32(hash32(Math.round(k[0] * 10), Math.round(k[1] * 10), 4141 + Math.round((r.yb ?? r.y ?? 0) * 10)));
    if (r.t === 'sec') sec(b, r, rnd);
    else if (r.t === 'roof') roof(b, r, rnd);
    else if (r.t === 'office') office(b, r, rnd);
    else if (r.t === 'shop') shop(b, r, rnd);
    else if (r.t === 'house') house(b, r, rnd);
  }
}

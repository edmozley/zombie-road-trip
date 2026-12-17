// Ski resorts, built and played: the lift, the stations, the summit hotel
// and its terrace, the piste markers (chunk geometry); the chairs going round
// (FX, every frame); and skiing or snowboarding down (the Skiing class).
// Where everything goes is skiplan.js.
//
// Rules:
//  - E at a bottom station rides the lift: a chair takes you up the cable
//    (hold Space to hurry it along). At the top you step off on your skis,
//    or your board - B swaps between them, any time.
//  - Skiing: gravity pulls you down the fall line; your edges (A/D carve)
//    turn the way you're pointing, and sliding sideways scrubs off speed. W
//    tucks (less drag: faster) - and on the flat, it's skating and poling
//    you along (SKIING.push) - S digs in (a snowplough, or a hockey stop
//    on a board), Space jumps. The ground falling away faster than you do
//    throws you into the air; land pointing the way you're going or you fall.
//    A snowboard turns a little slower and slides a little more.
//  - Snow is anywhere above the snowline, and all the way down every piste
//    (groomed, even below the snowline). Off the snow you grind to a stop.
//  - You fall if you hit anything solid, land badly or land from too high.
//    Ski into a zombie and it goes down (your kill).
//  - Which way: every run's edges are lines in its colour on the snow, with
//    a pole every 24 m; a signpost at the top station points to each run's
//    start gate; and while you ski, chevrons on the snow ahead of you point
//    down the run you're on (or back to it, off piste) - the prompt names it
//  - A run is timed from the summit to the bottom station: your time and top
//    speed when you get there. E takes your skis off anywhere; E on the
//    summit's pad (or the terrace) puts them back on.
//  - The hotel stands on the summit facing the town; its terrace (a floor:
//    you can walk out on it) hangs out over the slope with tables, parasols,
//    loungers, a telescope and strings of lights.
import { rgb, SURF } from './geo.js';
import { SKI, RUN_COLS, resortsForCell, pisteNear } from './skiplan.js';
import { CHUNK, HIGHWAY, SNOW } from './world.js';
import { clamp, lerp } from './noise.js';

export const SKIING = {
  G: 9.8, liftSpeed: 9, hurry: 6, chairGap: 28,      // m/s; hold Space: x6; between chairs (m)
  turn: { ski: 2.1, board: 1.75 },                    // rad/s at your edges
  grip: { ski: 5.5, board: 4.2 },                     // how fast sideways sliding dies (1/s)
  snow: 0.045, grass: 0.7,                            // friction
  drag: 0.0026, tuck: 0.0011, brake: 6.5,             // air drag (per m), tucked; digging in (m/s/s)
  push: 2.6, pushTo: 6,                               // W on the flat: skating/poling (m/s/s), up to this speed
  jump: 4.8, hard: 15, spin: 3.2,                     // jump (m/s up); landing harder than this falls; turning in the air
  fall: 1.6,                                          // seconds on the ground after a fall
  ahead: 45,                                          // the chevrons point at the run this far ahead of you (m)
  top: 45, bottom: 40,                                // metres round the summit / bottom station that count as there
};
const STEEL = rgb(0x9aa4b8), ROOF = rgb(0x8a3b2a), WALL = rgb(0xe8dcc0), WOOD = rgb(0xb07a48), GLASS = rgb(0x7fd4ff),
  WHITE = rgb(0xf0f4ff), CHAIR = rgb(0x3d8bff), LAMP = rgb(0xffe6a0), SIGN = rgb(0x00e5ff);
const PARASOL = [0xff3b3b, 0xffd23c, 0x3d8bff, 0x3cff7a].map(rgb);
const SKI_COL = [1, 0.22, 0.18], POLE_COL = [0.85, 0.85, 0.9], BOARD_COL = [1, 0.6, 0.1];

// ---- the cable ----------------------------------------------------------
// Height of a cable at fraction s of the way between towers i and i+1 (it sags)
function cableY(T, i, s) { return lerp(T[i].g + T[i].h, T[i + 1].g + T[i + 1].h, s) - 0.3 - 1.2 * Math.sin(Math.PI * s); }
// A point d metres (horizontally) up the lift from the bottom: [x, y, z]
export function liftPoint(lift, d, side = 0) {
  const T = lift.towers, n = T.length - 1, Lh = Math.hypot(lift.B.x - lift.A.x, lift.B.z - lift.A.z);
  const t = clamp(d / Lh, 0, 1) * n, i = Math.min(n - 1, Math.floor(t)), s = t - i;
  const px = -lift.uz, pz = lift.ux;
  return [lerp(T[i].x, T[i + 1].x, s) + px * side, cableY(T, i, s), lerp(T[i].z, T[i + 1].z, s) + pz * side];
}
const liftLen = (lift) => Math.hypot(lift.B.x - lift.A.x, lift.B.z - lift.A.z);

// ---- chunk geometry -------------------------------------------------------
export function buildSkiChunk(world, b, out, x0, z0) {
  const rs = resortsForCell(world, Math.floor(x0 / HIGHWAY), Math.floor(z0 / HIGHWAY));
  if (!rs.length) return;
  const inC = (x, z) => x >= x0 && x < x0 + CHUNK && z >= z0 && z < z0 + CHUNK;
  for (const r of rs) {
    if (r.box.x1 < x0 || r.box.x0 > x0 + CHUNK || r.box.z1 < z0 || r.box.z0 > z0 + CHUNK) continue;
    const L = r.lift, T = L.towers, n = T.length - 1, px = -L.uz, pz = L.ux;
    for (let i = 0; i <= n; i++) {
      const t = T[i];
      if (!inC(t.x, t.z)) continue;
      if (i > 0 && i < n) tower(b, out, t, px, pz);
      if (i < n) for (const side of [-2.5, 2.5]) {
        let prev = null;
        for (let k = 0; k <= 4; k++) {
          const s = k / 4, p = [lerp(t.x, T[i + 1].x, s) + px * side, cableY(T, i, s), lerp(t.z, T[i + 1].z, s) + pz * side];
          if (prev) b.line(prev, p, STEEL);
          prev = p;
        }
      }
    }
    if (inC(L.A.x, L.A.z)) station(b, L.A, L.ux, L.uz, false);
    if (inC(L.B.x, L.B.z)) station(b, L.B, L.ux, L.uz, true);
    if (inC(r.hotel.x, r.hotel.z)) hotel(world, b, out, r);
    { const L2 = r.lift, sx = L2.B.x - L2.ux * 10 + r.view.x * 6, sz = L2.B.z - L2.uz * 10 + r.view.z * 6; if (inC(sx, sz)) signpost(world, b, r); }
    for (const run of r.runs) markers(world, b, run, inC);
  }
}

function tower(b, out, t, px, pz) {
  const top = t.g + t.h;
  b.beam([t.x, t.g, t.z], [t.x, top, t.z], 0.7, STEEL, 0.35);
  b.beam([t.x - px * 3, top - 0.3, t.z - pz * 3], [t.x + px * 3, top - 0.3, t.z + pz * 3], 0.25, STEEL);
  for (const s of [-2.5, 2.5]) b.line([t.x + px * s, top - 0.3, t.z + pz * s], [t.x + px * s, top - 0.8, t.z + pz * s], STEEL);
  out.colliders.push({ x0: t.x - 0.4, z0: t.z - 0.4, x1: t.x + 0.4, z1: t.z + 0.4, top });
}

// a lift station: an open shed on four legs, the big wheel the cable turns round, a lit sign
function station(b, A, ux, uz, top) {
  const px = -uz, pz = ux, y = A.y, H = 6.5;
  const P = (u, v, h) => [A.x + ux * u + px * v, y + h, A.z + uz * u + pz * v];
  const c = [[-7, -5], [7, -5], [7, 5], [-7, 5]];
  for (const [u, v] of c) b.beam(P(u, v, 0), P(u, v, H), 0.4, WOOD);
  const roof = c.map(([u, v]) => P(u * 1.15, v * 1.3, H + 0.2)), ridge = [P(-8, 0, H + 2.4), P(8, 0, H + 2.4)];
  b.quad(roof[0], roof[1], ridge[1], ridge[0]); b.quad(roof[3], roof[2], ridge[1], ridge[0]);
  b.ring(roof, WOOD); b.line(ridge[0], ridge[1], WOOD);
  // the bullwheel, at the far end from the line
  const wu = top ? 3.5 : -3.5, ring = [];
  for (let k = 0; k < 16; k++) { const a = k / 16 * Math.PI * 2; ring.push(P(wu + Math.cos(a) * 2.5, Math.sin(a) * 2.5, H - 1.2)); }
  b.ring(ring, STEEL);
  b.mat = SURF.LIT; b.quad(P(top ? -7.05 : 7.05, -2.5, H - 1.8), P(top ? -7.05 : 7.05, 2.5, H - 1.8), P(top ? -7.05 : 7.05, 2.5, H - 0.6), P(top ? -7.05 : 7.05, -2.5, H - 0.6)); b.mat = SURF.NONE;
  b.ring([P(top ? -7.1 : 7.1, -2.5, H - 1.8), P(top ? -7.1 : 7.1, 2.5, H - 1.8), P(top ? -7.1 : 7.1, 2.5, H - 0.6), P(top ? -7.1 : 7.1, -2.5, H - 0.6)], SIGN);
}

// the summit hotel: a chalet four storeys high under a deep roof, balconies
// on the view side, a glazed restaurant at the bottom, and the terrace
function hotel(world, b, out, r) {
  const Hh = SKI.hotel, ht = r.hotel, ux = ht.ux, uz = ht.uz, y = ht.y;
  // axis-aligned (the view is squared to the grid): u = towards the view, v = along the front
  const alongX = ux !== 0;
  const hu = Hh.D / 2, hv = Hh.L / 2, H = Hh.floors * Hh.storey;
  const W = (u, v) => [ht.x + ux * u - uz * v, ht.z + uz * u + ux * v];
  const P = (u, v, h) => { const [x, z] = W(u, v); return [x, y + h, z]; };
  const rect = (u0, v0, u1, v1) => { const [ax, az] = W(u0, v0), [bx, bz] = W(u1, v1); return [Math.min(ax, bx), Math.min(az, bz), Math.max(ax, bx), Math.max(az, bz)]; };
  const [x0, z0, x1, z1] = rect(-hu, -hv, hu, hv);
  b.box(x0, y - 2, z0, x1, y + H, z1, WALL);
  out.colliders.push({ x0, z0, x1, z1, top: y + H + 4 });
  // the roof: a deep gable along the front, eaves over the balconies
  const [rx0, rz0, rx1, rz1] = rect(-hu - 2.2, -hv - 1.5, hu + 2.2, hv + 1.5);
  b.gable(rx0, y + H, rz0, rx1, rz1, 6, ROOF);
  // floors, windows, balconies on the view side; the restaurant's glass wall at the bottom
  for (let f = 0; f < Hh.floors; f++) {
    const h0 = f * Hh.storey;
    if (f > 0) b.ring([P(-hu - 0.05, -hv, h0), P(hu + 0.05, -hv, h0), P(hu + 0.05, hv, h0), P(-hu - 0.05, hv, h0)], WOOD);
    for (let v = -hv + 2; v < hv - 1; v += 3.3) {
      if (f === 0) {
        b.mat = SURF.LIT; b.quad(P(hu + 0.06, v, 0.4), P(hu + 0.06, v + 2.9, 0.4), P(hu + 0.06, v + 2.9, 2.9), P(hu + 0.06, v, 2.9)); b.mat = SURF.NONE;
        b.line(P(hu + 0.08, v, 0.4), P(hu + 0.08, v, 2.9), WOOD);
      } else {
        b.ring([P(hu + 0.06, v + 0.6, h0 + 0.6), P(hu + 0.06, v + 2.4, h0 + 0.6), P(hu + 0.06, v + 2.4, h0 + 2.6), P(hu + 0.06, v + 0.6, h0 + 2.6)], GLASS);
        if ((v + f * 7) % 3 < 1.5) { b.mat = SURF.LIT; b.quad(P(hu + 0.07, v + 0.8, h0 + 0.8), P(hu + 0.07, v + 2.2, h0 + 0.8), P(hu + 0.07, v + 2.2, h0 + 2.4), P(hu + 0.07, v + 0.8, h0 + 2.4)); b.mat = SURF.NONE; }
        b.ring([P(-hu - 0.06, v + 0.8, h0 + 0.8), P(-hu - 0.06, v + 2.2, h0 + 0.8), P(-hu - 0.06, v + 2.2, h0 + 2.4), P(-hu - 0.06, v + 0.8, h0 + 2.4)], GLASS);
      }
    }
    if (f > 0) {
      // a balcony the length of the front: its floor, the rail, the uprights
      b.quad(P(hu, -hv, h0), P(hu + 1.6, -hv, h0), P(hu + 1.6, hv, h0), P(hu, hv, h0));
      b.line(P(hu + 1.6, -hv, h0 + 1), P(hu + 1.6, hv, h0 + 1), WOOD); b.line(P(hu + 1.6, -hv, h0), P(hu + 1.6, hv, h0), WOOD);
      for (let v = -hv; v <= hv + 0.01; v += 1.5) b.line(P(hu + 1.6, v, h0), P(hu + 1.6, v, h0 + 1), WOOD);
    }
  }
  // the name on the roof, lit, facing the town
  b.mat = SURF.LIT; b.quad(P(hu + 1.5, -8, H + 1.2), P(hu + 1.5, 8, H + 1.2), P(hu + 1.5, 8, H + 3), P(hu + 1.5, -8, H + 3)); b.mat = SURF.NONE;
  b.ring([P(hu + 1.55, -8, H + 1.2), P(hu + 1.55, 8, H + 1.2), P(hu + 1.55, 8, H + 3), P(hu + 1.55, -8, H + 3)], SIGN);
  // ---- the terrace: out from the front, over the slope ----
  const d0 = hu, d1 = hu + Hh.terrace, dy = 0.6, ty = y + dy;
  const [tx0, tz0, tx1, tz1] = rect(d0, -hv, d1, hv);
  b.box(tx0, ty - 0.35, tz0, tx1, ty, tz1, WOOD);
  out.colliders.push({ x0: tx0, z0: tz0, x1: tx1, z1: tz1, top: ty, floor: true });
  // posts down to the ground, where the slope falls away under it
  for (let v = -hv; v <= hv + 0.01; v += 4.6) for (const u of [d0 + 4, d1 - 0.3]) {
    const [x, z] = W(u, v), g = world.height(x, z);
    if (g < ty - 0.5) b.beam([x, g, z], [x, ty - 0.35, z], 0.35, WOOD);
  }
  // the rail: glass panels between posts, round the three open sides (and a collider so you don't walk off)
  const railPts = [[d0, -hv], [d1, -hv], [d1, hv], [d0, hv]];
  for (let s = 0; s < 3; s++) {
    const [u0, v0] = railPts[s], [u1, v1] = railPts[s + 1], len = Math.hypot(u1 - u0, v1 - v0), k = Math.max(1, Math.round(len / 2));
    b.line(P(u0, v0, dy + 1.1), P(u1, v1, dy + 1.1), WOOD);
    for (let i = 0; i <= k; i++) { const u = lerp(u0, u1, i / k), v = lerp(v0, v1, i / k); b.line(P(u, v, dy), P(u, v, dy + 1.1), WOOD); }
    b.line(P(u0, v0, dy + 0.15), P(u1, v1, dy + 0.15), GLASS);
    const [cx0, cz0, cx1, cz1] = rect(Math.min(u0, u1) - 0.15, Math.min(v0, v1) - 0.15, Math.max(u0, u1) + 0.15, Math.max(v0, v1) + 0.15);
    out.colliders.push({ x0: cx0, z0: cz0, x1: cx1, z1: cz1, top: ty + 1.1 });
  }
  // tables with parasols, loungers along the rail, a telescope in the middle
  let pc = 0;
  for (let v = -hv + 5; v < hv - 3; v += 7) for (const u of [d0 + 3.5, d0 + 8]) {
    const c = P(u, v, dy), ring = [];
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; ring.push([c[0] + Math.cos(a) * 0.6, c[1] + 0.75, c[2] + Math.sin(a) * 0.6]); }
    b.ring(ring, WHITE); b.line(c, [c[0], c[1] + 0.75, c[2]], WHITE);
    const col = PARASOL[pc++ % PARASOL.length], tip = [c[0], c[1] + 2.7, c[2]], edge = [];
    for (let k = 0; k < 8; k++) { const a = k / 8 * Math.PI * 2; edge.push([c[0] + Math.cos(a) * 1.4, c[1] + 2.1, c[2] + Math.sin(a) * 1.4]); }
    b.ring(edge, col); for (let k = 0; k < 8; k++) { b.line(tip, edge[k], col); b.tri(tip, edge[k], edge[(k + 1) % 8]); }
    b.line([c[0], c[1] + 0.75, c[2]], tip, WHITE);
    for (const s of [-1, 1]) for (const t of [-1, 1]) { const q = P(u + s * 0.9, v + t * 0.9, dy); b.ring([q, [q[0], q[1] + 0.45, q[2]], [q[0], q[1] + 0.95, q[2]]], WOOD); }
  }
  for (let v = -hv + 3; v < hv - 2; v += 4) {
    const a = P(d1 - 3.2, v, dy + 0.35), c = P(d1 - 1.6, v, dy + 0.35), e = P(d1 - 1, v, dy + 0.9);
    for (const s of [-0.35, 0.35]) { const o = [-uz * s, 0, ux * s]; b.line(add(a, o), add(c, o), WHITE); b.line(add(c, o), add(e, o), WHITE); }
    b.line(a, add(a, [0, -0.35, 0]), WOOD); b.line(c, add(c, [0, -0.35, 0]), WOOD);
  }
  const tp = P(d1 - 0.8, 0, dy);
  for (const s of [-0.4, 0.4]) b.line(tp, add(P(d1 - 0.8, s, dy + 1.3), [0, 0, 0]), STEEL);
  b.line(add(tp, [0, 1.3, 0]), add(P(d1 + 0.2, 0, dy + 1.55), [0, 0, 0]), STEEL);
  // strings of lights across the terrace, post to post
  for (let v = -hv; v <= hv + 0.01; v += 7.67) {
    const a = P(d0 + 0.2, v, dy + 3.2), c = P(d1 - 0.2, v, dy + 2.6);
    b.line(P(d1 - 0.2, v, dy), c, WOOD);
    let prev = a;
    for (let k = 1; k <= 8; k++) {
      const s = k / 8, p = [lerp(a[0], c[0], s), lerp(a[1], c[1], s) - Math.sin(Math.PI * s) * 0.5, lerp(a[2], c[2], s)];
      b.line(prev, p, WOOD);
      b.mat = SURF.LIT; b.quad([p[0] - 0.03, p[1] - 0.06, p[2]], [p[0] + 0.03, p[1] - 0.06, p[2]], [p[0] + 0.03, p[1], p[2]], [p[0] - 0.03, p[1], p[2]]); b.mat = SURF.NONE;
      prev = p;
    }
  }
}
const add = (a, o) => [a[0] + o[0], a[1] + o[1], a[2] + o[2]];

// piste markers: both edges drawn on the snow in the run's colour, a pole
// each side every 24 m (orange-topped on the right, as on real pistes), and
// a gate where it starts: two poles, a banner and an arrow down the run
function edgePoint(world, P, k, s) {
  const a = P[Math.max(0, k - 1)], c = P[Math.min(P.length - 1, k + 1)], dx = c[0] - a[0], dz = c[2] - a[2], L = Math.hypot(dx, dz) || 1;
  const x = P[k][0] - dz / L * SKI.half * s, z = P[k][2] + dx / L * SKI.half * s;
  return [x, world.height(x, z) + 0.12, z];
}
function markers(world, b, run, inC) {
  const P = run.path, col = RUN_COLS[run.colour];
  for (const s of [-1, 1]) {
    let prev = null;
    for (let k = 0; k < P.length; k++) {
      const e = edgePoint(world, P, k, s);
      if (prev && inC((prev[0] + e[0]) / 2, (prev[2] + e[2]) / 2)) b.line(prev, e, col);
      if (k % 2 === 1 && inC(e[0], e[2])) {
        b.line(e, [e[0], e[1] + 1.6, e[2]], col);
        b.line([e[0], e[1] + 1.6, e[2]], [e[0], e[1] + 2.0, e[2]], s > 0 ? [1, 0.55, 0.1] : col);
      }
      prev = e;
    }
  }
  if (!inC(P[0][0], P[0][2])) return;
  const dx = P[3][0] - P[0][0], dz = P[3][2] - P[0][2], L = Math.hypot(dx, dz) || 1;
  const q = (s, h, f = 0) => { const x = P[0][0] - dz / L * s + dx / L * f, z = P[0][2] + dx / L * s + dz / L * f; return [x, world.height(P[0][0], P[0][2]) + h, z]; };
  b.line(q(-6, 0), q(-6, 4.2), col); b.line(q(6, 0), q(6, 4.2), col);
  b.quad(q(-6, 3), q(6, 3), q(6, 4.2), q(-6, 4.2));
  b.ring([q(-6, 3), q(6, 3), q(6, 4.2), q(-6, 4.2)], col);
  for (let x = -5.4; x < 5.5; x += 0.6) b.line(q(x, 3), q(x + 0.6, 4.2), col);
  // an arrow on the snow through the gate, pointing down the run
  const A = [q(-2, 0.15, -2), q(2, 0.15, -2), q(2, 0.15, 4), q(4, 0.15, 4), q(0, 0.15, 9), q(-4, 0.15, 4), q(-2, 0.15, 4)];
  b.ring(A, col);
}

// the signpost by the top station: one board per run, pointing at its start gate
function signpost(world, b, r) {
  const L = r.lift, x = L.B.x - L.ux * 10 + r.view.x * 6, z = L.B.z - L.uz * 10 + r.view.z * 6, y = world.height(x, z);
  b.beam([x, y, z], [x, y + 3.6, z], 0.18, WOOD);
  r.runs.forEach((run, i) => {
    const col = RUN_COLS[run.colour], g = run.path[0], dx = g[0] - x, dz = g[2] - z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d;
    const h = y + 3.3 - i * 0.55, px = -uz * 0.2, pz = ux * 0.2;
    const Q = (f, v) => [x + ux * f + px * v, h + v * 0.6, z + uz * f + pz * v];
    const board = [Q(0.1, -0.35), Q(1.5, -0.35), Q(1.9, 0), Q(1.5, 0.35), Q(0.1, 0.35)];
    b.ring(board, col);
    for (let f = 0.2; f < 1.5; f += 0.25) b.line(Q(f, -0.3), Q(f, 0.3), col);
  });
}

// ---- playing ------------------------------------------------------------
export class Skiing {
  constructor(world, chunks) {
    this.world = world;
    this.chunks = chunks;
    this.mode = 'ski';           // or 'board'
    this.on = false;             // on the snow
    this.lift = null;            // { r, d } riding up
    this.st = null;
    this.best = new Map();       // run time records this session, per resort
    this._cell = null; this._rs = [];
  }
  get active() { return this.on || !!this.lift; }

  resorts(x, z) {
    const key = Math.floor(x / HIGHWAY) + ',' + Math.floor(z / HIGHWAY);
    if (key !== this._cell) { this._cell = key; this._rs = resortsForCell(this.world, Math.floor(x / HIGHWAY), Math.floor(z / HIGHWAY)); }
    return this._rs;
  }
  // what's here for you on foot: { kind: 'lift' | 'top', r }
  near(x, z) {
    for (const r of this.resorts(x, z)) {
      if (Math.hypot(x - r.lift.A.x, z - r.lift.A.z) < 16) return { kind: 'lift', r };
      if (Math.hypot(x - r.lift.B.x, z - r.lift.B.z) < SKI.pad.top[1] || Math.hypot(x - r.hotel.x, z - r.hotel.z) < SKI.hotel.L / 2 + SKI.hotel.terrace) return { kind: 'top', r };
    }
    return null;
  }
  use(n, player, hud) {
    if (n.kind === 'lift') {
      this.lift = { r: n.r, d: 0 };
      hud.message(`${n.r.name}: up the lift. Hold Space to hurry, B for ${this.mode === 'ski' ? 'a snowboard' : 'skis'}`, 4);
    } else this.start(n.r, player.pos.x, player.pos.z, player.heading, hud);
  }
  setMode(m, hud) {
    this.mode = m;
    if (hud) hud.message(m === 'ski' ? 'Skis on' : 'Snowboard on', 1.2);
  }
  start(r, x, z, heading, hud) {
    const y = this.world.height(x, z);
    this.on = true; this.lift = null;
    this.st = { r, x, z, y, vx: 0, vz: 0, vy: 0, heading, air: false, fallen: 0, t: null, topSpeed: 0, lean: 0, crouch: 0, brake: false };
    if (hud) hud.message(`${this.mode === 'ski' ? 'Skis' : 'Board'} on: A/D carve, W tuck, S brake, Space jump, B swap, E off`, 4);
  }
  stop(hud, msg) { this.on = false; this.st = null; if (hud && msg) hud.message(msg, 2); }
  quit() { this.on = false; this.lift = null; this.st = null; }

  // the pose for player.js
  pose() {
    if (this.lift) return { mode: this.mode, seated: true };
    const s = this.st;
    return s && { mode: this.mode, lean: s.lean, crouch: s.crouch, brake: s.brake, air: s.air, fallen: s.fallen > 0 };
  }

  update(dt, keys, player, zombies, hud) {
    if (this.lift) return this.ride(dt, keys, player, hud);
    if (!this.on) return;
    const S = this.st, w = this.world, K = SKIING, G = K.G, m = this.mode;
    const h = (x, z) => w.height(x, z);
    const left = keys.has('KeyA') || keys.has('ArrowLeft'), right = keys.has('KeyD') || keys.has('ArrowRight');
    const tuck = keys.has('KeyW') || keys.has('ArrowUp'), brake = keys.has('KeyS') || keys.has('ArrowDown');
    const steer = (left ? 1 : 0) - (right ? 1 : 0);
    let sp = Math.hypot(S.vx, S.vz);
    if (S.fallen > 0) {
      S.fallen -= dt;
      S.vx *= Math.exp(-3 * dt); S.vz *= Math.exp(-3 * dt);
    } else if (S.air) {
      S.heading += steer * K.spin * dt;              // spin in the air
    } else {
      S.heading += steer * K.turn[m] * clamp(0.6 + sp / 12, 0.6, 1.2) * dt;
      // gravity down the slope
      const e = 1.5, gx = (h(S.x + e, S.z) - h(S.x - e, S.z)) / (2 * e), gz = (h(S.x, S.z + e) - h(S.x, S.z - e)) / (2 * e);
      const k = 1 + gx * gx + gz * gz;
      S.vx -= G * gx / k * dt; S.vz -= G * gz / k * dt;
      // your edges: speed along the skis stays, sliding sideways dies away
      const fx = Math.sin(S.heading), fz = Math.cos(S.heading);
      let vf = S.vx * fx + S.vz * fz, vs = S.vx * fz - S.vz * fx;
      if (tuck && vf < K.pushTo) vf += K.push * dt;          // skating, poling along
      vs *= Math.exp(-K.grip[m] * (brake ? 1.8 : 1) * dt);
      // friction (snow, or not), drag, digging in
      const onSnow = this.snowy(S.x, S.z, S.y);
      const dec = (onSnow ? K.snow : K.grass) * G + (tuck ? K.tuck : K.drag) * vf * vf + (brake ? K.brake : 0) + (vf < 0 ? 2 : 0);
      vf = Math.sign(vf) * Math.max(0, Math.abs(vf) - dec * dt);
      S.vx = fx * vf + fz * vs; S.vz = fz * vf - fx * vs;
      if (keys.has('Space') && !S.jumped) { S.air = true; S.vy = Math.max(S.vy, 0) + K.jump; S.jumped = true; }
    }
    if (!keys.has('Space')) S.jumped = false;
    sp = Math.hypot(S.vx, S.vz);
    S.lean += (steer * clamp(sp / 10, 0, 1) - S.lean) * Math.min(1, dt * 6);
    S.crouch += ((tuck ? 1 : 0.3) - S.crouch) * Math.min(1, dt * 5);
    S.brake = brake;
    // move; hit something solid and you're down
    const nx = S.x + S.vx * dt, nz = S.z + S.vz * dt;
    if (this.chunks.blocked(nx, nz)) {
      if (sp > 4) this.fall(S, hud, 'Ouch!');
      S.vx *= -0.2; S.vz *= -0.2;
    } else { S.x = nx; S.z = nz; }
    // up and down: follow the ground, or fly where it falls away faster than you can
    const g = Math.max(h(S.x, S.z), this.chunks.floorAt(S.x, S.z, S.y));
    if (S.air) {
      S.vy -= G * dt; S.y += S.vy * dt;
      if (S.y <= g) {
        const fx = Math.sin(S.heading), fz = Math.cos(S.heading), sp2 = Math.hypot(S.vx, S.vz);
        const along = sp2 > 1 ? (S.vx * fx + S.vz * fz) / sp2 : 1;
        S.y = g; S.air = false;
        if (S.vy < -K.hard || (sp2 > 6 && along < 0.4)) this.fall(S, hud, S.vy < -K.hard ? 'Too high - you crash down' : 'You land sideways and go over');
        else { S.vx = fx * sp2 * Math.max(0, along); S.vz = fz * sp2 * Math.max(0, along); }   // you ski on the way you're pointing
        S.vy = 0;
      }
    } else {
      const follow = (g - S.y) / Math.max(dt, 1e-3);
      if (follow < S.vy - G * dt * 1.5 && sp > 7) { S.air = true; S.y += S.vy * dt; }   // the ground drops away: airborne
      else { S.vy = clamp(follow, -30, 30); S.y = g; }
    }
    // zombies in the way go down
    if (sp > 5) for (const z of zombies.list) {
      if (z.state === 'dead' || Math.abs(z.x - S.x) > 1.4 || Math.abs(z.z - S.z) > 1.4) continue;
      if (Math.hypot(z.x - S.x, z.z - S.z) < 1.3) { zombies.hit(z, 99, S.vx * 0.5, 2, S.vz * 0.5, true); S.vx *= 0.85; S.vz *= 0.85; }
    }
    // the clock: from leaving the summit to the bottom station
    const r = S.r, mph = sp * 2.237;
    if (S.t === null && Math.hypot(S.x - r.lift.B.x, S.z - r.lift.B.z) > K.top + 20 && Math.hypot(S.x - r.hotel.x, S.z - r.hotel.z) > K.top + 20 && S.y < r.top.y - 5) S.t = 0;
    if (S.t !== null) { S.t += dt; S.topSpeed = Math.max(S.topSpeed, mph); }
    if (S.t !== null && Math.hypot(S.x - r.lift.A.x, S.z - r.lift.A.z) < K.bottom) {
      const best = this.best.get(r.id), rec = !best || S.t < best;
      if (rec) this.best.set(r.id, S.t);
      const fmt = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
      hud.message(`${r.name}: down in ${fmt(S.t)}, top speed ${Math.round(S.topSpeed)} mph${rec ? ' - your best' : ` (best ${fmt(best)})`}. E for the lift`, 6);
      player.pos.set(S.x, S.y, S.z);
      this.stop();
      return;
    }
    player.pos.set(S.x, S.y, S.z);
    player.heading = S.heading;
    player.onGround = !S.air;
    player.vel.set(S.vx, S.vy, S.vz);
  }
  fall(S, hud, msg) {
    S.fallen = SKIING.fall; S.vy = 0; S.air = false;
    if (hud) hud.message(msg, 1.5);
  }
  // snow under you: above the snowline, or on a piste
  snowy(x, z, y) {
    if (y > SNOW[0] - 6) return true;
    return !!pisteNear(this.resorts(x, z), x, z, SKI.half + 3);
  }
  speed() { return this.st ? Math.hypot(this.st.vx, this.st.vz) : 0; }

  // Which run you're on and which way it goes: the nearest point of the run
  // you were on (it sticks, so a junction doesn't flip you onto another), or
  // the nearest run of all; the way on is SKIING.ahead metres down it
  guide() {
    const S = this.st;
    if (!S) return null;
    const near = (run) => {
      const P = run.path; let best = null;
      for (let k = 1; k < P.length; k++) {
        const ax = P[k - 1][0], az = P[k - 1][2], ex = P[k][0] - ax, ez = P[k][2] - az, L2 = ex * ex + ez * ez || 1;
        const t = clamp(((S.x - ax) * ex + (S.z - az) * ez) / L2, 0, 1), d = Math.hypot(S.x - ax - ex * t, S.z - az - ez * t);
        if (!best || d < best.d) best = { d, k };
      }
      return best;
    };
    let run = S.run, n = run && near(run);
    if (!n || n.d > SKI.half + 25) {
      run = null; n = null;
      for (const u of S.r.runs) { const m = near(u); if (!n || m.d < n.d) { n = m; run = u; } }
      S.run = run;
    }
    const P = run.path, on = n.d < SKI.half + 4;
    const k = on ? Math.min(P.length - 1, n.k + Math.round(SKIING.ahead / SKI.step)) : n.k;
    return { run, on, d: n.d, x: P[k][0], z: P[k][2], left: (P.length - 1 - n.k) * SKI.step };
  }

  // riding up: the chair carries you up the cable; at the top you step off on your skis
  ride(dt, keys, player, hud) {
    const L = this.lift, lift = L.r.lift, Lh = liftLen(lift);
    L.d += SKIING.liftSpeed * (keys.has('Space') ? SKIING.hurry : 1) * dt;
    const p = liftPoint(lift, Math.min(L.d, Lh), 2.5);
    player.pos.set(p[0], p[1] - 2.3, p[2]);
    player.heading = Math.atan2(lift.ux, lift.uz);
    player.vel.set(0, 0, 0); player.onGround = true;
    if (L.d >= Lh) {
      // off at the top, at the gate of the first run, facing down it
      const r = L.r, P = r.runs[0].path, x = P[0][0], z = P[0][2];
      this.lift = null;
      this.start(r, x, z, Math.atan2(P[4][0] - x, P[4][2] - z), null);
      player.pos.set(x, this.world.height(x, z), z);
      hud.message(`${r.name}, ${Math.round(r.top.y)} m. ${r.runs.map((u) => `${u.name} (${u.colour}, ${(u.len / 1000).toFixed(1)} km)`).join(' · ')}. E: skis off, for the hotel terrace`, 6);
    }
  }

  // the chase camera: behind you, looking down the way you're going
  camera(cam, dt, eye, look) {
    if (this.lift) {
      const lift = this.lift.r.lift, p = liftPoint(lift, Math.min(this.lift.d, liftLen(lift)), 2.5);
      eye.set(p[0] - lift.ux * 7 - lift.uz * 3, p[1] + 1.5, p[2] - lift.uz * 7 + lift.ux * 3);
      look.set(p[0] + lift.ux * 25, p[1] + 2, p[2] + lift.uz * 25);
    } else {
      const S = this.st, sp = Math.hypot(S.vx, S.vz);
      const want = sp > 1.5 ? Math.atan2(S.vx, S.vz) : S.heading;
      if (this.camA === undefined) this.camA = want;
      let d = want - this.camA; d = Math.atan2(Math.sin(d), Math.cos(d));
      this.camA += d * Math.min(1, dt * 3);
      const dx = Math.sin(this.camA), dz = Math.cos(this.camA);
      eye.set(S.x - dx * 7.5, S.y + 3.2, S.z - dz * 7.5);
      eye.y = Math.max(eye.y, this.world.height(eye.x, eye.z) + 1.5);
      look.set(S.x + dx * 6, S.y + 0.8, S.z + dz * 6);
    }
    if (!this._camOn) { cam.position.copy(eye); this._camOn = true; }
    cam.position.lerp(eye, 1 - Math.exp(-dt * 8));
    cam.lookAt(look);
  }
  resetCam() { this._camOn = false; this.camA = undefined; }

  // the chairs going round the lifts near you (and you on yours)
  draw(f, at, time) {
    const seg = (a, b2, c) => f.seg(a[0], a[1], a[2], b2[0], b2[1], b2[2], c);
    for (const r of this.resorts(at.x, at.z)) {
      const lift = r.lift, Lh = liftLen(lift), loop = Lh * 2, gap = SKIING.chairGap;
      // only the stretch of cable near you
      const ax = at.x - lift.A.x, az = at.z - lift.A.z, along = ax * lift.ux + az * lift.uz, across = Math.abs(-ax * lift.uz + az * lift.ux);
      if (across > 700 || along < -700 || along > Lh + 700) continue;
      const phase = (time * SKIING.liftSpeed) % gap;
      for (let s = phase; s < loop; s += gap) {
        const up = s < Lh, d = up ? s : loop - s;
        if (Math.abs(d - along) > 650) continue;
        const p = liftPoint(lift, d, up ? 2.5 : -2.5);
        chair(seg, p, lift.ux, lift.uz);
      }
      if (this.lift && this.lift.r === r) chair(seg, liftPoint(lift, Math.min(this.lift.d, Lh), 2.5), lift.ux, lift.uz);
    }
    // the way on: three chevrons on the snow ahead of you, pointing down your run (or back to it)
    const g = this.on && this.st.fallen <= 0 ? this.guide() : null;
    this.guideNow = g;
    if (g) {
      const S = this.st, dx = g.x - S.x, dz = g.z - S.z, d = Math.hypot(dx, dz) || 1, ux = dx / d, uz = dz / d, px = -uz, pz = ux;
      const col = g.on ? RUN_COLS[g.run.colour] : [1, 0.85, 0.2], pulse = (time * 2) % 1;
      // TRAP: lifted well clear of the snow - the terrain mesh is a 5 m grid, and on a steep, curved
      // slope it bulges up to half a metre over world.height: chevrons at +0.25 m were buried in it
      for (let i = 0; i < 3; i++) {
        const fw = 16 + i * 6 + pulse * 6, cx = S.x + ux * fw, cz = S.z + uz * fw, h = (x, z) => this.world.height(x, z) + 0.9;
        for (const w of [1.6, 1.35]) {
          const tip = [cx + ux * w * 0.8, h(cx + ux * w * 0.8, cz + uz * w * 0.8), cz + uz * w * 0.8];
          for (const s of [-1, 1]) { const ex = cx + px * s * w - ux * w * 0.4, ez = cz + pz * s * w - uz * w * 0.4; seg([ex, h(ex, ez), ez], tip, col); }
        }
      }
    }
  }
}

// a chairlift chair: the hanger off the cable, the seat, the back, the bar
function chair(seg, p, ux, uz) {
  const px = -uz, pz = ux, y = p[1] - 2.2;
  const Q = (u, v, h) => [p[0] + ux * u + px * v, y + h, p[2] + uz * u + pz * v];
  seg(p, [p[0], y + 1.2, p[2]], STEEL);
  seg([p[0], y + 1.2, p[2]], Q(-0.25, 0, 0.9), STEEL);
  for (const v of [-0.6, 0.6]) seg(Q(-0.25, v, 0.9), Q(-0.25, v, 0), CHAIR);
  seg(Q(-0.25, -0.6, 0), Q(-0.25, 0.6, 0), CHAIR); seg(Q(0.35, -0.6, 0), Q(0.35, 0.6, 0), CHAIR);
  seg(Q(-0.25, -0.6, 0), Q(0.35, -0.6, 0), CHAIR); seg(Q(-0.25, 0.6, 0), Q(0.35, 0.6, 0), CHAIR);
  seg(Q(-0.25, -0.6, 0.9), Q(-0.25, 0.6, 0.9), CHAIR);
  seg(Q(0.35, -0.6, 0.9), Q(0.35, 0.6, 0.9), STEEL); seg(Q(0.35, -0.6, 0.9), Q(-0.2, -0.6, 1.3), STEEL);
}

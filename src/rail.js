// High-speed railways between cities, on viaducts beside the highways.
//
// Rules:
//  - A line joins each city to the next city along the same highway, up to
//    8 junctions (6.4 km) away. It passes over the towns and villages between.
//  - The track follows the highway, because the highway has already solved
//    the terrain: graded through hills, bridged over rivers. It runs on a
//    viaduct 14 m to one side (the west side of a north-south highway, the
//    north side of an east-west one), 8 m up so side streets pass under it.
//    Beside the road, not over it: the high cameras still see your car, the
//    sky stays open, and the train races along next to you.
//  - A railway keeps its strip clear: town blocks beside the line are set
//    back (railClearance), so nothing is built under or through it.
//  - Its height: never under 8 m clearance, high points ramped on 4%,
//    averaged over 120 m, level through stations - so stations at
//    different heights are no problem: the line just climbs or falls gently.
//  - Pillars only at block midpoints (multiples of 50 m plus 25), never
//    where a side street crosses.
//  - A station at each end, 200 m out from the city's junction (so not in
//    the junction). Named after the city and the side: "Dunbridge North".
//    You get up to the road-side platform by the steps at its town end
//    (25 cm risers: low enough to walk up like any slope) or the lift (E at
//    its street door); you wait on the platform and board when the train's
//    in (E). Getting off puts you on the platform at the other end.
//  - One train per line shuttles back and forth to a timetable: up to 70 m/s
//    (about 157 mph), smooth acceleration and braking, 20 s at each end. Its
//    position is worked out from the clock, so it's always where it should
//    be, even when nobody was watching.
//  - You board on foot from the lift door when the train is in; your vehicle
//    stays where you left it.
//
// The track is chunk geometry (like the roads); trains go into the FX
// buffers: lines, and black faces so they're solid (one draw call for all of
// them). South is +z and east +x.
import { rgb } from './geo.js';
import { CHUNK, HIGHWAY, HIGHWAY_HALF } from './world.js';
import { rand2 } from './noise.js';

export const RAIL = {
  reach: 8,          // junctions to look along for the next city
  out: 200,          // station centre, metres out from the city junction
  lift: 8,           // deck height above the road
  side: -14,         // track centre, metres across from the highway's centre line (- = west / north)
  clear: 21,         // how far from the centre line town blocks keep back, on the railway's side
  smooth: 60,        // averaging half-window for the deck height
  grade: 0.04,       // steepest the deck climbs to clear a high point
  vmax: 70, accel: 1.3, dwell: 20,
  cars: 4, carLen: 25, gap: 1,
};
const C = {
  deck: rgb(0xc8ccdc), rail: rgb(0x9a9ab0), sleeper: rgb(0x6a6a80), pillar: rgb(0xb0b4c8), wire: rgb(0x8a8aa0),
  platform: rgb(0xe8ecff), edge: rgb(0xffcc00), canopy: rgb(0x3d8bff), lift: rgb(0x5ce1ff), sign: rgb(0x3d8bff),
  body: rgb(0xf0f4ff), stripe: rgb(0x3d8bff), glass: rgb(0x5ce1ff), nose: rgb(0xff3b3b),
};
const DIRS = { v: ['South', 'North'], h: ['East', 'West'] };

// ---------------------------------------------------------------- the network
function cache(world) { return world.rail || (world.rail = { lines: new Map() }); }
const isCity = (world, i, j) => { const s = world.settlementAt(i, j); return s && s.kind === 'city' ? s : null; };

// The line (if any) along highway `c` (a column of x = c*HIGHWAY when
// vertical, a row of z = c*HIGHWAY otherwise) covering the stretch between
// junctions k and k+1.
export function railLine(world, vertical, c, k) {
  const R = cache(world), key = (vertical ? 'v' : 'h') + c + ',' + k;
  if (R.lines.has(key)) return R.lines.get(key);
  const at = (n) => (vertical ? isCity(world, c, n) : isCity(world, n, c));
  let line = null;
  // the nearest city at or before k, then the next one after it
  for (let a = k; a > k - RAIL.reach; a--) {
    const A = at(a);
    if (!A) continue;
    for (let b = a + 1; b <= a + RAIL.reach; b++) {
      const B = at(b);
      if (!B) continue;
      if (b > k) line = makeLine(world, vertical, c, a, b, A, B);
      break;
    }
    break;
  }
  R.lines.set(key, line);
  return line;
}

function makeLine(world, vertical, c, a, b, A, B) {
  const id = (vertical ? 'v' : 'h') + c + ':' + a;
  const R = cache(world);
  if (R.lines.has(id)) return R.lines.get(id);
  // Rule: a railway never crosses the sea (an inlet between two cities on
  // the same highway means no line)
  for (let s = a * HIGHWAY + RAIL.out - 100; s <= b * HIGHWAY - RAIL.out + 100; s += 100) {
    const [x, z] = vertical ? [c * HIGHWAY + RAIL.side, s] : [s, c * HIGHWAY + RAIL.side];
    if (world.coast(x, z) < 60 || world.roadEnds(x, z, 60, 0.03)) { R.lines.set(id, null); return null; }   // nor through a mountain range
  }
  const d = DIRS[vertical ? 'v' : 'h'];
  const line = {
    id, vertical, c, a, b,
    s0: a * HIGHWAY + RAIL.out, s1: b * HIGHWAY - RAIL.out,
    names: [`${A.name} ${d[0]}`, `${B.name} ${d[1]}`],
    phase: rand2(c, a, world.seed, 81) * 500,
  };
  R.lines.set(id, line);
  return line;
}

// every line within `range` of (x, z)
export function linesNear(world, x, z, range) {
  const out = new Set();
  const i0 = Math.floor((x - range) / HIGHWAY), i1 = Math.ceil((x + range) / HIGHWAY);
  const j0 = Math.floor((z - range) / HIGHWAY), j1 = Math.ceil((z + range) / HIGHWAY);
  for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
    const v = railLine(world, true, i, j), h = railLine(world, false, j, i);
    if (v) out.add(v);
    if (h) out.add(h);
  }
  return [...out];
}

// a point along a line's highway: s = metres along, u = metres across from
// the road's centre line (+ = east/south side)
export function railPos(line, s, u = 0) {
  const c = line.c * HIGHWAY;
  return line.vertical ? [c + u, s] : [s, c + u];
}
// ...and from the track's centre line
export const trackPos = (line, s, u = 0) => railPos(line, s, RAIL.side + u);

// Deck height at s. Rules: never less than 8 m above the road anywhere; a
// high point (a bridge, a crest, a city's plateau) pulls the deck up on a 4%
// slope either side, so the line ramps up well before it instead of
// stepping over it; and the whole thing is averaged over 120 m so the line
// flows over small humps instead of following each one.
// Worked out once per line (the road every 5 m from end to end, a forward
// and a backward pass for the slope limit, running sums for the average),
// then it's just a lookup. Stations are held level (see below).
// TRAP: doing this per point with a window broke at the window's edge: a
// high point entering it jumped the deck up in one step (a 51% "slope").
function profile(world, line) {
  if (line.prof) return line.prof;
  const from = line.s0 - 400, n = Math.ceil((line.s1 + 400 - from) / 5) + 1;
  const road = new Float32Array(n), env = new Float32Array(n), ys = new Float32Array(n);
  // the higher of the road and the ground right under the track
  for (let i = 0; i < n; i++) { const [x, z] = railPos(line, from + i * 5), [tx, tz] = trackPos(line, from + i * 5); road[i] = Math.max(world.height(x, z), world.height(tx, tz)); }
  const drop = RAIL.grade * 5;
  for (let i = 0; i < n; i++) env[i] = Math.max(road[i], i ? env[i - 1] - drop : -Infinity);
  for (let i = n - 2; i >= 0; i--) env[i] = Math.max(env[i], env[i + 1] - drop);
  const w = RAIL.smooth / 5, sum = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) sum[i + 1] = sum[i] + env[i];
  for (let i = 0; i < n; i++) {
    const lo = Math.max(0, i - w), hi = Math.min(n - 1, i + w);
    ys[i] = Math.max((sum[hi + 1] - sum[lo]) / (hi - lo + 1), env[i]) + RAIL.lift;   // env >= road, and 4%-limited
  }
  // Stations are level, as real ones are: flat along the platforms at the
  // height that keeps the clearance everywhere on them, and the 4% limit
  // again to ramp the line in and out (only ever raising it, never lowering)
  for (const sc of [line.s0, line.s1]) {
    const a = Math.max(0, Math.floor((sc - 75 - from) / 5)), b = Math.min(n - 1, Math.ceil((sc + 75 - from) / 5));
    let level = -Infinity;
    for (let i = a; i <= b; i++) level = Math.max(level, ys[i]);
    for (let i = a; i <= b; i++) ys[i] = level;
  }
  for (let i = 1; i < n; i++) ys[i] = Math.max(ys[i], ys[i - 1] - drop);
  for (let i = n - 2; i >= 0; i--) ys[i] = Math.max(ys[i], ys[i + 1] - drop);
  return (line.prof = { from, ys, n });
}

export function railY(world, line, s) {
  const p = profile(world, line);
  const f = Math.min(p.n - 1.001, Math.max(0, (s - p.from) / 5)), i = Math.floor(f), t = f - i;
  return p.ys[i] * (1 - t) + p.ys[i + 1] * t;
}

// the bottom of a station's lift, where you board: on the pavement beside
// the tower, at the platform's middle
export function stationDoor(line, end) {
  const s = end ? line.s1 : line.s0;
  return railPos(line, s, -(HIGHWAY_HALF + 2.6));
}

// How far a town block must keep back from the highway because a railway
// runs on that side of it: { e, s } for the block's east and south edges
// (the track is on the west side of a north-south highway and the north side
// of an east-west one, so it's the blocks to the west / north that give way).
export function railClearance(world, X0, Z0, X1, Z1) {
  const md = (v) => ((v % HIGHWAY) + HIGHWAY) % HIGHWAY, out = { e: 0, s: 0 };
  const covers = (L, s) => L && s > L.s0 - 90 && s < L.s1 + 90;
  if (md(X1) === 0 && covers(railLine(world, true, X1 / HIGHWAY, Math.floor((Z0 + Z1) / 2 / HIGHWAY)), (Z0 + Z1) / 2)) out.e = RAIL.clear;
  if (md(Z1) === 0 && covers(railLine(world, false, Z1 / HIGHWAY, Math.floor((X0 + X1) / 2 / HIGHWAY)), (X0 + X1) / 2)) out.s = RAIL.clear;
  return out;
}

// ---------------------------------------------------------------- track geometry
// Called for the chunk the railway stands in: the one just west of a
// north-south highway (its east edge is the road's centre line), or just
// north of an east-west one.
// TRAP: collision lookups only search chunks within ~8 m, so the track's
// pillars, platforms, steps and lift must be registered by the chunk they
// stand in. Built from the highway's own chunk (as it first was, when the
// track ran over the road) they were 14 m away in the wrong chunk - and
// solid to nothing.
export function buildRail(world, b, out, x0, z0) {
  const md = (v) => ((v % HIGHWAY) + HIGHWAY) % HIGHWAY;
  if (md(x0 + CHUNK) === 0) trackChunk(world, b, out, railLine(world, true, (x0 + CHUNK) / HIGHWAY, Math.floor(z0 / HIGHWAY)), z0);
  if (md(z0 + CHUNK) === 0) trackChunk(world, b, out, railLine(world, false, (z0 + CHUNK) / HIGHWAY, Math.floor(x0 / HIGHWAY)), x0);
}

function trackChunk(world, b, out, line, v0) {
  if (!line) return;
  const lo = Math.max(v0, line.s0 - 70), hi = Math.min(v0 + 100, line.s1 + 70);
  if (lo >= hi) return;
  const P = (s, u, h) => { const [x, z] = trackPos(line, s, u); return [x, railY(world, line, s) + h, z]; };
  const W = 2.6;
  for (let s = lo; s < hi - 0.01; s += 5) {
    const e = Math.min(hi, s + 5);
    // the deck: solid top and sides, edges top and bottom
    const tl = P(s, -W, 0), tr = P(s, W, 0), tl2 = P(e, -W, 0), tr2 = P(e, W, 0);
    const bl = P(s, -W, -1), br = P(s, W, -1), bl2 = P(e, -W, -1), br2 = P(e, W, -1);
    b.quad(tl, tr, tr2, tl2); b.quad(bl, tl, tl2, bl2); b.quad(tr, br, br2, tr2); b.quad(bl, br, br2, bl2);
    b.line(tl, tl2, C.deck); b.line(tr, tr2, C.deck); b.line(bl, bl2, C.deck); b.line(br, br2, C.deck);
    // rails and sleepers
    for (const u of [-0.75, 0.75]) b.line(P(s, u, 0.25), P(e, u, 0.25), C.rail);
    for (let q = s; q < e; q += 2.5) b.line(P(q, -1.2, 0.1), P(q, 1.2, 0.1), C.sleeper);
    // the overhead wire, and a mast every 50 m
    b.line(P(s, 0, 5.4), P(e, 0, 5.4), C.wire);
    if (Math.abs(((s % 50) + 50) % 50) < 0.01) {
      b.line(P(s, W - 0.3, 0), P(s, W - 0.3, 6.2), C.wire);
      b.line(P(s, W - 0.3, 5.9), P(s, -0.2, 5.6), C.wire);
    }
  }
  // pillars at block midpoints, on the verge under the track
  for (let s = Math.ceil((lo - 25) / 50) * 50 + 25; s < hi; s += 50) {
    if (s < lo) continue;
    const [x, z] = trackPos(line, s), g = world.height(x, z) - 0.5, top = railY(world, line, s) - 1;
    if (top - g < 1.5) continue;
    b.box(x - 0.7, g, z - 0.7, x + 0.7, top, z + 0.7, C.pillar);
    out.colliders.push({ x0: x - 0.7, z0: z - 0.7, x1: x + 0.7, z1: z + 0.7, top });
  }
  // buffer stops at the ends
  for (const s of [line.s0 - 68, line.s1 + 68]) if (s >= lo && s < hi) {
    const a = P(s, -1.2, 0), c = P(s, 1.2, 1.2);
    b.box(Math.min(a[0], c[0]), a[1], Math.min(a[2], c[2]), Math.max(a[0], c[0]) + 0.01, c[1], Math.max(a[2], c[2]) + 0.01, C.nose);
  }
  // station floors and steps, in whichever chunks they stand in
  for (const end of [0, 1]) {
    const sc = end ? line.s1 : line.s0;
    if (sc + 66 + 30 > v0 && sc - 66 - 30 < v0 + 100) stationFloors(world, b, out, line, end, v0);
  }
  // stations
  for (const end of [0, 1]) {
    const sc = end ? line.s1 : line.s0;
    if (sc < lo - 70 || sc >= hi + 70 || sc < v0 || sc >= v0 + 100) continue;   // drawn whole by the chunk holding its middle
    station(world, b, out, line, end, sc, P);
  }
}

function station(world, b, out, line, end, sc, P) {
  const half = 66;
  // platforms either side of the track, at the train's floor
  for (const sd of [-1, 1]) {
    const a = P(sc - half, sd * 2.7, -1), c = P(sc + half, sd * 5.6, 1.0);
    const box = [Math.min(a[0], c[0]), Math.min(a[2], c[2]), Math.max(a[0], c[0]), Math.max(a[2], c[2])];
    const y0 = Math.min(a[1], c[1]), y1 = Math.max(P(sc - half, 0, 1)[1], P(sc + half, 0, 1)[1]);
    b.box(box[0], y0, box[1], box[2], y1, box[3], C.platform);
    b.line(P(sc - half, sd * 3.0, 1.02), P(sc + half, sd * 3.0, 1.02), C.edge);         // mind the gap
    // canopy on columns
    for (let s = sc - half + 6; s <= sc + half - 6; s += 12) b.line(P(s, sd * 5.2, 1), P(s, sd * 5.2, 5.2), C.canopy);
  }
  // the road-side platform is a floor you stand on (its far twin is just
  // scenery); its floor and the steps are registered piece by piece by the
  // chunks they stand in (stationFloors)
  const top = P(sc, 0, 1)[1];
  const pa = railPos(line, sc - half, -(HIGHWAY_HALF + 5.3)), pb = railPos(line, sc + half, -(HIGHWAY_HALF + 2.4));
  const plat = { x0: Math.min(pa[0], pb[0]), z0: Math.min(pa[1], pb[1]), x1: Math.max(pa[0], pb[0]), z1: Math.max(pa[1], pb[1]) };
  const ca = P(sc - half + 4, -5.8, 5.2), cc = P(sc + half - 4, 5.8, 5.6);
  b.box(Math.min(ca[0], cc[0]), ca[1], Math.min(ca[2], cc[2]), Math.max(ca[0], cc[0]), cc[1], Math.max(ca[2], cc[2]), C.canopy);
  // the station sign hanging under the canopy, both ends
  for (const ds of [-half + 10, half - 10]) {
    const s1 = P(sc + ds - 3, -0.4, 4.0), s2 = P(sc + ds + 3, 0.4, 4.8);
    b.box(Math.min(s1[0], s2[0]), s1[1], Math.min(s1[2], s2[2]), Math.max(s1[0], s2[0]), s2[1], Math.max(s1[2], s2[2]), C.sign);
  }
  // the lift tower, straight down from the platform's road-side edge to the pavement
  const u0 = -(HIGHWAY_HALF + 3.4), u1 = -(HIGHWAY_HALF + 6.0);
  const [ax, az] = railPos(line, sc - 1.6, u0), [bx, bz] = railPos(line, sc + 1.6, u1);
  const g = world.height((ax + bx) / 2, (az + bz) / 2) - 0.5;
  const r = { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) };
  b.box(r.x0, g, r.z0, r.x1, top, r.z1, C.lift);
  for (let y = g + 3; y < top; y += 3) b.rect(r.x0, y, r.z0, r.x1, r.z1, C.lift);
  out.colliders.push({ ...r, top });
  // the door at the bottom, facing along the pavement
  const [dx, dz] = stationDoor(line, end);
  b.line([dx, g + 0.5, dz], [dx, g + 2.8, dz], C.edge);
  const lift = railPos(line, sc + 3, -(HIGHWAY_HALF + 3.9));
  out.platforms.push({ id: line.id + ':' + end, line, end, name: line.names[end], dest: line.names[1 - end], x: dx, z: dz, top, plat, lift });
}

// Steps from the pavement up to the platform, at its town end (towards the
// city's junction), in line with it, with handrails both sides. Rules: 35 cm
// treads, and risers of 25 cm where there's room, steeper (up to 45 cm) for a
// tall station - side streets cross the highway at multiples of 50 m, so the
// steps get 74 treads (26 m) before the next one. Any rise up to 0.6 m is
// walked like a slope (player.js), and the lift serves anything taller.
// TRAP: colliders are only found in chunks within ~8 m of where you are, so
// a 132 m platform and steps 66-92 m from the station's middle must be
// registered by the chunk each piece stands in - not all by the station's
// chunk - or you walk straight through them.
function stationFloors(world, b, out, line, end, v0) {
  const sc = end ? line.s1 : line.s0, half = 66, top = railY(world, line, sc) + 1;
  const lo = Math.max(v0, sc - half), hi = Math.min(v0 + 100, sc + half);
  if (lo < hi) {
    const pa = railPos(line, lo, -(HIGHWAY_HALF + 5.3)), pb = railPos(line, hi, -(HIGHWAY_HALF + 2.4));
    out.colliders.push({ x0: Math.min(pa[0], pb[0]), z0: Math.min(pa[1], pb[1]), x1: Math.max(pa[0], pb[0]), z1: Math.max(pa[1], pb[1]), top, bottom: top - 2, floor: true, stair: true });   // the steps' top landing
  }
  steps(world, b, out, line, end, sc, half, top, v0);
}

function steps(world, b, out, line, end, sc, half, top, v0) {
  // how high the steps climb: measured where a full flight would land (74
  // treads out), plus a little, so the bottom step meets the pavement
  const [fx, fz] = railPos(line, sc + (end ? 1 : -1) * (half + 74 * 0.35), -(HIGHWAY_HALF + 3.8));
  const H = top - world.height(fx, fz) + 0.5;
  const dir = end ? 1 : -1, rise = Math.min(0.45, Math.max(0.25, H / 74)), tread = 0.35, u0 = -(HIGHWAY_HALF + 5.0), u1 = -(HIGHWAY_HALF + 2.6);
  const R = (s, u, y) => { const [x, z] = railPos(line, s, u); return [x, y, z]; };
  const edge = [[], []];
  for (let i = 1; i <= 74; i++) {
    const sa = sc + dir * (half + (i - 1) * tread), sb = sa + dir * tread, y = top - i * rise;
    const [mx, mz] = railPos(line, (sa + sb) / 2, (u0 + u1) / 2);
    const g = world.height(mx, mz);
    if (y <= g + 0.05) break;
    if ((sa + sb) / 2 < v0 || (sa + sb) / 2 >= v0 + 100) continue;          // another chunk's step
    const a = R(sa, u0, y), c = R(sa, u1, y), a2 = R(sb, u0, y), c2 = R(sb, u1, y);
    b.quad(a, c, c2, a2);                                                    // the tread
    b.quad(R(sa, u0, y + rise), R(sa, u1, y + rise), c, a);                  // the riser
    b.line(a, c, C.platform);
    edge[0].push(a, a2); edge[1].push(c, c2);
    const x0 = Math.min(a[0], c2[0]), z0 = Math.min(a[2], c2[2]), x1 = Math.max(a[0], c2[0]), z1 = Math.max(a[2], c2[2]);
    out.colliders.push({ x0, z0, x1, z1, top: y, floor: true, stair: true });
  }
  // stringers and handrails along both sides (each chunk draws its own steps' share)
  for (const e of edge) for (let k = 0; k + 1 < e.length; k++) {
    if (k % 2 === 1 && Math.hypot(e[k][0] - e[k + 1][0], e[k][2] - e[k + 1][2]) > 0.5) continue;   // the gap at a chunk edge
    b.line(e[k], e[k + 1], C.platform);
    b.line([e[k][0], e[k][1] + 1, e[k][2]], [e[k + 1][0], e[k + 1][1] + 1, e[k + 1][2]], C.edge);
  }
}

// ---------------------------------------------------------------- trains
// Time along a run of length L: accelerate, cruise (if there's room), brake.
function run(L) {
  const a = RAIL.accel, v = RAIL.vmax, da = (v * v) / (2 * a);
  if (L >= 2 * da) { const ta = v / a; return { T: 2 * ta + (L - 2 * da) / v, at: (t) => (t < ta ? 0.5 * a * t * t : t < 2 * ta + (L - 2 * da) / v - ta ? da + v * (t - ta) : L - 0.5 * a * (2 * ta + (L - 2 * da) / v - t) ** 2) }; }
  const vp = Math.sqrt(a * L), T = (2 * vp) / a;
  return { T, at: (t) => (t < T / 2 ? 0.5 * a * t * t : L - 0.5 * a * (T - t) ** 2) };
}

// Where a line's train is at `time`: s (metres along), dir of travel, and if
// it's standing at a station, which end and how long until it leaves.
export function trainAt(line, time) {
  const L = line.s1 - line.s0, r = line.run || (line.run = run(L)), D = RAIL.dwell;
  const cyc = 2 * (D + r.T);
  const t = (((time + line.phase) % cyc) + cyc) % cyc;
  if (t < D) return { s: line.s0, dir: 1, end: 0, leaves: D - t, speed: 0 };
  if (t < D + r.T) { const q = t - D; return { s: line.s0 + r.at(q), dir: 1, end: null, arrives: r.T - q, speed: (r.at(q + 0.1) - r.at(q)) * 10 }; }
  if (t < 2 * D + r.T) return { s: line.s1, dir: -1, end: 1, leaves: 2 * D + r.T - t, speed: 0 };
  const q = t - 2 * D - r.T;
  return { s: line.s1 - r.at(q), dir: -1, end: null, arrives: r.T - q, speed: (r.at(q + 0.1) - r.at(q)) * 10 };
}

// How long until the train is next standing at this end (0 if it's there now)
export function nextAt(line, end, time) {
  for (let dt = 0; dt < 2000; dt += 1) {
    const st = trainAt(line, time + dt);
    if (st.end === end) return dt;
  }
  return Infinity;
}

// A train: two power cars with long sloping noses and two carriages, white
// with a blue stripe, drawn as lines along the track's own height, with
// black faces under them so it's solid (fx.quad / fx.tri)
export function drawTrain(fx, world, line, st) {
  const n = RAIL.cars, len = RAIL.carLen, step = len + RAIL.gap;
  const P = (s, u, h) => { const [x, z] = trackPos(line, s, u); return [x, railY(world, line, s) + 0.35 + h, z]; };
  const seg = (a, b, c) => fx.seg(a[0], a[1], a[2], b[0], b[1], b[2], c);
  // body cross-section (u across, h up)
  const prof = [[-1.45, 0.3], [1.45, 0.3], [1.5, 2.5], [1.15, 3.5], [-1.15, 3.5], [-1.5, 2.5]];
  for (let k = 0; k < n; k++) {
    const mid = st.s + st.dir * ((n - 1) / 2 - k) * step;       // k = 0 leads
    const a = mid - len / 2, b = mid + len / 2;
    const front = st.dir > 0 ? b : a, back = st.dir > 0 ? a : b;
    const nosed = k === 0 || k === n - 1;
    const noseEnd = k === 0 ? front : back, flatEnd = k === 0 ? back : front;
    const ring = (s, sc = 1, lift = 0) => prof.map(([u, h]) => P(s, u * sc, h * sc + lift));
    const R0 = ring(flatEnd);
    let R1;
    if (nosed) {
      // the nose: full body until 7 m from the end, then tapering to a point low down
      const into = Math.sign(flatEnd - noseEnd), sN = noseEnd + into * 7;
      R1 = ring(sN);
      const tip = P(noseEnd, 0, 1.1), mid2 = ring(noseEnd + into * 3, 0.55, 0.4);
      for (let i = 0; i < 6; i++) {
        const j = (i + 1) % 6;
        seg(R1[i], mid2[i], C.body); seg(mid2[i], tip, C.body); seg(mid2[i], mid2[j], C.body);
        fx.quad(R1[i], R1[j], mid2[j], mid2[i]); fx.tri(mid2[i], mid2[j], tip);
      }
      seg(P(sN, -1.1, 3.0), P(noseEnd + into * 3.2, -0.5, 1.9), C.glass);          // windscreen
      seg(P(sN, 1.1, 3.0), P(noseEnd + into * 3.2, 0.5, 1.9), C.glass);
      seg(P(noseEnd + into * 3.2, -0.5, 1.9), P(noseEnd + into * 3.2, 0.5, 1.9), C.glass);
      seg(P(noseEnd + into * 0.6, -0.5, 1.0), P(noseEnd + into * 0.6, 0.5, 1.0), k === 0 ? C.glass : C.nose);   // headlights / tail lights
    } else R1 = ring(noseEnd);
    for (let i = 0; i < 6; i++) {
      const j = (i + 1) % 6;
      seg(R0[i], R0[j], C.body); seg(R1[i], R1[j], C.body); seg(R0[i], R1[i], C.body);
      fx.quad(R0[i], R0[j], R1[j], R1[i]);                                         // the body's sides, solid
    }
    // and its ends (a hexagon as four triangles)
    for (const R of nosed ? [R0] : [R0, R1]) { fx.tri(R[0], R[1], R[2]); fx.tri(R[0], R[2], R[3]); fx.tri(R[0], R[3], R[4]); fx.tri(R[0], R[4], R[5]); }
    const sA = flatEnd, sB = nosed ? flatEnd + Math.sign(noseEnd - flatEnd) * (len - 7) : noseEnd;
    for (const sd of [-1, 1]) {
      seg(P(sA, sd * 1.47, 1.2), P(sB, sd * 1.47, 1.2), C.stripe);                  // the stripe
      seg(P(sA, sd * 1.5, 2.25), P(sB, sd * 1.5, 2.25), C.glass);                   // window line
    }
    if (k === 0) {                                                                   // pantograph
      const s = flatEnd + Math.sign(noseEnd - flatEnd) * 6;
      seg(P(s, 0, 3.5), P(s + 1, 0, 4.6), C.rail); seg(P(s + 1, 0, 4.6), P(s, 0, 5.05), C.rail);
    }
  }
}

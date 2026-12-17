// Ski resorts: where they are, pure (only noise.js, so world.js can use it
// to level the hotel's plateau - like golfcourse.js).
//
// Rules:
//  - a resort belongs to a town or city in the foothills of a mountain range
//    (RANGE envelope at the town between SKI.foothill), and only one in any
//    SKI.apart cells round it (a city first, then the luck of the draw): a
//    handful per range, on their own mountains
//  - the summit: the highest point 2.5-5.5 km from the town, up towards the
//    range's axis, that's gentle enough to build on (it's levelled anyway)
//  - the bottom station is where the snow starts on the way up (or just
//    past the town's edge, if the snow is further: the runs bring their own)
//  - one chairlift, straight from the bottom station to the summit. Towers
//    every 100 m or so, raised wherever a ridge would come too close to the
//    cable (SKI.clear)
//  - the hotel stands at the summit facing the town, its terrace hanging
//    out over the slope towards it: the view is down the valley to the
//    town's lights
//  - 3-4 runs from the summit to the bottom station, each following the fall
//    line with a pull towards the bottom and its own swing out to one side;
//    coloured by how steep they are (blue, red, black) and named
//  - the summit and the bottom station each stand on a levelled pad
//    (padAt), easing into the mountain over SKI.ease
//  - everything comes from (seed, town): nothing is stored
import { rand2, lerp, clamp, smoothstep, mulberry32, hash32 } from './noise.js';

const HIGHWAY = 800;          // TRAP: world.js's HIGHWAY (this file can't import world.js: world.js imports it)
export const SKI = {
  foothill: [0.025, 0.14],    // the town's range envelope: in the foothills, not out on the plain
  apart: 4,                   // no other resort town within this many highway cells (3.2 km)
  reach: [2200, 4400],        // the summit this far from the town
  climb: 330,                 // and at least this much higher than the bottom station
  snow: 105,                  // the bottom station where the ground reaches this (SNOW, plus a bit)
  tower: 100, towerH: 11, clear: 7,   // lift towers: spacing, height, cable clearance (m)
  pad: { top: [34, 44], base: [26, 20] }, ease: 40,   // levelled pads (half sizes along/across the view), eased
  padBack: 20,                // the summit pad's middle this far behind the hotel's: it ends at the hotel's front, so the terrace hangs out over the slope
  runs: [3, 4], step: 12, half: 14,   // runs per resort; path step; piste half width (m)
  hotel: { L: 46, D: 15, floors: 4, storey: 3.3, terrace: 13 },
};
const RUN_NAMES = ['Edelweiss', 'Chamois', 'Eagle', 'Avalanche', 'Glacier', 'Summit', 'Gully', 'Wolf', 'Ibex', 'Marmot', 'Couloir', 'Panorama'];
export const RUN_COLS = { blue: [0.25, 0.55, 1], red: [1, 0.2, 0.2], black: [0.75, 0.75, 0.8] };

const cache = new WeakMap();
const C = (world) => { let c = cache.get(world); if (!c) cache.set(world, c = { resorts: new Map(), idx: new Map() }); return c; };

// The resort above settlement s (or null)
export function resortFor(world, s) {
  if (!s || s.kind === 'village') return null;
  const R = C(world), key = s.i + ',' + s.j;
  if (R.resorts.has(key)) return R.resorts.get(key);
  R.resorts.set(key, null);
  const r = plan(world, s);
  R.resorts.set(key, r);
  return r;
}

function plan(world, s) {
  const E0 = world.rangeEnv(s.x, s.z);
  if (E0 < SKI.foothill[0] || E0 > SKI.foothill[1]) return null;
  // the one resort town round here: cities first, then the luck of the draw
  const pri = (t) => rand2(t.i, t.j, world.seed, 91) + (t.kind === 'city' ? 1 : 0);
  const mine = pri(s);
  for (let a = s.i - SKI.apart; a <= s.i + SKI.apart; a++) for (let b = s.j - SKI.apart; b <= s.j + SKI.apart; b++) {
    const t = world.settlementAt(a, b);
    if (!t || t === s || t.kind === 'village') continue;
    const e = world.rangeEnv(t.x, t.z);
    if (e >= SKI.foothill[0] && e <= SKI.foothill[1] && pri(t) > mine) return null;
  }
  // up the range: the way its envelope rises
  const g = 300, ex = world.rangeEnv(s.x + g, s.z) - world.rangeEnv(s.x - g, s.z), ez = world.rangeEnv(s.x, s.z + g) - world.rangeEnv(s.x, s.z - g);
  const gl = Math.hypot(ex, ez);
  if (gl < 1e-6) return null;
  const ux = ex / gl, uz = ez / gl, a0 = Math.atan2(uz, ux);
  const h = (x, z) => world.baseHeight(x, z);
  // the summit: the highest gentle spot in a fan up the mountain
  let top = null;
  for (let d = SKI.reach[0]; d <= SKI.reach[1]; d += 250) for (let k = -5; k <= 5; k++) {
    const a = a0 + k * 0.12, x = s.x + Math.cos(a) * d, z = s.z + Math.sin(a) * d, y = h(x, z);
    if (world.rangeEnv(x, z) < 0.3) continue;
    const sl = Math.hypot(h(x + 20, z) - h(x - 20, z), h(x, z + 20) - h(x, z - 20)) / 40;
    if (sl > 0.45) continue;
    if (!top || y > top.y) top = { x, z, y };
  }
  if (!top) return null;
  // the bottom station: on the way up, where the snow starts (past the town's edge)
  const dx = top.x - s.x, dz = top.z - s.z, L = Math.hypot(dx, dz), vx = dx / L, vz = dz / L;
  let tb = Math.min(L * 0.55, s.radius + 300);
  for (let t = s.radius + 300; t < L * 0.55; t += 25) { tb = t; if (h(s.x + vx * t, s.z + vz * t) >= SKI.snow) break; }
  const base = { x: s.x + vx * tb, z: s.z + vz * tb };
  base.y = h(base.x, base.z);
  if (top.y - base.y < SKI.climb) return null;
  // the view: from the summit back down to the town - squared to the grid
  // (TRAP: colliders are axis-aligned boxes, so the hotel is too; it still
  // faces within 45 degrees of the town)
  const view = Math.abs(vx) > Math.abs(vz) ? { x: -Math.sign(vx), z: 0 } : { x: 0, z: -Math.sign(vz) };
  const rnd = mulberry32(hash32(s.i, s.j, world.seed * 7 + 91));
  const resort = {
    id: `ski${s.i},${s.j}`, name: `${s.name} Ski Resort`, town: s.name, i: s.i, j: s.j, top, base, view,
    pads: [], lift: null, runs: [], hotel: null,
  };
  // levelled pads: the summit (station + hotel), the bottom station
  const hc = { x: top.x + view.x * 30, z: top.z + view.z * 30 };
  resort.pads.push({ x: hc.x - view.x * SKI.padBack, z: hc.z - view.z * SKI.padBack, ux: view.x, uz: view.z, a: SKI.pad.top[0], b: SKI.pad.top[1], y: h(hc.x, hc.z) });
  resort.pads.push({ x: base.x, z: base.z, ux: view.x, uz: view.z, a: SKI.pad.base[0], b: SKI.pad.base[1], y: base.y });
  const topY = resort.pads[0].y, baseY = base.y;
  // the ground as it will be, pads and all (for the towers and the runs)
  const ground = (x, z) => groundWithPads(resort, x, z, h(x, z));
  // the hotel: on the summit pad, its terrace towards the town
  resort.hotel = { x: hc.x + view.x * 6, z: hc.z + view.z * 6, y: topY, ux: view.x, uz: view.z };
  // the lift: bottom station to the summit. Its top station stands beside the
  // hotel, on the side the bottom station is (TRAP: never behind it - the
  // cable would cross the hotel and the terrace's view); pushed further out
  // until the cable clears the hotel and terrace with room to spare
  const px = -view.z, pz = view.x;                      // across the hotel's front
  const lat = (x, z) => (x - hc.x) * px + (z - hc.z) * pz, fwd = (x, z) => (x - hc.x) * view.x + (z - hc.z) * view.z;
  const liftSide = lat(base.x, base.z) >= 0 ? 1 : -1;
  const hu0 = 6 - SKI.hotel.D / 2 - 4, hu1 = 6 + SKI.hotel.D / 2 + SKI.hotel.terrace + 4, hv = SKI.hotel.L / 2 + 5;
  let st = null;
  for (const out of [34, 44, 60, 80]) {
    const c = { x: hc.x + px * liftSide * out - view.x * 8, z: hc.z + pz * liftSide * out - view.z * 8 };
    let clear = true;
    for (let t = 0; t <= 1 && clear; t += 0.01) {
      const x = lerp(c.x, base.x, t), z = lerp(c.z, base.z, t), u = fwd(x, z), v = lat(x, z);
      if (u > hu0 && u < hu1 && Math.abs(v) < hv + 3) clear = false;
    }
    st = c;
    if (clear) break;
  }
  resort.liftSide = liftSide;
  resort.lift = liftLine(ground, { x: base.x, z: base.z, y: baseY }, { x: st.x, z: st.z, y: topY });
  // the runs
  const n = SKI.runs[0] + (rnd() < 0.5 ? 1 : 0), used = new Set();
  for (let r = 0; r < n; r++) {
    // the runs start on the other side of the hotel from the lift, side by side, then swing out their own ways
    const side = r % 2 ? 1 : -1, swing = (0.25 + 0.5 * rnd()) * side * (r < 2 ? 1 : 1.6);
    // each run starts on the summit pad clear of an end of the hotel, and heads down past it
    const off = -liftSide * (SKI.hotel.L / 2 + 14 + r * 6), back = 8 - r * 10;
    const path = runPath(world, ground, { x: hc.x + px * off - view.x * back, z: hc.z + pz * off - view.z * back }, base, swing, rnd);
    if (!path) continue;
    // steepness: the 85th percentile slope along it
    const sl = [];
    for (let k = 1; k < path.length; k++) sl.push(Math.abs(path[k][1] - path[k - 1][1]) / Math.max(1, Math.hypot(path[k][0] - path[k - 1][0], path[k][2] - path[k - 1][2])));
    sl.sort((p, q) => p - q);
    const p85 = sl[Math.floor(sl.length * 0.85)] || 0;
    const colour = p85 < 0.32 ? 'blue' : p85 < 0.5 ? 'red' : 'black';
    let nm; do { nm = RUN_NAMES[Math.floor(rnd() * RUN_NAMES.length)]; } while (used.has(nm)); used.add(nm);
    let len = 0; for (let k = 1; k < path.length; k++) len += Math.hypot(path[k][0] - path[k - 1][0], path[k][2] - path[k - 1][2]);
    resort.runs.push({ name: nm, colour, path, len, drop: path[0][1] - path[path.length - 1][1] });
  }
  if (!resort.runs.length) return null;
  return resort;
}

// how far outside a pad's rectangle (along the view / across it) a point is
function padOut(p, x, z) {
  const dx = x - p.x, dz = z - p.z, u = dx * p.ux + dz * p.uz, v = -dx * p.uz + dz * p.ux;
  return Math.hypot(Math.max(0, Math.abs(u) - p.a), Math.max(0, Math.abs(v) - p.b));
}
function groundWithPads(resort, x, z, y) {
  for (const p of resort.pads) { const o = padOut(p, x, z); if (o < SKI.ease) y = lerp(y, p.y, 1 - smoothstep(0, SKI.ease, o)); }
  return y;
}

// A straight chairlift: towers every ~SKI.tower m, each SKI.towerH tall,
// raised until the cable clears the ground by SKI.clear all the way
function liftLine(ground, A, B) {
  const L = Math.hypot(B.x - A.x, B.z - A.z), n = Math.max(2, Math.round(L / SKI.tower));
  const towers = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, x = lerp(A.x, B.x, t), z = lerp(A.z, B.z, t);
    towers.push({ x, z, g: i === 0 ? A.y : i === n ? B.y : ground(x, z), h: i === 0 || i === n ? 6 : SKI.towerH });
  }
  for (let pass = 0; pass < 4; pass++) {
    for (let i = 0; i < n; i++) {
      const P = towers[i], Q = towers[i + 1];
      let need = 0;
      for (let s = 0.1; s < 1; s += 0.1) {
        const x = lerp(P.x, Q.x, s), z = lerp(P.z, Q.z, s), cy = lerp(P.g + P.h, Q.g + Q.h, s) - 1.2 * Math.sin(Math.PI * s);
        need = Math.max(need, ground(x, z) + SKI.clear - cy);
      }
      if (need > 0) { if (i > 0) P.h += need; if (i + 1 < n) Q.h += need; if (i === 0 && i + 1 === n) Q.h += need; }
    }
  }
  return { A, B, L: Math.hypot(L, B.y - A.y), towers, ux: (B.x - A.x) / L, uz: (B.z - A.z) / L };
}

// A run from the summit down to the bottom station: the fall line, pulled
// more and more towards the bottom, with its own swing out to one side
function runPath(world, ground, S, base, swing, rnd) {
  let x = S.x, z = S.z, dx = base.x - x, dz = base.z - z;
  const L0 = Math.hypot(dx, dz);
  if (L0 < 300) return null;
  const px = -dz / L0, pz = dx / L0;       // the run's own "side"
  let hx = dx / L0, hz = dz / L0;
  const path = [[x, ground(x, z), z]];
  let len = 0;
  for (let k = 0; k < 1500; k++) {
    const toX = base.x - x, toZ = base.z - z, d = Math.hypot(toX, toZ);
    if (d < 30) break;
    // a run that wanders off down the wrong valley is no run
    if (len > L0 * 2.2) return null;
    // the pull to the bottom grows with the way you've come (it gets home)
    const prog = clamp(Math.max(1 - d / L0, len / (L0 * 1.6)), 0, 1);
    const e = 6, gx = ground(x + e, z) - ground(x - e, z), gz = ground(x, z + e) - ground(x, z - e), gl = Math.hypot(gx, gz) || 1;
    // fall line, the pull to the bottom (stronger as you get there), the swing (gone by the end)
    const sw = swing * Math.sin(Math.PI * Math.min(1, prog * 1.25));
    let wx = -gx / gl * 0.9 + toX / d * (0.5 + 1.5 * prog * prog) + px * sw;
    let wz = -gz / gl * 0.9 + toZ / d * (0.5 + 1.5 * prog * prog) + pz * sw;
    const wl = Math.hypot(wx, wz) || 1; wx /= wl; wz /= wl;
    // smooth turns: a piste doesn't zigzag
    hx = hx * 0.75 + wx * 0.25; hz = hz * 0.75 + wz * 0.25;
    const hl = Math.hypot(hx, hz) || 1; hx /= hl; hz /= hl;
    x += hx * SKI.step; z += hz * SKI.step; len += SKI.step;
    path.push([x, ground(x, z), z]);
  }
  path.push([base.x, ground(base.x, base.z), base.z]);
  return path.length > 10 ? path : null;
}

// ---- lookups ------------------------------------------------------------
// The resorts whose ground reaches into highway cell (i, j) (cached)
export function resortsForCell(world, i, j) {
  const R = C(world), key = i + ',' + j;
  let l = R.idx.get(key);
  if (l) return l;
  l = [];
  const reach = Math.ceil((SKI.reach[1] + 600) / HIGHWAY);
  for (let a = i - reach; a <= i + reach; a++) for (let b = j - reach; b <= j + reach; b++) {
    const s = world.settlementAt(a, b);
    if (!s || s.kind === 'village') continue;
    const r = resortFor(world, s);
    if (!r) continue;
    // its box: the town's side to past the summit, with the runs' swing
    if (!r.box) {
      let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
      const add = (x, z) => { x0 = Math.min(x0, x); z0 = Math.min(z0, z); x1 = Math.max(x1, x); z1 = Math.max(z1, z); };
      add(r.top.x, r.top.z); add(r.base.x, r.base.z);
      for (const run of r.runs) for (const p of run.path) add(p[0], p[2]);
      const m = SKI.pad.top[0] + SKI.ease + 40;
      r.box = { x0: x0 - m, z0: z0 - m, x1: x1 + m, z1: z1 + m };
    }
    if (r.box.x1 >= i * HIGHWAY && r.box.x0 <= (i + 1) * HIGHWAY && r.box.z1 >= j * HIGHWAY && r.box.z0 <= (j + 1) * HIGHWAY) l.push(r);
  }
  R.idx.set(key, l);
  return l;
}

// A levelled pad under (x, z), if any: { y, out } (out: metres outside its
// rectangle; the ground eases from the pad over SKI.ease). For world.graded.
export function skiPadAt(world, x, z) {
  const rs = resortsForCell(world, Math.floor(x / HIGHWAY), Math.floor(z / HIGHWAY));
  let best = null;
  for (const r of rs) for (const p of r.pads) {
    const o = padOut(p, x, z);
    if (o < SKI.ease && (!best || o < best.out)) best = { y: p.y, out: o };
  }
  return best;
}
export const SKI_EASE = SKI.ease;

// How far (x, z) is from the middle of the nearest piste of these resorts
// (and that run), or null beyond `max`
export function pisteNear(resorts, x, z, max = SKI.half + 4) {
  let best = null;
  for (const r of resorts) for (const run of r.runs) {
    const P = run.path;
    for (let k = 1; k < P.length; k++) {
      const ax = P[k - 1][0], az = P[k - 1][2], bx = P[k][0], bz = P[k][2];
      if (Math.min(ax, bx) - max > x || Math.max(ax, bx) + max < x || Math.min(az, bz) - max > z || Math.max(az, bz) + max < z) continue;
      const ex = bx - ax, ez = bz - az, L2 = ex * ex + ez * ez || 1, t = clamp(((x - ax) * ex + (z - az) * ez) / L2, 0, 1);
      const d = Math.hypot(x - ax - ex * t, z - az - ez * t);
      if (d < max && (!best || d < best.d)) best = { d, run, r, k, t };
    }
  }
  return best;
}

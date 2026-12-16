// A golf course's plan: pure, from the site and the seed (no drawing, no
// imports beyond noise.js, so world.js can use it to level the greens).
// The rules are in golf.js; the game is golfplay.js.
import { mulberry32, hash32, lerp, smoothstep } from './noise.js';

export const GOLF = { L: 600, D: 480, top: 82, rows: 9, half: 13, far: 35 };
// u/v (the site's frame) from world x/z: the inverse of world.siteToWorld
export function toSite(s, x, z) {
  if (s.g === 'n') return [x - s.x0, z - s.z0];
  if (s.g === 's') return [x - s.x0, s.z1 - z];
  if (s.g === 'w') return [z - s.z0, x - s.x0];
  return [z - s.z0, s.x1 - x];
}

// The course, worked out once per site (pure: the same every visit)
export function courseOf(world, s) {
  if (s._course) return s._course;
  const rnd = mulberry32(hash32(s.i, s.j, world.seed * 3 + 1717)), { L } = s;
  const pars = [4, 4, 3, 5, 4, 3, 4, 5, 4];
  for (let k = pars.length - 1; k > 0; k--) { const m = Math.floor(rnd() * (k + 1)); [pars[k], pars[m]] = [pars[m], pars[k]]; }
  const rowH = (s.D - 15 - GOLF.top) / GOLF.rows;
  const holes = [];
  let pondPar3 = false, pondPar4 = false;
  for (let k = 0; k < GOLF.rows; k++) {
    const par = pars[k], dir = k % 2 ? -1 : 1, vc = GOLF.top + rowH * (k + 0.5);
    const len = par === 3 ? 130 + rnd() * 55 : par === 4 ? 280 + rnd() * 110 : 440 + rnd() * 85;
    const gu = dir > 0 ? L - GOLF.far : GOLF.far, tu = gu - dir * len;
    const r = 11 + rnd() * 3;
    const green = [gu, vc + (rnd() - 0.5) * 6], tee = [tu, vc + (rnd() - 0.5) * 6];
    // the centre line: a quadratic curve, bent for a dogleg on the longer holes
    const bend = par === 3 ? 0 : (rnd() < 0.5 ? -1 : 1) * (5 + rnd() * 6);
    const mid = [(tee[0] + green[0]) / 2, (tee[1] + green[1]) / 2 + bend];
    const line = [];
    for (let i = 0; i <= 24; i++) {
      const t = i / 24, m = 1 - t;
      line.push([m * m * tee[0] + 2 * m * t * mid[0] + t * t * green[0], m * m * tee[1] + 2 * m * t * mid[1] + t * t * green[1]]);
    }
    const at = (d) => line[Math.min(24, Math.round(24 * d / len))];
    const pinA = rnd() * Math.PI * 2, pinR = r * 0.45 * Math.sqrt(rnd());
    const h = {
      n: k + 1, par, dir, vc, len: Math.round(len), tee, green, r, line, half: GOLF.half + (par === 5 ? 2 : 0),
      pin: [green[0] + Math.cos(pinA) * pinR, green[1] + Math.sin(pinA) * pinR], bunkers: [], ponds: [],
      wind: { a: rnd() * Math.PI * 2, s: rnd() * 4 },          // m/s - a breeze, never a gale
    };
    // greenside bunkers: one beside, sometimes one short of the green
    const side = rnd() < 0.5 ? -1 : 1;
    h.bunkers.push([green[0] - dir * 3, green[1] + side * (r + 4), 6, 3.5]);
    if (rnd() < 0.6) h.bunkers.push([green[0] - dir * (r + 5), green[1] - side * 6, 3.5, 5]);
    // a fairway bunker where a drive lands, on the outside of the bend
    if (par > 3) { const p = at(Math.min(len - 60, 215 + rnd() * 25)); h.bunkers.push([p[0], p[1] + (bend >= 0 ? 1 : -1) * (h.half + 3), 7, 3.5]); }
    // water: a pond to carry on one par 3, one beside a par 4's fairway
    if (par === 3 && !pondPar3 && (rnd() < 0.6 || k > 5)) { pondPar3 = true; const p = at(len * 0.5); h.ponds.push([p[0], p[1], 14, 13]); }
    else if (par === 4 && !pondPar4 && rnd() < 0.35) { pondPar4 = true; const p = at(len * 0.6); h.ponds.push([p[0], p[1] - (bend >= 0 ? 1 : -1) * (h.half + 7), 18, 6]); }
    holes.push(h);
  }
  const course = { s, holes, rowH, par: pars.reduce((a, b) => a + b, 0) };
  s._course = course;
  return course;
}

const inEllipse = (u, v, [cu, cv, ru, rv], grow = 0) => ((u - cu) / (ru + grow)) ** 2 + ((v - cv) / (rv + grow)) ** 2 < 1;
// distance from (u, v) to a polyline
function distLine(u, v, line) {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) {
    const [ax, az] = line[i - 1], [bx, bz] = line[i], dx = bx - ax, dz = bz - az;
    const t = Math.max(0, Math.min(1, ((u - ax) * dx + (v - az) * dz) / (dx * dx + dz * dz || 1)));
    best = Math.min(best, Math.hypot(u - ax - dx * t, v - az - dz * t));
  }
  return best;
}

// What's under the ball at world (x, z): 'water', 'bunker', 'green', 'tee',
// 'fairway', 'rough', or 'out' (off the course). Also which hole's ground it is.
export function surfaceAt(course, x, z) {
  const s = course.s, [u, v] = toSite(s, x, z);
  if (u < 2 || v < 2 || u > s.L - 2 || v > s.D - 2) return { kind: 'out' };
  const k = Math.max(0, Math.min(GOLF.rows - 1, Math.floor((v - GOLF.top) / course.rowH)));
  for (const h of [course.holes[k], course.holes[k - 1], course.holes[k + 1]]) {
    if (!h) continue;
    for (const p of h.ponds) if (inEllipse(u, v, p)) return { kind: 'water', hole: h, pond: p };
    for (const b of h.bunkers) if (inEllipse(u, v, b)) return { kind: 'bunker', hole: h };
    if (Math.hypot(u - h.green[0], v - h.green[1]) < h.r) return { kind: 'green', hole: h };
    if (Math.abs(u - h.tee[0]) < 5 && Math.abs(v - h.tee[1]) < 3.5) return { kind: 'tee', hole: h };
  }
  const h = course.holes[k];
  if (v > GOLF.top && distLine(u, v, h.line) < h.half) return { kind: 'fairway', hole: h };
  return { kind: 'rough', hole: h };
}


// Rule: greens and tees are built level, and ponds sit in a hollow - the
// rest of the course keeps the lie of the land. Called by world.graded() for
// every height on a golf site (the targets come from baseHeight, so there's
// no recursion). The level a pond's water lies at is pondLevel().
export function pondLevel(world, s, p) {
  if (p.wy === undefined) {
    let lo = Infinity;
    for (let i = 0; i < 12; i++) {
      const t = (i / 12) * Math.PI * 2, [x, z] = world.siteToWorld(s, p[0] + Math.cos(t) * (p[2] + 2), p[1] + Math.sin(t) * (p[3] + 2));
      lo = Math.min(lo, world.baseHeight(x, z));
    }
    p.wy = lo - 0.3;
  }
  return p.wy;
}
export function golfGrade(world, s, x, z, h) {
  const c = courseOf(world, s), [u, v] = toSite(s, x, z);
  const k = Math.floor((v - GOLF.top) / c.rowH);
  for (const hole of [c.holes[k - 1], c.holes[k], c.holes[k + 1]]) {
    if (!hole) continue;
    if (hole.gy === undefined) { hole.gy = world.baseHeight(...world.siteToWorld(s, ...hole.green)); hole.ty = world.baseHeight(...world.siteToWorld(s, ...hole.tee)); }
    const dg = Math.hypot(u - hole.green[0], v - hole.green[1]);
    if (dg < hole.r + 7) h = lerp(h, hole.gy, 1 - smoothstep(hole.r + 1, hole.r + 7, dg));
    const dt = Math.max(Math.abs(u - hole.tee[0]) - 5, Math.abs(v - hole.tee[1]) - 3.5, 0);
    if (dt < 5) h = lerp(h, hole.ty, 1 - smoothstep(0, 5, dt));
    for (const p of hole.ponds) {
      const e = Math.sqrt(((u - p[0]) / p[2]) ** 2 + ((v - p[1]) / p[3]) ** 2);     // 1 at the water's edge
      if (e < 1.5) h = Math.min(h, lerp(pondLevel(world, s, p) - 1.4, h, smoothstep(0.8, 1.5, e)));
    }
  }
  return h;
}

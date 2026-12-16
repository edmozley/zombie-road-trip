// Motorsport: racetracks and demolition derby stadiums. These are sites
// (world.js decides where; this file lays them out in the site frame:
// u along the gate side, v inward from the gate). The racing and the
// derby themselves are in events.js.
//
// Racetrack rules:
//  - a closed circuit drawn through control points with a smooth curve
//    (Catmull-Rom), 14 m of tarmac, sampled every 3 m - the samples are
//    what the AI racers drive along
//  - the main straight runs past the gate side, with the start/finish line
//    under a gantry and the starting grid behind it; grandstands face it
//  - every point of the track has a speed limit worked out from how sharply
//    it curves (sideways grip) and from the braking needed for what comes
//    next - so the AI brakes before a corner, not in it
//  - red and white kerbs and tyre walls where the track bends hard
//
// Derby rules:
//  - an oval arena with a dirt floor inside a wall of concrete barriers and
//    tyres, one gap to drive in by; tiered stands round most of it,
//    floodlights on towers, a scoreboard
import { SURF, circlePoly, rgb } from './geo.js';
import { lerp } from './noise.js';
import { perimeter } from './sites.js';

const C = {
  white: rgb(0xf0f0f4), red: rgb(0xff2a2a), yellow: rgb(0xffcc00), steel: rgb(0xb0b0c8), tyre: rgb(0x6a6a80),
  stand: rgb(0x5ce1ff), seat: rgb(0xff4fd8), concrete: rgb(0xb8b8c8), lamp: rgb(0xfff0b0), green: rgb(0x3cff7a),
};
const DIRT = [1, 0, 0, 1];
export const TRACK = { width: 14, step: 3, grip: 13, brake: 11, top: 60 };

// the circuit, as fractions of the site (u across, v in from the gate)
const CIRCUIT = [[0.30, 0.16], [0.62, 0.15], [0.86, 0.20], [0.92, 0.42], [0.84, 0.62], [0.66, 0.60], [0.56, 0.76], [0.70, 0.88],
  [0.42, 0.90], [0.16, 0.82], [0.08, 0.52], [0.12, 0.24]];

// a smooth closed curve through the control points, resampled every `step`
function circuit(L, D) {
  const P = CIRCUIT.map(([a, b]) => [a * L, b * D]), n = P.length, dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let k = 0; k < 20; k++) {
      const t = k / 20, t2 = t * t, t3 = t2 * t;
      dense.push([0, 1].map((c) => 0.5 * (2 * p1[c] + (-p0[c] + p2[c]) * t + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * t2 + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * t3)));
    }
  }
  // resample at an even spacing along the curve
  const out = [dense[0]];
  let carry = 0;
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    let seg = Math.hypot(b[0] - a[0], b[1] - a[1]), t0 = 0;
    while (carry + seg * (1 - t0) >= TRACK.step) {
      const need = (TRACK.step - carry) / seg;
      t0 += need; carry = 0;
      out.push([lerp(a[0], b[0], t0), lerp(a[1], b[1], t0)]);
    }
    carry += seg * (1 - t0);
  }
  if (Math.hypot(out[out.length - 1][0] - out[0][0], out[out.length - 1][1] - out[0][1]) < TRACK.step * 0.5) out.pop();
  return out;
}

// speed limits: sideways grip through each bend, then a backward pass so
// the car can brake in time for what's coming
function speedLimits(pts) {
  const n = pts.length, v = new Array(n);
  for (let i = 0; i < n; i++) {
    const a = pts[(i - 3 + n) % n], b = pts[i], c = pts[(i + 3) % n];
    const h1 = Math.atan2(b[1] - a[1], b[0] - a[0]), h2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    const dh = Math.abs(Math.atan2(Math.sin(h2 - h1), Math.cos(h2 - h1)));
    const R = dh < 1e-4 ? 1e9 : (TRACK.step * 3) / dh;
    v[i] = Math.min(TRACK.top, Math.sqrt(TRACK.grip * R));
  }
  for (let pass = 0; pass < 2; pass++) for (let i = n - 1; i >= 0; i--) {
    const nxt = v[(i + 1) % n];
    v[i] = Math.min(v[i], Math.sqrt(nxt * nxt + 2 * TRACK.brake * TRACK.step));
  }
  return v;
}

// ---------------------------------------------------------------- racetrack
export function raceLayout(T, s) {
  const { L, D } = s, y = T.y0, W2 = TRACK.width / 2;
  perimeter(T, s, 'fence');
  const pts = circuit(L, D), n = pts.length, lim = speedLimits(pts);
  // tangents, normals (left of the direction of travel), curvature
  const tan = pts.map((p, i) => { const q = pts[(i + 1) % n], o = pts[(i - 1 + n) % n]; const dx = q[0] - o[0], dz = q[1] - o[1], l = Math.hypot(dx, dz); return [dx / l, dz / l]; });
  const nrm = tan.map(([a, b]) => [-b, a]);
  const bend = pts.map((_, i) => { const a = tan[(i - 2 + n) % n], b = tan[(i + 2) % n]; return a[0] * b[1] - a[1] * b[0]; });
  const edge = (i, off) => [pts[i][0] + nrm[i][0] * off, pts[i][1] + nrm[i][1] * off];
  const P = (uv, h) => T.P(uv[0], y + h, uv[1]);

  // the tarmac, in runs of eight samples (~24 m), each drawn by its own chunk
  for (let i0 = 0; i0 < n; i0 += 8) {
    const i1 = Math.min(n, i0 + 8), mid = pts[(i0 + 4) % n];
    T.at(mid[0], mid[1], (b) => {
      b.decals(true);
      for (let i = i0; i < i1; i++) {
        const j = (i + 1) % n;
        b.quad(P(edge(i, -W2), 0.12), P(edge(j, -W2), 0.12), P(edge(j, W2), 0.12), P(edge(i, W2), 0.12));
      }
      b.decals(false);
      for (let i = i0; i < i1; i++) {
        const j = (i + 1) % n;
        for (const off of [-W2, W2]) b.line(P(edge(i, off), 0.2), P(edge(j, off), 0.2), C.white);
        // kerbs on the outside and inside of hard bends: red and white
        if (Math.abs(bend[i]) > 0.06) for (const off of [-W2 - 0.8, W2 + 0.8]) b.line(P(edge(i, off), 0.25), P(edge(j, off), 0.25), i % 2 ? C.red : C.white);
      }
    });
  }
  // tyre walls outside the hardest bends
  for (let i = 0; i < n; i += 4) {
    if (Math.abs(bend[i]) < 0.09) continue;
    const off = (bend[i] > 0 ? -1 : 1) * (W2 + 11), c = edge(i, off);
    T.at(c[0], c[1], (b) => {
      for (let k = -1; k <= 1; k++) {
        const q = [c[0] + tan[i][0] * k * 1.4, c[1] + tan[i][1] * k * 1.4], [x, , z] = P(q, 0);
        for (let h = 0; h < 3; h++) b.ring(circlePoly(x, z, 0.6, 8).map(([p, r]) => [p, y + 0.3 + h * 0.4, r]), C.tyre);
      }
    }, [T.col(c[0] - 2.4, c[1] - 2.4, c[0] + 2.4, c[1] + 2.4, y + 1.2)]);
  }
  // the start/finish line: where the main straight crosses the middle of the site
  let start = 0, bd = Infinity;
  for (let i = 0; i < n; i++) { const d = Math.abs(pts[i][0] - L * 0.48) + (pts[i][1] > D * 0.3 ? 1e9 : 0); if (d < bd) { bd = d; start = i; } }
  {
    const c = pts[start];
    T.at(c[0], c[1], (b) => {
      // the chequered line
      for (let k = 0; k < 14; k++) for (let r = 0; r < 2; r++) if ((k + r) % 2 === 0) {
        const a0 = -W2 + k, t0 = r * 1 - 1;
        const q = (o, t) => [c[0] + nrm[start][0] * o + tan[start][0] * t, c[1] + nrm[start][1] * o + tan[start][1] * t];
        b.ring([P(q(a0, t0), 0.22), P(q(a0 + 1, t0), 0.22), P(q(a0 + 1, t0 + 1), 0.22), P(q(a0, t0 + 1), 0.22)], C.white);
      }
      // the gantry over the line, with its start lights
      const g = (o, h) => P([c[0] + nrm[start][0] * o, c[1] + nrm[start][1] * o], h);
      for (const o of [-W2 - 1.5, W2 + 1.5]) b.beam(g(o, 0), g(o, 8), 0.8, C.steel);
      b.beam(g(-W2 - 1.5, 8), g(W2 + 1.5, 8), 1.4, C.steel);
      for (let k = 0; k < 5; k++) { const p = g(-3 + k * 1.5, 6.8); b.ring(circlePoly(0, 0, 0.4, 8).map(([a, d]) => [p[0] + a * Math.abs(tan[start][1]) , p[1] + d, p[2] + a * Math.abs(tan[start][0])]), C.red); }
    }, [T.col(...edge(start, -W2 - 2), ...edge(start, -W2 - 1), y + 8), T.col(...edge(start, W2 + 1), ...edge(start, W2 + 2), y + 8)]);
  }
  // the grid: two columns of boxes behind the line
  const grid = [];
  for (let k = 0; k < 6; k++) {
    const i = (start - 3 - k * 3 + n * 4) % n, off = k % 2 ? -3.5 : 3.5;
    grid.push({ i, off });
    const c = edge(i, off);
    T.at(c[0], c[1], (b) => {
      const q = (o, t) => [c[0] + nrm[i][0] * o + tan[i][0] * t, c[1] + nrm[i][1] * o + tan[i][1] * t];
      b.line(P(q(-1.4, 1.5), 0.22), P(q(1.4, 1.5), 0.22), C.white);
      b.line(P(q(-1.4, 1.5), 0.22), P(q(-1.4, -1), 0.22), C.white);
      b.line(P(q(1.4, 1.5), 0.22), P(q(1.4, -1), 0.22), C.white);
    });
  }
  // grandstands along the main straight, on the gate side, facing the track
  for (const fu of [0.3, 0.48, 0.66]) {
    const u0 = L * fu - 36, u1 = L * fu + 36;
    // the stand's front edge: 10 m back from the outside of the track
    let vEdge = 1e9;
    for (let i = 0; i < n; i++) if (pts[i][0] > u0 - 5 && pts[i][0] < u1 + 5 && pts[i][1] < D * 0.3) vEdge = Math.min(vEdge, pts[i][1] - W2 - 10);
    if (vEdge > 1e8 || vEdge < 22) continue;
    const v1 = vEdge, v0 = v1 - 16;
    T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
      for (let k = 0; k < 8; k++) {
        const vv = v1 - k * 2, h = 1 + k * 1.1;
        const r = T.aabb(u0, vv - 2, u1, vv);
        b.box(r.x0, y - 0.3, r.z0, r.x1, y + h, r.z1, C.stand);
        for (let u = u0 + 1; u < u1; u += 2) b.line(T.P(u, y + h + 0.05, vv - 1.6), T.P(u + 1.2, y + h + 0.05, vv - 1.6), C.seat);
      }
      for (const u of [u0, (u0 + u1) / 2, u1]) b.line(T.P(u, y, v0), T.P(u, y + 14, v0), C.steel);
      const roof = [T.P(u0 - 1, y + 14, v0 - 1), T.P(u1 + 1, y + 14, v0 - 1), T.P(u1 + 1, y + 12.5, v1 + 2), T.P(u0 - 1, y + 12.5, v1 + 2)];
      b.ring(roof, C.white); b.quad(...roof);
    }, [T.col(u0, v0, u1, v1, y + 9)]);
  }
  // pit garages and the race control tower in the infield
  const gu0 = L * 0.32, gu1 = L * 0.62, gv = D * 0.28;
  T.at((gu0 + gu1) / 2, gv + 6, (b) => {
    const r = T.aabb(gu0, gv, gu1, gv + 12);
    b.box(r.x0, y - 0.3, r.z0, r.x1, y + 5, r.z1, C.concrete);
    for (let u = gu0 + 1; u < gu1 - 4; u += 6) b.ring([T.P(u, y, gv - 0.05), T.P(u + 4.5, y, gv - 0.05), T.P(u + 4.5, y + 3.8, gv - 0.05), T.P(u, y + 3.8, gv - 0.05)], C.yellow);
    const tw = T.aabb(gu1 + 4, gv, gu1 + 14, gv + 10);
    b.box(tw.x0, y - 0.3, tw.z0, tw.x1, y + 16, tw.z1, C.concrete);
    b.box(tw.x0 - 1.5, y + 16, tw.z0 - 1.5, tw.x1 + 1.5, y + 20, tw.z1 + 1.5, C.stand);
    b.mat = SURF.LIT; b.quad(T.P(gu1 + 2.6, y + 16.5, gv - 1.55), T.P(gu1 + 15.4, y + 16.5, gv - 1.55), T.P(gu1 + 15.4, y + 19.5, gv - 1.55), T.P(gu1 + 2.6, y + 19.5, gv - 1.55)); b.mat = SURF.NONE;
  }, [T.col(gu0, gv, gu1, gv + 12, y + 5), T.col(gu1 + 4, gv, gu1 + 14, gv + 10, y + 20)]);
  T.pickup(gu0 + 10, gv - 6, 'repair'); T.pickup(gu0 + 40, gv - 6, 'fuel');
  // the track in world coordinates, for the racing (events.js)
  const W = (uv) => T.W(uv[0], uv[1]);
  const wp = pts.map(W);
  s.track = {
    x: wp.map((p) => p[0]), z: wp.map((p) => p[1]), y,
    tx: pts.map((_, i) => { const a = wp[i], b = wp[(i + 1) % n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return (b[0] - a[0]) / l; }),
    tz: pts.map((_, i) => { const a = wp[i], b = wp[(i + 1) % n]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); return (b[1] - a[1]) / l; }),
    lim, n, step: TRACK.step, len: n * TRACK.step, start, width: TRACK.width,
    grid: grid.map((g) => ({ i: g.i, off: g.off })),
  };
}

// ---------------------------------------------------------------- derby
export function derbyLayout(T, s) {
  const { L, D } = s, y = T.y0, cu = L / 2, cv = D / 2 + 8, ru = 72, rv = 52;
  perimeter(T, s, 'fence');
  // the dirt floor
  T.at(cu, cv, (b) => {
    b.decals(true); b.mat = DIRT;
    const n = 32, c = T.P(cu, y + 0.1, cv);
    for (let k = 0; k < n; k++) {
      const a0 = k / n * Math.PI * 2, a1 = (k + 1) / n * Math.PI * 2;
      b.tri(c, T.P(cu + Math.cos(a0) * ru, y + 0.1, cv + Math.sin(a0) * rv), T.P(cu + Math.cos(a1) * ru, y + 0.1, cv + Math.sin(a1) * rv));
    }
    b.mat = SURF.NONE; b.decals(false);
  });
  // the wall: concrete barriers capped with tyres, in short pieces, with a
  // gap to drive in by on the gate side (straight down from the gate)
  const pieces = 72;
  for (let k = 0; k < pieces; k++) {
    const a0 = k / pieces * Math.PI * 2, a1 = (k + 1) / pieces * Math.PI * 2, am = (a0 + a1) / 2;
    if (Math.abs(Math.atan2(Math.sin(am + Math.PI / 2), Math.cos(am + Math.PI / 2))) < 0.09) continue;    // the gap (towards v = 0)
    const p0 = [cu + Math.cos(a0) * ru, cv + Math.sin(a0) * rv], p1 = [cu + Math.cos(a1) * ru, cv + Math.sin(a1) * rv];
    const mid = [(p0[0] + p1[0]) / 2, (p0[1] + p1[1]) / 2];
    T.at(mid[0], mid[1], (b) => {
      b.beam(T.P(p0[0], y + 0.6, p0[1]), T.P(p1[0], y + 0.6, p1[1]), 1.2, C.concrete);
      const [x, , z] = T.P(mid[0], 0, mid[1]);
      b.ring(circlePoly(x, z, 0.6, 8).map(([p, q]) => [p, y + 1.45, q]), C.tyre);
    }, [T.col(Math.min(p0[0], p1[0]) - 0.6, Math.min(p0[1], p1[1]) - 0.6, Math.max(p0[0], p1[0]) + 0.6, Math.max(p0[1], p1[1]) + 0.6, y + 1.7)]);
  }
  // tiered stands round the far three-quarters, floodlights, a scoreboard
  for (let k = 0; k < 24; k++) {
    const a0 = k / 24 * Math.PI * 2, a1 = (k + 1) / 24 * Math.PI * 2, am = (a0 + a1) / 2;
    if (Math.sin(am) < -0.55) continue;                               // not across the entrance
    const mu = cu + Math.cos(am) * (ru + 10), mv = cv + Math.sin(am) * (rv + 10);
    T.at(mu, mv, (b) => {
      for (let t = 0; t < 6; t++) {
        const r0u = ru + 3 + t * 2, r0v = rv + 3 + t * 2, h = 1 + t * 1.2;
        const q = (a, ou, ov, hh) => T.P(cu + Math.cos(a) * ou, y + hh, cv + Math.sin(a) * ov);
        const f = [q(a0, r0u, r0v, h), q(a1, r0u, r0v, h), q(a1, r0u + 2, r0v + 2, h), q(a0, r0u + 2, r0v + 2, h)];
        b.ring(f, C.stand); b.quad(...f);
        b.quad(q(a0, r0u, r0v, h), q(a1, r0u, r0v, h), q(a1, r0u, r0v, 0), q(a0, r0u, r0v, 0));     // the riser (heights here are above the ground)
        b.line(q(a0, r0u + 0.6, r0v + 0.6, h + 0.45), q(a1, r0u + 0.6, r0v + 0.6, h + 0.45), C.seat);
      }
    }, [T.col(mu - 7, mv - 7, mu + 7, mv + 7, y + 8)]);
  }
  for (const a of [0.6, 2.5, 3.8, 5.6]) {
    const u = cu + Math.cos(a) * (ru + 18), v = cv + Math.sin(a) * (rv + 18);
    T.at(u, v, (b) => {
      const [x, , z] = T.P(u, 0, v);
      b.beam([x, y, z], [x, y + 26, z], 0.9, C.steel, 0.5);
      const lr = T.aabb(u - 3, v - 0.6, u + 3, v + 0.6);
      b.mat = SURF.LIT; b.box(lr.x0, y + 26, lr.z0, lr.x1, y + 28.5, lr.z1, C.lamp); b.mat = SURF.NONE;
    }, [T.col(u - 0.6, v - 0.6, u + 0.6, v + 0.6, y + 28)]);
  }
  T.at(cu, cv + rv + 24, (b) => {
    const r = T.aabb(cu - 12, cv + rv + 22, cu + 12, cv + rv + 24);
    b.box(r.x0, y + 10, r.z0, r.x1, y + 18, r.z1, C.concrete);
    b.mat = SURF.LIT; b.quad(T.P(cu - 11, y + 11, cv + rv + 21.95), T.P(cu + 11, y + 11, cv + rv + 21.95), T.P(cu + 11, y + 17, cv + rv + 21.95), T.P(cu - 11, y + 17, cv + rv + 21.95)); b.mat = SURF.NONE;
    for (const u of [cu - 9, cu + 9]) b.line(T.P(u, y, cv + rv + 23), T.P(u, y + 10, cv + rv + 23), C.steel);
  });
  // a repair kit by the way in
  T.pickup(cu, cv - rv - 14, 'repair');
  // the arena in world coordinates, for the derby (events.js)
  const [x, z] = T.W(cu, cv), [xu, zu] = T.W(cu + 1, cv);
  const alongX = Math.abs(xu - x) > 0.5;
  s.arena = { x, z, y, rx: alongX ? ru : rv, rz: alongX ? rv : ru, gate: T.W(cu, cv - rv - 10) };
}

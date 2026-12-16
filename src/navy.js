// The coast's defences: star forts every few kilometres along the shores of
// the big countries, and naval dockyards with an aircraft carrier and
// submarines.
//
// Fort rules:
//  - only on a mainland coast (never on the little islands), out in the
//    countryside, 55 m back from the water, on ground that's level enough
//  - about one every 2-3 km of coast: a chunk on the shore wins a hash
//    contest with every candidate within 1.3 km
//  - a bastion fort: four arrowhead bastions joined by curtain walls, sloped
//    outside, a rampart walk on top (a floor) reached by steps inside;
//    cannons on the seaward ramparts pointing out to sea; the gate on the
//    landward side; a keep, a powder magazine and the flag inside
//
// Dockyard rules:
//  - much rarer: one chunk wins within 5 km, on a low (not cliff) mainland
//    shore in the countryside with deep water off it
//  - built square to the compass: a straight quay is man-made, and it keeps
//    the carrier's deck and hull as clean boxes you can land and walk on
//  - the fit is tested, not assumed: the land behind the quay must be dry,
//    clear of towns, rivers and highways (and so the railways beside them),
//    and the sea in front deep enough for a carrier, a submarine pen and a
//    pier; the quay line slides in and out until it fits, or there's no yard
//  - quay (u along it, v out to sea): the carrier moored alongside, the
//    submarine pen at one end, a pier with two submarines at the other,
//    gantry cranes; behind a fence: HQ, barracks, warehouses, fuel tanks,
//    radar, helipads, army vehicles
//  - you can climb the carrier's gangway (or land on it): the flight deck is
//    a floor, and its two helicopters are real
import { rgb, SURF, circlePoly } from './geo.js';
import { CHUNK, ZONE, HIGHWAY } from './world.js';
import { rand2, lerp } from './noise.js';
import { TAKEN, bakeVehicle, makeVehicle } from './vehicles.js';
import { viewpointFor } from './seaside.js';

const C = {
  stone: rgb(0xd8c8a0), dark: rgb(0x9a8a70), iron: rgb(0x9a9ab0), flag: rgb(0xff3b3b), white: rgb(0xf0f0f4),
  navy: rgb(0xa8b4cc), deck: rgb(0x8890a8), mark: rgb(0xf0f0f4), yellow: rgb(0xffd23c), red: rgb(0xff3b3b),
  sub: rgb(0x7a8aa8), concrete: rgb(0xb8b8c8), crane: rgb(0xffcc00), fence: rgb(0x8a8aa0), tank: rgb(0xd0d0e0),
  hq: rgb(0x5ce1ff), army: rgb(0x9acd32), glass: rgb(0xfff0b0), radar: rgb(0xc0c0d8), jet: rgb(0xc8d0e8),
};
const NAMES = ['Gallowmouth', 'Ravenscar', 'Blackwater', 'Greyhaven', 'Stormhaven', 'Ironcliff', 'Kingsport', 'Northwatch',
  'Saltmarsh', 'Windhaven', 'Dunmore', 'Hollowpoint', 'Redcliffe', 'Seagrave', 'Thornsea', 'Wolfhead'];
const md = (a) => ((a % HIGHWAY) + HIGHWAY) % HIGHWAY;
const nearHighway = (x, z, m) => md(x) < m || md(x) > HIGHWAY - m || md(z) < m || md(z) > HIGHWAY - m;

// out to sea at (x, z): the coast's downhill direction
function seaward(world, x, z) {
  const e = 4;
  let nx = -(world.coast(x + e, z) - world.coast(x - e, z)), nz = -(world.coast(x, z + e) - world.coast(x, z - e));
  const L = Math.hypot(nx, nz) || 1;
  return [nx / L, nz / L];
}
// a mainland shore (not an island): the continent's own outline is near
const mainland = (world, x, z) => { world.coast(x, z); return world._raw > -1400; };

// Draw the items of a fort or dockyard that belong to this chunk: drawn by
// the chunk their anchor is in, colliders registered by every chunk they cross
function buildItems(world, b, out, items, x0, z0) {
  const x1 = x0 + CHUNK, z1 = z0 + CHUNK;
  for (const it of items) {
    const [ax, az] = it.a, mine = ax >= x0 && ax < x1 && az >= z0 && az < z1;
    if (it.vehicle) { if (mine && !TAKEN.has(it.vehicle.id)) bakeVehicle(b, out, world, { ...it.vehicle }); continue; }
    if (mine) {
      if (it.draw) it.draw(b);
      if (it.spinner) out.spinners.push(it.spinner);
      if (it.pickup) out.pickups.push(it.pickup);
      if (it.station) out.stations.push(it.station);
    }
    if (it.cols) for (const c of it.cols) if (c.x1 > x0 && c.x0 < x1 && c.z1 > z0 && c.z0 < z1) out.colliders.push(c);
  }
}
const box4 = (pts, top, extra = {}) => {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const p of pts) { x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[p.length - 1]); z1 = Math.max(z1, p[p.length - 1]); }
  return { x0, z0, x1, z1, top, ...extra };
};

// =====================================================================
// Forts
// =====================================================================
const FC = new Map(), FS = new Map();
// Can a fort stand at chunk (cx, cz)? The whole fit, cached: a chunk only
// enters the contest if a fort really fits there (TRAP: a contest won by a
// spot that then failed its checks left kilometres of coast with no fort)
function fortSpot(world, cx, cz) {
  const key = cx + ',' + cz;
  if (FS.has(key)) return FS.get(key);
  let F = null;
  let x = cx * CHUNK + 50, z = cz * CHUNK + 50;
  const c = world.coast(x, z);
  if (c > -20 && c < 110 && world.density(x, z) < ZONE.SUBURB * 0.5 && !nearHighway(x, z, 60) && mainland(world, x, z)) {
    const [nx, nz] = seaward(world, x, z);
    for (let i = 0; i < 60 && world.coast(x, z) < 55; i++) { x -= nx * 2; z -= nz * 2; }
    for (let i = 0; i < 60 && world.coast(x, z) > 60; i++) { x += nx * 2; z += nz * 2; }
    // level, dry ground all round, clear of roads, and in this chunk
    let lo = Infinity, hi = -Infinity, ok = Math.floor(x / CHUNK) === cx && Math.floor(z / CHUNK) === cz && !nearHighway(x, z, 75);
    for (let k = 0; k < 16 && ok; k++) {
      const a = k / 16 * Math.PI * 2, px = x + Math.cos(a) * 38, pz = z + Math.sin(a) * 38;
      if (world.coast(px, pz) < 6 || world.wet(px, pz, 4) || world.density(px, pz) > ZONE.SUBURB * 0.5) ok = false;
      const h = world.height(px, pz); lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    // and not on top of a clifftop viewpoint (they're only on high cliffs,
    // so only look where it's clifflike - the look is the costly part)
    if (ok && world.cliffiness(x, z) > 0.5) for (let i = -2; i <= 2 && ok; i++) for (let j = -2; j <= 2; j++) if (viewpointFor(world, cx + i, cz + j)) { ok = false; break; }
    if (ok && hi - lo < 9) {
      const n = NAMES[Math.floor(rand2(cx, cz, world.seed, 132) * NAMES.length)];
      const kind = rand2(cx, cz, world.seed, 133);
      F = { id: `fort${key}`, name: kind < 0.5 ? `Fort ${n}` : kind < 0.8 ? `${n} Castle` : `${n} Battery`, x, z, nx, nz, tx: -nz, tz: nx, cx, cz };
    }
  }
  FS.set(key, F);
  return F;
}

// The fort of chunk (cx, cz), if it has one: it fits, and it beats every
// other spot within 1.3 km on a hash
export function fortFor(world, cx, cz) {
  const key = cx + ',' + cz;
  if (FC.has(key)) return FC.get(key);
  let F = null;
  const v = rand2(cx, cz, world.seed, 131);
  if (Math.abs(world.coast(cx * CHUNK + 50, cz * CHUNK + 50)) < 150 && fortSpot(world, cx, cz)) {
    F = fortSpot(world, cx, cz);
    for (let dx = -13; dx <= 13 && F; dx++) for (let dz = -13; dz <= 13; dz++) {
      if ((dx || dz) && rand2(cx + dx, cz + dz, world.seed, 131) > v && Math.abs(world.coast((cx + dx) * CHUNK + 50, (cz + dz) * CHUNK + 50)) < 150 && fortSpot(world, cx + dx, cz + dz)) { F = null; break; }
    }
  }
  FC.set(key, F);
  return F;
}

// the bastion trace: for each corner, a shoulder, the arrowhead tip, a shoulder
function trace() {
  const pts = [];
  for (let k = 0; k < 4; k++) {
    const th = (45 + 90 * k) * Math.PI / 180, d = 17 * Math.PI / 180;
    pts.push([Math.cos(th - d) * 23, Math.sin(th - d) * 23], [Math.cos(th) * 34, Math.sin(th) * 34], [Math.cos(th + d) * 23, Math.sin(th + d) * 23]);
  }
  return pts;
}

function fortItems(world, F) {
  if (F.items) return F.items;
  const items = [];
  const L = (u, v) => [F.x + F.tx * u + F.nx * v, F.z + F.tz * u + F.nz * v];
  const P = (u, v, y) => { const [x, z] = L(u, v); return [x, y, z]; };
  const G = (u, v) => world.height(...L(u, v));
  const T = 4;                                          // rampart width
  const pts = trace();
  // Rule: the rampart is level all the way round - 5.5 m above the highest
  // ground under the walls (so on a slope the low side's walls are taller)
  const top = Math.max(...pts.map(([u, v]) => G(u, v))) + 5.5;
  F.top = top;
  const gate = [0, -20.3];
  let piece = 0;
  for (let i = 0; i < pts.length; i++) {
    const [ua, va] = pts[i], [ub, vb] = pts[(i + 1) % pts.length];
    const len = Math.hypot(ub - ua, vb - va), n = Math.max(1, Math.round(len / 4));
    // outward normal of this wall (away from the middle of the fort)
    let ou = vb - va, ov = -(ub - ua); const ol = Math.hypot(ou, ov); ou /= ol; ov /= ol;
    if (ou * (ua + ub) + ov * (va + vb) < 0) { ou = -ou; ov = -ov; }
    for (let k = 0; k < n; k++) {
      const u0 = lerp(ua, ub, k / n), v0 = lerp(va, vb, k / n), u1 = lerp(ua, ub, (k + 1) / n), v1 = lerp(va, vb, (k + 1) / n);
      const um = (u0 + u1) / 2, vm = (v0 + v1) / 2;
      if (Math.hypot(um - gate[0], vm - gate[1]) < 3) continue;               // the gateway
      const g = G(um, vm);
      const out0 = [P(u0 + ou * 1.4, v0 + ov * 1.4, g - 1), P(u1 + ou * 1.4, v1 + ov * 1.4, g - 1)];
      const outT = [P(u0, v0, top), P(u1, v1, top)];
      const inT = [P(u0 - ou * T, v0 - ov * T, top), P(u1 - ou * T, v1 - ov * T, top)];
      const in0 = [P(u0 - ou * T, v0 - ov * T, g - 1), P(u1 - ou * T, v1 - ov * T, g - 1)];
      const cannon = vm > 6 && piece++ % 2 === 0;
      const [mx, mz] = L(um - ou * T / 2, vm - ov * T / 2);
      items.push({
        a: [mx, mz],
        draw: (b) => {
          // the long lines run on piece to piece; upright edges only at the
          // trace's corners and either side of the gate (one wall, not blocks)
          b.line(out0[0], out0[1], C.stone); b.line(outT[0], outT[1], C.stone); b.line(inT[0], inT[1], C.stone);
          const jamb0 = Math.hypot(u0 - gate[0], v0 - gate[1]) < 3.5, jamb1 = Math.hypot(u1 - gate[0], v1 - gate[1]) < 3.5;
          if (k === 0 || jamb0) { b.line(out0[0], outT[0], C.stone); b.line(outT[0], inT[0], C.stone); b.line(inT[0], in0[0], C.stone); }
          if (jamb1) { b.line(out0[1], outT[1], C.stone); b.line(outT[1], inT[1], C.stone); b.line(inT[1], in0[1], C.stone); }
          b.quad(out0[0], out0[1], outT[1], outT[0]); b.quad(outT[0], outT[1], inT[1], inT[0]); b.quad(inT[1], inT[0], in0[0], in0[1]);
          // the string course on the scarp, and the parapet with an embrasure
          b.line(P(u0 + ou * 0.4, v0 + ov * 0.4, top - 1.6), P(u1 + ou * 0.4, v1 + ov * 0.4, top - 1.6), C.dark);
          const p0 = P(u0, v0, top + 1.1), p1 = P(u1, v1, top + 1.1);
          if (cannon) {
            const pa = P(lerp(u0, u1, 0.3), lerp(v0, v1, 0.3), top + 1.1), pb = P(lerp(u0, u1, 0.7), lerp(v0, v1, 0.7), top + 1.1);
            b.line(p0, pa, C.stone); b.line(pb, p1, C.stone);
            b.line(pa, P(lerp(u0, u1, 0.3), lerp(v0, v1, 0.3), top), C.stone); b.line(pb, P(lerp(u0, u1, 0.7), lerp(v0, v1, 0.7), top), C.stone);
          } else b.line(p0, p1, C.stone);
          if (k === 0 || jamb0) b.line(p0, P(u0, v0, top), C.stone);
          if (jamb1) b.line(p1, P(u1, v1, top), C.stone);
        },
        cols: [box4([...outT, ...inT].map((p) => [p[0], p[2]]), top, { floor: true })],
      });
      if (cannon) cannonAt(items, P, um - ou * 1.6, vm - ov * 1.6, ou, ov, top);
    }
  }
  // the gateway: an arch over the gap, a raised portcullis
  {
    const g = G(0, -20.3);
    const [x, z] = L(0, -20.3);
    items.push({ a: [x, z], draw: (b) => {
      for (const du of [-2.6, 2.6]) b.box(...boxAt(P, du, -20.3, 0.7, 2.2, g - 0.5, top + 1.5, b));
      let prev = P(-2.6, -21.5, g + 3.6);
      for (let i = 1; i <= 8; i++) { const a = Math.PI * (1 - i / 8); const p = P(Math.cos(a) * 2.6, -21.5, g + 3.6 + Math.sin(a) * 1.4); b.line(prev, p, C.stone); prev = p; }
      for (let du = -2; du <= 2; du += 0.8) b.line(P(du, -21.6, g + 3.3), P(du, -21.6, g + 4.6), C.iron);
      b.line(P(-2.6, -21.5, top + 1.5), P(2.6, -21.5, top + 1.5), C.stone);
    } });
  }
  // steps up to the seaward rampart: 22 of them running towards the sea
  // inside the west wall, each rise sized to reach the level rampart
  {
    const n = 22, tread = 0.8, g0 = G(-11.8, -2.6), rise = (top - g0) / n;
    for (let k = 0; k < n; k++) {
      const v0 = -2.6 + k * tread, g = G(-11.8, v0), st = g0 + (k + 1) * rise;
      const q = [P(-13.4, v0, 0), P(-10.2, v0, 0), P(-10.2, v0 + tread, 0), P(-13.4, v0 + tread, 0)];
      items.push({ a: L(-11.8, v0 + tread / 2), draw: (b) => {
        const lo = q.map((p) => [p[0], g - 0.5, p[2]]), hi = q.map((p) => [p[0], st, p[2]]);
        b.ring(hi, C.stone); for (let j = 0; j < 4; j++) { b.line(lo[j], hi[j], C.stone); b.quad(lo[j], lo[(j + 1) % 4], hi[(j + 1) % 4], hi[j]); }
        b.quad(...hi);
      }, cols: [box4(q.map((p) => [p[0], p[2]]), st, { floor: true, stair: true })] });
    }
  }
  // the keep (barracks) and the powder magazine inside
  {
    const g = G(7, -10);
    const c = [P(2, -14, 0), P(13, -14, 0), P(13, -6, 0), P(2, -6, 0)];
    items.push({ a: L(7.5, -10), draw: (b) => {
      const lo = c.map((p) => [p[0], g - 0.5, p[2]]), hi = c.map((p) => [p[0], g + 7, p[2]]);
      b.ring(lo, C.stone); b.ring(hi, C.stone);
      for (let j = 0; j < 4; j++) { b.line(lo[j], hi[j], C.stone); b.quad(lo[j], lo[(j + 1) % 4], hi[(j + 1) % 4], hi[j]); }
      b.quad(...hi);
      // battlements and arrow-slit windows
      for (let j = 0; j < 4; j++) {
        const A = hi[j], B = hi[(j + 1) % 4], len = Math.hypot(B[0] - A[0], B[2] - A[2]);
        for (let t = 0.5; t < len - 0.5; t += 1.6) {
          const f = t / len, x = lerp(A[0], B[0], f), z = lerp(A[2], B[2], f), f2 = Math.min(1, (t + 0.8) / len);
          b.ring([[x, g + 7, z], [lerp(A[0], B[0], f2), g + 7, lerp(A[2], B[2], f2)], [lerp(A[0], B[0], f2), g + 7.8, lerp(A[2], B[2], f2)], [x, g + 7.8, z]], C.stone);
        }
        for (let t = 1.5; t < len - 1; t += 2.5) {
          const f = t / len, x = lerp(lo[j][0], lo[(j + 1) % 4][0], f), z = lerp(lo[j][2], lo[(j + 1) % 4][2], f);
          b.line([x, g + 2, z], [x, g + 3.4, z], C.dark); b.line([x, g + 4.6, z], [x, g + 6, z], C.dark);
        }
      }
    }, cols: [box4(c.map((p) => [p[0], p[2]]), g + 7.8)] });
    const g2 = G(-8, -10), m = [P(-12, -13, 0), P(-4, -13, 0), P(-4, -8, 0), P(-12, -8, 0)];
    items.push({ a: L(-8, -10.5), draw: (b) => {
      const lo = m.map((p) => [p[0], g2 - 0.5, p[2]]), hi = m.map((p) => [p[0], g2 + 3, p[2]]);
      b.ring(hi, C.stone); for (let j = 0; j < 4; j++) { b.line(lo[j], hi[j], C.stone); b.quad(lo[j], lo[(j + 1) % 4], hi[(j + 1) % 4], hi[j]); }
      // a vaulted roof
      let prev = null;
      for (let i = 0; i <= 6; i++) {
        const a = Math.PI * i / 6, vv = -13 + (1 - Math.cos(a)) * 2.5, y = g2 + 3 + Math.sin(a) * 1.5;
        const r0 = P(-12, vv, y), r1 = P(-4, vv, y);
        b.line(r0, r1, C.stone);
        if (prev) { b.line(prev[0], r0, C.stone); b.line(prev[1], r1, C.stone); b.quad(prev[0], prev[1], r1, r0); }
        prev = [r0, r1];
      }
    }, cols: [box4(m.map((p) => [p[0], p[2]]), g2 + 4.5)] });
  }
  // the flag in the middle of the parade ground
  {
    const g = G(0, 3), [x, z] = L(0, 3);
    items.push({ a: [x, z], draw: (b) => {
      b.line([x, g, z], [x, g + 18, z], C.white);
      const f = (du, dy) => P(du * 0.9, 3 + du * 0.3, g + 18 - dy);
      for (let k = 0; k < 4; k++) b.line(f(0, k * 0.5), f(4.5, k * 0.5 + 0.2), k % 2 ? C.white : C.flag);
      b.line(f(4.5, 0.2), f(4.5, 1.7), C.flag);
    }, cols: [{ x0: x - 0.3, z0: z - 0.3, x1: x + 0.3, z1: z + 0.3, top: g + 18 }] });
  }
  items.push({ a: L(0, -2), pickup: { id: `${F.id}:ammo`, x: L(0, -2)[0], z: L(0, -2)[1], type: 'ammo' } });
  items.push({ a: L(-8, -5), pickup: { id: `${F.id}:repair`, x: L(-8, -5)[0], z: L(-8, -5)[1], type: 'repair' } });
  F.items = items;
  return items;
}
function boxAt(P, u, v, hu, hv, y0, y1) {
  const a = P(u - hu, v - hv, 0), c = P(u + hu, v + hv, 0);
  return [Math.min(a[0], c[0]), y0, Math.min(a[2], c[2]), Math.max(a[0], c[0]), y1, Math.max(a[2], c[2]), C.stone];
}

// a cannon on a wooden carriage, its barrel out over the parapet
function cannonAt(items, P, u, v, ou, ov, top) {
  const Q = (a, s, y) => P(u + ou * a - ov * s, v + ov * a + ou * s, top + y);
  const [x, , z] = Q(0, 0, 0);
  items.push({ a: [x, z], draw: (b) => {
    const car = [Q(-1, -0.6, 0), Q(0.6, -0.6, 0), Q(0.6, 0.6, 0), Q(-1, 0.6, 0)], up = car.map((p) => [p[0], p[1] + 0.6, p[2]]);
    b.ring(up, C.dark); for (let j = 0; j < 4; j++) b.line(car[j], up[j], C.dark);
    for (const s of [-0.65, 0.65]) b.ring(circlePoly(0, 0, 0.35, 6).map(([p, q]) => Q(-0.3 + p, s, 0.35 + q)), C.dark);
    // the barrel: an 8-sided tube tapering to the muzzle
    const ring = (a, r) => Array.from({ length: 8 }, (_, i) => { const t = i / 8 * Math.PI * 2; return Q(a, Math.cos(t) * r, 0.95 + Math.sin(t) * r); });
    const r0 = ring(-1.2, 0.32), r1 = ring(1.0, 0.26), r2 = ring(2.0, 0.2);
    b.ring(r0, C.iron); b.ring(r1, C.iron); b.ring(r2, C.iron);
    for (let i = 0; i < 8; i++) { b.quad(r0[i], r0[(i + 1) % 8], r1[(i + 1) % 8], r1[i]); b.quad(r1[i], r1[(i + 1) % 8], r2[(i + 1) % 8], r2[i]); if (i % 2 === 0) { b.line(r0[i], r1[i], C.iron); b.line(r1[i], r2[i], C.iron); } }
    // a pyramid of cannonballs beside it
    for (const [a, s, y] of [[-0.6, 1.3, 0.15], [-0.2, 1.3, 0.15], [-0.4, 1.3, 0.45]]) b.ring(circlePoly(0, 0, 0.15, 6).map(([p, q]) => Q(a + p, s, y + q)), C.iron);
  } });
}

export function buildFort(world, b, out, F, x0, z0) {
  buildItems(world, b, out, fortItems(world, F), x0, z0);
  if (F.x >= x0 && F.x < x0 + CHUNK && F.z >= z0 && F.z < z0 + CHUNK) out.coastal.push({ id: F.id, name: F.name, kind: 'fort', x: F.x, z: F.z });
}

// =====================================================================
// Naval dockyards
// =====================================================================
const DC = new Map(), DS = new Map();
function dockChunk(world, cx, cz) {
  const x = cx * CHUNK + 50, z = cz * CHUNK + 50, c = world.coast(x, z);
  return c > -40 && c < 40 && world.density(x, z) < ZONE.SUBURB * 0.5 && world.cliffiness(x, z) < 0.5 && mainland(world, x, z);
}

// footprint, in the yard's frame (u along the quay, v out to sea)
const LAND = { u0: -235, u1: 235, v0: -165, v1: -16 };
const CARRIER = { us: -165, ub: 135, vc: 48 };
const PIER = { u0: 200, u1: 214, v1: 190 };

// Does a dockyard fit at chunk (cx, cz)? Cached; the contest is only among
// spots that fit (see fortSpot's TRAP)
function dockSpot(world, cx, cz) {
  const key = cx + ',' + cz;
  if (DS.has(key)) return DS.get(key);
  const D = dockChunk(world, cx, cz) ? fitDock(world, cx, cz) : null;
  DS.set(key, D);
  return D;
}

export function dockFor(world, cx, cz) {
  const key = cx + ',' + cz;
  if (DC.has(key)) return DC.get(key);
  let D = null;
  const v = rand2(cx, cz, world.seed, 141);
  if (dockSpot(world, cx, cz)) {
    D = dockSpot(world, cx, cz);
    for (let dx = -50; dx <= 50 && D; dx++) for (let dz = -50; dz <= 50; dz++) {
      if ((dx || dz) && rand2(cx + dx, cz + dz, world.seed, 141) > v && dockSpot(world, cx + dx, cz + dz)) { D = null; break; }
    }
  }
  DC.set(key, D);
  return D;
}

// Rules for the fit:
//  - everything that floats (carrier, pen, pier and submarines) has water at
//    least 3 m deep under it
//  - the yard behind the quay is reclaimed: wherever it's sea or low beach
//    it's a concrete platform 3 m above the water, so the coastline doesn't
//    have to be straight - but its back fence must stand on land, and it
//    keeps clear of towns, rivers and highways
//  - to find a fit the quay slides out and in, along the coast, and may be
//    built mirror-image (pen and pier swap ends)
function fitDock(world, cx, cz) {
  const x = cx * CHUNK + 50, z = cz * CHUNK + 50;
  let [nx, nz] = seaward(world, x, z);
  // square to the compass
  if (Math.abs(nx) > Math.abs(nz)) { nx = Math.sign(nx); nz = 0; } else { nz = Math.sign(nz); nx = 0; }
  for (const m of [1, -1]) for (const w of [0, -60, 60, -120, 120]) for (const s of [0, -20, 20, -40, 40, -60, 60]) {
    const tx = -nz * m, tz = nx * m;
    const ox = x + nx * s + tx * w, oz = z + nz * s + tz * w;
    const W = (u, v) => [ox + tx * u + nx * v, oz + tz * u + nz * v];
    const wet = (u, v) => world.coast(...W(u, v)) < -3;
    let ok = true;
    // the floating parts first (the most likely to fail)
    for (let u = CARRIER.us; u <= CARRIER.ub && ok; u += 25) for (const v of [28, 48, 68]) if (!wet(u, v)) { ok = false; break; }
    for (let v = 10; v <= 104 && ok; v += 15) for (const u of [-228, -205, -182]) if (!wet(u, v)) { ok = false; break; }
    for (let v = 20; v <= 150 && ok; v += 15) for (const u of [192, 221]) if (!wet(u, v)) { ok = false; break; }
    if (!ok) continue;
    for (let u = LAND.u0; u <= LAND.u1 && ok; u += 23.5) {
      if (world.coast(...W(u, LAND.v0)) < 2) { ok = false; break; }            // the back fence is on land
      for (let v = LAND.v0; v <= 0; v += 16.5) {
        const [px, pz] = W(u, v);
        if (world.density(px, pz) > 0 || nearHighway(px, pz, 60) || world.height(px, pz) > 40) { ok = false; break; }
        const r = world.river(px, pz);
        if (r && r.dist < r.half + 30) { ok = false; break; }
      }
    }
    if (!ok) continue;
    const name = NAMES[Math.floor(rand2(cx, cz, world.seed, 142) * NAMES.length)];
    return { id: `navy${cx},${cz}`, name: `${name} Naval Base`, x: ox, z: oz, nx, nz, tx, tz, cx, cz,
      bounds: box4([W(LAND.u0, LAND.v0), W(LAND.u1, LAND.v0), W(LAND.u0, PIER.v1), W(LAND.u1, PIER.v1)], 0) };
  }
  return null;
}

function dockItems(world, D) {
  if (D.items) return D.items;
  const items = [];
  const L = (u, v) => [D.x + D.tx * u + D.nx * v, D.z + D.tz * u + D.nz * v];
  const P = (u, v, y) => { const [x, z] = L(u, v); return [x, y, z]; };
  // the yard's ground: the land, or the reclaimed platform at 3 m
  const G = (u, v) => Math.max(3, world.height(...L(u, v)));
  const R = (u0, v0, u1, v1, top, extra = {}) => box4([L(u0, v0), L(u1, v1)], top, extra);
  // a box in the yard's frame (axis-aligned in the world: the frame is square)
  const solid = (b, u0, v0, u1, v1, y0, y1, col, faces = true) => { const r = R(u0, v0, u1, v1, 0); b.box(r.x0, y0, r.z0, r.x1, y1, r.z1, col, faces); };
  const add = (u, v, draw, cols, extra = {}) => items.push({ a: L(u, v), draw, cols, ...extra });
  let vid = 0, pid = 0;
  const vehicle = (type, u, v, du, dv, col = null, deck = null) => {
    const [x, z] = L(u, v), [x2, z2] = L(u + du, v + dv);
    const rec = makeVehicle(`${D.id}:v${vid++}`, type, x, z, Math.atan2(x2 - x, z2 - z), col, true);
    rec.deck = deck ?? G(u, v);          // on the deck, the land or the platform
    items.push({ a: [x, z], vehicle: rec });
  };
  const pickup = (u, v, type) => { const [x, z] = L(u, v); items.push({ a: [x, z], pickup: { id: `${D.id}:p${pid++}`, x, z, y: G(u, v), type } }); };

  // ---- the quay along the water's edge, and the reclaimed platform: solid
  // concrete from the sea bed, a floor at 3 m, wherever the ground is lower
  for (let u = LAND.u0; u < LAND.u1; u += 20) for (let v = LAND.v0; v < 0; v += 16.5) {
    const v1 = Math.min(0, v + 16.5), quay = v1 === 0;
    let low = quay;
    for (const [a, c] of [[0, 0], [20, 0], [0, v1 - v], [20, v1 - v], [10, (v1 - v) / 2]]) if (world.height(...L(u + a, v + c)) < 3.2) low = true;
    if (!low) continue;
    add(u + 10, (v + v1) / 2, (b) => {
      solid(b, u, v, u + 20, v1, -6, 3, C.concrete);
      if (quay) {
        b.line(P(u, -0.5, 3.05), P(u + 20, -0.5, 3.05), C.yellow);                       // edge line
        for (const du of [5, 15]) b.prism(circlePoly(...L(u + du, -1.2), 0.35, 6), 3, 3.8, C.iron);   // bollards
      }
    }, [R(u, v, u + 20, v1, 3, { floor: true })]);
  }
  // ---- the pier with the submarines
  for (let v = 0; v < PIER.v1; v += 19) {
    add(207, v + 9.5, (b) => {
      solid(b, PIER.u0, v, PIER.u1, v + 19, -6, 3, C.concrete);
      for (const u of [PIER.u0 + 0.6, PIER.u1 - 0.6]) b.prism(circlePoly(...L(u, v + 9), 0.35, 6), 3, 3.8, C.iron);
    }, [R(PIER.u0, v, PIER.u1, v + 19, 3, { floor: true })]);
  }
  submarine(items, P, L, R, 192.5, 20, 130);
  submarine(items, P, L, R, 221.5, 40, 150);

  // ---- the submarine pen: three concrete walls and a thick roof over two bays
  {
    const u0 = -232, u1 = -178, v0 = 4, v1 = 104, roof = 15;
    for (const [a0, a1] of [[u0, u0 + 4], [-207, -203], [u1 - 4, u1]]) {
      for (let v = v0; v < v1; v += 20) add((a0 + a1) / 2, v + 10, (b) => solid(b, a0, v, a1, v + 20, -6, roof, C.concrete), [R(a0, v, a1, v + 20, roof)]);
    }
    for (let v = v0; v < v1; v += 20) {
      add((u0 + u1) / 2, v + 10, (b) => {
        solid(b, u0, v, u1, v + 20, roof, roof + 4, C.concrete);
        for (const u of [-224, -214, -196, -186]) b.line(P(u, v, roof + 4.05), P(u, v + 20, roof + 4.05), C.fence);   // roof ribs
      }, [R(u0, v, u1, v + 20, roof + 4, { floor: true })]);
    }
    add((u0 + u1) / 2, v1, (b) => {
      // the sea doors, raised, and the bay numbers
      for (const [a0, a1] of [[u0 + 4, -207], [-203, u1 - 4]]) {
        b.ring([P(a0, v1, roof - 1), P(a1, v1, roof - 1), P(a1, v1, roof), P(a0, v1, roof)], C.yellow);
        for (let u = a0 + 2; u < a1; u += 3) b.line(P(u, v1, roof - 1), P(u + 1.5, v1, roof), C.yellow);
      }
    });
    submarine(items, P, L, R, -219.5, 20, 100);
    submarine(items, P, L, R, -190.5, 10, 95);
  }

  // ---- the aircraft carrier
  carrier(items, P, L, R, vehicle);
  // the gangway: steps along the ship's side up to the flight deck
  {
    const n = 38, rise = 17 / n, tread = 0.7, u0 = -62;
    for (let k = 0; k < n; k++) {
      const u = u0 + k * tread, top = 3 + (k + 1) * rise;
      add(u + tread / 2, 5, (b) => {
        b.ring([P(u, 2, top), P(u + tread, 2, top), P(u + tread, 8, top), P(u, 8, top)], C.white);
        if (k % 4 === 0) { b.line(P(u, 2, top), P(u, 2, top + 1.1), C.white); b.line(P(u, 8, top), P(u, 8, top + 1.1), C.white); }
        b.line(P(u, 2, top + 1.1), P(u + tread, 2, top + 1.1 + rise), C.white);
        b.line(P(u, 8, top + 1.1), P(u + tread, 8, top + 1.1 + rise), C.white);
        b.quad(P(u, 2, top), P(u + tread, 2, top), P(u + tread, 8, top), P(u, 8, top));
      }, [R(u, 2, u + tread, 8, top, { floor: true, stair: true })]);
    }
    const ue = u0 + n * tread;
    add(ue + 3, 14, (b) => {
      b.ring([P(ue, 2, 20), P(ue + 6, 2, 20), P(ue + 6, 27, 20), P(ue, 27, 20)], C.white);
      b.quad(P(ue, 2, 20), P(ue + 6, 2, 20), P(ue + 6, 27, 20), P(ue, 27, 20));
      for (const u of [ue, ue + 6]) b.line(P(u, 2, 21.1), P(u, 27, 21.1), C.white);
    }, [R(ue, 2, ue + 6, 27, 20, { floor: true })]);
  }

  // ---- gantry cranes on the quay, booms out over the water
  for (const u of [150, 178]) stsCrane(add, P, R, u);

  // ---- behind the fence
  fence(items, P, L, R, G);
  const bld = (u0, v0, u1, v1, h, col, deco) => {
    const g = Math.min(G(u0, v0), G(u1, v0), G(u1, v1), G(u0, v1));
    add((u0 + u1) / 2, (v0 + v1) / 2, (b) => { solid(b, u0, v0, u1, v1, g - 1, g + h, col); if (deco) deco(b, g); }, [R(u0, v0, u1, v1, g + h)]);
    return g;
  };
  // the road from the gate to the quay
  add(0, -90, (b) => {
    b.decals(true);
    for (let v = -165; v < -15; v += 25) {
      const q = [P(-5, v, 0), P(5, v, 0), P(5, v + 25, 0), P(-5, v + 25, 0)].map((p) => [p[0], Math.max(3, world.height(p[0], p[2])) + 0.1, p[2]]);
      b.quad(...q);
    }
    b.decals(false);
  });
  // headquarters: four floors of lit glass, flags in front
  bld(-75, -135, -20, -108, 16, C.hq, (b, g) => {
    for (let k = 1; k < 4; k++) b.rect(...[R(-75, -135, -20, -108, 0)].map((r) => [r.x0 - 0.05, g + k * 4, r.z0 - 0.05, r.x1 + 0.05, r.z1 + 0.05])[0], C.hq);
    b.mat = SURF.LIT;
    for (let k = 0; k < 4; k++) for (let u = -72; u < -24; u += 4) b.quad(P(u, -108 + 0.1, g + k * 4 + 1), P(u + 2.6, -108 + 0.1, g + k * 4 + 1), P(u + 2.6, -108 + 0.1, g + k * 4 + 3), P(u, -108 + 0.1, g + k * 4 + 3));
    b.mat = SURF.NONE;
    for (const u of [-60, -47, -34]) { b.line(P(u, -100, g), P(u, -100, g + 12), C.white); b.line(P(u, -100, g + 12), P(u + 3, -100, g + 11), C.flag); b.line(P(u, -100, g + 11), P(u + 3, -100, g + 11), C.flag); }
  });
  // barracks
  for (const v of [-150, -128]) bld(30, v, 85, v + 12, 7, C.army, (b, g) => {
    const r = R(30, v, 85, v + 12, 0);
    b.gable(r.x0, g + 7, r.z0, r.x1, r.z1, 2.5, C.army);
    for (let u = 33; u < 84; u += 4) for (const vv of [v, v + 12]) b.ring([P(u, vv, g + 2), P(u + 1.4, vv, g + 2), P(u + 1.4, vv, g + 4), P(u, vv, g + 4)], C.glass);
  });
  // two arched warehouses
  for (const [u0, u1, v0, v1] of [[-205, -140, -100, -55], [-125, -85, -70, -35]]) {
    const g = Math.min(G(u0, v0), G(u1, v1));
    add((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
      solid(b, u0, v0, u1, v1, g - 1, g + 6, C.concrete);
      let prev = null;
      for (let i = 0; i <= 8; i++) {
        const a = Math.PI * i / 8, v = lerp(v0, v1, (1 - Math.cos(a)) / 2), y = g + 6 + Math.sin(a) * (v1 - v0) * 0.25;
        const r0 = P(u0, v, y), r1 = P(u1, v, y);
        b.line(r0, r1, C.concrete);
        if (prev) { b.line(prev[0], r0, C.concrete); b.line(prev[1], r1, C.concrete); b.quad(prev[0], prev[1], r1, r0); }
        prev = [r0, r1];
      }
      b.ring([P(u0 + 5, v1, g), P(u1 - 5, v1, g), P(u1 - 5, v1, g + 5.5), P(u0 + 5, v1, g + 5.5)], C.yellow);
    }, [R(u0, v0, u1, v1, g + 6 + (v1 - v0) * 0.25)]);
  }
  // the fuel tank farm
  for (const [u, v] of [[125, -140], [150, -140], [125, -115], [150, -115]]) {
    const g = G(u, v), [x, z] = L(u, v);
    add(u, v, (b) => {
      b.prism(circlePoly(x, z, 8, 14), g - 0.5, g + 11, C.tank, true, 1);
      b.ring(circlePoly(x, z, 8.05, 14).map(([p, q]) => [p, g + 5.5, q]), C.red);
      b.cone(x, g + 11, z, 8, 1.6, 14, C.tank);
      for (let k = 0; k < 6; k++) { const a = k / 6 * Math.PI * 2; b.line([x + Math.cos(a) * 8.1, g, z + Math.sin(a) * 8.1], [x + Math.cos(a + 0.6) * 8.1, g + 11, z + Math.sin(a + 0.6) * 8.1], C.fence); }
    }, [{ x0: x - 8, z0: z - 8, x1: x + 8, z1: z + 8, top: g + 12.6 }]);
  }
  // the radar mast (the dish turns)
  {
    const g = G(215, -60), [x, z] = L(215, -60);
    add(215, -60, (b) => {
      for (let k = 0; k < 4; k++) { const a = k / 4 * Math.PI * 2 + 0.78; b.line([x + Math.cos(a) * 3, g, z + Math.sin(a) * 3], [x + Math.cos(a) * 0.8, g + 30, z + Math.sin(a) * 0.8], C.radar); }
      for (let y = g + 5; y < g + 30; y += 5) { const r = 3 - (y - g) / 30 * 2.2; b.rect(x - r * 0.7, y, z - r * 0.7, x + r * 0.7, z + r * 0.7, C.radar); }
    }, [{ x0: x - 2.2, z0: z - 2.2, x1: x + 2.2, z1: z + 2.2, top: g + 30 }], { spinner: { kind: 'radar', x, y: g + 31, z, r: 5 } });
  }
  // helipads with helicopters, a fuel point, and the army's vehicles
  for (const [u, type] of [[100, 'gunship'], [135, 'heli']]) {
    const g = G(u, -60), [x, z] = L(u, -60);
    add(u, -60, (b) => {
      b.ring(circlePoly(x, z, 9, 18).map(([p, q]) => [p, g + 0.15, q]), C.white);
      b.line(P(u - 3, -63, g + 0.15), P(u - 3, -57, g + 0.15), C.white); b.line(P(u + 3, -63, g + 0.15), P(u + 3, -57, g + 0.15), C.white); b.line(P(u - 3, -60, g + 0.15), P(u + 3, -60, g + 0.15), C.white);
    });
    vehicle(type, u, -60, 0, -1, type === 'heli' ? 0xe8f0ff : null);
  }
  {
    const [x, z] = L(118, -40), g = G(118, -40);
    add(118, -40, (b) => b.box(x - 0.4, g, z - 0.4, x + 0.4, g + 1.8, z + 0.4, C.yellow), null, { station: { x, z, r: 12 } });
  }
  for (let k = 0; k < 5; k++) vehicle(k % 2 ? 'armoured' : 'truck', -12 - k * 9, -75, 0, 1);
  pickup(-40, -95, 'ammo'); pickup(110, -40, 'repair'); pickup(20, -5, 'ammo');
  D.items = items;
  return items;
}

// A ship-to-shore container crane, built to look like it holds its load.
// Rules (a real one's shape):
//  - two rails along the quay (v -14 landside, v -2 waterside); on each rail
//    two legs 16 m apart joined at the foot by a sill beam on wheeled bogies,
//    so lorries drive along the quay between the rails, under the portal
//  - legs are box sections, 2 m square at the foot tapering to 1.4 m, with
//    stiffening bands, X-braced in the plane of their rail
//  - heavy box girders across the tops of the legs; an A-frame above, with
//    stays down to the boom; the boom is a trussed girder reaching 58 m out
//    over the water and 32 m back (the back reach carries the machinery house)
//  - the trolley runs under the boom with the driver's cab (lit) below it,
//    hoist ropes down to the spreader and a container on it
function stsCrane(add, P, R, u) {
  const Y = 3, top = 31, gy = top + 1.3;                  // quay, tops of the legs, portal girders
  const legs = [[-8, -14], [8, -14], [-8, -2], [8, -2]];
  add(u, -8, (b) => {
    const K = C.crane, D = C.dark;
    for (const [du, dv] of legs) {
      b.beam(P(u + du, dv, Y + 1.5), P(u + du, dv, top), 2.0, K, 1.4);
      for (let y = Y + 5; y < top - 1; y += 5) {
        const w = 2.0 - (y - Y - 1.5) / (top - Y - 1.5) * 0.6 + 0.25;
        b.beam(P(u + du, dv, y), P(u + du, dv, y + 0.35), w, K);                      // stiffening bands
      }
      // the bogie under the leg: a frame and four wheels on the rail
      b.beam(P(u + du - 2.2, dv, Y + 0.75), P(u + du + 2.2, dv, Y + 0.75), 1.0, D);
      for (let k = 0; k < 4; k++) {
        const wu = u + du - 1.65 + k * 1.1;
        for (const side of [-0.55, 0.55]) b.ring(circlePoly(0, 0, 0.42, 8).map(([p, q]) => P(wu + p, dv + side, Y + 0.42 + q)), D);
      }
    }
    for (const dv of [-14, -2]) {
      b.line(P(u - 16, dv, Y + 0.05), P(u + 16, dv, Y + 0.05), C.fence);                // the rail
      b.beam(P(u - 9, dv, Y + 1.25), P(u + 9, dv, Y + 1.25), 1.2, K);                  // sill beam
      // X-bracing between the two legs on this rail, and a mid-height tie
      b.beam(P(u - 7.2, dv, Y + 3), P(u + 7.2, dv, top - 3), 0.6, K);
      b.beam(P(u + 7.2, dv, Y + 3), P(u - 7.2, dv, top - 3), 0.6, K);
      b.beam(P(u - 7.4, dv, 17), P(u + 7.4, dv, 17), 0.9, K);
      b.beam(P(u - 9.2, dv, gy), P(u + 9.2, dv, gy), 2.4, K);                          // portal girder
    }
    for (const du of [-8, 8]) b.beam(P(u + du, -15.5, gy), P(u + du, -0.5, gy), 2.6, K);   // girders landside to waterside
    // posts up to the boom
    for (const du of [-3, 3]) for (const dv of [-14, -2]) b.beam(P(u + du, dv, gy + 1.2), P(u + du, dv, 35), 0.8, K);
    // the boom: two box chords below, lighter chords above, trussed between
    const v0 = -32, v1 = 58;
    for (const du of [-3, 3]) {
      b.beam(P(u + du, v0, 35.5), P(u + du, v1, 35.5), 1.1, K);
      b.beam(P(u + du, v0, 39.5), P(u + du, v1 - 6, 39.5), 0.6, K);
      for (let v = v0; v < v1 - 6; v += 5) {
        b.line(P(u + du, v, 35.5), P(u + du, v, 39.5), K);
        b.line(P(u + du, v, 35.5), P(u + du, v + 5, 39.5), K);
      }
      b.line(P(u + du, v1 - 6, 39.5), P(u + du, v1, 35.5), K);
    }
    for (let v = v0; v <= v1; v += 10) { b.line(P(u - 3, v, 35.5), P(u + 3, v, 35.5), K); b.line(P(u - 3, v, 39.5), P(u + 3, v, 39.5), K); }
    // the A-frame, and the stays from its head to the boom
    const head = (du) => P(u + du, -8, 58);
    for (const du of [-1.2, 1.2]) {
      b.beam(P(u + Math.sign(du) * 8, -14, gy + 1.2), head(du), 1.2, K, 0.9);
      b.beam(P(u + Math.sign(du) * 8, -2, gy + 1.2), head(du), 1.2, K, 0.9);
      for (const [v, h] of [[22, 39.5], [46, 39.5], [-30, 39.5]]) {
        b.line(head(du), P(u + Math.sign(du) * 3, v, h), C.fence);
        b.line(head(du * 0.8), P(u + Math.sign(du) * 2.8, v, h), C.fence);
      }
    }
    b.beam(head(-1.6), head(1.6), 1.1, K);
    b.line(P(u, -8, 58.6), P(u, -8, 60), C.red);                                         // warning light
    // the machinery house on the back reach
    {
      const r = R(u - 4.2, -32, u + 4.2, -21, 0);
      b.box(r.x0, 40.1, r.z0, r.x1, 45, r.z1, C.white);
      for (let v = -30; v < -22; v += 2) b.line(P(u + 4.25, v, 41.5), P(u + 4.25, v, 43.5), C.fence);
    }
    // the trolley, the driver's cab under it, ropes, spreader and a container
    {
      const tr = R(u - 3.6, 10, u + 3.6, 14.5, 0);
      b.box(tr.x0, 33.6, tr.z0, tr.x1, 35, tr.z1, K);
      const cab = R(u - 1.2, 10.5, u + 1.6, 13, 0);
      b.mat = SURF.LIT; b.box(cab.x0, 31, cab.z0, cab.x1, 33.6, cab.z1, C.glass); b.mat = SURF.NONE;
      for (const du of [-2, 2]) for (const dv of [10.8, 13.7]) b.line(P(u + du, dv, 33.6), P(u + du, dv, 12.6), C.fence);
      const sp = R(u - 3.1, 10.5, u + 3.1, 14, 0);
      b.box(sp.x0, 12, sp.z0, sp.x1, 12.6, sp.z1, K, false);
      const ct = R(u - 3, 10.6, u + 3, 13.9, 0);
      b.box(ct.x0, 9.4, ct.z0, ct.x1, 12, ct.z1, C.red);
      for (let k = 1; k < 10; k++) { const uu = u - 3 + k * 0.6; b.line(P(uu, 10.55, 9.5), P(uu, 10.55, 11.9), C.red); }
    }
  }, [...legs.map(([du, dv]) => R(u + du - 1, dv - 1, u + du + 1, dv + 1, gy + 1.2)),
    R(u - 9, -14.6, u + 9, -13.4, Y + 1.85), R(u - 9, -2.6, u + 9, -1.4, Y + 1.85)]);
}

// the perimeter fence (3.2 m, posts every 4 m on the ground), with a gap
// for the road, a gatehouse and a raised barrier
function fence(items, P, L, R, G) {
  const { u0, u1, v0, v1 } = LAND;
  const runs = [[u0, v0, -6, v0], [6, v0, u1, v0], [u0, v0, u0, v1], [u1, v0, u1, v1]];
  for (const [ua, va, ub, vb] of runs) {
    const len = Math.hypot(ub - ua, vb - va), n = Math.ceil(len / 20);
    for (let i = 0; i < n; i++) {
      const pa = [lerp(ua, ub, i / n), lerp(va, vb, i / n)], pb = [lerp(ua, ub, (i + 1) / n), lerp(va, vb, (i + 1) / n)];
      const pts = Array.from({ length: 6 }, (_, k) => { const u = lerp(pa[0], pb[0], k / 5), v = lerp(pa[1], pb[1], k / 5); return P(u, v, G(u, v)); });
      const top = Math.max(...pts.map((p) => p[1])) + 3.2;
      items.push({ a: L((pa[0] + pb[0]) / 2, (pa[1] + pb[1]) / 2), draw: (b) => {
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k];
          b.line(p, [p[0], p[1] + 3.2, p[2]], C.fence);
          if (k) for (const h of [1.6, 3.2]) b.line([pts[k - 1][0], pts[k - 1][1] + h, pts[k - 1][2]], [p[0], p[1] + h, p[2]], C.fence);
        }
      }, cols: [box4([L(pa[0] - 0.2, pa[1] - 0.2), L(pb[0] + 0.2, pb[1] + 0.2)], top)] });
    }
  }
  const g = G(14, v0 + 5);
  items.push({ a: L(14, v0 + 5), draw: (b) => {
    const r = R(9, v0 + 2, 19, v0 + 8, 0);
    b.box(r.x0, g - 0.5, r.z0, r.x1, g + 3.5, r.z1, C.hq);
    b.box(r.x0 - 0.5, g + 3.5, r.z0 - 0.5, r.x1 + 0.5, g + 4, r.z1 + 0.5, C.hq);
    b.line(P(6, v0 + 1, g + 1.1), P(0, v0 + 1, g + 6), C.red);
  }, cols: [R(9, v0 + 2, 19, v0 + 8, g + 4)] });
}

// ---------------------------------------------------------------- the carrier
// 300 m long, bow towards +u, moored with its hull 25 m off the quay. Hull
// sections every 15 m (waterline, knuckle, flight deck), the flight deck
// with an angled landing area towards the quay side, catapults at the bow,
// the island on the sea side with radars, parked jets and two helicopters.
function carrier(items, P, L, R, vehicle) {
  const { us, ub, vc } = CARRIER, len = ub - us, DECK = 20;
  const hb = (t) => (t < 0.72 ? 17 : 17 * Math.sqrt(Math.max(0, 1 - ((t - 0.72) / 0.28) ** 2)));
  const dw = (t) => (t < 0.8 ? 21 : lerp(21, 7, (t - 0.8) / 0.2));
  const stations = [];
  for (let u = us; u <= ub + 0.01; u += 15) stations.push(u);
  for (let i = 0; i < stations.length - 1; i++) {
    const ua = stations[i], ubb = stations[i + 1], ta = (ua - us) / len, tb = (ubb - us) / len;
    const sec = (u, t) => ({
      wl: [P(u, vc - hb(t), 0.2), P(u, vc + hb(t), 0.2)],
      kn: [P(u, vc - Math.max(hb(t), 1) - 2, 13), P(u, vc + Math.max(hb(t), 1) + 2, 13)],
      dk: [P(u, vc - dw(t), DECK), P(u, vc + dw(t), DECK)],
    });
    const A = sec(ua, ta), B = sec(ubb, tb);
    items.push({ a: L((ua + ubb) / 2, vc), draw: (b) => {
      for (const s of [0, 1]) {
        for (const k of ['wl', 'kn', 'dk']) b.line(A[k][s], B[k][s], k === 'dk' ? C.navy : C.navy);
        b.quad(A.wl[s], B.wl[s], B.kn[s], A.kn[s]); b.quad(A.kn[s], B.kn[s], B.dk[s], A.dk[s]);
        if (i === 0) { b.line(A.wl[s], A.kn[s], C.navy); b.line(A.kn[s], A.dk[s], C.navy); }
        b.line(B.wl[s], B.kn[s], C.navy); b.line(B.kn[s], B.dk[s], C.navy);
      }
      b.quad(A.dk[0], B.dk[0], B.dk[1], A.dk[1]);
      if (i === 0) { b.quad(A.wl[0], A.wl[1], A.kn[1], A.kn[0]); b.quad(A.kn[0], A.kn[1], A.dk[1], A.dk[0]); }
      // a gallery of portholes along the hangar deck
      for (const s of [0, 1]) for (let f = 0.2; f < 1; f += 0.2) {
        const p = [lerp(A.kn[s][0], B.kn[s][0], f), 9, lerp(A.kn[s][2], B.kn[s][2], f)];
        b.line(p, [p[0], 10.2, p[2]], C.glass);
      }
    }, cols: [R(ua, vc - dw(ta), ubb, vc + dw(ta), DECK, { floor: true })] });
  }
  // the bow: the deck edges meet at a point
  items.push({ a: L(ub - 2, vc), draw: (b) => {
    const tip = P(ub + 6, vc, DECK), w = dw(1);
    b.line(P(ub, vc - w, DECK), tip, C.navy); b.line(P(ub, vc + w, DECK), tip, C.navy);
    b.tri(P(ub, vc - w, DECK), P(ub, vc + w, DECK), tip);
    b.line(tip, P(ub + 1, vc, 0.2), C.navy);
    b.tri(P(ub, vc - w, DECK), tip, P(ub + 1, vc, 0.2)); b.tri(P(ub, vc + w, DECK), tip, P(ub + 1, vc, 0.2));
  } });
  // the angled deck: a sponson out over the quay side
  {
    const a0 = us + 40, a1 = us + 180;
    items.push({ a: L((a0 + a1) / 2, vc - 26), draw: (b) => {
      const q = [P(a0, vc - 21, DECK), P(a1, vc - 21, DECK), P(a1 - 20, vc - 31, DECK), P(a0 + 25, vc - 31, DECK)];
      b.ring(q, C.navy); b.quad(...q);
      for (const [p, k] of [[q[2], 0.6], [q[3], 0.6]]) b.line(p, [p[0], DECK - 6, p[2]], C.navy);
    }, cols: [R(a0 + 10, vc - 31, a1 - 10, vc - 21, DECK, { floor: true })] });
  }
  // flight deck markings: the angled landing strip, the centreline, catapults, lifts
  items.push({ a: L(us + 100, vc), draw: (b) => {
    const y = DECK + 0.08;
    const ang = (t, off) => P(lerp(us + 15, us + 200, t), lerp(vc + 4, vc - 24, t) + off, y);
    for (const off of [-10, 10]) b.line(ang(0, off), ang(1, off), C.mark);
    for (let t = 0; t < 1; t += 0.06) b.line(ang(t, 0), ang(t + 0.03, 0), C.yellow);
    for (const t of [0.15, 0.2, 0.25, 0.3]) b.line(ang(t, -8), ang(t, 8), C.red);                         // arrestor wires
    for (let u = us + 200; u < ub - 10; u += 8) b.line(P(u, vc, y), P(u + 4, vc, y), C.yellow);          // centreline
    for (const dv of [-6, 6]) b.line(P(ub - 95, vc + dv, y), P(ub - 8, vc + dv + dv * 0.3, y), C.mark);    // catapults
    for (const [u0, s] of [[us + 120, 1], [us + 150, 1], [us + 60, -1]]) b.ring([P(u0, vc + s * 21, y), P(u0 + 16, vc + s * 21, y), P(u0 + 16, vc + s * 9, y), P(u0, vc + s * 9, y)], C.mark);
    // the hull number at the bow
    const n = (u, v) => P(u, v, y);
    const U = ub - 40, V = vc - 3;
    b.line(n(U, V), n(U + 6, V), C.mark); b.line(n(U + 6, V), n(U + 6, V + 4), C.mark); b.line(n(U + 6, V + 4), n(U, V + 4), C.mark); b.line(n(U, V + 4), n(U, V), C.mark); b.line(n(U + 3, V), n(U + 3, V + 4), C.mark);
    b.line(n(U - 3, V), n(U - 3, V + 4), C.mark); b.line(n(U - 3, V + 4), n(U - 9, V + 4), C.mark); b.line(n(U - 9, V + 4), n(U - 9, V), C.mark); b.line(n(U - 9, V), n(U - 6, V), C.mark); b.line(n(U - 6, V), n(U - 6, V + 4), C.mark);
  } });
  // the island: three tiers of superstructure, lit bridge windows, a mast
  {
    const i0 = us + 168, i1 = us + 200, v0 = vc + 12, v1 = vc + 21;
    items.push({ a: L((i0 + i1) / 2, (v0 + v1) / 2), draw: (b) => {
      const tier = (a0, a1, w0, w1, y0, y1) => { const r = R(a0, w0, a1, w1, 0); b.box(r.x0, y0, r.z0, r.x1, y1, r.z1, C.navy); };
      tier(i0, i1, v0, v1, DECK, DECK + 12);
      tier(i0 + 4, i1 - 3, v0 + 1, v1 - 1, DECK + 12, DECK + 19);
      tier(i0 + 9, i1 - 8, v0 + 2, v1 - 2, DECK + 19, DECK + 23);
      b.mat = SURF.LIT;
      for (let u = i0 + 4.5; u < i1 - 3.5; u += 2) b.quad(P(u, v0 + 0.9, DECK + 16), P(u + 1.4, v0 + 0.9, DECK + 16), P(u + 1.4, v0 + 0.9, DECK + 18), P(u, v0 + 0.9, DECK + 18));
      b.mat = SURF.NONE;
      for (let y = DECK + 3; y < DECK + 11; y += 3) b.line(P(i0, v0 - 0.05, y), P(i1, v0 - 0.05, y), C.glass);
      // the funnel and the lattice mast
      const fr = R(i1 - 7, v0 + 2, i1 - 2, v1 - 2, 0); b.box(fr.x0, DECK + 19, fr.z0, fr.x1, DECK + 26, fr.z1, C.navy);
      const [mx, , mz] = P((i0 + i1) / 2, (v0 + v1) / 2, 0);
      for (const [dx, dz] of [[-1.5, -1.5], [1.5, -1.5], [1.5, 1.5], [-1.5, 1.5]]) b.line([mx + dx, DECK + 23, mz + dz], [mx, DECK + 40, mz], C.radar);
      for (const y of [DECK + 28, DECK + 33]) b.rect(mx - 1.2, y, mz - 1.2, mx + 1.2, mz + 1.2, C.radar);
      b.line([mx, DECK + 40, mz], [mx, DECK + 46, mz], C.red);
      // the big flat radar panels on the island's faces
      b.ring([P(i0 + 2, v0 - 0.1, DECK + 8), P(i0 + 7, v0 - 0.1, DECK + 8), P(i0 + 7, v0 - 0.1, DECK + 12), P(i0 + 2, v0 - 0.1, DECK + 12)], C.radar);
      b.line(P(i0 + 2, v0 - 0.1, DECK + 8), P(i0 + 7, v0 - 0.1, DECK + 12), C.radar);
    }, cols: [R(i0, v0, i1, v1, DECK + 26)], spinner: { kind: 'radar', x: P((i0 + i1) / 2, (v0 + v1) / 2, 0)[0], y: DECK + 36, z: P((i0 + i1) / 2, (v0 + v1) / 2, 0)[2], r: 3.5 } });
  }
  // jets parked along the deck edges, noses angled in
  const jets = [[us + 205, vc + 16, 1], [us + 222, vc + 16, 1], [us + 239, vc + 16, 1], [us + 256, vc + 15, 1], [us + 30, vc + 15, 1], [us + 47, vc + 15, 1], [us + 64, vc + 15, 1], [us + 150, vc - 15, -1], [us + 190, vc - 15, -1]];
  for (const [u, v, s] of jets) jet(items, P, L, R, u, v, s, DECK);
  vehicle('gunship', us + 90, vc + 12, 0, -1, null, DECK);
  vehicle('gunship', us + 108, vc + 12, 0, -1, null, DECK);
}

// a fighter jet, parked: fuselage, a cockpit canopy, swept wings, twin fins
function jet(items, P, L, R, u, v, s, deck) {
  // nose points into the deck (towards the centreline) at 45 degrees
  const fa = [0.7, -0.7 * s], fs = [0.7 * s, 0.7];
  const Q = (a, sd, y) => P(u + fa[0] * a + fs[0] * sd, v + fa[1] * a + fs[1] * sd, deck + y);
  items.push({ a: L(u, v), draw: (b) => {
    const ring = (a, r, h) => Array.from({ length: 6 }, (_, i) => { const t = i / 6 * Math.PI * 2; return Q(a, Math.cos(t) * r, h + Math.sin(t) * r * 0.8); });
    const st = [ring(-7, 0.6, 2), ring(-3, 1.0, 2), ring(4, 0.9, 2), ring(7, 0.35, 2)];
    for (let k = 0; k < st.length; k++) {
      b.ring(st[k], C.jet);
      if (k) for (let i = 0; i < 6; i++) { b.quad(st[k - 1][i], st[k - 1][(i + 1) % 6], st[k][(i + 1) % 6], st[k][i]); if (i % 2 === 0) b.line(st[k - 1][i], st[k][i], C.jet); }
    }
    const nose = Q(9, 0, 1.9);
    for (let i = 0; i < 6; i++) { b.line(st[3][i], nose, C.jet); b.tri(st[3][i], st[3][(i + 1) % 6], nose); }
    b.ring([Q(2, -0.5, 2.8), Q(5, -0.4, 2.6), Q(5, 0.4, 2.6), Q(2, 0.5, 2.8)], C.glass);                     // canopy
    for (const sd of [-1, 1]) {
      const w = [Q(1, sd * 0.9, 1.9), Q(-4.5, sd * 0.9, 1.9), Q(-5.5, sd * 5.5, 1.8), Q(-3.5, sd * 5.5, 1.8)];
      b.ring(w, C.jet); b.quad(...w);
      const fin = [Q(-6, sd * 0.8, 2.4), Q(-3.5, sd * 0.8, 2.4), Q(-5.6, sd * 1.4, 5), Q(-6.8, sd * 1.4, 5)];
      b.ring(fin, C.jet); b.quad(...fin);
      b.line(Q(1, sd * 0.6, 1.4), Q(1, sd * 0.6, 0), C.fence);
    }
    b.line(Q(6, 0, 1.4), Q(6, 0, 0), C.fence);
  }, cols: [box4([L(u - 3.5, v - 3.5), L(u + 3.5, v + 3.5)], deck + 3)] });
}

// A submarine moored along v (from v0 to v1) at u, mostly under water: the
// casing above the waterline, the sail with its planes, the rudder fin, and
// a row of missile hatches. The pen's two boats are the same model.
function submarine(items, P, L, R, u, v0, v1) {
  const len = v1 - v0, B = 5.5, Hc = 3.2;
  const prof = (t) => Math.sqrt(Math.max(0, 1 - Math.pow(2 * t - 1, 6)));
  const st = [];
  for (let k = 0; k <= 16; k++) st.push(k / 16);
  for (let k = 0; k < st.length - 1; k++) {
    const ta = st[k], tb = st[k + 1], va = lerp(v0, v1, ta), vb = lerp(v0, v1, tb);
    const sec = (v, t) => { const p = prof(t); return [P(u - B * p, v, 0.15), P(u - B * p * 0.75, v, Hc * p * 0.75), P(u, v, Hc * p + 0.15), P(u + B * p * 0.75, v, Hc * p * 0.75), P(u + B * p, v, 0.15)]; };
    const A = sec(va, ta), Bs = sec(vb, tb);
    items.push({ a: L(u, (va + vb) / 2), draw: (b) => {
      for (let i = 0; i < 5; i++) b.line(A[i], Bs[i], C.sub);
      for (let i = 0; i < 4; i++) { b.quad(A[i], Bs[i], Bs[i + 1], A[i + 1]); b.line(Bs[i], Bs[i + 1], C.sub); }
    }, cols: [R(u - B * prof((ta + tb) / 2), va, u + B * prof((ta + tb) / 2), vb, Hc * prof((ta + tb) / 2) + 0.15, { floor: true })] });
  }
  // the sail (fin) a quarter of the way back from the bow end, with planes
  const sv0 = lerp(v0, v1, 0.22), sv1 = lerp(v0, v1, 0.34);
  items.push({ a: L(u, (sv0 + sv1) / 2), draw: (b) => {
    const lo = [P(u - 1.4, sv0 + 1, Hc), P(u + 1.4, sv0 + 1, Hc), P(u + 1.4, sv1, Hc), P(u - 1.4, sv1, Hc)];
    const hi = [P(u - 1.2, sv0 + 2, Hc + 9), P(u + 1.2, sv0 + 2, Hc + 9), P(u + 1.2, sv1 - 1, Hc + 9), P(u - 1.2, sv1 - 1, Hc + 9)];
    b.ring(lo, C.sub); b.ring(hi, C.sub);
    for (let j = 0; j < 4; j++) { b.line(lo[j], hi[j], C.sub); b.quad(lo[j], lo[(j + 1) % 4], hi[(j + 1) % 4], hi[j]); }
    b.quad(...hi);
    for (const sd of [-1, 1]) { const p = [P(u, sv0 + 3, Hc + 6), P(u + sd * 4.5, sv0 + 3.5, Hc + 6), P(u + sd * 4.5, sv0 + 5.5, Hc + 6), P(u, sv0 + 6, Hc + 6)]; b.ring(p, C.sub); b.quad(...p); }
    for (const dv of [3, 4.5]) b.line(P(u, sv0 + dv, Hc + 9), P(u, sv0 + dv, Hc + 12), C.radar);       // periscope and mast
  }, cols: [R(u - 1.4, sv0 + 1, u + 1.4, sv1, Hc + 9)] });
  // missile hatches behind the sail, the rudder at the stern end
  items.push({ a: L(u, lerp(v0, v1, 0.55)), draw: (b) => {
    for (let k = 0; k < 8; k++) for (const sd of [-1, 1]) {
      const v = lerp(v0, v1, 0.4) + k * 3.2;
      b.ring(circlePoly(0, 0, 0.9, 8).map(([p, q]) => P(u + sd * 1.3 + p, v + q, Hc + 0.2)), C.radar);
    }
    const r = [P(u, v1 - 6, 0.5), P(u, v1 - 1, 0.5), P(u, v1 - 2, 5), P(u, v1 - 5, 5)];
    b.ring(r, C.sub); b.quad(...r);
    b.line(P(u, v0 + 0.5, 1.5), P(u, v0 - 1, 0.2), C.sub);
  } });
}

export function buildDock(world, b, out, D, x0, z0) {
  const items = dockItems(world, D);
  buildItems(world, b, out, items, x0, z0);
  if (D.x >= x0 && D.x < x0 + CHUNK && D.z >= z0 && D.z < z0 + CHUNK) out.coastal.push({ id: D.id, name: D.name, kind: 'navy', x: D.x, z: D.z });
}

// ---------------------------------------------------------------- lookups
// The forts and dockyards that reach into chunk (cx, cz)
export function coastalFor(world, cx, cz) {
  const x = cx * CHUNK + 50, z = cz * CHUNK + 50;
  if (Math.abs(world.coast(x, z)) > 600) return null;          // nothing of the kind out here
  const got = [];
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { const F = fortFor(world, cx + i, cz + j); if (F) got.push(['fort', F]); }
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    const D = dockFor(world, cx + i, cz + j);
    if (D && D.bounds.x1 > cx * CHUNK && D.bounds.x0 < cx * CHUNK + CHUNK && D.bounds.z1 > cz * CHUNK && D.bounds.z0 < cz * CHUNK + CHUNK) got.push(['navy', D]);
  }
  return got.length ? got : null;
}

// Is (x, z) inside a fort or a dockyard's grounds (plus a margin)? Nothing
// else is built there: no farms, trees or boulders. Pure, like the rest.
export function coastalClaim(world, x, z, m = 0) {
  if (Math.abs(world.coast(x, z)) > 600) return false;
  const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const F = fortFor(world, cx + i, cz + j);
    if (F && Math.hypot(F.x - x, F.z - z) < 40 + m) return true;
  }
  for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) {
    const D = dockFor(world, cx + i, cz + j);
    if (D && x > D.bounds.x0 - m && x < D.bounds.x1 + m && z > D.bounds.z0 - m && z < D.bounds.z1 + m) return true;
  }
  return false;
}

// The seaside: promenades with hotels and shops along town beaches, harbours,
// and clifftop viewpoints.
//
// Seafront rules (a town block one back from a beach - not a cliff):
//  - A paved promenade runs along it where the beach rises to ~50 m from
//    the water, with a railing on the sea side, lamps arching over the walk
//    and benches facing the sea.
//  - Parasols dot the dry sand below the promenade.
//  - Behind it, facing the sea: hotels (6-12 floors) in a town, seafront
//    shops and cafes at its edge.
//
// Harbour rules (one per town or city that reaches the sea):
//  - At the stretch of coast nearest the town centre, if there's open water
//    off it (not a narrow inlet). Laid out in a frame: u along the coast,
//    v out to sea.
//  - Two breakwater arms enclose a basin with a gap to sail in; a lighthouse
//    with a sweeping beam on the end of the long arm.
//  - Two piers with speedboats moored alongside (take one); a crane over the
//    water, the harbourmaster's office, a fuel pump, crates.
//  - The town blocks nearest the quay are the harbour car park.
//  - Long things are built in short pieces, each registered by the chunk it
//    stands in (colliders are only found within ~8 m).
//
// Viewpoint rules: on cliff tops in the countryside, about one every
// 1.5 km of cliff (a chunk on the cliff line wins a hash contest with its
// neighbours): a fence at the edge, a coin telescope, a bench, a board, a
// little car park behind.
import { rgb, SURF, circlePoly } from './geo.js';
import { CHUNK, ZONE, SEA } from './world.js';
import { rand2, hash32, mulberry32 } from './noise.js';
import { office, shop, lamp } from './buildings.js';
import { TAKEN, bakeVehicle, makeVehicle } from './vehicles.js';

const C = {
  prom: rgb(0xe8ecff), rail: rgb(0xc0c0d0), bench: rgb(0xd89a5a), stone: rgb(0xb0b0c4), light: rgb(0xfff6a0),
  red: rgb(0xff3b3b), white: rgb(0xf0f0f4), crane: rgb(0xffcc00), office: rgb(0x5ce1ff), crate: rgb(0xd89a5a),
  pump: rgb(0x33ff66), board: rgb(0x3d8bff), scope: rgb(0x9a9ab0), park: rgb(0x8888a0),
};
const PARASOLS = [0xff3b3b, 0xffe23c, 0x00e5ff, 0xff4fd8, 0x3cff7a].map(rgb);
const BOAT_COLS = [0xf0f4ff, 0xff3b3b, 0xffe23c, 0x00e5ff, 0xff8a00];

// a frame on a lot: u along the side facing `side`, v inward from it
function frame(lx0, lz0, lx1, lz1, side) {
  const W = side === 'n' || side === 's' ? lx1 - lx0 : lz1 - lz0, D = side === 'n' || side === 's' ? lz1 - lz0 : lx1 - lx0;
  const L = (u, v) => side === 'n' ? [lx0 + u, lz0 + v] : side === 's' ? [lx1 - u, lz1 - v] : side === 'w' ? [lx0 + v, lz1 - u] : [lx1 - v, lz0 + u];
  const rect = (u0, v0, u1, v1) => { const [ax, az] = L(u0, v0), [bx, bz] = L(u1, v1); return { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) }; };
  return { W, D, L, rect };
}

// ---------------------------------------------------------------- seafront
// Called by buildBlock for town blocks; returns true if it built the block.
export function seafront(world, b, out, lx0, lz0, lx1, lz1, d, bx, bz) {
  const mx = (lx0 + lx1) / 2, mz = (lz0 + lz1) / 2, cc = world.coast(mx, mz);
  if (cc < 25 || cc > 140 || world.cliffiness(mx, mz) > 0.5) return false;
  let side = null, cmin = Infinity;
  for (const [k, x, z] of [['n', mx, lz0], ['s', mx, lz1], ['w', lx0, mz], ['e', lx1, mz]]) { const c = world.coast(x, z); if (c < cmin) { cmin = c; side = k; } }
  if (cmin > 40) return false;
  const F = frame(lx0, lz0, lx1, lz1, side), { W, D } = F;
  const at = (u, v, h = 0) => { const [x, z] = F.L(u, v); return [x, world.height(x, z) + h, z]; };
  // the promenade goes where the beach has risen to ~50 m from the water
  let vp = D / 2;
  for (let v = 0; v <= D; v += 2) { const [x, z] = F.L(W / 2, v); if (world.coast(x, z) >= 50) { vp = v; break; } }
  vp = Math.max(6, Math.min(D - 8, vp));
  b.decals(true); b.mat = SURF.CONCRETE;
  for (let u = 0; u < W; u += 5) { const u2 = Math.min(W, u + 5); b.quad(at(u, vp - 5, 0.08), at(u2, vp - 5, 0.08), at(u2, vp + 5, 0.08), at(u, vp + 5, 0.08)); }
  b.mat = SURF.NONE; b.decals(false);
  // the sea railing, lamps arching over the walk, benches facing the sea
  for (let u = 0; u < W; u += 2.5) {
    const p = at(u, vp - 5), q = at(Math.min(W, u + 2.5), vp - 5);
    b.line(p, [p[0], p[1] + 1, p[2]], C.rail); b.line([p[0], p[1] + 1, p[2]], [q[0], q[1] + 1, q[2]], C.rail);
  }
  const [sx, sz] = F.L(0, -1), [sx2, sz2] = F.L(0, 0), sdx = sx - sx2, sdz = sz - sz2;     // a step towards the sea
  for (let u = 6; u < W - 3; u += 12.5) { const [x, z] = F.L(u, vp + 4.5); lamp(b, world, x, z, sdx, sdz); }
  for (let u = 12; u < W - 6; u += 12.5) { const p = at(u - 1, vp - 3), q = at(u + 1, vp - 2.4); b.box(Math.min(p[0], q[0]), p[1], Math.min(p[2], q[2]), Math.max(p[0], q[0]), p[1] + 0.5, Math.max(p[2], q[2]), C.bench, false); }
  // parasols on the dry sand
  for (let u = 4; u < W - 2; u += 9) {
    const r = rand2(Math.round(mx + u), Math.round(mz), world.seed, 97), v = 3 + r * (vp - 11);
    const [x, z] = F.L(u + r * 4, v);
    if (vp < 12 || world.coast(x, z) < 8) continue;
    const y = world.height(x, z), col = PARASOLS[Math.floor(r * PARASOLS.length)];
    b.line([x, y, z], [x, y + 2.4, z], C.rail);
    const rim = circlePoly(x, z, 1.4, 8).map(([px, pz]) => [px, y + 1.9, pz]);
    b.ring(rim, col);
    for (let i = 0; i < 8; i += 2) b.line(rim[i], [x, y + 2.4, z], col);
  }
  // behind the promenade, facing the sea: hotels in town, shops at its edge
  const v0 = vp + 8, depth = D - v0;
  if (depth >= 14) {
    const rng = mulberry32(hash32(bx, bz, world.seed * 41 + 9));
    if (d >= ZONE.TOWN) {
      const n = W > 40 ? 2 : 1;
      for (let i = 0; i < n; i++) {
        const r = F.rect(i * W / n + 1, v0, (i + 1) * W / n - 1, D);
        office(world, b, out, r.x0, r.z0, r.x1, r.z1, 6 + Math.floor(rng() * 7), rng, side);
      }
    } else {
      const n = W > 36 ? 3 : 2;
      for (let i = 0; i < n; i++) {
        const r = F.rect(i * W / n + 1, v0, (i + 1) * W / n - 1, Math.min(D, v0 + 16));
        shop(world, b, out, r.x0, r.z0, r.x1, r.z1, 1 + Math.floor(rng() * 2), rng, side);
      }
    }
  }
  return true;
}

// ---------------------------------------------------------------- harbours
const HC = new Map();

// The harbour (if any) of settlement s: pure, cached
export function harbourFor(world, s) {
  if (!s || s.kind === 'village') return null;
  const key = s.i + ',' + s.j;
  if (HC.has(key)) return HC.get(key);
  let best = null;
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
    for (let t = 60; t < s.radius * 1.3; t += 20) {
      if (world.coast(s.x + dx * t, s.z + dz * t) < 0) { if (!best || t < best.t) best = { t, dx, dz }; break; }
    }
  }
  let H = null;
  if (best) {
    // back to the waterline, then which way is out to sea here
    let t = best.t;
    while (t > 0 && world.coast(s.x + best.dx * t, s.z + best.dz * t) < 0) t -= 2;
    const x = s.x + best.dx * t, z = s.z + best.dz * t, e = 4;
    let nx = -(world.coast(x + e, z) - world.coast(x - e, z)), nz = -(world.coast(x, z + e) - world.coast(x, z - e));
    const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
    // there must be open water off it, not a narrow inlet
    if (world.coast(x + nx * 160, z + nz * 160) < -80) {
      H = { id: `h${key}`, name: `${s.name} Harbour`, x, z, nx, nz, tx: -nz, tz: nx };
    }
  }
  HC.set(key, H);
  return H;
}

// the harbour of whatever town (x, z) is in, if (x, z) is within r of its quay
export function nearHarbour(world, x, z, r) {
  const s = world.densityInfo(x, z).s, H = harbourFor(world, s);
  return H && Math.hypot(H.x - x, H.z - z) < r ? H : null;
}

function harbourItems(world, H) {
  if (H.items) return H.items;
  const items = [];
  const L = (u, v) => [H.x + H.tx * u + H.nx * v, H.z + H.tz * u + H.nz * v];
  const P = (u, v, y) => { const [x, z] = L(u, v); return [x, y, z]; };
  const yaw = Math.atan2(H.nx, H.nz);
  // a wall made of 5 m pieces (each its own small collider, a floor you can walk on)
  const wall = (u0, v0, u1, v1, top, w, col) => {
    const len = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.round(len / 5));
    for (let i = 0; i < n; i++) {
      const a = i / n, c = (i + 1) / n, ua = u0 + (u1 - u0) * a, va = v0 + (v1 - v0) * a, ub = u0 + (u1 - u0) * c, vb = v0 + (v1 - v0) * c;
      const du = (vb - va) / 5 * w / 2, dv = -(ub - ua) / 5 * w / 2;      // half-width across the wall
      const q = [P(ua - du, va - dv, top), P(ua + du, va + dv, top), P(ub + du, vb + dv, top), P(ub - du, vb - dv, top)];
      const [mx, mz] = L((ua + ub) / 2, (va + vb) / 2);
      items.push({ a: [mx, mz], draw: (b) => {
        const lo = q.map((p) => [p[0], -7, p[2]]);
        b.ring(q, col); for (let k = 0; k < 4; k++) { b.line(q[k], lo[k], col); b.quad(q[k], q[(k + 1) % 4], lo[(k + 1) % 4], lo[k]); }
        b.quad(q[0], q[1], q[2], q[3]);
      }, cols: [{ x0: mx - w / 2, z0: mz - w / 2, x1: mx + w / 2, z1: mz + w / 2, top, floor: true }] });
    }
  };
  // the breakwaters: a long arm curling round to the lighthouse, a short one
  wall(-75, -4, -75, 95, 3, 6, C.stone);
  wall(-75, 95, -22, 122, 3, 6, C.stone);
  wall(75, -4, 75, 82, 3, 6, C.stone);
  // two piers with boats moored alongside
  // (they start 10 m up the beach, so you can step up onto them from the sand)
  wall(-25, -10, -25, 58, 1.4, 3.6, C.stone);
  wall(25, -10, 25, 58, 1.4, 3.6, C.stone);
  const berths = [[-29.5, 22], [-20.5, 38], [-29.5, 50], [20.5, 26], [29.5, 44]];
  berths.forEach(([u, v], k) => {
    if (rand2(H.x | 0, k, world.seed, 98) < 0.25) return;
    const [x, z] = L(u, v), id = `${H.id}:boat${k}`;
    items.push({ a: [x, z], vehicle: makeVehicle(id, 'boat', x, z, yaw + (k % 2 ? Math.PI : 0), BOAT_COLS[k % BOAT_COLS.length]) });
  });
  // the lighthouse at the end of the long arm: red and white, a lantern, a sweeping beam
  {
    const [x, z] = L(-22, 122);
    items.push({ a: [x, z], draw: (b) => {
      b.prism(circlePoly(x, z, 2.4, 10), 3, 19, C.white, true, 1);
      for (const y of [6, 9, 12, 15]) b.prism(circlePoly(x, z, 2.45, 10), y, y + 1.5, C.red, false, 1);
      b.prism(circlePoly(x, z, 1.7, 8), 19, 21.5, C.light, false, 2);
      b.cone(x, 21.5, z, 2.2, 1.6, 8, C.red);
    }, cols: [{ x0: x - 2.4, z0: z - 2.4, x1: x + 2.4, z1: z + 2.4, top: 21.5 }], spinner: { kind: 'lighthouse', x, y: 20.3, z, r: 70 } });
  }
  // a crane on the quay, its jib out over the water. A portal jib crane:
  // four splayed box-section legs, braced on every side, a turntable, the
  // cab with a counterweight behind it, and a lattice jib with its hook
  {
    const cu = -45, cv = -3, [x, z] = L(cu, cv), g = world.height(x, z), T = g + 8;
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    items.push({ a: [x, z], draw: (b) => {
      for (const [i, j] of corners) {
        b.beam(P(cu + i * 2.6, cv + j * 2.6, g - 0.2), P(cu + i * 1.3, cv + j * 1.3, T), 0.8, C.crane, 0.55);
        b.box(...[P(cu + i * 2.6, cv + j * 2.6, 0)].map((p) => [p[0] - 0.7, g - 0.2, p[2] - 0.7, p[0] + 0.7, g + 0.3, p[2] + 0.7])[0], C.stone);   // footing
      }
      // X-bracing and a ring of ties on all four sides
      for (let k = 0; k < 4; k++) {
        const [i0, j0] = corners[k], [i1, j1] = corners[(k + 1) % 4];
        const at = (i, j, t) => P(cu + i * (2.6 - 1.3 * t), cv + j * (2.6 - 1.3 * t), g + t * 8);
        b.beam(at(i0, j0, 0.1), at(i1, j1, 0.85), 0.3, C.crane);
        b.beam(at(i1, j1, 0.1), at(i0, j0, 0.85), 0.3, C.crane);
        b.beam(at(i0, j0, 0.5), at(i1, j1, 0.5), 0.35, C.crane);
      }
      // the turntable, the cab and its counterweight
      b.prism(circlePoly(x, z, 2.2, 12), T, T + 0.8, C.crane);
      const cab = [P(cu - 1.6, cv - 3, 0), P(cu + 1.6, cv + 1.5, 0)];
      b.box(Math.min(cab[0][0], cab[1][0]), T + 0.8, Math.min(cab[0][2], cab[1][2]), Math.max(cab[0][0], cab[1][0]), T + 3.8, Math.max(cab[0][2], cab[1][2]), C.crane);
      b.mat = SURF.LIT;
      b.quad(P(cu - 1.2, cv + 1.55, T + 2), P(cu + 1.2, cv + 1.55, T + 2), P(cu + 1.2, cv + 1.55, T + 3.4), P(cu - 1.2, cv + 1.55, T + 3.4));
      b.mat = SURF.NONE;
      const cw = [P(cu - 1.4, cv - 5, 0), P(cu + 1.4, cv - 3, 0)];
      b.box(Math.min(cw[0][0], cw[1][0]), T + 0.9, Math.min(cw[0][2], cw[1][2]), Math.max(cw[0][0], cw[1][0]), T + 3, Math.max(cw[0][2], cw[1][2]), C.stone);
      // the jib: two chords from the cab to the tip over the water, zigzag between
      const tip = (i) => P(cu + i * 0.4, 14, T + 9), foot = (i) => P(cu + i * 1.1, cv + 1.2, T + 1.5);
      for (const i of [-1, 1]) b.beam(foot(i), tip(i), 0.45, C.crane, 0.25);
      for (let k = 0; k < 8; k++) {
        const t0 = k / 8, t1 = (k + 1) / 8, p = (i, t) => { const f = foot(i), q = tip(i); return [f[0] + (q[0] - f[0]) * t, f[1] + (q[1] - f[1]) * t, f[2] + (q[2] - f[2]) * t]; };
        b.line(p(-1, t0), p(1, t1), C.crane); b.line(p(-1, t0), p(1, t0), C.crane);
      }
      // a mast over the cab with the jib's stay, the hook on its rope
      b.beam(P(cu, cv - 1, T + 3.8), P(cu, cv - 1.5, T + 8), 0.4, C.crane);
      b.line(P(cu, cv - 1.5, T + 8), tip(0), C.rail); b.line(P(cu, cv - 1.5, T + 8), P(cu, cv - 5, T + 3), C.rail);
      const h = tip(0);
      b.line(h, [h[0], g + 4, h[2]], C.rail);
      b.ring(circlePoly(h[0], h[2], 0.3, 6).map(([p, q]) => [p, g + 4, q]), C.crane);
    }, cols: corners.map(([i, j]) => { const [px, , pz] = P(cu + i * 2.2, cv + j * 2.2, 0); return { x0: px - 0.6, z0: pz - 0.6, x1: px + 0.6, z1: pz + 0.6, top: T }; }) });
  }
  // the harbourmaster's office, crates, and a fuel pump at the root of a pier
  {
    const [x, z] = L(45, -22), g = world.height(x, z);
    items.push({ a: [x, z], draw: (b) => {
      b.box(x - 5, g - 0.5, z - 4, x + 5, g + 5, z + 4, C.office);
      b.box(x - 1.5, g + 5, z - 1.5, x + 1.5, g + 9, z + 1.5, C.office);
      b.rect(x - 1.5, g + 8, z - 1.5, x + 1.5, z + 1.5, C.light);
    }, cols: [{ x0: x - 5, z0: z - 4, x1: x + 5, z1: z + 4, top: g + 5 }] });
    for (const [u, v] of [[10, -10], [13, -10], [10, -13]]) {
      const [cx, cz] = L(u, v), cg = world.height(cx, cz);
      items.push({ a: [cx, cz], draw: (b) => b.box(cx - 1.2, cg - 0.3, cz - 1.2, cx + 1.2, cg + 1.6, cz + 1.2, C.crate), cols: [{ x0: cx - 1.2, z0: cz - 1.2, x1: cx + 1.2, z1: cz + 1.2, top: cg + 1.6 }] });
    }
    const [fx, fz] = L(22, 4);
    items.push({ a: [fx, fz], draw: (b) => b.box(fx - 0.3, 1.4, fz - 0.3, fx + 0.3, 2.9, fz + 0.3, C.pump), station: { x: fx, z: fz, r: 10 } });
    const [kx, kz] = L(14, -14);
    items.push({ a: [kx, kz], pickup: { id: `${H.id}:crate`, x: kx, z: kz, type: 'repair' } });
  }
  H.items = items;
  return items;
}

// Draw the parts of a harbour that stand in this chunk
export function buildHarbourChunk(world, b, out, H, x0, z0) {
  if (Math.hypot(H.x - (x0 + 50), H.z - (z0 + 50)) > 260) return;
  let any = false;
  for (const it of harbourItems(world, H)) {
    const [ax, az] = it.a;
    if (ax < x0 || ax >= x0 + CHUNK || az < z0 || az >= z0 + CHUNK) continue;
    any = true;
    if (it.vehicle) { if (!TAKEN.has(it.vehicle.id)) bakeVehicle(b, out, world, { ...it.vehicle }); continue; }
    if (it.draw) it.draw(b);
    if (it.cols) for (const c of it.cols) out.colliders.push(c);
    if (it.spinner) out.spinners.push(it.spinner);
    if (it.station) out.stations.push(it.station);
    if (it.pickup) out.pickups.push(it.pickup);
  }
  if (any && H.x >= x0 && H.x < x0 + CHUNK && H.z >= z0 && H.z < z0 + CHUNK) out.harbours.push({ id: H.id, name: H.name, x: H.x, z: H.z });
}

// ---------------------------------------------------------------- viewpoints
const VC = new Map();
function cliffChunk(world, cx, cz) {
  const x = cx * CHUNK + 50, z = cz * CHUNK + 50, c = world.coast(x, z);
  return Math.abs(c) < 45 && world.density(x, z) < ZONE.SUBURB && world.cliffiness(x, z) > 0.7;
}

export function viewpointFor(world, cx, cz) {
  const key = cx + ',' + cz;
  if (VC.has(key)) return VC.get(key);
  let V = null;
  const v = rand2(cx, cz, world.seed, 95);
  if (v > 0.3 && cliffChunk(world, cx, cz)) {
    let best = true;
    for (let dx = -8; dx <= 8 && best; dx++) for (let dz = -8; dz <= 8; dz++) {
      if ((dx || dz) && rand2(cx + dx, cz + dz, world.seed, 95) > v && cliffChunk(world, cx + dx, cz + dz)) { best = false; break; }
    }
    if (best) {
      // the cliff top here: walk inland until we're 15 m back from the edge
      let x = cx * CHUNK + 50, z = cz * CHUNK + 50;
      const e = 4;
      let nx = -(world.coast(x + e, z) - world.coast(x - e, z)), nz = -(world.coast(x, z + e) - world.coast(x, z - e));
      const L = Math.hypot(nx, nz) || 1; nx /= L; nz /= L;
      for (let i = 0; i < 40 && world.coast(x, z) < 15; i++) { x -= nx * 2; z -= nz * 2; }
      if (x >= cx * CHUNK + 15 && x < cx * CHUNK + 85 && z >= cz * CHUNK + 15 && z < cz * CHUNK + 85) {
        V = { id: `v${key}`, name: 'Clifftop viewpoint', x, z, nx, nz, tx: -nz, tz: nx };
      }
    }
  }
  VC.set(key, V);
  return V;
}

export function buildViewpoint(world, b, out, V) {
  const L = (u, v) => [V.x + V.tx * u + V.nx * v, V.z + V.tz * u + V.nz * v];
  const P = (u, v, h = 0) => { const [x, z] = L(u, v); return [x, world.height(x, z) + h, z]; };
  // a fence along the edge
  for (let u = -14; u < 14; u += 2) {
    const p = P(u, 6), q = P(u + 2, 6);
    b.line(p, [p[0], p[1] + 1.1, p[2]], C.rail);
    b.line([p[0], p[1] + 1.1, p[2]], [q[0], q[1] + 1.1, q[2]], C.rail);
    b.line([p[0], p[1] + 0.6, p[2]], [q[0], q[1] + 0.6, q[2]], C.rail);
  }
  // a coin telescope on its post, pointing out to sea
  const t0 = P(0, 3), head = P(0, 3, 1.3), eye = P(0, 2.4, 1.45), lens = P(0, 3.9, 1.6);
  b.line(t0, head, C.scope);
  b.line(eye, lens, C.scope);
  b.ring(circlePoly(lens[0], lens[2], 0.15, 6).map(([x, z]) => [x, lens[1], z]), C.light);
  // a bench and an information board
  const bb = [P(-6, 1), P(-3, 1.6)];
  b.box(Math.min(bb[0][0], bb[1][0]), bb[0][1], Math.min(bb[0][2], bb[1][2]), Math.max(bb[0][0], bb[1][0]), bb[0][1] + 0.5, Math.max(bb[0][2], bb[1][2]), C.bench, false);
  for (const u of [5, 7]) b.line(P(u, 1), P(u, 1, 1.6), C.rail);
  b.ring([P(4.8, 1, 1.6), P(7.2, 1, 1.6), P(7.2, 1, 2.8), P(4.8, 1, 2.8)], C.board);
  // a little car park behind
  b.ring([P(-12, -8, 0.1), P(12, -8, 0.1), P(12, -22, 0.1), P(-12, -22, 0.1)], C.park);
  for (let u = -9; u <= 9; u += 3) b.line(P(u, -8, 0.1), P(u, -13, 0.1), C.park);
  out.viewpoints.push({ id: V.id, name: V.name, x: V.x, z: V.z });
}

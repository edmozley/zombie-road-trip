// Boatyards on the rivers, with speedboats you can take.
//
// Rules:
//  - Roughly one every kilometre of river, out in the countryside (a town
//    keeps its river for itself - and rivers narrow to nothing in town
//    centres anyway). A chunk gets one only if the river runs close to its
//    middle, is wide enough for boats, and the chunk beats every other river
//    chunk within 500 m on a hash - so they're spread out, never clustered.
//  - Never by a highway (bridges, traffic) and never in an industrial site.
//  - Laid out across the river: a boathouse up on the bank facing the water,
//    a gangway down to a floating jetty that reaches a third of the way out
//    (the rest stays clear for boats to pass), one or two speedboats moored
//    alongside it, pointing along the river. A fuel pump at the jetty (stop
//    beside it to refuel), a supply crate by the boathouse door, a flag.
//  - Countryside trees and boulders keep clear of it (out.avoid).
//
// Everything is chunk geometry, like any other building; the boats are
// parked vehicles (bakeVehicle), taken like any other.
import { rgb, orientedRect, polyBounds } from './geo.js';
import { CHUNK, HIGHWAY, ZONE } from './world.js';
import { rand2 } from './noise.js';
import { TAKEN, bakeVehicle, makeVehicle } from './vehicles.js';

const C = {
  shed: rgb(0x5ce1ff), roof: rgb(0x3d8bff), deck: rgb(0xd89a5a), post: rgb(0x9a9ab0), rail: rgb(0xc0c0d0),
  pump: rgb(0x33ff66), flag: rgb(0xff8a00),
};
const BOAT_COLS = [0xf0f4ff, 0xff3b3b, 0xffe23c, 0x00e5ff, 0xff8a00];
const cache = new Map();

// Is there a river worth putting boats on near this chunk's middle?
function riverHere(world, cx, cz) {
  const x = cx * CHUNK + CHUNK / 2, z = cz * CHUNK + CHUNK / 2;
  const r = world.river(x, z);
  return r && r.dist < 35 && r.half > 4.5 ? r : null;
}

// The boatyard (if any) for chunk (cx, cz): pure, cached
export function boatyardFor(world, cx, cz) {
  const key = cx + ',' + cz;
  if (cache.has(key)) return cache.get(key);
  let yard = null;
  const r = riverHere(world, cx, cz);
  const x = cx * CHUNK + CHUNK / 2, z = cz * CHUNK + CHUNK / 2;
  const v = rand2(cx, cz, world.seed, 91);
  if (r && v > 0.35 && world.density(x, z) < ZONE.SUBURB) {
    // the best river chunk within 500 m wins
    let best = true;
    for (let dx = -5; dx <= 5 && best; dx++) for (let dz = -5; dz <= 5; dz++) {
      if ((dx || dz) && rand2(cx + dx, cz + dz, world.seed, 91) > v && riverHere(world, cx + dx, cz + dz)) { best = false; break; }
    }
    if (best) yard = layout(world, cx, cz, x, z, r);
  }
  cache.set(key, yard);
  return yard;
}

function layout(world, cx, cz, x, z, r) {
  // which way is away from the river's middle: the gradient of the distance to it
  const d = (px, pz) => { const q = world.river(px, pz); return q ? q.dist : 1e9; };
  let nx = d(x + 1, z) - d(x - 1, z), nz = d(x, z + 1) - d(x, z - 1);
  const L = Math.hypot(nx, nz);
  if (!L || L > 10) return null;
  nx /= L; nz /= L;
  const mx = x - nx * r.dist, mz = z - nz * r.dist;            // the river's middle, here
  const half = r.half, W = r.W;
  const shed = [mx + nx * (half + 10), mz + nz * (half + 10)];
  // the land has to be dry and not too steep where the boathouse goes, and
  // well away from any highway
  if (world.wet(shed[0], shed[1], 2)) return null;
  const md = (v) => ((v % HIGHWAY) + HIGHWAY) % HIGHWAY, far = (v) => Math.min(md(v), HIGHWAY - md(v)) > 40;
  if (!far(shed[0]) || !far(shed[1]) || !far(mx) || !far(mz)) return null;
  const site = world.siteAt(shed[0], shed[1]);
  if (site && site.type !== 'wind' && world.siteOutside(site, shed[0], shed[1]) < 20) return null;
  if (Math.abs(world.height(shed[0] + nx * 4, shed[1] + nz * 4) - world.height(shed[0] - nx * 4, shed[1] - nz * 4)) > 4) return null;
  const tx = -nz, tz = nx;                                     // along the river
  return {
    id: `b${cx},${cz}`, name: 'Boatyard', cx, cz, nx, nz, tx, tz, mx, mz, half, W, shed,
    x: mx + nx * half, z: mz + nz * half,                      // the jetty's root, at the water's edge
    boats: half > 7 ? 2 : 1,
  };
}

// Is (x, z) within r of a boatyard's buildings? (trees and boulders keep clear,
// including those in neighbouring chunks: the boathouse can sit over an edge)
export function nearBoatyard(world, x, z, r) {
  const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK);
  for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
    const Y = boatyardFor(world, cx + dx, cz + dz);
    if (!Y) continue;
    if (Math.hypot(Y.shed[0] - x, Y.shed[1] - z) < r + 8 || Math.hypot(Y.x - x, Y.z - z) < r + 6) return true;
  }
  return false;
}

// Draw a boatyard into the chunk that owns it
export function buildBoatyard(world, b, out, Y) {
  const { nx, nz, tx, tz, mx, mz, half, W } = Y;
  const at = (n, t) => [mx + nx * n + tx * t, mz + nz * n + tz * t];        // n: out from the middle, t: along
  const yaw = Math.atan2(nx, nz);
  // the boathouse: an open front facing the river, a pitched roof
  const [sx, sz] = Y.shed, g = world.height(sx, sz);
  const foot = orientedRect(sx, sz, 9, 8, yaw);
  b.prism(foot, g - 0.5, g + 4, C.shed, true, 2);
  const ridgeA = at(half + 10, -4.5), ridgeB = at(half + 10, 4.5);
  const eave = (n, t) => { const [x, z] = at(n, t); return [x, g + 4, z]; };
  const ra = [ridgeA[0], g + 6, ridgeA[1]], rb = [ridgeB[0], g + 6, ridgeB[1]];
  b.line(ra, rb, C.roof);
  for (const n of [half + 6, half + 14]) { b.line(eave(n, -4.5), ra, C.roof); b.line(eave(n, 4.5), rb, C.roof); b.quad(eave(n, -4.5), eave(n, 4.5), rb, ra); }
  b.tri(eave(half + 6, -4.5), eave(half + 14, -4.5), ra); b.tri(eave(half + 6, 4.5), eave(half + 14, 4.5), rb);
  // big doors on the river side
  const d0 = at(half + 5.95, -2.5), d1 = at(half + 5.95, 2.5);
  b.ring([[d0[0], g, d0[1]], [d1[0], g, d1[1]], [d1[0], g + 3.2, d1[1]], [d0[0], g + 3.2, d0[1]]], C.roof);
  out.colliders.push({ ...polyBounds(foot), top: g + 6 });
  // the jetty: a floating deck from the bank a third of the way out, in short
  // pieces so its colliders hug it even when it runs diagonally
  const deckY = W + 0.35, len = half * 0.75;
  for (let n = half + 1; n > half - len; n -= 2.5) {
    const n2 = Math.max(half - len, n - 2.5);
    const a = at(n, -1.5), c = at(n, 1.5), a2 = at(n2, -1.5), c2 = at(n2, 1.5);
    const P = (p) => [p[0], deckY, p[1]];
    b.quad(P(a), P(c), P(c2), P(a2));
    b.line(P(a), P(a2), C.deck); b.line(P(c), P(c2), C.deck); b.line(P(a2), P(c2), C.deck);
    for (const p of [a2, c2]) b.line([p[0], W - 1.5, p[1]], [p[0], deckY + 0.9, p[1]], C.post);   // piles
    const [px, pz] = at((n + n2) / 2, 0);
    out.colliders.push({ x0: px - 1.6, z0: pz - 1.6, x1: px + 1.6, z1: pz + 1.6, top: deckY });
  }
  // the gangway from the bank down to the deck
  const top = at(half + 5, 0), foot2 = at(half + 1, 0), gt = world.height(top[0], top[1]);
  for (const t of [-1.2, 1.2]) {
    const p = at(half + 5, t), q = at(half + 1, t);
    b.line([p[0], gt, p[1]], [q[0], deckY, q[1]], C.rail);
    b.line([p[0], gt + 1, p[1]], [q[0], deckY + 1, q[1]], C.rail);
  }
  b.quad([at(half + 5, -1.2)[0], gt, at(half + 5, -1.2)[1]], [at(half + 5, 1.2)[0], gt, at(half + 5, 1.2)[1]], [at(half + 1, 1.2)[0], deckY, at(half + 1, 1.2)[1]], [at(half + 1, -1.2)[0], deckY, at(half + 1, -1.2)[1]]);
  // a fuel pump on the jetty: stop beside it to refuel (like a petrol station)
  const [fx, fz] = at(half - 2, -1.1);
  b.box(fx - 0.3, deckY, fz - 0.3, fx + 0.3, deckY + 1.5, fz + 0.3, C.pump);
  out.stations.push({ x: fx, z: fz, r: 9 });
  // a flag on the bank, and a crate by the boathouse door
  const [gx, gz] = at(half + 4, -5);
  b.line([gx, world.height(gx, gz), gz], [gx, world.height(gx, gz) + 7, gz], C.post);
  for (let k = 0; k < 3; k++) b.line([gx, world.height(gx, gz) + 6.6 - k * 0.5, gz], [gx + tx * 1.8, world.height(gx, gz) + 6.5 - k * 0.5, gz + tz * 1.8], C.flag);
  const [kx, kz] = at(half + 5, 4);
  out.pickups.push({ id: Y.id + ':crate', x: kx, z: kz, type: rand2(Y.cx, Y.cz, world.seed, 93) < 0.5 ? 'ammo' : 'repair' });
  // the speedboats, moored either side of the jetty, pointing along the river
  for (let k = 0; k < Y.boats; k++) {
    const side = k ? -1 : 1, [bx, bz] = at(half - len * 0.55, side * 4.4);
    const id = `${Y.id}:boat${k}`;
    if (TAKEN.has(id)) continue;
    const col = BOAT_COLS[Math.floor(rand2(Y.cx + k, Y.cz, world.seed, 92) * BOAT_COLS.length)];
    bakeVehicle(b, out, world, makeVehicle(id, 'boat', bx, bz, Math.atan2(tx, tz) + (k ? Math.PI : 0), col));
  }
  out.boatyards.push({ id: Y.id, name: Y.name, x: Y.x, z: Y.z });
}

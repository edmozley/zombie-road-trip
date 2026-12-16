// Industrial sites: airports, spaceports, military bases, power stations,
// solar farms and wind farms.
//
// world.js decides WHERE a site goes and what type it is. This file decides
// the LAYOUT, using each site's local frame:
//     u = metres along the gate side (0..L)
//     v = metres inward from the gate (0..D)
// so "front of site" (gate, car parks, offices) is always small v and the
// noisy/dangerous/big stuff (runways, launch pads, cooling towers) is at the
// back. Layout is built once per site; each chunk draws only the items
// anchored inside it, but big colliders are registered in every chunk they
// overlap so you can't slip through them.
import { rgb, SURF, circlePoly } from './geo.js';
import { mulberry32, hash32, lerp } from './noise.js';
import { CHUNK, STREET_HALF } from './world.js';
import { TAKEN, bakeVehicle, makeVehicle } from './vehicles.js';

const C = {
  fence: rgb(0x8a8aa0), wall: rgb(0xc0c0d0), gate: rgb(0xffcc00), barrier: rgb(0xff3b3b),
  white: rgb(0xf0f0f4), yellow: rgb(0xffcc00), dimYellow: rgb(0xb08a00), green: rgb(0x3cff7a), red: rgb(0xff2a2a),
  terminal: rgb(0x00e5ff), hangar: rgb(0x7fd0ff), tower: rgb(0xf0f0ff), tank: rgb(0xd0d0e0),
  plane: rgb(0xe8f0ff), livery: [0xff3b3b, 0x3d8bff, 0xffcc00, 0x8a5cff, 0x3cff7a].map(rgb),
  vab: rgb(0xd8dcff), stripe: rgb(0x3d8bff), launch: rgb(0xff4a2a), rocket: rgb(0xf4f4ff), booster: rgb(0xff8a00),
  army: rgb(0x9acd32), armyDark: rgb(0x6f9a2a), radar: rgb(0xc0c0d8),
  cooling: rgb(0xd0d4e0), hall: rgb(0x5ce1ff), boiler: rgb(0xb04dff), chimney: rgb(0xff4a2a), coal: rgb(0x606070),
  panel: rgb(0x3d6bff), frame: rgb(0x9090b0), turbine: rgb(0xf0f0ff), steel: rgb(0xb0b0c8),
  stone: rgb(0xe8dcc0), slate: rgb(0x8a8ab8), gold: rgb(0xffd23c), glass: rgb(0xffe0b0), hedge: rgb(0x2fbf4f),
  leaf: rgb(0x3cdf6a), trunk: rgb(0x8a5a2a), gravel: rgb(0xc8b890), court: rgb(0x3d8bff), crops: rgb(0x8fd13f),
  bunker: rgb(0x9a9ab8), mound: rgb(0x2f8f45),
};
const SUPERCAR_COLS = [0xff2a2a, 0xffd23c, 0x8fff3c, 0xf0f0f4, 0xff8a00, 0x00e5ff];

const HELI_COLS = [0xffd23c, 0xff4a2a, 0xe8f0ff, 0x5ce1ff];

export function siteItems(world, s) {
  if (!s.items) s.items = layoutSite(world, s);
  return s.items;
}

// Draw the parts of a site that belong to this chunk
export function buildSiteChunk(world, b, out, s, x0, z0) {
  const items = siteItems(world, s);
  const x1 = x0 + CHUNK, z1 = z0 + CHUNK;
  for (const it of items.list) {
    const [ax, az] = it.a;
    if (it.vehicle) {
      // a real vehicle you can take: drawn (with its collider) until you do.
      // TRAP: `continue` - the ordinary path below would push its collider
      // too, and a taken tank would leave an invisible wall behind
      if (ax >= x0 && ax < x1 && az >= z0 && az < z1 && !TAKEN.has(it.vehicle.id)) bakeVehicle(b, out, world, { ...it.vehicle });
      continue;
    }
    if (ax >= x0 && ax < x1 && az >= z0 && az < z1) {
      if (it.draw) it.draw(b);
      if (it.pickup) out.pickups.push(it.pickup);
      if (it.spinner) out.spinners.push(it.spinner);
    }
    if (it.cols) {
      for (const c of it.cols) if (c.x1 > x0 && c.x0 < x1 && c.z1 > z0 && c.z0 < z1) out.colliders.push(c);
    }
  }
}

// =====================================================================
// Layout toolkit, shared by every site type
// =====================================================================
function toolkit(world, s, list) {
  const W = (u, v) => world.siteToWorld(s, u, v);
  const y0 = s.flat ? s.h0 : null;
  const gy = (u, v) => (s.flat ? s.h0 : world.ground(...W(u, v)));
  const P = (u, y, v) => { const [x, z] = W(u, v); return [x, y, z]; };
  const aabb = (u0, v0, u1, v1) => {
    const [ax, az] = W(u0, v0), [bx, bz] = W(u1, v1);
    return { x0: Math.min(ax, bx), z0: Math.min(az, bz), x1: Math.max(ax, bx), z1: Math.max(az, bz) };
  };
  let pid = 0, vid = 0;
  const T = {
    W, P, aabb, gy, y0,
    add(item) { list.push(item); return item; },
    // something drawn by the chunk containing local point (u, v)
    at(u, v, draw, cols, extra = {}) { return T.add({ a: W(u, v), draw, cols, ...extra }); },
    col(u0, v0, u1, v1, top, bottom) { const c = aabb(u0, v0, u1, v1); c.top = top; if (bottom !== undefined) c.bottom = bottom; return c; },
    // a parked vehicle at (u, v), nose pointing along `dir` (+1 = +v)
    vehicle(type, u, v, dir, col = null, military = false) {
      const [x, z] = W(u, v), [x2, z2] = W(u, v + dir);
      const yaw = Math.atan2(x2 - x, z2 - z);
      T.add({ a: [x, z], vehicle: makeVehicle(`site${s.i},${s.j}:v${vid++}`, type, x, z, yaw, col, military) });
    },
    pickup(u, v, type) {
      const [x, z] = W(u, v);
      T.add({ a: [x, z], pickup: { id: `site${s.i},${s.j}:${pid++}`, x, z, type } });
    },
    // a straight line on (or above) the ground, split into chunk-sized pieces
    line(u0, v0, u1, v1, h, col, maxLen = 25) {
      const len = Math.hypot(u1 - u0, v1 - v0), n = Math.max(1, Math.ceil(len / maxLen));
      for (let i = 0; i < n; i++) {
        const a0 = i / n, a1 = (i + 1) / n;
        const ua = lerp(u0, u1, a0), va = lerp(v0, v1, a0), ub = lerp(u0, u1, a1), vb = lerp(v0, v1, a1);
        T.at((ua + ub) / 2, (va + vb) / 2, (b) => b.line(P(ua, gy(ua, va) + h, va), P(ub, gy(ub, vb) + h, vb), col));
      }
    },
    dashed(u0, v0, u1, v1, h, col, dash, gap) {
      const len = Math.hypot(u1 - u0, v1 - v0);
      for (let d = 0; d < len; d += dash + gap) {
        const e = Math.min(len, d + dash);
        T.line(lerp(u0, u1, d / len), lerp(v0, v1, d / len), lerp(u0, u1, e / len), lerp(v0, v1, e / len), h, col);
      }
    },
    // rectangle outline on the ground
    rectLines(u0, v0, u1, v1, h, col) {
      T.line(u0, v0, u1, v0, h, col); T.line(u1, v0, u1, v1, h, col);
      T.line(u1, v1, u0, v1, h, col); T.line(u0, v1, u0, v0, h, col);
    },
    // flat decal (tarmac, concrete pads) split into ~25m tiles
    decal(u0, v0, u1, v1, surf = SURF.NONE) {
      const nu = Math.max(1, Math.ceil(Math.abs(u1 - u0) / 25)), nv = Math.max(1, Math.ceil(Math.abs(v1 - v0) / 25));
      for (let i = 0; i < nu; i++) {
        for (let j = 0; j < nv; j++) {
          const ua = lerp(u0, u1, i / nu), ub = lerp(u0, u1, (i + 1) / nu);
          const va = lerp(v0, v1, j / nv), vb = lerp(v0, v1, (j + 1) / nv);
          T.at((ua + ub) / 2, (va + vb) / 2, (b) => {
            b.decals(true); b.mat = surf;
            b.quad(P(ua, gy(ua, va) + 0.1, va), P(ub, gy(ub, va) + 0.1, va), P(ub, gy(ub, vb) + 0.1, vb), P(ua, gy(ua, vb) + 0.1, vb));
            b.mat = SURF.NONE; b.decals(false);
          });
        }
      }
    },
    // round decal (launch pads, helipads) drawn by the chunk at its centre
    disc(u, v, r, surf, n = 16) {
      T.at(u, v, (b) => {
        const y = gy(u, v) + 0.1;
        const c = P(u, y, v);
        b.decals(true); b.mat = surf;
        for (let i = 0; i < n; i++) {
          const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
          b.tri(c, P(u + Math.cos(a0) * r, y, v + Math.sin(a0) * r), P(u + Math.cos(a1) * r, y, v + Math.sin(a1) * r));
        }
        b.mat = SURF.NONE; b.decals(false);
      });
    },
    // simple building: box with window bands, axis aligned in local space
    building(u0, v0, u1, v1, h, col, deco) {
      const y = gy((u0 + u1) / 2, (v0 + v1) / 2);
      T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
        const r = aabb(u0, v0, u1, v1);
        b.box(r.x0, y - 0.5, r.z0, r.x1, y + h, r.z1, col);
        if (deco) deco(b, r, y);
      }, [T.col(u0, v0, u1, v1, y + h)]);
    },
  };
  return T;
}

// windows: horizontal glazing bands + mullions all round a world AABB
function glazing(b, r, y, h, col, every = 4, bandLo = 1, bandHi = null) {
  const top = y + (bandHi ?? h - 1.5), bot = y + bandLo;
  const dimc = [col[0] * 0.6, col[1] * 0.6, col[2] * 0.6];
  b.rect(r.x0, bot, r.z0, r.x1, r.z1, dimc);
  b.rect(r.x0, top, r.z0, r.x1, r.z1, dimc);
  for (let x = r.x0 + every; x < r.x1 - 0.5; x += every) {
    b.line([x, bot, r.z0], [x, top, r.z0], dimc); b.line([x, bot, r.z1], [x, top, r.z1], dimc);
  }
  for (let z = r.z0 + every; z < r.z1 - 0.5; z += every) {
    b.line([r.x0, bot, z], [r.x0, top, z], dimc); b.line([r.x1, bot, z], [r.x1, top, z], dimc);
  }
}

// lattice tower (masts, launch towers, radar, pylons)
function lattice(b, x, y, z, w0, w1, h, col, step = 5) {
  const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const corner = (t, sx, sz) => { const w = lerp(w0, w1, t); return [x + sx * w, y + h * t, z + sz * w]; };
  const n = Math.max(1, Math.round(h / step));
  for (let s = 0; s < n; s++) {
    const t0 = s / n, t1 = (s + 1) / n;
    for (let i = 0; i < 4; i++) {
      const [ax, az] = cs[i], [bx, bz] = cs[(i + 1) % 4];
      b.line(corner(t0, ax, az), corner(t1, ax, az), col);
      b.line(corner(t0, ax, az), corner(t1, bx, bz), col);
      b.line(corner(t1, ax, az), corner(t1, bx, bz), col);
    }
  }
}

// vertical cylinder from a circle footprint (tanks, chimneys, rockets)
function cylinder(b, x, z, r, y0, y1, col, n = 10, rings = 0) {
  const poly = circlePoly(x, z, r, n);
  b.prism(poly, y0, y1, col, true);
  for (let i = 1; i <= rings; i++) b.polyRing(poly, lerp(y0, y1, i / (rings + 1)), col);
}

// wireframe sphere (fuel tanks)
function sphere(b, x, y, z, r, col) {
  const lat = 5, lon = 10;
  const pt = (i, j) => {
    const phi = (i / lat) * Math.PI - Math.PI / 2, th = (j / lon) * Math.PI * 2;
    return [x + Math.cos(phi) * Math.cos(th) * r, y + Math.sin(phi) * r, z + Math.cos(phi) * Math.sin(th) * r];
  };
  for (let i = 0; i < lat; i++) {
    for (let j = 0; j < lon; j++) {
      const a = pt(i, j), bb = pt(i + 1, j), c = pt(i + 1, j + 1), d = pt(i, j + 1);
      b.line(a, bb, col);
      if (i > 0) b.line(a, d, col);
      b.quad(a, bb, c, d);
    }
  }
}

// =====================================================================
// Perimeters: fences (most sites) or fortified walls (military)
// =====================================================================
function perimeter(T, s, kind) {
  const { L, D, gateU } = s;
  const sides = [[0, 0, L, 0], [L, 0, L, D], [L, D, 0, D], [0, D, 0, 0]];
  const gap = kind === 'wall' ? 11 : kind === 'estate' ? 5 : 9;
  for (const [ua, va, ub, vb] of sides) {
    let ranges = [[0, 1]];
    if (va === 0 && vb === 0) ranges = [[0, (gateU - gap) / L], [(gateU + gap) / L, 1]];   // gate gap
    for (const [t0, t1] of ranges) {
      const len = Math.hypot(ub - ua, vb - va) * (t1 - t0), n = Math.max(1, Math.ceil(len / 25));
      for (let i = 0; i < n; i++) {
        const p0 = lerp(t0, t1, i / n), p1 = lerp(t0, t1, (i + 1) / n);
        const u0 = lerp(ua, ub, p0), v0 = lerp(va, vb, p0), u1 = lerp(ua, ub, p1), v1 = lerp(va, vb, p1);
        if (kind === 'wall') wallPiece(T, u0, v0, u1, v1);
        else if (kind === 'estate') estateWall(T, u0, v0, u1, v1);
        else fencePiece(T, u0, v0, u1, v1);
      }
    }
  }
  // the gate
  if (kind === 'wall') fortifiedGate(T, s);
  else if (kind === 'estate') estateGate(T, s);
  else {
    const y = T.y0;
    T.at(gateU + 14, 4, (b) => {
      const r = T.aabb(gateU + 11, 1, gateU + 17, 7);
      b.box(r.x0, y, r.z0, r.x1, y + 3, r.z1, C.wall);                          // gatehouse
      b.line(T.P(gateU + 9, y + 1.1, 0), T.P(gateU + 2, y + 6, 0), C.barrier);  // raised barrier
    }, [T.col(gateU + 11, 1, gateU + 17, 7, y + 3)]);
  }
}

function fencePiece(T, u0, v0, u1, v1) {
  const y = T.y0 ?? T.gy(u0, v0);
  T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
    b.line(T.P(u0, y, v0), T.P(u0, y + 2.6, v0), C.fence);
    for (const h of [0.5, 1.4, 2.3]) b.line(T.P(u0, y + h, v0), T.P(u1, y + h, v1), C.fence);
  }, [T.col(Math.min(u0, u1) - 0.3, Math.min(v0, v1) - 0.3, Math.max(u0, u1) + 0.3, Math.max(v0, v1) + 0.3, y + 2.6)]);
}

// Fortified concrete wall: 1.2m thick, 5m high, with a walkway parapet
function wallPiece(T, u0, v0, u1, v1) {
  const y = T.y0, h = 5, t = 0.6;
  const horiz = v0 === v1;
  const a = horiz ? [Math.min(u0, u1), v0 - t, Math.max(u0, u1), v0 + t] : [u0 - t, Math.min(v0, v1), u0 + t, Math.max(v0, v1)];
  T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
    const r = T.aabb(...a);
    b.box(r.x0, y - 0.5, r.z0, r.x1, y + h, r.z1, C.wall);
    // crenellations along the top
    const len = horiz ? r.x1 - r.x0 : r.z1 - r.z0;
    for (let d = 1; d < len - 1; d += 3) {
      if (horiz) b.box(r.x0 + d, y + h, r.z0, r.x0 + d + 1.5, y + h + 0.9, r.z1, C.wall);
      else b.box(r.x0, y + h, r.z0 + d, r.x1, y + h + 0.9, r.z0 + d + 1.5, C.wall);
    }
  }, [T.col(...a, y + h + 1)]);
}

function watchtower(T, u, v, col) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const r = T.aabb(u - 4, v - 4, u + 4, v + 4);
    b.box(r.x0, y - 0.5, r.z0, r.x1, y + 11, r.z1, col);
    b.box(r.x0 - 0.8, y + 11, r.z0 - 0.8, r.x1 + 0.8, y + 12.2, r.z1 + 0.8, col);
    // firing slits
    for (const hh of [4, 8]) b.rect(r.x0 - 0.05, y + hh, r.z0 - 0.05, r.x1 + 0.05, r.z1 + 0.05, [col[0] * 0.5, col[1] * 0.5, col[2] * 0.5]);
    // searchlight
    b.line([(r.x0 + r.x1) / 2, y + 12.2, (r.z0 + r.z1) / 2], [(r.x0 + r.x1) / 2, y + 14, (r.z0 + r.z1) / 2], C.yellow);
  }, [T.col(u - 4.8, v - 4.8, u + 4.8, v + 4.8, y + 12.2)]);
}

// Military gate: two gate towers, an overhead gantry you drive under, a
// raised barrier and staggered blast blocks forming a slow-down chicane
// (still wide enough for a car)
function fortifiedGate(T, s) {
  const { gateU } = s, y = T.y0;
  for (const side of [-1, 1]) watchtower(T, gateU + side * 15, 0, C.wall);
  T.at(gateU, 0, (b) => {
    b.line(T.P(gateU - 11, y + 8, 0), T.P(gateU + 11, y + 8, 0), C.wall);
    b.line(T.P(gateU - 11, y + 9.5, 0), T.P(gateU + 11, y + 9.5, 0), C.wall);
    for (let u = -10; u <= 10; u += 4) b.line(T.P(gateU + u, y + 8, 0), T.P(gateU + u + 2, y + 9.5, 0), C.wall);
    b.line(T.P(gateU + 8, y + 1.1, 3), T.P(gateU + 2, y + 6.5, 3), C.barrier);  // barrier: raised
  });
  // chicane blocks: left then right, 8m apart
  for (const [du, dv] of [[-4.5, 14], [4.5, 24]]) {
    T.at(gateU + du, dv, (b) => {
      const r = T.aabb(gateU + du - 3, dv - 0.8, gateU + du + 3, dv + 0.8);
      b.box(r.x0, y, r.z0, r.x1, y + 1.1, r.z1, C.barrier);
    }, [T.col(gateU + du - 3, dv - 0.8, gateU + du + 3, dv + 0.8, y + 1.1)]);
  }
}

// helipad: H in a circle (as lines on the ground)
function helipad(T, u, v, r, col) {
  const y = T.y0 + 0.16;
  T.at(u, v, (b) => {
    const pts = circlePoly(0, 0, r, 16).map(([a, c]) => T.P(u + a, y, v + c));
    b.ring(pts, col);
    const h = r * 0.45;
    b.line(T.P(u - h, y, v - h), T.P(u - h, y, v + h), col);
    b.line(T.P(u + h, y, v - h), T.P(u + h, y, v + h), col);
    b.line(T.P(u - h, y, v), T.P(u + h, y, v), col);
  });
}

// =====================================================================
// Aircraft (parked, so static wireframes). Helicopters, tanks and lorries
// are real vehicles now: see T.vehicle and vehicles.js
// =====================================================================
// Airliner. Local frame: nose at (u, v), fuselage along `dir` (+1 = +v).
function airliner(T, u, v, dir, scale, livery) {
  const y = T.y0;
  const len = 40 * scale, span = 36 * scale, R = 2.3 * scale, hc = 3.4 * scale;
  // point in plane coords: a = along from nose, up, s = sideways (+u)
  const Q = (a, up, sd) => T.P(u + sd, y + up, v + a * dir);
  T.at(u, v + len * 0.5 * dir, (b) => {
    // fuselage: rings of an 8-sided tube, tapering at both ends
    const rings = [[1.2, 0.35], [4, 0.85], [8, 1], [30, 1], [36, 0.6], [len / scale, 0.15]].map(([a, k]) => [a * scale, k]);
    const ring = (a, k) => Array.from({ length: 8 }, (_, i) => {
      const t = (i / 8) * Math.PI * 2;
      return Q(a, hc + Math.sin(t) * R * k + (a > 30 * scale ? (a - 30 * scale) * 0.12 : 0), Math.cos(t) * R * k);
    });
    let prev = null;
    for (const [a, k] of rings) {
      const r = ring(a, k);
      b.ring(r, C.plane);
      if (prev) for (let i = 0; i < 8; i++) { b.line(prev[i], r[i], C.plane); b.quad(prev[i], prev[(i + 1) % 8], r[(i + 1) % 8], r[i]); }
      prev = r;
    }
    const nose = Q(0, hc - 0.2 * scale, 0), first = ring(rings[0][0], rings[0][1]);
    for (let i = 0; i < 8; i++) { b.line(nose, first[i], C.plane); b.tri(nose, first[i], first[(i + 1) % 8]); }
    // livery stripe + cockpit windows
    b.line(Q(4 * scale, hc + 0.5 * scale, R * 0.95), Q(30 * scale, hc + 0.5 * scale, R * 0.95), livery);
    b.line(Q(4 * scale, hc + 0.5 * scale, -R * 0.95), Q(30 * scale, hc + 0.5 * scale, -R * 0.95), livery);
    // wings (swept)
    for (const sd of [-1, 1]) {
      const w = [Q(13 * scale, hc - 1 * scale, 0), Q(21 * scale, hc - 1 * scale, 0), Q(27 * scale, hc - 0.2 * scale, sd * span / 2), Q(24 * scale, hc - 0.2 * scale, sd * span / 2)];
      b.ring(w, C.plane); b.quad(w[0], w[1], w[2], w[3]);
      // engine nacelle under the wing
      const ea = 15 * scale, es = sd * 7 * scale, er = 1.1 * scale, ey = hc - 2.6 * scale;
      const e0 = Array.from({ length: 6 }, (_, i) => { const t = i / 6 * Math.PI * 2; return Q(ea, ey + Math.sin(t) * er, es + Math.cos(t) * er); });
      const e1 = Array.from({ length: 6 }, (_, i) => { const t = i / 6 * Math.PI * 2; return Q(ea + 5 * scale, ey + Math.sin(t) * er, es + Math.cos(t) * er); });
      b.ring(e0, C.plane); b.ring(e1, C.plane);
      for (let i = 0; i < 6; i += 2) b.line(e0[i], e1[i], C.plane);
      // tailplane
      const t = [Q(35 * scale, hc + 0.6 * scale, 0), Q(39 * scale, hc + 0.8 * scale, 0), Q(40 * scale, hc + 1 * scale, sd * 7 * scale), Q(38 * scale, hc + 1 * scale, sd * 7 * scale)];
      b.ring(t, C.plane); b.quad(t[0], t[1], t[2], t[3]);
    }
    // tail fin in livery colour
    const fin = [Q(31 * scale, hc + 1.5 * scale, 0), Q(39.5 * scale, hc + 1.5 * scale, 0), Q(40 * scale, hc + 9 * scale, 0), Q(36 * scale, hc + 9 * scale, 0)];
    b.ring(fin, livery); b.quad(fin[0], fin[1], fin[2], fin[3]);
    // landing gear
    for (const [a, sd] of [[5, 0], [19, -2.5], [19, 2.5]]) b.line(Q(a * scale, 0, sd * scale), Q(a * scale, hc - R * 0.9, sd * scale), C.steel);
  }, [T.col(u - span / 2, Math.min(v, v + len * dir), u + span / 2, Math.max(v, v + len * dir), y + 6 * scale)]);
}

// Arched hangar; doors on the face towards `doorDir` (-1 = towards small v)
function hangar(T, u0, v0, u1, v1, col, doorDir) {
  const y = T.y0, wall = 6, rise = (u1 - u0) * 0.22;
  T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
    const r = T.aabb(u0, v0, u1, v1);
    b.box(r.x0, y - 0.5, r.z0, r.x1, y + wall, r.z1, col, true);
    // arched roof: half-ellipse across u, extruded along v
    const n = 8, arch = (vv) => Array.from({ length: n + 1 }, (_, i) => {
      const t = i / n * Math.PI;
      return T.P(lerp(u0, u1, (1 - Math.cos(t)) / 2), y + wall + Math.sin(t) * rise, vv);
    });
    const steps = Math.max(2, Math.round(Math.abs(v1 - v0) / 10));
    let prev = null;
    for (let k = 0; k <= steps; k++) {
      const a = arch(lerp(v0, v1, k / steps));
      for (let i = 0; i < n; i++) b.line(a[i], a[i + 1], col);
      if (prev) for (let i = 0; i <= n; i++) { b.line(prev[i], a[i], col); if (i < n) b.quad(prev[i], prev[i + 1], a[i + 1], a[i]); }
      prev = a;
    }
    // big sliding doors
    const dv = doorDir < 0 ? v0 : v1;
    const du0 = lerp(u0, u1, 0.08), du1 = lerp(u0, u1, 0.92);
    b.ring([T.P(du0, y, dv), T.P(du1, y, dv), T.P(du1, y + wall - 0.4, dv), T.P(du0, y + wall - 0.4, dv)], col);
    for (let k = 1; k < 5; k++) { const u = lerp(du0, du1, k / 5); b.line(T.P(u, y, dv), T.P(u, y + wall - 0.4, dv), col); }
  }, [T.col(u0, v0, u1, v1, y + wall + rise)]);
}

// =====================================================================
// Layouts
// =====================================================================
function layoutSite(world, s) {
  const list = [];
  const T = toolkit(world, s, list);
  const rnd = mulberry32(hash32(s.i, s.j, world.seed * 13 + 77));
  const out = { list, turbines: [] };
  ({ airport, spaceport, military, power, solar, wind, estate })[s.type](T, s, rnd, out, world);
  return out;
}

// ---------------------------------------------------------------- AIRPORT
// gate -> car park -> terminal -> jet bridges -> apron -> taxiway -> runway.
// Runway rule: nothing taller than a windsock in the runway strip.
function airport(T, s, rnd) {
  const { L, gateU } = s, y = T.y0;
  perimeter(T, s, 'fence');
  // entry road + car park
  T.decal(gateU - STREET_HALF, 0, gateU + STREET_HALF, 46);
  for (let v = 12; v <= 40; v += 7) {
    for (let u = gateU - 70; u <= gateU + 70; u += 3) {
      if (Math.abs(u - gateU) < 7) continue;
      T.line(u, v, u, v + 4.5, 0.15, C.white, 10);
    }
  }
  // terminal: long glass building with a canopy and a sign
  const tu0 = L / 2 - 120, tu1 = L / 2 + 120;
  T.building(tu0, 48, tu1, 88, 14, C.terminal, (b, r, yy) => {
    glazing(b, r, yy, 14, C.terminal, 4, 1.2, 11);
    b.rect(r.x0 - 3, yy + 14.3, r.z0 - 3, r.x1 + 3, r.z1 + 3, C.terminal);   // roof overhang
  });
  T.at(L / 2, 47, (b) => {
    const r = T.aabb(L / 2 - 18, 46.4, L / 2 + 18, 47);
    b.box(r.x0, y + 15, r.z0, r.x1, y + 19, r.z1, C.yellow);
    for (let k = 1; k <= 2; k++) b.line(T.P(L / 2 - 14, y + 15 + k * 1.3, 46.3), T.P(L / 2 + 14, y + 15 + k * 1.3, 46.3), C.yellow);
  });
  // stands: jet bridges + airliners, a smaller regional jet at one end
  const stands = [L / 2 - 85, L / 2, L / 2 + 85];
  stands.forEach((su, k) => {
    T.at(su, 98, (b) => {
      const r = T.aabb(su - 1.6, 88, su + 1.6, 108);
      b.box(r.x0, y + 4, r.z0, r.x1, y + 7, r.z1, C.terminal);
      b.line(T.P(su, y, 104), T.P(su, y + 4, 104), C.steel);
    });
    const scale = k === 2 ? 0.7 : 0.95 + rnd() * 0.1;
    airliner(T, su, 110, 1, scale, C.livery[Math.floor(rnd() * C.livery.length)]);
    T.line(su, 160, su, 180, 0.15, C.yellow);                       // lead-in line
  });
  // control tower (beside the terminal, well clear of the runway)
  const cu = L / 2 + 170, cv = 70;
  T.at(cu, cv, (b) => {
    const r = T.aabb(cu - 2.5, cv - 2.5, cu + 2.5, cv + 2.5);
    b.box(r.x0, y - 0.5, r.z0, r.x1, y + 30, r.z1, C.tower);
    const [x, z] = T.W(cu, cv);
    const cab = circlePoly(x, z, 5.5, 8), roof = circlePoly(x, z, 6.5, 8);
    b.prism(cab, y + 30, y + 35, C.terminal, true, 2);
    b.prism(roof, y + 35, y + 35.6, C.tower);
    b.line([x, y + 35.6, z], [x, y + 41, z], C.tower);
    b.line([x, y + 41, z], [x, y + 42, z], C.red);
  }, [T.col(cu - 6.5, cv - 6.5, cu + 6.5, cv + 6.5, y + 36)]);
  // hangars at the left end, doors facing the apron
  hangar(T, 20, 105, 85, 160, C.hangar, 1);
  hangar(T, 95, 105, 160, 160, C.hangar, 1);
  T.pickup(90, 170, 'repair');
  // helicopter pads at the right end with a mix of helicopters
  for (let k = 0; k < 3; k++) {
    const hu = L - 120 + k * 40, hv = 128;
    helipad(T, hu, hv, 9, C.yellow);
    if (k < 2 || rnd() < 0.5) T.vehicle('heli', hu, hv, rnd() < 0.5 ? 1 : -1, HELI_COLS[Math.floor(rnd() * HELI_COLS.length)]);
  }
  // fuel farm near the gate, inside a bund wall
  for (let k = 0; k < 3; k++) {
    const fu = L - 100 + k * 22, fv = 50;
    T.at(fu, fv, (b) => { const [x, z] = T.W(fu, fv); cylinder(b, x, z, 7, y - 0.3, y + 9, C.tank, 12, 2); }, [T.col(fu - 7, fv - 7, fu + 7, fv + 7, y + 9)]);
  }
  T.rectLines(L - 118, 38, L - 34, 64, 1, C.tank);
  T.pickup(L - 80, 80, 'fuel');
  T.pickup(L / 2 + 42, 140, 'fuel');
  // taxiway (+ connectors) and runway
  T.decal(30, 176, L - 30, 194);
  T.line(30, 185, L - 30, 185, 0.15, C.yellow, 25);
  for (const cu2 of [L / 2 - 160, L / 2 + 160]) T.decal(cu2 - 9, 160, cu2 + 9, 176);
  for (const cu2 of [40, L - 40]) { T.decal(cu2 - 9, 194, cu2 + 9, 239); T.line(cu2, 185, cu2, 255, 0.15, C.yellow); }
  const rv = 255, rw = 16, ru0 = 20, ru1 = L - 20;
  T.decal(ru0, rv - rw, ru1, rv + rw);
  T.line(ru0, rv - rw + 1, ru1, rv - rw + 1, 0.15, C.white);
  T.line(ru0, rv + rw - 1, ru1, rv + rw - 1, 0.15, C.white);
  T.dashed(ru0 + 70, rv, ru1 - 70, rv, 0.15, C.white, 30, 20);
  for (const [a, dir] of [[ru0 + 6, 1], [ru1 - 6, -1]]) {
    // threshold "piano keys"
    for (let k = 0; k < 8; k++) {
      const vv = rv - rw + 2.5 + k * 3.7 + (k >= 4 ? 1.5 : 0);
      T.rectLines(Math.min(a, a + 30 * dir), vv, Math.max(a, a + 30 * dir), vv + 1.8, 0.15, C.white);
    }
    // touchdown zone bars
    for (const sd of [-1, 1]) T.rectLines(Math.min(a + 130 * dir, a + 152 * dir), rv + sd * 7 - 1.5, Math.max(a + 130 * dir, a + 152 * dir), rv + sd * 7 + 1.5, 0.15, C.white);
    // approach light bars
    for (const du of [-8, -14]) T.line(a + du * dir, rv - 6, a + du * dir, rv + 6, 1.2, C.red);
  }
  // edge lights every 60m
  for (let u = ru0; u <= ru1; u += 60) {
    for (const sd of [-1, 1]) T.at(u, rv + sd * (rw + 1.5), (b) => b.line(T.P(u, y, rv + sd * (rw + 1.5)), T.P(u, y + 0.7, rv + sd * (rw + 1.5)), C.white));
  }
  // windsock beside the runway (the only thing allowed in the strip)
  const wu = L / 2 + 60, wv = 295;
  T.at(wu, wv, (b) => {
    b.line(T.P(wu, y, wv), T.P(wu, y + 6, wv), C.steel);
    for (let k = 0; k < 4; k++) b.ring(circlePoly(0, 0, 0.6 - k * 0.1, 6).map(([a, c]) => T.P(wu + 0.4 + k * 0.9, y + 5.6 + c, wv + a)), k % 2 ? C.white : C.booster);
  });
}

// ---------------------------------------------------------------- SPACEPORT
// assembly building + control centre at the front, crawlerway to two launch
// pads at the back (well apart, and far from everything else).
function spaceport(T, s, rnd) {
  const { L, D } = s, y = T.y0;
  perimeter(T, s, 'fence');
  for (const [u, v] of [[6, 6], [L - 6, 6], [L - 6, D - 6], [6, D - 6]]) {
    T.at(u, v, (b) => {
      const [x, z] = T.W(u, v);
      lattice(b, x, y, z, 1.6, 1.6, 9, C.steel, 3);
      b.box(x - 2.2, y + 9, z - 2.2, x + 2.2, y + 11.5, z + 2.2, C.steel);
    }, [T.col(u - 2.2, v - 2.2, u + 2.2, v + 2.2, y + 11.5)]);
  }
  // Vehicle Assembly Building: huge, striped, giant doors facing the pads, flag on the front
  const vu = L / 2;
  T.building(vu - 45, 50, vu + 45, 120, 100, C.vab, (b, r, yy) => {
    for (let x = r.x0 + 6; x < r.x1; x += 6) { b.line([x, yy, r.z0], [x, yy + 100, r.z0], C.stripe); b.line([x, yy, r.z1], [x, yy + 100, r.z1], C.stripe); }
    for (let z = r.z0 + 6; z < r.z1; z += 6) { b.line([r.x0, yy, z], [r.x0, yy + 100, z], C.stripe); b.line([r.x1, yy, z], [r.x1, yy + 100, z], C.stripe); }
    // tall door facing the pads
    for (let k = 0; k <= 8; k++) b.line(T.P(vu - 14, yy + k * 10.5, 120.2), T.P(vu + 14, yy + k * 10.5, 120.2), C.white);
    b.line(T.P(vu - 14, yy, 120.2), T.P(vu - 14, yy + 84, 120.2), C.white);
    b.line(T.P(vu + 14, yy, 120.2), T.P(vu + 14, yy + 84, 120.2), C.white);
    // flag on the front face
    for (let k = 0; k < 7; k++) b.line(T.P(vu - 20, yy + 62 + k * 2, 49.8), T.P(vu + 20, yy + 62 + k * 2, 49.8), k % 2 ? C.white : C.red);
    b.ring([T.P(vu - 20, yy + 68, 49.7), T.P(vu - 6, yy + 68, 49.7), T.P(vu - 6, yy + 75, 49.7), T.P(vu - 20, yy + 75, 49.7)], C.stripe);
  });
  // launch control centre with satellite dishes
  T.building(vu + 70, 55, vu + 140, 85, 14, C.terminal, (b, r, yy) => {
    glazing(b, r, yy, 14, C.terminal, 3, 1, 12);
    for (const k of [0.3, 0.7]) {
      const x = lerp(r.x0, r.x1, k), z = (r.z0 + r.z1) / 2;
      b.ring(circlePoly(0, 0, 4, 10).map(([a, c]) => [x + a, yy + 18 + c * 0.7, z + c * 0.7]), C.white);
      b.line([x, yy + 14, z], [x, yy + 18, z], C.steel);
    }
  });
  T.pickup(vu + 105, 95, 'repair');
  // crawlerway: twin gravel tracks to a split, then to each pad
  const pads = [vu - 140, vu + 140], pv = D - 75;   // pads at the very back
  T.decal(vu - 14, 120, vu - 5, 340, SURF.CONCRETE); T.decal(vu + 5, 120, vu + 14, 340, SURF.CONCRETE);
  T.decal(pads[0] - 14, 330, pads[1] + 14, 348, SURF.CONCRETE);
  for (const pu of pads) { T.decal(pu - 14, 348, pu - 5, pv - 30, SURF.CONCRETE); T.decal(pu + 5, 348, pu + 14, pv - 30, SURF.CONCRETE); }
  // blockhouse bunker for the launch crew
  T.building(40, 250, 80, 268, 3.5, C.wall, (b, r, yy) => {
    b.line([r.x0, yy + 3.5, r.z0], [r.x0 - 4, yy, r.z0], C.wall); b.line([r.x1, yy + 3.5, r.z0], [r.x1 + 4, yy, r.z0], C.wall);
  });
  T.pickup(60, 280, 'ammo');

  pads.forEach((pu, k) => {
    T.disc(pu, pv, 38, SURF.CONCRETE);
    T.decal(pu - 4, pv - 36, pu + 4, pv - 4);                                // flame trench
    launchTower(T, pu + 15, pv);
    rocket(T, pu, pv, k === 0 || rnd() < 0.5);
    // lightning masts with catenary wires between their tops
    const masts = [[-45, -45], [45, -45], [45, 45], [-45, 45]].map(([a, c]) => [pu + a, pv + c]);
    masts.forEach(([mu, mv], m) => {
      T.at(mu, mv, (b) => {
        b.line(T.P(mu, y, mv), T.P(mu, y + 95, mv), C.steel);
        const [nu, nv] = masts[(m + 1) % 4];
        let prev = null;
        for (let i = 0; i <= 8; i++) {
          const t = i / 8;
          const p = T.P(lerp(mu, nu, t), y + 95 - Math.sin(t * Math.PI) * 14, lerp(mv, nv, t));
          if (prev) b.line(prev, p, C.steel);
          prev = p;
        }
      }, [T.col(mu - 0.6, mv - 0.6, mu + 0.6, mv + 0.6, y + 95)]);
    });
    // propellant spheres behind the pad
    for (const du of [-22, 22]) {
      const su = pu + du, sv = pv + 55;
      T.at(su, sv, (b) => { const [x, z] = T.W(su, sv); sphere(b, x, y + 8, z, 7, C.tank); b.line([x, y, z], [x, y + 1.2, z], C.tank); },
        [T.col(su - 7, sv - 7, su + 7, sv + 7, y + 15)]);
    }
    T.pickup(pu, pv + 30, k === 0 ? 'fuel' : 'repair');
  });
  T.pickup(vu, 300, 'fuel');
}

function launchTower(T, u, v) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const [x, z] = T.W(u, v);
    lattice(b, x, y, z, 3, 3, 85, C.launch, 5);
    // service arms reaching across to the rocket, and a hammerhead crane on top
    const [rx, rz] = T.W(u - 15, v);
    for (const h of [38, 58]) { b.line([x, y + h, z], [rx, y + h, rz], C.launch); b.line([x, y + h + 1.5, z], [rx, y + h + 1.5, rz], C.launch); }
    const [cx2, cz2] = T.W(u - 10, v), [cx3, cz3] = T.W(u + 12, v);
    b.line([cx2, y + 88, cz2], [cx3, y + 88, cz3], C.launch);
    b.line([x, y + 85, z], [x, y + 92, z], C.launch);
    b.line([x, y + 92, z], [cx2, y + 88, cz2], C.launch); b.line([x, y + 92, z], [cx3, y + 88, cz3], C.launch);
    b.line([cx2, y + 88, cz2], [cx2, y + 76, cz2], C.steel);
    b.line([x, y + 92, z], [x, y + 94, z], C.red);
  }, [T.col(u - 3.2, v - 3.2, u + 3.2, v + 3.2, y + 92)]);
}

// Rocket on the pad: core stage, upper stage, fairing (+ optional boosters)
function rocket(T, u, v, boosters) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const [x, z] = T.W(u, v);
    const r = 3.2, base = y + 4;
    // engine bells under the core
    for (const [a, c] of [[-1.2, -1.2], [1.2, -1.2], [1.2, 1.2], [-1.2, 1.2]]) b.cone(x + a, base - 3.5, z + c, 0.9, 3.5, 6, C.steel, false);
    cylinder(b, x, z, r, base, base + 48, C.rocket, 10, 5);
    b.polyRing(circlePoly(x, z, r, 10), base + 46, C.booster);
    cylinder(b, x, z, r * 0.92, base + 48, base + 66, C.rocket, 10, 1);
    // ogive fairing: stacked rings narrowing to a point
    let prev = circlePoly(x, z, r * 1.05, 10), yy = base + 66;
    b.ring(prev.map(([a, c]) => [a, yy, c]), C.rocket);
    for (const [k, dy] of [[0.9, 5], [0.65, 4], [0.3, 3]]) {
      const ring = circlePoly(x, z, r * k, 10);
      for (let i = 0; i < 10; i++) {
        b.line([prev[i][0], yy, prev[i][1]], [ring[i][0], yy + dy, ring[i][1]], C.rocket);
        b.quad([prev[i][0], yy, prev[i][1]], [prev[(i + 1) % 10][0], yy, prev[(i + 1) % 10][1]], [ring[(i + 1) % 10][0], yy + dy, ring[(i + 1) % 10][1]], [ring[i][0], yy + dy, ring[i][1]]);
      }
      prev = ring; yy += dy;
    }
    b.cone(x, yy, z, r * 0.3, 2.5, 10, C.rocket);
    if (boosters) {
      for (const sd of [-1, 1]) {
        const [bx, bz] = T.W(u + sd * (r + 1.9), v);
        cylinder(b, bx, bz, 1.8, base, base + 32, C.booster, 8, 3);
        b.cone(bx, base + 32, bz, 1.8, 5, 8, C.booster);
        b.cone(bx, base - 2.5, bz, 1.1, 2.5, 6, C.steel, false);
      }
    }
    // hold-down frame on the pad
    b.rect(x - 6, y + 0.3, z - 6, x + 6, z + 6, C.steel);
    for (const [a, c] of [[-6, -6], [6, -6], [6, 6], [-6, 6]]) b.line([x + a, y, z + c], [x + a * 0.5, base, z + c * 0.5], C.steel);
  }, [T.col(u - 9, v - 9, u + 9, v + 9, y + 80)]);
}

// ---------------------------------------------------------------- MILITARY
// Fortified: concrete walls, watchtowers on every corner, a gate you drive
// under with a chicane behind it. Barracks by the gate, vehicle park in the
// middle, hangars + helipads, radar and ammo bunkers at the back.
function military(T, s, rnd) {
  const { L, D, gateU } = s, y = T.y0;
  perimeter(T, s, 'wall');
  for (const [u, v] of [[0, 0], [L, 0], [L, D], [0, D]]) watchtower(T, u, v, C.wall);
  // main road from the gate to a cross road
  T.decal(gateU - STREET_HALF, 2, gateU + STREET_HALF, 210);
  T.decal(30, 196, L - 30, 204);
  // barracks rows near the gate
  for (const [v0, v1] of [[40, 54], [70, 84]]) {
    for (let u = 30; u + 40 <= L - 30; u += 55) {
      if (u < gateU + 12 && u + 40 > gateU - 12) continue;
      T.building(u, v0, u + 40, v1, 7, C.army, (b, r, yy) => {
        b.rect(r.x0, yy + 3.5, r.z0, r.x1, r.z1, C.armyDark);
        const alongX = r.x1 - r.x0 > r.z1 - r.z0;
        const n = 9;
        for (let k = 1; k < n; k++) {
          const t = k / n;
          if (alongX) { const x = lerp(r.x0, r.x1, t); for (const zz of [r.z0, r.z1]) b.rect(x - 0.6, yy + 1.2, zz - 0.02, x + 0.6, zz + 0.02, C.armyDark); }
          else { const z = lerp(r.z0, r.z1, t); for (const xx of [r.x0, r.x1]) b.rect(xx - 0.02, yy + 1.2, z - 0.6, xx + 0.02, z + 0.6, C.armyDark); }
        }
        b.gable(r.x0, yy + 7, r.z0, r.x1, r.z1, 2, C.army);
      });
    }
  }
  // HQ with a flagpole, parade ground on the other side of the road
  const hqLeft = gateU > L / 2;
  const hq0 = hqLeft ? gateU - 70 : gateU + 20;
  T.building(hq0, 100, hq0 + 50, 125, 10, C.army, (b, r, yy) => glazing(b, r, yy, 10, C.army, 3, 1, 8));
  T.at(hq0 + 25, 96, (b) => {
    b.line(T.P(hq0 + 25, y, 96), T.P(hq0 + 25, y + 14, 96), C.steel);
    for (let k = 0; k < 3; k++) b.line(T.P(hq0 + 25, y + 13 - k * 0.8, 96), T.P(hq0 + 30, y + 13 - k * 0.8, 96), k === 1 ? C.white : C.red);
  });
  T.pickup(hq0 + 25, 135, 'ammo');
  const pg0 = hqLeft ? gateU + 20 : gateU - 110;
  T.rectLines(pg0, 100, pg0 + 90, 150, 0.15, C.white);
  T.line(pg0 + 45, 100, pg0 + 45, 150, 0.15, C.white);
  // vehicle park: a row of tanks and a row of lorries either side of the
  // road, all fuelled and armed (it's the army). Rule: every fourth bay in
  // the lorry row holds an armoured car instead.
  let bay = 0;
  for (let u = 35; u <= L - 35; u += 14) {
    if (Math.abs(u - gateU) < 14) continue;
    T.vehicle('tank', u, 222, -1, null, true);
    T.vehicle(bay++ % 4 === 3 ? 'armoured' : 'truck', u, 248, -1, null, true);
  }
  T.pickup(gateU + 25, 235, 'ammo');
  // hangars at the back, helipads in front of them
  const hw = Math.min(80, (L - 140) / 3);
  for (let k = 0; k < 3; k++) {
    const u0 = 40 + k * (hw + 30);
    hangar(T, u0, 300, u0 + hw, D - 25, C.armyDark, -1);
    const hu = u0 + hw / 2;
    helipad(T, hu, 270, 9, C.white);
    if (k < 2) T.vehicle('gunship', hu, 270, -1, null, true);
  }
  T.pickup(80, 285, 'repair');
  // radar on a lattice tower (the dish spins), comms mast, ammo bunkers
  const ru = L - 40, rv = 200;
  T.at(ru, rv + 20, (b) => { const [x, z] = T.W(ru, rv + 20); lattice(b, x, y, z, 2, 1, 20, C.radar, 4); },
    [T.col(ru - 2, rv + 18, ru + 2, rv + 22, y + 20)], { spinner: { kind: 'radar', x: T.W(ru, rv + 20)[0], y: y + 21, z: T.W(ru, rv + 20)[1], r: 5 } });
  T.at(20, D / 2, (b) => { const [x, z] = T.W(20, D / 2); lattice(b, x, y, z, 2.5, 0.4, 55, C.radar, 5); b.line([x, y + 55, z], [x, y + 60, z], C.red); },
    [T.col(17, D / 2 - 3, 23, D / 2 + 3, y + 55)]);
  for (const v0 of [290, 316]) {
    const u0 = L - 65;
    T.at(u0 + 20, v0 + 8, (b) => {
      const n = 6, arch = (uu) => Array.from({ length: n + 1 }, (_, i) => { const t = i / n * Math.PI; return T.P(uu, y + Math.sin(t) * 4, v0 + (1 - Math.cos(t)) / 2 * 16); });
      let prev = null;
      for (let k = 0; k <= 4; k++) {
        const a = arch(u0 + k * 10);
        for (let i = 0; i < n; i++) b.line(a[i], a[i + 1], C.armyDark);
        if (prev) for (let i = 0; i <= n; i++) { b.line(prev[i], a[i], C.armyDark); if (i < n) b.quad(prev[i], prev[i + 1], a[i + 1], a[i]); }
        prev = a;
      }
      b.ring([T.P(u0, y, v0 + 5), T.P(u0, y, v0 + 11), T.P(u0, y + 3, v0 + 11), T.P(u0, y + 3, v0 + 5)], C.yellow);   // blast door
    }, [T.col(u0, v0, u0 + 40, v0 + 16, y + 4)]);
    T.pickup(u0 - 8, v0 + 8, 'ammo');
  }
}

// ---------------------------------------------------------------- POWER STATION
// Switchyard at the front (power leaves by road), turbine hall + boiler in
// the middle, chimneys, coal store, and the cooling towers at the back next
// to the river they draw water from. No river -> a gas plant instead.
function power(T, s, rnd, outRef) {
  const { L, D, gateU } = s, y = T.y0;
  perimeter(T, s, 'fence');
  T.decal(gateU - STREET_HALF, 2, gateU + STREET_HALF, 105);
  // switchyard on the side away from the gate road
  const sw0 = gateU > L / 2 ? 20 : L - 140;
  for (let i = 0; i < 5; i++) {
    for (let j = 0; j < 3; j++) {
      const u = sw0 + 10 + i * 24, v = 25 + j * 22;
      T.at(u, v, (b) => {
        b.line(T.P(u - 5, y, v), T.P(u - 5, y + 9, v), C.steel); b.line(T.P(u + 5, y, v), T.P(u + 5, y + 9, v), C.steel);
        b.line(T.P(u - 5, y + 9, v), T.P(u + 5, y + 9, v), C.steel);
        if (i < 4) for (const du of [-3, 0, 3]) b.line(T.P(u + du, y + 8.5, v), T.P(u + 24 + du, y + 8.5, v), C.steel);
        const r = T.aabb(u - 2, v + 4, u + 2, v + 8);
        b.box(r.x0, y, r.z0, r.x1, y + 3, r.z1, C.hall);                 // transformer
      }, [T.col(u - 2, v + 4, u + 2, v + 8, y + 3)]);
    }
  }
  T.rectLines(sw0, 15, sw0 + 120, 90, 2, C.fence);
  // transmission pylons carrying the power out
  for (const pv of [8, 95]) {
    const pu = sw0 + 60;
    T.at(pu, pv, (b) => {
      const [x, z] = T.W(pu, pv);
      lattice(b, x, y, z, 2.5, 0.8, 30, C.steel, 5);
      const [ax, az] = T.W(pu - 8, pv), [bx, bz] = T.W(pu + 8, pv);
      b.line([ax, y + 24, az], [bx, y + 24, bz], C.steel); b.line([ax, y + 28, az], [bx, y + 28, bz], C.steel);
    }, [T.col(pu - 2.5, pv - 2.5, pu + 2.5, pv + 2.5, y + 30)]);
  }
  // turbine hall and boiler house
  T.building(40, 110, L - 40, 150, 24, C.hall, (b, r, yy) => {
    glazing(b, r, yy, 24, C.hall, 5, 3, 20);
    b.box(r.x0 + 10, yy + 24, (r.z0 + r.z1) / 2 - 3, r.x1 - 10, yy + 27, (r.z0 + r.z1) / 2 + 3, C.hall);   // roof monitor
  });
  T.building(L / 2 - 60, 150, L / 2 + 20, 190, 48, C.boiler, (b, r, yy) => glazing(b, r, yy, 48, C.boiler, 6, 4, 44));
  T.pickup(L / 2, 100, 'repair');
  // chimneys: tall with red/white bands and aircraft warning lights
  const chimH = s.thermal ? 120 : 70;
  for (const du of [40, 62]) {
    const cu = L / 2 + du, cv = 172;
    T.at(cu, cv, (b) => {
      const [x, z] = T.W(cu, cv);
      cylinder(b, x, z, 3.5, y - 0.3, y + chimH, C.chimney, 12);
      for (let hh = 10; hh < chimH; hh += 12) b.polyRing(circlePoly(x, z, 3.55, 12), y + hh, C.white);
      b.line([x, y + chimH, z], [x, y + chimH + 1.5, z], C.red);
    }, [T.col(cu - 3.6, cv - 3.6, cu + 3.6, cv + 3.6, y + chimH)]);
  }
  if (s.thermal) {
    // coal store + conveyor up to the boiler
    for (const [u0, u1] of [[25, 75], [85, 135]]) {
      T.at((u0 + u1) / 2, 215, (b) => {
        const r = T.aabb(u0, 195, u1, 235);
        b.box(r.x0, y - 0.3, r.z0, r.x1, y + 0.2, r.z1, C.coal, false);
        b.gable(r.x0, y + 0.2, r.z0, r.x1, r.z1, 9, C.coal);
      }, [T.col(u0, 195, u1, 235, y + 9)]);
    }
    T.line(110, 190, L / 2 - 60, 170, 14, C.steel);
    // cooling towers at the back, by the river
    const n = 3, spacing = (L - 60) / n;
    for (let k = 0; k < n; k++) {
      const cu = 30 + spacing * (k + 0.5), cv = D - 55;
      coolingTower(T, cu, cv, Math.min(26, spacing / 2 - 3), 68);
      T.line(cu, cv + 26, cu, D + 2, 0.5, C.hall);                         // intake pipe to the river
    }
  } else {
    // gas plant: turbine buildings and storage tanks instead
    for (let k = 0; k < 3; k++) T.building(40 + k * 80, 220, 100 + k * 80, 250, 14, C.hall, (b, r, yy) => glazing(b, r, yy, 14, C.hall, 4, 2, 11));
    for (let k = 0; k < 2; k++) {
      const tu = L - 70 + k * 30, tv = D - 40;
      T.at(tu, tv, (b) => { const [x, z] = T.W(tu, tv); cylinder(b, x, z, 11, y - 0.3, y + 14, C.tank, 14, 2); }, [T.col(tu - 11, tv - 11, tu + 11, tv + 11, y + 14)]);
    }
  }
  T.pickup(gateU, 60, 'fuel');
}

// Hyperboloid cooling tower: rings whose radius follows r(y) = a*sqrt(1+((y-t)/c)^2)
// (narrowest at the "throat" 3/4 of the way up), wrapped in two families of
// twisting straight lines, which is exactly how real ones are built. Steam
// drifts out of the top (animated in fx.js).
function coolingTower(T, u, v, R0, H) {
  const y = T.y0, throatY = H * 0.75, a = R0 * 0.62;
  const c = throatY / Math.sqrt((R0 / a) ** 2 - 1);
  const rad = (h) => a * Math.sqrt(1 + ((h - throatY) / c) ** 2);
  const [x, z] = T.W(u, v);
  T.at(u, v, (b) => {
    const N = 24, LV = 7;
    const ringPts = (k, twist) => {
      const h = (k / LV) * H, r = rad(h);
      return Array.from({ length: N }, (_, i) => { const t = (i / N) * Math.PI * 2 + twist * k; return [x + Math.cos(t) * r, y + h, z + Math.sin(t) * r]; });
    };
    let prev = ringPts(0, 0);
    b.ring(prev, C.cooling);
    for (let k = 1; k <= LV; k++) {
      const cur = ringPts(k, 0);
      if (k === LV || k % 2 === 0) b.ring(cur, C.cooling);
      for (let i = 0; i < N; i++) b.quad(prev[i], prev[(i + 1) % N], cur[(i + 1) % N], cur[i]);
      prev = cur;
    }
    // the two families of straight generators: each line twists round as it rises
    for (const tw of [0.22, -0.22]) {
      for (let i = 0; i < N; i += 2) {
        let p = null;
        for (let k = 0; k <= LV; k++) {
          const h = (k / LV) * H, r = rad(h), t = (i / N) * Math.PI * 2 + tw * k;
          const q = [x + Math.cos(t) * r, y + h, z + Math.sin(t) * r];
          if (p) b.line(p, q, C.cooling);
          p = q;
        }
      }
    }
    // support legs round the base
    for (let i = 0; i < N; i += 2) {
      const t = (i / N) * Math.PI * 2;
      b.line([x + Math.cos(t) * R0, y, z + Math.sin(t) * R0], [x + Math.cos(t + 0.13) * R0, y + 4, z + Math.sin(t + 0.13) * R0], C.cooling);
    }
  }, [T.col(u - R0 * 0.75, v - R0 * 0.75, u + R0 * 0.75, v + R0 * 0.75, y + H)],
  { spinner: { kind: 'steam', x, y: y + H, z, r: rad(H) } });
}

// ---------------------------------------------------------------- SOLAR FARM
// Rows run east-west and every panel tilts to face the equator (+z here).
// Rows are spaced so one row never shades the next. A service road runs
// from the gate; inverter sheds sit at the row ends.
function solar(T, s, rnd) {
  const y = T.y0;
  perimeter(T, s, 'fence');
  const a = s.access;
  const xs0 = s.x0 + 15, xs1 = s.x1 - 15;
  // service road from the gate
  T.decal(s.gateU - STREET_HALF, 2, s.gateU + STREET_HALF, s.D - 10);
  let row = 0;
  for (let zr = s.z0 + 20; zr <= s.z1 - 15; zr += 9, row++) {
    if (!a.vertical && Math.abs(zr - a.c) < 9) continue;           // road runs east-west here
    for (let xa = xs0; xa < xs1; xa += 24) {
      const xb = Math.min(xs1, xa + 22);
      if (a.vertical && xb > a.c - 8 && xa < a.c + 8) continue;     // leave the road clear
      panelRow(T, xa, xb, zr, y);
    }
    if (row % 8 === 4) {
      T.add({
        a: [s.x1 - 9, zr], draw: (b) => b.box(s.x1 - 12, y, zr - 2, s.x1 - 6, y + 2.6, zr + 2, C.hall),
        cols: [{ x0: s.x1 - 12, z0: zr - 2, x1: s.x1 - 6, z1: zr + 2, top: y + 2.6 }],
      });
    }
  }
  T.pickup(s.gateU, 30, 'repair');
}

function panelRow(T, xa, xb, zr, y) {
  T.add({
    a: [(xa + xb) / 2, zr],
    draw: (b) => {
      // tilted 25 degrees: low edge to the south (+z), high edge to the north
      const lo = zr + 1.8, hi = zr - 1.8, ylo = y + 0.7, yhi = y + 2.4;
      const p = [[xa, ylo, lo], [xb, ylo, lo], [xb, yhi, hi], [xa, yhi, hi]];
      b.ring(p, C.panel);
      b.quad(p[0], p[1], p[2], p[3]);
      b.line([xa, (ylo + yhi) / 2, zr], [xb, (ylo + yhi) / 2, zr], C.panel);
      for (let x = xa + 4; x < xb - 0.5; x += 4) b.line([x, ylo, lo], [x, yhi, hi], C.panel);
      for (const x of [xa + 1, xb - 1]) { b.line([x, y, lo - 0.3], [x, ylo, lo - 0.3], C.frame); b.line([x, y, hi + 0.3], [x, yhi, hi + 0.3], C.frame); }
    },
    cols: [{ x0: xa, z0: zr - 2, x1: xb, z1: zr + 2, top: y + 2.4 }],
  });
}

// ---------------------------------------------------------------- WIND FARM
// Turbines on the open hills in staggered rows, at least 200m apart (over 3
// rotor diameters), all facing into the prevailing westerly wind. No fence;
// a small fenced substation sits by the gate.
function wind(T, s, rnd, out, world) {
  const { L, D, gateU } = s;
  for (let row = 0, v = 90; v < D - 40; v += 200, row++) {
    for (let u = 60 + (row % 2) * 100; u < L - 40; u += 200) {
      const ju = u + (rnd() - 0.5) * 40, jv = v + (rnd() - 0.5) * 40;
      const [x, z] = T.W(ju, jv);
      if (world.wet(x, z, 15) || world.density(x, z) > 0) continue;
      // too steep for a foundation?
      const h0 = world.baseHeight(x - 6, z), h1 = world.baseHeight(x + 6, z), h2 = world.baseHeight(x, z - 6), h3 = world.baseHeight(x, z + 6);
      if (Math.max(h0, h1, h2, h3) - Math.min(h0, h1, h2, h3) > 6) continue;
      out.turbines.push([x, z]);
      turbine(T, world, x, z);
    }
  }
  // substation by the gate
  const su = gateU + 25;
  T.at(su, 25, (b) => {
    const y = T.gy(su, 25);
    const r = T.aabb(su - 12, 10, su + 12, 40);
    b.rect(r.x0, y + 2, r.z0, r.x1, r.z1, C.fence);
    b.box((r.x0 + r.x1) / 2 - 3, y - 0.3, (r.z0 + r.z1) / 2 - 2, (r.x0 + r.x1) / 2 + 3, y + 3.5, (r.z0 + r.z1) / 2 + 2, C.hall);
  }, [T.col(su - 3, 23, su + 3, 27, T.gy(su, 25) + 3.5)]);
  T.pickup(su, 50, 'repair');
}

function turbine(T, world, x, z) {
  const H = 70;
  const item = T.add({
    a: [x, z],
    draw: (b) => {
      const y = world.ground(x, z);
      item.spinner.y = y + H + 1.6;      // hub height, now that we know the ground
      const r0 = circlePoly(x, z, 2.3, 8), r1 = circlePoly(x, z, 1.3, 8);
      b.ring(r0.map(([a, c]) => [a, y, c]), C.turbine);
      b.ring(r1.map(([a, c]) => [a, y + H, c]), C.turbine);
      for (let i = 0; i < 8; i++) {
        const j = (i + 1) % 8;
        if (i % 2 === 0) b.line([r0[i][0], y, r0[i][1]], [r1[i][0], y + H, r1[i][1]], C.turbine);
        b.quad([r0[i][0], y, r0[i][1]], [r0[j][0], y, r0[j][1]], [r1[j][0], y + H, r1[j][1]], [r1[i][0], y + H, r1[i][1]]);
      }
      // nacelle along the wind axis (x), hub facing west
      b.box(x - 2, y + H, z - 1.6, x + 6, y + H + 3.2, z + 1.6, C.turbine);
      // hub nose cone pointing into the wind (-x)
      const nose = [x - 4.5, y + H + 1.6, z];
      const hub = circlePoly(0, 0, 1.3, 6).map(([a, c]) => [x - 2, y + H + 1.6 + a, z + c]);
      b.ring(hub, C.turbine);
      for (let i = 0; i < 6; i++) { b.line(hub[i], nose, C.turbine); b.tri(hub[i], hub[(i + 1) % 6], nose); }
    },
    cols: [{ x0: x - 2.4, z0: z - 2.4, x1: x + 2.4, z1: z + 2.4, top: 999 }],
    spinner: { kind: 'rotor', x: x - 2.8, y: 0, z, r: 32, speed: 0.9 + Math.abs(x % 7) * 0.05 },
  });
}

// ---------------------------------------------------------------- ESTATE
// A billionaire's country estate. Front to back (v): the lodge and gates, an
// avenue of trees up the drive, a formal garden round a fountain, the house
// (a portico at the front, a wing either side), then the terrace and the
// pool behind it. Rules:
//  - the drive runs straight from the gate to the front door (world.js keeps
//    the gate 95m from each corner, so the house always fits round it)
//  - the FAR side of the drive (the side with more room) has the toys: the
//    tennis court, the garages with the supercars, the helipad
//  - the NEAR side has the staff: the servants' cottages, the kitchen
//    garden, and the lodge by the gate
//  - the bunker hides in the back corner on the near side, behind the pool,
//    with the family's cash stash (£1,000, once) waiting at its blast door
function estate(T, s, rnd) {
  const { L, gateU: mu } = s, y = T.y0;
  const sd = mu <= L / 2 ? 1 : -1;                 // which way is "far"
  const F = (a) => mu + sd * a, N = (a) => mu - sd * a;
  // a rectangle given as two along-u offsets on one side and a v range
  const span = (fn, a0, a1) => [Math.min(fn(a0), fn(a1)), Math.max(fn(a0), fn(a1))];
  perimeter(T, s, 'estate');

  // the drive, the forecourt round the fountain and the sweep to the garages
  T.decal(mu - 3.5, 1, mu + 3.5, 108);
  T.line(mu - 3.6, 1, mu - 3.6, 106, 0.12, C.gravel); T.line(mu + 3.6, 1, mu + 3.6, 106, 0.12, C.gravel);
  T.disc(mu, 118, 16, SURF.NONE, 20);
  const [g0, g1] = span(F, -16, 82);
  T.decal(g0, 124, g1, 134);
  const [s0, s1] = span(F, 50, 82);
  T.decal(s0, 134, s1, 142);
  for (let v = 18; v <= 100; v += 14) for (const k of [-1, 1]) formalTree(T, mu + k * 7.5, v);
  // parkland: a belt of trees inside the side and back walls, 6m in
  for (let v = 24; v <= 214; v += 14) { formalTree(T, 6, v); formalTree(T, L - 6, v); }
  for (let u = 20; u <= L - 20; u += 14) formalTree(T, u, 214);
  fountain(T, mu, 118);
  // the formal garden: low box hedges in squares either side of the avenue
  for (const k of [-1, 1]) {
    const [a, b2] = [mu + k * 14, mu + k * 38];
    const u0 = Math.min(a, b2), u1 = Math.max(a, b2);
    hedge(T, u0, 72, u1, 73); hedge(T, u0, 99, u1, 100);
    hedge(T, u0, 73, u0 + 1, 99); hedge(T, u1 - 1, 73, u1, 99);
    hedge(T, (u0 + u1) / 2 - 3, 84, (u0 + u1) / 2 + 3, 88);
  }

  // the house: three floors and a slate roof, a lower wing either side
  mansion(T, mu, y);

  // behind the house: a terrace, the pool, sun loungers and a pool house
  T.decal(mu - 30, 177, mu + 30, 182, SURF.CONCRETE);
  pool(T, mu - 13, 184, mu + 13, 196);
  for (let k = 0; k < 4; k++) lounger(T, mu - 10 + k * 6.5, 200);
  const [p0, p1] = span(F, 18, 30);
  T.building(p0, 182, p1, 192, 4, C.stone, (b, r, yy) => {
    windowRows(b, r, yy, 1, 4, C.glass, 2.5);
    b.box(r.x0 - 0.4, yy + 4, r.z0 - 0.4, r.x1 + 0.4, yy + 4.4, r.z1 + 0.4, C.slate);
  });
  T.pickup(F(24), 198, 'repair');

  // FAR side: tennis court, garages + supercars, helipad and helicopter
  tennis(T, ...span(F, 55, 91), 28, 48);
  const [ga, gb] = span(F, 52, 80);
  T.building(ga, 142, gb, 154, 4.5, C.stone, (b, r, yy) => {
    b.box(r.x0 - 0.3, yy + 4.5, r.z0 - 0.3, r.x1 + 0.3, yy + 5, r.z1 + 0.3, C.slate);
    for (let k = 0; k < 4; k++) {
      const u = ga + 1 + k * 7;
      b.ring([T.P(u, yy, 141.95), T.P(u + 5, yy, 141.95), T.P(u + 5, yy + 3.2, 141.95), T.P(u, yy + 3.2, 141.95)], C.gold);
    }
  });
  for (let k = 0; k < 3; k++) {
    const u = ga + 3.5 + k * 7;
    T.vehicle('supercar', u, 137, -1, SUPERCAR_COLS[Math.floor(rnd() * SUPERCAR_COLS.length)]);
  }
  helipad(T, F(80), 192, 9, C.white);
  T.vehicle('heli', F(80), 192, -1, HELI_COLS[Math.floor(rnd() * HELI_COLS.length)]);

  // NEAR side: the servants' cottages (a terrace of four), their kitchen
  // garden in front, and the lodge by the gate (see estateGate)
  const [c0] = span(N, 30, 66);
  for (let k = 0; k < 4; k++) {
    const u0 = c0 + k * 9;
    T.building(u0, 48, u0 + 9, 57, 5.5, C.stone, (b, r, yy) => {
      b.gable(r.x0, yy + 5.5, r.z0, r.x1, r.z1, 2.6, C.slate);
      windowRows(b, r, yy, 2, 2.7, C.glass, 3);
      b.box((r.x0 + r.x1) / 2 - 0.3, yy + 6.5, (r.z0 + r.z1) / 2 - 0.3, (r.x0 + r.x1) / 2 + 0.3, yy + 9, (r.z0 + r.z1) / 2 + 0.3, C.stone);   // chimney
    });
  }
  for (let v = 30; v <= 42; v += 2) T.line(c0 + 2, v, c0 + 34, v, 0.3, C.crops);

  // the bunker: a grassy mound with a concrete portal facing the house, the
  // blast door open, air vents on top - and the stash just inside the door
  bunker(T, ...span(N, 40, 66), 188, 210);
  T.pickup(N(60), 183, 'ammo');
  const [bx, bz] = T.W(N(53), 183.5);
  T.add({ a: [bx, bz], pickup: { id: `site${s.i},${s.j}:stash`, x: bx, z: bz, type: 'cash', amount: 1000 } });
}

// a stone estate wall with a coping, piers every few metres
function estateWall(T, u0, v0, u1, v1) {
  const y = T.y0, h = 2.4, t = 0.4;
  const horiz = v0 === v1;
  const a = horiz ? [Math.min(u0, u1), v0 - t, Math.max(u0, u1), v0 + t] : [u0 - t, Math.min(v0, v1), u0 + t, Math.max(v0, v1)];
  T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
    const r = T.aabb(...a);
    b.box(r.x0, y - 0.5, r.z0, r.x1, y + h, r.z1, C.stone);
    b.box(r.x0 - 0.15, y + h, r.z0 - 0.15, r.x1 + 0.15, y + h + 0.25, r.z1 + 0.15, C.stone);
  }, [T.col(...a, y + h + 0.25)]);
}

// gate piers with stone balls on top, the iron gates swung open, a lodge
function estateGate(T, s) {
  const { gateU, L } = s, y = T.y0;
  const sd = gateU <= L / 2 ? 1 : -1;
  for (const k of [-1, 1]) {
    const u = gateU + k * 5.6;
    T.at(u, 0, (b) => {
      const r = T.aabb(u - 0.7, -0.7, u + 0.7, 0.7);
      b.box(r.x0, y - 0.5, r.z0, r.x1, y + 3.4, r.z1, C.stone);
      const [x, z] = T.W(u, 0);
      sphere(b, x, y + 4, z, 0.6, C.gold);
      // the gate leaf, swung in against the drive's edge
      const g = [T.P(u - k * 0.6, y, 0.6), T.P(u - k * 1.2, y, 4.6), T.P(u - k * 1.2, y + 2.6, 4.6), T.P(u - k * 0.6, y + 2.6, 0.6)];
      b.ring(g, C.gold);
      for (let i = 1; i < 6; i++) b.line(T.P(u - k * (0.6 + 0.6 * i / 6), y, 0.6 + 4 * i / 6), T.P(u - k * (0.6 + 0.6 * i / 6), y + 2.6, 0.6 + 4 * i / 6), C.gold);
    }, [T.col(u - 0.7, -0.7, u + 0.7, 0.7, y + 3.4)]);
  }
  const [l0, l1] = [gateU - sd * 10, gateU - sd * 19];
  T.building(Math.min(l0, l1), 4, Math.max(l0, l1), 12, 4, C.stone, (b, r, yy) => {
    b.gable(r.x0, yy + 4, r.z0, r.x1, r.z1, 2.4, C.slate);
    windowRows(b, r, yy, 1, 4, C.glass, 2.6);
  });
  T.pickup(gateU - sd * 14.5, 15, 'ammo');
}

// windows round a box, floor by floor (the rectangle is world space)
function windowRows(b, r, y, floors, fh, col, every = 3.5) {
  const sides = [[r.x0, r.z0, r.x1, r.z0], [r.x1, r.z0, r.x1, r.z1], [r.x1, r.z1, r.x0, r.z1], [r.x0, r.z1, r.x0, r.z0]];
  for (let f = 0; f < floors; f++) {
    const y0 = y + f * fh + fh * 0.3, y1 = y + f * fh + fh * 0.78;
    for (const [ax, az, bx, bz] of sides) {
      const len = Math.hypot(bx - ax, bz - az), n = Math.floor(len / every);
      const dx = (bx - ax) / len * 0.55, dz = (bz - az) / len * 0.55;
      for (let k = 0; k < n; k++) {
        const t = (k + 0.5) / n, cx = lerp(ax, bx, t), cz = lerp(az, bz, t);
        b.ring([[cx - dx, y0, cz - dz], [cx + dx, y0, cz + dz], [cx + dx, y1, cz + dz], [cx - dx, y1, cz - dz]], col);
      }
    }
  }
}

function formalTree(T, u, v) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const [x, z] = T.W(u, v);
    b.line([x, y, z], [x, y + 2.4, z], C.trunk);
    b.cone(x, y + 2, z, 2.4, 3.5, 7, C.leaf);
    b.cone(x, y + 4.2, z, 1.7, 3.2, 7, C.leaf);
  }, [T.col(u - 0.4, v - 0.4, u + 0.4, v + 0.4, y + 7)]);
}

function hedge(T, u0, v0, u1, v1) {
  const y = T.y0;
  T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
    const r = T.aabb(u0, v0, u1, v1);
    b.box(r.x0, y - 0.2, r.z0, r.x1, y + 1.1, r.z1, C.hedge);
  }, [T.col(u0, v0, u1, v1, y + 1.1)]);
}

// three tiers of bowls on a pedestal in a round basin; the jets are an FX spinner
function fountain(T, u, v) {
  const y = T.y0, [x, z] = T.W(u, v);
  T.at(u, v, (b) => {
    const basin = circlePoly(x, z, 5, 12);
    b.prism(basin, y - 0.2, y + 0.6, C.stone);
    b.decals(true); b.mat = SURF.WATER;
    for (let i = 0; i < 12; i++) b.tri([x, y + 0.45, z], [basin[i][0] * 0.95 + x * 0.05, y + 0.45, basin[i][1] * 0.95 + z * 0.05],
      [basin[(i + 1) % 12][0] * 0.95 + x * 0.05, y + 0.45, basin[(i + 1) % 12][1] * 0.95 + z * 0.05]);
    b.mat = SURF.NONE; b.decals(false);
    b.prism(circlePoly(x, z, 0.5, 6), y, y + 2.4, C.stone);
    b.prism(circlePoly(x, z, 2, 10), y + 2.4, y + 2.8, C.stone);
    b.prism(circlePoly(x, z, 0.3, 6), y + 2.8, y + 3.6, C.stone);
    b.prism(circlePoly(x, z, 1, 8), y + 3.6, y + 3.9, C.stone);
  }, [T.col(u - 5, v - 5, u + 5, v + 5, y + 0.6)], { spinner: { kind: 'fountain', x, y: y + 4, z, r: 4.2 } });
}

// The big house. Main block 50 x 22 m, three floors; wings 18 m wide reach
// back 40 m; a portico of four columns under a pediment over the front door.
function mansion(T, mu, y) {
  const main = [mu - 25, 140, mu + 25, 162], H = 13;
  T.at(mu, 151, (b) => {
    const r = T.aabb(...main);
    b.box(r.x0, y - 0.5, r.z0, r.x1, y + H, r.z1, C.stone);
    windowRows(b, r, y, 3, 4.2, C.glass, 3.5);
    b.box(r.x0 - 0.4, y + H, r.z0 - 0.4, r.x1 + 0.4, y + H + 0.6, r.z1 + 0.4, C.stone);    // cornice
    b.gable(r.x0, y + H + 0.6, r.z0, r.x1, r.z1, 4.5, C.slate);
    for (const k of [-15, 15]) {
      const [cx, cz] = T.W(mu + k, 151);
      b.box(cx - 0.8, y + H + 2, cz - 0.8, cx + 0.8, y + H + 6.5, cz + 0.8, C.stone);      // chimneys
    }
  }, [T.col(...main, y + H + 5)]);
  for (const k of [-1, 1]) {
    const w = [Math.min(mu + k * 25, mu + k * 43), 136, Math.max(mu + k * 25, mu + k * 43), 176];
    T.at((w[0] + w[2]) / 2, 156, (b) => {
      const r = T.aabb(...w);
      b.box(r.x0, y - 0.5, r.z0, r.x1, y + 9, r.z1, C.stone);
      windowRows(b, r, y, 2, 4.2, C.glass, 3.5);
      b.gable(r.x0, y + 9, r.z0, r.x1, r.z1, 4, C.slate);
    }, [T.col(...w, y + 13)]);
  }
  // the portico: steps, four columns, an entablature and the pediment
  T.at(mu, 134, (b) => {
    const st = T.aabb(mu - 10, 128, mu + 10, 140);
    b.box(st.x0, y - 0.3, st.z0, st.x1, y + 0.4, st.z1, C.stone);
    for (const du of [-7.5, -2.5, 2.5, 7.5]) {
      const [cx, cz] = T.W(mu + du, 131);
      b.prism(circlePoly(cx, cz, 0.55, 8), y + 0.4, y + 10, C.stone);
    }
    const e = T.aabb(mu - 9.5, 130, mu + 9.5, 140);
    b.box(e.x0, y + 10, e.z0, e.x1, y + 11, e.z1, C.stone);
    const A = T.P(mu - 9.5, y + 11, 130), B = T.P(mu + 9.5, y + 11, 130), Top = T.P(mu, y + 14, 130);
    const A2 = T.P(mu - 9.5, y + 11, 140), B2 = T.P(mu + 9.5, y + 11, 140), Top2 = T.P(mu, y + 14, 140);
    b.ring([A, B, Top], C.stone); b.tri(A, B, Top);
    b.line(Top, Top2, C.slate); b.quad(A, Top, Top2, A2); b.quad(B, B2, Top2, Top);
    b.ring([T.P(mu - 1.6, y + 0.4, 139.95), T.P(mu + 1.6, y + 0.4, 139.95), T.P(mu + 1.6, y + 4.4, 139.95), T.P(mu - 1.6, y + 4.4, 139.95)], C.gold);   // front door
  }, [T.col(mu - 10, 128, mu + 10, 140, y + 0.4), ...[-7.5, -2.5, 2.5, 7.5].map((du) => T.col(mu + du - 0.55, 130.45, mu + du + 0.55, 131.55, y + 10))]);
}

function pool(T, u0, v0, u1, v1) {
  const y = T.y0;
  T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
    b.decals(true); b.mat = SURF.WATER;
    b.quad(T.P(u0, y + 0.08, v0), T.P(u1, y + 0.08, v0), T.P(u1, y + 0.08, v1), T.P(u0, y + 0.08, v1));
    b.mat = SURF.NONE; b.decals(false);
    b.ring([T.P(u0, y + 0.15, v0), T.P(u1, y + 0.15, v0), T.P(u1, y + 0.15, v1), T.P(u0, y + 0.15, v1)], C.white);
    b.ring([T.P(u0 - 1, y + 0.15, v0 - 1), T.P(u1 + 1, y + 0.15, v0 - 1), T.P(u1 + 1, y + 0.15, v1 + 1), T.P(u0 - 1, y + 0.15, v1 + 1)], C.white);
    // lane ropes and a diving board at the deep end
    for (let v = v0 + 3; v < v1 - 1; v += 3) b.line(T.P(u0, y + 0.18, v), T.P(u1, y + 0.18, v), C.court);
    const r = T.aabb(u1 - 0.5, (v0 + v1) / 2 - 0.4, u1 + 2.5, (v0 + v1) / 2 + 0.4);
    b.box(r.x0, y + 0.6, r.z0, r.x1, y + 0.75, r.z1, C.white);
  });
}

function lounger(T, u, v) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const p = (du, h, dv) => T.P(u + du, y + h, v + dv);
    b.ring([p(-0.4, 0.4, -1), p(0.4, 0.4, -1), p(0.4, 0.4, 0.5), p(-0.4, 0.4, 0.5)], C.white);
    b.ring([p(-0.4, 0.4, 0.5), p(0.4, 0.4, 0.5), p(0.4, 1.0, 1.1), p(-0.4, 1.0, 1.1)], C.white);
    b.line(p(0, 0, -0.3), p(0, 2.2, -0.3), C.steel);                  // parasol
    const c = circlePoly(0, 0, 1.3, 8).map(([a, d]) => p(a, 2, -0.3 + d));
    b.ring(c, C.gold);
    for (const q of c) b.line(q, p(0, 2.4, -0.3), C.gold);
  });
}

// a hard court with its lines, a net, and a tall wire fence round it
// (gap in the fence on the side facing the gate)
function tennis(T, u0, u1, v0, v1) {
  const y = T.y0, cu = (u0 + u1) / 2, cv = (v0 + v1) / 2;
  T.decal(u0, v0, u1, v1);
  T.at(cu, cv, (b) => {
    const L2 = 23.77 / 2, W2 = 10.97 / 2, S2 = 8.23 / 2, SV = 6.4, h = y + 0.14;
    const p = (du, dv) => T.P(cu + du, h, cv + dv);
    b.ring([p(-L2, -W2), p(L2, -W2), p(L2, W2), p(-L2, W2)], C.white);
    b.line(p(-L2, -S2), p(L2, -S2), C.white); b.line(p(-L2, S2), p(L2, S2), C.white);
    b.line(p(-SV, -S2), p(-SV, S2), C.white); b.line(p(SV, -S2), p(SV, S2), C.white);
    b.line(p(-SV, 0), p(SV, 0), C.white);
    // the net: posts just outside the doubles lines, the tape sags in the middle
    const n0 = T.P(cu, y + 1.07, cv - W2 - 0.9), n1 = T.P(cu, y + 1.07, cv + W2 + 0.9), mid = T.P(cu, y + 0.91, cv);
    b.line(T.P(cu, y, cv - W2 - 0.9), n0, C.steel); b.line(T.P(cu, y, cv + W2 + 0.9), n1, C.steel);
    b.line(n0, mid, C.white); b.line(mid, n1, C.white);
    for (let k = -6; k <= 6; k++) b.line(T.P(cu, y + 0.1, cv + k * (W2 + 0.9) / 6), T.P(cu, y + 1.07 - 0.16 * (1 - Math.abs(k) / 6), cv + k * (W2 + 0.9) / 6), C.court);
    // fence: posts every 4m, top rail, a mid rail
    const ring = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (let i = 0; i < 4; i++) {
      const [ua, va] = ring[i], [ub, vb] = ring[(i + 1) % 4];
      const len = Math.hypot(ub - ua, vb - va);
      for (let d = 0; d <= len; d += 4) {
        const uu = lerp(ua, ub, d / len), vv = lerp(va, vb, d / len);
        b.line(T.P(uu, y, vv), T.P(uu, y + 3.5, vv), C.steel);
      }
      b.line(T.P(ua, y + 3.5, va), T.P(ub, y + 3.5, vb), C.steel);
      b.line(T.P(ua, y + 1.8, va), T.P(ub, y + 1.8, vb), C.steel);
    }
  }, [
    T.col(u0, v0 - 0.1, cu - 1.5, v0 + 0.1, y + 3.5), T.col(cu + 1.5, v0 - 0.1, u1, v0 + 0.1, y + 3.5),
    T.col(u0, v1 - 0.1, u1, v1 + 0.1, y + 3.5), T.col(u0 - 0.1, v0, u0 + 0.1, v1, y + 3.5), T.col(u1 - 0.1, v0, u1 + 0.1, v1, y + 3.5),
  ]);
}

// the bunker: a turfed mound (sloped sides) with a concrete portal on the
// side facing the house, its blast door swung open, and two air vents
function bunker(T, u0, u1, v0, v1) {
  const y = T.y0, h = 3.2, k = 3;
  T.at((u0 + u1) / 2, (v0 + v1) / 2, (b) => {
    const lo = [T.P(u0, y - 0.3, v0), T.P(u1, y - 0.3, v0), T.P(u1, y - 0.3, v1), T.P(u0, y - 0.3, v1)];
    const hi = [T.P(u0 + k, y + h, v0 + k), T.P(u1 - k, y + h, v0 + k), T.P(u1 - k, y + h, v1 - k), T.P(u0 + k, y + h, v1 - k)];
    b.ring(lo, C.mound); b.ring(hi, C.mound);
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; b.line(lo[i], hi[i], C.mound); b.quad(lo[i], lo[j], hi[j], hi[i]); }
    b.quad(hi[0], hi[1], hi[2], hi[3]);
    // the portal: a concrete frame sticking out of the mound's front slope
    const cu = (u0 + u1) / 2, pr = T.aabb(cu - 4, v0 - 2.5, cu + 4, v0 + 4);
    b.box(pr.x0, y - 0.3, pr.z0, pr.x1, y + 3.6, pr.z1, C.bunker);
    const d = [T.P(cu - 2, y, v0 - 2.55), T.P(cu + 2, y, v0 - 2.55), T.P(cu + 2, y + 2.8, v0 - 2.55), T.P(cu - 2, y + 2.8, v0 - 2.55)];
    b.ring(d, C.yellow);
    // the blast door, open against the portal's face, in hazard stripes
    const door = [T.P(cu + 2, y, v0 - 2.6), T.P(cu + 5.4, y, v0 - 3.4), T.P(cu + 5.4, y + 2.8, v0 - 3.4), T.P(cu + 2, y + 2.8, v0 - 2.6)];
    b.ring(door, C.yellow); b.quad(...door);
    for (let i = 1; i < 6; i++) b.line(T.P(cu + 2 + 3.4 * i / 6, y, v0 - 2.6 - 0.8 * i / 6), T.P(cu + 2 + 3.4 * Math.min(1, (i + 1.5) / 6), y + 2.8, v0 - 2.6 - 0.8 * Math.min(1, (i + 1.5) / 6)), C.yellow);
    for (const du of [-4, 5]) {
      const [x, z] = T.W(cu + du, (v0 + v1) / 2 + 2);
      b.prism(circlePoly(x, z, 0.35, 6), y + h - 0.2, y + h + 1.6, C.bunker);
      b.cone(x, y + h + 1.6, z, 0.7, 0.4, 6, C.bunker);
    }
  }, [T.col(u0, v0 + 1, u1, v1, y + h), T.col((u0 + u1) / 2 - 4, v0 - 2.5, (u0 + u1) / 2 + 4, v0 + 4, y + 3.6)]);
}

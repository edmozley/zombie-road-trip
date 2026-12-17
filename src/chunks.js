// Chunk generation + streaming.
// A chunk is a 100m x 100m square. It is built entirely from (seed, cx, cz),
// so chunks can be thrown away and rebuilt identically when you return.
import * as THREE from 'three';
import { GeoBuilder, rgb, SURF } from './geo.js';
import {
  CHUNK, BLOCK, HIGHWAY, HIGHWAY_HALF, STREET_HALF, PAVEMENT, ZONE, SEA, SNOW, RANGE,
  clamp, lerp, smoothstep,
} from './world.js';
import { createGroundMaterial, createDetailLineMaterial } from './ground.js';
import { buildDetail } from './detail.js';
import { TAKEN, bakeVehicle, makeVehicle, SPECS } from './vehicles.js';
import { buildCompound, buildDepot } from './compounds.js';
import { buildPit } from './amphi.js';
import { buildRail, railClearance } from './rail.js';
import { boatyardFor, buildBoatyard, nearBoatyard } from './boatyards.js';
import { seafront, harbourFor, nearHarbour, buildHarbourChunk, viewpointFor, buildViewpoint } from './seaside.js';
import { buildSiteChunk, siteItems } from './sites.js';
import { coastalFor, coastalClaim, buildFort, buildDock } from './navy.js';
import { buildSkiChunk } from './ski.js';
import { SKI, resortsForCell, pisteNear } from './skiplan.js';
import { hash32, mulberry32, rand2 } from './noise.js';
import {
  PAL, groundRange, skyscraper, office, shop, house, lamp, trafficLight, wreck, detailTarget,
} from './buildings.js';

const CELL = 5;                 // terrain sample spacing (m)
const N = CHUNK / CELL;         // cells per chunk side

const mod = (a, n) => ((a % n) + n) % n;

// ---- Palette -----------------------------------------------------------
const C = {
  grass: rgb(0x1c6a33), grassHi: rgb(0x2f8f45),
  desert: rgb(0x8a5a14), rock: rgb(0x474c7d), snow: rgb(0xb8c4ff),
  hwEdge: rgb(0xe8e8f0), hwCentre: rgb(0xffcc00), stEdge: rgb(0xa8a8bc), stCentre: rgb(0x55556a),
  pavement: rgb(0x5e5e72), parking: rgb(0x8888a0),
  tree: rgb(0x2fbf4f), trunk: rgb(0x8a5a2a), cactus: rgb(0x8fd13f),
  barn: rgb(0xc8782a), silo: rgb(0xd0d0e0), fence: rgb(0x7a6040), wheat: rgb(0xffd23c),
  mast: rgb(0xc0c0d8), red: rgb(0xff2a2a),
  canopy: rgb(0x33ff66), pump: rgb(0xffee33), kiosk: rgb(0xf0f0ff),
  sandstone: rgb(0xd89a5a), granite: rgb(0x9a9ab8),
  water: rgb(0x2a9cff),
  bridgeBeam: rgb(0xd0d4e8), bridgeArch: rgb(0xe8b070), bridgeTruss: rgb(0xff4a2a), rail: rgb(0xb0b0c8),
};
function mixCol(a, b, t) { return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)]; }

// =========================================================================
// Chunk builder
// =========================================================================
export function buildChunk(world, cx, cz) {
  const x0 = cx * CHUNK, z0 = cz * CHUNK;
  const b = new GeoBuilder(x0, 0, z0);
  const out = { colliders: [], stations: [], pickups: [], water: [], spinners: [], shops: [], vehicles: [], compounds: [], depots: [], platforms: [], boatyards: [], harbours: [], viewpoints: [], animals: [], coastal: [], detail: [], shows: [] };
  // a chunk always lies inside one 800m highway cell, so it has at most one site
  const site = world.siteForCell(Math.floor(x0 / HIGHWAY), Math.floor(z0 / HIGHWAY));

  detailTarget(out.detail);              // buildings record themselves for the close-up layer
  buildTerrain(world, b, out, x0, z0, site);
  buildRoads(world, b, out, x0, z0);
  buildRail(world, b, out, x0, z0);      // the viaduct over the highway, where a line runs
  for (let bx = 0; bx < CHUNK / BLOCK; bx++) {
    for (let bz = 0; bz < CHUNK / BLOCK; bz++) {
      buildBlock(world, b, out, Math.round(x0 / BLOCK) + bx, Math.round(z0 / BLOCK) + bz, site);
    }
  }
  if (site) buildSiteChunk(world, b, out, site, x0, z0);
  const yard = boatyardFor(world, cx, cz);    // a boatyard on the river, if this chunk has one
  if (yard) buildBoatyard(world, b, out, yard);
  // the harbours of the towns round about (each chunk draws its own pieces)
  const hi = Math.floor(x0 / HIGHWAY), hj = Math.floor(z0 / HIGHWAY);
  for (let i = hi; i <= hi + 1; i++) for (let j = hj; j <= hj + 1; j++) {
    const H = harbourFor(world, world.settlementAt(i, j));
    if (H) buildHarbourChunk(world, b, out, H, x0, z0);
  }
  const view = viewpointFor(world, cx, cz);   // a clifftop viewpoint, if this chunk has one
  if (view) buildViewpoint(world, b, out, view);
  // the forts and naval dockyards that reach into this chunk
  const navy = coastalFor(world, cx, cz);
  if (navy) for (const [kind, X] of navy) (kind === 'fort' ? buildFort : buildDock)(world, b, out, X, x0, z0);
  buildSkiChunk(world, b, out, x0, z0);      // a ski resort's lift, stations, hotel and piste markers
  detailTarget(null);
  out.geo = b.build();
  return out;
}

// ---- Terrain -------------------------------------------------------------
// Grid line colour + ground surface weights [sand, rock, snow, natural]
function terrainLook(world, x, z, h, d, r, coast) {
  const bio = world.biome(x, z);
  let rockRaw = bio.mountain * clamp((h - 10 - 18) / 25, 0, 1);
  // the coast: cliff faces are bare rock, beaches and the shallows sand
  let beach = 0;
  if (coast < 700) {
    const k = world.cliffiness(x, z);
    if (k > 0.5 && coast < 40) rockRaw = Math.max(rockRaw, 1 - smoothstep(20, 40, coast));
    else beach = 1 - smoothstep(80, 160, coast);
  }
  let snowW = smoothstep(SNOW[0], SNOW[1], h);
  // a mountain range: bare rock on its steep faces, even above the snowline
  if (h > 60) {
    const sl = Math.hypot(world.ground(x + 2.5, z) - h, world.ground(x, z + 2.5) - h) / 2.5;
    const crag = smoothstep(0.75, 1.15, sl);
    if (crag > 0) { rockRaw = Math.max(rockRaw, crag); snowW *= 1 - crag * 0.85; }
  }
  let c = mixCol(C.grass, C.grassHi, clamp(world.nDetail(x * 0.01, z * 0.01) * 0.5 + 0.5, 0, 1));
  c = mixCol(c, C.desert, bio.desert);
  c = mixCol(c, C.rock, rockRaw);
  if (snowW > 0) c = mixCol(c, C.snow, snowW);

  let wn = snowW, wr = rockRaw * (1 - wn), ws = bio.desert * (1 - wn - wr);
  if (beach > 0) {
    c = mixCol(c, C.desert, beach * 0.8);
    ws = Math.max(ws, beach);
    wr *= 1 - beach; wn *= 1 - beach;
  }
  // sandy riverbanks
  if (r) {
    const bank = 1 - smoothstep(r.half + 2, r.half + 7, r.dist);
    if (bank > 0) {
      c = mixCol(c, C.desert, bank * 0.7);
      ws = Math.max(ws, bank * 0.85);
      const over = ws + wr + wn - 1;
      if (over > 0) { const k = (wr + wn - over) / Math.max(wr + wn, 1e-6); wr *= k; wn *= k; }
    }
  }
  // towns are paved: natural ground fades to black there.
  // (Highways are cut out per-pixel in the ground shader for a crisp edge.)
  // w > 0: natural ground; w < 0: paved town ground (pavements drawn by the shader)
  const natural = 1 - smoothstep(ZONE.SUBURB * 0.6, ZONE.SUBURB, d);
  // w = 2: natural ground where a highway has ended at the coast (the shader
  // paints no road band here; see ground.js)
  const w = world.roadEnds(x, z, 25, 0.02) && natural > 0.99 ? 2 : natural * 2 - 1;
  return { col: c, surf: [ws, wr, wn, w] };
}

function buildTerrain(world, b, out, x0, z0, site) {
  const S = N + 1;
  const H = new Float32Array(S * S);
  const D = new Float32Array(S * S);
  const NG = new Uint8Array(S * S);   // 1 = no grass grid here (site ground / access road)
  const WL = new Float32Array(S * S).fill(NaN);   // water level per vertex (NaN = no river)
  const P = new Array(S * S);
  const CO = new Float32Array(S * S);   // metres inland from the coast
  const COL = new Array(S * S);
  const SF = new Array(S * S);
  let anyWater = false;
  // the ski runs through this chunk: groomed snow all the way down, even below the snowline
  const ski = resortsForCell(world, Math.floor(x0 / HIGHWAY), Math.floor(z0 / HIGHWAY))
    .filter((r) => r.box.x1 >= x0 && r.box.x0 <= x0 + CHUNK && r.box.z1 >= z0 && r.box.z0 <= z0 + CHUNK);
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const x = x0 + i * CELL, z = z0 + j * CELL;
      const k = j * S + i;
      H[k] = world.ground(x, z);          // terrain only: bridges are built separately
      D[k] = world.density(x, z);
      P[k] = [x, H[k], z];
      const cst = world.coast(x, z);
      CO[k] = cst;
      const r = world.river(x, z);
      if (r) { WL[k] = r.W; if (H[k] < r.W) anyWater = true; }
      // the sea: ground below sea level near or past the coast (inland hollows stay dry)
      if (cst < 400 && H[k] < SEA) { WL[k] = SEA; anyWater = true; }
      const look = terrainLook(world, x, z, H[k], D[k], r, cst);
      if (ski.length) {
        const pn = pisteNear(ski, x, z, SKI.half + 4);
        if (pn) { const k2 = 1 - smoothstep(SKI.half, SKI.half + 4, pn.d); look.col = mixCol(look.col, C.snow, k2); look.surf = [look.surf[0] * (1 - k2), look.surf[1] * (1 - k2), Math.max(look.surf[2], k2), look.surf[3]]; }
      }
      COL[k] = look.col;
      SF[k] = look.surf;
      if (site) {
        const outside = world.siteOutside(site, x, z);
        // industrial ground is concrete, blending out over a few metres
        if (site.paved) SF[k] = [...SF[k], 1 - smoothstep(0, 6, outside)];
        if (site.flat && outside < 3) NG[k] = 1;
        const a = site.access;
        const across = Math.abs((a.vertical ? x : z) - a.c), along = a.vertical ? z : x;
        if (across < STREET_HALF + 1 && along >= a.a && along <= a.b) NG[k] = 1;
      }
    }
  }
  const sub = (k) => H[k] < WL[k];        // vertex is under water (false for NaN)
  // Open sea: nothing under the waves needs drawing - one water surface, a
  // sparser blue grid, and a flag for the minimap
  if (CO.every((c, k) => c < 0 && WL[k] === SEA && H[k] < SEA - 1)) {
    b.mat = SURF.WATER;
    b.quad([x0, SEA, z0], [x0, SEA, z0 + CHUNK], [x0 + CHUNK, SEA, z0 + CHUNK], [x0 + CHUNK, SEA, z0]);
    b.mat = SURF.NONE;
    for (let t = 0; t <= CHUNK; t += 20) {
      b.line([x0 + t, SEA + 0.05, z0], [x0 + t, SEA + 0.05, z0 + CHUNK], C.water);
      b.line([x0, SEA + 0.05, z0 + t], [x0 + CHUNK, SEA + 0.05, z0 + t], C.water);
    }
    out.sea = true;
    return;
  }
  // Ground faces: hide what's behind hills, and carry the procedural texture
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = j * S + i;
      b.quadM(P[k], P[k + S], P[k + S + 1], P[k + 1], SF[k], SF[k + S], SF[k + S + 1], SF[k + 1]);
    }
  }
  // Grid lines every 10m. No grid on paved (urban) ground, and lines are
  // trimmed exactly at the highway edge so nothing spills onto the road.
  // Under water the grid is drawn on the water surface instead, in blue.
  const seg = (k, k2, alongX) => {
    if (sub(k) && sub(k2)) {
      b.line([P[k][0], WL[k] + 0.05, P[k][2]], [P[k2][0], WL[k2] + 0.05, P[k2][2]], C.water);
    } else if ((D[k] + D[k2]) * 0.5 < ZONE.SUBURB && !(NG[k] || NG[k2])) {
      gridSeg(b, P[k], P[k2], COL[k], COL[k2], alongX);
    }
  };
  for (let j = 0; j < S; j++) {
    for (let i = 0; i < S; i++) {
      const k = j * S + i;
      if (j % 2 === 0 && i < N) seg(k, k + 1, true);       // along x (row j even)
      if (i % 2 === 0 && j < N) seg(k, k + S, false);      // along z (column i even)
      if (i % 2 === 0 && j % 2 === 0 && sub(k)) out.water.push(P[k][0], P[k][2]);  // minimap
    }
  }
  // Water surface: a quad at water level over every cell that touches water.
  // It overshoots onto the banks, but the banks are higher, so they hide it.
  if (anyWater) {
    b.mat = SURF.WATER;
    for (let j = 0; j < N; j++) {
      for (let i = 0; i < N; i++) {
        const ks = [j * S + i, (j + 1) * S + i, (j + 1) * S + i + 1, j * S + i + 1];
        if (!ks.some(sub)) continue;
        let fallback = Infinity;
        for (const k of ks) if (!Number.isNaN(WL[k])) fallback = Math.min(fallback, WL[k]);
        const q = ks.map((k) => [P[k][0], Number.isNaN(WL[k]) ? fallback : WL[k], P[k][2]]);
        b.quad(q[0], q[1], q[2], q[3]);
      }
    }
    b.mat = SURF.NONE;
  }
}

// Rule: terrain lines never cross onto a highway. A grid segment is clipped
// against the road corridor; the cut point's height is interpolated along the
// segment, which is exactly where the terrain surface is (grid lines run
// along terrain triangle edges).
const ROAD_EDGE = HIGHWAY_HALF + 0.25;
const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
function gridSeg(b, pa, pb, ca, cb, alongX) {
  // a line running parallel to a highway, inside it: drop it
  const fixed = alongX ? pa[2] : pa[0];
  if (Math.abs(fixed - Math.round(fixed / HIGHWAY) * HIGHWAY) < ROAD_EDGE) return;
  // a line crossing a highway: keep only the parts outside the corridor
  const lo = alongX ? pa[0] : pa[2], hi = alongX ? pb[0] : pb[2];
  const C0 = Math.round(((lo + hi) / 2) / HIGHWAY) * HIGHWAY;
  const c0 = C0 - ROAD_EDGE, c1 = C0 + ROAD_EDGE;
  const draw = (t0, t1) => b.line2(lerp3(pa, pb, t0), lerp3(pa, pb, t1), lerp3(ca, cb, t0), lerp3(ca, cb, t1));
  if (hi <= c0 || lo >= c1) { draw(0, 1); return; }
  if (lo < c0) draw(0, (c0 - lo) / (hi - lo));
  if (hi > c1) draw((c1 - lo) / (hi - lo), 1);
}

// ---- Roads ---------------------------------------------------------------
// Highways run along every HIGHWAY grid line. Streets run along every BLOCK
// grid line, but only where the ground is urban (density >= SUBURB).
// Pavements appear alongside any road that's in an urban area.
function buildRoads(world, b, out, x0, z0) {
  // Lines x = const (running along z) owned by this chunk
  for (let c = x0; c < x0 + CHUNK; c += BLOCK) {
    const kind = mod(c, HIGHWAY) === 0 ? 'hw' : 'st';
    roadAlong(world, b, out, true, c, z0, kind);
  }
  for (let c = z0; c < z0 + CHUNK; c += BLOCK) {
    const kind = mod(c, HIGHWAY) === 0 ? 'hw' : 'st';
    roadAlong(world, b, out, false, c, x0, kind);
  }
}

function roadAlong(world, b, out, vertical, c, v0, kind) {
  const half = kind === 'hw' ? HIGHWAY_HALF : STREET_HALF;
  const pave = half + PAVEMENT;
  // world coords from (cross offset u, along position v)
  const X = (u, v) => (vertical ? c + u : v);
  const Z = (u, v) => (vertical ? v : c + u);
  const dens = (u, v) => world.density(X(u, v), Z(u, v));

  // Sample heights once per point per offset
  const offs = [-pave, -half, 0, half, pave];
  const S = N + 1;
  const pts = offs.map(() => new Array(S));
  const urban = new Array(S);
  const acc = new Array(S);     // on an industrial site's access road
  const exists = (k) => urban[k] || acc[k];
  for (let k = 0; k < S; k++) {
    const v = v0 + k * CELL;
    urban[k] = dens(0, v) >= ZONE.SUBURB;
    // Rule: town streets stop at the riverbank (only highways get bridges)
    if (kind === 'st' && urban[k] && world.wet(X(0, v), Z(0, v), half + 4)) urban[k] = false;
    // and no town street runs through a government district (it's one great space)
    if (kind === 'st' && urban[k] && world.govAt(X(0, v), Z(0, v), 3)) urban[k] = false;
    acc[k] = kind === 'st' && !!world.accessAt(vertical, c, v);
    if (kind === 'st' && !exists(k) && (k === 0 || !exists(k - 1))) continue;
    for (let o = 0; o < offs.length; o++) {
      const x = X(offs[o], v), z = Z(offs[o], v);
      pts[o][k] = [x, world.height(x, z) + 0.25, z];
    }
  }

  for (let k = 0; k < N; k++) {
    const va = v0 + k * CELL, vb = va + CELL, mid = va + CELL / 2;
    // Rule: roads stop at the sea (a highway that reaches the coast just ends
    // there), and at the edge of a mountain range
    if (world.roadEnds(X(0, mid), Z(0, mid))) continue;
    let urb = urban[k] || urban[k + 1];
    if (kind === 'st' && !(exists(k) && exists(k + 1))) continue;
    if (!pts[0][k] || !pts[0][k + 1]) continue;

    // access roads out in the country get a black tarmac strip (a decal)
    if (acc[k] && acc[k + 1] && !urb) {
      const dn = (p) => [p[0], p[1] - 0.15, p[2]];
      b.decals(true);
      b.quad(dn(pts[1][k]), dn(pts[3][k]), dn(pts[3][k + 1]), dn(pts[1][k + 1]));
      b.decals(false);
    }

    // Bridge: wherever the highway surface is lifted above the terrain
    let onBridge = false;
    if (kind === 'hw') {
      const ga = world.ground(X(0, va), Z(0, va)), gb = world.ground(X(0, vb), Z(0, vb));
      const da = pts[2][k][1] - 0.25, db = pts[2][k + 1][1] - 0.25;
      if (da > ga + 0.3 || db > gb + 0.3) {
        onBridge = true;
        urb = false;     // no pavements, lamps or wrecks on the bridge
        bridgeSeg(world, b, out, X, Z, va, vb, da, db, ga, gb, k);
      }
    }

    // The crossing road nearest this segment (junctions are on the 50m grid)
    const V = Math.round(mid / BLOCK) * BLOCK;
    const crossHw = mod(V, HIGHWAY) === 0;
    const townCross = !crossHw && world.density(X(0, V), Z(0, V)) >= ZONE.SUBURB;
    // a site access road joining this highway: a T-junction on one side only
    const accSite = kind === 'hw' && !crossHw && !townCross ? world.accessAt(!vertical, V, c) : null;
    const crosses = crossHw || townCross || !!accSite;
    const accSide = accSite ? Math.sign((vertical ? accSite.cx : accSite.cz) - c) : 0;
    const hc = crossHw ? HIGHWAY_HALF : STREET_HALF;
    const R = cornerRadius(kind === 'hw', crossHw);

    // Draw only the part of this segment outside the junction [V-gap, V+gap].
    // The cut point is interpolated, so lines end exactly where they should.
    const clip = (o, col, gap, active = crosses) => {
      const A = pts[o][k], B = pts[o][k + 1];
      const lo = V - gap, hi = V + gap;
      if (!active || vb <= lo || va >= hi) { b.line(A, B, col); return; }
      if (va < lo) b.line(A, lerp3(A, B, (lo - va) / CELL), col);
      if (vb > hi) b.line(lerp3(A, B, (hi - va) / CELL), B, col);
    };
    const edgeCol = kind === 'hw' ? C.hwEdge : C.stEdge;
    // kerbs stop where the rounded corner begins (cornerKerb draws the arc);
    // at a T-junction only the kerb on the side road's side opens up
    clip(1, edgeCol, hc + R, crosses && accSide <= 0);
    clip(3, edgeCol, hc + R, crosses && accSide >= 0);
    // outer pavement edges stop at the crossing pavement: a clean square corner
    if (urb) { clip(0, C.pavement, hc + PAVEMENT); clip(4, C.pavement, hc + PAVEMENT); }
    if (k % 2 === 0) {
      if (kind === 'hw') clip(2, C.hwCentre, hc);
      else if (dens(0, mid) >= ZONE.CITY) clip(2, C.stCentre, hc + R);
    }

    // Street lamps every 25m, alternating sides, on urban pavements, not in junctions
    if (urb && k % 5 === 0 && !(crosses && Math.abs(va - V) < hc + PAVEMENT + 1)) {
      const side = (k % 10 === 0) ? -1 : 1;
      const u = side * (half + 0.7);
      lamp(b, world, X(u, va), Z(u, va), vertical ? -side : 0, vertical ? 0 : -side);
    }

    // Abandoned cars, more of them in towns, never in junctions
    const r = rand2(Math.round(mid), c, world.seed, vertical ? 21 : 22);
    if (!onBridge && r < (urb ? 0.025 : 0.007) && !(crosses && Math.abs(mid - V) < hc + R + 6)) {
      const r2 = rand2(Math.round(mid), c, world.seed, 23);
      const side = r2 < 0.5 ? -1 : 1, u = side * half * (0.35 + r2 * 0.3);
      // Rule: they sit in the lane they were driving in, facing the way that
      // country's traffic goes (left at home, right abroad); a few slewed across
      const leftOfPlus = vertical ? 1 : -1;                     // which side of the road is "left" going +v
      const keep = world.countryAt(X(0, mid), Z(0, mid)).drive === 'left' ? leftOfPlus : -leftOfPlus;
      const roadYaw = vertical ? 0 : Math.PI / 2;
      const yaw = roadYaw + (side === keep ? 0 : Math.PI) + (r2 < 0.12 || r2 > 0.88 ? Math.PI / 2 : 0) + (r * 40 - 0.5) * 0.7;
      wreck(b, out, world, X(u, mid), Z(u, mid), yaw, mulberry32(hash32(Math.round(mid), c, 99)));
    }
  }
}

// ---- Bridges ----------------------------------------------------------------
// One 5m slice of bridge, from va to vb along the highway, deck heights da/db,
// terrain below ga/gb. The river's width picks the engineering:
//   narrow (half < 8.5m)  -> concrete beam bridge on pillars
//   medium (half < 11m)   -> stone arch with solid spandrel walls
//   wide                  -> red steel through-truss you drive inside
function bridgeSeg(world, b, out, X, Z, va, vb, da, db, ga, gb, k) {
  const P = (u, v, y) => [X(u, v), y, Z(u, v)];
  const W2 = HIGHWAY_HALF + 0.8;                // deck half-width
  const T = 0.9;                                // deck thickness
  const rMid = world.river(X(0, (va + vb) / 2), Z(0, (va + vb) / 2));
  const half = rMid ? rMid.half : 0;
  const style = half < 8.5 ? 'beam' : half < 11 ? 'arch' : 'truss';
  const col = style === 'beam' ? C.bridgeBeam : style === 'arch' ? C.bridgeArch : C.bridgeTruss;

  // deck slab (solid faces so it hides the river beneath it)
  const tl = P(-W2, va, da), tr = P(W2, va, da), tr2 = P(W2, vb, db), tl2 = P(-W2, vb, db);
  const bl = P(-W2, va, da - T), br = P(W2, va, da - T), br2 = P(W2, vb, db - T), bl2 = P(-W2, vb, db - T);
  b.quad(tl, tr, tr2, tl2);
  b.quad(bl, br, br2, bl2);
  b.quad(tl, tl2, bl2, bl);
  b.quad(tr, tr2, br2, br);
  b.line(tl, tl2, col); b.line(tr, tr2, col);
  b.line(bl, bl2, col); b.line(br, br2, col);

  // railings + posts, and colliders so you can scrape along them
  for (const s of [-1, 1]) {
    const u = s * (W2 - 0.2);
    b.line(P(u, va, da + 1.1), P(u, vb, db + 1.1), C.rail);
    b.line(P(u, va, da + 0.55), P(u, vb, db + 0.55), C.rail);
    b.line(P(u, va, da), P(u, va, da + 1.1), C.rail);
    const p = P(s * (W2 - 0.5), va, 0), q = P(s * (W2 + 0.3), vb, 0);
    out.colliders.push({
      x0: Math.min(p[0], q[0]), x1: Math.max(p[0], q[0]), z0: Math.min(p[2], q[2]), z1: Math.max(p[2], q[2]),
      top: Math.max(da, db) + 1.2, bottom: Math.min(da, db) - 1.5,
    });
  }

  if (style === 'beam') {
    // pillars every 10m wherever the deck is well above the ground
    if (k % 2 === 0 && da - ga > 1.5) {
      for (const u of [-(HIGHWAY_HALF - 1.5), HIGHWAY_HALF - 1.5]) {
        const c0 = P(u - 0.7, va - 0.7, 0), c1 = P(u + 0.7, va + 0.7, 0);
        b.box(Math.min(c0[0], c1[0]), ga - 1.5, Math.min(c0[2], c1[2]), Math.max(c0[0], c1[0]), da - T, Math.max(c0[2], c1[2]), col);
      }
    }
  } else if (style === 'arch') {
    // the arch rises from the banks to just under the deck at mid-river:
    //   y = W + (deck - T - W) * sqrt(1 - (dist / span)^2)
    const archY = (v, deckY) => {
      const r = world.river(X(0, v), Z(0, v));
      if (!r) return deckY - T;
      const t = Math.min(1, r.dist / (r.half + 5));
      return r.W + (deckY - T - 0.4 - r.W) * Math.sqrt(1 - t * t);
    };
    const ya = archY(va, da), yb = archY(vb, db);
    for (const s of [-1, 1]) {
      const u = s * (W2 - 0.05);
      const a0 = P(u, va, ya), a1 = P(u, vb, yb);
      b.line(a0, a1, col);
      b.line(a0, P(u, va, da - T), col);                       // spandrel post
      b.quad(a0, a1, P(u, vb, db - T), P(u, va, da - T));      // solid spandrel wall
    }
  } else {
    // through-truss over the water: posts, top chords, alternating diagonals,
    // and overhead cross-bracing every 10m (high enough to drive under)
    const r0 = world.river(X(0, va), Z(0, va)), r1 = world.river(X(0, vb), Z(0, vb));
    const overWater = r0 && r1 && r0.dist < r0.half + 4 && r1.dist < r1.half + 4;
    if (overWater) {
      const H = 6.5;
      for (const s of [-1, 1]) {
        const u = s * (W2 - 0.1);
        b.line(P(u, va, da), P(u, va, da + H), col);
        b.line(P(u, vb, db), P(u, vb, db + H), col);
        b.line(P(u, va, da + H), P(u, vb, db + H), col);
        if (k % 2 === 0) b.line(P(u, va, da), P(u, vb, db + H), col);
        else b.line(P(u, va, da + H), P(u, vb, db), col);
      }
      if (k % 2 === 0) {
        b.line(P(-W2, va, da + H), P(W2, va, da + H), col);
        b.line(P(-W2, va, da + H), P(W2, vb, db + H), col);
      }
    } else if (k % 2 === 0 && da - ga > 1.5) {
      // approach spans sit on pillars
      for (const u of [-(HIGHWAY_HALF - 1.5), HIGHWAY_HALF - 1.5]) {
        const c0 = P(u - 0.6, va - 0.6, 0), c1 = P(u + 0.6, va + 0.6, 0);
        b.box(Math.min(c0[0], c1[0]), ga - 1.5, Math.min(c0[2], c1[2]), Math.max(c0[0], c1[0]), da - T, Math.max(c0[2], c1[2]), C.bridgeBeam);
      }
    }
  }
}

// ---- Junction corners -------------------------------------------------------
// Kerb radius: tight for town streets, a wider sweep where highways meet.
// (The ground shader uses the same radii so the paving rounds the corner too.)
function cornerRadius(aHw, bHw) { return aHw && bHw ? 8 : aHw || bHw ? 5 : 3; }

// Quarter-circle kerb joining road x=Xc and road z=Zc on the corner that
// points into the block (sx, sz = +1/-1). The arc's centre sits diagonally
// off the corner at (half + R) from each road's centre line, so it starts
// exactly where one kerb was clipped and ends where the other one was.
function cornerKerb(world, b, Xc, Zc, sx, sz) {
  const xHw = mod(Xc, HIGHWAY) === 0, zHw = mod(Zc, HIGHWAY) === 0;
  let ok = (xHw && zHw) || world.density(Xc, Zc) >= ZONE.SUBURB;
  if (!ok && (xHw || zHw)) {
    // a site access road meeting the highway: a T-junction, so only round
    // off the two corners on the side the access road runs to
    const s = xHw ? world.accessAt(false, Zc, Xc) : world.accessAt(true, Xc, Zc);
    if (s) ok = xHw ? sx === Math.sign(s.cx - Xc) : sz === Math.sign(s.cz - Zc);
  }
  if (!ok) return;                                                    // no junction here
  if (world.wet(Xc, Zc, 8)) return;                                   // ...or it's in the river
  const hx = xHw ? HIGHWAY_HALF : STREET_HALF, hz = zHw ? HIGHWAY_HALF : STREET_HALF;
  const R = cornerRadius(xHw, zHw);
  const cx = Xc + sx * (hx + R), cz = Zc + sz * (hz + R);
  const col = xHw && zHw ? C.hwEdge : C.stEdge;
  const n = R > 4 ? 8 : 5;
  let prev = null;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * Math.PI / 2;
    const x = cx - sx * R * Math.cos(t), z = cz - sz * R * Math.sin(t);
    const p = [x, world.height(x, z) + 0.25, z];
    if (prev) b.line(prev, p, col);
    prev = p;
  }
}

// ---- Blocks & buildings ---------------------------------------------------
// The building formula. For a lot with urban density d (0..1) and a seeded
// random r (0..1):
//
//      floors = round( 70 * d^3 * (0.5 + r) )
//
// d^3 makes height explode only near a city core: d=1 gives 35-105 floors,
// d=0.5 gives 4-13, d=0.3 gives 1-3. The building type then follows from
// floors: >=25 skyscraper, >=6 office/apartments, >=2 shops, else houses.
export function floorsFor(d, r) {
  return clamp(Math.round(70 * d * d * d * (0.5 + r)), 1, 90);
}

function sideClearance(world, isX, lineCoord, midOther) {
  // isX: line is x = lineCoord
  if (mod(lineCoord, HIGHWAY) === 0) return HIGHWAY_HALF + PAVEMENT + 1;
  const x = isX ? lineCoord : midOther, z = isX ? midOther : lineCoord;
  if (world.density(x, z) >= ZONE.SUBURB) return STREET_HALF + PAVEMENT + 0.5;
  if (world.accessAt(isX, lineCoord, midOther, 25)) return STREET_HALF + 2;   // site access road
  return 2;
}

function buildBlock(world, b, out, bx, bz, site) {
  const X0 = bx * BLOCK, Z0 = bz * BLOCK, X1 = X0 + BLOCK, Z1 = Z0 + BLOCK;
  const mx = X0 + BLOCK / 2, mz = Z0 + BLOCK / 2;
  const cw = sideClearance(world, true, X0, mz), cn = sideClearance(world, false, Z0, mx);
  // Rule: a railway keeps its strip clear - blocks on its side of the
  // highway are set back far enough for the viaduct and its stations
  const rc = railClearance(world, X0, Z0, X1, Z1);
  const ce = Math.max(sideClearance(world, true, X1, mz), rc.e), cs = Math.max(sideClearance(world, false, Z1, mx), rc.s);
  const lx0 = X0 + cw, lx1 = X1 - ce, lz0 = Z0 + cn, lz1 = Z1 - cs;
  const rng = mulberry32(hash32(bx, bz, world.seed * 31 + 5));
  const d = world.density(mx, mz);
  // beside a highway - one that's there: not up a mountain range, where they end (no petrol station on a peak)
  const onHighway = (mod(X0, HIGHWAY) === 0 || mod(X1, HIGHWAY) === 0 || mod(Z0, HIGHWAY) === 0 || mod(Z1, HIGHWAY) === 0) && !world.roadEnds(mx, mz, 15, 0.03);
  const pickupId = (n) => `${bx},${bz},${n}`;

  // rounded kerbs on this block's four corners (each block owns its corners)
  cornerKerb(world, b, X0, Z0, 1, 1);
  cornerKerb(world, b, X1, Z0, -1, 1);
  cornerKerb(world, b, X0, Z1, 1, -1);
  cornerKerb(world, b, X1, Z1, -1, -1);

  // Industrial sites own their ground: nothing else is built inside (or
  // right up against) the fence. Wind farms are open countryside, so trees
  // still grow there, just not on top of a turbine.
  let turbines = null;
  if (site) {
    if (site.type === 'wind') turbines = siteItems(world, site).turbines;
    else if (X1 > site.x0 - 15 && X0 < site.x1 + 15 && Z1 > site.z0 - 15 && Z0 < site.z1 + 15) return;
  }

  if (d < ZONE.SUBURB) {
    // ---- Countryside ----
    // a fort or a naval dockyard has the ground to itself
    if (coastalClaim(world, mx, mz, 30)) return;
    const bio = world.biome(mx, mz);
    const roll = rng();
    const blockWet = world.wet(mx, mz, 30) || !!turbines;   // rule: no structures by the river (or in a wind farm)
    if (onHighway && roll < 0.05 && !blockWet) {
      petrolStation(world, b, out, lx0, lz0, lx1, lz1, rng, pickupId);
      return;
    }
    if (roll > 0.97 && bio.desert < 0.5 && !blockWet && farmland(world, mx, mz)) { farm(world, b, out, lx0, lz0, lx1, lz1, rng, bx, bz); return; }
    if (roll > 0.955 && roll <= 0.97 && !blockWet) { mast(world, b, out, mx, mz, rng); return; }
    // the farm's fields: every block round a farmhouse is fenced pasture or crops
    if (!blockWet && bio.desert < 0.5 && farmland(world, mx, mz) && farmNear(world, bx, bz, site)) { field(world, b, out, lx0, lz0, lx1, lz1, bx, bz, bio); return; }
    // Rule: in the deep desert, dune buggies are left at the side of the
    // highway (about one block in ten along it), parked along the road
    let buggy = null;
    if (onHighway && bio.desert > 0.55 && !blockWet && rand2(bx, bz, world.seed, 52) < 0.1) {
      const id = `v${bx},${bz}b`;
      const alongX = mod(Z0, HIGHWAY) === 0 || mod(Z1, HIGHWAY) === 0;
      const x = alongX ? mx : (mod(X0, HIGHWAY) === 0 ? lx0 + 3 : lx1 - 3);
      const z = alongX ? (mod(Z0, HIGHWAY) === 0 ? lz0 + 3 : lz1 - 3) : mz;
      buggy = [x, z];
      if (!TAKEN.has(id)) bakeVehicle(b, out, world, makeVehicle(id, 'buggy', x, z, alongX ? Math.PI / 2 : 0));
    }
    // Trees / cacti
    const desert = bio.desert > 0.5;
    const count = desert ? Math.floor(rng() * 3) : Math.round(world.forest(mx, mz) * 14 * (0.5 + rng()));
    for (let i = 0; i < count; i++) {
      const tx = lerp(lx0 + 1, lx1 - 1, rng()), tz = lerp(lz0 + 1, lz1 - 1, rng());
      const h = world.height(tx, tz);
      if (h > 55 + 18 || world.wet(tx, tz, 3)) continue;     // the tree line (the land sits LAND_LIFT up)
      if (turbines && turbines.some(([ux, uz]) => Math.hypot(ux - tx, uz - tz) < 14)) continue;
      if (buggy && Math.hypot(buggy[0] - tx, buggy[1] - tz) < 6) continue;
      if (nearBoatyard(world, tx, tz, 3)) continue;
      if (desert) cactus(b, out, tx, h, tz, rng);
      else tree(b, out, tx, h, tz, rng);
    }
    // boulders: sandstone in the desert, grey granite up in the highlands
    // (no boulders where a buggy's parked: it would be wedged in)
    if (buggy) { /* a clear lay-by */ } else if (bio.desert > 0.3) scatterBoulders(world, b, out, lx0, lz0, lx1, lz1, rng, C.sandstone, bio.desert);
    else if (bio.mountain > 0.4) scatterBoulders(world, b, out, lx0, lz0, lx1, lz1, rng, C.granite, bio.mountain * 0.6);
    if (onHighway && rng() < 0.03 && !world.wet(mx, mz, 5)) out.pickups.push({ id: pickupId(0), x: mx, z: mz, type: pickType(rng) });
    return;
  }

  // ---- Urban ----
  // By the sea (before anything draws from rng, so no other block changes):
  // the blocks round a harbour's quay are its car park, and a block one
  // back from a beach is the seafront - promenade, hotels or shops
  if (nearHarbour(world, mx, mz, 75)) { parking(world, b, out, lx0, lz0, lx1, lz1); return; }
  if (seafront(world, b, out, lx0, lz0, lx1, lz1, d, bx, bz)) return;
  // A compound or a food depot takes the whole block (world.placeForBlock has
  // the rules). Checked before anything draws from rng, so no other block
  // changes. The gate faces a street, as front doors do.
  const place = world.placeForBlock(bx, bz);
  if (place) {
    const sides = [['n', cn], ['s', cs], ['w', cw], ['e', ce]].filter(([, c]) => c > 2);
    const streets = sides.filter(([, c]) => c < 9);
    const pick = (streets.length ? streets : sides.length ? sides : [['n', 0]]);
    const front = pick[Math.floor(rand2(bx, bz, world.seed, 73) * pick.length)][0];
    ({ compound: buildCompound, depot: buildDepot, pit: buildPit })[place.type](world, b, out, place, lx0, lz0, lx1, lz1, front);
    return;
  }
  if (onHighway && d < ZONE.CITY && rng() < 0.2 && !world.wet(mx, mz, 25)) {
    petrolStation(world, b, out, lx0, lz0, lx1, lz1, rng, pickupId);
    return;
  }

  // Split the block into lots: big buildings get the whole block,
  // towns get 2x2, suburbs get 2x2 house plots.
  let nx = 1, nz = 1;
  if (d < ZONE.CITY) { nx = 2; nz = 2; }
  else if (d < ZONE.DOWNTOWN && rng() < 0.5) { if (rng() < 0.5) nx = 2; else nz = 2; }

  // Rule: gun shops trade in town and city centres, roughly one block in
  // seven (a little more in cities), at most one per block, in a shop unit
  let gunShop = d >= ZONE.TOWN && rand2(bx, bz, world.seed, 41) < (d >= ZONE.CITY ? 0.18 : 0.14);
  const GUN_NAMES = ['Arms', 'Guns & Ammo', 'Armoury', 'Firearms', 'Outfitters'];

  let n = 0;
  for (let ix = 0; ix < nx; ix++) {
    for (let iz = 0; iz < nz; iz++) {
      const ax = lerp(lx0, lx1, ix / nx), bxx = lerp(lx0, lx1, (ix + 1) / nx);
      const az = lerp(lz0, lz1, iz / nz), bzz = lerp(lz0, lz1, (iz + 1) / nz);
      const ld = world.density((ax + bxx) / 2, (az + bzz) / 2);
      const r = rng();
      const pEmpty = lerp(0.28, 0.04, clamp(ld, 0, 1));
      n++;
      // rule: nothing gets built on a plot the river runs through
      if (world.wet((ax + bxx) / 2, (az + bzz) / 2, 6) || world.wet(ax, az, 2) || world.wet(bxx, az, 2) ||
          world.wet(ax, bzz, 2) || world.wet(bxx, bzz, 2)) continue;
      if (rng() < pEmpty) {
        if (rng() < 0.55) park(world, b, out, ax, az, bxx, bzz, rng);
        else {
          parking(world, b, out, ax, az, bxx, bzz);
          if (rng() < 0.45) out.pickups.push({ id: pickupId(n), x: (ax + bxx) / 2, z: (az + bzz) / 2, type: pickType(rng) });
        }
        continue;
      }
      let floors = floorsFor(ld, r);
      if (ld < ZONE.TOWN) floors = r > 0.55 ? 2 : 1;
      // Front door rule: face a side of the plot that's on the block edge
      // AND has a road; prefer streets over highways.
      const edges = [];
      if (iz === 0) edges.push(['n', cn]);
      if (iz === nz - 1) edges.push(['s', cs]);
      if (ix === 0) edges.push(['w', cw]);
      if (ix === nx - 1) edges.push(['e', ce]);
      const roads = edges.filter(([, c]) => c > 2);
      const streets = roads.filter(([, c]) => c < 9);
      const choice = streets.length ? streets : roads.length ? roads : edges;
      const front = choice[Math.floor(rng() * choice.length)][0];
      if (floors >= 25) skyscraper(world, b, out, ax, az, bxx, bzz, floors, rng, front);
      else if (floors >= 6) office(world, b, out, ax, az, bxx, bzz, floors, rng, front);
      else if (ld >= ZONE.TOWN && floors >= 2) {
        let gun = null;
        if (gunShop) {
          const town = world.densityInfo(mx, mz).s;
          gun = { name: `${town ? town.name : 'Wasteland'} ${GUN_NAMES[Math.floor(rand2(bx, bz, world.seed, 42) * GUN_NAMES.length)]}` };
          gunShop = false;
        }
        shop(world, b, out, ax, az, bxx, bzz, floors, rng, front, gun);
      }
      else {
        const h = house(world, b, out, ax, az, bxx, bzz, floors, rng, ld < ZONE.TOWN, C.fence, front);
        driveway(world, b, out, ax, az, bxx, bzz, h, front, ld);
      }
    }
  }

  // Traffic light on the block's north-west corner if two roads meet there
  if (d >= ZONE.TOWN && cw > 2 && cn > 2 && !world.wet(X0, Z0, 10)) {
    trafficLight(b, out, world, X0 + cw - 2, Z0 + cn - 2, -1, 0);
  }
}

function pickType(rng) {
  const r = rng();
  return r < 0.5 ? 'ammo' : r < 0.8 ? 'fuel' : 'repair';
}

function park(world, b, out, ax, az, bx, bz, rng) {
  const n = 2 + Math.floor(rng() * 4);
  for (let i = 0; i < n; i++) {
    const x = lerp(ax + 2, bx - 2, rng()), z = lerp(az + 2, bz - 2, rng());
    tree(b, out, x, world.height(x, z), z, rng);
  }
}

// A car park: bays along both long sides. Rules for what's left in it:
// the busier the town, the fuller the car park (15% full at the edge of
// town, half full downtown); mostly hatchbacks, some vans and the
// odd motorbike; everything parked nose-in.
// TRAP: bays use their own hash (rand2), never the block's rng - drawing from
// rng shifts every number after it, and adding cars would move buildings
const HATCH_COLS = [0xff3b3b, 0x3d8bff, 0xffe23c, 0xf0f0f4, 0x3cff7a, 0xb04dff, 0x00e5ff];
const VAN_COLS = [0xf0f0f4, 0xffcc00, 0x3d8bff, 0xff4a2a];
const BIKE_COLS = [0xff2a2a, 0x00e5ff, 0xffe23c, 0xff4fd8];
function parkedCivilian(r, x, z) {
  const k = rand2(Math.round(x * 3), Math.round(z * 3), 0, 61);
  if (r < 0.7) return ['hatch', HATCH_COLS[Math.floor(k * HATCH_COLS.length)]];
  if (r < 0.9) return ['van', VAN_COLS[Math.floor(k * VAN_COLS.length)]];
  return ['bike', BIKE_COLS[Math.floor(k * BIKE_COLS.length)]];
}
function parking(world, b, out, ax, az, bx, bz) {
  const y = world.height((ax + bx) / 2, (az + bz) / 2) + 0.2;
  b.rect(ax + 1, y, az + 1, bx - 1, bz - 1, C.parking);
  for (let x = ax + 4; x < bx - 3; x += 3) {
    b.line([x, y, az + 1], [x, y, az + 6], C.parking);
    b.line([x, y, bz - 1], [x, y, bz - 6], C.parking);
  }
  const full = 0.15 + 0.35 * clamp((world.density((ax + bx) / 2, (az + bz) / 2) - ZONE.SUBURB) / (ZONE.DOWNTOWN - ZONE.SUBURB), 0, 1);
  for (let x = ax + 4; x + 3 < bx - 3; x += 3) {
    for (const [z, yaw] of [[az + 3.6, Math.PI], [bz - 3.6, 0]]) {
      const cx = x + 1.5, id = `v${Math.round(cx * 10)},${Math.round(z * 10)}`;
      const r = rand2(Math.round(cx * 10), Math.round(z * 10), world.seed, 62);
      if (r >= full || TAKEN.has(id)) continue;
      const [type, col] = parkedCivilian(r / full, cx, z);
      bakeVehicle(b, out, world, makeVehicle(id, type, cx, z, yaw, col));
    }
  }
}

// A car on the drive: in the gap beside a house, nose to the street. Most
// suburban houses have one, fewer in town (people walk to the shops).
// TRAP: its own hash (rand2), never the block's rng - see parking() above
const DRIVEWAY = { suburb: 0.45, town: 0.2 };
function driveway(world, b, out, ax, az, bx, bz, [x0, z0, x1, z1], front, d) {
  const along = front === 'n' || front === 's';                // the drive runs along z (n/s) or x (e/w)
  // the wider gap beside the house, across the drive
  const g0 = along ? x0 - ax : z0 - az, g1 = along ? bx - x1 : bz - z1;
  const gap = Math.max(g0, g1);
  const id0 = Math.round((ax + bx) * 5), id1 = Math.round((az + bz) * 5);
  const r = rand2(id0, id1, world.seed, 63);
  if (r >= (d < ZONE.TOWN ? DRIVEWAY.suburb : DRIVEWAY.town) || gap < 2.7) return;
  const type = r < 0.33 ? 'hatch' : r < 0.4 ? 'van' : r < 0.43 ? 'bike' : 'hatch';
  const len = SPECS[type].size[3] - SPECS[type].size[1];
  if (type === 'van' && gap < 2.9) return;
  // across: the middle of the gap; along: from the plot's street edge back, beside the house
  const c = g1 >= g0 ? (along ? (x1 + bx) / 2 : (z1 + bz) / 2) : (along ? (ax + x0) / 2 : (az + z0) / 2);
  const out0 = { n: az, s: bz, w: ax, e: bx }[front], dir = front === 'n' || front === 'w' ? 1 : -1;
  const a = out0 + dir * (1.2 + len / 2);                      // back from the street, inside the fence
  const x = along ? c : a, z = along ? a : c;
  if (world.wet(x, z, 3)) return;
  const yaw = { n: Math.PI, s: 0, w: -Math.PI / 2, e: Math.PI / 2 }[front];     // nose out to the street
  const id = `v${Math.round(x * 10)},${Math.round(z * 10)}`;
  if (TAKEN.has(id)) return;
  const k = rand2(id0, id1, world.seed, 64);
  const cols = type === 'van' ? VAN_COLS : type === 'bike' ? BIKE_COLS : HATCH_COLS;
  bakeVehicle(b, out, world, makeVehicle(id, type, x, z, yaw, cols[Math.floor(k * cols.length)]));
}

function tree(b, out, x, y, z, rng) {
  const h = 5 + rng() * 6, r = 1.4 + rng() * 1.4;
  b.line([x, y, z], [x, y + h * 0.3, z], C.trunk);
  b.cone(x, y + h * 0.3, z, r, h * 0.7, 6, C.tree);
  out.colliders.push({ x0: x - 0.5, z0: z - 0.5, x1: x + 0.5, z1: z + 0.5, top: y + h });
}

function cactus(b, out, x, y, z, rng) {
  const h = 2.5 + rng() * 2.5;
  b.box(x - 0.3, y, z - 0.3, x + 0.3, y + h, z + 0.3, C.cactus);
  const ah = y + h * 0.5;
  b.line([x + 0.3, ah, z], [x + 1.1, ah, z], C.cactus);
  b.line([x + 1.1, ah, z], [x + 1.1, ah + 1.2, z], C.cactus);
  b.line([x - 0.3, ah + 0.4, z], [x - 0.9, ah + 0.4, z], C.cactus);
  b.line([x - 0.9, ah + 0.4, z], [x - 0.9, ah + 1.4, z], C.cactus);
  out.colliders.push({ x0: x - 0.4, z0: z - 0.4, x1: x + 0.4, z1: z + 0.4, top: y + h });
}

// Low-poly boulder: three jittered rings (base, shoulder, crown) joined up.
// Faces use the rock surface so they pick up the rock texture.
function boulder(world, b, out, x, z, r, col, rng) {
  if (world.wet(x, z, r + 2) || nearBoatyard(world, x, z, r)) return;
  const y = world.height(x, z) - 0.3 * r;
  const n = 6 + Math.floor(rng() * 3);
  const h = r * (0.55 + rng() * 0.6);
  const lean = [(rng() - 0.5) * r * 0.5, (rng() - 0.5) * r * 0.5];
  const spec = [[1.0, 0], [0.7 + rng() * 0.2, 0.55], [0.25 + rng() * 0.2, 1]];
  const rings = spec.map(([rad, t], ri) => {
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i + (ri % 2) * 0.5) / n * Math.PI * 2 + (rng() - 0.5) * 0.4;
      const rr = r * rad * (0.75 + rng() * 0.5);
      pts.push([x + Math.cos(a) * rr + lean[0] * t, y + h * t * (0.9 + rng() * 0.2), z + Math.sin(a) * rr + lean[1] * t]);
    }
    return pts;
  });
  b.mat = SURF.ROCK;
  for (let ri = 0; ri < rings.length; ri++) {
    b.ring(rings[ri], col);
    if (ri === 0) continue;
    const lo = rings[ri - 1], hi = rings[ri];
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      b.line(lo[i], hi[i], col);
      b.quad(lo[i], lo[j], hi[j], hi[i]);
    }
  }
  const top = rings[2];
  for (let i = 1; i < n - 1; i++) b.tri(top[0], top[i], top[i + 1]);
  b.mat = SURF.NONE;
  if (r > 0.9) out.colliders.push({ x0: x - r * 0.8, z0: z - r * 0.8, x1: x + r * 0.8, z1: z + r * 0.8, top: y + h });
}

function scatterBoulders(world, b, out, lx0, lz0, lx1, lz1, rng, col, amount) {
  // a few loose rocks...
  const n = Math.floor(rng() * 4 * amount);
  for (let i = 0; i < n; i++) {
    boulder(world, b, out, lerp(lx0 + 2, lx1 - 2, rng()), lerp(lz0 + 2, lz1 - 2, rng()), 0.4 + rng() * 0.9, col, rng);
  }
  // ...and sometimes a cluster round one big boulder
  if (rng() < 0.18 * amount) {
    const cx = lerp(lx0 + 8, lx1 - 8, rng()), cz = lerp(lz0 + 8, lz1 - 8, rng());
    boulder(world, b, out, cx, cz, 2.5 + rng() * 2.5, col, rng);
    const m = 3 + Math.floor(rng() * 5);
    for (let i = 0; i < m; i++) {
      const a = rng() * Math.PI * 2, d = 3 + rng() * 5;
      boulder(world, b, out, cx + Math.cos(a) * d, cz + Math.sin(a) * d, 0.5 + rng() * 1.3, col, rng);
    }
  }
}

// Is block (bx, bz) a farmyard? The same tests buildBlock makes, cheapest
// first (it must agree with buildBlock exactly, or fields would ring a farm
// that isn't there)
// Farmland: never on the snow, nor up in a mountain range (fields on a 40
// degree slope look wrong). TRAP: farms, and the fields round them, both ask -
// fields once surrounded farms the snow rule had already removed
const farmland = (world, x, z) => world.height(x, z) < SNOW[0] - 15 && world.rangeEnv(x, z) < RANGE.town;
function farmAt(world, bx, bz, site) {
  if (mulberry32(hash32(bx, bz, world.seed * 31 + 5))() <= 0.97) return false;
  const X0 = bx * BLOCK, Z0 = bz * BLOCK, mx = X0 + BLOCK / 2, mz = Z0 + BLOCK / 2;
  if (!farmland(world, mx, mz)) return false;
  if (world.density(mx, mz) >= ZONE.SUBURB || world.biome(mx, mz).desert >= 0.5 || world.wet(mx, mz, 30)) return false;
  // TRAP: the neighbour can be in the next highway cell - ask for ITS site
  const s = site && Math.floor(X0 / HIGHWAY) === site.i && Math.floor(Z0 / HIGHWAY) === site.j ? site : world.siteAt(mx, mz);
  if (s && (s.type === 'wind' || (X0 + BLOCK > s.x0 - 15 && X0 < s.x1 + 15 && Z0 + BLOCK > s.z0 - 15 && Z0 < s.z1 + 15))) return false;
  return !coastalClaim(world, mx, mz, 30);
}
function farmNear(world, bx, bz, site) {
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) if ((i || j) && farmAt(world, bx + i, bz + j, site)) return true;
  return false;
}

// a post-and-rail fence round a rectangle, posts every ~6m on the ground
function fenceRect(world, b, ax, az, bx, bz) {
  const pts = [];
  const edge = (xa, za, xb, zb) => {
    const len = Math.hypot(xb - xa, zb - za), n = Math.max(1, Math.round(len / 6));
    for (let i = 0; i < n; i++) { const t = i / n; pts.push([lerp(xa, xb, t), lerp(za, zb, t)]); }
  };
  edge(ax, az, bx, az); edge(bx, az, bx, bz); edge(bx, bz, ax, bz); edge(ax, bz, ax, az);
  const fp = pts.map(([x, z]) => { const y = world.height(x, z); return [[x, y, z], [x, y + 1.2, z]]; });
  for (let i = 0; i < fp.length; i++) {
    const [p0, p1] = fp[i], [q0, q1] = fp[(i + 1) % fp.length];
    b.line(p0, p1, C.fence);
    b.line(p1, q1, C.fence);
    b.line([p0[0], p0[1] + 0.6, p0[2]], [q0[0], q0[1] + 0.6, q0[2]], C.fence);
  }
}

// A field next to a farm. Rules: up on the hills it's sheep; in the
// lowlands cows, sheep or a crop (wheat or something green), by a hash of
// the block. Pastures get a water trough; the animals come from animals.js.
function field(world, b, out, ax, az, bx, bz, ibx, ibz, bio) {
  if (bx - ax < 12 || bz - az < 12) return;
  const r = rand2(ibx, ibz, world.seed, 91);
  const kind = bio.mountain > 0.35 ? 'sheep' : r < 0.42 ? 'cow' : r < 0.62 ? 'sheep' : 'crop';
  fenceRect(world, b, ax, az, bx, bz);
  if (kind === 'crop') {
    const col = r < 0.82 ? C.wheat : C.tree;
    const alongX = rand2(ibx, ibz, world.seed, 92) < 0.5;
    const [p0, p1, q0, q1] = alongX ? [az + 2, bz - 2, ax + 2, bx - 2] : [ax + 2, bx - 2, az + 2, bz - 2];
    for (let p = p0; p <= p1; p += 2.5) {
      let prev = null;
      for (let k = 0; k <= 5; k++) {
        const q = lerp(q0, q1, k / 5), x = alongX ? q : p, z = alongX ? p : q;
        const pt = [x, world.height(x, z) + 0.5, z];
        if (prev) b.line(prev, pt, col);
        prev = pt;
      }
    }
    return;
  }
  // the trough by the fence
  const tx = ax + 3, tz = (az + bz) / 2, ty = world.height(tx, tz);
  b.box(tx - 0.5, ty - 0.2, tz - 1.5, tx + 0.5, ty + 0.7, tz + 1.5, C.silo);
  out.colliders.push({ x0: tx - 0.5, z0: tz - 1.5, x1: tx + 0.5, z1: tz + 1.5, top: ty + 0.7 });
  const area = (bx - ax) * (bz - az);
  const n = Math.max(2, Math.round(area / (kind === 'cow' ? 380 : 170) * (0.7 + rand2(ibx, ibz, world.seed, 93) * 0.6)));
  out.animals.push({ id: `f${ibx},${ibz}`, kind, x0: ax, z0: az, x1: bx, z1: bz, n });
}

function farm(world, b, out, ax, az, bx, bz, rng, ibx, ibz) {
  // farmhouse
  const hx = ax + 4, hz = az + 4;
  const gh = groundRange(world, hx, hz, hx + 9, hz + 8);
  b.box(hx, gh.lo, hz, hx + 9, gh.hi + 5, hz + 8, PAL.house[0]);
  b.gable(hx, gh.hi + 5, hz, hx + 9, hz + 8, 3, PAL.house[0]);
  out.colliders.push({ x0: hx, z0: hz, x1: hx + 9, z1: hz + 8, top: gh.hi + 8 });
  // barn
  const rx = bx - 18, rz = bz - 14;
  const gb = groundRange(world, rx, rz, rx + 14, rz + 10);
  b.box(rx, gb.lo, rz, rx + 14, gb.hi + 6, rz + 10, C.barn);
  b.gable(rx, gb.hi + 6, rz, rx + 14, rz + 10, 4.5, C.barn);
  b.line([rx + 5, gb.hi, rz], [rx + 9, gb.hi + 4, rz], C.barn);
  b.line([rx + 9, gb.hi, rz], [rx + 5, gb.hi + 4, rz], C.barn);
  out.colliders.push({ x0: rx, z0: rz, x1: rx + 14, z1: rz + 10, top: gb.hi + 10 });
  // silo
  const sx = rx - 4, sz = rz + 5, sy = world.height(sx, sz) - 0.5;
  const pts = (y) => Array.from({ length: 8 }, (_, i) => [sx + Math.cos(i / 8 * Math.PI * 2) * 2, y, sz + Math.sin(i / 8 * Math.PI * 2) * 2]);
  const lo = pts(sy), hi = pts(sy + 12);
  b.ring(lo, C.silo); b.ring(hi, C.silo);
  for (let i = 0; i < 8; i++) { b.line(lo[i], hi[i], C.silo); b.quad(lo[i], lo[(i + 1) % 8], hi[(i + 1) % 8], hi[i]); }
  b.cone(sx, sy + 12, sz, 2, 2.5, 8, C.silo);
  out.colliders.push({ x0: sx - 2, z0: sz - 2, x1: sx + 2, z1: sz + 2, top: sy + 14 });
  // fence round the whole plot, posts every ~6m following terrain
  fenceRect(world, b, ax, az, bx, bz);
  // the pig pen in the corner by the house, with a tin shelter - if the
  // silo leaves room for it
  if (sx - 2 > ax + 12 && bz - az > 26) {
    const px0 = ax + 3, px1 = ax + 11, pz0 = bz - 10, pz1 = bz - 3;
    fenceRect(world, b, px0, pz0, px1, pz1);
    const y = world.height(px0 + 1.5, pz1 - 1.5);
    b.box(px0 + 0.3, y - 0.2, pz1 - 2.6, px0 + 2.8, y + 1.3, pz1 - 0.3, C.silo);
    out.colliders.push({ x0: px0 + 0.3, z0: pz1 - 2.6, x1: px0 + 2.8, z1: pz1 - 0.3, top: y + 1.3 });
    out.animals.push({ id: `p${ibx},${ibz}`, kind: 'pig', x0: px0 + 2.8, z0: pz0, x1: px1, z1: pz1, n: 2 + Math.floor(rng() * 3) });
  }
  // the chicken run on the other side of the yard, the coop in its corner
  if (bx - 14 > ax + 15) {
    const cx0 = bx - 14, cx1 = bx - 3, cz0 = az + 3, cz1 = az + 12;
    fenceRect(world, b, cx0, cz0, cx1, cz1);
    const y = world.height(cx1 - 2, cz0 + 2);
    b.box(cx1 - 3.5, y - 0.2, cz0 + 0.3, cx1 - 0.3, y + 1.4, cz0 + 2.6, C.barn);
    b.gable(cx1 - 3.5, y + 1.4, cz0 + 0.3, cx1 - 0.3, cz0 + 2.6, 0.8, C.barn);
    b.line([cx1 - 2.5, y + 0.6, cz0 + 2.6], [cx1 - 2.5, y, cz0 + 4], C.barn);       // the ramp
    out.colliders.push({ x0: cx1 - 3.5, z0: cz0 + 0.3, x1: cx1 - 0.3, z1: cz0 + 2.6, top: y + 2.2 });
    out.animals.push({ id: `h${ibx},${ibz}`, kind: 'chicken', x0: cx0, z0: cz0 + 2.6, x1: cx1, z1: cz1, n: 5 + Math.floor(rng() * 5) });
  }
}

function mast(world, b, out, x, z, rng) {
  const y = world.height(x, z) - 0.5;
  const h = 40 + rng() * 40, w0 = 2.5, w1 = 0.4;
  const corner = (t, sx, sz) => { const w = lerp(w0, w1, t); return [x + sx * w, y + h * t, z + sz * w]; };
  const cs = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const steps = Math.round(h / 5);
  for (let s = 0; s < steps; s++) {
    const t0 = s / steps, t1 = (s + 1) / steps;
    for (let i = 0; i < 4; i++) {
      const [ax, az] = cs[i], [bx, bz] = cs[(i + 1) % 4];
      b.line(corner(t0, ax, az), corner(t1, ax, az), C.mast);
      b.line(corner(t0, ax, az), corner(t1, bx, bz), C.mast);       // diagonal bracing
      b.line(corner(t1, ax, az), corner(t1, bx, bz), C.mast);
    }
  }
  b.line([x, y + h, z], [x, y + h + 6, z], C.red);
  out.colliders.push({ x0: x - w0, z0: z - w0, x1: x + w0, z1: z + w0, top: y + h });
}

function petrolStation(world, b, out, ax, az, bx, bz, rng, pickupId) {
  const cx = (ax + bx) / 2, cz = (az + bz) / 2;
  const y = world.height(cx, cz);
  // canopy on 4 pillars
  const cw = 8, cd = 5, ch = 5;
  b.box(cx - cw, y + ch, cz - cd, cx + cw, y + ch + 0.8, cz + cd, C.canopy);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const px = cx + sx * (cw - 1), pz = cz + sz * (cd - 1);
    b.line([px, world.height(px, pz), pz], [px, y + ch, pz], C.canopy);
  }
  // pumps
  for (const px of [cx - 4, cx + 4]) {
    const g = world.height(px, cz);
    b.box(px - 0.4, g - 0.3, cz - 0.7, px + 0.4, g + 1.7, cz + 0.7, C.pump);
  }
  // kiosk behind the canopy
  const kz0 = Math.min(bz - 7, cz + cd + 3), kz1 = kz0 + 6;
  const gk = groundRange(world, cx - 5, kz0, cx + 5, kz1);
  b.box(cx - 5, gk.lo, kz0, cx + 5, gk.hi + 3.6, kz1, C.kiosk);
  b.rect(cx - 5, gk.hi + 2.6, kz0, cx + 5, kz1, C.canopy);
  out.colliders.push({ x0: cx - 5, z0: kz0, x1: cx + 5, z1: kz1, top: gk.hi + 3.6 });
  // tall price sign
  const sx = ax + 2, sz = az + 2, sy = world.height(sx, sz);
  b.line([sx, sy, sz], [sx, sy + 9, sz], C.kiosk);
  b.box(sx - 1.5, sy + 9, sz - 0.2, sx + 1.5, sy + 12, sz + 0.2, C.canopy);
  out.stations.push({ x: cx, z: cz, r: 10 });
  out.pickups.push({ id: pickupId(99), x: cx, z: cz + cd + 1.5, type: 'ammo' });
  // Rule: at half the stations someone was filling up when it all started,
  // and left their vehicle at the pump. In the desert it's a dune buggy.
  const r = rand2(Math.round(cx), Math.round(cz), world.seed, 51);
  const id = `v${Math.round(cx * 10)},${Math.round(cz * 10)}p`;
  if (r < 0.5 && !TAKEN.has(id)) {
    const desert = world.biome(cx, cz).desert > 0.5;
    const [type, col] = desert ? ['buggy', null] : parkedCivilian(r * 2, cx, cz);
    const px = r < 0.25 ? cx - 4 : cx + 4;
    bakeVehicle(b, out, world, makeVehicle(id, type, px, cz + 2.5, Math.PI / 2, col));
  }
}

// =========================================================================
// Streaming manager
// =========================================================================
export class ChunkManager {
  constructor(world, scene, radius) {
    this.world = world;
    this.scene = scene;
    this.radius = radius;
    this.chunks = new Map();
    this.faceMat = createGroundMaterial();
    this.decalMat = createGroundMaterial({ decal: true, shareUniforms: this.faceMat.uniforms });
    this.lineMat = new THREE.LineBasicMaterial({ vertexColors: true });
    // the close-up detail layer: its own materials, fading in with distance
    this.detailFaceMat = createGroundMaterial({ fade: true, shareUniforms: this.faceMat.uniforms });
    this.detailLineMat = createDetailLineMaterial(this.faceMat.uniforms);
    this.setDetail('medium');
    this.onLoad = null;    // callback(chunkData)
    this.onUnload = null;
    this.extra = [];       // colliders that aren't part of any chunk (vehicles you left: Fleet)
  }

  // Build one chunk again (after a parked vehicle was taken from it)
  rebuildAt(x, z) {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), k = this.key(cx, cz);
    const ch = this.chunks.get(k);
    if (!ch) return;
    const had = !!ch.detailObjs;
    this.unload(k, ch);
    this.load(cx, cz);
    // TRAP: rebuild its detail at once, or it vanishes for a frame (a pop)
    if (had) this.addDetail(this.chunks.get(k));
  }

  key(cx, cz) { return cx + ',' + cz; }

  // Detail distances per quality (metres from the camera): fully drawn
  // inside `near`, gone beyond `far`, built for chunks within `build` of
  // you - well before they start to fade in, so there's always time
  setDetail(level) {
    const D = { off: null, low: null, medium: { near: 110, far: 170, build: 240 }, high: { near: 150, far: 230, build: 310 } }[level] ?? null;
    this.detail = D;
    if (D) { this.faceMat.uniforms.fadeNear.value = D.near; this.faceMat.uniforms.fadeFar.value = D.far; }
    else for (const ch of this.chunks.values()) this.dropDetail(ch);
  }

  // Build detail for chunks coming near (nearest first, within a time
  // budget - but always the nearest one if it's about to fade in), and
  // free it for chunks left well behind
  updateDetail(px, pz, budgetMs = 3) {
    if (!this.detail) return;
    const { build, far } = this.detail, want = [];
    for (const ch of this.chunks.values()) {
      if (!ch.detail || !ch.detail.length) continue;
      // distance to the nearest point of the chunk
      const x0 = ch.cx * CHUNK, z0 = ch.cz * CHUNK;
      const dx = Math.max(x0 - px, 0, px - x0 - CHUNK), dz = Math.max(z0 - pz, 0, pz - z0 - CHUNK), d = Math.hypot(dx, dz);
      if (d < build && !ch.detailObjs) want.push([d, ch]);
      else if (d > build + 80 && ch.detailObjs) this.dropDetail(ch);
    }
    want.sort((a, b) => a[0] - b[0]);
    const t0 = performance.now();
    for (const [d, ch] of want) {
      if (performance.now() - t0 > budgetMs && d > far - 20) break;
      this.addDetail(ch);
    }
  }

  addDetail(ch) {
    const b = new GeoBuilder(ch.cx * CHUNK, 0, ch.cz * CHUNK);
    buildDetail(b, ch.detail);
    const geo = b.build();
    ch.detailObjs = [];
    if (geo.faces) ch.detailObjs.push(new THREE.Mesh(geo.faces, this.detailFaceMat));
    if (geo.lines) ch.detailObjs.push(new THREE.LineSegments(geo.lines, this.detailLineMat));
    for (const o of ch.detailObjs) ch.group.add(o);
  }

  dropDetail(ch) {
    if (!ch.detailObjs) return;
    for (const o of ch.detailObjs) { ch.group.remove(o); o.geometry.dispose(); }
    ch.detailObjs = null;
  }

  // Load missing chunks nearest-first within a time budget; unload far ones.
  update(px, pz, budgetMs = 6) {
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    const R = this.radius;
    const missing = [];
    for (let dz = -R; dz <= R; dz++) {
      for (let dx = -R; dx <= R; dx++) {
        if (dx * dx + dz * dz > (R + 0.5) * (R + 0.5)) continue;
        const cx = pcx + dx, cz = pcz + dz;
        if (!this.chunks.has(this.key(cx, cz))) missing.push([dx * dx + dz * dz, cx, cz]);
      }
    }
    missing.sort((a, b) => a[0] - b[0]);
    const t0 = performance.now();
    let built = 0;
    for (const [, cx, cz] of missing) {
      if (built > 0 && performance.now() - t0 > budgetMs) break;
      this.load(cx, cz);
      built++;
    }
    // unload with hysteresis
    const U = (R + 1.5) * (R + 1.5);
    for (const [k, ch] of this.chunks) {
      const dx = ch.cx - pcx, dz = ch.cz - pcz;
      if (dx * dx + dz * dz > U) this.unload(k, ch);
    }
    return missing.length - built;
  }

  load(cx, cz) {
    const data = buildChunk(this.world, cx, cz);
    const group = new THREE.Group();
    group.position.set(cx * CHUNK, 0, cz * CHUNK);
    if (data.geo.faces) group.add(new THREE.Mesh(data.geo.faces, this.faceMat));
    if (data.geo.decals) group.add(new THREE.Mesh(data.geo.decals, this.decalMat));
    if (data.geo.lines) group.add(new THREE.LineSegments(data.geo.lines, this.lineMat));
    this.scene.add(group);
    const ch = { cx, cz, group, ...data };
    this.chunks.set(this.key(cx, cz), ch);
    if (this.onLoad) this.onLoad(ch);
  }

  unload(k, ch) {
    this.scene.remove(ch.group);
    for (const o of ch.group.children) o.geometry.dispose();
    this.chunks.delete(k);
    if (this.onUnload) this.onUnload(ch);
  }

  // Colliders overlapping a circle
  collidersNear(x, z, r, out = []) {
    out.length = 0;
    // big site colliders live in every chunk they overlap: return each once
    const stamp = this._stamp = (this._stamp || 0) + 1;
    // road wrecks can poke a few metres outside the chunk that owns them
    const m = r + 8;
    const c0x = Math.floor((x - m) / CHUNK), c1x = Math.floor((x + m) / CHUNK);
    const c0z = Math.floor((z - m) / CHUNK), c1z = Math.floor((z + m) / CHUNK);
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const ch = this.chunks.get(this.key(cx, cz));
        if (!ch) continue;
        for (const c of ch.colliders) {
          if (c.x1 < x - r || c.x0 > x + r || c.z1 < z - r || c.z0 > z + r) continue;
          if (c._seen === stamp) continue;
          c._seen = stamp;
          out.push(c);
        }
      }
    }
    for (const c of this.extra) {
      if (c.x1 < x - r || c.x0 > x + r || c.z1 < z - r || c.z0 > z + r) continue;
      out.push(c);
    }
    return out;
  }

  // How far along a ray (o + d*t, d normalised) until it hits a wall?
  // Returns t of the first collider it enters, or `range` if nothing's in the
  // way. Used so shots stop at buildings.
  // The test is the classic slab method on each box: work out where the ray
  // enters and leaves the box's x range and z range; it's inside the box
  // where those two overlap. Then check the height there is below the top
  // (and above the bottom, for bridge railings): a shot over a wall misses it.
  rayBlock(o, d, range) {
    let best = range;
    const x1 = o.x + d.x * range, z1 = o.z + d.z * range;
    const c0x = Math.floor(Math.min(o.x, x1) / CHUNK), c1x = Math.floor(Math.max(o.x, x1) / CHUNK);
    const c0z = Math.floor(Math.min(o.z, z1) / CHUNK), c1z = Math.floor(Math.max(o.z, z1) / CHUNK);
    const ix = 1 / (d.x || 1e-9), iz = 1 / (d.z || 1e-9);
    const lists = [this.extra];
    for (let cx = c0x; cx <= c1x; cx++) {
      for (let cz = c0z; cz <= c1z; cz++) {
        const ch = this.chunks.get(this.key(cx, cz));
        if (ch) lists.push(ch.colliders);
      }
    }
    for (const list of lists) {
      for (const c of list) {
        let ta = (c.x0 - o.x) * ix, tb = (c.x1 - o.x) * ix;
        if (ta > tb) { const t = ta; ta = tb; tb = t; }
        let tc = (c.z0 - o.z) * iz, td = (c.z1 - o.z) * iz;
        if (tc > td) { const t = tc; tc = td; td = t; }
        if (Math.max(ta, tc) < 0 && Math.min(tb, td) > 0) continue;   // starts inside this box: ignore it
        const tin = Math.max(ta, tc, 0), tout = Math.min(tb, td);
        if (tin > tout || tin >= best) continue;
        // height where the ray is inside the box: entering and leaving
        const yin = o.y + d.y * tin, yout = o.y + d.y * tout;
        if (Math.min(yin, yout) > c.top) continue;                       // over it
        if (c.bottom !== undefined && Math.max(yin, yout) < c.bottom) continue;   // under it
        best = tin;
      }
    }
    return best;
  }

  // The highest roof under (x, z) that you could be standing on at height y:
  // the top of any box wider than `min` both ways (roofs - not lamp posts,
  // tree trunks or bridge railings), no higher than a step above y. Boxes
  // marked `floor` always count, however narrow (a station's steps).
  // -Infinity if there's none: the ground is then just world.height().
  floorAt(x, z, y, min = 3) {
    let best = -Infinity;
    for (const c of this.collidersNear(x, z, 0.01, this._floor || (this._floor = []))) {
      if (!c.floor && (c.bottom !== undefined || c.x1 - c.x0 < min || c.z1 - c.z0 < min)) continue;
      if (x < c.x0 || x > c.x1 || z < c.z0 || z > c.z1 || c.top > y + 0.6) continue;
      if (c.top > best) best = c.top;
    }
    return best;
  }

  // Is a point inside any building? (zombies, grenades, shells.) For zombies
  // (`forZombies`) a compound's whole area counts too: they can't get in,
  // not even through the open gate.
  blocked(x, z, forZombies = false) {
    const ch = this.chunks.get(this.key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
    if (!ch) return false;
    for (const c of ch.colliders) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return true;
    for (const c of this.extra) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return true;
    if (forZombies) for (const c of ch.compounds) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return true;
    // Rule: zombies keep off golf courses (the groundskeepers see to that), so a round is peaceful
    if (forZombies) { const s = this.world.siteAt(x, z); if (s && s.type === 'golf' && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) return true; }
    return false;
  }

  stationNear(x, z) {
    const ch = this.chunks.get(this.key(Math.floor(x / CHUNK), Math.floor(z / CHUNK)));
    if (!ch) return null;
    for (const s of ch.stations) if (Math.hypot(s.x - x, s.z - z) < s.r) return s;
    return null;
  }

  setRadius(r) { this.radius = r; }
}

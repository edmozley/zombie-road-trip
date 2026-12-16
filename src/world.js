// The "rules of the world": terrain height, biomes, settlements and urban density.
// Pure functions of (seed, x, z) - no rendering code in here.

import { createNoise2D, fbm, rand2, clamp, lerp, smoothstep, mulberry32, hash32 } from './noise.js';

export const CHUNK = 100;      // metres per chunk side
export const BLOCK = 50;       // city street grid spacing
export const HIGHWAY = 800;    // highway grid spacing (multiple of CHUNK and BLOCK)

export const HIGHWAY_HALF = 6;   // half width of highway tarmac
export const STREET_HALF = 4;    // half width of town street tarmac
export const PAVEMENT = 3;       // pavement width
export const RIVER_FREQ = 0.00045;   // rivers ~1-2km apart
export const RIVER_BANK = 10;        // bank slope width

// Density thresholds that decide what kind of place you're in
export const ZONE = {
  SUBURB: 0.12,    // streets + pavements start here
  TOWN: 0.25,      // shops, terraces
  CITY: 0.45,      // offices, apartment blocks
  DOWNTOWN: 0.7,   // skyscrapers
};

const COMPOUND_NAMES = ['Haven', 'Refuge', 'Sanctuary', 'Keep', 'Stockade', 'Hold'];
const PREFIX = ['Ash', 'Black', 'Brad', 'Cold', 'Crow', 'Dun', 'East', 'Fen', 'Grey', 'Hal', 'Kings', 'Lang',
  'Marsh', 'Mill', 'North', 'Oak', 'Red', 'Rook', 'Stan', 'Thorn', 'West', 'Wych', 'Hollow', 'Ravens',
  'Bleak', 'Gallow', 'Wither', 'Dread', 'Mourn', 'Ember'];
const SUFFIX = ['ford', 'ham', 'ton', 'bury', 'field', 'wick', 'by', 'stead', 'worth', 'mouth', 'bridge',
  'well', 'gate', 'dale', 'moor', 'port', 'chester', 'ley'];

export class World {
  constructor(seed = 1337) {
    this.seed = seed;
    this.nHeight = createNoise2D(seed + 1);
    this.nDetail = createNoise2D(seed + 2);
    this.nTemp = createNoise2D(seed + 3);
    this.nMount = createNoise2D(seed + 4);
    this.nForest = createNoise2D(seed + 5);
    this.nEdge = createNoise2D(seed + 6);
    this.nPlateau = createNoise2D(seed + 7);
    this.nRiver = createNoise2D(seed + 8);
    this.nRiverMask = createNoise2D(seed + 9);
    this.nRiverWidth = createNoise2D(seed + 10);
    this.settlements = new Map();
    this.places = new Map();     // compounds and depots, per block (placeForBlock)
    this.sites = new Map();
  }

  // ---- Industrial sites -----------------------------------------------------
  // Each 800m highway cell can hold one site. The rules:
  //  - the site (plus a 40m buffer) must be clear of every town
  //  - flat ground (except wind farms, which like hills), and no river inside
  //  - AIRPORTS serve towns: only in a cell touching a town or city
  //  - SPACEPORTS are remote: no settlement at any corner of the cell
  //  - POWER STATIONS want a river behind them for cooling water; without
  //    one they're built as gas plants (no cooling towers)
  //  - SOLAR farms in the desert, WIND farms on the hills
  //  - every site has an access road from the nearest highway to its gate,
  //    laid on the 50m street grid so it meets the highway at a junction
  siteForCell(i, j) {
    const key = i + ',' + j;
    let s = this.sites.get(key);
    if (s !== undefined) return s;
    this.sites.set(key, null);            // guard: planning must never recurse
    s = this.planSite(i, j);
    this.sites.set(key, s);
    return s;
  }

  siteAt(x, z) { return this.siteForCell(Math.floor(x / HIGHWAY), Math.floor(z / HIGHWAY)); }

  planSite(i, j) {
    const rnd = mulberry32(hash32(i, j, this.seed * 17 + 3));
    if (rnd() > 0.45) return null;
    const H = HIGHWAY, cx0 = i * H, cz0 = j * H;
    const corners = [this.settlementAt(i, j), this.settlementAt(i + 1, j), this.settlementAt(i, j + 1), this.settlementAt(i + 1, j + 1)];
    // airports sit a few km outside the town they serve: any town or city
    // within one cell in any direction counts
    let nearTown = false;
    for (let a = i - 1; a <= i + 2; a++) for (let c = j - 1; c <= j + 2; c++) {
      const st = this.settlementAt(a, c);
      if (st && st.kind !== 'village') nearTown = true;
    }
    const remote = corners.every((s) => !s);
    const b = this.biome(cx0 + H / 2, cz0 + H / 2);

    const opts = [];
    if (b.desert > 0.45) {
      opts.push(['solar', 3], ['military', 2]);
      if (remote) opts.push(['spaceport', 4]);
      if (nearTown) opts.push(['airport', 2]);
    } else if (b.mountain > 0.35) {
      opts.push(['wind', 4], ['military', 2]);
    } else {
      opts.push(['military', 2], ['power', 3], ['wind', 1], ['solar', 1]);
      if (nearTown) opts.push(['airport', 4]);
      if (remote) opts.push(['spaceport', 2]);
    }
    let total = 0;
    for (const [, w] of opts) total += w;
    let roll = rnd() * total, type = opts[0][0];
    for (const [t, w] of opts) { if ((roll -= w) < 0) { type = t; break; } }

    // footprint: L along the gate side, D deep
    const DIMS = { airport: [580, 320], spaceport: [520, 500], military: [420, 360], power: [360, 320], solar: [380, 340], wind: [600, 600] };
    const [L, D] = DIMS[type];
    const flat = type !== 'wind';
    const sides = ['n', 'e', 's', 'w'];
    const start = Math.floor(rnd() * 4);
    let fallback = null;

    for (let attempt = 0; attempt < 16; attempt++) {
      const g = sides[(start + attempt) % 4];
      const slack = 660 - L, near = 70 + rnd() * Math.max(0, 660 - D - 40) * 0.25;
      let x0, z0, x1, z1;
      if (g === 'n' || g === 's') {
        x0 = cx0 + 70 + rnd() * slack; x1 = x0 + L;
        if (g === 'n') { z0 = cz0 + near; z1 = z0 + D; } else { z1 = cz0 + H - near; z0 = z1 - D; }
      } else {
        z0 = cz0 + 70 + rnd() * slack; z1 = z0 + L;
        if (g === 'w') { x0 = cx0 + near; x1 = x0 + D; } else { x1 = cx0 + H - near; x0 = x1 - D; }
      }
      const site = { i, j, type, g, x0, z0, x1, z1, L, D, flat, paved: flat && type !== 'solar' };
      if (!this.siteOk(site)) continue;

      // access road: perpendicular to the gate side, on a 50m grid line
      const vertical = g === 'n' || g === 's';
      const lo = vertical ? x0 : z0, hi = vertical ? x1 : z1;
      let c = Math.round((lo + hi) / 2 / BLOCK) * BLOCK;
      c = clamp(c, Math.ceil((lo + 40) / BLOCK) * BLOCK, Math.floor((hi - 40) / BLOCK) * BLOCK);
      let a, bnd, dir;
      if (g === 'n') { a = cz0; bnd = z0; dir = 1; } else if (g === 's') { a = z1; bnd = cz0 + H; dir = -1; }
      else if (g === 'w') { a = cx0; bnd = x0; dir = 1; } else { a = x1; bnd = cx0 + H; dir = -1; }
      site.access = { vertical, c, a: Math.min(a, bnd), b: Math.max(a, bnd), hw: dir > 0 ? a : bnd, dir };
      site.gateU = vertical ? c - x0 : c - z0;
      // the access road must not cross a river either
      let wetRoad = false;
      for (let v = site.access.a; v <= site.access.b; v += 20) {
        const r = this.river(vertical ? c : v, vertical ? v : c);
        if (r && r.dist < r.half + 10) { wetRoad = true; break; }
      }
      if (wetRoad) continue;

      if (type === 'power') {
        // is there a river just behind the back fence? (cooling water)
        site.thermal = this.riverBehind(site);
        if (!site.thermal && !fallback) { fallback = site; continue; }
      }
      return this.finishSite(site, rnd);
    }
    return fallback ? this.finishSite(fallback, rnd) : null;
  }

  // site + 40m buffer clear of towns, flat enough, and dry
  siteOk(s) {
    const pts = [];
    for (let a = 0; a <= 1.001; a += 0.25) for (let c = 0; c <= 1.001; c += 0.25) pts.push([lerp(s.x0 - 30, s.x1 + 30, a), lerp(s.z0 - 30, s.z1 + 30, c)]);
    let lo = Infinity, hi = -Infinity;
    for (const [x, z] of pts) {
      if (s.flat && this.density(x, z) > 0) return false;   // wind farms just skip turbines in town
      const r = this.river(x, z);
      if (r && r.dist < r.half + 25) return false;
      const h = this.baseHeight(x, z);
      lo = Math.min(lo, h); hi = Math.max(hi, h);
    }
    if (s.flat && hi - lo > 24) return false;
    s.h0 = (lo + hi) / 2;
    return true;
  }

  // Map a site's local frame (u along the gate side, v inward from the gate)
  // to world x/z. Everything inside a site is laid out in this frame.
  siteToWorld(s, u, v) {
    if (s.g === 'n') return [s.x0 + u, s.z0 + v];
    if (s.g === 's') return [s.x0 + u, s.z1 - v];
    if (s.g === 'w') return [s.x0 + v, s.z0 + u];
    return [s.x1 - v, s.z0 + u];
  }

  riverBehind(s) {
    for (let t = 0.1; t <= 0.9; t += 0.2) {
      for (let back = 40; back <= 260; back += 40) {
        const [x, z] = this.siteToWorld(s, s.L * t, s.D + back);
        const r = this.river(x, z);
        if (r && r.dist < r.half + 5) return true;
      }
    }
    return false;
  }

  finishSite(s, rnd) {
    const P = PREFIX[Math.floor(rnd() * PREFIX.length)], S2 = SUFFIX[Math.floor(rnd() * SUFFIX.length)];
    const town = P + S2;
    s.name = {
      airport: `${town} International Airport`, spaceport: `${P} Point Spaceport`,
      military: `Fort ${town}`, power: `${town} ${s.thermal ? 'Power Station' : 'Gas Plant'}`,
      solar: `${town} Solar Farm`, wind: `${town} Wind Farm`,
    }[s.type];
    s.cx = (s.x0 + s.x1) / 2; s.cz = (s.z0 + s.z1) / 2;
    s.items = null;   // detailed layout is built lazily by sites.js
    return s;
  }

  // Is (c, v) on a site access road? vertical: the road is the line x=c.
  accessAt(vertical, c, v, margin = 0) {
    const x = vertical ? c : v, z = vertical ? v : c;
    const i = Math.floor(x / HIGHWAY), j = Math.floor(z / HIGHWAY);
    // the road's highway end sits exactly on a cell border, so check the neighbour too
    for (const [ci, cj] of [[i, j], vertical ? [i, j - 1] : [i - 1, j]]) {
      const s = this.siteForCell(ci, cj);
      if (!s) continue;
      const a = s.access;
      if (a.vertical === vertical && a.c === c && v >= a.a - margin && v <= a.b + margin) return s;
    }
    return null;
  }

  // Distance outside a site's rectangle (0 inside)
  siteOutside(s, x, z) {
    const dx = Math.max(s.x0 - x, 0, x - s.x1), dz = Math.max(s.z0 - z, 0, z - s.z1);
    return Math.hypot(dx, dz);
  }

  // ---- Rivers -------------------------------------------------------------
  // A river runs along the zero line of a slow noise field: n(x,z) = 0.
  // Distance to the river ~ |n| / |grad n| (a first-order distance estimate).
  // A second noise "mask" lets rivers rise from a source and fade away, and a
  // third varies the width.
  riverRaw(x, z) {
    const f = RIVER_FREQ;
    const n = this.nRiver(x * f, z * f);
    if (Math.abs(n) > 0.07) return null;            // quick reject: far from any river
    const e = 2;
    const gx = (this.nRiver((x + e) * f, z * f) - n) / e;
    const gz = (this.nRiver(x * f, (z + e) * f) - n) / e;
    const dist = Math.abs(n) / Math.max(Math.hypot(gx, gz), 1e-7);
    const mask = smoothstep(-0.1, 0.2, this.nRiverMask(x * 0.00025, z * 0.00025));
    return { dist, mask };
  }

  // Full river info at a point, or null: { dist, half, W } where
  // half = half-width of the water and W = water surface height.
  river(x, z) {
    const raw = this.riverRaw(x, z);
    if (!raw || raw.mask <= 0) return null;
    // Rule: rivers dwindle away entering a town centre
    const d = this.density(x, z);
    const town = 1 - smoothstep(0.15, 0.3, d);
    const half = (6 + 7 * (this.nRiverWidth(x * 0.002, z * 0.002) * 0.5 + 0.5)) * raw.mask * town;
    if (half < 2 || raw.dist > half + RIVER_BANK + 25) return null;
    // Water level follows a smoothed version of the land, 3m below it
    const b = this.biome(x, z);
    let smooth = this.nHeight(x * 0.0022, z * 0.0022) * 0.533 * (14 + 70 * b.mountain);
    if (d > 0.01) smooth = lerp(smooth, this.nPlateau(x * 0.0008, z * 0.0008) * 12, smoothstep(0.01, 0.16, d));
    return { dist: raw.dist, half, W: smooth - 3 };
  }

  // Is this point in (or within `margin` m of) a river?
  wet(x, z, margin = 0) {
    const r = this.river(x, z);
    return !!r && r.dist < r.half + margin;
  }

  // ---- Settlements ------------------------------------------------------
  // Settlements sit on highway intersections so the road network always
  // connects them. Each intersection rolls for: nothing / village / town / city.
  settlementAt(i, j) {
    const key = i + ',' + j;
    let s = this.settlements.get(key);
    if (s !== undefined) return s;
    const r = rand2(i, j, this.seed, 11);
    const r2 = rand2(i, j, this.seed, 12);
    s = null;
    // Always put a town at the spawn intersection so the start is lively.
    const forced = i === 0 && j === 0;
    // Rule: nobody founds a town in the middle of a river
    const rv = this.riverRaw(i * HIGHWAY, j * HIGHWAY);
    const flooded = rv && rv.mask > 0.2 && rv.dist < 200;
    if (forced || (r < 0.55 && !flooded)) {
      let kind, peak, radius;
      if (forced || r < 0.1) { kind = 'city'; peak = 0.95 + r2 * 0.1; radius = 420 + r2 * 160; }
      else if (r < 0.3) { kind = 'town'; peak = 0.45 + r2 * 0.2; radius = 240 + r2 * 120; }
      else { kind = 'village'; peak = 0.26 + r2 * 0.1; radius = 130 + r2 * 60; }
      const name = PREFIX[Math.floor(rand2(i, j, this.seed, 13) * PREFIX.length)] +
        SUFFIX[Math.floor(rand2(i, j, this.seed, 14) * SUFFIX.length)];
      s = { i, j, x: i * HIGHWAY, z: j * HIGHWAY, kind, peak, radius, name };
    }
    this.settlements.set(key, s);
    return s;
  }

  // Urban density 0..1 at a point.
  //   d = peak * (1 - dist / radius')^1.3      (radius' wobbled by noise so edges aren't circles)
  // Zones are then just thresholds on d (see ZONE).
  densityInfo(x, z) {
    const i0 = Math.floor(x / HIGHWAY), j0 = Math.floor(z / HIGHWAY);
    let best = 0, bestS = null;
    const wobble = 1 + 0.28 * this.nEdge(x * 0.004, z * 0.004);
    for (let di = 0; di <= 1; di++) {
      for (let dj = 0; dj <= 1; dj++) {
        const s = this.settlementAt(i0 + di, j0 + dj);
        if (!s) continue;
        const dx = x - s.x, dz = z - s.z;
        const t = Math.sqrt(dx * dx + dz * dz) / (s.radius * wobble);
        if (t >= 1) continue;
        const d = s.peak * Math.pow(1 - t, 1.3);
        if (d > best) { best = d; bestS = s; }
      }
    }
    return { d: best, s: bestS };
  }

  density(x, z) { return this.densityInfo(x, z).d; }

  // ---- Biomes -------------------------------------------------------------
  // desert: 0..1, mountain: 0..1 (both smooth so biomes blend)
  biome(x, z) {
    const t = this.nTemp(x * 0.00045, z * 0.00045);
    const m = this.nMount(x * 0.0006, z * 0.0006);
    return {
      desert: smoothstep(0.15, 0.45, t),
      mountain: smoothstep(0.2, 0.6, m) * (1 - smoothstep(0.15, 0.45, t) * 0.7),
    };
  }

  // Natural terrain before roads are cut into it
  baseHeight(x, z) {
    const b = this.biome(x, z);
    let h = fbm(this.nHeight, x * 0.0022, z * 0.0022, 4) * (14 + 70 * b.mountain);
    h += this.nDetail(x * 0.02, z * 0.02) * (0.9 - 0.5 * b.desert);
    // desert dunes: long smooth ridges
    if (b.desert > 0) h += b.desert * 3 * Math.abs(this.nDetail(x * 0.006 + 50, z * 0.012));
    // Cities are built on flattened ground
    const d = this.density(x, z);
    if (d > 0.01) {
      const plateau = this.nPlateau(x * 0.0008, z * 0.0008) * 12;
      h = lerp(h, plateau, smoothstep(0.01, 0.16, d));
    }
    return h;
  }

  // Land with highways graded flat across their width
  graded(x, z) {
    let h = this.baseHeight(x, z);
    const X0 = Math.round(x / HIGHWAY) * HIGHWAY;
    const dx = Math.abs(x - X0);
    if (dx < 32) h = lerp(h, this.baseHeight(X0, z), 1 - smoothstep(HIGHWAY_HALF + PAVEMENT, 32, dx));
    const Z0 = Math.round(z / HIGHWAY) * HIGHWAY;
    const dz = Math.abs(z - Z0);
    if (dz < 32) h = lerp(h, this.baseHeight(x, Z0), 1 - smoothstep(HIGHWAY_HALF + PAVEMENT, 32, dz));

    // industrial sites: levelled platform + a graded access road
    const s = this.siteAt(x, z);
    if (s) {
      if (s.flat) {
        const out = this.siteOutside(s, x, z);
        if (out < 45) h = lerp(h, s.h0, 1 - smoothstep(0, 45, out));
      }
      const a = s.access;
      const across = Math.abs((a.vertical ? x : z) - a.c), along = a.vertical ? z : x;
      if (across < 16 && along >= a.a - 2 && along <= a.b + 2) {
        h = lerp(h, this.accessHeight(s, along), 1 - smoothstep(STREET_HALF + 1, 16, across));
      }
    }
    return h;
  }

  // Access road centre-line height: follows the land, easing into the site's
  // platform over the last 60m before the gate
  accessHeight(s, along) {
    const a = s.access;
    const raw = this.baseHeight(a.vertical ? a.c : along, a.vertical ? along : a.c);
    if (!s.flat) return raw;
    const toGate = a.dir > 0 ? a.b - along : along - a.a;
    return lerp(raw, s.h0, 1 - smoothstep(0, 60, toGate));
  }

  // The terrain surface: graded land with river channels carved into it.
  //  - near a river the land is raised to at least 1m above the water (levees)
  //    so water can never spill out, blending back to normal further away
  //  - inside the channel it dips to a riverbed 0.6-1.4m below the water
  ground(x, z) {
    let h = this.graded(x, z);
    const r = this.river(x, z);
    if (!r) return h;
    const outer = r.half + RIVER_BANK;
    h += Math.max(0, r.W + 1 - h) * (1 - smoothstep(outer, outer + 25, r.dist));
    if (r.dist < outer) {
      const bed = r.W - 0.6 - 0.8 * Math.max(0, 1 - r.dist / r.half);
      h = lerp(bed, h, smoothstep(r.half * 0.6, outer, r.dist));
    }
    return h;
  }

  // Bridge deck height for a highway crossing a river (or -Infinity).
  // The deck sits 4.5m above the water over the channel and slopes down at
  // 12% beyond it until it meets the road: a classic humped bridge.
  deck(rx, rz) {
    const r = this.river(rx, rz);
    if (!r) return -Infinity;
    return r.W + 4.5 - Math.max(0, r.dist - r.half) * 0.12;
  }

  // The surface you drive / walk on: terrain, or a bridge deck where a
  // highway crosses water. Measured on the road's centre line so the deck
  // is flat across its width.
  height(x, z) {
    const g = this.ground(x, z);
    const BW = HIGHWAY_HALF + 1.2;
    const X0 = Math.round(x / HIGHWAY) * HIGHWAY, Z0 = Math.round(z / HIGHWAY) * HIGHWAY;
    let h = g;
    if (Math.abs(x - X0) < BW) h = Math.max(h, this.deck(X0, z));
    if (Math.abs(z - Z0) < BW) h = Math.max(h, this.deck(x, Z0));
    return h;
  }

  // Water surface height here if this point is in a river, else null
  waterAt(x, z) {
    const r = this.river(x, z);
    return r && r.dist < r.half + 2 ? r.W : null;
  }

  // Is there a town street on this grid line at this point?
  streetAt(x, z) { return this.density(x, z) >= ZONE.SUBURB; }

  // Forest coverage 0..1
  forest(x, z) {
    return smoothstep(0.05, 0.55, fbm(this.nForest, x * 0.003, z * 0.003, 2));
  }

  zoneName(d) {
    if (d >= ZONE.DOWNTOWN) return 'Downtown';
    if (d >= ZONE.CITY) return 'City';
    if (d >= ZONE.TOWN) return 'Town centre';
    if (d >= ZONE.SUBURB) return 'Suburbs';
    return null;
  }

  // ---- Compounds and food depots -----------------------------------------
  // Survivors wall themselves into a whole town block; their food comes from
  // depots on the edge of town. Pure rules (no chunk needed), so missions can
  // find places kilometres away. Rules:
  //  - compounds: town density up to the edge of downtown (towers leave no
  //    room for a yard), about one block in 60 (a little more in cities):
  //    a town gets one or two, a city a few
  //  - depots: the suburbs of any settlement (where lorries could reach a
  //    warehouse), about one block in 50
  //  - never a block on a highway (petrol stations and through traffic), never
  //    by the river, never inside an industrial site's grounds
  placeForBlock(bx, bz) {
    const key = bx + ',' + bz;
    let p = this.places.get(key);
    if (p !== undefined) return p;
    p = null;
    const X0 = bx * BLOCK, Z0 = bz * BLOCK, mx = X0 + BLOCK / 2, mz = Z0 + BLOCK / 2;
    const md = (a) => ((a % HIGHWAY) + HIGHWAY) % HIGHWAY;
    const onHighway = md(X0) === 0 || md(X0 + BLOCK) === 0 || md(Z0) === 0 || md(Z0 + BLOCK) === 0;
    const { d, s } = this.densityInfo(mx, mz);
    const r = rand2(bx, bz, this.seed, 71);
    let type = null;
    if (d >= ZONE.TOWN && d < ZONE.DOWNTOWN && r < (d >= ZONE.CITY ? 0.02 : 0.016)) type = 'compound';
    else if (d >= ZONE.SUBURB && d < ZONE.TOWN && r < 0.02) type = 'depot';
    if (type && s && !onHighway && !this.wet(mx, mz, 30)) {
      const site = this.siteForCell(Math.floor(X0 / HIGHWAY), Math.floor(Z0 / HIGHWAY));
      const inSite = site && site.type !== 'wind' && X0 + BLOCK > site.x0 - 15 && X0 < site.x1 + 15 && Z0 + BLOCK > site.z0 - 15 && Z0 < site.z1 + 15;
      if (!inSite) {
        const k = rand2(bx, bz, this.seed, 72);
        // named after their part of town, so two in one city don't clash (south is +z, east +x)
        const ang = Math.atan2(mx - s.x, mz - s.z), far = Math.hypot(mx - s.x, mz - s.z) > s.radius * 0.3;
        const part = !far ? 'Central' : ['South', 'East', 'North', 'West'][Math.round(((ang / (Math.PI / 2)) % 4 + 4) % 4) % 4];
        const name = type === 'compound' ? `${part} ${s.name} ${COMPOUND_NAMES[Math.floor(k * COMPOUND_NAMES.length)]}` : `${part} ${s.name} Food Depot`;
        p = { id: (type === 'compound' ? 'c' : 'd') + key, type, bx, bz, x: mx, z: mz, name, town: s.name };
      }
    }
    this.places.set(key, p);
    return p;
  }

  // every compound and depot within `range` of (x, z), nearest first
  placesNear(x, z, range) {
    const out = [];
    const i0 = Math.floor((x - range) / HIGHWAY), i1 = Math.ceil((x + range) / HIGHWAY);
    const j0 = Math.floor((z - range) / HIGHWAY), j1 = Math.ceil((z + range) / HIGHWAY);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const s = this.settlementAt(i, j);
      if (!s) continue;
      const R = s.radius * 1.3;
      for (let bx = Math.floor((s.x - R) / BLOCK); bx <= Math.floor((s.x + R) / BLOCK); bx++)
        for (let bz = Math.floor((s.z - R) / BLOCK); bz <= Math.floor((s.z + R) / BLOCK); bz++) {
          const p = this.placeForBlock(bx, bz);
          if (p && !out.includes(p) && Math.hypot(p.x - x, p.z - z) < range) out.push(p);
        }
    }
    return out.sort((a, b) => Math.hypot(a.x - x, a.z - z) - Math.hypot(b.x - x, b.z - z));
  }

  // Human readable description of a location for the HUD
  describe(x, z) {
    const { d, s } = this.densityInfo(x, z);
    const zone = this.zoneName(d);
    if (zone && s) return `${s.name} — ${zone}`;
    const site = this.siteAt(x, z);
    if (site && this.siteOutside(site, x, z) < 20) return site.name;
    const r = this.river(x, z);
    if (r && r.dist < r.half + 15) return 'The River';
    const b = this.biome(x, z);
    if (b.desert > 0.5) return 'The Wastes';
    if (b.mountain > 0.5) return 'The Highlands';
    if (this.forest(x, z) > 0.5) return 'The Woods';
    return 'Open road';
  }
}

export { clamp, lerp, smoothstep };

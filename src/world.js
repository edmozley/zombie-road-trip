// The "rules of the world": terrain height, biomes, settlements and urban density.
// Pure functions of (seed, x, z) - no rendering code in here.

import { createNoise2D, fbm, rand2, clamp, lerp, smoothstep, mulberry32, hash32 } from './noise.js';
import { golfGrade } from './golfcourse.js';
import { skiPadAt, SKI_EASE } from './skiplan.js';

export const CHUNK = 100;      // metres per chunk side
export const BLOCK = 50;       // city street grid spacing
export const HIGHWAY = 800;    // highway grid spacing (multiple of CHUNK and BLOCK)

export const HIGHWAY_HALF = 6;   // half width of highway tarmac
export const STREET_HALF = 4;
const RIVER_MIN = 2;               // a river narrower than this (half width, m) is gone (ground() fades its channel out before)
const SITE_EASE = 45;              // a flat site's platform eases into the land over this far (graded)    // half width of town street tarmac
export const PAVEMENT = 3;       // pavement width
export const RIVER_FREQ = 0.00045;   // rivers ~1-2km apart
export const RIVER_BANK = 10;        // bank slope width

// ---- Land and sea ----------------------------------------------------------
// The world is a set of continents - countries - in the sea. Rules:
//  - Continents sit on a hexagonal grid (every other row shifted half a
//    step, so all six neighbours are the same distance away - on a square
//    grid the diagonal ones are 41% further), 59 km apart, each about 42 km
//    across with a lumpy outline (bays, headlands) and coastline detail at
//    1 km and 250 m scales; smaller islands rise out of the open sea.
//  - So there's typically about 17 km of sea to the next country: about 10
//    minutes flat out in a speedboat (28-30 m/s).
//  - Home is placed so its south coast is ~3 km south of the start (2
//    minutes' drive), and home drives on the left; abroad they drive on the
//    right, with their own names.
//  - Mountain ranges run down each continent's spine, well inland: rolling
//    highlands, and on them a real range (RANGE) - ridged peaks up to about
//    1200 m, snow above the snowline, rock on the steep faces. No town is
//    founded up there, rivers rise in its foothills, and highways end at its
//    edge the way they end at the coast (roadEnds): you go round by the low
//    ground at its ends, or over it on foot, by helicopter - or on skis.
//  - The land is lifted LAND_LIFT so it sits above the sea; near the coast it
//    blends into a beach (bays, resort towns) or a cliff (high, rugged
//    ground), then shelves down into deep water.
export const SEA = 0;                 // sea level
export const LAND_LIFT = 18;
export const COUNTRY = { spacing: 59000, radius: 21000, jitter: 2000 };
// The mountain range down each continent's spine (metres; envelope 0..1)
export const RANGE = {
  width: 3600,          // envelope = exp(-(off/width)^2), off = distance from the spine's axis
  inland: [3000, 8000], // it rises from this far inland to its full height (3000: where the spine starts - no step)
  massif: 350,          // the whole range stands this high at its axis...
  peaks: 1500,          // ...with ridged peaks on top, up to this (about 1800 m in all)
  spacing: 3800,        // about this far between peaks
  decay: 0.36,          // each finer octave of the ridges this much smaller (slopes measured: half under 28 deg, 1 in 10 over 55, 1 in 100 over 68)
  town: 0.14,           // no town is founded where the envelope is above this
  road: 0.3,            // highways end where it's above this (roadEnds)
  river: [0.04, 0.12],  // rivers fade away between these (they rise in the foothills)
};
export const SNOW = [100, 125];   // the snowline: snow starts at this height (m), complete at this
const ROW = COUNTRY.spacing * Math.sqrt(3) / 2;     // hex grid: distance between rows
const COUNTRIES = ['Albion', 'Valdoria', 'Norland', 'Estria', 'Kalmar', 'Ostmark', 'Lusenia', 'Merovia', 'Trevania', 'Ardenne', 'Corvinia', 'Halvard'];
// town names abroad: other syllables, so you notice you've arrived somewhere else
const ABROAD = [
  [['Val', 'Mont', 'Bel', 'Lor', 'Sain', 'Ver', 'Cor', 'Mar', 'Rou', 'Fon'], ['ac', 'ville', 'mont', 'ay', 'ignac', 'onne', 'ery', 'esse']],
  [['Ber', 'Hol', 'Stein', 'Wald', 'Ros', 'Kron', 'Lin', 'Eis', 'Falk', 'Sch'], ['heim', 'burg', 'dorf', 'stadt', 'feld', 'berg', 'au', 'hausen']],
  [['Sant', 'Cas', 'Mon', 'Vil', 'Riv', 'Ter', 'Ser', 'Lun', 'Cal', 'Bor'], ['ona', 'ia', 'ello', 'ano', 'ara', 'ino', 'osa', 'enza']],
  [['Kar', 'Ost', 'Vas', 'Hel', 'Ny', 'Sko', 'Tor', 'Lund', 'Bjor', 'Sva'], ['vik', 'by', 'holm', 'strand', 'sund', 'fjord', 'dal', 'nes']],
];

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
// a billionaire's estate is "<Town> Hall", "<Town> Park"...
const ESTATE_NAMES = ['Hall', 'Park', 'Manor', 'Court', 'House', 'Towers', 'Abbey', 'Grange'];
// a government district's architecture, per country (see capitol.js);
// Gothic Revival is home's own, so abroad it's one of the others
const GOV_STYLES = ['neoclassical', 'brutalist', 'beaux', 'deco', 'modernist'];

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
    this.nCoast = createNoise2D(seed + 11);
    this.nCoast2 = createNoise2D(seed + 12);
    this.nCliff = createNoise2D(seed + 13);
    this.nIsle = createNoise2D(seed + 14);
    this.nRidge = createNoise2D(seed + 15);
    this.continents = new Map();
    this.settlements = new Map();
    this.places = new Map();     // compounds and depots, per block (placeForBlock)
    this.sites = new Map();
  }

  // ---- Land and sea ----------------------------------------------------------
  // The continent (country) for grid cell (I, J), cached
  continent(I, J) {
    const key = I + ',' + J;
    let c = this.continents.get(key);
    if (c) return c;
    const r = (salt) => rand2(I, J, this.seed, 200 + salt);
    const R = COUNTRY.radius * (0.92 + r(1) * 0.16);
    const ph = [r(2) * 6.28, r(3) * 6.28, r(4) * 6.28];
    const home = I === 0 && J === 0;
    const [gx, gz] = this.gridPoint(I, J);
    c = {
      I, J, R, ph, home,
      cx: gx + (home ? 0 : (r(5) - 0.5) * 2 * COUNTRY.jitter),
      cz: gz + (home ? 0 : (r(6) - 0.5) * 2 * COUNTRY.jitter),
      name: home ? COUNTRIES[0] : COUNTRIES[1 + Math.floor(r(7) * (COUNTRIES.length - 1))],
      drive: home ? 'left' : 'right',
      names: home ? null : ABROAD[Math.floor(r(8) * ABROAD.length)],
      ridge: r(9) * Math.PI,                 // the direction its mountain spine runs
      // its architecture of state (home: Gothic Revival, like Westminster)
      style: home ? 'gothic' : GOV_STYLES[Math.floor(r(10) * GOV_STYLES.length)],
    };
    this.continents.set(key, c);
    return c;
  }

  // Where grid cell (I, J) is. The whole grid is shifted so that home's
  // south coast passes 3 km south of the start (it's moved with the grid,
  // not on its own, so it keeps even gaps to its neighbours).
  gridPoint(I, J) {
    if (this._oz === undefined) {
      const ph = [0, 1, 2].map((k) => rand2(0, 0, this.seed, 202 + k) * 6.28);
      const R = COUNTRY.radius * (0.92 + rand2(0, 0, this.seed, 201) * 0.16);
      this._oz = 2500 - this.radiusAt({ R, ph }, Math.PI / 2);
    }
    return [(I + (J & 1 ? 0.5 : 0)) * COUNTRY.spacing, this._oz + J * ROW];
  }

  // a continent's outline radius in direction a (lumpy: bays and headlands)
  radiusAt(c, a) {
    return c.R * (1 + 0.1 * Math.sin(2 * a + c.ph[0]) + 0.06 * Math.sin(3 * a + c.ph[1]) + 0.04 * Math.sin(5 * a + c.ph[2]));
  }

  // Metres inland from the coast (negative out at sea) - roughly a distance.
  // The highest of the nearby continents, and any island
  // Called thousands of times a chunk (every height asks), so: continents
  // that can't win are skipped on distance alone (an outline never exceeds
  // 1.2 R), and the coastline noise is skipped deep inland, where it
  // can't change any answer that matters (everything coastal looks within
  // 700 m; the noise moves the line by at most 1150 m).
  coast(x, z) {
    this.gridPoint(0, 0);
    const J = Math.round((z - this._oz) / ROW), I = Math.round(x / COUNTRY.spacing - (J & 1 ? 0.5 : 0));
    // the continents round this cell, kept to hand (no string keys per call)
    if (I !== this._cI || J !== this._cJ) {
      this._cI = I; this._cJ = J; this._near = [];
      for (let a = I - 1; a <= I + 1; a++) for (let b = J - 1; b <= J + 1; b++) this._near.push(this.continent(a, b));
      const [gx, gz] = this.gridPoint(I, J);
      this._near.sort((p, q) => Math.hypot(p.cx - gx, p.cz - gz) - Math.hypot(q.cx - gx, q.cz - gz));
    }
    let best = -Infinity, who = null;
    for (const c of this._near) {
      const dx = x - c.cx, dz = z - c.cz, d = Math.hypot(dx, dz);
      if (c.R * 1.2 - d <= best) continue;
      const L = this.radiusAt(c, Math.atan2(dz, dx)) - d;
      if (L > best) { best = L; who = c; }
    }
    this._raw = best;
    this._who = who;
    if (best > 2200) return best;
    // coastline detail: kilometre bays and headlands, 250 m wiggles
    best += this.nCoast(x / 3000, z / 3000) * 900 + this.nCoast2(x / 700, z / 700) * 250;
    // islands out in the open sea (well clear of the mainland)
    if (best < -2500) {
      const isle = (this.nIsle(x / 2600, z / 2600) - 0.62) * 5000;
      if (isle > best) best = Math.min(isle, -best - 2500);
    }
    return best;
  }

  // the country (continent) at (x, z): the nearest one even at sea
  countryAt(x, z) { this.coast(x, z); return this._who; }

  // Beach (0) or cliff (1) along this stretch of coast. Rules: cliffs where
  // the land is high and rugged and on the exposed headlands; beaches in the
  // bays and in front of towns (resorts grow where there's sand).
  cliffiness(x, z) {
    const head = this.nCliff(x / 4000, z / 4000) * 0.5 + 0.5;
    const k = smoothstep(0.45, 0.7, head + this.biome(x, z).mountain * 0.4);
    return k * (1 - smoothstep(0.03, 0.15, this.density(x, z)));
  }

  // Is (x, z) the sea (or within `margin` m of it)?
  sea(x, z, margin = 0) { return this.coast(x, z) < margin; }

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
    // a capital's government district takes its cell before anything else
    const gov = this.govSiteFor(i, j);
    if (gov) return gov;
    const rnd = mulberry32(hash32(i, j, this.seed * 17 + 3));
    const first = rnd();
    // Rule: billionaire ESTATES only take cells that no industry wanted (the
    // next 15% of the roll), so adding them moved no airport or power station;
    // RACETRACKS and DERBY stadiums take the slices after that, the same way
    if (first > 0.84) return null;
    const H = HIGHWAY, cx0 = i * H, cz0 = j * H;
    const corners = [this.settlementAt(i, j), this.settlementAt(i + 1, j), this.settlementAt(i, j + 1), this.settlementAt(i + 1, j + 1)];
    // GOLF courses take the next slice: on the edge of a town (one within a
    // cell), not in the desert or the mountains (golf.js)
    if (first > 0.76) {
      const bb = this.biome(cx0 + H / 2, cz0 + H / 2);
      if (bb.desert > 0.4 || bb.mountain > 0.3) return null;
      let near = false;
      for (let a = i - 1; a <= i + 2 && !near; a++) for (let c = j - 1; c <= j + 2; c++) { const st = this.settlementAt(a, c); if (st && st.kind !== 'village') { near = true; break; } }
      return near ? this.placeSite(i, j, 'golf', rnd) : null;
    }
    if (first > 0.6) {
      const bb = this.biome(cx0 + H / 2, cz0 + H / 2);
      if (bb.mountain > 0.35) return null;                         // they need level ground
      if (first > 0.71) {
        // a derby stadium draws its crowd from a town: one within a cell
        let near = false;
        for (let a = i - 1; a <= i + 2 && !near; a++) for (let c = j - 1; c <= j + 2; c++) { const st = this.settlementAt(a, c); if (st && st.kind !== 'village') { near = true; break; } }
        return near ? this.placeSite(i, j, 'derby', rnd) : null;
      }
      return this.placeSite(i, j, 'race', rnd);
    }
    if (first > 0.45) {
      // out in the countryside: no town or city at any corner, not in the
      // desert, not up in the mountains
      const bb = this.biome(cx0 + H / 2, cz0 + H / 2);
      if (corners.some((c) => c && c.kind !== 'village') || bb.desert > 0.45 || bb.mountain > 0.35) return null;
      return this.placeSite(i, j, 'estate', rnd);
    }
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
    return this.placeSite(i, j, type, rnd);
  }

  // Find room for a site of this type in cell (i, j): try each side for the
  // gate, keep the first footprint that is clear, flat and dry
  placeSite(i, j, type, rnd) {
    const H = HIGHWAY, cx0 = i * H, cz0 = j * H;
    // footprint: L along the gate side, D deep
    const DIMS = { airport: [580, 320], spaceport: [520, 500], military: [420, 360], power: [360, 320], solar: [380, 340], wind: [600, 600], estate: [260, 220], race: [520, 340], derby: [240, 200], golf: [600, 480] };
    const [L, D] = DIMS[type];
    const flat = type !== 'wind' && type !== 'golf';      // a golf course keeps the lie of the land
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
      const site = { i, j, type, g, x0, z0, x1, z1, L, D, flat, paved: flat && type !== 'solar' && type !== 'estate' && type !== 'race' };
      if (!this.siteOk(site)) continue;

      // access road: perpendicular to the gate side, on a 50m grid line
      const vertical = g === 'n' || g === 's';
      const lo = vertical ? x0 : z0, hi = vertical ? x1 : z1;
      let c = Math.round((lo + hi) / 2 / BLOCK) * BLOCK;
      // an estate's drive runs straight up to the front door, so its gate
      // keeps 95m from each corner (room for the wings and the grounds)
      const m = type === 'estate' ? 95 : 40;
      c = clamp(c, Math.ceil((lo + m) / BLOCK) * BLOCK, Math.floor((hi - m) / BLOCK) * BLOCK);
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

  // ---- Capitals and government districts ------------------------------------
  // Rules:
  //  - every country's capital is a city: the one nearest the middle of the
  //    country (at home, nearest the start) that has room for its government
  //    district - level enough, dry, back from the sea
  //  - its government district starts at the city centre and runs 750 m out
  //    beside one of the highways that cross there, 280 m wide: the seat of
  //    government at the city end, the mall, a monument at the far end
  //  - to fit, it tries all eight ways out of the centre (four highways,
  //    either side) in a seeded order
  capitalOf(c) {
    if (c._capital !== undefined) return c._capital;
    c._capital = null;                                  // guard: no recursion
    const [tx, tz] = c.home ? [0, 0] : [c.cx, c.cz];
    const ci = Math.round(tx / HIGHWAY), cj = Math.round(tz / HIGHWAY);
    // the country's cities, nearest the middle first (home: nearest the start)
    const cities = [];
    for (let i = ci - 30; i <= ci + 30; i++) for (let j = cj - 30; j <= cj + 30; j++) {
      const st = this.settlementAt(i, j);
      if (st && st.kind === 'city') cities.push([Math.hypot(st.x - tx, st.z - tz), st]);
    }
    cities.sort((p, q) => p[0] - q[0]);
    // Rule: the capital is the first of them with room for its government
    // district (inland cities among the hills often have none)
    for (const [, st] of cities) {
      if (this.countryAt(st.x, st.z) !== c) continue;
      const site = this.govSite(st, c);
      if (site) { c._capital = { s: st, site, arena: this.govSite(st, c, { type: 'amphi', L: 230, D: 200, avoid: site }) }; break; }
    }
    return c._capital;
  }

  govSiteFor(i, j) {
    const H = HIGHWAY, c = this.countryAt(i * H + H / 2, j * H + H / 2);
    if (!c) return null;
    const cap = this.capitalOf(c);
    if (!cap) return null;
    for (const t of [cap.site, cap.arena]) if (t && t.i === i && t.j === j) return t;
    return null;
  }

  // Is (x, z) inside a government district or a national arena (m metres in from its edge)?
  govAt(x, z, m = 0) {
    const s = this.siteAt(x, z);
    return !!s && (s.type === 'gov' || s.type === 'amphi') && x > s.x0 + m && x < s.x1 - m && z > s.z0 + m && z < s.z1 - m;
  }

  // the district (type 'gov') or, given the district to keep clear of, the
  // national arena (type 'amphi', 230 x 200 m, in another corner of the centre)
  govSite(st, c, { type = 'gov', L = 280, D = 752, avoid = null } = {}) {
    const near = 24;
    const ways = [];
    for (const dir of ['E', 'W', 'S', 'N']) for (const side of [1, -1]) ways.push([dir, side]);
    const rnd = mulberry32(hash32(st.i, st.j, this.seed * 7 + 41));
    for (let k = ways.length - 1; k > 0; k--) { const m = Math.floor(rnd() * (k + 1)); [ways[k], ways[m]] = [ways[m], ways[k]]; }
    for (const [dir, side] of ways) {
      // the axis leaves the centre going `dir`; the district sits on `side` of that highway
      let x0, x1, z0, z1, g;
      const band = side > 0 ? [near, near + L] : [-near - L, -near];
      if (dir === 'E' || dir === 'W') {
        [x0, x1] = dir === 'E' ? [st.x + near, st.x + near + D] : [st.x - near - D, st.x - near];
        [z0, z1] = [st.z + band[0], st.z + band[1]];
        g = dir === 'E' ? 'w' : 'e';                     // the gate (the city end) faces the centre
      } else {
        [z0, z1] = dir === 'S' ? [st.z + near, st.z + near + D] : [st.z - near - D, st.z - near];
        [x0, x1] = [st.x + band[0], st.x + band[1]];
        g = dir === 'S' ? 'n' : 's';
      }
      let ok = true, lo = Infinity, hi = -Infinity, sum = 0, n = 0;
      for (let a = 0; a <= 1.001 && ok; a += 0.125) for (let b = 0; b <= 1.001; b += 0.25) {
        const x = lerp(x0, x1, a), z = lerp(z0, z1, b);
        if (this.wet(x, z, 15) || this.coast(x, z) < 150) { ok = false; break; }
        const h = this.baseHeight(x, z); lo = Math.min(lo, h); hi = Math.max(hi, h); sum += h; n++;
      }
      if (!ok || hi - lo > 35) continue;
      const ci = Math.floor((x0 + x1) / 2 / HIGHWAY), cj = Math.floor((z0 + z1) / 2 / HIGHWAY);
      if (avoid && avoid.i === ci && avoid.j === cj) continue;          // one site per cell
      const vertical = g === 'n' || g === 's';
      // the "access road": just the street end at the city-centre end, so
      // NEARBY takes you to the foot of the mall
      const c0 = Math.round(((vertical ? x0 + x1 : z0 + z1) / 2) / BLOCK) * BLOCK;
      const gateEdge = g === 'w' ? x0 : g === 'e' ? x1 : g === 'n' ? z0 : z1;
      const out = g === 'w' || g === 'n' ? -1 : 1;
      const access = { vertical, c: c0, a: Math.min(gateEdge, gateEdge + out * 20), b: Math.max(gateEdge, gateEdge + out * 20), hw: gateEdge + out * 20, dir: -out };
      const names = {
        gothic: `${st.name} Houses of Parliament`, neoclassical: `${st.name} Capitol`, brutalist: `${c.name} Palace of the People`,
        beaux: `${st.name} Palace of State`, deco: `${c.name} State Capitol`, modernist: `${c.name} National Congress`,
      };
      const arenaNames = {
        gothic: `${st.name} Colosseum`, neoclassical: `${st.name} Colosseum`, beaux: `Grand Arena of ${st.name}`,
        brutalist: `${c.name} People's Arena`, deco: `${st.name} Arena`, modernist: `${c.name} National Arena`,
      };
      const s = {
        i: ci, j: cj, type, g, x0, z0, x1, z1, L, D,
        flat: true, paved: true, h0: sum / n, access, gateU: L / 2, style: c.style, country: c.name, capital: st.name,
        name: (type === 'amphi' ? arenaNames : names)[c.style], cx: (x0 + x1) / 2, cz: (z0 + z1) / 2, items: null,
      };
      return s;
    }
    return null;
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
      if (this.coast(x, z) < 120) return false;          // and well back from the sea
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
    // Rule: named like the towns round it - abroad, in that country's own style
    const c = this.countryAt((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2), pool = (c && c.names) || [PREFIX, SUFFIX];
    const P = pool[0][Math.floor(rnd() * pool[0].length)], S2 = pool[1][Math.floor(rnd() * pool[1].length)];
    const town = P + S2;
    s.name = {
      airport: `${town} International Airport`, spaceport: `${P} Point Spaceport`,
      military: `Fort ${town}`, power: `${town} ${s.thermal ? 'Power Station' : 'Gas Plant'}`,
      solar: `${town} Solar Farm`, wind: `${town} Wind Farm`,
      estate: `${town} ${ESTATE_NAMES[Math.floor(rnd() * ESTATE_NAMES.length)]}`,
      race: `${town} ${['Motor Circuit', 'Raceway', 'Grand Prix Circuit', 'Speedway'][Math.floor(rnd() * 4)]}`,
      derby: `${town} ${['Demolition Derby', 'Smash Bowl', 'Wreck Arena'][Math.floor(rnd() * 3)]}`,
      golf: `${town} ${['Golf Club', 'Country Club', 'Golf & Country Club', 'Park Golf Club'][Math.floor(rnd() * 4)]}`,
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
    const sc = this.coast(x, z);
    if (sc < -20) return null;                        // it has reached the sea
    // Rule: rivers rise in the foothills of a range (no gorges through the peaks)
    const E = this.rangeEnv(x, z, this._who, this._raw);
    if (E >= RANGE.river[1]) return null;
    // Rule: rivers dwindle away entering a town centre
    const d = this.density(x, z);
    const town = 1 - smoothstep(0.15, 0.3, d);
    const half = (6 + 7 * (this.nRiverWidth(x * 0.002, z * 0.002) * 0.5 + 0.5)) * raw.mask * town * (1 - smoothstep(RANGE.river[0], RANGE.river[1], E));
    if (half < RIVER_MIN || raw.dist > half + RIVER_BANK + 25) return null;
    // Water level follows a smoothed version of the land, 3m below it
    const b = this.biome(x, z);
    let smooth = this.nHeight(x * 0.0022, z * 0.0022) * 0.533 * (14 + 70 * b.mountain);
    if (d > 0.01) smooth = lerp(smooth, this.nPlateau(x * 0.0008, z * 0.0008) * 12, smoothstep(0.01, 0.16, d));
    // rivers run down to meet the sea: their water level falls to just
    // above sea level over the last 1.5 km
    const W = lerp(SEA + 0.3, smooth + LAND_LIFT - 3, smoothstep(0, 1500, sc));
    return { dist: raw.dist, half, W };
  }

  // Is this point in (or within `margin` m of) a river?
  // Is this point in a river or the sea (or within `margin` m of one)?
  wet(x, z, margin = 0) {
    if (this.coast(x, z) < margin) return true;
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
    // Rule: nobody founds a town in the middle of a river, or in the sea
    const rv = this.riverRaw(i * HIGHWAY, j * HIGHWAY);
    const flooded = (rv && rv.mask > 0.2 && rv.dist < 200) || this.coast(i * HIGHWAY, j * HIGHWAY) < 300
      || this.rangeEnv(i * HIGHWAY, j * HIGHWAY) > RANGE.town;   // and nobody builds a town up in the mountains
    if (forced || (r < 0.55 && !flooded)) {
      let kind, peak, radius;
      if (forced || r < 0.1) { kind = 'city'; peak = 0.95 + r2 * 0.1; radius = 420 + r2 * 160; }
      else if (r < 0.3) { kind = 'town'; peak = 0.45 + r2 * 0.2; radius = 240 + r2 * 120; }
      else { kind = 'village'; peak = 0.26 + r2 * 0.1; radius = 130 + r2 * 60; }
      // Rule: a town near the sea sprawls down to it (seaside towns grow
      // along the seafront): up to 350 m bigger within 1.2 km of the coast
      const cst = this.coast(i * HIGHWAY, j * HIGHWAY);
      if (cst < 1200) radius += (kind === 'village' ? 150 : 350) * (1 - Math.max(0, cst - 300) / 900);
      // names in the country's own style (home: English)
      const country = this.countryAt(i * HIGHWAY, j * HIGHWAY), pool = country.names || [PREFIX, SUFFIX];
      const name = pool[0][Math.floor(rand2(i, j, this.seed, 13) * pool[0].length)] +
        pool[1][Math.floor(rand2(i, j, this.seed, 14) * pool[1].length)];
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
    h += LAND_LIFT;
    const c = this.coast(x, z), cont = this._who, raw = this._raw;
    // a mountain range down the continent's spine, well inland (measured on
    // the smooth outline, so it doesn't care whether the coast noise ran)
    if (raw > 3000 && cont) {
      const dx = x - cont.cx, dz = z - cont.cz, off = Math.abs(dx * Math.sin(cont.ridge) - dz * Math.cos(cont.ridge));
      const spine = Math.exp(-((off / 7000) ** 2)) * smoothstep(3000, 9000, raw) * (1 - smoothstep(0.01, 0.2, d));
      if (spine > 0.01) h += spine * (45 + 45 * Math.abs(this.nMount(x * 0.0011 + 7, z * 0.0011)));
      // and the range itself, on top
      const E = this.rangeEnv(x, z, cont, raw) * (1 - smoothstep(0.01, 0.2, d));
      if (E > 0.002) h += E * (RANGE.massif + RANGE.peaks * E * this.ridged(x, z));
    }
    if (c < 700) h = this.shore(x, z, c, h);
    return h;
  }

  // The mountain range's envelope here, 0..1: how far into the range you are.
  // Its axis runs through the continent's middle along `ridge`; it rises
  // from RANGE.inland, and swells and dips along its length (high massifs,
  // lower saddles). Pass cont/raw if coast() was just called here.
  rangeEnv(x, z, cont, raw) {
    if (cont === undefined) { this.coast(x, z); cont = this._who; raw = this._raw; }
    if (!cont || raw < RANGE.inland[0]) return 0;
    const dx = x - cont.cx, dz = z - cont.cz, sn = Math.sin(cont.ridge), cs = Math.cos(cont.ridge);
    const off = dx * sn - dz * cs, along = dx * cs + dz * sn;
    if (Math.abs(off) > RANGE.width * 2.6) return 0;
    const swell = 0.72 + 0.28 * this.nRidge(along / 11000, cont.I * 7.3 + cont.J * 3.1);
    return Math.exp(-((off / RANGE.width) ** 2)) * smoothstep(RANGE.inland[0], RANGE.inland[1], raw) * swell;
  }

  // Ridged noise for the peaks, 0..1: sharp crests where the noise crosses
  // zero, each octave weighted by the one before (crests carry the detail)
  ridged(x, z) {
    let sum = 0, amp = 1, f = 1 / RANGE.spacing, w = 1, norm = 0;
    for (let o = 0; o < 4; o++) {
      let n = 1 - Math.abs(this.nRidge(x * f + o * 17.1, z * f - o * 9.7));
      n = n * n * w;
      w = clamp(n * 1.8, 0, 1);
      sum += n * amp; norm += amp;
      amp *= RANGE.decay; f *= 2.05;
    }
    return sum / norm;
  }

  // Do roads end here? At the coast, and at the edge of a mountain range
  // (a highway just stops, like at the sea)
  roadEnds(x, z, margin = 15, slack = 0) {
    if (this.coast(x, z) < margin) return true;
    return this.rangeEnv(x, z, this._who, this._raw) > RANGE.road - slack;
  }

  // The coast: a beach or a cliff, then the sea floor shelving away.
  //  beach: sand rising 3 cm a metre from the waterline to 3 m, then easing
  //         up into the land over the next 600 m
  //  cliff: a 20-30 m face (or the land itself, if that's higher) within
  //         12 m of the water, straight down into 4 m+ of water
  shore(x, z, c, land) {
    const k = this.cliffiness(x, z);
    const floor = -2 - Math.min(40, Math.max(0, -c) * 0.04);
    const beach = c < 0 ? Math.min(-0.3, floor * (1 - smoothstep(-40, 0, c)) - 0.3) : Math.min(3, c * 0.03);
    const top = Math.max(land, 20 + 10 * (this.nCliff(x / 900, z / 900) * 0.5 + 0.5));
    const cliff = c < 0 ? Math.min(-4, floor) : lerp(-4, top, smoothstep(0, 12, c));
    const sh = lerp(beach, cliff, k);
    // TRAP: where the land takes over (12 m in on a cliff coast, 100 m on a
    // beach) must change smoothly with k - a hard k > 0.5 switch put a 2-4 m
    // step along the 0.5 contour, up to 700 m inland, across town streets
    return c < 0 ? sh : lerp(sh, land, smoothstep(lerp(100, 12, smoothstep(0.4, 0.6, k)), 700, c));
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

    // a ski resort's levelled summit and bottom station (skiplan.js: planned
    // from baseHeight only, so asking here can't loop)
    if (this.rangeEnv(x, z) > 0.015) {
      const sp = skiPadAt(this, x, z);
      if (sp) h = lerp(h, sp.y, 1 - smoothstep(0, SKI_EASE, sp.out));
    }
    // sites: a levelled platform that eases into the land over 45 m round it
    // TRAP: that 45 m can reach into the next highway cell (a capital's arena
    // and government district sit right on a cell line), and siteAt only
    // finds this cell's site - so look in the neighbouring cells too, near an
    // edge, or the platform ends in a hidden 2-3 m step that tips cars over.
    // Safe: site planning only ever reads baseHeight, never graded
    const ci = Math.floor(x / HIGHWAY), cj = Math.floor(z / HIGHWAY), fx = x - ci * HIGHWAY, fz = z - cj * HIGHWAY;
    let pad = null, padOut = SITE_EASE;
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if ((di < 0 && fx >= SITE_EASE) || (di > 0 && fx <= HIGHWAY - SITE_EASE) || (dj < 0 && fz >= SITE_EASE) || (dj > 0 && fz <= HIGHWAY - SITE_EASE)) continue;
      const t = this.siteForCell(ci + di, cj + dj);
      if (!t || !t.flat) continue;
      const o = this.siteOutside(t, x, z);
      if (o < padOut) { padOut = o; pad = t; }
    }
    if (pad) h = lerp(h, pad.h0, 1 - smoothstep(0, SITE_EASE, padOut));
    // the rest belongs to this cell's own site: golf greens, the access road
    const s = this.siteAt(x, z);
    if (s) {
      // a golf course keeps its slopes, but its greens and tees are level and its ponds sit in hollows
      if (s.type === 'golf' && x > s.x0 && x < s.x1 && z > s.z0 && z < s.z1) h = golfGrade(this, s, x, z, h);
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
    const land = h, outer = r.half + RIVER_BANK;
    h += Math.max(0, r.W + 1 - h) * (1 - smoothstep(outer, outer + 25, r.dist));
    if (r.dist < outer) {
      const bed = r.W - 0.6 - 0.8 * Math.max(0, 1 - r.dist / r.half);
      h = lerp(bed, h, smoothstep(r.half * 0.6, outer, r.dist));
    }
    // TRAP: a river dwindling into a town centre stops dead once it's under
    // 2 m wide (river() gives null) - so its channel must fade out to the
    // land before that, or it ends in a sheer 3-4 m wall across the streets
    return lerp(land, h, smoothstep(RIVER_MIN, RIVER_MIN + 2, r.half));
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
    // the sea, wherever the ground is below sea level near or past the coast
    if (this.coast(x, z) < 400 && this.ground(x, z) < SEA) return SEA;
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
    // a robot pit: an amphitheatre where crowds watch robots fight zombies,
    // in a town or city block (rarer than a compound; never the same block)
    else if (d >= ZONE.TOWN && d < ZONE.DOWNTOWN && r >= 0.03 && r < 0.04) type = 'pit';
    if (type && s && !onHighway && !this.wet(mx, mz, 30)) {
      const site = this.siteForCell(Math.floor(X0 / HIGHWAY), Math.floor(Z0 / HIGHWAY));
      const inSite = site && site.type !== 'wind' && X0 + BLOCK > site.x0 - 15 && X0 < site.x1 + 15 && Z0 + BLOCK > site.z0 - 15 && Z0 < site.z1 + 15;
      if (!inSite) {
        const k = rand2(bx, bz, this.seed, 72);
        // named after their part of town, so two in one city don't clash (south is +z, east +x)
        const ang = Math.atan2(mx - s.x, mz - s.z), far = Math.hypot(mx - s.x, mz - s.z) > s.radius * 0.3;
        const part = !far ? 'Central' : ['South', 'East', 'North', 'West'][Math.round(((ang / (Math.PI / 2)) % 4 + 4) % 4) % 4];
        const name = type === 'compound' ? `${part} ${s.name} ${COMPOUND_NAMES[Math.floor(k * COMPOUND_NAMES.length)]}` : type === 'pit' ? `${part} ${s.name} Robot Pit` : `${part} ${s.name} Food Depot`;
        p = { id: ({ compound: 'c', depot: 'd', pit: 'p' })[type] + key, type, bx, bz, x: mx, z: mz, name, town: s.name };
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
    const c = this.coast(x, z), country = this._who;
    if (c < -1500) return 'The Open Sea';
    if (c < 0) return `Off the coast of ${country.name}`;
    // a government district is named, not "city centre"
    const gs = this.siteAt(x, z);
    if (gs && (gs.type === 'gov' || gs.type === 'amphi') && this.siteOutside(gs, x, z) < 10) return gs.name;
    const { d, s } = this.densityInfo(x, z);
    const zone = this.zoneName(d);
    if (zone && s) return `${s.name} — ${zone}`;
    // inside a site its name beats the scenery (an estate can sit on a clifftop)
    const site = this.siteAt(x, z);
    if (site && this.siteOutside(site, x, z) < 20) return site.name;
    if (c < 250) return this.cliffiness(x, z) > 0.5 ? 'The Cliffs' : 'The Beach';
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

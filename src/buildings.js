// Architecture! Buildings, rooftop clutter and street furniture.
// Every function draws into a GeoBuilder and registers colliders in `out`.
import { rgb, rectPoly, circlePoly, chamferPoly, orientedRect, scalePoly, polyBounds, SURF } from './geo.js';
import { lerp } from './noise.js';

export const FLOOR = 3.5;     // metres per storey
export const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

export const PAL = {
  sky: [0x00e5ff, 0x3d8bff, 0x8a5cff, 0x00ffc8, 0x5ce1ff].map(rgb),
  office: [0xff4fd8, 0xb04dff, 0x4fa3ff, 0xff6fa0].map(rgb),
  apt: [0x5cffd0, 0xc0a0ff, 0xff9ad0, 0x9ad0ff].map(rgb),
  shop: [0xff9a3c, 0xffd23c, 0xff6a5c, 0xffb0e0].map(rgb),
  house: [0xffe066, 0xf4a259, 0xe0e0ff, 0xa0ffb0].map(rgb),
  sign: [0xff4fd8, 0xffe23c, 0x00e5ff, 0xff8a00, 0x3cff7a].map(rgb),
  wreck: [0x8a8aa0, 0xa07070, 0x7090a0, 0x9a9a60, 0xb0b0b0].map(rgb),
};
const K = {
  gold: rgb(0xffd23c), red: rgb(0xff2a2a), amber: rgb(0xffb020), green: rgb(0x3cff7a),
  pole: rgb(0x6a6a80), lamp: rgb(0xfff0b0), tank: rgb(0xc8a070), helipad: rgb(0xffe23c),
  chimney: rgb(0xb07050),
};

export function groundRange(world, x0, z0, x1, z1) {
  const h = [world.height(x0, z0), world.height(x1, z0), world.height(x1, z1), world.height(x0, z1),
    world.height((x0 + x1) / 2, (z0 + z1) / 2)];
  return { lo: Math.min(...h) - 0.6, hi: Math.max(...h) };
}

// footprint inside a lot with a given coverage and a small random offset
export function shrink(ax, az, bx, bz, cover, rng) {
  const w = (bx - ax) * cover, d = (bz - az) * cover;
  const ox = (bx - ax - w) * rng(), oz = (bz - az - d) * rng();
  return [ax + ox, az + oz, ax + ox + w, az + oz + d];
}

// A slice of tower: prism + horizontal floor bands
// Close-up detail (detail.js): each building records what it is - footprint,
// floors, colour, where its windows go - and the detail layer is built from
// these records only for chunks near you. REC is the chunk's out.detail
// while that chunk is being built.
let REC = null;
const record = (o) => { if (REC) REC.push(o); };
// chunks.js points this at the chunk being built, and clears it afterwards
export function detailTarget(list) { REC = list; }

function section(b, poly, yb, yt, col, bandBase, bandStep, sub) {
  b.prism(poly, yb, yt, col, true, sub);
  record({ t: 'sec', poly, yb, yt, col, base: bandBase });
  const first = bandBase + Math.ceil((yb + 1 - bandBase) / bandStep) * bandStep;
  for (let y = first; y < yt - 1; y += bandStep) b.polyRing(poly, y, col);
}

// Pyramid cap from a footprint up to a point
function pyramid(b, poly, y, h, col) {
  let cx = 0, cz = 0;
  for (const [x, z] of poly) { cx += x; cz += z; }
  cx /= poly.length; cz /= poly.length;
  const apex = [cx, y + h, cz];
  for (let i = 0; i < poly.length; i++) {
    const p = [poly[i][0], y, poly[i][1]], q = [poly[(i + 1) % poly.length][0], y, poly[(i + 1) % poly.length][1]];
    b.line(p, apex, col);
    b.tri(p, q, apex);
  }
  return apex;
}

// =====================================================================
// Skyscrapers: six silhouettes
// =====================================================================
const STYLES = ['setback', 'setback', 'podium', 'podium', 'round', 'chamfer', 'deco', 'twin'];

export function skyscraper(world, b, out, ax, az, bx, bz, floors, rng, front = 'n') {
  const [x0, z0, x1, z1] = snapFront(...shrink(ax, az, bx, bz, 0.7 + rng() * 0.22, rng), ax, az, bx, bz, front, 1.5);
  const g = groundRange(world, x0, z0, x1, z1);
  const col = pick(rng, PAL.sky);
  const accent = pick(rng, PAL.office);
  const H = floors * FLOOR, base = g.hi, lo = g.lo;
  const w = x1 - x0, d = z1 - z0, cx = (x0 + x1) / 2, cz = (z0 + z1) / 2;
  let style = pick(rng, STYLES);
  if (style === 'twin' && Math.max(w, d) < 24) style = 'setback';
  const band = FLOOR * 2;
  let top = base + H;

  if (style === 'setback') {
    const tiers = [[0.5 + rng() * 0.2, 0]];
    tiers.push([0.82 + rng() * 0.08, 0.1 + rng() * 0.08]);
    if (rng() < 0.65) tiers.push([1, 0.2 + rng() * 0.1]); else tiers[1][0] = 1;
    let yb = lo, poly;
    for (const [frac, inset] of tiers) {
      poly = rectPoly(x0 + w * inset, z0 + d * inset, x1 - w * inset, z1 - d * inset);
      const yt = base + H * frac;
      section(b, poly, yb, yt, col, base, band, 3);
      yb = yt;
      if (frac === 1) break;
    }
    roofDetails(b, poly, top, col, rng);
  } else if (style === 'podium') {
    // wide shopping/lobby base, slim tower on top
    const pf = 3 + Math.floor(rng() * 3), ph = base + pf * FLOOR;
    const pod = rectPoly(x0, z0, x1, z1);
    section(b, pod, lo, ph, accent, base, FLOOR, 4);
    b.polyRing(scalePoly(pod, cx, cz, 0.97), ph + 0.9, accent);         // parapet
    const s = 0.55 + rng() * 0.15;
    const ox = (rng() - 0.5) * w * (1 - s) * 0.8, oz = (rng() - 0.5) * d * (1 - s) * 0.8;
    const tw = w * s / 2, td = d * s / 2;
    const tower = rng() < 0.5
      ? rectPoly(cx + ox - tw, cz + oz - td, cx + ox + tw, cz + oz + td)
      : chamferPoly(cx + ox - tw, cz + oz - td, cx + ox + tw, cz + oz + td, Math.min(tw, td) * 0.35);
    section(b, tower, ph, top, col, base, band, tower.length === 4 ? 3 : 1);
    roofDetails(b, tower, top, col, rng);
  } else if (style === 'round') {
    const r = Math.min(w, d) / 2, rot = rng() * Math.PI;
    const poly = circlePoly(cx, cz, r, 12, rot);
    section(b, poly, lo, top, col, base, band, 1);
    // open crown ring around the top
    const crown = circlePoly(cx, cz, r * 0.92, 12, rot);
    b.prism(crown, top, top + 5, col, false);
    b.polyRing(crown, top + 2.5, col);
    roofDetails(b, scalePoly(poly, cx, cz, 0.8), top, col, rng);
  } else if (style === 'chamfer') {
    const c = Math.min(w, d) * 0.22;
    const poly = chamferPoly(x0, z0, x1, z1, c);
    const split = base + H * (0.6 + rng() * 0.15);
    section(b, poly, lo, split, col, base, band, 2);
    const upper = scalePoly(poly, cx, cz, 0.78);
    section(b, upper, split, top, col, base, band, 2);
    roofDetails(b, upper, top, col, rng);
  } else if (style === 'deco') {
    // Art Deco: body, stepped crown, pyramid, spire
    let poly = rectPoly(x0, z0, x1, z1);
    const body = base + H * 0.72;
    section(b, poly, lo, body, col, base, band, 3);
    let y = body;
    const step = H * 0.06;
    for (let i = 0; i < 3; i++) {
      poly = scalePoly(poly, cx, cz, 0.8);
      section(b, poly, y, y + step, K.gold, base, band, 2);
      y += step;
    }
    const apex = pyramid(b, poly, y, H * 0.1, K.gold);
    const spire = 10 + rng() * 20;
    b.line(apex, [cx, apex[1] + spire, cz], K.gold);
    b.line([cx, apex[1] + spire, cz], [cx, apex[1] + spire + 2, cz], K.red);
    top = y;
  } else {
    // twin towers + sky bridge, split along the long side
    const along = w >= d;
    const L = along ? w : d;
    const tw = L * 0.38, gap = L - tw * 2;
    const h2 = H * (0.82 + rng() * 0.18);
    const polys = along
      ? [rectPoly(x0, z0 + d * 0.1, x0 + tw, z1 - d * 0.1), rectPoly(x1 - tw, z0 + d * 0.1, x1, z1 - d * 0.1)]
      : [rectPoly(x0 + w * 0.1, z0, x1 - w * 0.1, z0 + tw), rectPoly(x0 + w * 0.1, z1 - tw, x1 - w * 0.1, z1)];
    const tops = [base + H, base + h2];
    polys.forEach((p, i) => {
      section(b, p, lo, tops[i], col, base, band, 2);
      roofDetails(b, p, tops[i], col, rng);
      const bb = polyBounds(p);
      out.colliders.push({ ...bb, top: tops[i] });
      // each tower gets its own entrance on its street side
      entrance(b, boxFaces(bb.x0, bb.z0, bb.x1, bb.z1)[front], base, accent);
    });
    const by = base + Math.min(H, h2) * (0.45 + rng() * 0.2);
    if (along) b.box(x0 + tw, by, cz - d * 0.12, x1 - tw, by + FLOOR * 2, cz + d * 0.12, accent);
    else b.box(cx - w * 0.12, by, z0 + tw, cx + w * 0.12, by + FLOOR * 2, z1 - tw, accent);
    return;  // colliders already added
  }
  // Every tower has a front door in the middle of its street side:
  // a glass lobby where the base wall is flat and full width, otherwise a
  // plain entrance (round towers touch their bounding box at the middle of
  // each side, and chamfered towers are flat there, so it still sits flush)
  const F = boxFaces(x0, z0, x1, z1)[front];
  if (style === 'setback' || style === 'podium' || style === 'deco') {
    const lc = style === 'podium' ? accent : col;
    lobby(b, F, base, lc, dim(lc));
  } else {
    entrance(b, F, base, accent);
  }
  out.colliders.push({ x0, z0, x1, z1, top });
}

// =====================================================================
// Rooftop clutter: helipads, water tanks, antennas, billboards, plant
// =====================================================================
export function roofDetails(b, poly, y, col, rng) {
  record({ t: 'roof', poly, y, col });
  const bb = polyBounds(poly);
  const bw = bb.x1 - bb.x0, bd = bb.z1 - bb.z0, size = Math.min(bw, bd);
  const cx = (bb.x0 + bb.x1) / 2, cz = (bb.z0 + bb.z1) / 2;
  const r = rng();
  if (size >= 14 && r < 0.28) {
    // helipad
    const R = size * 0.34;
    b.polyRing(circlePoly(cx, cz, R, 16), y + 0.2, K.helipad);
    const h = R * 0.45;
    b.line([cx - h, y + 0.2, cz - h], [cx - h, y + 0.2, cz + h], K.helipad);
    b.line([cx + h, y + 0.2, cz - h], [cx + h, y + 0.2, cz + h], K.helipad);
    b.line([cx - h, y + 0.2, cz], [cx + h, y + 0.2, cz], K.helipad);
  } else if (r < 0.5) {
    // water tank on stilts
    const tx = lerp(bb.x0 + 2.5, bb.x1 - 2.5, rng()), tz = lerp(bb.z0 + 2.5, bb.z1 - 2.5, rng());
    const tr = 1.6, legs = 3, th = 3.5;
    for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      b.line([tx + sx * tr * 0.7, y, tz + sz * tr * 0.7], [tx + sx * tr * 0.7, y + legs, tz + sz * tr * 0.7], K.tank);
    }
    b.prism(circlePoly(tx, tz, tr, 8), y + legs, y + legs + th, K.tank);
    b.polyRing(circlePoly(tx, tz, tr, 8), y + legs + th * 0.5, K.tank);
    b.cone(tx, y + legs + th, tz, tr, 1.2, 8, K.tank);
  } else if (r < 0.72) {
    // antenna cluster with red aircraft lights
    const n = 2 + Math.floor(rng() * 3);
    for (let i = 0; i < n; i++) {
      const ax = lerp(bb.x0 + 1, bb.x1 - 1, rng()), az = lerp(bb.z0 + 1, bb.z1 - 1, rng());
      const ah = 5 + rng() * 14;
      b.line([ax, y, az], [ax, y + ah, az], col);
      b.line([ax, y + ah, az], [ax, y + ah + 1.2, az], K.red);
    }
  } else if (r < 0.88 && size >= 8) {
    billboard(b, cx, cz, y, Math.min(bw * 0.8, 14), bw >= bd, rng);
  } else {
    // plant room
    const px = bw * 0.3, pz = bd * 0.3;
    const x = lerp(bb.x0 + 1, bb.x1 - px - 1, rng()), z = lerp(bb.z0 + 1, bb.z1 - pz - 1, rng());
    b.box(x, y, z, x + px, y + 3, z + pz, col);
  }
}

function billboard(b, cx, cz, y, width, alongX, rng) {
  const c = pick(rng, PAL.sign);
  const hw = width / 2, post = 2.5, h = width * 0.35;
  const P = (u, yy) => (alongX ? [cx + u, yy, cz] : [cx, yy, cz + u]);
  b.line(P(-hw * 0.6, y), P(-hw * 0.6, y + post), K.pole);
  b.line(P(hw * 0.6, y), P(hw * 0.6, y + post), K.pole);
  const q = [P(-hw, y + post), P(hw, y + post), P(hw, y + post + h), P(-hw, y + post + h)];
  b.ring(q, c);
  b.quad(q[0], q[1], q[2], q[3]);
  // "text" stripes
  for (let i = 1; i <= 2; i++) {
    const yy = y + post + h * (i / 3);
    const l = hw * (0.4 + rng() * 0.45);
    b.line(P(-l, yy), P(l, yy), c);
  }
}
// =====================================================================
// Facades: windows & doors
// ---------------------------------------------------------------------
// The rules that keep it sane:
//  1. Windows sit on a grid: one per bay per floor, identical on a building.
//  2. They keep clear of corners and floor lines; a wall narrower than one
//     bay gets no windows at all.
//  3. The ground floor is special: doors (houses, flats, offices) or big
//     display windows (shops).
//  4. The front door faces the street and sits centred under its porch or
//     canopy.
//  5. Building type sets the window style: houses/shops get paned windows,
//     low flats plain windows, offices + tall flats ribbon glazing,
//     skyscrapers curtain-wall glass.
//  6. A few windows (~5%) are lit. It's the apocalypse: most are dark.
// =====================================================================

// The four walls of an axis-aligned box, each as origin + along + outward normal.
// Walking `along` from `o` covers the wall; `n` points out into the street.
export function boxFaces(x0, z0, x1, z1) {
  return {
    n: { o: [x0, z0], a: [1, 0], n: [0, -1], len: x1 - x0 },
    s: { o: [x1, z1], a: [-1, 0], n: [0, 1], len: x1 - x0 },
    w: { o: [x0, z1], a: [0, -1], n: [-1, 0], len: z1 - z0 },
    e: { o: [x1, z0], a: [0, 1], n: [1, 0], len: z1 - z0 },
  };
}
// point on a wall: u metres along, height y, `out` metres in front
const fp = (f, u, y, out = 0.04) => [f.o[0] + f.a[0] * u + f.n[0] * out, y, f.o[1] + f.a[1] * u + f.n[1] * out];

// axis-aligned box attached to a wall (canopies, signs, porches)
function wallBox(b, f, u0, u1, y0, y1, out0, out1, col) {
  const p = fp(f, u0, y0, out0), q = fp(f, u1, y1, out1);
  b.box(Math.min(p[0], q[0]), y0, Math.min(p[2], q[2]), Math.max(p[0], q[0]), y1, Math.max(p[2], q[2]), col);
}

const dim = (c, k = 0.6) => [c[0] * k, c[1] * k, c[2] * k];

function windowRect(b, f, u0, u1, y0, y1, col, panes, lit) {
  if (lit) {
    b.mat = SURF.LIT;
    b.quad(fp(f, u0, y0, 0.06), fp(f, u1, y0, 0.06), fp(f, u1, y1, 0.06), fp(f, u0, y1, 0.06));
    b.mat = SURF.NONE;
  }
  b.ring([fp(f, u0, y0), fp(f, u1, y0), fp(f, u1, y1), fp(f, u0, y1)], lit ? K.lamp : col);
  if (panes) {
    const um = (u0 + u1) / 2, ym = (y0 + y1) / 2;
    b.line(fp(f, um, y0), fp(f, um, y1), lit ? K.lamp : col);
    b.line(fp(f, u0, ym), fp(f, u1, ym), lit ? K.lamp : col);
  }
}

// Split a wall into equal bays of roughly `bay` metres (rule 2).
// odd=true (front walls): always an odd number of bays, so there is a
// middle bay and the front door sits dead centre (rule 4).
function bays(len, bay, margin, odd = false) {
  let n = Math.floor((len - 2 * margin) / bay);
  if (odd && n % 2 === 0) n -= 1;
  if (n < 1) return null;
  return { n, w: (len - 2 * margin) / n, start: margin };
}

// Rule 1: a grid of identical windows
function punched(b, f, base, from, floors, fh, o, rng) {
  const g = bays(f.len, o.bay, o.margin ?? 0.8, o.odd);
  if (!g) return null;
  const ww = g.w * o.ww, sill = o.sill ?? 0.9;
  for (let fl = from; fl < floors; fl++) {
    const y0 = base + fl * fh + sill;
    const y1 = Math.min(y0 + fh * o.wh, base + (fl + 1) * fh - 0.35);
    for (let i = 0; i < g.n; i++) {
      if (o.skip && o.skip(fl, i, g)) continue;
      const uc = g.start + g.w * (i + 0.5);
      windowRect(b, f, uc - ww / 2, uc + ww / 2, y0, y1, o.col, o.panes, rng() < (o.lit ?? 0.05));
    }
  }
  return g;
}

// Rule 5: continuous ribbon glazing (offices, tall flats) - cheap on lines
function ribbon(b, f, base, from, floors, fh, bay, col) {
  const g = bays(f.len, bay, 0.6);
  if (!g) return;
  const u0 = g.start, u1 = f.len - g.start;
  for (let fl = from; fl < floors; fl++) {
    const y0 = base + fl * fh + 0.9, y1 = base + (fl + 1) * fh - 0.5;
    b.line(fp(f, u0, y0), fp(f, u1, y0), col);
    b.line(fp(f, u0, y1), fp(f, u1, y1), col);
    for (let i = 0; i <= g.n; i++) { const u = g.start + g.w * i; b.line(fp(f, u, y0), fp(f, u, y1), col); }
  }
}

// Doors: single or double, centred on u
export function door(b, f, u, base, w, h, col) {
  b.ring([fp(f, u - w / 2, base), fp(f, u + w / 2, base), fp(f, u + w / 2, base + h), fp(f, u - w / 2, base + h)], col);
  if (w > 1.5) b.line(fp(f, u, base), fp(f, u, base + h), col);                       // double door split
  else b.line(fp(f, u + w * 0.3, base + h * 0.48), fp(f, u + w * 0.3, base + h * 0.52), col); // handle
  b.line(fp(f, u - w / 2 - 0.3, base + 0.12, 0.5), fp(f, u + w / 2 + 0.3, base + 0.12, 0.5), col); // step
}

// Rule: every building's front faces the road. Slide the footprint inside
// its plot so the front wall sits `setback` metres from the road-side edge.
export function snapFront(x0, z0, x1, z1, ax, az, bx, bz, front, setback) {
  let dx = 0, dz = 0;
  if (front === 'n') dz = (az + setback) - z0;
  else if (front === 's') dz = (bz - setback) - z1;
  else if (front === 'w') dx = (ax + setback) - x0;
  else dx = (bx - setback) - x1;
  return [x0 + dx, z0 + dz, x1 + dx, z1 + dz];
}

// Simple entrance (curved or narrow towers): double door + canopy, centred
function entrance(b, F, base, col) {
  const u = F.len / 2;
  door(b, F, u, base, 2.4, 2.7, col);
  wallBox(b, F, u - 2.5, u + 2.5, base + 3.1, base + 3.4, 0, 2.2, col);
}

// Glass lobby: tall panes either side of a double door, canopy over it.
// Odd bay count, so the door bay is exactly in the middle of the wall.
function lobby(b, F, base, col, wcol) {
  const g = bays(F.len, 2.5, 0.8, true);
  if (!g) { entrance(b, F, base, col); return; }
  const mid = Math.floor(g.n / 2);
  for (let i = 0; i < g.n; i++) {
    const u0 = g.start + g.w * i;
    if (i === mid) continue;
    windowRect(b, F, u0 + 0.1, u0 + g.w - 0.1, base + 0.3, base + 3.0, wcol, false, false);
  }
  const du = g.start + g.w * (mid + 0.5);
  door(b, F, du, base, Math.min(2.4, g.w - 0.2), 2.6, col);
  wallBox(b, F, du - 3, du + 3, base + 3.1, base + 3.5, 0, 2.5, col);
}

// =====================================================================
// Mid-rise: offices (ribbon glazing, fins, lobby) or flats (balconies)
// =====================================================================
export function office(world, b, out, ax, az, bx, bz, floors, rng, front = 'n') {
  const apt = rng() < 0.5;
  const [x0, z0, x1, z1] = snapFront(...shrink(ax, az, bx, bz, 0.6 + rng() * 0.3, rng), ax, az, bx, bz, front, 1.5);
  const g = groundRange(world, x0, z0, x1, z1);
  const col = pick(rng, apt ? PAL.apt : PAL.office);
  const wcol = dim(col);
  const base = g.hi, top = base + floors * FLOOR;
  b.box(x0, g.lo, z0, x1, top, z1, col);
  for (let f = 1; f < floors; f++) b.rect(x0, base + f * FLOOR, z0, x1, z1, col);
  const faces = boxFaces(x0, z0, x1, z1);
  const F = faces[front];
  record({ t: 'office', x0, z0, x1, z1, base, floors, col, front, apt });

  if (apt) {
    // balconies on the two long walls, a balcony door behind each one
    const alongX = (x1 - x0) >= (z1 - z0);
    const balconyWalls = alongX ? ['n', 's'] : ['w', 'e'];
    for (const side of balconyWalls) {
      const f = faces[side];
      const n = Math.min(6, Math.floor((f.len - 2) / 4.5));
      const s0 = (f.len - n * 4.5) / 2 + 1;
      for (let fl = 1; fl < floors; fl++) {
        const y = base + fl * FLOOR;
        for (let i = 0; i < n; i++) {
          const ua = s0 + i * 4.5, ub = ua + 2.6;
          b.line(fp(f, ua, y, 0), fp(f, ua, y, 1.1), col); b.line(fp(f, ub, y, 0), fp(f, ub, y, 1.1), col);
          b.line(fp(f, ua, y, 1.1), fp(f, ub, y, 1.1), col); b.line(fp(f, ua, y + 1, 1.1), fp(f, ub, y + 1, 1.1), col);
          // balcony door
          const lit = rng() < 0.05;
          windowRect(b, f, ua + 0.5, ub - 0.5, y + 0.05, y + 2.4, wcol, false, lit);
        }
      }
    }
    // the other two walls: plain windows (low flats) or ribbons (tall flats)
    for (const side of ['n', 's', 'w', 'e']) {
      if (balconyWalls.includes(side)) continue;
      // (odd bays on the front wall so the windows stack symmetrically over the door)
      if (floors <= 10) punched(b, faces[side], base, 1, floors, FLOOR, { bay: 3.4, ww: 0.45, wh: 0.42, col: wcol, odd: side === front }, rng);
      else ribbon(b, faces[side], base, 1, floors, FLOOR, 3.4, wcol);
    }
    // entrance: door + small canopy on the street side
    door(b, F, F.len / 2, base, 1.8, 2.5, col);
    wallBox(b, F, F.len / 2 - 1.8, F.len / 2 + 1.8, base + 2.9, base + 3.2, 0, 1.5, col);
  } else {
    // ribbon glazing on every wall above the lobby
    for (const side of ['n', 's', 'w', 'e']) ribbon(b, faces[side], base, 1, floors, FLOOR, 3, wcol);
    // vertical fins standing off the facade, framed by a cornice
    const o = 0.6;
    for (let x = x0 + 2; x < x1 - 1; x += 3) {
      b.line([x, base + FLOOR, z0 - o], [x, top, z0 - o], col);
      b.line([x, base + FLOOR, z1 + o], [x, top, z1 + o], col);
    }
    b.rect(x0 - o, top, z0 - o, x1 + o, z1 + o, col);
    b.rect(x0 - o, base + FLOOR, z0 - o, x1 + o, z1 + o, col);
    lobby(b, F, base, col, wcol);
  }
  roofDetails(b, rectPoly(x0, z0, x1, z1), top, col, rng);
  out.colliders.push({ x0, z0, x1, z1, top });
}

// =====================================================================
// Shops: display windows + door, awning, sign, paned windows upstairs
// =====================================================================
// Neon letters on a wall, a little stroke font (only the letters we need).
// Each glyph is polylines in a 0..0.6 wide, 0..1 high box.
const GLYPHS = {
  G: [[[0.6, 1], [0, 1], [0, 0], [0.6, 0], [0.6, 0.45], [0.3, 0.45]]],
  U: [[[0, 1], [0, 0], [0.6, 0], [0.6, 1]]],
  N: [[[0, 0], [0, 1], [0.6, 0], [0.6, 1]]],
  S: [[[0.6, 1], [0, 1], [0, 0.5], [0.6, 0.5], [0.6, 0], [0, 0]]],
};
// TRAP: a wall's `along` direction runs to the LEFT of someone standing in
// front of it looking at it (see boxFaces), so text is laid out with u
// DECREASING as you read, or every sign comes out mirrored.
function wallText(b, f, uc, y0, h, text, col, out = 0.35) {
  const adv = h * 0.85, W = adv * text.length - h * 0.25;
  let x = 0;
  for (const ch of text) {
    for (const line of GLYPHS[ch] || []) {
      for (let i = 0; i < line.length - 1; i++) {
        const [ax0, ay0] = line[i], [bx0, by0] = line[i + 1];
        b.line(fp(f, uc + W / 2 - (x + ax0 * h), y0 + ay0 * h, out), fp(f, uc + W / 2 - (x + bx0 * h), y0 + by0 * h, out), col);
      }
    }
    x += adv;
  }
}

// gun: null for an ordinary shop, or { name } for a gun shop: same building,
// but a red neon GUNS sign, and its door is registered in out.shops so the
// player can walk in.
export function shop(world, b, out, ax, az, bx, bz, floors, rng, front = 'n', gun = null) {
  // shops sit right up against the pavement
  const [x0, z0, x1, z1] = snapFront(...shrink(ax, az, bx, bz, 0.8 + rng() * 0.15, rng), ax, az, bx, bz, front, 0.3);
  const g = groundRange(world, x0, z0, x1, z1);
  const col = pick(rng, PAL.shop);
  const wcol = dim(col);
  const base = g.hi, top = base + floors * FLOOR;
  b.box(x0, g.lo, z0, x1, top, z1, col);
  for (let f = 1; f < floors; f++) b.rect(x0, base + f * FLOOR, z0, x1, z1, col);
  const faces = boxFaces(x0, z0, x1, z1);
  const F = faces[front];
  record({ t: 'shop', x0, z0, x1, z1, base, floors, col, front, gun: !!gun });

  // shop front: big display windows either side of a door in the middle bay
  const sg = bays(F.len, 4, 0.6, true);
  const doorU = sg ? sg.start + sg.w * (Math.floor(sg.n / 2) + 0.5) : F.len / 2;
  if (sg) {
    const mid = Math.floor(sg.n / 2);
    for (let i = 0; i < sg.n; i++) {
      const u0 = sg.start + sg.w * i;
      if (i === mid) { door(b, F, u0 + sg.w / 2, base, Math.min(1.8, sg.w - 0.4), 2.4, col); continue; }
      windowRect(b, F, u0 + 0.25, u0 + sg.w - 0.25, base + 0.5, base + 2.7, wcol, false, rng() < 0.08);
    }
  }
  // upstairs: paned windows on every wall
  for (const side of ['n', 's', 'w', 'e']) {
    punched(b, faces[side], base, 1, floors, FLOOR, { bay: 3, ww: 0.5, wh: 0.45, col: wcol, panes: true, odd: side === front }, rng);
  }
  // sloped awning over the shop front + ledge round the rest
  const aw = 1.6;
  b.rect(x0 - 0.9, base + 3.1, z0 - 0.9, x1 + 0.9, z1 + 0.9, col);
  b.line(fp(F, 0, base + 3.4, aw), fp(F, F.len, base + 3.4, aw), col);
  for (let i = 0; i <= 6; i++) { const u = F.len * i / 6; b.line(fp(F, u, base + 3.9, 0), fp(F, u, base + 3.4, aw), col); }
  // sign above the awning
  const sc = gun ? GUN_RED : pick(rng, PAL.sign), sw = gun ? Math.min(F.len * 0.7, 7) : F.len * (0.3 + rng() * 0.25);
  wallBox(b, F, F.len / 2 - sw / 2, F.len / 2 + sw / 2, base + 4.2, base + 5.4, 0, 0.3, sc);
  if (gun) {
    wallText(b, F, F.len / 2, base + 4.4, 0.8, 'GUNS', GUN_NEON);
    door(b, F, doorU, base, 1.8, 2.4, GUN_NEON);                 // the door glows too: this one's open
    const d = fp(F, doorU, base, 1.6);
    out.shops.push({ id: `g${Math.round(d[0])},${Math.round(d[2])}`, name: gun.name, x: d[0], y: d[1], z: d[2], nx: F.n[0], nz: F.n[1] });
  }
  // parapet
  b.rect(x0 + 0.4, top + 0.8, z0 + 0.4, x1 - 0.4, z1 - 0.4, col);
  if (rng() < 0.3) billboard(b, (x0 + x1) / 2, (z0 + z1) / 2, top, Math.min(x1 - x0, 12) * 0.8, true, rng);
  out.colliders.push({ x0, z0, x1, z1, top });
}

const GUN_RED = rgb(0x8a1010), GUN_NEON = rgb(0xff2a2a);

// =====================================================================
// Houses: front door under a porch, paned windows, gable roof, chimney
// =====================================================================
export function house(world, b, out, ax, az, bx, bz, floors, rng, garden, fenceCol, front = 'n') {
  const lw = bx - ax, ld = bz - az;
  const w = Math.min(lw - 3, 8 + rng() * 4), d = Math.min(ld - 3, 7 + rng() * 3);
  // centred on the plot, then slid forward to leave a small front garden
  const fx0 = ax + (lw - w) / 2, fz0 = az + (ld - d) / 2;
  const garden0 = Math.min(2.5 + rng() * 2, ((front === 'n' || front === 's') ? ld - d : lw - w) - 1);
  const [x0, z0, x1, z1] = snapFront(fx0, fz0, fx0 + w, fz0 + d, ax, az, bx, bz, front, garden0);
  const g = groundRange(world, x0, z0, x1, z1);
  const col = pick(rng, PAL.house);
  const wcol = dim(col, 0.7);
  const base = g.hi, fh = 3, top = base + floors * fh;
  const rise = 2.2 + rng() * 1.4;
  b.box(x0, g.lo, z0, x1, top, z1, col);
  b.gable(x0, top, z0, x1, z1, rise, col);
  let chim = null;
  if (rng() < 0.7) {
    const chx = x0 + w * (rng() < 0.5 ? 0.2 : 0.75), chz = z0 + d * 0.3;
    b.box(chx - 0.4, top, chz - 0.4, chx + 0.4, top + rise + 0.8, chz + 0.4, K.chimney);
    chim = [chx, chz, top + rise + 0.8];
  }
  record({ t: 'house', x0, z0, x1, z1, base, floors, rise, col, front, chim });
  const faces = boxFaces(x0, z0, x1, z1);
  const F = faces[front];
  const opts = { bay: 2.8, ww: 0.5, wh: 0.42, col: wcol, panes: true, margin: 0.7 };
  // front: an odd number of bays, so the door takes the middle one and sits
  // exactly in the centre of the wall; upstairs windows line up with the
  // ones below because they share the bay grid
  const fg = bays(F.len, opts.bay, opts.margin, true);
  const doorBay = fg ? Math.floor(fg.n / 2) : -1;
  punched(b, F, base, 0, floors, fh, { ...opts, odd: true, skip: (fl, i) => fl === 0 && i === doorBay }, rng);
  const du = F.len / 2;
  door(b, F, du, base, 1.0, 2.1, col);
  for (const side of ['n', 's', 'w', 'e']) if (side !== front) punched(b, faces[side], base, 0, floors, fh, opts, rng);
  if (rng() < 0.6) {
    // porch over the door on two posts
    wallBox(b, F, du - 1.5, du + 1.5, base + 2.5, base + 2.75, 0, 1.6, col);
    b.line(fp(F, du - 1.4, base, 1.5), fp(F, du - 1.4, base + 2.5, 1.5), col);
    b.line(fp(F, du + 1.4, base, 1.5), fp(F, du + 1.4, base + 2.5, 1.5), col);
  }
  out.colliders.push({ x0, z0, x1, z1, top: top + 2 });
  if (garden) {
    const y = world.height((ax + bx) / 2, (az + bz) / 2) + 0.8;
    b.rect(ax + 0.5, y, az + 0.5, bx - 0.5, bz - 0.5, fenceCol);
  }
  return [x0, z0, x1, z1];          // where the house stands (chunks.js parks a car beside it)
}


// =====================================================================
// Street furniture
// =====================================================================
// Street lamp at (x,z) leaning its arm towards (dx,dz)
export function lamp(b, world, x, z, dx, dz) {
  const y = world.height(x, z);
  const top = y + 7;
  b.line([x, y, z], [x, top, z], K.pole);
  const hx = x + dx * 1.8, hz = z + dz * 1.8;
  b.line([x, top, z], [hx, top + 0.3, hz], K.pole);
  b.line([hx - 0.4 * dz, top + 0.1, hz - 0.4 * dx], [hx + 0.4 * dz, top + 0.1, hz + 0.4 * dx], K.lamp);
  b.line([hx, top + 0.3, hz], [hx, top - 0.1, hz], K.lamp);
}

// Traffic light on a corner, arm over the road in direction (dx,dz)
export function trafficLight(b, out, world, x, z, dx, dz) {
  const y = world.height(x, z);
  const h = 5.5, arm = 3.5;
  b.line([x, y, z], [x, y + h, z], K.pole);
  const ex = x + dx * arm, ez = z + dz * arm;
  b.line([x, y + h, z], [ex, y + h, ez], K.pole);
  b.box(ex - 0.25, y + h - 1.4, ez - 0.25, ex + 0.25, y + h, ez + 0.25, K.pole);
  const lights = [K.red, K.amber, K.green];
  for (let i = 0; i < 3; i++) {
    const ly = y + h - 0.3 - i * 0.4;
    b.rect(ex - 0.15, ly, ez - 0.15, ex + 0.15, ez + 0.15, lights[i]);
  }
  out.colliders.push({ x0: x - 0.3, z0: z - 0.3, x1: x + 0.3, z1: z + 0.3, top: y + h });
}

// Abandoned car shell
export function wreck(b, out, world, x, z, yaw, rng) {
  const y = world.height(x, z) - 0.1;
  const col = pick(rng, PAL.wreck);
  const body = orientedRect(x, z, 1.9, 4.3, yaw);
  b.prism(body, y + 0.25, y + 1.0, col);
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  const cabin = orientedRect(x - fx * 0.3, z - fz * 0.3, 1.6, 2.1, yaw);
  b.prism(cabin, y + 1.0, y + 1.5, col);
  // wheels as stubs
  for (const p of body) b.line([p[0], y, p[1]], [p[0], y + 0.25, p[1]], col);
  out.colliders.push({ ...polyBounds(body), top: y + 1.5 });
}

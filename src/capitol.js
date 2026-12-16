// Government districts: every country's capital has one, built for scale.
//
// world.js decides where (govSite: from the capital's centre, 750 m out
// beside a highway, 280 m wide). This file lays it out, in the site frame
// (u across, 0..280; v along the axis, 0 at the city-centre end, 0..752):
//
//    v   0-40   the forecourt off the city streets
//    v  40-230  the seat of government on its grounds, facing down the mall,
//               with flags and two fountains in front
//    v 240-640  the mall: a central lawn with a long reflecting pool, gravel
//               walks under avenues of trees and gold lamps, flags, and three
//               great ministries down each side facing it
//    v 650-752  a monument in a circle at the far end, on the axis
//
// Rules:
//  - scale first: the seat of government is 190-240 m wide, ministries are
//    110 m long, the monument 50-120 m tall, the whole axis 750 m
//  - one architecture per country (its `style`), for every building in the
//    district: neoclassical (a domed capitol, porticos, an obelisk), gothic
//    (a Westminster-like parliament with a clock tower, a column), brutalist
//    (an inverted ziggurat on pilotis, slab ministries, a concrete needle),
//    beaux-arts (a palace with a glass dome, mansard ministries, a
//    triumphal arch you can drive through), art deco (a stepped tower
//    capitol, a needle) and modernist (twin towers, a dome and a bowl on a
//    plinth, glass slab ministries, a giant flag)
//  - buildings are drawn once in their own frame (front at z = 0 facing -z,
//    centred on x = 0) and placed: turned to face the mall, and scaled
//  - every district varies its style: its own seat-of-government options,
//    each ministry's own, its water and trees, and one of its style's
//    monuments (variantOf)
import { GeoBuilder, SURF, circlePoly, rgb } from './geo.js';
import { lerp, mulberry32, hash32 } from './noise.js';
import * as M from './mansion.js';

const C = {
  stone: rgb(0xf4e6c8), trim: rgb(0xfffaf0), slate: rgb(0x8a8ab8), gold: rgb(0xffd23c), dark: rgb(0x9a8a70),
  sand: rgb(0xe8cf95), concrete: rgb(0xb4b4bc), conDark: rgb(0x78788a), glass: rgb(0x5ce1ff), lamp: rgb(0xfff0b0),
  ivory: rgb(0xf0e6d0), white: rgb(0xf0f4ff), red: rgb(0xff3b3b), leaf: rgb(0x3cdf6a), trunk: rgb(0x8a5a2a), iron: rgb(0x9a9ab0),
};
const FLAG = { gothic: [C.red, C.white, rgb(0x3d6bff)], neoclassical: [C.red, C.white, rgb(0x3d6bff)], brutalist: [C.red, C.gold, C.red],
  beaux: [rgb(0x3d6bff), C.white, C.red], deco: [C.gold, rgb(0x111111), C.gold], modernist: [rgb(0x3cdf6a), C.gold, rgb(0x3d6bff)] };

// ---------------------------------------------------------------- placing
// A frame for drawing a building in its own coordinates (x across, y up,
// z back from its front), collecting items like the site toolkit does
function localT() {
  const list = [];
  const T = {
    list, y0: 0,
    P: (u, y, v) => [u, y, v], W: (u, v) => [u, v],
    aabb: (u0, v0, u1, v1) => ({ x0: Math.min(u0, u1), z0: Math.min(v0, v1), x1: Math.max(u0, u1), z1: Math.max(v0, v1) }),
    col(u0, v0, u1, v1, top, extra = {}) { return { ...T.aabb(u0, v0, u1, v1), top, ...(typeof extra === 'number' ? { bottom: extra } : extra) }; },
    add(it) { list.push(it); return it; },
    at(u, v, draw, cols, extra = {}) { return T.add({ a: [u, v], draw, cols, ...extra }); },
  };
  return T;
}
// A builder that moves every point it's given (into the district) and passes
// it on: everything a GeoBuilder draws goes through line() and tri()
class Xf extends GeoBuilder {
  constructor(inner, fn) { super(); this.inner = inner; this.fn = fn; }
  decals(on) { this.inner.decals(on); }
  line(a, c, col) { this.inner.line(this.fn(a), this.fn(c), col); }
  line2(a, c, ca, cb) { this.inner.line2(this.fn(a), this.fn(c), ca, cb); }
  tri(a, c, d, ma = this.mat, mb = ma, mc = ma) { this.inner.tri(this.fn(a), this.fn(c), this.fn(d), ma, mb, mc); }
}
// Put a building drawn in a local frame into the district at (u, v), its
// front facing `face` (+v: up the mall, +u / -u: across it), scaled by k.
// Turns are quarter turns, so its colliders stay boxes on the world axes.
function place(T, Lt, { u, v, face = '-v', k = 1 }) {
  const rot = { '-v': (x, z) => [x, z], '+v': (x, z) => [-x, -z], '+u': (x, z) => [-z, x], '-u': (x, z) => [z, -x] }[face];
  const UV = (x, z) => { const [du, dv] = rot(x * k, z * k); return [u + du, v + dv]; };
  const y0 = T.y0;
  const fn = (p) => { const [uu, vv] = UV(p[0], p[2]); return T.P(uu, y0 + p[1] * k, vv); };
  for (const it of Lt.list) {
    const out = { a: T.W(...UV(it.a[0], it.a[1])) };
    if (it.draw) out.draw = (b) => it.draw(new Xf(b, fn));
    if (it.cols) out.cols = it.cols.map((c) => {
      const r = T.aabb(...UV(c.x0, c.z0), ...UV(c.x1, c.z1));
      const o = { ...c, ...r, top: y0 + c.top * k };
      if (c.bottom !== undefined) o.bottom = y0 + c.bottom * k;
      return o;
    });
    if (it.spinner) { const p = fn([it.spinner.x, it.spinner.y, it.spinner.z]); out.spinner = { ...it.spinner, x: p[0], y: p[1], z: p[2], r: it.spinner.r * k }; }
    T.add(out);
  }
}

// ---------------------------------------------------------------- small parts
const box = (b, x0, y0, z0, x1, y1, z1, col, solid = true) => b.box(Math.min(x0, x1), y0, Math.min(z0, z1), Math.max(x0, x1), y1, Math.max(z0, z1), col, solid);
function litRect(b, p0, p1, p2, p3) { b.mat = SURF.LIT; b.quad(p0, p1, p2, p3); b.mat = SURF.NONE; }
// a flat pyramid cap on a square of half-width w at height y
function pyramid(b, x, z, w, y, h, col) {
  const c = [[x - w, y, z - w], [x + w, y, z - w], [x + w, y, z + w], [x - w, y, z + w]], ap = [x, y + h, z];
  b.ring(c, col);
  for (let i = 0; i < 4; i++) { b.line(c[i], ap, col); b.tri(c[i], c[(i + 1) % 4], ap); }
}
// windows on a wall frame (mansion.js faces): a grid of lit / unlit panes
function grid(b, T, F, y0, floors, fh, bay, col, lit, wFrac = 0.55, hFrac = 0.55, rnd = Math.random) {
  const n = Math.max(1, Math.floor((F.len - 2) / bay)), w = (F.len - 2) / n;
  for (let f = 0; f < floors; f++) {
    const ya = y0 + f * fh + fh * 0.22, yb = ya + fh * hFrac;
    for (let i = 0; i < n; i++) {
      const a = 1 + w * (i + 0.5), hw = w * wFrac / 2;
      if (rnd() < lit) M.glass(b, T, F, a - hw, a + hw, ya, yb);
      M.rect(b, T, F, a - hw, a + hw, ya, yb, 0.08, col);
    }
  }
}
// a columned portico with steps, entablature and pediment, against a front
// wall at z = 0 from x0 to x1: n columns of height h on a podium
function portico(b, T, x0, x1, n, h, col, rnd) {
  const pod = 1.6, depth = 8, cz = -depth + 1.2;
  for (let k = 0; k < 4; k++) box(b, x0 - 3 + k * 0.4, -0.3, -depth - 4 + k, x1 + 3 - k * 0.4, (k + 1) * pod / 4, 0, col);
  for (let k = 0; k < n; k++) {
    const x = lerp(x0 + 1.2, x1 - 1.2, k / (n - 1));
    b.prism(circlePoly(x, cz, 1.1, 10), pod, pod + 0.5, col);
    b.prism(circlePoly(x, cz, 0.85, 12), pod + 0.5, pod + h - 1, col, true, 2);
    box(b, x - 1.15, pod + h - 1, cz - 1.15, x + 1.15, pod + h, cz + 1.15, col);
  }
  const ey = pod + h;
  box(b, x0 - 0.5, ey, -depth, x1 + 0.5, ey + 2.6, 0, col);
  for (let x = x0; x < x1; x += 0.5) b.line([x, ey + 1.9, -depth - 0.05], [x, ey + 2.2, -depth - 0.05], col);
  const F = { o: [x0 - 0.5, -depth], d: [1, 0], n: [0, -1], len: x1 - x0 + 1 };
  M.pediment(b, T, F, 0, F.len, ey + 2.6, (x1 - x0) * 0.16, 0.05);
  const r = circlePoly(0, 0, 1.1, 14).map(([p, q]) => M.at(T, F, F.len / 2 + p, ey + 2.6 + (x1 - x0) * 0.07 + q, 0.12));
  b.ring(r, C.gold);
}
function trees(T, u, v0, v1, step, kind = 'cone') {
  const y = T.y0;
  for (let v = v0; v <= v1; v += step) {
    T.at(u, v, (b) => {
      const [x, z] = T.W(u, v);
      b.line([x, y, z], [x, y + 3, z], C.trunk);
      if (kind === 'cone') { b.cone(x, y + 2.5, z, 2.8, 4.5, 7, C.leaf); b.cone(x, y + 5.3, z, 2, 3.6, 7, C.leaf); }
      else if (kind === 'round') { M.ball(b, x, y + 5.5, z, 3, C.leaf); b.prism(circlePoly(x, z, 2.6, 8), y + 4, y + 7, C.leaf); }
      else box(b, x - 2.2, y + 3, z - 2.2, x + 2.2, y + 7.4, z + 2.2, C.leaf);     // clipped into cubes
    }, [T.col(u - 0.4, v - 0.4, u + 0.4, v + 0.4, y + 8)]);
  }
}
function flagpole(T, u, v, h, cols) {
  const y = T.y0;
  T.at(u, v, (b) => {
    const [x, z] = T.W(u, v);
    b.prism(circlePoly(x, z, 0.5, 6), y, y + 0.8, C.stone);
    b.line([x, y, z], [x, y + h, z], C.white);
    b.ring(circlePoly(x, z, 0.15, 6).map(([p, q]) => [p, y + h + 0.15, q]), C.gold);
    // the flag, flying along +u, in the country's three colours
    const fl = h * 0.28, fh = fl * 0.6;
    for (let k = 0; k < 9; k++) {
      const yy = y + h - 0.3 - k * fh / 8;
      const col = cols[Math.min(2, Math.floor(k / 3))];
      let prev = [x, yy, z];
      for (let s = 1; s <= 4; s++) { const p = T.P(u + fl * s / 4, yy + Math.sin(s * 1.3) * 0.3, v + Math.sin(s * 1.7) * 0.4); b.line(prev, p, col); prev = p; }
    }
  }, [T.col(u - 0.4, v - 0.4, u + 0.4, v + 0.4, y + h)]);
}
function fountain(T, u, v, R) {
  const y = T.y0, [x, z] = T.W(u, v);
  T.at(u, v, (b) => {
    const basin = circlePoly(x, z, R, 16);
    b.prism(basin, y - 0.2, y + 0.7, C.trim);
    b.decals(true); b.mat = SURF.WATER;
    for (let i = 0; i < 16; i++) b.tri([x, y + 0.55, z], [lerp(basin[i][0], x, 0.05), y + 0.55, lerp(basin[i][1], z, 0.05)], [lerp(basin[(i + 1) % 16][0], x, 0.05), y + 0.55, lerp(basin[(i + 1) % 16][1], z, 0.05)]);
    b.mat = SURF.NONE; b.decals(false);
    b.prism(circlePoly(x, z, 0.8, 8), y, y + 3, C.trim);
    b.prism(circlePoly(x, z, R * 0.4, 12), y + 3, y + 3.5, C.trim);
  }, [T.col(u - R, v - R, u + R, v + R, y + 0.7)], { spinner: { kind: 'fountain', x, y: y + 3.6, z, r: R * 0.85 } });
}

// =====================================================================
// The district
// =====================================================================
// Each district makes its own choices, from its capital's seed (a separate
// stream from the lit windows, so changing one never shifts the other):
// the shape of the water, the trees, three or four ministries a side, the
// seat of government's options for its style, each ministry's own options,
// and which of its style's monuments stands at the far end
export function variantOf(s) {
  const r = mulberry32(hash32(Math.round(s.x0), Math.round(s.z0), 9091));
  const pick = (a) => a[Math.floor(r() * a.length)];
  const B = BUILD[s.style];
  const v = {
    pool: pick(['long', 'twin', 'canal']),
    trees: pick(['cone', 'round', 'clipped']),
    perSide: pick([3, 3, 4]),
    seat: B.vary(r, pick),
    monument: pick(MONUMENTS[s.style]),
  };
  v.ministries = Array.from({ length: v.perSide * 2 }, () => B.varyMinistry(r, pick));
  return v;
}

export function govLayout(T, s, rnd) {
  const style = s.style, flagCols = FLAG[style], V = variantOf(s);
  s.variant = V;
  // the mall: lawns, the water and its coping, avenues of trees, gold lamps, flags
  T.decal(110, 240, 170, 640, SURF.GRASS);
  T.decal(84, 240, 97, 640, SURF.GRASS); T.decal(183, 240, 196, 640, SURF.GRASS);
  const pool = (u0, v0, u1, v1) => { T.decal(u0, v0, u1, v1, SURF.WATER); T.rectLines(u0 - 1, v0 - 1, u1 + 1, v1 + 1, 0.35, C.trim); T.rectLines(u0 - 2, v0 - 2, u1 + 2, v1 + 2, 0.35, C.trim); };
  if (V.pool === 'long') pool(126, 300, 154, 560);
  else if (V.pool === 'twin') { pool(126, 290, 154, 410); pool(126, 470, 154, 590); fountain(T, 140, 440, 9); }
  else {
    pool(135, 260, 145, 410); pool(135, 470, 145, 620);
    T.disc(140, 440, 26, SURF.WATER, 24);
    T.at(140, 440, (b) => { for (const r of [27, 28]) b.ring(circlePoly(0, 0, r, 32).map(([p, q]) => T.P(140 + p, T.y0 + 0.35, 440 + q)), C.trim); });
    fountain(T, 140, 440, 6);
  }
  trees(T, 104, 244, 636, 14, V.trees); trees(T, 176, 244, 636, 14, V.trees);
  for (let v = 254; v <= 626; v += 28) { M.lampPost(T, 99.5, v); M.lampPost(T, 180.5, v); }
  for (let v = 268; v <= 612; v += 56) { flagpole(T, 90, v, 16, flagCols); flagpole(T, 190, v, 16, flagCols); }
  // the grounds round the seat of government, flags and fountains before it
  T.decal(8, 40, 50, 228, SURF.GRASS); T.decal(230, 40, 272, 228, SURF.GRASS);
  for (let k = 0; k < 9; k++) flagpole(T, 60 + k * 20, 232, 22, flagCols);
  fountain(T, 82, 214, 7); fountain(T, 198, 214, 7);
  // the circle at the far end
  T.disc(140, 700, 44, SURF.GRASS, 24);
  T.at(140, 700, (b) => b.ring(circlePoly(0, 0, 46, 32).map(([p, q]) => T.P(140 + p, T.y0 + 0.3, 700 + q)), C.trim));
  // the buildings
  const B = BUILD[style];
  const seat = localT();
  if (style === 'neoclassical') {
    const o = V.seat;
    M.grandHouse(seat, 0, rnd, o);
    place(T, seat, { u: 140, v: 200 + 140 * o.k, face: '+v', k: o.k });
  } else { B.seat(seat, rnd, V.seat); place(T, seat, { u: 140, v: 200, face: '+v' }); }
  const n = V.perSide, W = n === 3 ? 110 : 80, gap = (370 - n * W) / (n - 1);
  for (let i = 0; i < n; i++) {
    const vc = 250 + W / 2 + i * (W + gap);
    [[80, '+u'], [200, '-u']].forEach(([u, face], k) => { const m = localT(); B.ministry(m, W, 62, rnd, V.ministries[i * 2 + k]); place(T, m, { u, v: vc, face }); });
  }
  const mon = localT(); MON[V.monument](mon, rnd); place(T, mon, { u: 140, v: 700, face: '-v' });
  T.pickup(140, 30, 'ammo'); T.pickup(120, 236, 'repair'); T.pickup(160, 650, 'ammo');
}

// =====================================================================
// The architectures. Each draws in its own frame: front at z = 0 facing -z.
// vary(r, pick): the seat's options; varyMinistry(r, pick): one ministry's.
// =====================================================================
const BUILD = {};
const between = (r, a, b) => a + r() * (b - a);

// ---------------------------------------------------------------- neoclassical
// (the seat is mansion.js's house, scaled up: dome or not, 6-10 columns,
// wings or not, three or four floors)
BUILD.neoclassical = {
  vary: (r, pick) => ({ k: between(r, 2.0, 2.6), floors: pick([3, 3, 4]), cols: pick([6, 8, 10]), dome: r() < 0.8, wings: r() < 0.85 }),
  varyMinistry: (r, pick) => ({ floors: pick([3, 4, 4, 5]), portico: pick(['columns', 'columns', 'pilasters']), cols: pick([6, 8]), roof: pick(['hipped', 'hipped', 'flat']) }),
  ministry(T, W, D, rnd, m) {
    const fl = m.floors, top = fl * M.FH, x0 = -W / 2, x1 = W / 2, F = M.faces(x0, 0, x1, D);
    const half = m.cols === 8 ? 16 : 12;
    T.at(0, D / 2, (b) => {
      box(b, x0, -0.5, 0, x1, top, D, C.stone);
      if (m.roof === 'hipped') M.hipped(b, T, x0 + 0.6, 0.6, x1 - 0.6, D - 0.6, top + 0.5, 7, C.slate, Math.round(W / 22));
      for (const dx of [-W * 0.28, W * 0.28]) M.chimney(b, T, dx, D / 2, top + (m.roof === 'hipped' ? 4 : 0.5), 4);
    }, [T.col(x0, 0, x1, D, top + 1)]);
    T.at(0, 0, (b) => {
      if (m.portico === 'columns') {
        M.facade(b, T, F.front, 0, fl, rnd, { skip: (a) => Math.abs(a - W / 2) < half + 1 });
        portico(b, T, -half, half, m.cols, Math.min(top - 2, 16), C.trim, rnd);
      } else {
        const L = F.front.len;
        M.facade(b, T, F.front, 0, fl, rnd, { pilasters: [L / 2 - 14, L / 2 - 7, L / 2, L / 2 + 7, L / 2 + 14] });
        M.pediment(b, T, F.front, L / 2 - 16, L / 2 + 16, top + 0.5, 4.5, 0.7);
      }
    }, m.portico === 'columns' ? [T.col(-half - 1, -12, half + 1, 0, 1.6, { floor: true, stair: true })] : null);
    T.at(0, D, (b) => M.facade(b, T, F.back, 0, fl, rnd));
    T.at(x0, D / 2, (b) => M.facade(b, T, F.left, 0, fl, rnd));
    T.at(x1, D / 2, (b) => M.facade(b, T, F.right, 0, fl, rnd));
  },
};

// ---------------------------------------------------------------- gothic
// gothic bays on a wall frame: buttresses with pinnacles, pointed windows
function gothicFace(b, T, F, floors, fh, col, rnd, pinnacles = true) {
  const top = floors * fh, n = Math.max(1, Math.round(F.len / 5)), w = F.len / n;
  for (let i = 0; i <= n; i++) {
    const a = i * w;
    M.slab(b, T, F, a - 0.45, a + 0.45, 0, top + 1.5, 0, 0.9, col);
    if (pinnacles) { const p = M.at(T, F, a, top + 1.5, 0.45); b.cone(p[0], p[1], p[2], 0.6, 3.2, 4, col); }
  }
  for (let i = 0; i < n; i++) {
    const a = (i + 0.5) * w, hw = w * 0.22;
    for (let f = 0; f < floors; f++) {
      const y0 = f * fh + fh * 0.18, y1 = f * fh + fh * 0.7, ap = y1 + hw * 1.3;
      if (rnd() < 0.55) M.glass(b, T, F, a - hw, a + hw, y0, y1);
      b.line(M.at(T, F, a - hw, y0, 0.08), M.at(T, F, a - hw, y1, 0.08), col);
      b.line(M.at(T, F, a + hw, y0, 0.08), M.at(T, F, a + hw, y1, 0.08), col);
      b.line(M.at(T, F, a - hw, y0, 0.08), M.at(T, F, a + hw, y0, 0.08), col);
      b.line(M.at(T, F, a - hw, y1, 0.08), M.at(T, F, a, ap, 0.08), col);
      b.line(M.at(T, F, a + hw, y1, 0.08), M.at(T, F, a, ap, 0.08), col);
      b.line(M.at(T, F, a, y0, 0.08), M.at(T, F, a, ap, 0.08), col);                 // the mullion
    }
  }
  // the parapet with its crenellations
  M.slab(b, T, F, 0, F.len, top, top + 0.8, 0, 0.5, col);
  for (let a = 0.3; a < F.len - 0.6; a += 1.4) M.rect(b, T, F, a, a + 0.7, top + 0.8, top + 1.5, 0.25, col);
}
function gothicTower(b, x, z, w, h, col, rnd) {
  // a square tower with tall pointed lancets up each face and corner turrets
  box(b, x - w / 2, -0.5, z - w / 2, x + w / 2, h, z + w / 2, col);
  const T = localT();
  const F = M.faces(x - w / 2, z - w / 2, x + w / 2, z + w / 2);
  for (const f of Object.values(F)) {
    const n = Math.max(2, Math.round(w / 4));
    for (let i = 0; i < n; i++) {
      const a = (i + 0.5) * f.len / n, hw = f.len / n * 0.22;
      for (let y = 8; y < h - 8; y += 9) {
        b.line(M.at(T, f, a - hw, y, 0.08), M.at(T, f, a - hw, y + 5.5, 0.08), col);
        b.line(M.at(T, f, a + hw, y, 0.08), M.at(T, f, a + hw, y + 5.5, 0.08), col);
        b.line(M.at(T, f, a - hw, y + 5.5, 0.08), M.at(T, f, a, y + 6.6, 0.08), col);
        b.line(M.at(T, f, a + hw, y + 5.5, 0.08), M.at(T, f, a, y + 6.6, 0.08), col);
        if (rnd() < 0.3) M.glass(b, T, f, a - hw, a + hw, y, y + 5.5);
      }
    }
  }
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    const cx = x + sx * (w / 2 - 1.2), cz = z + sz * (w / 2 - 1.2);
    b.prism(circlePoly(cx, cz, 1.6, 8), h - 4, h + 8, col);
    b.cone(cx, h + 8, cz, 1.9, 5, 8, col);
    b.line([cx, h + 13, cz], [cx, h + 14.5, cz], C.gold);
  }
  for (let a = -w / 2; a < w / 2 - 0.5; a += 1.5) for (const dz of [-w / 2, w / 2]) box(b, x + a, h, z + dz - 0.3, x + a + 0.75, h + 1, z + dz + 0.3, col, false);
}
// the clock tower: shaft to `h`, then the clock stage, belfry and spire
function clockTower(b, x, z, h, col) {
  box(b, x - 6, -0.5, z - 6, x + 6, h, z + 6, col);
  for (let y = 6; y < h - 2; y += 7) for (const [dx, dz] of [[-6.05, 0], [6.05, 0], [0, -6.05], [0, 6.05]]) b.line([x + dx - (dz ? 2 : 0), y, z + dz - (dx ? 2 : 0)], [x + dx + (dz ? 2 : 0), y, z + dz + (dx ? 2 : 0)], col);
  const c = h + 5.5;
  box(b, x - 7, h, z - 7, x + 7, h + 11, z + 7, col);
  for (const [dx, dz] of [[0, -7.05], [0, 7.05], [-7.05, 0], [7.05, 0]]) {
    const P = (p, q) => [x + dx + (dz ? p : 0), c + q, z + dz + (dx ? p : 0)];
    const rim = circlePoly(0, 0, 3.6, 20).map(([p, q]) => P(p, q));
    b.mat = SURF.LIT; for (let i = 0; i < 20; i++) b.tri(P(0, 0), rim[i], rim[(i + 1) % 20]); b.mat = SURF.NONE;
    b.ring(rim, C.gold); b.ring(circlePoly(0, 0, 3.9, 20).map(([p, q]) => P(p, q)), C.gold);
    b.line(P(0, 0), P(0, 2.6), C.dark); b.line(P(0, 0), P(1.8, -0.6), C.dark);
  }
  const bt = h + 11;
  box(b, x - 6, bt, z - 6, x + 6, bt + 8, z + 6, col, false);                     // the belfry
  for (let a = -4; a <= 4; a += 4) for (const s of [-6.05, 6.05]) { b.line([x + a - 1.2, bt + 1, z + s], [x + a - 1.2, bt + 6, z + s], col); b.line([x + a + 1.2, bt + 1, z + s], [x + a + 1.2, bt + 6, z + s], col); b.line([x + a - 1.2, bt + 6, z + s], [x + a, bt + 7.4, z + s], col); b.line([x + a + 1.2, bt + 6, z + s], [x + a, bt + 7.4, z + s], col); }
  pyramid(b, x, z, 6.2, bt + 8, 17, C.slate);
  for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { b.prism(circlePoly(x + sx * 5.5, z + sz * 5.5, 0.8, 6), bt + 8, bt + 13, col); b.cone(x + sx * 5.5, bt + 13, z + sz * 5.5, 0.9, 3, 6, C.gold); }
  b.line([x, bt + 25, z], [x, bt + 28, z], C.gold);
}
BUILD.gothic = {
  // which end the clock tower stands at, how long and tall, the great tower, the spire
  vary: (r, pick) => ({ W: pick([170, 200, 230]), floors: pick([3, 3, 4]), rise: between(r, 9, 14), end: pick([-1, 1]), great: r() < 0.8, greatH: between(r, 80, 110), clockH: between(r, 50, 66), spire: r() < 0.7 }),
  varyMinistry: (r, pick) => ({ floors: pick([3, 4, 4, 5]), gables: pick([2, 3, 4]), turrets: r() < 0.7 }),
  seat(T, rnd, o) {
    const W = o.W, D = 34, fh = 6, floors = o.floors, top = floors * fh, col = C.sand;
    const F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, col);
      b.gable(-W / 2, top + 0.8, 0, W / 2, D, o.rise, C.slate);
      for (let x = -W / 2 + 4; x < W / 2; x += 3) b.line([x, top + o.rise + 0.8, D / 2], [x, top + o.rise + 2, D / 2], C.iron);   // iron cresting
    }, [T.col(-W / 2, 0, W / 2, D, top + o.rise)]);
    T.at(0, 0, (b) => gothicFace(b, T, F.front, floors, fh, col, rnd));
    T.at(0, D, (b) => gothicFace(b, T, F.back, floors, fh, col, rnd));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => gothicFace(b, T, F[s], floors, fh, col, rnd));
    // the great tower at one end, the clock tower at the other, a lantern spire in the middle
    if (o.great) {
      const gx = -o.end * (W / 2 - 12);
      T.at(gx, D / 2, (b) => gothicTower(b, gx, D / 2, 24, o.greatH, col, rnd), [T.col(gx - 12, D / 2 - 12, gx + 12, D / 2 + 12, o.greatH + 14)]);
    }
    const cx = o.end * (W / 2 + 10);
    T.at(cx, 14, (b) => clockTower(b, cx, 14, o.clockH, col), [T.col(cx - 7, 7, cx + 7, 21, o.clockH + 19)]);
    if (o.spire) T.at(0, D / 2, (b) => {
      b.prism(circlePoly(0, D / 2, 4.5, 8), top + 8, top + 26, col, true, 2);
      b.cone(0, top + 26, D / 2, 4.8, 20, 8, col);
      b.line([0, top + 46, D / 2], [0, top + 49, D / 2], C.gold);
    });
  },
  ministry(T, W, D, rnd, m) {
    const fh = 5, floors = m.floors, top = floors * fh, col = C.sand, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, col);
      b.gable(-W / 2, top + 0.8, 0, W / 2, D, 9, C.slate);
      // gables on the front, turrets on the front corners
      for (let k = 0; k < m.gables; k++) {
        const x = lerp(-W / 2, W / 2, (k + 0.5) / m.gables), gw = Math.min(7, W / m.gables / 2 - 1);
        const l = [x - gw, top + 0.8, 0], r = [x + gw, top + 0.8, 0], t = [x, top + 9, 0];
        b.ring([l, r, t], col); b.tri(l, r, t); b.line(t, [x, top + 9, D / 2], C.slate);
      }
      if (m.turrets) for (const x of [-W / 2, W / 2]) { b.prism(circlePoly(x, 0, 3, 8), -0.5, top + 5, col); b.cone(x, top + 5, 0, 3.3, 8, 8, C.slate); b.line([x, top + 13, 0], [x, top + 14.5, 0], C.gold); }
    }, [T.col(-W / 2 - 3, -3, W / 2 + 3, D, top + 9)]);
    T.at(0, 0, (b) => gothicFace(b, T, F.front, floors, fh, col, rnd, false));
    T.at(0, D, (b) => gothicFace(b, T, F.back, floors, fh, col, rnd, false));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => gothicFace(b, T, F[s], floors, fh, col, rnd, false));
  },
};

// ---------------------------------------------------------------- brutalist
// deep concrete fins and floor slabs on a wall frame, recessed glass behind
function brutalFace(b, T, F, y0, floors, fh, rnd, fin = 3) {
  const top = y0 + floors * fh;
  for (let f = 0; f <= floors; f++) M.slab(b, T, F, 0, F.len, y0 + f * fh - 0.25, y0 + f * fh + 0.25, 0, 1.2, C.concrete);
  for (let a = 0; a <= F.len + 0.01; a += fin) M.slab(b, T, F, a - 0.25, a + 0.25, y0, top, 0, 1.2, C.concrete);
  for (let f = 0; f < floors; f++) for (let a = 0; a + fin <= F.len + 0.01; a += fin) if (rnd() < 0.3) M.glass(b, T, F, a + 0.3, a + fin - 0.3, y0 + f * fh + 0.5, y0 + (f + 1) * fh - 0.5);
}
BUILD.brutalist = {
  // how many tiers and how far each steps out, what crowns it, service towers
  vary: (r, pick) => ({ tiers: pick([3, 4, 5]), step: between(r, 6, 11), crown: pick(['drum', 'drum', 'pyramid', 'none']), cores: pick([0, 2, 2]) }),
  varyMinistry: (r, pick) => ({ floors: pick([4, 5, 6, 7, 8]), lift: between(r, 5, 10), fin: pick([2.5, 3, 4]), cores: r() < 0.75 }),
  seat(T, rnd, o) {
    // an inverted ziggurat on great pilotis, crowned by a drum for the
    // chamber (or a stepped pyramid), service towers, a cantilevered canopy
    T.at(0, 25, (b) => { for (const x of [-30, -10, 10, 30]) for (const z of [12, 38]) box(b, x - 2.2, -0.5, z - 2.2, x + 2.2, 9, z + 2.2, C.concrete); },
      [-30, -10, 10, 30].flatMap((x) => [12, 38].map((z) => T.col(x - 2.2, z - 2.2, x + 2.2, z + 2.2, 9))));
    for (let k = 0; k < o.tiers; k++) {
      const hw = 36 + k * o.step, z0 = 4 - k * 3, z1 = 46 + k * 3, y0 = 9 + k * 7, F = M.faces(-hw, z0, hw, z1);
      T.at(0, z0, (b) => {
        box(b, -hw, y0, z0, hw, y0 + 7, z1, C.concrete);
        b.quad([-hw, y0, z0], [hw, y0, z0], [hw, y0, z1], [-hw, y0, z1]);           // the overhang's underside
        for (const f of Object.values(F)) brutalFace(b, T, f, y0, 2, 3.5, rnd);
      }, [T.col(-hw, z0, hw, z1, y0 + 7, { bottom: y0 })]);
    }
    const tt = 9 + o.tiers * 7, outer = 36 + (o.tiers - 1) * o.step;
    T.at(0, 25, (b) => {
      if (o.crown === 'drum') {
        b.prism(circlePoly(0, 25, 22, 24), tt, tt + 12, C.concrete, true, 1);
        for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; b.line([Math.cos(a) * 22.6, tt, 25 + Math.sin(a) * 22.6], [Math.cos(a) * 22.6, tt + 12, 25 + Math.sin(a) * 22.6], C.conDark); }
        b.prism(circlePoly(0, 25, 23.5, 24), tt + 12, tt + 13.5, C.concrete);
      } else if (o.crown === 'pyramid') {
        for (let k = 0; k < 4; k++) box(b, -24 + k * 5, tt + k * 4, 25 - 18 + k * 4, 24 - k * 5, tt + (k + 1) * 4, 25 + 18 - k * 4, C.concrete);
      }
      box(b, -20, 8, -16, 20, 9.6, 4, C.concrete);                                  // the canopy
      if (o.cores) for (const x of [-outer - 14, outer + 14]) {
        box(b, x - 5, -0.5, 18, x + 5, tt + 22, 30, C.concrete);
        for (let y = 4; y < tt + 20; y += 3) b.line([x - 0.5, y, 17.9], [x - 0.5, y + 2, 17.9], C.lamp);
      }
    }, [T.col(-22, 3, 22, 47, tt + (o.crown === 'none' ? 0 : 13.5)), ...(o.cores ? [-1, 1].map((s) => T.col(s * (outer + 14) - 5, 18, s * (outer + 14) + 5, 30, tt + 22)) : [])]);
  },
  ministry(T, W, D, rnd, m) {
    // a long slab raised on pilotis, a deep grid, stair cores at the ends
    const lift = m.lift, floors = m.floors, fh = 3.6, top = lift + floors * fh, z0 = 12, z1 = D - 6, F = M.faces(-W / 2, z0, W / 2, z1);
    const cols = [T.col(-W / 2, z0, W / 2, z1, top, { bottom: lift })];
    if (m.cores) for (const s of [-1, 1]) cols.push(T.col(s < 0 ? -W / 2 - 8 : W / 2, (z0 + z1) / 2 - 4, s < 0 ? -W / 2 : W / 2 + 8, (z0 + z1) / 2 + 4, top + 6));
    T.at(0, (z0 + z1) / 2, (b) => {
      for (let x = -W / 2 + 4; x <= W / 2 - 4; x += 10) for (const z of [z0 + 4, z1 - 4]) box(b, x - 1, -0.5, z - 1, x + 1, lift, z + 1, C.concrete);
      box(b, -W / 2, lift, z0, W / 2, top, z1, C.concrete);
      b.quad([-W / 2, lift, z0], [W / 2, lift, z0], [W / 2, lift, z1], [-W / 2, lift, z1]);   // its underside
      if (m.cores) for (const x of [-W / 2 - 4, W / 2 + 4]) box(b, x - 4, -0.5, (z0 + z1) / 2 - 4, x + 4, top + 6, (z0 + z1) / 2 + 4, C.conDark);
    }, cols);
    T.at(0, z0, (b) => brutalFace(b, T, F.front, lift, floors, fh, rnd, m.fin));
    T.at(0, z1, (b) => brutalFace(b, T, F.back, lift, floors, fh, rnd, m.fin));
  },
};

// ---------------------------------------------------------------- beaux-arts
// a mansard roof over a (x, z) rectangle: steep sides, a flat top, round dormers
function mansard(b, x0, z0, x1, z1, y, h, col, dormer = 4.5) {
  const k = Math.min(3.2, (x1 - x0) / 4, (z1 - z0) / 4);
  const lo = [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], hi = [[x0 + k, y + h, z0 + k], [x1 - k, y + h, z0 + k], [x1 - k, y + h, z1 - k], [x0 + k, y + h, z1 - k]];
  b.ring(lo, col); b.ring(hi, col);
  for (let i = 0; i < 4; i++) { b.line(lo[i], hi[i], col); b.quad(lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]); }
  b.quad(...hi);
  for (const [za, zb] of [[z0, z0 + k], [z1, z1 - k]]) {
    for (let x = x0 + dormer; x < x1 - dormer / 2; x += dormer) {
      const c = [x, y + h * 0.45, (za * 0.55 + zb * 0.45)];
      const ring = circlePoly(0, 0, 0.6, 10).map(([p, q]) => [c[0] + p, c[1] + q, c[2]]);
      b.mat = SURF.LIT; for (let i = 0; i < 10; i++) b.tri(c, ring[i], ring[(i + 1) % 10]); b.mat = SURF.NONE;
      b.ring(ring, C.trim);
    }
  }
}
BUILD.beaux = {
  // how long, what crowns the centre (a glass dome, a tall square cupola,
  // or a towering mansard), pavilions at the ends or not
  vary: (r, pick) => ({ W: pick([150, 180, 210]), crown: pick(['glass', 'glass', 'cupola', 'mansard']), pavilions: r() < 0.8 }),
  varyMinistry: (r, pick) => ({ floors: pick([5, 6, 6, 7]), balconies: pick([[2, 5], [2, 5], [2], [2, 4]]), dormer: pick([3.8, 4.5, 5.5]) }),
  seat(T, rnd, o) {
    const W = o.W, D = 40, top = 3 * M.FH, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => { box(b, -W / 2, -0.5, 0, W / 2, top, D, C.stone); mansard(b, -W / 2, 0, W / 2, D, top + 0.5, 7, C.slate); }, [T.col(-W / 2, 0, W / 2, D, top + 7)]);
    T.at(0, 0, (b) => M.facade(b, T, F.front, 0, 3, rnd, { skip: (a) => Math.abs(a - W / 2) < 22, pilasters: Array.from({ length: Math.floor(W / 10) }, (_, i) => 5 + i * 10) }));
    T.at(0, D, (b) => M.facade(b, T, F.back, 0, 3, rnd, { french: true }));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => M.facade(b, T, F[s], 0, 3, rnd));
    if (o.pavilions) for (const sx of [-1, 1]) {
      const x = sx * (W / 2 - 10);
      T.at(x, D / 2, (b) => { box(b, x - 11, -0.5, -3, x + 11, top + 4.5, D + 3, C.stone); mansard(b, x - 11, -3, x + 11, D + 3, top + 5, 11, C.slate, 5); }, [T.col(x - 11, -3, x + 11, D + 3, top + 16)]);
    }
    T.at(0, D / 2, (b) => {
      box(b, -22, -0.5, -8, 22, top + 9, D + 4, C.stone);
      const Fc = M.faces(-22, -8, 22, D + 4);
      M.facade(b, T, Fc.front, 0, 4, rnd, { balustrade: false, pilasters: [2, 11, 18, 26, 33, 42], skip: (a, f) => f === 0 && Math.abs(a - 22) < 7 });
      const y = top + 9.5;
      if (o.crown === 'glass') {
        // the glass dome: gold ribs, rings, a lantern
        const R = 21, n = 24, rings = [];
        for (let k = 0; k <= 7; k++) { const t = k / 7 * Math.PI / 2; rings.push(circlePoly(0, D / 2, Math.max(1.6, R * Math.cos(t)), n).map(([x, z]) => [x, y + R * 0.85 * Math.sin(t), z])); }
        for (let k = 0; k < rings.length; k++) {
          b.ring(rings[k], C.glass);
          if (k) for (let i = 0; i < n; i++) { b.line(rings[k - 1][i], rings[k][i], i % 2 ? C.glass : C.gold); if (k < 3 && i % 3 === 0) { b.mat = SURF.LIT; b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % n], rings[k][(i + 1) % n], rings[k][i]); b.mat = SURF.NONE; } else b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % n], rings[k][(i + 1) % n], rings[k][i]); }
        }
        b.prism(circlePoly(0, D / 2, 1.7, 8), y + R * 0.85, y + R * 0.85 + 4, C.gold, true, 2);
        b.cone(0, y + R * 0.85 + 4, D / 2, 2, 2.5, 8, C.gold);
      } else if (o.crown === 'cupola') {
        // a square dome on a drum, a lantern, a gold finial
        box(b, -14, y, D / 2 - 14, 14, y + 8, D / 2 + 14, C.stone);
        mansard(b, -15, D / 2 - 15, 15, D / 2 + 15, y + 8, 16, C.slate, 6);
        box(b, -3, y + 24, D / 2 - 3, 3, y + 29, D / 2 + 3, C.stone);
        pyramid(b, 0, D / 2, 3.4, y + 29, 5, C.gold);
        b.line([0, y + 34, D / 2], [0, y + 37, D / 2], C.gold);
      } else mansard(b, -22, -8, 22, D + 4, y, 16, C.slate, 4);
      // the grand entrance: three tall arched doors
      for (const x of [-7, 0, 7]) {
        let prev = [x - 2.2, 5.5, -8.05];
        for (let i = 1; i <= 8; i++) { const a = Math.PI * (1 - i / 8), p = [x + Math.cos(a) * 2.2, 5.5 + Math.sin(a) * 2.2, -8.05]; b.line(prev, p, C.gold); prev = p; }
        b.line([x - 2.2, 0, -8.05], [x - 2.2, 5.5, -8.05], C.gold); b.line([x + 2.2, 0, -8.05], [x + 2.2, 5.5, -8.05], C.gold);
        litRect(b, [x - 2.1, 0.1, -8.07], [x + 2.1, 0.1, -8.07], [x + 2.1, 5.4, -8.07], [x - 2.1, 5.4, -8.07]);
      }
    }, [T.col(-22, -8, 22, D + 4, top + 9.5)]);
  },
  ministry(T, W, D, rnd, m) {
    // a Haussmann block: dressed stone, iron balconies, a mansard with
    // dormers and rows of chimney pots
    const fh = 3.6, floors = m.floors, top = floors * fh, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, C.ivory);
      mansard(b, -W / 2, 0, W / 2, D, top + 0.4, 6, C.slate, m.dormer);
      for (let x = -W / 2 + 10; x < W / 2 - 5; x += 18) { box(b, x - 1.6, top + 3, D / 2 - 0.8, x + 1.6, top + 8.5, D / 2 + 0.8, C.ivory); for (let k = 0; k < 4; k++) b.prism(circlePoly(x - 1.2 + k * 0.8, D / 2, 0.18, 6), top + 8.5, top + 9.3, rgb(0xb07050)); }
    }, [T.col(-W / 2, 0, W / 2, D, top + 6)]);
    for (const [side, a] of [['front', 0], ['back', D]]) {
      T.at(0, a, (b) => {
        const f = F[side];
        for (let k = 1; k * 0.6 < fh - 0.4; k++) b.line(M.at(T, f, 0, k * 0.6, 0.04), M.at(T, f, f.len, k * 0.6, 0.04), C.dark);
        grid(b, T, f, fh, floors - 1, fh, 3.2, C.ivory, 0.5, 0.42, 0.68, rnd);
        for (const fl of m.balconies) {
          if (fl >= floors) continue;
          const y = fl * fh + 0.1;
          M.slab(b, T, f, 0, f.len, y - 0.2, y, 0, 0.7, C.ivory);
          b.line(M.at(T, f, 0, y + 1, 0.7), M.at(T, f, f.len, y + 1, 0.7), C.iron);
          for (let u = 0.2; u < f.len; u += 0.4) b.line(M.at(T, f, u, y, 0.7), M.at(T, f, u, y + 1, 0.7), C.iron);
        }
        M.slab(b, T, f, -0.4, f.len + 0.4, top - 0.2, top + 0.4, 0, 0.6, C.ivory);
      });
    }
  },
};

// ---------------------------------------------------------------- art deco
// deco piers: slim vertical slabs up a face, glass between, a gold band at the top
function decoFace(b, T, F, y0, y1, step, rnd, gold = true) {
  for (let a = 0; a <= F.len + 0.01; a += step) M.slab(b, T, F, a - 0.35, a + 0.35, y0, y1 + 0.6, 0, 0.7, C.ivory);
  for (let a = 0; a + step <= F.len + 0.01; a += step) for (let y = y0 + 1; y < y1 - 3; y += 4) if (rnd() < 0.4) M.glass(b, T, F, a + 0.5, a + step - 0.5, y, y + 2.6);
  if (gold) { b.line(M.at(T, F, 0, y1 - 0.6, 0.75), M.at(T, F, F.len, y1 - 0.6, 0.75), C.gold); b.line(M.at(T, F, 0, y1 - 1.2, 0.75), M.at(T, F, F.len, y1 - 1.2, 0.75), C.gold); }
}
BUILD.deco = {
  // how wide the base, how tall the tower and in how many setbacks, what caps it
  vary: (r, pick) => ({ W: pick([130, 150, 170]), height: between(r, 80, 125), stages: pick([2, 3, 3, 4]), cap: pick(['dome', 'dome', 'spire', 'crown']) }),
  varyMinistry: (r, pick) => ({ floors: pick([5, 6, 7, 8]), crown: pick([0, 1, 2, 2]), pier: pick([2.5, 3, 3.5, 4]) }),
  seat(T, rnd, o) {
    const W = o.W, D = 60, base = 16;
    const F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => box(b, -W / 2, -0.5, 0, W / 2, base, D, C.ivory), [T.col(-W / 2, 0, W / 2, D, base)]);
    for (const s of ['front', 'back', 'left', 'right']) {
      const [u, v] = { front: [0, 0], back: [0, D], left: [-W / 2, D / 2], right: [W / 2, D / 2] }[s];
      T.at(u, v, (b) => decoFace(b, T, F[s], 0, base, 4, rnd));
    }
    // the tower in setbacks: the first stage takes over half the height,
    // each step in takes a share of the rest
    const stages = [], H = o.height;
    let y0 = base, w = 30;
    for (let k = 0; k < o.stages; k++) {
      const y1 = k === 0 ? base + (H - base) * 0.55 : y0 + (H - base) * 0.45 / (o.stages - 1);
      stages.push([w, y0, k === o.stages - 1 ? H : y1]);
      y0 = y1; w -= 6;
    }
    const capTop = o.cap === 'dome' ? H + 12 : o.cap === 'spire' ? H + 30 : H + 8;
    T.at(0, D / 2, (b) => {
      for (const [w2, ya, yb] of stages) {
        box(b, -w2 / 2, ya, D / 2 - w2 / 2, w2 / 2, yb, D / 2 + w2 / 2, C.ivory);
        const Fs = M.faces(-w2 / 2, D / 2 - w2 / 2, w2 / 2, D / 2 + w2 / 2);
        for (const f of Object.values(Fs)) decoFace(b, T, f, ya, yb, 3.5, rnd);
      }
      const tw = stages[stages.length - 1][0];
      if (o.cap === 'dome') {
        const R = tw * 0.42, rings = [];
        for (let k = 0; k <= 6; k++) { const t = k / 6 * Math.PI / 2; rings.push(circlePoly(0, D / 2, Math.max(0.6, R * Math.cos(t)), 16).map(([x, z]) => [x, H + R * Math.sin(t), z])); }
        for (let k = 0; k < rings.length; k++) { b.ring(rings[k], C.gold); if (k) for (let i = 0; i < 16; i++) { b.line(rings[k - 1][i], rings[k][i], C.gold); b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % 16], rings[k][(i + 1) % 16], rings[k][i]); } }
        b.prism(circlePoly(0, D / 2, 0.8, 6), H + R, H + R + 3, C.gold);
        b.line([0, H + R + 3, D / 2], [0, H + R + 5, D / 2], C.gold); b.line([0, H + R + 4, D / 2], [1.2, H + R + 5.5, D / 2], C.gold);
      } else if (o.cap === 'spire') {
        pyramid(b, 0, D / 2, tw / 2 - 1, H, 30, C.gold);
      } else {
        // a stepped crown of gold-edged blocks
        for (let k = 0; k < 3; k++) { const s = tw / 2 - 2 - k * 2.5; box(b, -s, H + k * 2.7, D / 2 - s, s, H + (k + 1) * 2.7, D / 2 + s, C.ivory); b.ring([[-s, H + (k + 1) * 2.7, D / 2 - s], [s, H + (k + 1) * 2.7, D / 2 - s], [s, H + (k + 1) * 2.7, D / 2 + s], [-s, H + (k + 1) * 2.7, D / 2 + s]], C.gold); }
      }
      // a gold-framed entrance in the base
      for (const x of [-6, 0, 6]) { b.ring([[x - 2, 0.1, -0.1], [x + 2, 0.1, -0.1], [x + 2, 8, -0.1], [x - 2, 8, -0.1]], C.gold); litRect(b, [x - 1.9, 0.2, -0.12], [x + 1.9, 0.2, -0.12], [x + 1.9, 7.9, -0.12], [x - 1.9, 7.9, -0.12]); }
    }, [T.col(-15, D / 2 - 15, 15, D / 2 + 15, capTop)]);
  },
  ministry(T, W, D, rnd, m) {
    const floors = m.floors, fh = 3.8, top = floors * fh, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, C.ivory);
      let y = top;
      for (let k = 0; k < m.crown; k++) { const s = (k + 1) * 0.25; box(b, -W / 2 + W * s / 2, y, D * s, W / 2 - W * s / 2, y + 5 - k, D * (1 - s), C.ivory); y += 5 - k; }
      b.line([-W / 8, y + 0.1, D / 2], [W / 8, y + 0.1, D / 2], C.gold);
    }, [T.col(-W / 2, 0, W / 2, D, top + 9)]);
    for (const [side, a] of [['front', 0], ['back', D]]) T.at(0, a, (b) => decoFace(b, T, F[side], 0, top, m.pier, rnd));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => decoFace(b, T, F[s], 0, top, m.pier, rnd, false));
  },
};

// ---------------------------------------------------------------- modernist
function ribbonFace(b, T, F, y0, floors, fh, rnd) {
  for (let f = 0; f <= floors; f++) b.line(M.at(T, F, 0, y0 + f * fh, 0.06), M.at(T, F, F.len, y0 + f * fh, 0.06), C.white);
  for (let a = 0; a <= F.len + 0.01; a += 1.6) b.line(M.at(T, F, a, y0, 0.06), M.at(T, F, a, y0 + floors * fh, 0.06), C.glass);
  for (let f = 0; f < floors; f++) for (let a = 0; a + 1.6 <= F.len; a += 1.6) if (rnd() < 0.08) M.glass(b, T, F, a + 0.1, a + 1.5, y0 + f * fh + 0.3, y0 + (f + 1) * fh - 0.3);
}
// a dome (up) or a bowl (an upturned dome on a stem) on a roof at height y
function domeOrBowl(b, x, z, y, kind) {
  const rings = [], n = 22;
  if (kind === 'dome') for (let k = 0; k <= 6; k++) { const t = k / 6 * Math.PI / 2; rings.push(circlePoly(x, z, Math.max(0.8, 18 * Math.cos(t)), n).map(([p, q]) => [p, y + 12 * Math.sin(t), q])); }
  else {
    // the bowl sits on a broad drum, not balanced on a stem
    b.prism(circlePoly(x, z, 11, 16), y, y + 3, C.white);
    for (let k = 0; k <= 6; k++) { const t = k / 6; rings.push(circlePoly(x, z, lerp(11, 26, Math.sin(t * Math.PI / 2)), n).map(([p, q]) => [p, y + 3 + 12 * t * t, q])); }
  }
  for (let k = 0; k < rings.length; k++) { b.ring(rings[k], C.white); if (k) for (let i = 0; i < n; i++) { b.line(rings[k - 1][i], rings[k][i], C.white); b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % n], rings[k][(i + 1) % n], rings[k][i]); } }
}
BUILD.modernist = {
  // how long the plinth, what sits on its roof, twin towers or one or none
  vary: (r, pick) => ({ W: pick([180, 200, 230]), roofs: pick([['dome', 'bowl'], ['bowl', 'dome'], ['dome', 'dome'], ['bowl', null]]), towers: pick(['twin', 'twin', 'single', 'none']), floors: pick([22, 28, 34]) }),
  varyMinistry: (r, pick) => ({ floors: pick([8, 10, 12, 14]), lift: between(r, 3, 6), fins: r() < 0.6 }),
  seat(T, rnd, o) {
    // a long low plinth you can walk up onto, domes or bowls on its roof,
    // and behind it the towers
    const W = o.W, D = 60, H = 10;
    const F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, H, D, C.white);
      for (const f of Object.values(F)) { b.line(M.at(T, f, 0, 3, 0.06), M.at(T, f, f.len, 3, 0.06), C.glass); M.glass(b, T, f, 1, f.len - 1, 3.2, 7.5); }
    }, [T.col(-W / 2, 0, W / 2, D, H, { floor: true })]);
    // a ramp of steps up the front to the roof
    for (let k = 0; k < 24; k++) {
      const z = -24 + k, top = (k + 1) * H / 24;
      T.at(0, z + 0.5, (b) => { box(b, -8, -0.3, z, 8, top, z + 1, C.white); }, [T.col(-8, z, 8, z + 1, top, { floor: true, stair: true })]);
    }
    o.roofs.forEach((kind, i) => {
      if (!kind) return;
      const x = (i ? 1 : -1) * W * 0.22, R = kind === 'dome' ? 18 : 28;
      T.at(x, D / 2, (b) => domeOrBowl(b, x, D / 2, H, kind), [T.col(x - R, D / 2 - R, x + R, D / 2 + R, H + 15)]);
    });
    const fh = 3.2, th = o.floors * fh;
    const slabs = o.towers === 'twin' ? [[-30, -4], [4, 30]] : o.towers === 'single' ? [[-20, 20]] : [];
    for (const [x0, x1] of slabs) {
      const z0 = D + 6, z1 = D + 18, Ft = M.faces(x0, z0, x1, z1);
      T.at((x0 + x1) / 2, z0, (b) => {
        box(b, x0, -0.5, z0, x1, th, z1, C.white);
        ribbonFace(b, T, Ft.front, 0, o.floors, fh, rnd); ribbonFace(b, T, Ft.back, 0, o.floors, fh, rnd);
        for (const f of [Ft.left, Ft.right]) M.slab(b, T, f, 0, f.len, 0, th, 0, 0.3, C.white);
      }, [T.col(x0, z0, x1, z1, th)]);
    }
    if (o.towers === 'twin') { const b0 = Math.round(o.floors * 0.45) * fh; T.at(0, D + 12, (b) => box(b, -4, b0, D + 7, 4, b0 + 3 * fh, D + 17, C.white), [T.col(-4, D + 7, 4, D + 17, b0 + 3 * fh, { bottom: b0 })]); }
  },
  ministry(T, W, D, rnd, m) {
    // a glass slab on pilotis, sun-shade fins on the front on some.
    // Rule: it must visibly stand on something - square columns you'd trust,
    // a glazed lobby and a stair core at ground level carrying it, and a
    // solid underside (an open box would show its insides from below)
    const lift = m.lift, fl = m.floors, fh = 3.3, z0 = 22, z1 = 40, top = lift + fl * fh, F = M.faces(-W / 2, z0, W / 2, z1);
    const lobby = M.faces(-W / 4, z0 + 5, W / 4, z1 - 5);
    T.at(0, (z0 + z1) / 2, (b) => {
      for (let x = -W / 2 + 4; x <= W / 2 - 4; x += 8) for (const z of [z0 + 2.5, z1 - 2.5]) box(b, x - 0.75, -0.5, z - 0.75, x + 0.75, lift, z + 0.75, C.white);
      box(b, -W / 4, -0.5, z0 + 5, W / 4, lift, z1 - 5, C.white);
      M.glass(b, T, lobby.front, 0.6, lobby.front.len - 0.6, 0.3, lift - 0.4);
      M.glass(b, T, lobby.back, 0.6, lobby.back.len - 0.6, 0.3, lift - 0.4);
      box(b, W / 2 - 11, -0.5, z0 + 4, W / 2 - 4, top + 3, z1 - 4, C.white);                  // the stair core, up through the roof
      box(b, -W / 2, lift, z0, W / 2, top, z1, C.white);
      b.quad([-W / 2, lift, z0], [W / 2, lift, z0], [W / 2, lift, z1], [-W / 2, lift, z1]);   // the slab's underside
      M.slab(b, T, F.front, -0.3, F.len + 0.3, lift - 0.6, lift, 0, 0.5, C.white, false);
    }, [T.col(-W / 2, z0, W / 2, z1, top, { bottom: lift }), T.col(-W / 4, z0 + 5, W / 4, z1 - 5, lift), T.col(W / 2 - 11, z0 + 4, W / 2 - 4, z1 - 4, top + 3)]);
    T.at(0, z0, (b) => {
      ribbonFace(b, T, F.front, lift, fl, fh, rnd);
      // sun-shade fins: real fins standing off the glass, joined to it
      if (m.fins) for (let a = 0; a <= F.len + 0.01; a += 1.6) M.slab(b, T, F.front, a - 0.1, a + 0.1, lift, top, 0, 0.9, C.white);
    });
    T.at(0, z1, (b) => ribbonFace(b, T, F.back, lift, fl, fh, rnd));
  },
};

// =====================================================================
// Monuments: each style chooses from its own set
// =====================================================================
const MONUMENTS = {
  neoclassical: ['obelisk', 'temple', 'rotunda'],
  gothic: ['column', 'canopy'],
  brutalist: ['needle', 'parabola', 'monolith'],
  beaux: ['arch', 'arch', 'obelisk', 'column'],
  deco: ['decoNeedle', 'pylons'],
  modernist: ['flagpole', 'parabola'],
};
const MON = {
  obelisk(T) {
    // a 120 m obelisk on a stepped base, ringed by flags
    T.at(0, 0, (b) => {
      for (let k = 0; k < 3; k++) box(b, -12 + k * 2, -0.3, -12 + k * 2, 12 - k * 2, (k + 1) * 0.8, 12 - k * 2, C.trim);
      b.beam([0, 2.4, 0], [0, 112, 0], 8.4, C.trim, 5.2);
      const w = 2.6, c = [[-w, 112, -w], [w, 112, -w], [w, 112, w], [-w, 112, w]], ap = [0, 121, 0];
      b.ring(c, C.trim);
      for (let i = 0; i < 4; i++) { b.line(c[i], ap, C.trim); b.tri(c[i], c[(i + 1) % 4], ap); }
      b.line([0, 121, 0], [0, 123, 0], C.red);
    }, [T.col(-4.2, -4.2, 4.2, 4.2, 121)]);
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2, x = Math.cos(a) * 30, z = Math.sin(a) * 30;
      T.at(x, z, (b) => { b.line([x, 0, z], [x, 14, z], C.white); for (let j = 0; j < 4; j++) b.line([x, 13.6 - j * 0.6, z], [x + 3.5, 13.4 - j * 0.6, z + 0.6], [C.red, C.white, rgb(0x3d6bff), C.white][j]); });
    }
  },
  temple(T) {
    // a memorial temple: a colonnade all round a closed hall, a flat attic,
    // a great seated figure glimpsed through the open front
    const W = 56, D = 36;
    T.at(0, 0, (b) => {
      for (let k = 0; k < 4; k++) box(b, -W / 2 - 6 + k, -0.3, -D / 2 - 6 + k, W / 2 + 6 - k, (k + 1) * 0.8, D / 2 + 6 - k, C.trim);
      box(b, -W / 2 + 6, 3.2, -D / 2 + 6, W / 2 - 6, 17, D / 2 - 6, C.trim);
      const ring = [];
      for (let x = -W / 2 + 1.5; x <= W / 2 - 1.5 + 0.01; x += (W - 3) / 11) ring.push([x, -D / 2 + 1.5], [x, D / 2 - 1.5]);
      for (let z = -D / 2 + 1.5 + (D - 3) / 7; z < D / 2 - 2; z += (D - 3) / 7) ring.push([-W / 2 + 1.5, z], [W / 2 - 1.5, z]);
      for (const [x, z] of ring) b.prism(circlePoly(x, z, 1, 10), 3.2, 17, C.trim, true, 2);
      box(b, -W / 2, 17, -D / 2, W / 2, 20, D / 2, C.trim);
      box(b, -W / 2 + 4, 20, -D / 2 + 4, W / 2 - 4, 23.5, D / 2 - 4, C.trim);
      for (let x = -W / 2 + 2; x < W / 2 - 1; x += 3.6) b.ring([[x, 17.4, -D / 2 - 0.05], [x + 2.2, 17.4, -D / 2 - 0.05], [x + 2.2, 19.6, -D / 2 - 0.05], [x, 19.6, -D / 2 - 0.05]], C.dark);
      litRect(b, [-6, 3.3, -D / 2 + 5.95], [6, 3.3, -D / 2 + 5.95], [6, 15, -D / 2 + 5.95], [-6, 15, -D / 2 + 5.95]);
      box(b, -2.5, 3.3, -D / 2 + 6.2, 2.5, 6, -D / 2 + 9, C.white); box(b, -1.6, 6, -D / 2 + 7, 1.6, 10.5, -D / 2 + 9, C.white); M.ball(b, 0, 11.4, -D / 2 + 8, 1, C.white);
    }, [T.col(-W / 2 + 6, -D / 2 + 6, W / 2 - 6, D / 2 - 6, 23.5)]);
  },
  rotunda(T) {
    // a round temple: a ring of columns, a shallow dome, a statue inside
    T.at(0, 0, (b) => {
      for (let k = 0; k < 3; k++) b.prism(circlePoly(0, 0, 24 - k * 2, 32), -0.3, (k + 1) * 0.8, C.trim);
      for (let k = 0; k < 20; k++) { const a = k / 20 * Math.PI * 2; b.prism(circlePoly(Math.cos(a) * 18, Math.sin(a) * 18, 0.9, 10), 2.4, 16, C.trim, true, 2); }
      b.prism(circlePoly(0, 0, 19.5, 32), 16, 18.5, C.trim);
      const rings = [];
      for (let k = 0; k <= 6; k++) { const t = k / 6 * Math.PI / 2; rings.push(circlePoly(0, 0, Math.max(1, 19 * Math.cos(t)), 24).map(([x, z]) => [x, 18.5 + 9 * Math.sin(t), z])); }
      for (let k = 0; k < rings.length; k++) { b.ring(rings[k], C.trim); if (k) for (let i = 0; i < 24; i++) { b.line(rings[k - 1][i], rings[k][i], C.trim); b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % 24], rings[k][(i + 1) % 24], rings[k][i]); } }
      box(b, -2, 2.4, -2, 2, 6, 2, C.white); b.prism(circlePoly(0, 0, 1, 8), 6, 10, C.white); M.ball(b, 0, 10.8, 0, 0.8, C.white);
    }, [T.col(-3, -3, 3, 3, 27.5)]);
  },
  column(T) {
    // a column with a statue on top, on a plinth guarded by four lions
    T.at(0, 0, (b) => {
      for (let k = 0; k < 3; k++) box(b, -14 + k * 2, -0.3, -14 + k * 2, 14 - k * 2, (k + 1) * 0.9, 14 - k * 2, C.trim);
      box(b, -4, 2.7, -4, 4, 11, 4, C.trim);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = sx * 8.5, z = sz * 8.5;
        box(b, x - 1.5, 2.7, z - 3, x + 1.5, 4.2, z + 3, C.iron);
        box(b, x - 1, 4.2, z - 2.6, x + 1, 5.8, z + 1.6, C.iron);
        box(b, x - 1.1, 5.2, z - 3.4, x + 1.1, 7.2, z - 1.8, C.iron);
      }
      b.prism(circlePoly(0, 0, 2.6, 12), 11, 12, C.trim);
      b.prism(circlePoly(0, 0, 2.0, 16), 12, 50, C.trim, true, 2);
      box(b, -2.6, 50, -2.6, 2.6, 52, 2.6, C.trim);
      b.prism(circlePoly(0, 0, 1.2, 8), 52, 54, C.trim);
      b.prism(circlePoly(0, 0, 0.9, 8), 54, 57, C.trim);
      b.prism(circlePoly(0, 0, 0.6, 8), 57, 58.6, C.trim);
      M.ball(b, 0, 59.2, 0, 0.5, C.trim);
      box(b, -0.9, 59.6, -0.3, 0.9, 60, 0.3, C.trim);
      b.line([0.6, 58, 0], [0.9, 55, 0], C.trim); b.line([-0.6, 58, 0], [-1, 56, -0.4], C.trim);
    }, [T.col(-4, -4, 4, 4, 60)]);
  },
  canopy(T) {
    // a Gothic memorial: four clustered piers carrying pointed arches, a
    // gilded figure seated under them, a spire of diminishing stages above
    const s = 7, y0 = 3.2, ya = 16;
    T.at(0, 0, (b) => {
      for (let k = 0; k < 4; k++) box(b, -16 + k * 2, -0.3, -16 + k * 2, 16 - k * 2, (k + 1) * 0.8, 16 - k * 2, C.trim);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        b.prism(circlePoly(sx * s, sz * s, 1.4, 8), y0, ya + 6, C.sand, true, 2);
        b.prism(circlePoly(sx * s, sz * s, 0.7, 6), ya + 6, ya + 12, C.sand);
        b.cone(sx * s, ya + 12, sz * s, 1, 4, 6, C.gold);
      }
      for (const [ax, az, bx, bz] of [[-s, -s, s, -s], [s, -s, s, s], [s, s, -s, s], [-s, s, -s, -s]]) {
        const mx = (ax + bx) / 2, mz = (az + bz) / 2;
        b.line([ax, ya, az], [mx, ya + 6, mz], C.gold); b.line([bx, ya, bz], [mx, ya + 6, mz], C.gold);
        b.line([ax, ya + 6, az], [mx, ya + 11, mz], C.sand); b.line([bx, ya + 6, bz], [mx, ya + 11, mz], C.sand);
        b.tri([ax, ya + 6, az], [bx, ya + 6, bz], [mx, ya + 11, mz]);
      }
      box(b, -s, ya + 6, -s, s, ya + 7, s, C.sand);
      for (let k = 0; k < 5; k++) { const w = 6 - k * 1.1, y = ya + 7 + k * 5; box(b, -w, y, -w, w, y + 5, w, C.sand, false); b.line([-w, y + 5, -w], [w, y + 5, w], C.gold); b.line([w, y + 5, -w], [-w, y + 5, w], C.gold); }
      b.prism(circlePoly(0, 0, 0.8, 8), ya + 32, ya + 40, C.gold); b.line([0, ya + 40, 0], [0, ya + 44, 0], C.gold);
      box(b, -2.2, y0, -2.2, 2.2, y0 + 3, 2.2, C.trim); box(b, -1.5, y0 + 3, -1.5, 1.5, y0 + 7, 1.5, C.gold); M.ball(b, 0, y0 + 8, 0, 0.9, C.gold);
    }, [-1, 1].flatMap((sx) => [-1, 1].map((sz) => T.col(sx * s - 1.4, sz * s - 1.4, sx * s + 1.4, sz * s + 1.4, 34))));
  },
  needle(T) {
    // a three-sided concrete needle 95 m tall, an eternal flame at its foot
    T.at(0, 0, (b) => {
      for (let k = 0; k < 3; k++) box(b, -16 + k * 3, -0.3, -16 + k * 3, 16 - k * 3, (k + 1) * 1.2, 16 - k * 3, C.concrete);
      const tri = (r, y) => [0, 1, 2].map((i) => { const a = i / 3 * Math.PI * 2 + Math.PI / 2; return [Math.cos(a) * r, y, Math.sin(a) * r]; });
      let prev = tri(7, 3.6);
      for (let k = 1; k <= 10; k++) {
        const t = k / 10, ring = tri(lerp(7, 1.2, t), lerp(3.6, 95, t));
        for (let i = 0; i < 3; i++) { b.line(prev[i], ring[i], C.concrete); b.quad(prev[i], prev[(i + 1) % 3], ring[(i + 1) % 3], ring[i]); }
        b.ring(ring, C.conDark);
        prev = ring;
      }
      b.mat = SURF.LIT; box(b, -1.2, 3.6, -9, 1.2, 4.3, -7, C.red); b.mat = SURF.NONE;
      for (let k = 0; k < 6; k++) b.line([Math.cos(k) * 0.6, 4.3, -8 + Math.sin(k) * 0.6], [Math.cos(k) * 0.2, 6 + (k % 3), -8 + Math.sin(k) * 0.2], rgb(0xff8a00));
    }, [T.col(-7, -7, 7, 7, 95)]);
  },
  parabola(T) {
    // a soaring steel arch, 60 m high and wide, triangular in section,
    // tapering from its feet to the crown - the axis runs under it
    const n = 24, H = 60, S = 30;
    T.at(0, 0, (b) => {
      const pts = [];
      for (let i = 0; i <= n; i++) { const t = i / n * 2 - 1; pts.push([t * S, H * (1 - t * t), 1 - 0.6 * (1 - Math.abs(t))]); }
      const sec = (p, q) => {
        const dx = q[0] - p[0], dy = q[1] - p[1], L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L, w = 3.2 * p[2];
        return [[p[0] + nx * w, p[1] + ny * w, -w], [p[0] + nx * w, p[1] + ny * w, w], [p[0] - nx * w * 0.6, p[1] - ny * w * 0.6, 0]];
      };
      let prev = null;
      for (let i = 0; i < n; i++) {
        const s1 = sec(pts[i], pts[i + 1]);
        if (prev) for (let j = 0; j < 3; j++) { b.line(prev[j], s1[j], C.white); b.quad(prev[j], prev[(j + 1) % 3], s1[(j + 1) % 3], s1[j]); }
        prev = s1;
      }
      for (const x of [-S, S]) box(b, x - 4, -0.3, -4, x + 4, 1.2, 4, C.concrete);
    }, [T.col(-S - 3, -3, -S + 3, 3, 20), T.col(S - 3, -3, S + 3, 3, 20)]);
  },
  monolith(T) {
    // a colossal concrete slab, raw and slightly leaning, on a stepped plinth
    T.at(0, 0, (b) => {
      for (let k = 0; k < 4; k++) box(b, -18 + k * 3, -0.3, -10 + k * 2, 18 - k * 3, (k + 1) * 1.1, 10 - k * 2, C.concrete);
      const lo = [[-9, 4.4, -2.5], [9, 4.4, -2.5], [9, 4.4, 2.5], [-9, 4.4, 2.5]], hi = [[-8, 62, -1], [8, 62, -1], [8, 62, 4], [-8, 62, 4]];
      b.ring(lo, C.concrete); b.ring(hi, C.concrete);
      for (let i = 0; i < 4; i++) { b.line(lo[i], hi[i], C.concrete); b.quad(lo[i], lo[(i + 1) % 4], hi[(i + 1) % 4], hi[i]); }
      b.quad(...hi);
      for (let y = 10; y < 60; y += 6) { const t = (y - 4.4) / 57.6; b.line([lerp(-9, -8, t), y, lerp(-2.5, -1, t) - 0.05], [lerp(9, 8, t), y, lerp(-2.5, -1, t) - 0.05], C.conDark); }
    }, [T.col(-9, -2.5, 9, 4, 62)]);
  },
  arch(T) {
    // a triumphal arch, 45 m wide and 50 tall - the road runs through it.
    // Piers, the barrel vault through the middle, an attic, carved panels.
    T.at(0, 0, (b) => {
      const w = 22.5, d = 11, sp = 7.3, spring = 21.7, at = 36, top = 50;
      for (const s of [-1, 1]) {
        box(b, s * sp, -0.3, -d, s * w, at, d, C.trim);
        for (const zz of [-d - 0.05, d + 0.05]) { b.ring([[s * (sp + 2), 12, zz], [s * (w - 2), 12, zz], [s * (w - 2), 28, zz], [s * (sp + 2), 28, zz]], C.dark); b.line([s * (sp + 2), 20, zz], [s * (w - 2), 20, zz], C.dark); }
        let prev = [s * w + s * 0.05, 9, -4];
        for (let i = 1; i <= 8; i++) { const a = Math.PI * (1 - i / 8), p = [s * w + s * 0.05, 9 + Math.sin(a) * 4, Math.cos(a) * 4]; b.line(prev, p, C.dark); prev = p; }
      }
      const arc = (z) => Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return [Math.cos(a) * sp, spring + Math.sin(a) * sp, z]; });
      const A = arc(-d), B = arc(d);
      for (let i = 0; i < 12; i++) {
        b.line(A[i], A[i + 1], C.trim); b.line(B[i], B[i + 1], C.trim);
        b.quad(A[i], A[i + 1], B[i + 1], B[i]);
        for (const [R, zz] of [[A, -d], [B, d]]) b.quad(R[i], R[i + 1], [R[i + 1][0], at, zz], [R[i][0], at, zz]);
      }
      for (let i = 0; i <= 12; i += 3) b.line(A[i], B[i], C.trim);
      box(b, -sp, at, -d, sp, at + 0.01, d, C.trim);
      box(b, -w - 0.6, at, -d - 0.6, w + 0.6, at + 2, d + 0.6, C.trim);
      box(b, -w, at + 2, -d, w, top - 1, d, C.trim);
      box(b, -w - 0.4, top - 1, -d - 0.4, w + 0.4, top, d + 0.4, C.trim);
      for (let x = -w + 1.5; x < w - 1; x += 3) for (const zz of [-d - 0.05, d + 0.05]) b.ring([[x, at + 4, zz], [x + 2, at + 4, zz], [x + 2, top - 3, zz], [x, top - 3, zz]], C.dark);
    }, [T.col(-22.5, -11, -7.3, 11, 50), T.col(7.3, -11, 22.5, 11, 50)]);
  },
  decoNeedle(T) {
    // a needle: fins up its corners, stepping in, a gold spire
    T.at(0, 0, (b) => {
      for (let k = 0; k < 3; k++) box(b, -12 + k * 2.5, -0.3, -12 + k * 2.5, 12 - k * 2.5, (k + 1) * 1, 12 - k * 2.5, C.ivory);
      for (const [w, y0, y1] of [[6, 3, 60], [4.5, 60, 80], [3, 80, 92]]) {
        box(b, -w / 2, y0, -w / 2, w / 2, y1, w / 2, C.ivory);
        for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) b.beam([sx * w / 2, y0, sz * w / 2], [sx * w / 2, y1 + 2, sz * w / 2], 0.6, C.ivory);
        b.line([-w / 2 - 0.3, y1 - 1, -w / 2 - 0.3], [w / 2 + 0.3, y1 - 1, -w / 2 - 0.3], C.gold);
      }
      pyramid(b, 0, 0, 1.5, 92, 16, C.gold);
      b.line([0, 108, 0], [0, 112, 0], C.gold);
    }, [T.col(-3, -3, 3, 3, 108)]);
  },
  pylons(T) {
    // two stepped deco pylons flanking the axis, joined by a gilded screen
    for (const s of [-1, 1]) {
      const x = s * 16;
      T.at(x, 0, (b) => {
        for (const [w, y0, y1] of [[9, 0, 26], [7, 26, 40], [5, 40, 50]]) {
          box(b, x - w / 2, y0 - 0.3, -w / 2, x + w / 2, y1, w / 2, C.ivory);
          for (let a = -w / 2 + 1; a < w / 2; a += 1.5) for (const zz of [-w / 2 - 0.05, w / 2 + 0.05]) b.line([x + a, y0 + 1, zz], [x + a, y1 - 1, zz], C.ivory);
          b.ring([[x - w / 2, y1, -w / 2], [x + w / 2, y1, -w / 2], [x + w / 2, y1, w / 2], [x - w / 2, y1, w / 2]], C.gold);
        }
        pyramid(b, x, 0, 2.5, 50, 6, C.gold);
      }, [T.col(x - 4.5, -4.5, x + 4.5, 4.5, 56)]);
    }
    T.at(0, 0, (b) => { for (let k = 0; k < 7; k++) { const x = -10 + k * 3.33; b.line([x, 18, 0], [x, 30, 0], C.gold); } b.line([-11.5, 30, 0], [11.5, 30, 0], C.gold); b.line([-11.5, 18, 0], [11.5, 18, 0], C.gold); });
  },
  flagpole(T) {
    // a 100 m flagpole flying a giant flag, on a ring of white steps
    T.at(0, 0, (b) => {
      for (let k = 0; k < 4; k++) b.prism(circlePoly(0, 0, 16 - k * 3, 24), -0.3, (k + 1) * 0.7, C.white);
      b.beam([0, 2.8, 0], [0, 100, 0], 1.2, C.white, 0.35);
      b.ring(circlePoly(0, 0, 0.4, 8).map(([p, q]) => [p, 100.3, q]), C.gold);
      const cols = FLAG.modernist;
      for (let k = 0; k < 24; k++) {
        const y = 99 - k * 0.85, col = cols[Math.min(2, Math.floor(k / 8))];
        let prev = [0, y, 0];
        for (let s = 1; s <= 8; s++) { const p = [s * 4, y + Math.sin(s * 0.9 + k * 0.05) * 1.2, Math.sin(s * 1.3) * 1.5]; b.line(prev, p, col); prev = p; }
      }
    }, [T.col(-1, -1, 1, 1, 100)]);
  },
};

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
import { GeoBuilder, SURF, circlePoly, rgb } from './geo.js';
import { lerp } from './noise.js';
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
function trees(T, u, v0, v1, step) {
  const y = T.y0;
  for (let v = v0; v <= v1; v += step) {
    T.at(u, v, (b) => {
      const [x, z] = T.W(u, v);
      b.line([x, y, z], [x, y + 3, z], C.trunk);
      b.cone(x, y + 2.5, z, 2.8, 4.5, 7, C.leaf);
      b.cone(x, y + 5.3, z, 2, 3.6, 7, C.leaf);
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
export function govLayout(T, s, rnd) {
  const style = s.style, flagCols = FLAG[style];
  // the mall: lawns, the reflecting pool and its coping, avenues of trees,
  // gold lamps, flags
  T.decal(110, 240, 170, 640, SURF.GRASS);
  T.decal(84, 240, 97, 640, SURF.GRASS); T.decal(183, 240, 196, 640, SURF.GRASS);
  T.decal(126, 300, 154, 560, SURF.WATER);
  T.rectLines(125, 299, 155, 561, 0.35, C.trim); T.rectLines(124, 298, 156, 562, 0.35, C.trim);
  trees(T, 104, 244, 636, 14); trees(T, 176, 244, 636, 14);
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
  if (style === 'neoclassical') { M.grandHouse(seat, 0, rnd); place(T, seat, { u: 140, v: 200 + 140 * 2.3, face: '+v', k: 2.3 }); }
  else { B.seat(seat, rnd); place(T, seat, { u: 140, v: 200, face: '+v' }); }
  for (const vc of [305, 435, 565]) {
    for (const [u, face] of [[80, '+u'], [200, '-u']]) { const m = localT(); B.ministry(m, 110, 62, rnd); place(T, m, { u, v: vc, face }); }
  }
  const mon = localT(); B.monument(mon, rnd); place(T, mon, { u: 140, v: 700, face: '-v' });
  T.pickup(140, 30, 'ammo'); T.pickup(120, 236, 'repair'); T.pickup(160, 650, 'ammo');
}

// =====================================================================
// The architectures. Each draws in its own frame: front at z = 0 facing -z.
// =====================================================================
const BUILD = {};

// ---------------------------------------------------------------- neoclassical
// (the seat is mansion.js's house at 2.3 times the size: dome, portico, wings)
BUILD.neoclassical = {
  ministry(T, W, D, rnd) {
    const top = 4 * M.FH, x0 = -W / 2, x1 = W / 2, F = M.faces(x0, 0, x1, D);
    T.at(0, D / 2, (b) => {
      box(b, x0, -0.5, 0, x1, top, D, C.stone);
      M.hipped(b, T, x0 + 0.6, 0.6, x1 - 0.6, D - 0.6, top + 0.5, 7, C.slate, 5);
      for (const dx of [-30, 30]) M.chimney(b, T, dx, D / 2, top + 4, 4);
    }, [T.col(x0, 0, x1, D, top + 1)]);
    T.at(0, 0, (b) => { M.facade(b, T, F.front, 0, 4, rnd, { skip: (a) => Math.abs(a - W / 2) < 17 }); portico(b, T, -16, 16, 8, top - 2, C.trim, rnd); },
      [T.col(-17, -12, 17, 0, 1.6, { floor: true, stair: true })]);
    T.at(0, D, (b) => M.facade(b, T, F.back, 0, 4, rnd));
    T.at(x0, D / 2, (b) => M.facade(b, T, F.left, 0, 4, rnd));
    T.at(x1, D / 2, (b) => M.facade(b, T, F.right, 0, 4, rnd));
  },
  monument(T) {
    // a 120 m obelisk on a stepped base, ringed by flags
    T.at(0, 0, (b) => {
      for (let k = 0; k < 3; k++) box(b, -12 + k * 2, -0.3, -12 + k * 2, 12 - k * 2, (k + 1) * 0.8, 12 - k * 2, C.trim);
      b.beam([0, 2.4, 0], [0, 112, 0], 8.4, C.trim, 5.2);
      const w = 2.6, c = [[-w, 112, -w], [w, 112, -w], [w, 112, w], [-w, 112, w]], ap = [0, 121, 0];
      b.ring(c, C.trim);
      for (let i = 0; i < 4; i++) { b.line(c[i], ap, C.trim); b.tri(c[i], c[(i + 1) % 4], ap); }
      for (const [dx, dz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) { const p = [dx * 2.65, 108, dz * 2.65]; litRect(b, [p[0] - 0.3 * Math.abs(dz), 107, p[2] - 0.3 * Math.abs(dx)], [p[0] + 0.3 * Math.abs(dz), 107, p[2] + 0.3 * Math.abs(dx)], [p[0] + 0.3 * Math.abs(dz), 109, p[2] + 0.3 * Math.abs(dx)], [p[0] - 0.3 * Math.abs(dz), 109, p[2] - 0.3 * Math.abs(dx)]); }
      b.line([0, 121, 0], [0, 123, 0], C.red);
    }, [T.col(-4.2, -4.2, 4.2, 4.2, 121)]);
    for (let k = 0; k < 24; k++) {
      const a = k / 24 * Math.PI * 2, x = Math.cos(a) * 30, z = Math.sin(a) * 30;
      T.at(x, z, (b) => { b.line([x, 0, z], [x, 14, z], C.white); for (let j = 0; j < 4; j++) b.line([x, 13.6 - j * 0.6, z], [x + 3.5, 13.4 - j * 0.6, z + 0.6], [C.red, C.white, rgb(0x3d6bff), C.white][j]); });
    }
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
  for (let a = -w / 2; a < w / 2 - 0.5; a += 1.5) for (const [dz] of [[-w / 2], [w / 2]]) box(b, x + a, h, z + dz - 0.3, x + a + 0.75, h + 1, z + dz + 0.3, col, false);
}
BUILD.gothic = {
  seat(T, rnd) {
    const W = 200, D = 34, fh = 6, floors = 3, top = floors * fh, col = C.sand;
    const F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, col);
      b.gable(-W / 2, top + 0.8, 0, W / 2, D, 12, C.slate);
      for (let x = -W / 2 + 4; x < W / 2; x += 3) b.line([x, top + 12.8, D / 2], [x, top + 14, D / 2], C.iron);   // iron cresting
    }, [T.col(-W / 2, 0, W / 2, D, top + 12)]);
    T.at(0, 0, (b) => gothicFace(b, T, F.front, floors, fh, col, rnd));
    T.at(0, D, (b) => gothicFace(b, T, F.back, floors, fh, col, rnd));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => gothicFace(b, T, F[s], floors, fh, col, rnd));
    // the great tower at one end, the clock tower at the other, a lantern spire in the middle
    T.at(-W / 2 + 12, D / 2, (b) => gothicTower(b, -W / 2 + 12, D / 2, 24, 98, col, rnd), [T.col(-W / 2, D / 2 - 12, -W / 2 + 24, D / 2 + 12, 112)]);
    T.at(W / 2 + 10, 14, (b) => {
      const x = W / 2 + 10, z = 14;
      box(b, x - 6, -0.5, z - 6, x + 6, 60, z + 6, col);
      for (let y = 6; y < 58; y += 7) for (const [dx, dz] of [[-6.05, 0], [6.05, 0], [0, -6.05], [0, 6.05]]) b.line([x + dx - (dz ? 2 : 0), y, z + dz - (dx ? 2 : 0)], [x + dx + (dz ? 2 : 0), y, z + dz + (dx ? 2 : 0)], col);
      box(b, x - 7, 60, z - 7, x + 7, 71, z + 7, col);
      // four clock faces, lit, with gold rims and hands
      for (const [dx, dz] of [[0, -7.05], [0, 7.05], [-7.05, 0], [7.05, 0]]) {
        const P = (p, q) => [x + dx + (dz ? p : 0), 65.5 + q, z + dz + (dx ? p : 0)];
        const rim = circlePoly(0, 0, 3.6, 20).map(([p, q]) => P(p, q));
        b.mat = SURF.LIT; for (let i = 0; i < 20; i++) b.tri(P(0, 0), rim[i], rim[(i + 1) % 20]); b.mat = SURF.NONE;
        b.ring(rim, C.gold); b.ring(circlePoly(0, 0, 3.9, 20).map(([p, q]) => P(p, q)), C.gold);
        b.line(P(0, 0), P(0, 2.6), C.dark); b.line(P(0, 0), P(1.8, -0.6), C.dark);
      }
      box(b, x - 6, 71, z - 6, x + 6, 79, z + 6, col, false);                     // the belfry
      for (let a = -4; a <= 4; a += 4) for (const s of [-6.05, 6.05]) { b.line([x + a - 1.2, 72, z + s], [x + a - 1.2, 77, z + s], col); b.line([x + a + 1.2, 72, z + s], [x + a + 1.2, 77, z + s], col); b.line([x + a - 1.2, 77, z + s], [x + a, 78.4, z + s], col); b.line([x + a + 1.2, 77, z + s], [x + a, 78.4, z + s], col); }
      pyramid(b, x, z, 6.2, 79, 17, C.slate);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) { b.prism(circlePoly(x + sx * 5.5, z + sz * 5.5, 0.8, 6), 79, 84, col); b.cone(x + sx * 5.5, 84, z + sz * 5.5, 0.9, 3, 6, C.gold); }
      b.line([x, 96, z], [x, 99, z], C.gold);
    }, [T.col(W / 2 + 4, 8, W / 2 + 16, 20, 79)]);
    T.at(0, D / 2, (b) => {
      b.prism(circlePoly(0, D / 2, 4.5, 8), top + 8, top + 26, col, true, 2);
      b.cone(0, top + 26, D / 2, 4.8, 20, 8, col);
      b.line([0, top + 46, D / 2], [0, top + 49, D / 2], C.gold);
    });
  },
  ministry(T, W, D, rnd) {
    const fh = 5, floors = 4, top = floors * fh, col = C.sand, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, col);
      b.gable(-W / 2, top + 0.8, 0, W / 2, D, 9, C.slate);
      // three gables on the front, turrets on the front corners
      for (const x of [-W / 3, 0, W / 3]) { const l = [x - 7, top + 0.8, 0], r = [x + 7, top + 0.8, 0], t = [x, top + 9, 0]; b.ring([l, r, t], col); b.tri(l, r, t); b.line(t, [x, top + 9, D / 2], C.slate); }
      for (const x of [-W / 2, W / 2]) { b.prism(circlePoly(x, 0, 3, 8), -0.5, top + 5, col); b.cone(x, top + 5, 0, 3.3, 8, 8, C.slate); b.line([x, top + 13, 0], [x, top + 14.5, 0], C.gold); }
    }, [T.col(-W / 2 - 3, -3, W / 2 + 3, D, top + 9)]);
    T.at(0, 0, (b) => gothicFace(b, T, F.front, floors, fh, col, rnd, false));
    T.at(0, D, (b) => gothicFace(b, T, F.back, floors, fh, col, rnd, false));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => gothicFace(b, T, F[s], floors, fh, col, rnd, false));
  },
  monument(T) {
    // a column with a statue on top, on a plinth guarded by four lions
    T.at(0, 0, (b) => {
      for (let k = 0; k < 3; k++) box(b, -14 + k * 2, -0.3, -14 + k * 2, 14 - k * 2, (k + 1) * 0.9, 14 - k * 2, C.trim);
      box(b, -4, 2.7, -4, 4, 11, 4, C.trim);
      for (const [sx, sz] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const x = sx * 8.5, z = sz * 8.5;
        box(b, x - 1.5, 2.7, z - 3, x + 1.5, 4.2, z + 3, C.iron);                   // the plinth
        box(b, x - 1, 4.2, z - 2.6, x + 1, 5.8, z + 1.6, C.iron);                   // the lion's body
        box(b, x - 1.1, 5.2, z - 3.4, x + 1.1, 7.2, z - 1.8, C.iron);               // its head and mane
      }
      b.prism(circlePoly(0, 0, 2.6, 12), 11, 12, C.trim);
      b.prism(circlePoly(0, 0, 2.0, 16), 12, 50, C.trim, true, 2);
      box(b, -2.6, 50, -2.6, 2.6, 52, 2.6, C.trim);
      b.prism(circlePoly(0, 0, 1.2, 8), 52, 54, C.trim);
      // the figure: robed, one arm resting on a sword, a hat
      b.prism(circlePoly(0, 0, 0.9, 8), 54, 57, C.trim);
      b.prism(circlePoly(0, 0, 0.6, 8), 57, 58.6, C.trim);
      M.ball(b, 0, 59.2, 0, 0.5, C.trim);
      box(b, -0.9, 59.6, -0.3, 0.9, 60, 0.3, C.trim);
      b.line([0.6, 58, 0], [0.9, 55, 0], C.trim); b.line([-0.6, 58, 0], [-1, 56, -0.4], C.trim);
    }, [T.col(-4, -4, 4, 4, 60)]);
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
  seat(T, rnd) {
    // an inverted ziggurat on great pilotis, a drum for the chamber on top,
    // two service towers, a vast cantilevered canopy over the entrance
    T.at(0, 25, (b) => { for (const x of [-30, -10, 10, 30]) for (const z of [12, 38]) box(b, x - 2.2, -0.5, z - 2.2, x + 2.2, 9, z + 2.2, C.concrete); },
      [-30, -10, 10, 30].flatMap((x) => [12, 38].map((z) => T.col(x - 2.2, z - 2.2, x + 2.2, z + 2.2, 9))));
    for (let k = 0; k < 4; k++) {
      const hw = 36 + k * 9, z0 = 4 - k * 3, z1 = 46 + k * 3, y0 = 9 + k * 7, F = M.faces(-hw, z0, hw, z1);
      T.at(0, z0, (b) => {
        box(b, -hw, y0, z0, hw, y0 + 7, z1, C.concrete);
        brutalFace(b, T, F.front, y0, 2, 3.5, rnd);
        brutalFace(b, T, F.back, y0, 2, 3.5, rnd);
        brutalFace(b, T, F.left, y0, 2, 3.5, rnd); brutalFace(b, T, F.right, y0, 2, 3.5, rnd);
      }, [T.col(-hw, z0, hw, z1, y0 + 7, { bottom: y0 })]);
    }
    T.at(0, 25, (b) => {
      b.prism(circlePoly(0, 25, 22, 24), 37, 49, C.concrete, true, 1);
      for (let k = 0; k < 24; k++) { const a = k / 24 * Math.PI * 2; b.line([Math.cos(a) * 22.6, 37, 25 + Math.sin(a) * 22.6], [Math.cos(a) * 22.6, 49, 25 + Math.sin(a) * 22.6], C.conDark); }
      b.prism(circlePoly(0, 25, 23.5, 24), 49, 50.5, C.concrete);
      box(b, -20, 8, -16, 20, 9.6, 4, C.concrete);                                  // the canopy
      for (const x of [-62, 62]) {
        box(b, x - 5, -0.5, 18, x + 5, 64, 30, C.concrete);
        for (let y = 4; y < 62; y += 3) b.line([x - 0.5, y, 17.9], [x - 0.5, y + 2, 17.9], C.lamp);
      }
    }, [T.col(-22, 3, 22, 47, 50.5), T.col(-67, 18, -57, 30, 64), T.col(57, 18, 67, 30, 64)]);
  },
  ministry(T, W, D, rnd) {
    // a long slab raised on pilotis, a deep grid, stair cores at the ends
    const lift = 8, floors = 6, fh = 3.6, top = lift + floors * fh, z0 = 12, z1 = D - 6, F = M.faces(-W / 2, z0, W / 2, z1);
    T.at(0, (z0 + z1) / 2, (b) => {
      for (let x = -W / 2 + 4; x <= W / 2 - 4; x += 10) for (const z of [z0 + 4, z1 - 4]) box(b, x - 1, -0.5, z - 1, x + 1, lift, z + 1, C.concrete);
      box(b, -W / 2, lift, z0, W / 2, top, z1, C.concrete);
      for (const x of [-W / 2 - 4, W / 2 + 4]) box(b, x - 4, -0.5, (z0 + z1) / 2 - 4, x + 4, top + 6, (z0 + z1) / 2 + 4, C.conDark);
    }, [T.col(-W / 2 - 8, (z0 + z1) / 2 - 4, -W / 2, (z0 + z1) / 2 + 4, top + 6), T.col(W / 2, (z0 + z1) / 2 - 4, W / 2 + 8, (z0 + z1) / 2 + 4, top + 6), T.col(-W / 2, z0, W / 2, z1, top, { bottom: lift })]);
    T.at(0, z0, (b) => brutalFace(b, T, F.front, lift, floors, fh, rnd));
    T.at(0, z1, (b) => brutalFace(b, T, F.back, lift, floors, fh, rnd));
  },
  monument(T) {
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
  seat(T, rnd) {
    // a palace: long wings under mansards, end pavilions with square domes,
    // and a central pavilion carrying a great glass dome ribbed in gold
    const W = 180, D = 40, top = 3 * M.FH, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => { box(b, -W / 2, -0.5, 0, W / 2, top, D, C.stone); mansard(b, -W / 2, 0, W / 2, D, top + 0.5, 7, C.slate); }, [T.col(-W / 2, 0, W / 2, D, top + 7)]);
    T.at(0, 0, (b) => M.facade(b, T, F.front, 0, 3, rnd, { skip: (a) => Math.abs(a - W / 2) < 22, pilasters: Array.from({ length: 18 }, (_, i) => 5 + i * 10) }));
    T.at(0, D, (b) => M.facade(b, T, F.back, 0, 3, rnd, { french: true }));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => M.facade(b, T, F[s], 0, 3, rnd));
    for (const sx of [-1, 1]) {
      const x = sx * (W / 2 - 10);
      T.at(x, D / 2, (b) => { box(b, x - 11, -0.5, -3, x + 11, top + 4.5, D + 3, C.stone); mansard(b, x - 11, -3, x + 11, D + 3, top + 5, 11, C.slate, 5); }, [T.col(x - 11, -3, x + 11, D + 3, top + 16)]);
    }
    T.at(0, D / 2, (b) => {
      box(b, -22, -0.5, -8, 22, top + 9, D + 4, C.stone);
      const Fc = M.faces(-22, -8, 22, D + 4);
      M.facade(b, T, Fc.front, 0, 4, rnd, { balustrade: false, pilasters: [2, 11, 18, 26, 33, 42], skip: (a, f) => f === 0 && Math.abs(a - 22) < 7 });
      // the glass dome: gold ribs, rings, a lantern
      const y = top + 9.5, R = 21, n = 24, rings = [];
      for (let k = 0; k <= 7; k++) { const t = k / 7 * Math.PI / 2; rings.push(circlePoly(0, D / 2, Math.max(1.6, R * Math.cos(t)), n).map(([x, z]) => [x, y + R * 0.85 * Math.sin(t), z])); }
      for (let k = 0; k < rings.length; k++) {
        b.ring(rings[k], C.glass);
        if (k) for (let i = 0; i < n; i++) { b.line(rings[k - 1][i], rings[k][i], i % 2 ? C.glass : C.gold); if (k < 3 && i % 3 === 0) { b.mat = SURF.LIT; b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % n], rings[k][(i + 1) % n], rings[k][i]); b.mat = SURF.NONE; } else b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % n], rings[k][(i + 1) % n], rings[k][i]); }
      }
      b.prism(circlePoly(0, D / 2, 1.7, 8), y + R * 0.85, y + R * 0.85 + 4, C.gold, true, 2);
      b.cone(0, y + R * 0.85 + 4, D / 2, 2, 2.5, 8, C.gold);
      // the grand entrance: three tall arched doors
      for (const x of [-7, 0, 7]) {
        let prev = [x - 2.2, 5.5, -8.05];
        for (let i = 1; i <= 8; i++) { const a = Math.PI * (1 - i / 8), p = [x + Math.cos(a) * 2.2, 5.5 + Math.sin(a) * 2.2, -8.05]; b.line(prev, p, C.gold); prev = p; }
        b.line([x - 2.2, 0, -8.05], [x - 2.2, 5.5, -8.05], C.gold); b.line([x + 2.2, 0, -8.05], [x + 2.2, 5.5, -8.05], C.gold);
        litRect(b, [x - 2.1, 0.1, -8.07], [x + 2.1, 0.1, -8.07], [x + 2.1, 5.4, -8.07], [x - 2.1, 5.4, -8.07]);
      }
    }, [T.col(-22, -8, 22, D + 4, top + 9.5)]);
  },
  ministry(T, W, D, rnd) {
    // a Haussmann block: six floors of dressed stone, iron balconies on the
    // second and fifth, a mansard with dormers and rows of chimney pots
    const fh = 3.6, floors = 6, top = floors * fh, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, C.ivory);
      mansard(b, -W / 2, 0, W / 2, D, top + 0.4, 6, C.slate);
      for (let x = -W / 2 + 10; x < W / 2 - 5; x += 18) { box(b, x - 1.6, top + 3, D / 2 - 0.8, x + 1.6, top + 8.5, D / 2 + 0.8, C.ivory); for (let k = 0; k < 4; k++) b.prism(circlePoly(x - 1.2 + k * 0.8, D / 2, 0.18, 6), top + 8.5, top + 9.3, rgb(0xb07050)); }
    }, [T.col(-W / 2, 0, W / 2, D, top + 6)]);
    for (const [side, a] of [['front', 0], ['back', D]]) {
      T.at(0, a, (b) => {
        const f = F[side];
        for (let k = 1; k * 0.6 < fh - 0.4; k++) b.line(M.at(T, f, 0, k * 0.6, 0.04), M.at(T, f, f.len, k * 0.6, 0.04), C.dark);
        grid(b, T, f, fh, floors - 1, fh, 3.2, C.ivory, 0.5, 0.42, 0.68, rnd);
        for (const fl of [2, 5]) {
          const y = fl * fh + 0.1;
          M.slab(b, T, f, 0, f.len, y - 0.2, y, 0, 0.7, C.ivory);
          b.line(M.at(T, f, 0, y + 1, 0.7), M.at(T, f, f.len, y + 1, 0.7), C.iron);
          for (let u = 0.2; u < f.len; u += 0.4) b.line(M.at(T, f, u, y, 0.7), M.at(T, f, u, y + 1, 0.7), C.iron);
        }
        M.slab(b, T, f, -0.4, f.len + 0.4, top - 0.2, top + 0.4, 0, 0.6, C.ivory);
      });
    }
  },
  monument(T) {
    // a triumphal arch, 45 m wide and 50 tall - the road runs through it.
    // Piers, the barrel vault through the middle, an attic, carved panels.
    T.at(0, 0, (b) => {
      const w = 22.5, d = 11, sp = 7.3, spring = 21.7, at = 36, top = 50;
      for (const s of [-1, 1]) {
        box(b, s * sp, -0.3, -d, s * w, at, d, C.trim);
        // the panels and the small arches through the piers' sides
        for (const zz of [-d - 0.05, d + 0.05]) { b.ring([[s * (sp + 2), 12, zz], [s * (w - 2), 12, zz], [s * (w - 2), 28, zz], [s * (sp + 2), 28, zz]], C.dark); b.line([s * (sp + 2), 20, zz], [s * (w - 2), 20, zz], C.dark); }
        let prev = [s * w + s * 0.05, 9, -4];
        for (let i = 1; i <= 8; i++) { const a = Math.PI * (1 - i / 8), p = [s * w + s * 0.05, 9 + Math.sin(a) * 4, Math.cos(a) * 4]; b.line(prev, p, C.dark); prev = p; }
      }
      // the vault: semicircle on both faces, its soffit, the spandrels above
      const arc = (z) => Array.from({ length: 13 }, (_, i) => { const a = Math.PI * i / 12; return [Math.cos(a) * sp, spring + Math.sin(a) * sp, z]; });
      const A = arc(-d), B = arc(d);
      for (let i = 0; i < 12; i++) {
        b.line(A[i], A[i + 1], C.trim); b.line(B[i], B[i + 1], C.trim);
        b.quad(A[i], A[i + 1], B[i + 1], B[i]);
        for (const [R, zz] of [[A, -d], [B, d]]) b.quad(R[i], R[i + 1], [R[i + 1][0], at, zz], [R[i][0], at, zz]);
      }
      for (let i = 0; i <= 12; i += 3) b.line(A[i], B[i], C.trim);
      box(b, -sp, at, -d, sp, at + 0.01, d, C.trim);
      box(b, -w - 0.6, at, -d - 0.6, w + 0.6, at + 2, d + 0.6, C.trim);                // the cornice
      box(b, -w, at + 2, -d, w, top - 1, d, C.trim);                                    // the attic
      box(b, -w - 0.4, top - 1, -d - 0.4, w + 0.4, top, d + 0.4, C.trim);
      for (let x = -w + 1.5; x < w - 1; x += 3) for (const zz of [-d - 0.05, d + 0.05]) b.ring([[x, at + 4, zz], [x + 2, at + 4, zz], [x + 2, top - 3, zz], [x, top - 3, zz]], C.dark);
    }, [T.col(-22.5, -11, -7.3, 11, 50), T.col(7.3, -11, 22.5, 11, 50)]);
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
  seat(T, rnd) {
    // a broad two-storey base and a tower rising in setbacks to a gold dome
    const W = 150, D = 60, base = 16;
    const F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => box(b, -W / 2, -0.5, 0, W / 2, base, D, C.ivory), [T.col(-W / 2, 0, W / 2, D, base)]);
    for (const s of ['front', 'back', 'left', 'right']) {
      const [u, v] = { front: [0, 0], back: [0, D], left: [-W / 2, D / 2], right: [W / 2, D / 2] }[s];
      T.at(u, v, (b) => decoFace(b, T, F[s], 0, base, 4, rnd));
    }
    const stages = [[28, base, 64], [22, 64, 82], [16, 82, 94]];
    T.at(0, D / 2, (b) => {
      for (const [w, y0, y1] of stages) {
        box(b, -w / 2, y0, D / 2 - w / 2, w / 2, y1, D / 2 + w / 2, C.ivory);
        const Fs = M.faces(-w / 2, D / 2 - w / 2, w / 2, D / 2 + w / 2);
        for (const f of Object.values(Fs)) decoFace(b, T, f, y0, y1, 3.5, rnd);
      }
      // the gold dome and the figure on it
      const R = 7, rings = [];
      for (let k = 0; k <= 6; k++) { const t = k / 6 * Math.PI / 2; rings.push(circlePoly(0, D / 2, Math.max(0.6, R * Math.cos(t)), 16).map(([x, z]) => [x, 94 + R * Math.sin(t), z])); }
      for (let k = 0; k < rings.length; k++) { b.ring(rings[k], C.gold); if (k) for (let i = 0; i < 16; i++) { b.line(rings[k - 1][i], rings[k][i], C.gold); b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % 16], rings[k][(i + 1) % 16], rings[k][i]); } }
      b.prism(circlePoly(0, D / 2, 0.8, 6), 101, 104, C.gold);
      b.line([0, 104, D / 2], [0, 106, D / 2], C.gold); b.line([0, 105, D / 2], [1.2, 106.5, D / 2], C.gold);
      // a gold-framed entrance in the base
      for (const x of [-6, 0, 6]) { b.ring([[x - 2, 0.1, -0.1], [x + 2, 0.1, -0.1], [x + 2, 8, -0.1], [x - 2, 8, -0.1]], C.gold); litRect(b, [x - 1.9, 0.2, -0.12], [x + 1.9, 0.2, -0.12], [x + 1.9, 7.9, -0.12], [x - 1.9, 7.9, -0.12]); }
    }, [T.col(-14, D / 2 - 14, 14, D / 2 + 14, 104)]);
  },
  ministry(T, W, D, rnd) {
    const floors = 6, fh = 3.8, top = floors * fh, F = M.faces(-W / 2, 0, W / 2, D);
    T.at(0, D / 2, (b) => {
      box(b, -W / 2, -0.5, 0, W / 2, top, D, C.ivory);
      box(b, -W / 4, top, D / 4, W / 4, top + 6, D * 3 / 4, C.ivory);
      box(b, -W / 8, top + 6, D * 3 / 8, W / 8, top + 10, D * 5 / 8, C.ivory);
      b.line([-W / 8, top + 10.1, D / 2], [W / 8, top + 10.1, D / 2], C.gold);
    }, [T.col(-W / 2, 0, W / 2, D, top + 10)]);
    for (const [side, a] of [['front', 0], ['back', D]]) T.at(0, a, (b) => decoFace(b, T, F[side], 0, top, 3, rnd));
    for (const s of ['left', 'right']) T.at(s === 'left' ? -W / 2 : W / 2, D / 2, (b) => decoFace(b, T, F[s], 0, top, 3, rnd, false));
  },
  monument(T) {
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
};

// ---------------------------------------------------------------- modernist
function ribbonFace(b, T, F, y0, floors, fh, rnd) {
  for (let f = 0; f <= floors; f++) b.line(M.at(T, F, 0, y0 + f * fh, 0.06), M.at(T, F, F.len, y0 + f * fh, 0.06), C.white);
  for (let a = 0; a <= F.len + 0.01; a += 1.6) b.line(M.at(T, F, a, y0, 0.06), M.at(T, F, a, y0 + floors * fh, 0.06), C.glass);
  for (let f = 0; f < floors; f++) for (let a = 0; a + 1.6 <= F.len; a += 1.6) if (rnd() < 0.08) M.glass(b, T, F, a + 0.1, a + 1.5, y0 + f * fh + 0.3, y0 + (f + 1) * fh - 0.3);
}
BUILD.modernist = {
  seat(T, rnd) {
    // a long low plinth you can walk up onto, a dome and a bowl on its roof,
    // and behind it twin slab towers joined by a bridge
    const W = 200, D = 60, H = 10;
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
    T.at(-45, D / 2, (b) => {
      const rings = [];
      for (let k = 0; k <= 6; k++) { const t = k / 6 * Math.PI / 2; rings.push(circlePoly(-45, D / 2, Math.max(0.8, 18 * Math.cos(t)), 20).map(([x, z]) => [x, H + 12 * Math.sin(t), z])); }
      for (let k = 0; k < rings.length; k++) { b.ring(rings[k], C.white); if (k) for (let i = 0; i < 20; i++) { b.line(rings[k - 1][i], rings[k][i], C.white); b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % 20], rings[k][(i + 1) % 20], rings[k][i]); } }
    }, [T.col(-63, D / 2 - 18, -27, D / 2 + 18, H + 12)]);
    T.at(45, D / 2, (b) => {
      // the bowl: an upturned dome on a short stem
      b.prism(circlePoly(45, D / 2, 5, 12), H, H + 3, C.white);
      const rings = [];
      for (let k = 0; k <= 6; k++) { const t = k / 6; rings.push(circlePoly(45, D / 2, lerp(8, 28, Math.sin(t * Math.PI / 2)), 24).map(([x, z]) => [x, H + 3 + 12 * t * t, z])); }
      for (let k = 0; k < rings.length; k++) { b.ring(rings[k], C.white); if (k) for (let i = 0; i < 24; i++) { b.line(rings[k - 1][i], rings[k][i], C.white); b.quad(rings[k - 1][i], rings[k - 1][(i + 1) % 24], rings[k][(i + 1) % 24], rings[k][i]); } }
    }, [T.col(17, D / 2 - 28, 73, D / 2 + 28, H + 15)]);
    const fl = 28, fh = 3.2, th = fl * fh;
    for (const s of [-1, 1]) {
      const x0 = s < 0 ? -30 : 4, x1 = s < 0 ? -4 : 30, z0 = D + 6, z1 = D + 18, Ft = M.faces(x0, z0, x1, z1);
      T.at((x0 + x1) / 2, z0, (b) => {
        box(b, x0, -0.5, z0, x1, th, z1, C.white);
        ribbonFace(b, T, Ft.front, 0, fl, fh, rnd); ribbonFace(b, T, Ft.back, 0, fl, fh, rnd);
        for (const f of [Ft.left, Ft.right]) M.slab(b, T, f, 0, f.len, 0, th, 0, 0.3, C.white);
      }, [T.col(x0, z0, x1, z1, th)]);
    }
    T.at(0, D + 12, (b) => box(b, -4, 12 * fh, D + 7, 4, 15 * fh, D + 17, C.white), [T.col(-4, D + 7, 4, D + 17, 15 * fh, { bottom: 12 * fh })]);
  },
  ministry(T, W, D, rnd) {
    // a glass slab on pilotis with a screen of sun-shade fins on its front
    const lift = 4, fl = 10, fh = 3.3, z0 = 22, z1 = 40, top = lift + fl * fh, F = M.faces(-W / 2, z0, W / 2, z1);
    T.at(0, (z0 + z1) / 2, (b) => {
      for (let x = -W / 2 + 3; x <= W / 2 - 3; x += 8) for (const z of [z0 + 3, z1 - 3]) b.prism(circlePoly(x, z, 0.6, 8), -0.5, lift, C.white);
      box(b, -W / 2, lift, z0, W / 2, top, z1, C.white);
    }, [T.col(-W / 2, z0, W / 2, z1, top, { bottom: lift })]);
    T.at(0, z0, (b) => { ribbonFace(b, T, F.front, lift, fl, fh, rnd); for (let a = 0; a <= F.len; a += 1.6) b.line(M.at(T, F.front, a, lift, 0.9), M.at(T, F.front, a, top, 0.9), C.white); });
    T.at(0, z1, (b) => ribbonFace(b, T, F.back, lift, fl, fh, rnd));
  },
  monument(T) {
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

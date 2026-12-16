// Accumulates faces + coloured edge lines, then builds BufferGeometries.
// One chunk = one builder = up to 3 draw calls: faces, decals, lines.
//  - faces: occluders (black) or textured ground; each face vertex carries
//    surface weights read by the ground shader (see SURF and ground.js)
//  - decals: flat faces 10cm above the ground (runways, access roads, pads)
//    drawn without polygon offset so they always win against the ground
//  - lines: the wireframe itself, with per-vertex colours
// Coordinates are stored relative to an origin (the chunk corner) to keep
// float precision good far from the world origin.
import * as THREE from 'three';

const _c = new THREE.Color();
const colorCache = new Map();
export function rgb(hex) {
  let c = colorCache.get(hex);
  if (!c) { _c.setHex(hex); c = [_c.r, _c.g, _c.b]; colorCache.set(hex, c); }
  return c;
}

// Surface weights for faces: [sand, rock, snow, natural]. natural=0 means
// plain black (buildings, roads, the car); grass is whatever's left over.
export const SURF = {
  NONE: [0, 0, 0, 0],
  GRASS: [0, 0, 0, 1],
  ROCK: [0, 1, 0, 1],
  LIT: [-1, 0, 0, 0],     // glowing window pane
  WATER: [-2, 0, 0, 0],   // animated river surface
  CONCRETE: [0, 0, 0, 0, 1],   // slabbed concrete (aprons, pads, crawlerway)
};

// ---- 2D footprint helpers ([[x,z], ...]) ----
export function rectPoly(x0, z0, x1, z1) { return [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]; }
export function circlePoly(cx, cz, r, n, rot = 0) {
  return Array.from({ length: n }, (_, i) => {
    const a = rot + (i / n) * Math.PI * 2;
    return [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  });
}
// rectangle with its corners cut off (octagon-ish)
export function chamferPoly(x0, z0, x1, z1, c) {
  return [[x0 + c, z0], [x1 - c, z0], [x1, z0 + c], [x1, z1 - c], [x1 - c, z1], [x0 + c, z1], [x0, z1 - c], [x0, z0 + c]];
}
// rotated rectangle centred on (cx,cz), width w (local x), length l (local z)
export function orientedRect(cx, cz, w, l, yaw) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return [[-w / 2, -l / 2], [w / 2, -l / 2], [w / 2, l / 2], [-w / 2, l / 2]]
    .map(([x, z]) => [cx + x * c + z * s, cz - x * s + z * c]);
}
export function scalePoly(poly, cx, cz, s) { return poly.map(([x, z]) => [cx + (x - cx) * s, cz + (z - cz) * s]); }
export function polyBounds(poly) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (const [x, z] of poly) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  return { x0, z0, x1, z1 };
}

export class GeoBuilder {
  constructor(ox = 0, oy = 0, oz = 0) {
    this.ox = ox; this.oy = oy; this.oz = oz;
    // Two face layers: normal faces, and "decals" (runways, pads, access
    // roads) that lie just above the ground and must always win against it.
    this.faceLayer = { f: [], m: [], m2: [] };
    this.decalLayer = { f: [], m: [], m2: [] };
    this.layer = this.faceLayer;
    this.l = [];   // line positions
    this.c = [];   // line colours
    this.mat = SURF.NONE;   // surface for faces added from now on
  }

  decals(on) { this.layer = on ? this.decalLayer : this.faceLayer; }

  // surface weights [sand, rock, snow, natural, concrete] (see ground shader)
  tri(a, b, c, ma = this.mat, mb = ma, mc = ma) {
    const { ox, oy, oz } = this;
    const { f, m, m2 } = this.layer;
    f.push(a[0] - ox, a[1] - oy, a[2] - oz, b[0] - ox, b[1] - oy, b[2] - oz, c[0] - ox, c[1] - oy, c[2] - oz);
    m.push(ma[0], ma[1], ma[2], ma[3], mb[0], mb[1], mb[2], mb[3], mc[0], mc[1], mc[2], mc[3]);
    m2.push(ma[4] || 0, mb[4] || 0, mc[4] || 0);
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }
  // quad with a surface per corner (terrain blends between biomes)
  quadM(a, b, c, d, ma, mb, mc, md) { this.tri(a, b, c, ma, mb, mc); this.tri(a, c, d, ma, mc, md); }

  line(a, b, col) {
    const { ox, oy, oz, l, c } = this;
    l.push(a[0] - ox, a[1] - oy, a[2] - oz, b[0] - ox, b[1] - oy, b[2] - oz);
    c.push(col[0], col[1], col[2], col[0], col[1], col[2]);
  }
  line2(a, b, ca, cb) {
    const { ox, oy, oz, l, c } = this;
    l.push(a[0] - ox, a[1] - oy, a[2] - oz, b[0] - ox, b[1] - oy, b[2] - oz);
    c.push(ca[0], ca[1], ca[2], cb[0], cb[1], cb[2]);
  }

  // Closed polygon ring of lines
  ring(pts, col) {
    for (let i = 0; i < pts.length; i++) this.line(pts[i], pts[(i + 1) % pts.length], col);
  }

  // Axis aligned box. faces=false for see-through frames.
  box(x0, y0, z0, x1, y1, z1, col, faces = true) {
    const b = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
    const t = [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]];
    this.ring(b, col); this.ring(t, col);
    for (let i = 0; i < 4; i++) this.line(b[i], t[i], col);
    if (faces) {
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; this.quad(b[i], b[j], t[j], t[i]); }
      this.quad(t[0], t[1], t[2], t[3]);
    }
  }

  // Horizontal rectangle outline (e.g. floor bands)
  rect(x0, y, z0, x1, z1, col) {
    this.ring([[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], col);
  }

  // A solid beam (square tube) from point a to point c, w0 thick at a and w1
  // at c (tapered legs, girders, struts). Works at any angle: the tube's
  // sides are found from its direction, and a vertical beam faces x and z.
  beam(a, c, w0, col, w1 = w0, faces = true) {
    const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], L = Math.hypot(dx, dy, dz) || 1;
    const d = [dx / L, dy / L, dz / L];
    // side = d x up (or x if the beam is vertical), up2 = side x d
    let sx = -d[2], sy = 0, sz = d[0];
    let sl = Math.hypot(sx, sz);
    if (sl < 1e-3) { sx = 1; sz = 0; sl = 1; }
    sx /= sl; sz /= sl;
    const ux = sy * d[2] - sz * d[1], uy = sz * d[0] - sx * d[2], uz = sx * d[1] - sy * d[0];
    const ring = (p, w) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) => [p[0] + (sx * i + ux * j) * w / 2, p[1] + (sy * i + uy * j) * w / 2, p[2] + (sz * i + uz * j) * w / 2]);
    const r0 = ring(a, w0), r1 = ring(c, w1);
    this.ring(r0, col); this.ring(r1, col);
    for (let i = 0; i < 4; i++) {
      this.line(r0[i], r1[i], col);
      if (faces) this.quad(r0[i], r0[(i + 1) % 4], r1[(i + 1) % 4], r1[i]);
    }
    if (faces) { this.quad(r0[3], r0[2], r0[1], r0[0]); this.quad(r1[0], r1[1], r1[2], r1[3]); }
  }

  // Pitched (gable) roof on top of box footprint, ridge along longer axis
  gable(x0, y, z0, x1, z1, rise, col) {
    const alongX = (x1 - x0) >= (z1 - z0);
    const top = y + rise;
    if (alongX) {
      const zm = (z0 + z1) / 2;
      const r0 = [x0, top, zm], r1 = [x1, top, zm];
      this.line(r0, r1, col);
      this.line([x0, y, z0], r0, col); this.line([x0, y, z1], r0, col);
      this.line([x1, y, z0], r1, col); this.line([x1, y, z1], r1, col);
      this.quad([x0, y, z0], [x1, y, z0], r1, r0);
      this.quad([x1, y, z1], [x0, y, z1], r0, r1);
      this.tri([x0, y, z0], r0, [x0, y, z1]);
      this.tri([x1, y, z0], [x1, y, z1], r1);
    } else {
      const xm = (x0 + x1) / 2;
      const r0 = [xm, top, z0], r1 = [xm, top, z1];
      this.line(r0, r1, col);
      this.line([x0, y, z0], r0, col); this.line([x1, y, z0], r0, col);
      this.line([x0, y, z1], r1, col); this.line([x1, y, z1], r1, col);
      this.quad([x0, y, z0], [x0, y, z1], r1, r0);
      this.quad([x1, y, z1], [x1, y, z0], r0, r1);
      this.tri([x0, y, z0], r0, [x1, y, z0]);
      this.tri([x0, y, z1], [x1, y, z1], r1);
    }
  }

  // Vertical prism from a convex 2D footprint [[x,z],...]: rotated rects,
  // octagons, circles... sub = extra vertical lines per side (window mullions)
  prism(poly, y0, y1, col, faces = true, sub = 1) {
    const n = poly.length;
    const b = poly.map(([x, z]) => [x, y0, z]), t = poly.map(([x, z]) => [x, y1, z]);
    this.ring(b, col); this.ring(t, col);
    for (let i = 0; i < n; i++) {
      this.line(b[i], t[i], col);
      const j = (i + 1) % n;
      for (let s = 1; s < sub; s++) {
        const f = s / sub;
        const x = b[i][0] + (b[j][0] - b[i][0]) * f, z = b[i][2] + (b[j][2] - b[i][2]) * f;
        this.line([x, y0, z], [x, y1, z], col);
      }
      if (faces) this.quad(b[i], b[j], t[j], t[i]);
    }
    if (faces) for (let i = 1; i < n - 1; i++) this.tri(t[0], t[i], t[i + 1]);
  }

  polyRing(poly, y, col) { this.ring(poly.map(([x, z]) => [x, y, z]), col); }

  // n-sided cone (trees), apex above centre
  cone(x, y, z, r, h, n, col, faces = true) {
    const apex = [x, y + h, z];
    const pts = [];
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      pts.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r]);
    }
    this.ring(pts, col);
    for (let i = 0; i < n; i++) {
      this.line(pts[i], apex, col);
      if (faces) this.tri(pts[i], pts[(i + 1) % n], apex);
    }
  }

  build() {
    const out = {};
    const faceGeo = (L) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(L.f, 3));
      g.setAttribute('surf', new THREE.Float32BufferAttribute(L.m, 4));
      g.setAttribute('surf2', new THREE.Float32BufferAttribute(L.m2, 1));
      g.computeBoundingSphere();
      return g;
    };
    if (this.faceLayer.f.length) out.faces = faceGeo(this.faceLayer);
    if (this.decalLayer.f.length) out.decals = faceGeo(this.decalLayer);
    if (this.l.length) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.l, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(this.c, 3));
      g.computeBoundingSphere();
      out.lines = g;
    }
    return out;
  }
}

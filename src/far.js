// The far view: what you see from high up. The real world only exists for
// 500 m round you, so without this a jet at 3 km would look down on fog. This
// draws a coarse version of the land out to 13 km: hills, the sea, the
// coastline, highways and the lights of towns.
//
// Rules:
//  - it only shows when you're high enough to see past the near world:
//    main.js widens the fog with height, and below ~150 m it hides all of it
//  - 2 km tiles, a sample every 200 m (baseHeight: no rivers or roads cut in),
//    built nearest-first within a time budget, each in a fixed slot of ONE
//    line buffer and ONE face buffer - two draw calls however many tiles
//  - it gives way to the real world: a hole round wherever the chunks are
//    loaded (the last streaming centre), and it sits 3 m low
//  - a very low-detail copy of what's really there, and nothing else: the
//    land tinted like the ground shader (grass, woods, desert, rock, snow,
//    town grey; the sea dark blue) and shaded by its slope; contours every
//    30 m; the highways in amber; coastlines and rivers; little trees in the
//    woods; each town as blocks round its crossroads (a city's tallest in the
//    middle) with its street lights
//  - TRAP: no lattice of plain grid lines. From an airliner that was all you
//    saw between towns: 'an empty grid pattern' (Ed, 16 Dec)
//  - colours are bytes (normalised), a quarter of the memory of floats:
//    RGBA, with A the 'tall' flag. TRAP: four bytes, never three (or a
//    separate one-byte flag) - Windows' GPUs (ANGLE/D3D) can't read those
//    and convert every upload; headless Chrome's GPU process crashed on it
import * as THREE from 'three';
import { HIGHWAY, LAND_LIFT, RIVER_FREQ, ZONE, SNOW, RANGE, smoothstep } from './world.js';
import { mulberry32, hash32 } from './noise.js';

export const FAR = { tile: 2000, step: 200, radius: 13000, slots: 150, hole: 450, sink: 3, rangeSink: 70, fog: 11500, contour: 30, shade: 9, bright: { day: 1, dusk: 0.8, night: 0.4 } };   // fog: as far as you see - short of the tiles, so their edge never shows
const N = FAR.tile / FAR.step;            // cells a side (11 samples)
const LV = 2600;                          // line vertices a slot (the busiest of 1,432 tiles used 2,516)
const FV = N * N * 6 + 2400;              // face vertices a slot: the land, then up to 80 town blocks (TRAP: bigger slots crashed a GPU process)
const C = {
  grass: [0.08, 0.36, 0.17], desert: [0.5, 0.32, 0.1], rock: [0.4, 0.4, 0.46], snow: [0.75, 0.8, 0.88],
  sea: [0.025, 0.07, 0.19], coast: [0.45, 0.85, 1], road: [0.55, 0.36, 0.09],
  river: [0.3, 0.6, 1], wave: [0.07, 0.15, 0.28], tree: [0.07, 0.3, 0.12], block: [0.006, 0.006, 0.009], edge: [0.42, 0.47, 0.58],
  // the land's faces (before the slope shading)
  fGrass: [0.017, 0.055, 0.024], fForest: [0.006, 0.032, 0.016], fDesert: [0.085, 0.054, 0.024], fRock: [0.043, 0.043, 0.051],
  fSnow: [0.3, 0.33, 0.4], fTown: [0.036, 0.036, 0.04], water: [0.008, 0.03, 0.08],
  lights: [[1, 0.9, 0.6], [1, 0.75, 0.35], [1, 0.95, 0.85], [1, 0.6, 0.25], [0.6, 0.9, 1]],
};

const mixc = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];

function material(faces) {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), holeC: { value: new THREE.Vector2() }, holeR: { value: 0 }, tallR: { value: 0 }, bright: { value: 1 } },
    vertexColors: true, fog: true,
    polygonOffset: faces, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
    vertexShader: `
      varying vec3 vCol; varying vec2 vXZ; varying float vTall;
      #include <fog_pars_vertex>
      void main() {
        vCol = color.rgb; vTall = color.a;      // (RGBA: three makes color a vec4)
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec2 holeC; uniform float holeR; uniform float tallR; uniform float bright;
      varying vec3 vCol; varying vec2 vXZ; varying float vTall;
      #include <fog_pars_fragment>
      void main() {
        // the real world is here. TRAP: what stands up (town blocks, lights,
        // trees) needs the whole loaded radius cleared, or it pokes up beside
        // the real buildings; the land sits 3 m low, so its hole can be smaller
        if (distance(vXZ, holeC) < (vTall > 0.5 ? tallR : holeR)) discard;
        gl_FragColor = vec4(vCol * bright, 1.0);
        #include <colorspace_fragment>
        #include <fog_fragment>
      }`,
  });
}

export class FarView {
  constructor(world, scene) {
    this.world = world;
    const make = (n) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(new Uint8Array(n * 4), 4, true).setUsage(THREE.DynamicDrawUsage));
      return g;
    };
    this.lineMat = material(false); this.faceMat = material(true);
    this.lines = new THREE.LineSegments(make(FAR.slots * LV), this.lineMat);
    this.faces = new THREE.Mesh(make(FAR.slots * FV), this.faceMat);
    for (const m of [this.lines, this.faces]) { m.frustumCulled = false; m.visible = false; scene.add(m); }
    this.tiles = new Map();                     // "I,J" -> slot
    this.free = Array.from({ length: FAR.slots }, (_, i) => FAR.slots - 1 - i);
    this.origin = null;                          // vertices are kept relative to this (float precision)
    this.built = 0;
    this.tallHole = FAR.hole;                   // main.js: the loaded world's radius (it changes with quality)
  }

  // the land dims with the sky (at night the towns' lights are what you see);
  // its lines keep their colour
  setSky(name) { this.faceMat.uniforms.bright.value = FAR.bright[name] ?? 1; }

  // Each frame: show it or not, move the hole, free far tiles, build near ones
  update(cx, cz, holeX, holeZ, show, budgetMs = 2) {
    this.lines.visible = this.faces.visible = show;
    for (const m of [this.lineMat, this.faceMat]) { m.uniforms.holeC.value.set(holeX, holeZ); m.uniforms.holeR.value = FAR.hole; m.uniforms.tallR.value = Math.max(FAR.hole, this.tallHole); }
    if (!show) return;
    // a long way from the origin: start again round here
    if (!this.origin || Math.hypot(cx - this.origin[0], cz - this.origin[1]) > 60000) {
      for (const slot of this.tiles.values()) this.clear(slot);
      this.tiles.clear();
      this.free = Array.from({ length: FAR.slots }, (_, i) => FAR.slots - 1 - i);
      this.origin = [Math.round(cx / FAR.tile) * FAR.tile, Math.round(cz / FAR.tile) * FAR.tile];
      for (const m of [this.lines, this.faces]) m.position.set(this.origin[0], 0, this.origin[1]);
    }
    const T = FAR.tile, R = FAR.radius, ci = Math.floor(cx / T), cj = Math.floor(cz / T), n = Math.ceil(R / T);
    const dist = (I, J) => Math.hypot((I + 0.5) * T - cx, (J + 0.5) * T - cz);
    for (const [key, slot] of this.tiles) {
      const [I, J] = key.split(',').map(Number);
      if (dist(I, J) > R + T) { this.clear(slot); this.tiles.delete(key); this.free.push(slot); }
    }
    const want = [];
    for (let I = ci - n; I <= ci + n; I++) for (let J = cj - n; J <= cj + n; J++) {
      const d = dist(I, J);
      if (d <= R && !this.tiles.has(I + ',' + J)) want.push([d, I, J]);
    }
    want.sort((a, b) => a[0] - b[0]);
    const t0 = performance.now();
    for (const [, I, J] of want) {
      if (!this.free.length || performance.now() - t0 > budgetMs) break;
      const slot = this.free.pop();
      this.build(I, J, slot);
      this.tiles.set(I + ',' + J, slot);
      this.built++;
    }
  }

  clear(slot) {
    for (const [mesh, per] of [[this.lines, LV], [this.faces, FV]]) {
      for (const name of ['position', 'color']) {
        const a = mesh.geometry.attributes[name], per3 = per * a.itemSize;
        a.array.fill(0, slot * per3, (slot + 1) * per3);
        a.addUpdateRange(slot * per3, per3);
        a.needsUpdate = true;
      }
    }
  }

  // one 2 km tile into its slot
  build(I, J, slot) {
    const w = this.world, S = FAR.step, x0 = I * FAR.tile, z0 = J * FAR.tile, ox = this.origin[0], oz = this.origin[1];
    const M = N + 1, E = M + 2, rnd = mulberry32(hash32(I, J, 616));
    // heights on a grid one sample bigger all round, so the slope shading
    // matches across tile edges (no seams)
    const H = new Float32Array(E * E);
    for (let j = 0; j < E; j++) for (let i = 0; i < E; i++) {
      const x = x0 + (i - 1) * S, z = z0 + (j - 1) * S;
      // sunk under the real ground so it never shows through - deeper in a mountain range, where 200 m
      // samples miss the ridges and the coarse surface can rise above the real one between them
      H[j * E + i] = w.coast(x, z) < 0 ? 0 : Math.max(0.2, w.baseHeight(x, z) - FAR.sink - FAR.rangeSink * w.rangeEnv(x, z, w._who, w._raw));
    }
    const h = new Float32Array(M * M), c = new Float32Array(M * M), y = new Float32Array(M * M);
    const rv = new Float32Array(M * M), rm = new Float32Array(M * M), fo = new Float32Array(M * M), dn = new Float32Array(M * M);
    const face = [], line = [];
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = x0 + i * S, z = z0 + j * S, k = j * M + i;
      h[k] = H[(j + 1) * E + i + 1];
      const coast = w.coast(x, z);
      // a highway needs land, and stops at a mountain range (world.roadEnds)
      c[k] = coast > 0 && w.rangeEnv(x, z, w._who, w._raw) > RANGE.road ? 0 : coast;
      if (coast < 0) { face.push(C.water); line.push(C.sea); continue; }
      y[k] = w.baseHeight(x, z);
      const b = w.biome(x, z);
      fo[k] = w.forest(x, z); dn[k] = w.density(x, z);
      rv[k] = w.nRiver(x * RIVER_FREQ, z * RIVER_FREQ); rm[k] = smoothstep(-0.1, 0.2, w.nRiverMask(x * 0.00025, z * 0.00025));
      // like the ground shader: desert, rock on the mountains, snow on the tops
      let fc = C.fGrass, lc = C.grass;
      if (y[k] > SNOW[0] + 8) { fc = C.fSnow; lc = C.snow; }
      else if (b.mountain > 0.45) { fc = C.fRock; lc = C.rock; }
      else if (b.desert > 0.5) { fc = C.fDesert; lc = C.desert; }
      else if (fo[k] > 0.45) fc = mixc(fc, C.fForest, Math.min(1, (fo[k] - 0.45) * 4));
      if (dn[k] > ZONE.SUBURB) fc = mixc(fc, C.fTown, Math.min(1, (dn[k] - ZONE.SUBURB) * 6));
      // slope shading, lit from the north-west, so the hills read from above
      const gx = (H[(j + 1) * E + i + 2] - H[(j + 1) * E + i]) / (2 * S), gz = (H[(j + 2) * E + i + 1] - H[j * E + i + 1]) / (2 * S);
      const sh = Math.min(1.7, Math.max(0.45, 1 + (gx + gz) * FAR.shade));
      face.push([fc[0] * sh, fc[1] * sh, fc[2] * sh]);
      const lit = 0.55 + Math.min(0.6, Math.max(0, y[k] - LAND_LIFT) / 120);
      line.push([lc[0] * lit, lc[1] * lit, lc[2] * lit]);
    }
    // ---- lines: only real things (no lattice - from up high that was an empty grid)
    const lp = this.lines.geometry.attributes.position.array, lcol = this.lines.geometry.attributes.color.array;
    let tall = 0;                                // 255 while drawing what stands up
    let v = slot * LV;
    const vEnd = (slot + 1) * LV;
    const seg = (ax, ay, az, bx, by, bz, k) => {
      if (v + 2 > vEnd) return;
      const i = v * 3, q = v * 4;
      lp[i] = ax - ox; lp[i + 1] = ay; lp[i + 2] = az - oz;
      lp[i + 3] = bx - ox; lp[i + 4] = by; lp[i + 5] = bz - oz;
      lcol[q] = lcol[q + 4] = k[0] * 255; lcol[q + 1] = lcol[q + 5] = k[1] * 255; lcol[q + 2] = lcol[q + 6] = k[2] * 255; lcol[q + 3] = lcol[q + 7] = tall;
      v += 2;
    };
    // the highways, on the 800 m grid where both ends are land
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const k = j * M + i, x = x0 + i * S, z = z0 + j * S;
      if (i < N && z % HIGHWAY === 0 && c[k] > 0 && c[k + 1] > 0) seg(x, h[k] + 0.5, z, x + S, h[k + 1] + 0.5, z, C.road);
      if (j < N && x % HIGHWAY === 0 && c[k] > 0 && c[k + M] > 0) seg(x, h[k] + 0.5, z, x, h[k + M] + 0.5, z + S, C.road);
    }
    // marching squares round each cell: where field f crosses `at`
    const cross = (i, j, f, at) => {
      const ks = [j * M + i, j * M + i + 1, (j + 1) * M + i + 1, (j + 1) * M + i];
      const ps = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]], out = [];
      for (let e = 0; e < 4; e++) {
        const a = f[ks[e]] - at, b = f[ks[(e + 1) % 4]] - at;
        if ((a < 0) !== (b < 0)) {
          const t = a / (a - b), [pi, pj] = ps[e], [qi, qj] = ps[(e + 1) % 4], ka = ks[e], kb = ks[(e + 1) % 4];
          out.push([x0 + (pi + (qi - pi) * t) * S, h[ka] + (h[kb] - h[ka]) * t, z0 + (pj + (qj - pj) * t) * S]);
        }
      }
      return out;
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const k = j * M + i, ks = [k, k + 1, k + M + 1, k + M];
      // the coastline
      const cs = cross(i, j, c, 0);
      for (let e = 0; e + 1 < cs.length; e += 2) seg(cs[e][0], 1.5, cs[e][2], cs[e + 1][0], 1.5, cs[e + 1][2], C.coast);
      // open sea: a few faint wave crests, so it has a surface and a scale
      if (ks.every((q) => c[q] < -150)) {
        for (let q = 0; q < 1; q++) {
          const wx = x0 + (i + rnd()) * S, wz = z0 + (j + rnd()) * S, l = 20 + rnd() * 25;
          seg(wx - l, 0.6, wz, wx + l, 0.6, wz + l * 0.2, C.wave);
        }
      }
      if (ks.some((q) => c[q] < 0)) continue;
      // contours every FAR.contour metres: the shape of the land, like a map
      let lo = Infinity, hi = -Infinity;
      for (const q of ks) { lo = Math.min(lo, y[q]); hi = Math.max(hi, y[q]); }
      for (let L = Math.ceil(lo / FAR.contour) * FAR.contour; L < hi; L += FAR.contour) {
        const p = cross(i, j, y, L), col = line[k], dim = [col[0] * 0.75, col[1] * 0.75, col[2] * 0.75];
        for (let e = 0; e + 1 < p.length; e += 2) seg(p[e][0], p[e][1] + 0.6, p[e][2], p[e + 1][0], p[e + 1][1] + 0.6, p[e + 1][2], dim);
      }
      // rivers: where the river noise crosses zero (and the river is running there)
      if ((rm[ks[0]] + rm[ks[1]] + rm[ks[2]] + rm[ks[3]]) / 4 > 0.15 && Math.max(dn[ks[0]], dn[ks[2]]) < 0.3) {
        const p = cross(i, j, rv, 0);
        for (let e = 0; e + 1 < p.length; e += 2) seg(p[e][0], p[e][1] + 0.8, p[e][2], p[e + 1][0], p[e + 1][1] + 0.8, p[e + 1][2], C.river);
      }
      // woods: a few little trees in each wooded cell (not in town)
      tall = 255;
      const f = (fo[ks[0]] + fo[ks[1]] + fo[ks[2]] + fo[ks[3]]) / 4;
      if (f > 0.45 && dn[k] < ZONE.SUBURB) {
        for (let q = Math.round((f - 0.35) * 8); q > 0; q--) {
          const tx = x0 + (i + rnd()) * S, tz = z0 + (j + rnd()) * S, ty = Math.max(1, w.baseHeight(tx, tz) - FAR.sink);
          seg(tx - 9, ty, tz, tx, ty + 22, tz, C.tree); seg(tx, ty + 22, tz, tx + 9, ty, tz, C.tree);
        }
      }
    }
    // ---- faces: the land (shaded), then the towns' blocks
    tall = 0;
    const fp = this.faces.geometry.attributes.position.array, fcol = this.faces.geometry.attributes.color.array;
    let f = slot * FV;
    const fEnd = (slot + 1) * FV;
    const put = (x, yy, z, k) => {
      const o = f * 3, q = f * 4;
      fp[o] = x - ox; fp[o + 1] = yy; fp[o + 2] = z - oz; fcol[q] = k[0] * 255; fcol[q + 1] = k[1] * 255; fcol[q + 2] = k[2] * 255; fcol[q + 3] = tall;
      f++;
    };
    const vert = (i, j) => { const k = j * M + i; put(x0 + i * S, h[k], z0 + j * S, face[k]); };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { vert(i, j); vert(i, j + 1); vert(i + 1, j + 1); vert(i, j); vert(i + 1, j + 1); vert(i + 1, j); }
    const quad = (a, b, c2, d, k) => { put(...a, k); put(...b, k); put(...c2, k); put(...a, k); put(...c2, k); put(...d, k); };
    tall = 255;
    // a town, very low detail: blocks round its crossroads (taller in a city's
    // middle), clear of the highways, and the lights of its streets
    for (let a = Math.ceil(x0 / HIGHWAY); a * HIGHWAY < x0 + FAR.tile; a++) for (let b = Math.ceil(z0 / HIGHWAY); b * HIGHWAY < z0 + FAR.tile; b++) {
      const st = w.settlementAt(a, b);
      if (!st) continue;
      const tr = mulberry32(hash32(a, b, 515)), city = st.kind === 'city', town = st.kind === 'town';
      const n = city ? 28 : town ? 14 : 5, gy = Math.max(1, w.baseHeight(st.x, st.z)) - FAR.sink;
      for (let q = 0; q < n && f + 30 <= fEnd; q++) {
        const r = st.radius * 0.7 * Math.pow(tr(), 0.8), t = tr() * Math.PI * 2;
        const bx = st.x + Math.cos(t) * r, bz = st.z + Math.sin(t) * r;
        const s = (city ? 10 : town ? 7 : 5) + tr() * (city ? 12 : 7);
        if (Math.abs(bx - st.x) < s + 12 || Math.abs(bz - st.z) < s + 12) continue;     // the highways through the middle
        if (w.coast(bx, bz) < 30) continue;
        const near = 1 - r / (st.radius * 0.7);
        const top = gy + (city ? 14 + near * near * 80 * (0.4 + tr()) : town ? 8 + tr() * 12 : 5 + tr() * 4);
        const P = [[bx - s, bz - s], [bx + s, bz - s], [bx + s, bz + s], [bx - s, bz + s]];
        for (let e = 0; e < 4; e++) {
          const [px, pz] = P[e], [qx, qz] = P[(e + 1) % 4];
          quad([px, gy, pz], [qx, gy, qz], [qx, top, qz], [px, top, pz], C.block);
          seg(px, top, pz, qx, top, qz, C.edge);
          seg(px, gy, pz, px, top, pz, C.edge);
        }
        quad([P[0][0], top, P[0][1]], [P[1][0], top, P[1][1]], [P[2][0], top, P[2][1]], [P[3][0], top, P[3][1]], C.block);
      }
      const lights = mulberry32(hash32(a, b, 517)), nl = city ? 40 : town ? 16 : 5, arm = city ? 12 : 9;
      for (let q = 0; q < nl; q++) {
        const r = st.radius * 0.85 * Math.sqrt(lights()), t = lights() * Math.PI * 2, x = st.x + Math.cos(t) * r, z = st.z + Math.sin(t) * r;
        const k = C.lights[Math.floor(lights() * C.lights.length)], ly = gy + 4;
        seg(x - arm, ly, z, x + arm, ly, z, k); seg(x, ly, z - arm, x, ly, z + arm, k);
      }
    }
    // the unused ends of the slots stay empty, then the whole slots upload
    lp.fill(0, v * 3, vEnd * 3); lcol.fill(0, v * 4, vEnd * 4);
    fp.fill(0, f * 3, fEnd * 3); fcol.fill(0, f * 4, fEnd * 4);
    for (const [mesh, per] of [[this.lines, LV], [this.faces, FV]]) {
      for (const name of ['position', 'color']) {
        const at = mesh.geometry.attributes[name], per3 = per * at.itemSize;
        at.addUpdateRange(slot * per3, per3);
        at.needsUpdate = true;
      }
    }
  }
}

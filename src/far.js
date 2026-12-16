// The far view: what you see from high up. The real world only exists for
// 500 m round you, so without this a jet at 3 km would look down on fog. This
// draws a coarse version of the land out to 16 km: hills, the sea, the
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
//  - colours like the ground shader's: grass, desert, rock and snow lines
//    over dark faces; the sea dark blue; the coastline bright; highways on
//    the 800 m grid in amber; towns as clusters of lights (cities biggest)
import * as THREE from 'three';
import { HIGHWAY, LAND_LIFT } from './world.js';
import { mulberry32, hash32 } from './noise.js';

export const FAR = { tile: 2000, step: 200, radius: 16000, slots: 230, hole: 450, sink: 3, fog: 14000 };   // fog: as far as you see - short of the tiles, so their edge never shows
const N = FAR.tile / FAR.step;            // cells a side (11 samples)
const LV = 1800;                          // line vertices a slot
const FV = N * N * 6;                     // face vertices a slot
const C = {
  grass: [0.08, 0.36, 0.17], desert: [0.5, 0.32, 0.1], rock: [0.4, 0.4, 0.46], snow: [0.75, 0.8, 0.88],
  sea: [0.025, 0.07, 0.19], coast: [0.45, 0.85, 1], road: [0.55, 0.36, 0.09],
  land: [0.012, 0.016, 0.014], water: [0.008, 0.022, 0.06],
  lights: [[1, 0.9, 0.6], [1, 0.75, 0.35], [1, 0.95, 0.85], [1, 0.6, 0.25], [0.6, 0.9, 1]],
};

function material(faces) {
  return new THREE.ShaderMaterial({
    uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), holeC: { value: new THREE.Vector2() }, holeR: { value: 0 } },
    vertexColors: true, fog: true,
    polygonOffset: faces, polygonOffsetFactor: 2, polygonOffsetUnits: 2,
    vertexShader: `
      varying vec3 vCol; varying vec2 vXZ;
      #include <fog_pars_vertex>
      void main() {
        vCol = color;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vXZ = wp.xz;
        vec4 mvPosition = viewMatrix * wp;
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: `
      uniform vec2 holeC; uniform float holeR;
      varying vec3 vCol; varying vec2 vXZ;
      #include <fog_pars_fragment>
      void main() {
        if (distance(vXZ, holeC) < holeR) discard;      // the real world is here
        gl_FragColor = vec4(vCol, 1.0);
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
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(n * 3), 3).setUsage(THREE.DynamicDrawUsage));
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
  }

  // Each frame: show it or not, move the hole, free far tiles, build near ones
  update(cx, cz, holeX, holeZ, show, budgetMs = 2) {
    this.lines.visible = this.faces.visible = show;
    for (const m of [this.lineMat, this.faceMat]) { m.uniforms.holeC.value.set(holeX, holeZ); m.uniforms.holeR.value = FAR.hole; }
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
        const a = mesh.geometry.attributes[name];
        a.array.fill(0, slot * per * 3, (slot + 1) * per * 3);
        a.addUpdateRange(slot * per * 3, per * 3);
        a.needsUpdate = true;
      }
    }
  }

  // one 2 km tile into its slot
  build(I, J, slot) {
    const w = this.world, S = FAR.step, x0 = I * FAR.tile, z0 = J * FAR.tile, ox = this.origin[0], oz = this.origin[1];
    const M = N + 1, h = new Float32Array(M * M), c = new Float32Array(M * M), col = [];
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const x = x0 + i * S, z = z0 + j * S, k = j * M + i;
      const coast = w.coast(x, z);
      c[k] = coast;
      if (coast < 0) { h[k] = 0; col.push(C.sea); continue; }
      const y = w.baseHeight(x, z), b = w.biome(x, z);
      h[k] = Math.max(0.2, y - FAR.sink);
      // like the ground shader: desert, rock on the mountains, snow on the tops
      let cc = C.grass;
      if (y > LAND_LIFT + 75) cc = C.snow;
      else if (b.mountain > 0.45) cc = C.rock;
      else if (b.desert > 0.5) cc = C.desert;
      // higher ground a little brighter, so the hills read from above
      const lit = 0.55 + Math.min(0.6, Math.max(0, y - LAND_LIFT) / 120);
      col.push([cc[0] * lit, cc[1] * lit, cc[2] * lit]);
    }
    // ---- lines
    const lp = this.lines.geometry.attributes.position.array, lc = this.lines.geometry.attributes.color.array;
    let v = slot * LV, vEnd = (slot + 1) * LV;
    const seg = (ax, ay, az, bx, by, bz, k) => {
      if (v + 2 > vEnd) return;
      let i = v * 3;
      lp[i] = ax - ox; lp[i + 1] = ay; lp[i + 2] = az - oz; lc[i] = k[0]; lc[i + 1] = k[1]; lc[i + 2] = k[2];
      i += 3;
      lp[i] = bx - ox; lp[i + 1] = by; lp[i + 2] = bz - oz; lc[i] = k[0]; lc[i + 1] = k[1]; lc[i + 2] = k[2];
      v += 2;
    };
    const mix = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
    for (let j = 0; j < M; j++) for (let i = 0; i < M; i++) {
      const k = j * M + i, x = x0 + i * S, z = z0 + j * S;
      // lines every 400 m (the faces keep the 200 m shape), or it looks like
      // graph paper; highways every 800 m in amber, so the roads read
      if (i < N && z % (2 * S) === 0) {      // along x; a highway if z is on the 800 m grid and both ends are land
        const k2 = k + 1, road = z % HIGHWAY === 0 && c[k] > 0 && c[k2] > 0;
        seg(x, h[k] + 0.3, z, x + S, h[k2] + 0.3, z, road ? C.road : mix(col[k], col[k2]));
      }
      if (j < N && x % (2 * S) === 0) {
        const k2 = k + M, road = x % HIGHWAY === 0 && c[k] > 0 && c[k2] > 0;
        seg(x, h[k] + 0.3, z, x, h[k2] + 0.3, z + S, road ? C.road : mix(col[k], col[k2]));
      }
    }
    // the coastline: where the coast value crosses zero round each cell
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const ks = [j * M + i, j * M + i + 1, (j + 1) * M + i + 1, (j + 1) * M + i];
      const ps = [[i, j], [i + 1, j], [i + 1, j + 1], [i, j + 1]];
      const cross = [];
      for (let e = 0; e < 4; e++) {
        const a = c[ks[e]], b = c[ks[(e + 1) % 4]];
        if ((a < 0) !== (b < 0)) {
          const t = a / (a - b), [pi, pj] = ps[e], [qi, qj] = ps[(e + 1) % 4];
          cross.push([x0 + (pi + (qi - pi) * t) * S, z0 + (pj + (qj - pj) * t) * S]);
        }
      }
      for (let e = 0; e + 1 < cross.length; e += 2) seg(cross[e][0], 1.5, cross[e][1], cross[e + 1][0], 1.5, cross[e + 1][1], C.coast);
    }
    // the lights of the towns: a cluster round each settlement, more for a city
    for (let a = Math.ceil(x0 / HIGHWAY); a * HIGHWAY < x0 + FAR.tile; a++) for (let b = Math.ceil(z0 / HIGHWAY); b * HIGHWAY < z0 + FAR.tile; b++) {
      const st = w.settlementAt(a, b);
      if (!st) continue;
      const rnd = mulberry32(hash32(a, b, 515)), n = st.kind === 'city' ? 60 : st.kind === 'town' ? 22 : 6;
      const gy = Math.max(1, w.baseHeight(st.x, st.z)) + 4, arm = st.kind === 'city' ? 14 : 10;
      for (let q = 0; q < n; q++) {
        const r = st.radius * 0.85 * Math.sqrt(rnd()), t = rnd() * Math.PI * 2, x = st.x + Math.cos(t) * r, z = st.z + Math.sin(t) * r;
        const k = C.lights[Math.floor(rnd() * C.lights.length)];
        seg(x - arm, gy, z, x + arm, gy, z, k); seg(x, gy, z - arm, x, gy, z + arm, k);
      }
    }
    // ---- faces: dark land, dark blue sea (so hills hide what's behind them)
    const fp = this.faces.geometry.attributes.position.array, fc = this.faces.geometry.attributes.color.array;
    let f = slot * FV;
    const vert = (i, j) => {
      const k = j * M + i, o = f * 3, k2 = c[k] < 0 ? C.water : C.land;
      fp[o] = x0 + i * S - ox; fp[o + 1] = h[k]; fp[o + 2] = z0 + j * S - oz; fc[o] = k2[0]; fc[o + 1] = k2[1]; fc[o + 2] = k2[2];
      f++;
    };
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) { vert(i, j); vert(i, j + 1); vert(i + 1, j + 1); vert(i, j); vert(i + 1, j + 1); vert(i + 1, j); }
    // the unused end of the line slot stays empty, then the whole slot uploads
    lp.fill(0, v * 3, vEnd * 3); lc.fill(0, v * 3, vEnd * 3);
    for (const [mesh, per] of [[this.lines, LV], [this.faces, FV]]) {
      for (const name of ['position', 'color']) {
        const at = mesh.geometry.attributes[name];
        at.addUpdateRange(slot * per * 3, per * 3);
        at.needsUpdate = true;
      }
    }
  }
}

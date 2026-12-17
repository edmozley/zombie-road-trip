// Grass: blades round you, out to a radius, on natural grass ground only.
// The world is endless, so the grass is not: it's a patch that follows you.
//
// Rules:
//  - the ground round you is cut into GRASS.cell-metre cells; the cells
//    within the radius each get their blades, from (seed, cell) - the same
//    grass every time you come back
//  - a cell has a fixed slot in one instanced buffer (its column and row,
//    wrapped round the grid), so moving only rewrites the cells that came
//    into range - never the lot
//  - blades grow on grass only: not on roads, pavements or in towns, not on
//    the snow, sand or desert, not in water or on a site's levelled ground,
//    not inside anything solid
//  - the height under a blade is blended from its cell's corners (4 height
//    lookups a cell, not one a blade); the terrain mesh is 5 m triangles, so
//    the two agree to a few centimetres on grassy ground
//  - solid blades in the colours of the ground (Ed chose them over glowing
//    wireframe ones, 17 Dec: wireframe was too bright against the ground)
//  - the shader puts each blade in place, turns and sizes it, and sways it
//    in the wind; the scene's fog applies as to everything else
//  - quality: none at Low, a smaller patch at Medium
import * as THREE from 'three';
import { HIGHWAY, HIGHWAY_HALF, PAVEMENT, ZONE, SNOW } from './world.js';
import { hash32, mulberry32, smoothstep } from './noise.js';

export const GRASS = {
  cell: 8,                                         // metres a side
  radius: { low: 0, medium: 45, high: 70 },        // how far round you it grows
  density: { medium: 4, high: 5.5 },               // blades a square metre (on full grass)
  max: 520,                                        // blades a cell can hold (its slot's size)
  height: 0.55,                                    // a blade's height before its random scale (m)
  wind: 0.09,                                      // how far the tips sway (m)
  bright: { day: 1, dusk: 0.75, night: 0.35 },
};

export class Grass {
  constructor(world, chunks, scene) {
    this.world = world; this.chunks = chunks;
    this.G = Math.ceil((GRASS.radius.high * 2) / GRASS.cell) + 2;       // the slot grid, a side
    this.slots = new Array(this.G * this.G).fill(null);                // which cell each slot holds ('i,j')
    this.slotIJ = new Array(this.G * this.G).fill(null);               // and its [i, j]
    const N = this.G * this.G * GRASS.max;
    this.ipos = new Float32Array(N * 4);                                // x, y, z, scale (0: no blade)
    this.iang = new Float32Array(N);
    const geo = new THREE.InstancedBufferGeometry();
    // a tapered blade: two triangles, dark at the root, lighter at the tip
    const v = [-0.045, 0, 0, 0.045, 0, 0, 0.02, 0.6, 0, -0.045, 0, 0, 0.02, 0.6, 0, 0, 1, 0.04];
    const c = [0.05, 0.16, 0.04, 0.05, 0.16, 0.04, 0.16, 0.42, 0.1, 0.05, 0.16, 0.04, 0.16, 0.42, 0.1, 0.24, 0.55, 0.14];
    geo.setAttribute('position', new THREE.Float32BufferAttribute(v, 3));
    geo.setAttribute('color', new THREE.Float32BufferAttribute(c, 3));
    this.mat = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.aPos = new THREE.InstancedBufferAttribute(this.ipos, 4);
    this.aAng = new THREE.InstancedBufferAttribute(this.iang, 1);
    this.aPos.setUsage(THREE.DynamicDrawUsage); this.aAng.setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('ipos', this.aPos);
    geo.setAttribute('iang', this.aAng);
    geo.instanceCount = N;
    this.uni = { gTime: { value: 0 }, gBright: { value: 1 } };
    this.mat.onBeforeCompile = (sh) => {
      sh.uniforms.gTime = this.uni.gTime; sh.uniforms.gBright = this.uni.gBright;
      sh.vertexShader = 'attribute vec4 ipos;\nattribute float iang;\nuniform float gTime;\n' + sh.vertexShader.replace('#include <begin_vertex>', `
        float s = ipos.w * ${GRASS.height.toFixed(3)};
        vec3 transformed = vec3(position.x * cos(iang) - position.z * sin(iang), position.y, position.x * sin(iang) + position.z * cos(iang)) * s;
        float sway = sin(gTime * 1.7 + ipos.x * 0.21 + ipos.z * 0.17) + 0.5 * sin(gTime * 3.1 + ipos.x * 0.6);
        transformed.x += sway * ${GRASS.wind.toFixed(3)} * position.y * s;
        transformed.z += sway * ${(GRASS.wind * 0.6).toFixed(3)} * position.y * s;
        transformed += ipos.xyz;`);
      sh.fragmentShader = 'uniform float gBright;\n' + sh.fragmentShader.replace('#include <color_fragment>', '#include <color_fragment>\n diffuseColor.rgb *= gBright;');
    };
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.frustumCulled = false;            // TRAP: the blades are placed in the shader, so the geometry's own bounds mean nothing
    scene.add(this.mesh);
    this.cx = null; this.cz = null;
  }

  setSky(name) { this.uni.gBright.value = GRASS.bright[name] ?? 1; }

  // how grassy (x, z) is, 0..1: natural ground only
  grassy(x, z, h) {
    const w = this.world;
    if (w.density(x, z) >= ZONE.SUBURB * 0.6) return 0;                 // towns are paved
    if (h > SNOW[0] - 8) return 0;                                       // the snow
    const c = w.coast(x, z);
    if (c < 170) return 0;                                               // the beach and the sea
    const b = w.biome(x, z);
    if (b.desert > 0.4) return 0;
    const X0 = Math.round(x / HIGHWAY) * HIGHWAY, Z0 = Math.round(z / HIGHWAY) * HIGHWAY;
    if (Math.abs(x - X0) < HIGHWAY_HALF + PAVEMENT || Math.abs(z - Z0) < HIGHWAY_HALF + PAVEMENT) return 0;   // highways
    if (w.wet(x, z, 3)) return 0;
    const s = w.siteAt(x, z);
    if (s && s.paved && w.siteOutside(s, x, z) < 8) return 0;            // a site's concrete
    return (1 - b.desert * 1.5) * (0.55 + 0.45 * smoothstep(-0.3, 0.5, w.nDetail(x * 0.03, z * 0.03)));   // patchy
  }

  // fill the slot for cell (i, j)
  fill(slot, i, j, density) {
    const C = GRASS.cell, x0 = i * C, z0 = j * C, w = this.world;
    const h00 = w.height(x0, z0), h10 = w.height(x0 + C, z0), h01 = w.height(x0, z0 + C), h11 = w.height(x0 + C, z0 + C);
    const g = this.grassy(x0 + C / 2, z0 + C / 2, (h00 + h11) / 2);
    const base = slot * GRASS.max;
    let n = 0;
    if (g > 0.05) {
      const rnd = mulberry32(hash32(i, j, w.seed * 13 + 77));
      const want = Math.min(GRASS.max, Math.round(C * C * density * g));
      for (let k = 0; k < want; k++) {
        const u = rnd(), v = rnd(), x = x0 + u * C, z = z0 + v * C;
        if (this.chunks.blocked(x, z)) continue;
        const y = h00 * (1 - u) * (1 - v) + h10 * u * (1 - v) + h01 * (1 - u) * v + h11 * u * v - 0.03;
        const o = (base + n) * 4;
        this.ipos[o] = x; this.ipos[o + 1] = y; this.ipos[o + 2] = z; this.ipos[o + 3] = 0.55 + rnd() * 0.9;
        this.iang[base + n] = rnd() * Math.PI * 2;
        n++;
      }
    }
    for (let k = n; k < GRASS.max; k++) this.ipos[(base + k) * 4 + 3] = 0;   // the rest: no blade
    this.touch(slot);
  }
  // only the slots that changed go up to the GPU (the whole buffer is megabytes)
  touch(slot) {
    this.aPos.addUpdateRange(slot * GRASS.max * 4, GRASS.max * 4);
    this.aAng.addUpdateRange(slot * GRASS.max, GRASS.max);
    this.dirty = true;
  }
  clear(slot) {
    const base = slot * GRASS.max;
    for (let k = 0; k < GRASS.max; k++) this.ipos[(base + k) * 4 + 3] = 0;
    this.slots[slot] = null; this.slotIJ[slot] = null;
    this.touch(slot);
  }

  // keep the cells round (x, z) filled; `budget` cells a frame at most (the nearest first)
  update(x, z, time, quality, budget = 24) {
    this.uni.gTime.value = time;
    const R = GRASS.radius[quality] || 0;
    this.mesh.visible = R > 0;
    if (!R) return;
    const C = GRASS.cell, G = this.G, ci = Math.floor(x / C), cj = Math.floor(z / C), r = Math.ceil(R / C);
    const density = GRASS.density[quality];
    if (quality !== this.q) { this.q = quality; for (let k = 0; k < this.slots.length; k++) if (this.slots[k]) this.clear(k); }
    // cells that have fallen out of range give up their slots
    for (let k = 0; k < this.slots.length; k++) {
      const ij = this.slotIJ[k];
      if (ij && Math.hypot((ij[0] + 0.5) * C - x, (ij[1] + 0.5) * C - z) > R + C) this.clear(k);
    }
    const want = [];
    for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
      const d = Math.hypot((i + 0.5) * C - x, (j + 0.5) * C - z);
      if (d > R) continue;
      const slot = ((i % G) + G) % G + (((j % G) + G) % G) * G, key = i + ',' + j;
      if (this.slots[slot] === key) continue;
      want.push([d, slot, i, j, key]);
    }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, slot, i, j, key] of want.slice(0, budget)) { this.fill(slot, i, j, density); this.slots[slot] = key; this.slotIJ[slot] = [i, j]; }
    if (this.dirty) {
      this.aPos.needsUpdate = true; this.aAng.needsUpdate = true;
      this.dirty = false;
    }
  }
}

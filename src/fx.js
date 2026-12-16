// Dynamic stuff that changes every frame: pickups, bullet tracers, the
// auto-aim target marker, "spinners" (wind turbine rotors, radar dishes,
// cooling-tower steam) and the navigation beacon. Everything is rewritten
// into ONE dynamic line buffer each frame, so it all costs one draw call.
// A second dynamic buffer holds black faces (fx.tri / fx.quad) for moving
// things that should be solid - the trains - one more draw call for all of
// them. The faces sit a touch behind the lines (polygon offset), so the
// neon edges stay crisp on top.
// Pickups and spinners arrive/leave with chunk streaming (addChunk/removeChunk).
import * as THREE from 'three';
import { rgb } from './geo.js';

const COL = {
  ammo: rgb(0xffe23c), fuel: rgb(0xff7a1a), repair: rgb(0x3cff7a), cash: rgb(0xffd23c), spray: rgb(0x9ad8ff),
  tracer: rgb(0xfff2a0), flash: rgb(0xffffff), target: rgb(0xff3b3b),
  blade: rgb(0xf0f0ff), radar: rgb(0xc0c0d8), steam: rgb(0xe8eeff), beam: rgb(0xfff2a0),
};
const MAXV = 48000;      // line vertices (only the used part is uploaded each frame)
const MAXF = 30000;      // face vertices (triangles x 3): trains, farm animals, planes, your figure
const POI_HEX = {
  city: '00e5ff', town: 'ff4fd8', village: 'ffe066', petrol: '33ff66', airport: '00e5ff',
  spaceport: 'ff8a00', military: '9acd32', power: 'b04dff', solar: '3d6bff', wind: 'f0f0ff', car: 'ff8a00', guns: 'ff2a2a',
  compound: '3cff7a', depot: 'ffcc00', mission: 'ffffff', rail: '9ab8ff', boats: '00e5ff', harbour: 'ffcc00', view: 'f0f0ff',
  estate: 'ffd23c', fort: 'd8c8a0', navy: '5c9dff', gov: 'ffffff', race: 'ff3b3b', derby: 'ff8a00', amphi: 'ff4fd8', pit: 'ff4fd8', golf: '6aff8a',
};
const RESPAWN_MS = 120000;

export class FX {
  constructor(scene, world) {
    this.world = world;
    this.pos = new Float32Array(MAXV * 3);
    this.col = new Float32Array(MAXV * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    this.fpos = new Float32Array(MAXF * 3);
    const fg = new THREE.BufferGeometry();
    fg.setAttribute('position', new THREE.BufferAttribute(this.fpos, 3).setUsage(THREE.DynamicDrawUsage));
    this.faces = new THREE.Mesh(fg, new THREE.MeshBasicMaterial({ color: 0x000000, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 }));
    this.faces.frustumCulled = false;
    scene.add(this.faces);
    this.f = 0;
    this.tracers = [];
    this.pickups = new Map();       // id -> pickup
    this.collected = new Map();     // id -> time collected
    this.spinners = new Map();      // chunk -> moving machinery in it
    this.v = 0;
  }

  // ---- pickups + moving machinery follow chunk streaming ----
  addChunk(ch) {
    for (const p of ch.pickups) {
      const t = this.collected.get(p.id);
      // Rule: crates come back after two minutes; a billionaire's cash stash
      // is gone for good once you've had it (until you reload the game)
      if (t && (p.type === 'cash' || performance.now() - t < RESPAWN_MS)) continue;
      this.pickups.set(p.id, { ...p, y: p.y ?? this.world.height(p.x, p.z) });   // p.y: on a deck or platform
    }
    if (ch.spinners && ch.spinners.length) this.spinners.set(ch, ch.spinners);
  }
  removeChunk(ch) {
    for (const p of ch.pickups) this.pickups.delete(p.id);
    this.spinners.delete(ch);
  }

  // Wind turbine rotors, radar dishes and cooling-tower steam
  drawSpinners(time, car, cut) {
    for (const list of this.spinners.values()) {
      for (const sp of list) {
        const dx = sp.x - car.pos.x, dz = sp.z - car.pos.z;
        if (dx * dx + dz * dz > cut) continue;
        if (sp.kind === 'rotor') {
          // rotor plane is y-z (the turbine faces into the westerly wind)
          const a0 = time * sp.speed;
          for (let k = 0; k < 3; k++) {
            const a = a0 + k * (Math.PI * 2 / 3);
            const uy = Math.cos(a), uz = Math.sin(a);         // blade direction
            const wy = -uz, wz = uy;                           // blade width direction
            const tipY = sp.y + uy * sp.r, tipZ = sp.z + uz * sp.r;
            const ry = sp.y + uy * 2, rz = sp.z + uz * 2;
            this.seg(sp.x, ry + wy * 0.9, rz + wz * 0.9, sp.x, tipY, tipZ, COL.blade);
            this.seg(sp.x, ry - wy * 0.5, rz - wz * 0.5, sp.x, tipY, tipZ, COL.blade);
            this.seg(sp.x, sp.y, sp.z, sp.x, ry + wy * 0.9, rz + wz * 0.9, COL.blade);
          }
        } else if (sp.kind === 'radar') {
          const a = time * 1.6, fx = Math.cos(a), fz = Math.sin(a), sx = -fz, sz = fx;
          let prevT = null, prevB = null;
          for (let i = 0; i <= 8; i++) {
            const t = i / 4 - 1;                               // -1..1 across the dish
            const bx = sp.x + sx * t * sp.r + fx * t * t * 1.4, bz = sp.z + sz * t * sp.r + fz * t * t * 1.4;
            const top = [bx, sp.y + 1.4, bz], bot = [bx, sp.y - 0.4, bz];
            if (prevT) { this.seg(...prevT, ...top, COL.radar); this.seg(...prevB, ...bot, COL.radar); }
            if (i % 4 === 0) this.seg(...top, ...bot, COL.radar);
            prevT = top; prevB = bot;
          }
          this.seg(sp.x, sp.y + 0.5, sp.z, sp.x + fx * 3, sp.y + 0.5, sp.z + fz * 3, COL.radar);
          this.seg(sp.x, sp.y - 1, sp.z, sp.x, sp.y + 0.5, sp.z, COL.radar);
        } else if (sp.kind === 'lighthouse') {
          // two beams sweeping round, fading out to their reach
          const a = time * 0.9;
          for (const k of [0, Math.PI]) {
            const dx = Math.cos(a + k), dz = Math.sin(a + k);
            for (const sp2 of [-0.04, 0, 0.04]) {
              const ex = Math.cos(a + k + sp2), ez = Math.sin(a + k + sp2);
              this.seg(sp.x + dx * 1.8, sp.y, sp.z + dz * 1.8, sp.x + ex * sp.r, sp.y - 2, sp.z + ez * sp.r, COL.beam);
            }
          }
          this.seg(sp.x - 1.2, sp.y, sp.z, sp.x + 1.2, sp.y, sp.z, COL.flash);
          this.seg(sp.x, sp.y - 1, sp.z, sp.x, sp.y + 1, sp.z, COL.flash);
        } else if (sp.kind === 'fountain') {
          // jets arcing out from the top bowl, droplets running along them
          for (let k = 0; k < 8; k++) {
            const a = k / 8 * Math.PI * 2, dx = Math.cos(a), dz = Math.sin(a);
            let prev = [sp.x, sp.y, sp.z];
            for (let i = 1; i <= 6; i++) {
              const t = i / 6, r = t * sp.r, h = sp.y + 2.2 * t - 3.0 * t * t;
              const p = [sp.x + dx * r, h, sp.z + dz * r];
              if ((i + Math.floor(time * 8)) % 3 !== 0) this.seg(...prev, ...p, COL.spray);
              prev = p;
            }
          }
          this.seg(sp.x, sp.y, sp.z, sp.x, sp.y + 1.2 + Math.sin(time * 5) * 0.2, sp.z, COL.spray);
        } else if (sp.kind === 'steam') {
          // puffs rise, spread and drift downwind (+x), fading as they go
          for (let k = 0; k < 6; k++) {
            const ph = (time * 0.12 + k / 6) % 1;
            const h = ph * 50, rr = sp.r * (0.85 + ph * 1.3), drift = ph * ph * 30;
            const fade = (1 - ph) * 0.8;
            const c = [COL.steam[0] * fade, COL.steam[1] * fade, COL.steam[2] * fade];
            let prev = null, first = null;
            for (let i = 0; i <= 12; i++) {
              const t = (i / 12) * Math.PI * 2;
              const wob = 1 + Math.sin(t * 3 + k * 2 + time) * 0.12;
              const p = [sp.x + drift + Math.cos(t) * rr * wob, sp.y + h + Math.sin(t * 2 + k) * 1.5, sp.z + Math.sin(t) * rr * wob];
              if (prev) this.seg(...prev, ...p, c);
              else first = p;
              prev = p;
            }
          }
        }
      }
    }
  }

  // returns list of collected pickups; `accept(p)` can leave some behind
  // (on foot you can't carry a jerry can)
  collect(car, accept = null) {
    const got = [];
    for (const [id, p] of this.pickups) {
      if (accept && !accept(p)) continue;
      if (Math.hypot(p.x - car.pos.x, p.z - car.pos.z) < 3 && Math.abs(p.y - car.pos.y) < 3) {
        this.pickups.delete(id);
        this.collected.set(id, performance.now());
        got.push(p);
      }
    }
    return got;
  }

  // col: null = the usual yellow; life: how long it stays (the laser lingers)
  tracer(a, b, col = null, life = 0.07) {
    this.tracers.push({ a: a.clone(), b: b.clone(), life, col });
  }

  // ---- drawing helpers ----
  seg(ax, ay, az, bx, by, bz, c) {
    if (this.v + 2 > MAXV) return;
    const P = this.pos, C = this.col;
    let i = this.v * 3;
    P[i] = ax; P[i + 1] = ay; P[i + 2] = az; C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2];
    i += 3;
    P[i] = bx; P[i + 1] = by; P[i + 2] = bz; C[i] = c[0]; C[i + 1] = c[1]; C[i + 2] = c[2];
    this.v += 2;
  }

  // solid black faces (points are [x, y, z])
  tri(a, b, c) {
    if (this.f + 3 > MAXF) return;
    const P = this.fpos;
    let i = this.f * 3;
    for (const p of [a, b, c]) { P[i++] = p[0]; P[i++] = p[1]; P[i++] = p[2]; }
    this.f += 3;
  }
  quad(a, b, c, d) { this.tri(a, b, c); this.tri(a, c, d); }

  spinBox(x, y, z, s, h, rot, c) {
    const pts = [];
    for (let i = 0; i < 4; i++) {
      const a = rot + i * Math.PI / 2 + Math.PI / 4;
      pts.push([x + Math.cos(a) * s, z + Math.sin(a) * s]);
    }
    for (let i = 0; i < 4; i++) {
      const [ax, az] = pts[i], [bx, bz] = pts[(i + 1) % 4];
      this.seg(ax, y, az, bx, y, bz, c);
      this.seg(ax, y + h, az, bx, y + h, bz, c);
      this.seg(ax, y, az, ax, y + h, az, c);
    }
    return pts;
  }

  // `extra(fx)` draws anything else into this frame's buffer (the player on foot)
  update(dt, time, car, target, viewDist, extra = null) {
    this.v = 0;
    this.f = 0;
    const cut = viewDist * viewDist;
    // pickups: spinning crates with a beacon
    for (const p of this.pickups.values()) {
      const dx = p.x - car.pos.x, dz = p.z - car.pos.z;
      if (dx * dx + dz * dz > cut) continue;
      const c = COL[p.type];
      const y = p.y + 0.6 + Math.sin(time * 3 + p.x) * 0.2;
      const pts = this.spinBox(p.x, y, p.z, 0.8, 1.1, time * 1.5, c);
      if (p.type === 'repair') {
        this.seg(pts[0][0], y + 0.55, pts[0][1], pts[2][0], y + 0.55, pts[2][1], c);
        this.seg(pts[1][0], y + 0.55, pts[1][1], pts[3][0], y + 0.55, pts[3][1], c);
      } else if (p.type === 'ammo') {
        this.seg(pts[0][0], y, pts[0][1], pts[2][0], y + 1.1, pts[2][1], c);
        this.seg(pts[1][0], y, pts[1][1], pts[3][0], y + 1.1, pts[3][1], c);
      } else {
        this.seg(pts[0][0], y + 1.1, pts[0][1], p.x, y + 1.6, p.z, c);
        this.seg(pts[1][0], y + 1.1, pts[1][1], p.x, y + 1.6, p.z, c);
      }
      const beacon = 6 + Math.sin(time * 4) * 1;
      this.seg(p.x, y + 1.6, p.z, p.x, y + 1.6 + beacon, p.z, c);
    }
    this.drawSpinners(time, car, cut);
    // navigation beacon: a tall pillar of light with rings rising up it
    const wp = this.waypoint;
    if (wp) {
      const dx = wp.x - car.pos.x, dz = wp.z - car.pos.z;
      if (dx * dx + dz * dz < cut) {
        const c = rgb(parseInt(POI_HEX[wp.kind] || 'ffffff', 16));
        const y = this.world.height(wp.x, wp.z);
        this.seg(wp.x, y, wp.z, wp.x, y + 90, wp.z, c);
        for (let k = 0; k < 3; k++) {
          const ph = (time * 0.5 + k / 3) % 1, ry = y + ph * 60, rr = 6 - ph * 4;
          const fade = [c[0] * (1 - ph), c[1] * (1 - ph), c[2] * (1 - ph)];
          for (let i = 0; i < 12; i++) {
            const a0 = i / 12 * Math.PI * 2, a1 = (i + 1) / 12 * Math.PI * 2;
            this.seg(wp.x + Math.cos(a0) * rr, ry, wp.z + Math.sin(a0) * rr, wp.x + Math.cos(a1) * rr, ry, wp.z + Math.sin(a1) * rr, fade);
          }
        }
      }
    }
    // tracers
    for (let i = this.tracers.length - 1; i >= 0; i--) {
      const t = this.tracers[i];
      t.life -= dt;
      if (t.life <= 0) { this.tracers.splice(i, 1); continue; }
      this.seg(t.a.x, t.a.y, t.a.z, t.b.x, t.b.y, t.b.z, t.col || COL.tracer);
      if (t.life > 0.08) {
        // a beam: two more lines just off the core, so it reads thicker
        const o = 0.05;
        this.seg(t.a.x + o, t.a.y, t.a.z, t.b.x + o, t.b.y, t.b.z, t.col);
        this.seg(t.a.x, t.a.y + o, t.a.z, t.b.x, t.b.y + o, t.b.z, t.col);
      }
      // little impact star
      const s = 0.5;
      this.seg(t.b.x - s, t.b.y, t.b.z, t.b.x + s, t.b.y, t.b.z, COL.flash);
      this.seg(t.b.x, t.b.y - s, t.b.z, t.b.x, t.b.y + s, t.b.z, COL.flash);
    }
    // target brackets around the auto-aim target
    if (target) {
      const x = target.x, y = target.y, z = target.z;
      const r = 0.9, top = 2.1;
      const fx = car.pos.x - x, fz = car.pos.z - z;
      const L = Math.hypot(fx, fz) || 1;
      const sx = -fz / L * r, sz = fx / L * r;   // sideways relative to viewer
      const k = 0.35, c = COL.target;
      for (const sgn of [-1, 1]) {
        const ex = x + sx * sgn, ez = z + sz * sgn;
        this.seg(ex, y - 0.1, ez, ex, y + top, ez, c);
        this.seg(ex, y - 0.1, ez, ex - sx * sgn * k, y - 0.1, ez - sz * sgn * k, c);
        this.seg(ex, y + top, ez, ex - sx * sgn * k, y + top, ez - sz * sgn * k, c);
      }
    }
    if (extra) extra(this);
    const fg = this.faces.geometry, fa = fg.attributes.position;
    fg.setDrawRange(0, this.f);
    fa.clearUpdateRanges();
    fa.addUpdateRange(0, Math.max(3, this.f * 3));
    fa.needsUpdate = true;
    this.faces.visible = this.f > 0;
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.v);
    for (const a of [g.attributes.position, g.attributes.color]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(3, this.v * 3));
      a.needsUpdate = true;
    }
  }
}

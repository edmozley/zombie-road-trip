// Airliners crossing high overhead, now and then, so the sky isn't empty.
// They're scenery: no airport, no route, no colliders - a straight line
// across the sky, a contrail by day, blinking lights at night.
//
// Rules:
//  - at most OVERHEAD.max at once, a new one every 30-90 s, 2.5-4.5 km up,
//    passing 4-14 km to one side of you, from 25 km out to 25 km beyond
//  - TRAP: they're far beyond the fog and the camera's far plane (both under
//    1 km at street level), so each is DRAWN nearer, along its true direction
//    and scaled down to match: the same size and place on screen, inside the
//    camera's range. Own buffers with fog off, so the fog can't hide them
//  - the airliner is flights.js's own model, at OVERHEAD.scale (real ones
//    are a few pixels at 7 km; the contrail is what you'd really spot)
import * as THREE from 'three';
import { airlinerModel, LIVERY } from './flights.js';

export const OVERHEAD = {
  max: 2, every: [30, 90], first: 12,         // seconds
  alt: [2500, 4500], pass: [4000, 14000], from: 25000,   // metres (low enough to cross the band of sky the chase camera sees)
  speed: 230, scale: 3.5, trail: 4000,        // m/s; model size; contrail length (m)
  near: 0.85,                                 // drawn this far into the camera's range
};
const MAXV = 6000;
const FACE = [0.05, 0.055, 0.07], TRAIL = [0.92, 0.95, 1];
const NAV = { red: [1, 0.15, 0.15], green: [0.2, 1, 0.3], white: [1, 1, 1] };

export class Overhead {
  constructor(scene, seed = 1) {
    const make = () => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(MAXV * 3), 3).setUsage(THREE.DynamicDrawUsage));
      g.setAttribute('color', new THREE.BufferAttribute(new Float32Array(MAXV * 3), 3).setUsage(THREE.DynamicDrawUsage));
      return g;
    };
    this.lines = new THREE.LineSegments(make(), new THREE.LineBasicMaterial({ vertexColors: true, fog: false }));
    this.faces = new THREE.Mesh(make(), new THREE.MeshBasicMaterial({ vertexColors: true, fog: false, side: THREE.DoubleSide }));
    for (const m of [this.lines, this.faces]) { m.frustumCulled = false; scene.add(m); }
    this.planes = [];
    this.wait = OVERHEAD.first;
    this.n = 0;
    this.seed = seed;
    this.time = 0;
  }

  // a new plane on a straight line past (cx, cz)
  spawn(cx, cz) {
    const r = (k) => { const x = Math.sin((this.seed + this.n * 97.13 + k * 13.7) * 12.9898) * 43758.5453; return x - Math.floor(x); };
    const h = r(1) * Math.PI * 2, dx = Math.sin(h), dz = Math.cos(h);
    const side = (r(2) < 0.5 ? -1 : 1) * (OVERHEAD.pass[0] + r(3) * (OVERHEAD.pass[1] - OVERHEAD.pass[0]));
    this.planes.push({
      x: cx + dz * side - dx * OVERHEAD.from, z: cz - dx * side - dz * OVERHEAD.from,
      y: OVERHEAD.alt[0] + r(4) * (OVERHEAD.alt[1] - OVERHEAD.alt[0]),
      h, dx, dz, run: 0, livery: LIVERY[this.n % LIVERY.length], blink: r(5),
    });
    this.n++;
  }

  // each frame: move them, start new ones, draw them (cam: the THREE camera;
  // sky: the fog colour, which the contrails fade into)
  update(dt, cam, night, sky) {
    this.time += dt;
    const cx = cam.position.x, cz = cam.position.z;
    this.wait -= dt;
    if (this.wait <= 0) {
      if (this.planes.length < OVERHEAD.max) this.spawn(cx, cz);
      this.wait = OVERHEAD.every[0] + Math.random() * (OVERHEAD.every[1] - OVERHEAD.every[0]);
    }
    for (const p of this.planes) { p.x += p.dx * OVERHEAD.speed * dt; p.z += p.dz * OVERHEAD.speed * dt; p.run += OVERHEAD.speed * dt; }
    this.planes = this.planes.filter((p) => p.run < OVERHEAD.from * 2 + OVERHEAD.trail);
    this.draw(cam, night, sky);
  }

  draw(cam, night, sky) {
    const lp = this.lines.geometry.attributes.position.array, lc = this.lines.geometry.attributes.color.array;
    const fp = this.faces.geometry.attributes.position.array, fc = this.faces.geometry.attributes.color.array;
    let v = 0, f = 0;
    const C = cam.position, D = cam.far * OVERHEAD.near, s = OVERHEAD.scale;
    for (const p of this.planes) {
      // squeeze the plane towards the camera: same direction, same apparent size
      const dist = Math.hypot(p.x - C.x, p.y - C.y, p.z - C.z), k = Math.min(1, D / dist);
      const pull = (x, y, z) => [C.x + (x - C.x) * k, C.y + (y - C.y) * k, C.z + (z - C.z) * k];
      // level flight: F along the heading, U up, S to the side
      const F = [p.dx, 0, p.dz], S = [p.dz, 0, -p.dx];
      const at = (a, up, sd) => { const f = 19 * s - a; return pull(p.x + F[0] * f + S[0] * sd, p.y + up, p.z + F[2] * f + S[2] * sd); };
      const seg = (a, b, c) => {
        if (v + 2 > MAXV) return;
        lp.set(a, v * 3); lp.set(b, v * 3 + 3); lc.set(c, v * 3); lc.set(c, v * 3 + 3); v += 2;
      };
      const tri = (a, b, c) => {
        if (f + 3 > MAXV) return;
        fp.set(a, f * 3); fp.set(b, f * 3 + 3); fp.set(c, f * 3 + 6);
        for (let i = 0; i < 3; i++) fc.set(FACE, f * 3 + i * 3);
        f += 3;
      };
      const b = { line: seg, tri, quad: (a, b2, c, d) => { tri(a, b2, c); tri(a, c, d); }, ring: (pts, c) => { for (let i = 0; i < pts.length; i++) seg(pts[i], pts[(i + 1) % pts.length], c); } };
      airlinerModel(b, at, s, p.livery, false);
      if (!night) {
        // two contrails from the engines, fading into the sky behind
        const n = 10, back = 40 * s;
        for (const sd of [-7 * s, 7 * s]) for (let i = 0; i < n; i++) {
          const t0 = i / n, t1 = (i + 1) / n, w = 1 - t0;
          const col = [sky.r + (TRAIL[0] - sky.r) * w, sky.g + (TRAIL[1] - sky.g) * w, sky.b + (TRAIL[2] - sky.b) * w];
          seg(at(back + t0 * OVERHEAD.trail, 2 * s, sd * (1 + t0 * 3)), at(back + t1 * OVERHEAD.trail, 2 * s, sd * (1 + t1 * 3)), col);
        }
      } else {
        // navigation lights: red port, green starboard, a white strobe; a fixed size on screen
        const L = D * 0.0035;
        const light = (q, c) => { seg([q[0] - L, q[1], q[2]], [q[0] + L, q[1], q[2]], c); seg([q[0], q[1] - L, q[2]], [q[0], q[1] + L, q[2]], c); seg([q[0], q[1], q[2] - L], [q[0], q[1], q[2] + L], c); };
        light(at(22 * s, 3 * s, -18 * s), NAV.red);
        light(at(22 * s, 3 * s, 18 * s), NAV.green);
        if ((this.time + p.blink) % 1.2 < 0.12) light(at(20 * s, 5 * s, 0), NAV.white);
      }
    }

    for (const m of [this.lines, this.faces]) for (const name of ['position', 'color']) m.geometry.attributes[name].needsUpdate = true;
    this.lines.geometry.setDrawRange(0, v); this.faces.geometry.setDrawRange(0, f);
  }
}


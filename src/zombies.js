// Zombie horde. All zombies are written into ONE dynamic line buffer each
// frame, so 300+ zombies cost a single draw call. The nearest few (up to 20,
// within 32 m) are drawn in detail instead, by zombiefig.js (level of detail:
// pick(), drawNear()).
import * as THREE from 'three';
import { rgb } from './geo.js';
import { drawZombie, ZDETAIL, OUTFITS } from './zombiefig.js';

const SEGS = 30;                       // line segments per zombie
const BODY = rgb(0xff2a2a), HEAD = rgb(0xff8a8a);

export class Zombies {
  constructor(world, chunks, scene, max = 300) {
    this.world = world;
    this.chunks = chunks;
    this.list = [];
    this.setMax(max, scene);
    this.kills = 0;
    this.noise = 0;          // gunfire attracts zombies from further away
  }

  setMax(max, scene = this.scene) {
    this.max = max;
    this.scene = scene;
    if (this.mesh) { scene.remove(this.mesh); this.mesh.geometry.dispose(); }
    const verts = max * SEGS * 2;
    this.pos = new Float32Array(verts * 3);
    this.col = new Float32Array(verts * 3);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.mesh.frustumCulled = false;
    scene.add(this.mesh);
    if (this.list.length > max) this.list.length = max;
  }

  spawn(px, pz, viewDist) {
    for (let tries = 0; tries < 6; tries++) {
      const a = Math.random() * Math.PI * 2;
      const r = 70 + Math.random() * (viewDist * 0.85 - 70);
      const x = px + Math.cos(a) * r, z = pz + Math.sin(a) * r;
      const d = this.world.density(x, z);
      // far more zombies in towns than in the wilds, and a garrison of them
      // haunting the industrial sites
      const site = this.world.siteAt(x, z);
      const atSite = site && site.type !== 'wind' && this.world.siteOutside(site, x, z) === 0;
      if (Math.random() > 0.15 + d * 1.6 + (atSite ? 0.5 : 0)) continue;
      if (this.chunks.blocked(x, z, true) || this.world.wet(x, z, 2)) continue;
      this.add(x, z, Math.random() * 6.28);
      return;
    }
  }

  add(x, z, yaw) {
    const runner = Math.random() < 0.12;
    const zb = {
      x, z, y: this.world.height(x, z), yaw,
      // Rule: every zombie is slower than you walk (4.2 m/s) - one on your back
      // can be shaken off: a few strides (twice as fast sprinting) and you can
      // turn round and shoot. Runners are the quick ones, still under a walk
      speed: runner ? 3 + Math.random() * 0.8 : 0.9 + Math.random() * 0.7,
      runner, hp: runner ? 1 : 2, phase: Math.random() * 10,
      outfit: OUTFITS[Math.floor(Math.random() * OUTFITS.length)], tilt: (Math.random() - 0.5) * 0.7, lod: false,
      state: 'wander', wanderT: 0,
      vx: 0, vy: 0, vz: 0, spin: 0, pitch: 0, deadT: 0, flash: 0,
    };
    this.list.push(zb);
    return zb;
  }

  // kill: knock back with a velocity (from bullet or car)
  // `yours` = false for kills that aren't yours (a compound's turrets): no
  // cash, and they don't count towards your score
  hit(z, dmg, kx, ky, kz, yours = true) {
    if (z.state === 'dead') return false;
    z.hp -= dmg;
    z.flash = 0.12;
    if (z.hp <= 0) {
      z.state = 'dead';
      z.vx = kx; z.vy = ky; z.vz = kz;
      z.spin = (Math.random() * 6 + 4) * (Math.random() < 0.5 ? -1 : 1);
      z.deadT = 0;
      if (yours) {
        this.kills++;
        if (this.onKill) this.onKill(z);     // cash for the kill (main.js)
      }
      return true;
    }
    z.x += kx * 0.05; z.z += kz * 0.05;
    return false;
  }

  // `player` is the person on foot, or null when driving. Zombies chase and
  // bite whoever is exposed: the car when you're in it, you when you're not.
  update(dt, car, viewDist, time, player = null) {
    const who = player || car;
    const px = who.pos.x, pz = who.pos.z;
    // keep the population topped up
    const want = this.max;
    let spawns = 0;
    while (this.list.length < want && spawns++ < 6) this.spawn(px, pz, viewDist);
    this.noise = Math.max(0, this.noise - dt);
    const sense = this.noise > 0 ? 160 : 70;
    const carSpeed = car.speed;
    let attackers = 0;

    for (let i = this.list.length - 1; i >= 0; i--) {
      const z = this.list[i];
      const dx = px - z.x, dz = pz - z.z;
      const dist = Math.hypot(dx, dz);
      if (dist > viewDist + 60) { this.list.splice(i, 1); continue; }
      if (z.flash > 0) z.flash -= dt;

      if (z.state === 'dead') {
        z.deadT += dt;
        const g = this.world.height(z.x, z.z);
        if (z.y > g + 0.01 || z.vy > 0) {
          z.vy -= 25 * dt;
          z.x += z.vx * dt; z.y += z.vy * dt; z.z += z.vz * dt;
          z.pitch += z.spin * dt;
          if (z.y <= g) { z.y = g; z.vy = 0; z.vx *= 0.3; z.vz *= 0.3; z.pitch = -Math.PI / 2; z.spin = 0; }
        } else {
          z.y = g;
          z.pitch += (-Math.PI / 2 - z.pitch) * Math.min(1, dt * 8);
        }
        if (z.deadT > 8) this.list.splice(i, 1);
        continue;
      }

      // Hit by the car? (a parked car still knocks down anyone it rolls into)
      const cd = player ? Math.hypot(car.pos.x - z.x, car.pos.z - z.z) : dist;
      if (cd < 2.3 && Math.abs(car.pos.y - z.y) < 2.5 && carSpeed > 5) {
        const s = carSpeed;
        this.hit(z, 99, car.vel.x * 1.1 + (Math.random() - 0.5) * 4, 5 + s * 0.35, car.vel.z * 1.1 + (Math.random() - 0.5) * 4);
        car.vel.multiplyScalar(0.96);
        car.damage(0.6);                  // through its armour: a tank barely notices
        continue;
      }
      // Close enough to claw at the car, or to bite you
      if (!this.flee && dist < (player ? 1.25 : 2.3) && Math.abs(who.pos.y - z.y) < (player ? 1.6 : 2.5)) attackers++;

      // AI. The setting (main.js, Z): they hunt you, or - for exploring in
      // peace - they run from you instead, and never bite
      if (dist < sense) z.state = this.flee ? 'flee' : 'chase';
      else if ((z.state === 'chase' || z.state === 'flee') && dist > sense * 1.5) z.state = 'wander';
      if (this.flee && z.state === 'chase') z.state = 'flee';
      let tx, tz, spd;
      if (z.state === 'flee') {
        z.yaw = Math.atan2(-dx, -dz);
        spd = z.speed * 1.15;
      } else if (z.state === 'chase') {
        z.yaw = Math.atan2(dx, dz);
        spd = dist < (player ? 0.9 : 1.6) ? 0 : z.speed;
      } else {
        z.wanderT -= dt;
        if (z.wanderT <= 0) { z.yaw += (Math.random() - 0.5) * 2.5; z.wanderT = 2 + Math.random() * 4; }
        spd = z.speed * 0.35;
      }
      tx = z.x + Math.sin(z.yaw) * spd * dt;
      tz = z.z + Math.cos(z.yaw) * spd * dt;
      if (!this.chunks.blocked(tx, tz, true)) { z.x = tx; z.z = tz; }
      else if (!this.chunks.blocked(tx, z.z, true)) z.x = tx;
      else if (!this.chunks.blocked(z.x, tz, true)) z.z = tz;
      else z.yaw += 1.5;
      z.phase += dt * spd * 2.2;
      // height lookups are the expensive bit: far zombies update less often
      if (dist < 120 || ((i + (time * 60 | 0)) & 3) === 0) z.y = this.world.height(z.x, z.z);
    }
    // Zombies clawing at a slow car hurt it; bites hurt you far more
    if (attackers > 0 && who.health > 0) {
      if (player) player.health = Math.max(0, player.health - attackers * 14 * dt);
      else car.damage(attackers * 6 * dt);
    }
    this.attackers = attackers;
    this.pick(px, pz);
    // TRAP: round YOU, not your vehicle: after ejecting from a jet that glided
    // on for miles, every zombie round you was invisible (a 'ghost town') - and could still bite
    this.draw(who, viewDist);
  }

  // Level of detail: the nearest (up to ZDETAIL.max, within `near`) get a real
  // body; one keeps it until it's past `far`, so none flickers between the two
  pick(px, pz) {
    const near = [];
    for (const z of this.list) {
      const d = Math.hypot(z.x - px, z.z - pz);
      if (d < (z.lod ? ZDETAIL.far : ZDETAIL.near)) near.push([d, z]);
      z.lod = false;
    }
    near.sort((a, b) => a[0] - b[0]);
    for (let i = 0; i < near.length && i < ZDETAIL.max; i++) near[i][1].lod = true;
  }
  // the detailed ones, into the FX buffer (main.js calls this while it fills it)
  drawNear(f) {
    for (const z of this.list) {
      if (!z.lod) continue;
      const fade = z.state === 'dead' ? Math.max(0, 1 - Math.max(0, z.deadT - 5) / 3) : 1;
      if (fade > 0) drawZombie(f, z, fade);
    }
  }

  draw(who, viewDist) {
    const car = who;          // (the centre the horde is drawn round: you on foot, or your vehicle)
    const P = this.pos, Cc = this.col;
    let v = 0;
    const cut = viewDist * viewDist;
    for (const z of this.list) {
      if (z.lod) continue;                 // drawn in detail instead (drawNear)
      const dx = z.x - car.pos.x, dz = z.z - car.pos.z;
      if (dx * dx + dz * dz > cut) continue;
      const cy = Math.cos(z.yaw), sy = Math.sin(z.yaw);
      const cp = Math.cos(z.pitch), sp = Math.sin(z.pitch);
      const fade = z.state === 'dead' ? Math.max(0, 1 - Math.max(0, z.deadT - 5) / 3) : 1;
      const lit = z.flash > 0 ? 1 : 0;
      const bc = lit ? [1, 1, 1] : [BODY[0] * fade, BODY[1] * fade, BODY[2] * fade];
      const hc = lit ? [1, 1, 1] : [HEAD[0] * fade, HEAD[1] * fade, HEAD[2] * fade];
      const bob = z.state === 'dead' ? 0 : Math.abs(Math.sin(z.phase)) * 0.06;
      const sway = Math.sin(z.phase * 0.5) * 0.08;
      // local -> world: pitch about local x (pivot at feet), then yaw, then translate
      const emit = (x, y, zz, c) => {
        const y1 = y * cp - zz * sp, z1 = y * sp + zz * cp;
        P[v * 3] = z.x + x * cy + z1 * sy;
        P[v * 3 + 1] = z.y + y1;
        P[v * 3 + 2] = z.z - x * sy + z1 * cy;
        Cc[v * 3] = c[0]; Cc[v * 3 + 1] = c[1]; Cc[v * 3 + 2] = c[2];
        v++;
      };
      const seg = (a, b, c) => { emit(a[0], a[1], a[2], c); emit(b[0], b[1], b[2], c); };
      const box = (x0, y0, z0, x1, y1, z1, c) => {
        seg([x0, y0, z0], [x1, y0, z0], c); seg([x1, y0, z0], [x1, y0, z1], c);
        seg([x1, y0, z1], [x0, y0, z1], c); seg([x0, y0, z1], [x0, y0, z0], c);
        seg([x0, y1, z0], [x1, y1, z0], c); seg([x1, y1, z0], [x1, y1, z1], c);
        seg([x1, y1, z1], [x0, y1, z1], c); seg([x0, y1, z1], [x0, y1, z0], c);
        seg([x0, y0, z0], [x0, y1, z0], c); seg([x1, y0, z0], [x1, y1, z0], c);
        seg([x1, y0, z1], [x1, y1, z1], c); seg([x0, y0, z1], [x0, y1, z1], c);
      };
      const hip = 0.95 + bob;
      const lean = z.runner ? 0.18 : 0.08;
      // torso (leaning forward a little)
      box(-0.24 + sway, hip, -0.12 + lean * 0.3, 0.24 + sway, hip + 0.55, 0.12 + lean, bc);
      // head
      box(-0.13 + sway, hip + 0.6, -0.1 + lean, 0.13 + sway, hip + 0.86, 0.16 + lean, hc);
      // arms reaching forward
      const ar = Math.sin(z.phase * 0.7) * 0.08;
      seg([-0.27 + sway, hip + 0.5, lean], [-0.25, hip + 0.42 + ar, 0.65 + lean], bc);
      seg([0.27 + sway, hip + 0.5, lean], [0.25, hip + 0.42 - ar, 0.65 + lean], bc);
      // legs (two segments each, swinging)
      const sw = Math.sin(z.phase) * (z.runner ? 0.6 : 0.4);
      for (const [sx, s] of [[-0.13, sw], [0.13, -sw]]) {
        const kx = sx, ky = hip - 0.48 * Math.cos(s), kz = 0.48 * Math.sin(s);
        const fy = ky - 0.47 * Math.cos(Math.max(s, 0) * 0.3), fz = kz - 0.1;
        seg([sx, hip, 0], [kx, ky, kz], bc);
        seg([kx, ky, kz], [kx, Math.max(0, fy), fz], bc);
      }
    }
    // clear the remainder (cheap: just shrink the draw range)
    const g = this.mesh.geometry;
    g.setDrawRange(0, v);
    for (const a of [g.attributes.position, g.attributes.color]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, Math.max(3, v * 3));   // only upload what's used
      a.needsUpdate = true;
    }
  }

  // Which zombie does a ray hit first? (aimed shots on foot)
  // The ray is tested against each zombie as a vertical column: find where
  // the ray passes closest to the zombie's centre line (in plan), then check
  // that point is within `r` sideways and between its feet and the top of its
  // head. Above 1.5m counts as a head shot.
  rayHit(o, d, range, r = 0.38) {
    const hh = d.x * d.x + d.z * d.z;
    if (hh < 1e-6) return null;
    let best = null, bestT = range;
    for (const z of this.list) {
      if (z.state === 'dead') continue;
      const t = ((z.x - o.x) * d.x + (z.z - o.z) * d.z) / hh;
      if (t < 0 || t > bestT) continue;
      const qx = o.x + d.x * t, qy = o.y + d.y * t, qz = o.z + d.z * t;
      if (Math.hypot(qx - z.x, qz - z.z) > r) continue;
      const h = qy - z.y;
      if (h < 0 || h > 1.9) continue;
      bestT = t; best = { z, t, head: h > 1.5, x: qx, y: qy, z2: qz };
    }
    return best;
  }

  // Every zombie a ray passes through, nearest first (the laser goes through
  // a whole queue of them)
  rayHitAll(o, d, range, r = 0.38) {
    const hh = d.x * d.x + d.z * d.z, out = [];
    if (hh < 1e-6) return out;
    for (const z of this.list) {
      if (z.state === 'dead') continue;
      const t = ((z.x - o.x) * d.x + (z.z - o.z) * d.z) / hh;
      if (t < 0 || t > range) continue;
      const qx = o.x + d.x * t, qy = o.y + d.y * t, qz = o.z + d.z * t;
      if (Math.hypot(qx - z.x, qz - z.z) > r) continue;
      const h = qy - z.y;
      if (h < 0 || h > 1.9) continue;
      out.push({ z, t, head: h > 1.5, x: qx, y: qy, z2: qz });
    }
    return out.sort((a, b) => a.t - b.t);
  }

  // A blast: everything within `radius` dies, thrown outwards and upwards.
  // Returns the zombies it killed (for the cash).
  blast(x, y, z, radius) {
    const killed = [];
    for (const zb of this.list) {
      if (zb.state === 'dead') continue;
      const dx = zb.x - x, dz = zb.z - z, d = Math.hypot(dx, dz);
      if (d > radius || Math.abs(zb.y - y) > radius) continue;
      const k = (1 - d / radius) * 18 + 4;
      if (this.hit(zb, 99, dx / (d || 1) * k, 6 + k * 0.6, dz / (d || 1) * k)) killed.push(zb);
    }
    this.noise = 6;
    return killed;
  }

  // Assisted aim: the living zombie nearest the crosshair, if it's within
  // `cone` radians of the aim direction (measured to its chest)
  nearestToRay(o, d, range, cone = 0.08) {
    let best = null, bestA = cone;
    for (const z of this.list) {
      if (z.state === 'dead') continue;
      const vx = z.x - o.x, vy = z.y + 1.2 - o.y, vz = z.z - o.z;
      const L = Math.hypot(vx, vy, vz);
      if (L > range || L < 0.5) continue;
      const a = Math.acos(Math.min(1, (vx * d.x + vy * d.y + vz * d.z) / L));
      if (a < bestA) { bestA = a; best = z; }
    }
    return best;
  }

  // Best target in front of the car for auto-aim
  findTarget(car, range = 110, cone = 0.6) {
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    let best = null, bestScore = Infinity;
    for (const z of this.list) {
      if (z.state === 'dead') continue;
      const dx = z.x - car.pos.x, dz = z.z - car.pos.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 1) continue;
      const cos = (dx * fx + dz * fz) / d;
      if (cos < Math.cos(cone)) continue;
      const score = d * (2 - cos);
      if (score < bestScore) { bestScore = score; best = z; }
    }
    return best;
  }
}

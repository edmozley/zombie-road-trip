// The player on foot: walking, jumping, collisions, the pistol, and the
// cyan wireframe figure.
//
// Rules:
//  - The figure is drawn into the FX dynamic line buffer (fx.seg), so being on
//    foot adds no draw calls (see Performance rules in the wiki).
//  - Movement is relative to where you're aiming (a shooter's strafe), and the
//    body always faces the aim, so the pistol points where the bullets go.
//  - Same box colliders as the car, but a much smaller circle, and no bounce:
//    people stop against walls, cars bounce off them.
//  - You can jump onto nothing taller than you can step: colliders always
//    block unless you're above their top (a low wall, a jump over a crate).
import * as THREE from 'three';
import { rgb } from './geo.js';
import { clamp } from './noise.js';

const G = 22;
const RADIUS = 0.45;
const WALK = 4.2, SPRINT = 7.6;      // m/s (a brisk walk, a flat-out run)
const BODY = rgb(0x3ce8ff), HEAD = rgb(0xb8f6ff), GUN = rgb(0xffe23c);

export const PISTOL = {
  range: 80,          // metres
  cooldown: 0.22,     // seconds between shots (hold to keep firing)
  damage: 1,          // a walker takes two body shots, a runner one
  headDamage: 3,      // a head shot always kills
  start: 48,          // rounds you get out of the car with
  crate: 24,          // rounds in an ammo crate on foot
};

export class Player {
  constructor(world, chunks) {
    this.world = world;
    this.chunks = chunks;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.active = false;
    this.heading = 0;      // body facing = aim yaw (shared name with the car so the HUD can follow either)
    this.pitch = 0;        // aim pitch, + is up
    this.health = 100;
    this.ammo = PISTOL.start;
    this.vy = 0;
    this.onGround = true;
    this.phase = 0;
    this.recoil = 0;
    this._cols = [];
  }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }

  // Stand at (x, z) facing `heading`. Returns false if that spot is inside something.
  place(x, z, heading) {
    if (this.blockedAt(x, z)) return false;
    this.pos.set(x, this.world.height(x, z), z);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.heading = heading;
    this.pitch = -0.05;
    return true;
  }

  blockedAt(x, z) {
    const y = this.world.height(x, z);
    for (const c of this.chunks.collidersNear(x, z, RADIUS + 0.3, this._cols)) {
      if (y > c.top || (c.bottom !== undefined && y + 1.8 < c.bottom)) continue;
      if (x > c.x0 - RADIUS && x < c.x1 + RADIUS && z > c.z0 - RADIUS && z < c.z1 + RADIUS) return true;
    }
    return this.world.wet(x, z, 1);
  }

  // input: moveF, moveR (-1..1), sprint, jump
  update(dt, input) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    const dead = this.health <= 0;
    let mf = dead ? 0 : input.moveF, mr = dead ? 0 : input.moveR;
    const len = Math.hypot(mf, mr);
    if (len > 1) { mf /= len; mr /= len; }
    // you can't sprint backwards
    let top = input.sprint && mf > 0.3 ? SPRINT : WALK;
    const water = this.world.waterAt(this.pos.x, this.pos.z);
    this.inWater = water !== null && this.pos.y < water - 0.3;
    if (this.inWater) top *= 0.4;                     // wading
    const tx = (fx * mf + rx * mr) * top, tz = (fz * mf + rz * mr) * top;
    // quick to start and stop, but not instant (a little weight to it)
    const k = 1 - Math.exp(-(this.onGround ? 12 : 1.5) * dt);
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // walls: push out along the shortest way, keep sliding along them
    for (const c of this.chunks.collidersNear(this.pos.x, this.pos.z, RADIUS + 0.5, this._cols)) {
      if (this.pos.y > c.top - 0.3) continue;      // standing on / jumping over it
      if (c.bottom !== undefined && this.pos.y + 1.8 < c.bottom) continue;
      const qx = clamp(this.pos.x, c.x0, c.x1), qz = clamp(this.pos.z, c.z0, c.z1);
      const dx = this.pos.x - qx, dz = this.pos.z - qz;
      const d = Math.hypot(dx, dz);
      if (d >= RADIUS) continue;
      let nx, nz;
      if (d < 1e-4) {
        const l = this.pos.x - c.x0, r = c.x1 - this.pos.x, t = this.pos.z - c.z0, b = c.z1 - this.pos.z;
        const m = Math.min(l, r, t, b);
        nx = m === l ? -1 : m === r ? 1 : 0; nz = m === t ? -1 : m === b ? 1 : 0;
        if (nx) this.pos.x = nx < 0 ? c.x0 - RADIUS : c.x1 + RADIUS; else this.pos.z = nz < 0 ? c.z0 - RADIUS : c.z1 + RADIUS;
      } else {
        nx = dx / d; nz = dz / d;
        this.pos.x += nx * (RADIUS - d); this.pos.z += nz * (RADIUS - d);
      }
      const vn = this.vel.x * nx + this.vel.z * nz;
      if (vn < 0) { this.vel.x -= nx * vn; this.vel.z -= nz * vn; }
    }

    // vertical: gravity, a jump, and stepping down slopes without flying off them
    const ground = this.world.height(this.pos.x, this.pos.z);
    if (input.jump && this.onGround && !dead && !this.inWater) { this.vy = 6.5; this.onGround = false; }
    this.vy -= G * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= ground) { this.pos.y = ground; this.vy = 0; this.onGround = true; }
    else if (this.onGround && this.pos.y - ground < 0.6 && this.vy <= 0) { this.pos.y = ground; this.vy = 0; }
    else this.onGround = false;

    this.phase += dt * Math.min(this.speed, SPRINT) * 2.1;
    this.recoil = Math.max(0, this.recoil - dt * 6);
  }

  // Muzzle position in world space (for tracers)
  muzzle(out = new THREE.Vector3()) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;
    return out.set(this.pos.x + fx * 0.75 + rx * 0.18, this.pos.y + 1.42 + Math.sin(this.pitch) * 0.6, this.pos.z + fz * 0.75 + rz * 0.18);
  }

  // Wireframe figure: same build as a zombie (boxes + jointed limbs) but upright,
  // cyan, and holding a pistol out in front with both hands.
  draw(fx) {
    if (!this.active) return;
    const cy = Math.cos(this.heading), sy = Math.sin(this.heading);
    const X = this.pos.x, Y = this.pos.y, Z = this.pos.z;
    const dead = this.health <= 0;
    // local (x = left, y = up, z = forward) -> world; dead = lying on your back
    const tf = (x, y, z) => {
      if (dead) { const t = y; y = z * 0.2 + 0.15; z = -t; }
      return [X + x * cy + z * sy, Y + y, Z - x * sy + z * cy];
    };
    const seg = (a, b, c) => { const p = tf(...a), q = tf(...b); fx.seg(p[0], p[1], p[2], q[0], q[1], q[2], c); };
    const box = (x0, y0, z0, x1, y1, z1, c) => {
      const v = [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]];
      const w = v.map(([a, , b]) => [a, y1, b]);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; seg(v[i], v[j], c); seg(w[i], w[j], c); seg(v[i], w[i], c); }
    };
    const moving = this.speed > 0.4 && this.onGround;
    const sw = moving ? Math.sin(this.phase) * (this.speed > WALK + 0.5 ? 0.7 : 0.45) : 0;
    const bob = moving ? Math.abs(Math.sin(this.phase)) * 0.05 : 0;
    const hip = 0.95 + bob;
    // torso: hips narrower than shoulders, so the outline reads as a person
    // from behind (a plain box reads as a robot)
    const hw = 0.17, sw2 = 0.26, td = 0.11, shY = hip + 0.56;
    const lo = [[-hw, hip, -td], [hw, hip, -td], [hw, hip, td], [-hw, hip, td]];
    const hi = [[-sw2, shY, -td], [sw2, shY, -td], [sw2, shY, td], [-sw2, shY, td]];
    for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; seg(lo[i], lo[j], BODY); seg(hi[i], hi[j], BODY); seg(lo[i], hi[i], BODY); }
    seg([0, shY, 0], [0, shY + 0.07, 0.01], HEAD);                            // neck
    box(-0.11, shY + 0.07, -0.1, 0.11, shY + 0.33, 0.13, HEAD);              // head
    // legs: two segments each, swinging
    for (const [lx, s] of [[-0.12, sw], [0.12, -sw]]) {
      const ky = hip - 0.48 * Math.cos(s), kz = 0.48 * Math.sin(s);
      const fy = Math.max(0, ky - 0.47), fzz = kz + (s > 0 ? -0.05 : 0.05);
      seg([lx, hip, 0], [lx, ky, kz], BODY);
      seg([lx, ky, kz], [lx, fy, fzz], BODY);
    }
    // arms out in front, gun at chest height, tilted with the aim
    const reach = 0.6 - this.recoil * 0.12, gy = hip + 0.46 + Math.sin(this.pitch) * 0.45 + this.recoil * 0.06;
    const hand = [-0.04, gy, reach];
    // arms from the shoulders, with an elbow so they don't look like sticks
    seg([0.26, shY - 0.02, 0], [0.2, gy - 0.12, reach * 0.45], BODY);
    seg([0.2, gy - 0.12, reach * 0.45], hand, BODY);
    seg([-0.26, shY - 0.02, 0], [-0.24, gy - 0.12, reach * 0.45], BODY);
    seg([-0.24, gy - 0.12, reach * 0.45], hand, BODY);
    // pistol: barrel, grip and a trigger guard
    const gz = reach + 0.02, up = Math.sin(this.pitch) * 0.22;
    seg([-0.04, gy + 0.06, gz - 0.04], [-0.04, gy + 0.06 + up, gz + 0.22], GUN);
    seg([-0.04, gy + 0.1, gz - 0.04], [-0.04, gy + 0.1 + up, gz + 0.22], GUN);
    seg([-0.04, gy + 0.06 + up, gz + 0.22], [-0.04, gy + 0.1 + up, gz + 0.22], GUN);
    seg([-0.04, gy + 0.06, gz - 0.02], [-0.04, gy - 0.08, gz - 0.06], GUN);
    seg([-0.04, gy + 0.01, gz + 0.02], [-0.04, gy - 0.04, gz + 0.06], GUN);
  }
}

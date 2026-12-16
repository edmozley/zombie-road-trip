// The player on foot: walking, jumping, collisions, the inventory (cash,
// weapons, ammo - see weapons.js), and the cyan wireframe figure holding
// whichever weapon is selected.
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
//  - Roofs are floors: you can stand on anything wider than 3 m (roofs, not
//    lamp posts or tree trunks) - ChunkManager.floorAt.
//  - Parachute (jumping out of a helicopter): a static line opens it 0.7 s
//    after you leave, as paratroopers' do - if there's room (2.5 m+). A
//    square canopy always flies forward: W faster, S slower, A/D slip
//    sideways, the mouse turns. Land on a roof and you bundle it up again:
//    step off the edge and it opens again (base jumping). It's only spent
//    when you land on the ground. Landing hard without one hurts - that's
//    falls in general.
import * as THREE from 'three';
import { rgb } from './geo.js';
import { clamp } from './noise.js';
import { newInventory, weaponModel } from './weapons.js';

const G = 22;
const RADIUS = 0.45;
const WALK = 4.2, SPRINT = 7.6;      // m/s (a brisk walk, a flat-out run)
const CHUTE = { line: 0.7, sink: 4.5, glide: 5.5, open: 0.7 };
const HARD_LANDING = 12;             // m/s down before a landing hurts (a fall of ~3 m)
// jacket, face, trousers, boots, backpack, pistol: different colours break the
// figure into parts, which reads far better than one colour all over
const BODY = rgb(0x3ce8ff), HEAD = rgb(0xb8f6ff), TROUSERS = rgb(0x3d6bff), BOOT = rgb(0xa8a8bc),
  PACK = rgb(0xff8a00), GUN = rgb(0xffe23c);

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
    this.inv = newInventory();
    this.vy = 0;
    this.onGround = true;
    this.phase = 0;
    this.recoil = 0;
    this._cols = [];
    this.chute = 0;          // 0..1 how open the parachute is
    this.chuteState = null;  // null, 'open', or 'down' (collapsing after landing)
    this.hasChute = false;   // carrying one (from a helicopter; kept after a roof landing)
    this.onRoof = false;
    this.airT = 0;
  }

  // Leave a helicopter in the air at (x, y, z), carrying its speed with you
  // openBelow: an ejection seat falls free until this high above the ground
  // (out of a jet at 9 km a canopy would take half an hour to come down)
  drop(x, y, z, heading, vx, vz, openBelow = 0) {
    this.openBelow = openBelow;
    this.pos.set(x, y, z);
    this.vel.set(vx, 0, vz);
    this.vy = 0;
    this.heading = heading;
    this.pitch = -0.25;
    this.onGround = false;
    this.hasChute = true;
    this.chuteState = null;
    this.chute = 0;
    this.airT = 0;
  }

  // the floor under you: the ground, or a roof
  floor(x = this.pos.x, z = this.pos.z) { return Math.max(this.world.height(x, z), this.chunks.floorAt(x, z, this.pos.y)); }

  get speed() { return Math.hypot(this.vel.x, this.vel.z); }

  // Stand at (x, z) facing `heading`. Returns false if that spot is inside something.
  // `from`: the height you're stepping out at (a helicopter on a roof), so you
  // land on that roof - and never step off its edge into thin air.
  place(x, z, heading, from = null) {
    const terrain = this.world.height(x, z);
    const y = from === null ? terrain : Math.max(terrain, this.chunks.floorAt(x, z, from + 0.5));
    if (from !== null && from - y > 1.5) return false;
    if (this.blockedAt(x, z, y)) return false;
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.heading = heading;
    this.pitch = -0.05;
    return true;
  }

  blockedAt(x, z, y = this.world.height(x, z)) {
    for (const c of this.chunks.collidersNear(x, z, RADIUS + 0.3, this._cols)) {
      if (y > c.top - 0.3 || (c.bottom !== undefined && y + 1.8 < c.bottom)) continue;
      if (x > c.x0 - RADIUS && x < c.x1 + RADIUS && z > c.z0 - RADIUS && z < c.z1 + RADIUS) return true;
    }
    return y < this.world.height(x, z) + 0.5 && this.world.wet(x, z, 1);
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
    let tx = (fx * mf + rx * mr) * top, tz = (fz * mf + rz * mr) * top;
    // quick to start and stop, but not instant (a little weight to it)
    let k = 1 - Math.exp(-(this.onGround ? 12 : 1.5) * dt);
    if (this.chuteState === 'open') {
      const g = CHUTE.glide + mf * 3;
      tx = fx * g + rx * mr * 2; tz = fz * g + rz * mr * 2;
      k = 1 - Math.exp(-1.2 * dt);
    }
    this.vel.x += (tx - this.vel.x) * k;
    this.vel.z += (tz - this.vel.z) * k;
    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    // Rule: you can wade, but not into water over your chest (1.3 m) - unless
    // you're above it (on a jetty, coming down on a parachute)
    const deep = this.world.waterAt(this.pos.x, this.pos.z);
    if (deep !== null && this.pos.y < deep + 0.5 && deep - this.world.ground(this.pos.x, this.pos.z) > 1.3) {
      this.pos.x = px; this.pos.z = pz; this.vel.x = 0; this.vel.z = 0;
    }

    // walls: push out along the shortest way, keep sliding along them
    for (const c of this.chunks.collidersNear(this.pos.x, this.pos.z, RADIUS + 0.5, this._cols)) {
      if (this.pos.y > c.top - 0.3) continue;      // standing on / jumping over it
      // TRAP: a floor you can step up onto is never a wall - and on a
      // staircase nor are steps up to 1 m above you: with steep risers the
      // step after next is 0.6 m+ up and inside your own width, and it would
      // stop you dead. Your feet still climb one step at a time (floorAt).
      if (c.floor && c.top <= this.pos.y + (c.stair ? 1.0 : 0.6)) continue;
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
    const terrain = this.world.height(this.pos.x, this.pos.z);
    const ground = Math.max(terrain, this.chunks.floorAt(this.pos.x, this.pos.z, this.pos.y));
    if (input.jump && this.onGround && !dead && !this.inWater) { this.vy = 6.5; this.onGround = false; }
    // an open canopy takes your weight (gravity fades out as it opens)
    this.vy -= G * dt * (this.chuteState === 'open' ? 1 - this.chute : 1);
    if (this.openBelow && this.chuteState !== 'open') this.vy = Math.max(this.vy, -55);     // free fall tops out
    // the static line: open the canopy a moment after leaving (a helicopter, or
    // a roof's edge), if there's room
    this.airT = this.onGround ? 0 : this.airT + dt;
    if (this.hasChute && this.chuteState !== 'open' && this.airT > CHUTE.line && this.pos.y - ground > 2.5 && (!this.openBelow || this.pos.y - ground < this.openBelow)) this.chuteState = 'open';
    if (this.chuteState === 'open') {
      this.chute = Math.min(1, this.chute + dt / CHUTE.open);
      this.vy += (-CHUTE.sink - this.vy) * Math.min(1, dt * 3 * this.chute);
    } else if (this.chuteState === 'down') {
      this.chute = Math.max(0, this.chute - dt / 0.8);
      if (!this.chute) this.chuteState = null;
    }
    this.pos.y += this.vy * dt;
    if (this.pos.y <= ground) {
      const hit = -this.vy;
      if (!this.onGround && hit > HARD_LANDING && !dead) this.health = Math.max(0, this.health - (hit - HARD_LANDING) * 9);
      if (this.chuteState) this.chuteState = this.chute > 0 ? 'down' : null;
      // a roof landing: bundle the canopy up for the next jump; the ground spends it
      this.onRoof = ground > terrain + 2;
      if (!this.onRoof) this.hasChute = false;
      this.pos.y = ground; this.vy = 0; this.onGround = true;
    }
    else if (this.onGround && this.pos.y - ground < 0.6 && this.vy <= 0) { this.pos.y = ground; this.vy = 0; this.onRoof = ground > terrain + 2; }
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
    // A limb is a narrow square tube from a to b: four edges plus a square at
    // each end. Single lines read as sticks close up; tubes read as arms/legs.
    const limb = (a, b, r, c) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const L = Math.hypot(ux, uy, uz) || 1;
      // a side vector at right angles to the limb (use x unless the limb runs along x)
      let vx = 0, vy = uz / L, vz = -uy / L;
      if (Math.abs(ux / L) > 0.9) { vx = -uz / L; vy = 0; vz = ux / L; }
      const vl = Math.hypot(vx, vy, vz) || 1; vx /= vl; vy /= vl; vz /= vl;
      const wx = (uy * vz - uz * vy) / L, wy = (uz * vx - ux * vz) / L, wz = (ux * vy - uy * vx) / L;
      const ring = (p) => [[1, 1], [-1, 1], [-1, -1], [1, -1]].map(([i, j]) =>
        [p[0] + (vx * i + wx * j) * r, p[1] + (vy * i + wy * j) * r, p[2] + (vz * i + wz * j) * r]);
      const A = ring(a), B = ring(b);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; seg(A[i], A[j], c); seg(B[i], B[j], c); seg(A[i], B[i], c); }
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
    // belt, and a jacket zip down the front
    const by = hip + 0.06, bw = hw + (sw2 - hw) * 0.1;
    seg([-bw, by, td], [bw, by, td], TROUSERS); seg([-bw, by, -td], [bw, by, -td], TROUSERS);
    seg([0, hip + 0.06, td], [0, shY - 0.02, td], BODY);
    // backpack: you mostly see the player from behind, and it reads well from there
    box(-0.17, hip + 0.14, -td - 0.17, 0.17, shY - 0.05, -td, PACK);
    seg([-0.17, hip + 0.32, -td - 0.17], [0.17, hip + 0.32, -td - 0.17], PACK);   // flap
    seg([0, shY, 0], [0, shY + 0.07, 0.01], HEAD);                            // neck
    box(-0.11, shY + 0.07, -0.1, 0.11, shY + 0.33, 0.13, HEAD);              // head
    seg([-0.07, shY + 0.22, 0.13], [0.07, shY + 0.22, 0.13], HEAD);         // eyes / visor line
    // legs: thigh and shin tubes, swinging, with boots pointing forward
    for (const [lx, s] of [[-0.1, sw], [0.1, -sw]]) {
      const ky = hip - 0.48 * Math.cos(s), kz = 0.48 * Math.sin(s);
      const fy = Math.max(0.09, ky - 0.42), fzz = kz + (s > 0 ? -0.05 : 0.05);
      limb([lx, hip, 0], [lx, ky, kz], 0.075, TROUSERS);
      limb([lx, ky, kz], [lx, fy, fzz], 0.06, TROUSERS);
      box(lx - 0.065, fy - 0.09, fzz - 0.08, lx + 0.065, fy, fzz + 0.2, BOOT);
    }
    // arms out in front, gun at chest height, tilted with the aim
    const reach = 0.6 - this.recoil * 0.12, gy = hip + 0.46 + Math.sin(this.pitch) * 0.45 + this.recoil * 0.06;
    const hand = [-0.04, gy, reach];
    // upper arm + forearm tubes from the shoulders, elbows bent, hands on the grip
    const eR = [0.21, gy - 0.12, reach * 0.42], eL = [-0.25, gy - 0.12, reach * 0.42];
    limb([0.24, shY - 0.04, 0], eR, 0.055, BODY);
    limb(eR, [0.02, gy - 0.03, reach - 0.03], 0.045, BODY);
    limb([-0.24, shY - 0.04, 0], eL, 0.055, BODY);
    limb(eL, [-0.1, gy - 0.03, reach - 0.03], 0.045, BODY);
    box(-0.11, gy - 0.07, reach - 0.08, 0.03, gy + 0.03, reach + 0.02, HEAD);    // hands
    // the selected weapon, from its model: tilted with the aim, kicked back by recoil
    const cp = Math.cos(this.pitch), sp = Math.sin(this.pitch);
    const hx = -0.04, hy = gy, hz = reach + 0.02;
    const grenade = this.inv.current === 'grenade';
    for (const m of weaponModel(this.inv.current)) {
      // drawn 30% over real size: at real size a gun is a few thin lines from
      // over the shoulder (games cheat this way too)
      const put = (x, y, z) => { x *= 1.3; y *= 1.3; z *= 1.3;
        return grenade ? [hx + x, hy + y + 0.05, hz + z] : [hx + x, hy + y * cp + z * sp, hz + z * cp - y * sp]; };
      seg(put(m[0], m[1], m[2]), put(m[3], m[4], m[5]), m[6]);
    }
    if (this.chute > 0) this.drawChute(seg, shY);
  }

  // The canopy: an arched wing of 8 cells (orange and white, so it reads as a
  // parachute from any angle), on lines to your shoulders. It billows open,
  // and after landing it sinks down on top of you.
  drawChute(seg, shY) {
    const k = this.chute, n = 8, span = 3.2 * (0.35 + 0.65 * k);
    const top = shY + 1.2 + 3.4 * k;
    const at = (i, z) => {
      const x = -span + (2 * span * i) / n;
      return [x, top - (x / span) ** 2 * 1.3 * k - Math.abs(z) * 0.15, z];
    };
    const WHITE = [0.9, 0.9, 0.95];
    for (let i = 0; i <= n; i++) {
      const c = i % 2 ? PACK : WHITE;
      const front = at(i, 1.3), mid = at(i, 0), back = at(i, -1.2);
      mid[1] += 0.1 * k;                                    // the aerofoil hump
      seg(front, mid, c); seg(mid, back, c);
      if (i < n) {
        const cc = i % 2 ? WHITE : PACK;
        seg(front, at(i + 1, 1.3), cc); seg(back, at(i + 1, -1.2), cc);
      }
    }
    // rigging lines from four points under the canopy to the shoulders
    for (const i of [0, 2, n - 2, n]) {
      const p = at(i, 0.1), s = i < n / 2 ? 1 : -1;
      seg(p, [-s * 0.24, shY, 0], BOOT);
    }
  }
}

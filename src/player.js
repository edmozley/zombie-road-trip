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
import { drawFigure } from './figure.js';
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
// on the snow (drawSkier): red skis, grey poles, an orange board
const SKI_COL = rgb(0xff3a2e), POLE_COL = rgb(0xd8d8e4), BOARD_COL = rgb(0xff9a1a);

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

  // The figure: posed from the walk and the aim, drawn by figure.js (a
  // low-poly body built once and moved onto its bones each frame), holding
  // the selected weapon out in front with both hands.
  draw(fx) {
    if (!this.active || this.scoped) return;      // looking down a scope: you're behind the camera
    const cy = Math.cos(this.heading), sy = Math.sin(this.heading);
    const X = this.pos.x, Y = this.pos.y, Z = this.pos.z;
    const dead = this.health <= 0;
    // local (x = left, y = up, z = forward) -> world; dead = lying on your back
    const tf = (x, y, z) => {
      if (dead) { const t = y; y = z * 0.2 + 0.15; z = -t; }
      return [X + x * cy + z * sy, Y + y, Z - x * sy + z * cy];
    };
    const seg = (a, b, c) => { const p = tf(...a), q = tf(...b); fx.seg(p[0], p[1], p[2], q[0], q[1], q[2], c); };
    if (this.golf) return this.drawGolfer(fx, tf, seg);
    if (this.ski) return this.drawSkier(fx, tf, seg);
    const moving = this.speed > 0.4 && this.onGround;
    const sw = moving ? Math.sin(this.phase) * (this.speed > WALK + 0.5 ? 0.7 : 0.45) : 0;
    const bob = moving ? Math.abs(Math.sin(this.phase)) * 0.05 : 0;
    const hip = 0.95 + bob, shY = hip + 0.56;
    // the joints (body-local): legs swinging, arms out in front holding the
    // gun at chest height, tilted with the aim, kicked back by recoil
    const legs = [[-0.1, sw], [0.1, -sw]].map(([lx, s]) => {
      const ky = hip - 0.48 * Math.cos(s), kz = 0.48 * Math.sin(s);
      const fy = Math.max(0.09, ky - 0.42), fz = kz + (s > 0 ? -0.05 : 0.05);
      return { hip: [lx, hip, 0], knee: [lx, ky, kz], ankle: [lx, fy, fz], toe: -s * 0.3, side: lx > 0 ? -1 : 1 };
    });
    const reach = 0.6 - this.recoil * 0.12, gy = hip + 0.46 + Math.sin(this.pitch) * 0.45 + this.recoil * 0.06;
    const arms = [
      { shoulder: [0.24, shY - 0.04, 0], elbow: [0.21, gy - 0.12, reach * 0.42], wrist: [0.02, gy - 0.03, reach - 0.08], side: 1 },
      { shoulder: [-0.24, shY - 0.04, 0], elbow: [-0.25, gy - 0.12, reach * 0.42], wrist: [-0.1, gy - 0.03, reach - 0.08], side: -1 },
    ];
    // the body leans into a run; the head tips with your aim
    const lean = moving ? (this.speed > WALK + 0.5 ? 0.16 : 0.06) : 0;
    drawFigure(fx, { hip: [0, hip, 0], left: legs[1], right: legs[0], armL: arms[0], armR: arms[1] }, tf, lean, this.pitch * 0.5);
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

  // On a golf course: side-on to the ball (the target to your left), bent over
  // it, and the club swung round a circle in front of you - back over your
  // right shoulder, through the ball, round to the left (golfplay.js sets
  // `golf.swing`: -2.3 at the top, 0 at the ball, +2.3 the follow-through; a
  // putt is a short pendulum of the same)
  drawGolfer(fx, tf, seg) {
    const g = this.golf, hip = 0.92, shY = hip + 0.56;
    const a = g.putt ? g.swing * 0.22 : g.swing;
    const at = (r) => [Math.sin(a) * r, shY - 0.1 - Math.cos(a) * r, 0.25 + (g.putt ? 0.3 : 0.3) * Math.cos(a) * r / 1.45];
    const grip = at(0.5), head = at(1.45), d = [head[0] - grip[0], head[1] - grip[1], head[2] - grip[2]];
    const dl = Math.hypot(...d), lower = [grip[0] + d[0] / dl * 0.09, grip[1] + d[1] / dl * 0.09, grip[2] + d[2] / dl * 0.09];
    const legs = [-0.17, 0.17].map((lx) => ({ hip: [lx * 0.6, hip, 0], knee: [lx, hip - 0.46, 0.07], ankle: [lx, 0.09, 0.02], toe: 0, side: lx > 0 ? -1 : 1 }));
    const elbow = (sh, w, out) => [(sh[0] + w[0]) / 2 + out, (sh[1] + w[1]) / 2 - 0.05, (sh[2] + w[2]) / 2 + 0.08];
    const shL = [0.24, shY - 0.04, 0], shR = [-0.24, shY - 0.04, 0];
    const arms = [{ shoulder: shL, elbow: elbow(shL, grip, 0.06), wrist: grip, side: 1 }, { shoulder: shR, elbow: elbow(shR, lower, -0.06), wrist: lower, side: -1 }];
    drawFigure(fx, { hip: [0, hip, 0], left: legs[1], right: legs[0], armL: arms[0], armR: arms[1] }, tf, g.putt ? 0.45 : 0.32, -0.55);
    // the club: grip, shaft, head (a driver's is big and round, an iron's a blade, a putter's flat)
    const GRIP = [0.15, 0.15, 0.18], SHAFT = [0.75, 0.75, 0.85], HEADC = [1, 0.9, 0.4];
    seg(grip, lower, GRIP);
    seg(lower, head, SHAFT);
    const fwd = [0, 0, 1], w = g.club <= 1 ? 0.12 : 0.08, t = g.club <= 1 ? 0.07 : 0.025;
    const h0 = [head[0] - fwd[0] * 0.02, head[1], head[2]];
    const box = [[-w, -0.02, -t], [w * 0.3, -0.02, -t], [w * 0.3, -0.02, t], [-w, -0.02, t]].map(([x, y, z]) => [h0[0] + x, h0[1] + y, h0[2] + z]);
    for (let i = 0; i < 4; i++) { seg(box[i], box[(i + 1) % 4], HEADC); seg(box[i], [box[i][0], box[i][1] + 0.05, box[i][2]], HEADC); }
  }

  // On skis or a snowboard (ski.js sets `ski`: mode, lean into the turn,
  // crouch for the tuck, brake, seated on the lift, fallen).
  //  - skis: knees bent forward, poles in your hands (tucked under your arms
  //    in a tuck), two skis with turned-up tips; you lean into a turn
  //  - board: you stand across it facing its left side, feet apart along it,
  //    knees bent, arms out for balance; it's drawn under you along the way
  //    you're going
  //  - on the lift: sitting, skis (or the board) dangling
  //  - fallen: lying on the snow
  drawSkier(fx, tf, seg) {
    const k = this.ski, board = k.mode === 'board';
    let T = tf;
    if (k.fallen) T = (x, y, z) => tf(x, z * 0.15 + 0.2, -y);
    const sg = (a, b, c) => { const p = T(...a), q = T(...b); fx.seg(p[0], p[1], p[2], q[0], q[1], q[2], c); };
    if (k.seated) {
      const hip = 0.55;
      const legs = [-0.13, 0.13].map((lx) => ({ hip: [lx, hip, 0], knee: [lx, hip + 0.02, 0.45], ankle: [lx, 0.1, 0.55], toe: 0.2, side: lx > 0 ? -1 : 1 }));
      const arms = [0.24, -0.24].map((sx) => ({ shoulder: [sx, hip + 0.56, 0], elbow: [sx * 1.15, hip + 0.25, 0.2], wrist: [sx * 0.7, hip + 0.1, 0.4], side: sx > 0 ? 1 : -1 }));
      drawFigure(fx, { hip: [0, hip, 0], left: legs[1], right: legs[0], armL: arms[0], armR: arms[1] }, T, -0.1, 0.1);
      if (board) { sg([-0.13, 0.05, 0.55], [0.13, 0.05, 0.55], BOARD_COL); sg([-0.13, 0.05, 0.55], [-0.13, -1.0, 0.6], BOARD_COL); sg([0.13, 0.05, 0.55], [0.13, -1.0, 0.6], BOARD_COL); }
      else for (const lx of [-0.13, 0.13]) sg([lx, 0.15, 0.1], [lx, -0.25, 1.6], SKI_COL);
      return;
    }
    const c = clamp(k.crouch || 0, 0, 1), lean = k.lean || 0;
    if (board) {
      // facing the board's left (+x): the figure's own frame turned a quarter
      const B = (x, y, z) => T(z, y, -x);
      const hip = 0.88 - 0.22 * c, roll = lean * 0.12;
      const legs = [-0.27, 0.27].map((lx) => ({ hip: [lx * 0.45, hip, roll], knee: [lx * 0.9, hip - 0.4, 0.2 + roll], ankle: [lx, 0.12, 0], toe: 0, side: lx > 0 ? -1 : 1 }));
      const arms = [0.24, -0.24].map((sx) => ({ shoulder: [sx, hip + 0.54, roll], elbow: [sx * 2, hip + 0.45, 0.1], wrist: [sx * 3, hip + 0.38 - lean * sx * 0.6, 0.15], side: sx > 0 ? 1 : -1 }));
      drawFigure(fx, { hip: [0, hip, roll], left: legs[1], right: legs[0], armL: arms[0], armR: arms[1] }, B, 0.2 + 0.2 * c, -0.2);
      // the board: along the way you're going, under your feet; tipped onto its edge in a turn
      const e = lean * 0.1, W = 0.15;
      const P = [[-W, 0.06 + e, -0.78], [W, 0.06 - e, -0.78], [W, 0.06 - e, 0.78], [-W, 0.06 + e, 0.78]];
      for (let i = 0; i < 4; i++) sg(P[i], P[(i + 1) % 4], BOARD_COL);
      sg([-W, 0.06 + e, 0.78], [0, 0.18, 0.88], BOARD_COL); sg([W, 0.06 - e, 0.78], [0, 0.18, 0.88], BOARD_COL);
      sg([-W, 0.06 + e, -0.78], [0, 0.18, -0.88], BOARD_COL); sg([W, 0.06 - e, -0.78], [0, 0.18, -0.88], BOARD_COL);
      return;
    }
    // skis: knees forward, leaning into the turn; poles planted (or tucked)
    const hip = 0.92 - 0.3 * c, roll = lean * 0.18;
    const legs = [-0.12, 0.12].map((lx) => ({ hip: [lx + roll * 0.4, hip, 0], knee: [lx + roll, hip - 0.4, 0.2 + 0.12 * c], ankle: [lx, 0.12, 0], toe: 0, side: lx > 0 ? -1 : 1 }));
    const wr = (sx) => (c > 0.7 ? [sx * 0.14, hip + 0.18, 0.4] : [sx * 0.38, hip + 0.22, 0.38]);
    const arms = [0.24, -0.24].map((sx) => ({ shoulder: [sx + roll * 0.6, hip + 0.54, 0], elbow: [sx * 1.3 + roll * 0.4, hip + 0.3, 0.2], wrist: wr(sx > 0 ? 1 : -1), side: sx > 0 ? 1 : -1 }));
    drawFigure(fx, { hip: [roll * 0.5, hip, 0], left: legs[1], right: legs[0], armL: arms[0], armR: arms[1] }, T, 0.25 + 0.35 * c, -0.25);
    for (const sx of [1, -1]) {
      const w0 = wr(sx);
      // a pole: down and back to the snow, or tucked back under your arm
      sg(w0, c > 0.7 ? [sx * 0.2, hip + 0.25, -0.9] : [sx * 0.45, 0.02, -0.35], POLE_COL);
    }
    for (const lx of [-0.12, 0.12]) {
      const sx = lx + (k.brake ? (lx > 0 ? -0.12 : 0.12) : 0);       // a snowplough: the tips together
      sg([lx, 0.05, -0.85], [sx, 0.05, 0.95], SKI_COL);
      sg([sx, 0.05, 0.95], [sx, 0.16, 1.05], SKI_COL);
    }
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

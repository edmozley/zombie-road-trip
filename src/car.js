// Arcade car: drifts, jumps off crests, bounces off buildings.
import * as THREE from 'three';
import { GeoBuilder, rgb } from './geo.js';
import { clamp } from './noise.js';

const BODY = rgb(0xff8a00), CABIN = rgb(0xffe0b0), WHEEL = rgb(0x9a9ab0), GUN = rgb(0xff3b3b), LIGHT = rgb(0xfff6a0);
const G = 28;           // gravity (a bit heavier than real for punchy jumps)
const WHEELBASE = 2.7;
const RADIUS = 1.9;     // collision radius

function makeMesh(builder, faceMat, lineMat) {
  const g = builder.build();
  const grp = new THREE.Group();
  if (g.faces) grp.add(new THREE.Mesh(g.faces, faceMat));
  if (g.lines) grp.add(new THREE.LineSegments(g.lines, lineMat));
  return grp;
}

function buildBody(b) {
  // chassis (car faces +z)
  b.box(-1, 0.35, -2.2, 1, 1.0, 2.2, BODY);
  // cabin: sloped windscreen + rear window
  const y0 = 1.0, y1 = 1.6;
  const bot = [[-0.95, y0, -1.3], [0.95, y0, -1.3], [0.95, y0, 0.8], [-0.95, y0, 0.8]];
  const top = [[-0.8, y1, -1.0], [0.8, y1, -1.0], [0.8, y1, 0.2], [-0.8, y1, 0.2]];
  b.ring(top, CABIN);
  for (let i = 0; i < 4; i++) b.line(bot[i], top[i], CABIN);
  for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; b.quad(bot[i], bot[j], top[j], top[i]); }
  b.quad(top[0], top[1], top[2], top[3]);
  // bull bar
  b.line([-1.05, 0.4, 2.35], [1.05, 0.4, 2.35], BODY);
  b.line([-1.05, 0.9, 2.35], [1.05, 0.9, 2.35], BODY);
  for (const x of [-0.9, -0.3, 0.3, 0.9]) b.line([x, 0.4, 2.35], [x, 0.9, 2.35], BODY);
  // headlights
  b.rect(-0.9, 0.85, 2.2, -0.5, 2.21, LIGHT);
  b.rect(0.5, 0.85, 2.2, 0.9, 2.21, LIGHT);
}

function buildWheel(b) {
  const n = 8, r = 0.42, w = 0.28;
  const ringA = [], ringB = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    ringA.push([-w / 2, Math.cos(a) * r, Math.sin(a) * r]);
    ringB.push([w / 2, Math.cos(a) * r, Math.sin(a) * r]);
  }
  b.ring(ringA, WHEEL); b.ring(ringB, WHEEL);
  for (let i = 0; i < n; i += 2) b.line(ringA[i], ringB[i], WHEEL);
  for (let i = 0; i < n; i++) b.quad(ringA[i], ringA[(i + 1) % n], ringB[(i + 1) % n], ringB[i]);
  // spokes so you can see it turn
  b.line(ringB[0], ringB[4], WHEEL); b.line(ringB[2], ringB[6], WHEEL);
}

// ---- Cockpit (only visible in the in-car camera) -------------------------
// Car-local coordinates: +z forward, +x is the car's LEFT, y up.
// Right-hand drive, so the driver sits at x = -0.45.
export const DRIVER = { x: -0.45, eyeY: 1.38, eyeZ: -0.45 };
const FRAME = rgb(0xc86c00), DASH = rgb(0x6a6a80), GAUGE = rgb(0x00e5ff), NEEDLE = rgb(0xff3b3b), NAV = rgb(0x3cff7a);
const WHEEL_C = rgb(0xb0b0c8), BONNET = rgb(0xff8a00);

function ringXY(b, cx, cy, z, r, n, col) {
  const pts = Array.from({ length: n }, (_, i) => { const a = (i / n) * Math.PI * 2; return [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z]; });
  b.ring(pts, col);
}

function buildCockpit(b) {
  // bonnet: solid, so you see the road over it, not through it
  const bon = [[0.95, 1.0, 0.85], [-0.95, 1.0, 0.85], [-1.0, 0.98, 2.2], [1.0, 0.98, 2.2]];
  b.ring(bon, BONNET); b.quad(bon[0], bon[1], bon[2], bon[3]);
  b.line([0.3, 1.03, 0.9], [0.3, 1.01, 2.1], BONNET); b.line([-0.3, 1.03, 0.9], [-0.3, 1.01, 2.1], BONNET);  // bonnet creases
  // windscreen frame (A-pillars, header rail, scuttle) and rear-view mirror
  const bl = [0.95, 1.0, 0.8], br = [-0.95, 1.0, 0.8], tl = [0.8, 1.6, 0.2], tr = [-0.8, 1.6, 0.2];
  b.line(bl, tl, FRAME); b.line(br, tr, FRAME); b.line(tl, tr, FRAME); b.line(bl, br, FRAME);
  b.line([0.82, 1.56, 0.22], [-0.82, 1.56, 0.22], FRAME);
  b.line([0, 1.6, 0.2], [0, 1.5, 0.27], DASH);
  b.ring([[0.14, 1.5, 0.27], [-0.14, 1.5, 0.27], [-0.14, 1.43, 0.29], [0.14, 1.43, 0.29]], DASH);
  // roof rails, B-pillars and door window sills
  for (const s of [1, -1]) {
    b.line([0.8 * s, 1.6, 0.2], [0.8 * s, 1.6, -1.0], FRAME);
    b.line([0.95 * s, 1.05, 0.8], [0.95 * s, 1.05, -1.2], FRAME);
    b.line([0.88 * s, 1.05, -0.7], [0.8 * s, 1.6, -0.7], FRAME);
  }
  // dashboard: a solid shelf across the car with a padded top edge
  const d0 = 0.42, d1 = 0.85;
  const top = [[0.95, 1.02, d0], [-0.95, 1.02, d0], [-0.95, 1.0, d1], [0.95, 1.0, d1]];
  const face = [[0.95, 1.02, d0], [-0.95, 1.02, d0], [-0.95, 0.7, d0 + 0.05], [0.95, 0.7, d0 + 0.05]];
  b.quad(top[0], top[1], top[2], top[3]); b.quad(face[0], face[1], face[2], face[3]);
  b.line(top[0], top[1], DASH); b.line(face[2], face[3], DASH);
  // instrument binnacle hood in front of the driver
  const hx = DRIVER.x;
  let prev = null;
  for (let i = 0; i <= 8; i++) {
    const a = (i / 8) * Math.PI;
    const p = [hx + Math.cos(a) * 0.26, 1.02 + Math.sin(a) * 0.1, d0 - 0.04];
    if (prev) b.line(prev, p, DASH);
    prev = p;
  }
  // gauge faces: speedo, rev counter, fuel (needles are separate moving parts)
  ringXY(b, hx + 0.11, 0.93, d0 - 0.01, 0.075, 16, GAUGE);
  ringXY(b, hx - 0.11, 0.93, d0 - 0.01, 0.075, 16, GAUGE);
  ringXY(b, hx, 0.86, d0 - 0.01, 0.035, 10, GAUGE);
  for (const gx of [hx + 0.11, hx - 0.11]) {
    for (let k = 0; k <= 8; k++) {           // tick marks round the dial
      const a = -2.3 + (k / 8) * 4.6;
      const dx = -Math.sin(a), dy = Math.cos(a);
      b.line([gx + dx * 0.06, 0.93 + dy * 0.06, d0 - 0.012], [gx + dx * 0.075, 0.93 + dy * 0.075, d0 - 0.012], GAUGE);
    }
  }
  // centre console with the sat-nav screen
  b.ring([[0.12, 1.0, d0 + 0.02], [-0.12, 1.0, d0 + 0.02], [-0.12, 0.86, d0 + 0.03], [0.12, 0.86, d0 + 0.03]], NAV);
  b.line([0.1, 0.7, d0 + 0.05], [0.1, 0.45, -0.3], DASH); b.line([-0.1, 0.7, d0 + 0.05], [-0.1, 0.45, -0.3], DASH);
}

function buildTurret(b) {
  b.box(-0.35, 0, -0.4, 0.35, 0.35, 0.4, GUN);
  b.box(-0.07, 0.1, 0.4, 0.07, 0.24, 1.6, GUN, false);
}

export class Car {
  constructor(world, chunks, faceMat, lineMat) {
    this.world = world;
    this.chunks = chunks;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);

    const bb = new GeoBuilder(); buildBody(bb);
    this.exterior = makeMesh(bb, faceMat, lineMat);
    this.body.add(this.exterior);

    // interior for the in-car camera, with moving needles + steering wheel
    const cb = new GeoBuilder(); buildCockpit(cb);
    this.cockpit = makeMesh(cb, faceMat, lineMat);
    this.cockpit.visible = false;
    this.body.add(this.cockpit);
    const needle = (len, col, x, y, z) => {
      const nb = new GeoBuilder(); nb.line([0, 0, 0], [0, len, 0], col);
      const g = makeMesh(nb, faceMat, lineMat);
      g.position.set(x, y, z);
      this.cockpit.add(g);
      return g;
    };
    const d0 = 0.42;
    this.speedNeedle = needle(0.065, NEEDLE, DRIVER.x + 0.11, 0.93, d0 - 0.02);
    this.revNeedle = needle(0.065, NEEDLE, DRIVER.x - 0.11, 0.93, d0 - 0.02);
    this.fuelNeedle = needle(0.03, NEEDLE, DRIVER.x, 0.86, d0 - 0.02);
    // sat-nav arrow: points at the selected destination
    const ab = new GeoBuilder();
    ab.line([0, -0.04, 0], [0, 0.045, 0], NAV); ab.line([0, 0.045, 0], [0.025, 0.015, 0], NAV); ab.line([0, 0.045, 0], [-0.025, 0.015, 0], NAV);
    this.navArrow = makeMesh(ab, faceMat, lineMat);
    this.navArrow.position.set(0, 0.93, d0 + 0.015);
    this.cockpit.add(this.navArrow);
    this.navAngle = null;
    // steering wheel: tilted towards the driver, turns with the steering
    const wb2 = new GeoBuilder();
    ringXY(wb2, 0, 0, 0, 0.19, 20, WHEEL_C);
    ringXY(wb2, 0, 0, 0, 0.17, 20, WHEEL_C);
    ringXY(wb2, 0, 0, 0, 0.045, 8, WHEEL_C);
    for (const a of [0, Math.PI * 0.85, Math.PI * 1.15]) {
      wb2.line([Math.sin(a) * 0.045, -Math.cos(a) * 0.045, 0], [Math.sin(a) * 0.17, -Math.cos(a) * 0.17, 0], WHEEL_C);
    }
    const tilt = new THREE.Group();
    tilt.position.set(DRIVER.x, 0.95, 0.22);
    tilt.rotation.x = -0.4;
    this.steeringWheel = makeMesh(wb2, faceMat, lineMat);
    tilt.add(this.steeringWheel);
    this.cockpit.add(tilt);

    this.wheels = [];
    const wb = new GeoBuilder(); buildWheel(wb);
    const wg = wb.build();
    for (const [x, z, front] of [[-1.05, 1.45, true], [1.05, 1.45, true], [-1.05, -1.45, false], [1.05, -1.45, false]]) {
      const pivot = new THREE.Group();
      pivot.position.set(x, 0.42, z);
      const spin = new THREE.Group();
      spin.add(new THREE.Mesh(wg.faces, faceMat));
      spin.add(new THREE.LineSegments(wg.lines, lineMat));
      pivot.add(spin);
      this.body.add(pivot);
      this.wheels.push({ pivot, spin, front });
    }

    const tb = new GeoBuilder(); buildTurret(tb);
    this.turret = makeMesh(tb, faceMat, lineMat);
    this.turret.position.set(0, 1.6, -0.4);
    this.body.add(this.turret);

    this.reset(0, 0, 0);
  }

  reset(x, z, heading) {
    this.pos = new THREE.Vector3(x, this.world.height(x, z) + 1, z);
    this.vel = new THREE.Vector3();
    this.heading = heading;
    this.steer = 0;
    this.vy = 0;
    this.onGround = false;
    this.lastGround = this.pos.y;
    this.pitch = 0; this.roll = 0;
    this.wheelSpin = 0;
    this.fuel = 100;
    this.health = 100;
    this.ammo = 120;
    this.impact = 0;      // last collision strength (for camera shake)
    this.turretYaw = 0;
  }

  forward(out = new THREE.Vector3()) { return out.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  // signed speed along the car's facing
  get forwardSpeed() { return this.vel.x * Math.sin(this.heading) + this.vel.z * Math.cos(this.heading); }

  update(dt, input) {
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;   // right vector
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vR = this.vel.x * rx + this.vel.z * rz;
    const dead = this.health <= 0;
    const hasFuel = this.fuel > 0 && !dead;

    // Steering: less lock at speed
    const maxSteer = 0.55 / (1 + Math.abs(vF) * 0.045);
    const target = (dead ? 0 : input.steer) * maxSteer;
    this.steer += (target - this.steer) * Math.min(1, dt * 10);

    if (this.onGround) {
      // Engine / brakes
      const throttle = hasFuel ? input.throttle : 0;
      if (throttle > 0) {
        vF += throttle * 16 * (1 - clamp(vF / 48, 0, 1)) * dt;
      } else if (throttle < 0) {
        if (vF > 0.5) vF += throttle * 34 * dt;           // braking
        else vF = Math.max(vF + throttle * 10 * dt, -12); // reverse
      }
      if (input.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 9 * dt);
      // rolling resistance + drag
      vF -= vF * (0.12 + Math.abs(vF) * 0.004) * dt;
      // lateral grip (handbrake lets the back slide)
      const grip = input.handbrake ? 1.4 : 7;
      vR *= Math.exp(-grip * dt);
      // turn
      this.heading += (vF * Math.tan(this.steer) / WHEELBASE) * dt * (input.handbrake ? 1.35 : 1);
      // engineOn is false while you're out of the car: a parked car burns nothing
      if (hasFuel && this.engineOn !== false) this.fuel = Math.max(0, this.fuel - (0.03 + Math.max(0, throttle) * 0.32) * dt);
    }
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vel.x = nfx * vF + -nfz * vR;
    this.vel.z = nfz * vF + nfx * vR;

    // Integrate horizontal position
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;

    // Buildings & trees
    this.impact = 0;
    const cols = this.chunks.collidersNear(this.pos.x, this.pos.z, RADIUS + 1, this._cols || (this._cols = []));
    for (const c of cols) {
      if (this.pos.y > c.top) continue;      // flew over it
      if (c.bottom !== undefined && this.pos.y + 1.5 < c.bottom) continue;  // underneath it (bridge railings)
      const qx = clamp(this.pos.x, c.x0, c.x1), qz = clamp(this.pos.z, c.z0, c.z1);
      const dx = this.pos.x - qx, dz = this.pos.z - qz;
      const dist = Math.hypot(dx, dz);
      if (dist >= RADIUS) continue;
      let nx, nz;
      if (dist < 1e-4) {
        // centre is inside the box: leave through the nearest side
        const l = this.pos.x - c.x0, r = c.x1 - this.pos.x, t = this.pos.z - c.z0, bm = c.z1 - this.pos.z;
        const m = Math.min(l, r, t, bm);
        if (m === l) { nx = -1; nz = 0; this.pos.x = c.x0 - RADIUS; }
        else if (m === r) { nx = 1; nz = 0; this.pos.x = c.x1 + RADIUS; }
        else if (m === t) { nx = 0; nz = -1; this.pos.z = c.z0 - RADIUS; }
        else { nx = 0; nz = 1; this.pos.z = c.z1 + RADIUS; }
      } else {
        nx = dx / dist; nz = dz / dist;
        this.pos.x += nx * (RADIUS - dist);
        this.pos.z += nz * (RADIUS - dist);
      }
      const vn = this.vel.x * nx + this.vel.z * nz;
      if (vn < 0) {
        this.vel.x -= nx * vn * 1.35;
        this.vel.z -= nz * vn * 1.35;
        this.vel.x *= 0.7; this.vel.z *= 0.7;
        this.impact = Math.max(this.impact, -vn);
        if (-vn > 12) this.health = Math.max(0, this.health - (-vn - 12) * 0.8);
      }
    }

    // Vertical: follow the ground, but leave it if the ground falls away
    const ground = this.world.height(this.pos.x, this.pos.z);
    this.vy -= G * dt;
    this.pos.y += this.vy * dt;
    if (this.pos.y <= ground) {
      if (!this.onGround && this.vy < -14) this.impact = Math.max(this.impact, -this.vy * 0.5);
      this.pos.y = ground;
      this.vy = clamp((ground - this.lastGround) / Math.max(dt, 1e-3), -25, 25);
      this.onGround = true;
    } else {
      this.onGround = this.pos.y - ground < 0.05;
    }
    this.lastGround = ground;

    // Rivers: wading through water drags the car almost to a stop
    const water = this.world.waterAt(this.pos.x, this.pos.z);
    this.inWater = water !== null && this.pos.y < water - 0.2;
    if (this.inWater) {
      const k = Math.exp(-2.2 * dt);
      this.vel.x *= k; this.vel.z *= k;
      if (!this.splashed) { this.splashed = true; this.impact = Math.max(this.impact, 10); }
    } else {
      this.splashed = false;
    }

    // Body tilt from terrain under the wheels
    if (this.onGround) {
      const w = this.world;
      const hf = w.height(this.pos.x + nfx * 1.5, this.pos.z + nfz * 1.5);
      const hb = w.height(this.pos.x - nfx * 1.5, this.pos.z - nfz * 1.5);
      const hr = w.height(this.pos.x - nfz * 1, this.pos.z + nfx * 1);
      const hl = w.height(this.pos.x + nfz * 1, this.pos.z - nfx * 1);
      // local +x is the car's left side; positive z-roll raises it
      const tp = -Math.atan2(hf - hb, 3), tr = Math.atan2(hl - hr, 2);
      this.pitch += (tp - this.pitch) * Math.min(1, dt * 12);
      this.roll += (tr - this.roll) * Math.min(1, dt * 12);
    } else {
      this.pitch += (0.15 - this.pitch) * dt * 0.8; // nose dips in the air
    }

    // Visuals
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.heading, 0);
    this.body.rotation.set(this.pitch, 0, this.roll);
    this.wheelSpin += vF * dt / 0.42;
    for (const wh of this.wheels) {
      wh.spin.rotation.x = this.wheelSpin;
      wh.pivot.rotation.y = wh.front ? this.steer : 0;
    }
    this.turret.rotation.y = this.turretYaw;

    if (this.cockpit.visible) {
      // dials sweep clockwise (as the driver sees them) from -2.3 to +2.3 rad
      const mph = this.speed * 2.237;
      this.speedNeedle.rotation.z = -2.3 + Math.min(1, mph / 120) * 4.6;
      const rev = mph < 1 ? 0.12 : 0.25 + 0.7 * ((mph / 22) % 1);            // fake gear changes every 22mph
      this.revNeedle.rotation.z += (-2.3 + rev * 4.6 - this.revNeedle.rotation.z) * Math.min(1, dt * 10);
      this.fuelNeedle.rotation.z = -1.2 + (this.fuel / 100) * 2.4;
      this.steeringWheel.rotation.z = -this.steer * 5;
      this.navArrow.visible = this.navAngle !== null;
      if (this.navAngle !== null) this.navArrow.rotation.z = this.navAngle;
    }
  }

  // In-car camera: hide the outside of the car, show the interior
  setCockpit(on) {
    this.cockpit.visible = on;
    this.exterior.visible = !on;
    this.turret.visible = !on;
  }
}

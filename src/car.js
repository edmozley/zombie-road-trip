// The vehicle you're driving (or flying). It started life as "the car" and
// kept the name, but setSpec() re-dresses it as any vehicle in vehicles.js:
// a motorbike, a van, a tank, a helicopter... Each has its own handling.
//
// Driving: arcade physics - drifts, jumps off crests, bounces off buildings.
// Tracks (the tank) turn on the spot instead of steering like a car.
// Flying (helicopters): W/S tilt the nose to fly forward/back, A/D turn,
// lift (Space up, Shift down) climbs and descends, and it hovers on its own
// when you let go. The rotor needs ~2 s to spin up. With nobody at the
// controls (you jumped) or no fuel, it simply falls - and a heavy landing
// with no power is a crash (`crashed` is set; main.js blows it up).
// Fast jets (jetFly): W/S set the throttle, A/D roll, Space/Shift the nose;
// a hard or crooked touchdown is a crash. main.js's autoland flies it by
// setting `autopilot` and the pose itself.
import * as THREE from 'three';
import { GeoBuilder, rgb } from './geo.js';
import { clamp } from './noise.js';
import { SPECS, writer, wheel, drawVehicle, turretModel, rotorBlades, tailRotor, riderModel } from './vehicles.js';

const G = 28;           // gravity (a bit heavier than real for punchy jumps)
const HELI = { accel: 15, top: 46, yaw: 1.5, climb: 9, ceiling: 220, spinUp: 0.55 };
// Fast jets: thrust and drag give about 420 m/s flat out (Mach 1.2) and
// 130 m/s at a whisper of throttle; `lift` to leave the ground, `stall` below
// which it drops its nose; `touch` the most it may sink at touchdown
const JET = { thrust: 16, drag: 16 / (420 * 420), lift: 70, stall: 60, roll: 1.6, level: 0.9, pitch: 0.75, ceiling: 9000, touch: 6, brake: 9 };

function makeMesh(builder, faceMat, lineMat) {
  const g = builder.build();
  const grp = new THREE.Group();
  if (g.faces) grp.add(new THREE.Mesh(g.faces, faceMat));
  if (g.lines) grp.add(new THREE.LineSegments(g.lines, lineMat));
  return grp;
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

const DISC = rgb(0x8a8aa8);   // the blur ring at the rotor tips

export class Car {
  constructor(world, chunks, faceMat, lineMat) {
    this.world = world;
    this.chunks = chunks;
    this.faceMat = faceMat; this.lineMat = lineMat;
    this.root = new THREE.Group();
    this.body = new THREE.Group();
    this.root.add(this.body);

    // interior for the in-car camera, with moving needles + steering wheel
    // (only the car has one: other vehicles use the chase cameras)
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

    this.parts = new THREE.Group();     // everything that changes with the vehicle
    this.body.add(this.parts);
    this.cockpitOn = false;
    this.setSpec('car');
    this.reset(0, 0, 0);
  }

  // Re-dress as another kind of vehicle (keeps position; main.js sets the rest)
  setSpec(type, colHex = null) {
    for (const o of this.parts.children) o.traverse((m) => { if (m.geometry) m.geometry.dispose(); });
    this.parts.clear();
    this.type = type;
    this.spec = SPECS[type];
    this.col = colHex ?? this.spec.col;
    const s = this.spec, col = rgb(this.col);

    const bb = new GeoBuilder();
    drawVehicle(writer(bb), type, this.col, false);
    this.exterior = makeMesh(bb, this.faceMat, this.lineMat);
    this.parts.add(this.exterior);
    // the rider is seen on a motorbike and in the open buggy
    if (s.rider) {
      const rb = new GeoBuilder();
      riderFor(writer(rb), type);
      this.exterior.add(makeMesh(rb, this.faceMat, this.lineMat));
    }

    this.wheels = [];
    for (const [x, z, r, wd, steers] of s.wheels) {
      const wb = new GeoBuilder(); wheel(writer(wb), 0, 0, 0, r, wd, undefined, Math.sign(x) || 1);
      const pivot = new THREE.Group();
      pivot.position.set(x, r, z);
      const spin = makeMesh(wb, this.faceMat, this.lineMat);
      pivot.add(spin);
      this.parts.add(pivot);
      this.wheels.push({ pivot, spin, front: !!steers, r });
    }

    this.turret = null;
    if (s.gun) {
      const tb = new GeoBuilder(); turretModel(writer(tb), s.gun, col);
      this.turret = makeMesh(tb, this.faceMat, this.lineMat);
      this.turret.position.set(...s.turret);
      this.parts.add(this.turret);
    }

    // a jet's afterburner: a flame out of the nozzle, as long as the throttle
    this.flame = null;
    if (s.jet) {
      const fb = new GeoBuilder(), F1 = rgb(0xff8a00), F2 = rgb(0xffe23c);
      for (let i = 0; i < 6; i++) { const t = (i / 6) * Math.PI * 2; fb.line([Math.cos(t) * 0.5, Math.sin(t) * 0.5, 0], [0, 0, -1], i % 2 ? F1 : F2); }
      fb.line([0, 0, 0], [0, 0, -1.3], F2);
      this.flame = makeMesh(fb, this.faceMat, this.lineMat);
      this.flame.position.set(0, 2.2, -7.6);
      this.parts.add(this.flame);
    }

    this.rotor = this.tail = this.disc = null;
    if (s.rotor) {
      const rb = new GeoBuilder(); rotorBlades(writer(rb), 0, 0);
      this.rotor = makeMesh(rb, this.faceMat, this.lineMat);
      this.rotor.position.set(...s.rotor);
      // a faint ring at the blade tips: what a spinning rotor looks like
      const db = new GeoBuilder();
      ringXY(db, 0, 0, 0, 6, 32, DISC);
      this.disc = makeMesh(db, this.faceMat, this.lineMat);
      this.disc.rotation.x = Math.PI / 2;
      this.rotor.add(this.disc);
      this.parts.add(this.rotor);
      const tb = new GeoBuilder(); tailRotor(writer(tb, ([x, y, z]) => [x, y - 3.4, z + 9.2]));
      this.tail = makeMesh(tb, this.faceMat, this.lineMat);
      this.tail.position.set(0, 3.4, -9.2);
      this.parts.add(this.tail);
    }
    this.setCockpit(this.cockpitOn);
  }

  reset(x, z, heading) {
    // cars drop the last metre onto their wheels; a helicopter sits on its
    // skids (a drop would hurt); a boat floats
    const w = this.spec.boat ? this.world.waterAt(x, z) : null;
    this.pos = new THREE.Vector3(x, w !== null ? w + 0.05 : this.world.height(x, z) + (this.spec.fly ? 0 : 1), z);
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
    this.ammo = this.spec.ammo;
    this.impact = 0;      // last collision strength (for camera shake)
    this.turretYaw = 0;
    this.rotorSpeed = 0;  // 0..1: helicopters spin up before they can lift
    this.rotorAngle = 0;
    this.crashed = false;
    this.jetReset();
  }
  // a jet's own state: airspeed along the nose, the flight path's climb angle, bank
  jetReset() { this.v = 0; this.gamma = 0; this.bank = 0; this.throttle = 0; this.autopilot = false; }

  // drop onto a spot (stealing a parked vehicle)
  place(x, y, z, heading) {
    this.pos.set(x, y, z);
    this.vel.set(0, 0, 0);
    this.vy = 0;
    this.heading = heading;
    this.lastGround = y;
    this.onGround = true;
    this.steer = 0; this.turretYaw = 0;
    this.rotorSpeed = 0; this.crashed = false;
    this.jetReset();
  }

  // every bit of damage goes through armour
  damage(n) { this.health = Math.max(0, this.health - n / this.spec.armour); }

  get flying() { return !!this.spec.fly && !this.onGround; }
  // height above whatever's below: the ground, or a roof (helicopters land on roofs)
  get altitude() { return this.pos.y - this.floor(); }
  floor() { return Math.max(this.world.height(this.pos.x, this.pos.z), this.chunks.floorAt(this.pos.x, this.pos.z, this.pos.y)); }

  forward(out = new THREE.Vector3()) { return out.set(Math.sin(this.heading), 0, Math.cos(this.heading)); }
  get speed() { return Math.hypot(this.vel.x, this.vel.z); }
  // signed speed along the car's facing
  get forwardSpeed() { return this.vel.x * Math.sin(this.heading) + this.vel.z * Math.cos(this.heading); }

  update(dt, input) {
    if (this.spec.jet) this.jetFly(dt, input);
    else if (this.spec.fly) this.fly(dt, input);
    else if (this.spec.boat) this.sail(dt, input);
    else this.drive(dt, input);
    this.pose(dt);
  }

  drive(dt, input) {
    const s = this.spec;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    const rx = -fz, rz = fx;   // right vector
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vR = this.vel.x * rx + this.vel.z * rz;
    const dead = this.health <= 0;
    const hasFuel = this.fuel > 0 && !dead;

    // Steering: less lock at speed
    const maxSteer = s.tracks ? 1 : s.steer / (1 + Math.abs(vF) * 0.045);
    const target = (dead ? 0 : input.steer) * maxSteer;
    this.steer += (target - this.steer) * Math.min(1, dt * 10);

    if (this.onGround) {
      // Engine / brakes
      const throttle = hasFuel ? input.throttle : 0;
      if (throttle > 0) {
        vF += throttle * s.accel * (1 - clamp(vF / s.top, 0, 1)) * dt;
      } else if (throttle < 0) {
        if (vF > 0.5) vF += throttle * 34 * dt;                                  // braking
        else vF = Math.max(vF + throttle * Math.min(10, s.accel) * dt, -Math.min(12, s.top * 0.6)); // reverse
      }
      if (input.handbrake) vF -= Math.sign(vF) * Math.min(Math.abs(vF), 9 * dt);
      // rolling resistance + drag
      vF -= vF * (0.12 + Math.abs(vF) * 0.004) * dt;
      // lateral grip (handbrake lets the back slide)
      const grip = input.handbrake && !s.tracks ? 1.4 : s.grip;
      vR *= Math.exp(-grip * dt);
      // turn: tracks spin the hull on the spot; wheels need to be rolling
      if (s.tracks) { if (hasFuel) this.heading += this.steer * 1.1 * dt * (vF < -0.5 ? -1 : 1); }
      else this.heading += (vF * Math.tan(this.steer) / s.wheelbase) * dt * (input.handbrake ? 1.35 : 1);
      // engineOn is false while you're out of it: a parked vehicle burns nothing
      if (hasFuel && this.engineOn !== false) this.fuel = Math.max(0, this.fuel - (0.03 + Math.max(0, throttle) * 0.32) * s.burn * dt);
    }
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vel.x = nfx * vF + -nfz * vR;
    this.vel.z = nfz * vF + nfx * vR;

    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    // Rule: you can ford a river, but not the sea: water deeper than 1.6 m
    // stops a car dead (a boat is the way across)
    const deep = this.world.waterAt(this.pos.x, this.pos.z);
    if (deep !== null && deep - this.world.ground(this.pos.x, this.pos.z) > 1.6) {
      this.pos.x = px; this.pos.z = pz;
      this.vel.multiplyScalar(-0.2);
      this.tooDeep = 1;
    }
    this.collide(12, 0.8);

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
    this.wade(dt);

    // Body tilt from terrain under the wheels
    if (this.onGround) {
      const w = this.world, L = Math.min(1.5, s.wheelbase * 0.55);
      const hf = w.height(this.pos.x + nfx * L, this.pos.z + nfz * L);
      const hb = w.height(this.pos.x - nfx * L, this.pos.z - nfz * L);
      const hr = w.height(this.pos.x - nfz * 1, this.pos.z + nfx * 1);
      const hl = w.height(this.pos.x + nfz * 1, this.pos.z - nfx * 1);
      // local +x is the car's left side; positive z-roll raises it
      const tp = -Math.atan2(hf - hb, L * 2);
      let tr = Math.atan2(hl - hr, 2);
      // a motorbike leans into the turn (left turn = steer > 0 = left side down)
      if (s.lean) tr -= clamp(this.steer * clamp(Math.abs(vF) / 12, 0, 1) * 1.6, -0.6, 0.6);
      this.pitch += (tp - this.pitch) * Math.min(1, dt * 12);
      this.roll += (tr - this.roll) * Math.min(1, dt * 12);
    } else {
      this.pitch += (0.15 - this.pitch) * dt * 0.8; // nose dips in the air
    }
    this.wheelSpin += vF * dt / 0.42;
  }

  // Helicopters. Rules: lift only once the rotor is up to speed; it hovers
  // when you let go (the autopilot holds height); it won't climb above the
  // ceiling; no power (no pilot, no fuel, wrecked) and it drops like a stone.
  fly(dt, input) {
    const s = this.spec;
    const powered = this.health > 0 && this.fuel > 0 && this.engineOn !== false;
    this.rotorSpeed = clamp(this.rotorSpeed + (powered ? HELI.spinUp : -0.35) * dt, 0, 1);
    const ready = powered && this.rotorSpeed > 0.85;
    const agl = this.altitude;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vR = this.vel.x * -fz + this.vel.z * fx;
    const throttle = ready && agl > 0.3 ? input.throttle : 0;
    if (ready && agl > 0.3) {
      vF += throttle * HELI.accel * (1 - clamp(Math.abs(vF) / HELI.top, 0, 1)) * dt;
      this.heading += input.steer * HELI.yaw * dt;
    }
    // air drag, and sideways drift dies quickly (it's not a hovercraft)
    vF *= Math.exp(-(this.onGround ? 4 : 0.35) * dt);
    vR *= Math.exp(-(this.onGround ? 6 : 2.2) * dt);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vel.x = nfx * vF - nfz * vR;
    this.vel.z = nfz * vF + nfx * vR;
    // vertical
    if (ready) {
      let want = (input.lift || 0) * HELI.climb;
      if (agl > HELI.ceiling && want > 0) want = 0;
      // the autopilot flares before touchdown: the last few metres come down
      // slowly however hard you hold descend, so a powered landing never hurts
      if (want < 0) want = Math.max(want, -(1.5 + agl * 0.9));
      this.vy += (want - this.vy) * Math.min(1, dt * 3);
    } else {
      this.vy -= G * dt * (1 - this.rotorSpeed * 0.6);   // a winding-down rotor still holds a little
    }
    if (powered) this.fuel = Math.max(0, this.fuel - (0.05 + (agl > 0.3 ? 0.2 + Math.abs(throttle) * 0.15 : 0)) * s.burn * dt);

    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    this.pos.y += this.vy * dt;
    this.collide(6, 2.5);

    const g2 = this.floor();          // the ground, or the roof you're coming down on
    if (this.pos.y <= g2) {
      // landing: gentle is fine, heavy hurts, and a fall with no power is a crash
      const hit = -this.vy;
      if (hit > 16 && !powered) { this.crashed = true; this.health = 0; }
      else if (hit > 7) { this.damage((hit - 7) * 6); this.impact = Math.max(this.impact, hit * 0.5); }
      this.pos.y = g2; this.vy = 0;
      this.onGround = true;
    } else {
      // TRAP: "within 5 cm" only counts as landed when it isn't falling fast:
      // otherwise a crash can stop just above the ground and never be felt
      this.onGround = this.pos.y - g2 < 0.05 && this.vy > -1;
    }
    this.wade(dt);
    // tilt: the nose dips to fly forward, it banks into turns, sits level on its skids
    const air = !this.onGround;
    const tp = air ? throttle * 0.22 + clamp(vF / HELI.top, -1, 1) * 0.06 : 0;
    const tr = air ? -input.steer * clamp(Math.abs(vF) / 20, 0.2, 1) * 0.3 : 0;
    this.pitch += (tp - this.pitch) * Math.min(1, dt * 3);
    this.roll += (tr - this.roll) * Math.min(1, dt * 3);
    this.rotorAngle += this.rotorSpeed * 38 * dt;
  }

  // Fast jets. Rules: W/S set the throttle and it stays where you leave it;
  // A/D roll it, it turns while it's banked, and it levels itself when you
  // let go; Space pulls the nose up, Shift pushes it down - pull in a bank and
  // the turn tightens. Climbing costs speed and diving gains it. It needs
  // 70 m/s to leave the ground (pull up to go); slower than 60 in the air and
  // it stalls: the nose drops until it has speed again. It only lands gently:
  // sinking under 6 m/s, nearly level, under 110 m/s - anything else (or a
  // building at speed) is a crash. On the ground S with the throttle shut brakes.
  jetFly(dt, input) {
    if (this.autopilot) return;                       // main.js is flying it (autoland)
    const s = this.spec, J = JET;
    const powered = this.health > 0 && this.fuel > 0 && this.engineOn !== false;
    this.throttle = powered ? clamp(this.throttle + input.throttle * 0.5 * dt, 0, 1) : 0;
    let v = this.v;
    if (this.onGround) {
      const brake = input.throttle < 0 && this.throttle === 0 ? J.brake : 0.5;
      v += (this.throttle * J.thrust - J.drag * v * v - brake * Math.sign(v)) * dt;
      // the nose wheel steers, less and less as it speeds up
      if (v > 0.3) this.heading += input.steer * 0.5 * clamp(v / 6, 0, 1) * Math.min(1, 25 / v) * dt;
      this.bank += -this.bank * Math.min(1, dt * 4);
      this.gamma = 0;
      if (v > J.lift && input.lift > 0) { this.onGround = false; this.gamma = 0.06; this.pos.y += 0.3; }
    } else {
      v += (this.throttle * J.thrust - J.drag * v * v - 9.81 * Math.sin(this.gamma)) * dt;
      // roll (A banks left = the left side down = negative roll), level off when let go
      if (input.steer) this.bank = clamp(this.bank - input.steer * J.roll * dt, -1.4, 1.4);
      else this.bank -= Math.sign(this.bank) * Math.min(Math.abs(this.bank), J.level * dt);
      // the turn: a right bank (positive) turns right, and heading grows to the LEFT
      const stalled = v < J.stall;
      const pull = stalled ? 0 : (input.lift || 0) * J.pitch;
      this.heading -= ((9.81 / Math.max(v, 40)) * Math.tan(this.bank) + pull * Math.sin(this.bank)) * dt;
      this.gamma += pull * Math.cos(this.bank) * dt;
      if (stalled) this.gamma -= (J.stall - v) * 0.03 * dt + 0.3 * dt;
      this.gamma = clamp(this.gamma, -1.4, 1.4);
    }
    v = Math.max(0, v);
    if (powered) this.fuel = Math.max(0, this.fuel - (0.04 + this.throttle * 0.25) * s.burn * dt);
    const ch = Math.cos(this.gamma), fx = Math.sin(this.heading) * ch, fz = Math.cos(this.heading) * ch, fy = Math.sin(this.gamma);
    this.vel.set(fx * v, 0, fz * v);
    this.vy = fy * v;
    this.pos.x += fx * v * dt; this.pos.z += fz * v * dt; this.pos.y += fy * v * dt;
    if (this.pos.y > J.ceiling) { this.pos.y = J.ceiling; this.gamma = Math.min(this.gamma, 0); }
    this.collide(25, 4);
    if (this.impact > 25) { this.crashed = true; this.health = 0; v = 0; }
    else if (this.impact > 4) v = Math.hypot(this.vel.x, this.vel.z);
    const g = this.floor();
    if (this.pos.y <= g) {
      const sink = -this.vy;
      const gentle = sink < J.touch && Math.abs(this.bank) < 0.3 && v < 110;
      if (!this.onGround && !gentle) { this.crashed = true; this.health = 0; v = 0; }
      this.pos.y = g; this.gamma = 0; this.vy = 0; this.onGround = true;
    } else if (this.onGround) {
      if (this.pos.y - g > 1.5) this.onGround = false;     // off the end of something: flying (or falling)
      else this.pos.y = g;
    }
    this.v = v;
    this.wade(dt);
    // the model: pitch is nose-DOWN positive; slow, it flies a little nose-up
    const aoa = this.onGround ? 0 : clamp(4 / Math.max(v, 30), 0, 0.12);
    this.pitch = -(this.gamma + aoa);
    this.roll = this.bank;
  }

  // Speedboats. Rules: water only - wherever the river is too shallow (the
  // bank, a sandbar, the land) you run aground: you stop dead, and it hurts
  // if you were going fast. A rudder needs water flowing past it, so the
  // boat only turns when it's moving, and it slides through a corner. The
  // bow lifts as it speeds up; it bobs on the water when it's still.
  sail(dt, input) {
    const s = this.spec;
    const alive = this.health > 0, hasFuel = this.fuel > 0 && alive && this.engineOn !== false;
    const fx = Math.sin(this.heading), fz = Math.cos(this.heading);
    let vF = this.vel.x * fx + this.vel.z * fz;
    let vR = this.vel.x * -fz + this.vel.z * fx;
    const throttle = hasFuel ? input.throttle : 0;
    if (throttle > 0) vF += throttle * s.accel * (1 - clamp(vF / s.top, 0, 1)) * dt;
    else if (throttle < 0) vF = Math.max(vF + throttle * (vF > 0.5 ? 18 : 6) * dt, -6);   // reverse is slow
    vF -= vF * (0.25 + Math.abs(vF) * 0.01) * dt;                                       // water drag
    vR *= Math.exp(-s.grip * dt);
    this.steer += ((alive ? input.steer : 0) * s.steer - this.steer) * Math.min(1, dt * 6);
    this.heading += this.steer * clamp(Math.abs(vF) / 8, 0, 1) * 1.6 * dt * Math.sign(vF || 1);
    if (hasFuel) this.fuel = Math.max(0, this.fuel - (0.03 + Math.max(0, throttle) * 0.3) * s.burn * dt);
    const nfx = Math.sin(this.heading), nfz = Math.cos(this.heading);
    this.vel.x = nfx * vF - nfz * vR;
    this.vel.z = nfz * vF + nfx * vR;
    const ox = this.pos.x, oz = this.pos.z;
    this.pos.x += this.vel.x * dt;
    this.pos.z += this.vel.z * dt;
    // aground? (no water here, or too shallow for the hull)
    const w = this.world.waterAt(this.pos.x, this.pos.z);
    if (w === null || this.world.height(this.pos.x, this.pos.z) > w - 0.5) {
      const hit = this.speed;
      this.pos.x = ox; this.pos.z = oz;
      this.vel.multiplyScalar(-0.15);
      if (hit > 10) { this.damage((hit - 10) * 1.5); this.impact = Math.max(this.impact, hit * 0.4); }
    }
    this.collide(8, 1.2);                       // jetties, bridge piers, other boats
    const water = this.world.waterAt(this.pos.x, this.pos.z);
    if (water !== null) this.pos.y = water + 0.05;
    this.vy = 0; this.onGround = true; this.inWater = false;
    // the bow lifts with speed and settles back, the hull leans into turns, and it bobs
    this.bob = (this.bob || 0) + dt;
    const tp = -clamp(vF / s.top, 0, 1) * 0.12 + Math.sin(this.bob * 2.1) * 0.015;
    const tr = -this.steer * clamp(Math.abs(vF) / 15, 0, 1) * 0.18 + Math.sin(this.bob * 1.7) * 0.02;
    this.pitch += (tp - this.pitch) * Math.min(1, dt * 4);
    this.roll += (tr - this.roll) * Math.min(1, dt * 4);
  }

  // Buildings, trees, parked vehicles. Above a box's top you fly over it.
  // `hard` = impact speed before it hurts; `k` = damage per m/s over that.
  collide(hard, k) {
    const R = this.spec.radius;
    this.impact = 0;
    const cols = this.chunks.collidersNear(this.pos.x, this.pos.z, R + 1, this._cols || (this._cols = []));
    for (const c of cols) {
      // TRAP: sitting exactly on a roof (helicopters land on them) counts as
      // above it - with a plain `> c.top` it gets pushed off the edge
      if (this.pos.y > c.top - 0.05) continue;      // flew over it (or landed on its roof)
      if (c.bottom !== undefined && this.pos.y + 1.5 < c.bottom) continue;  // underneath it (bridge railings)
      const qx = clamp(this.pos.x, c.x0, c.x1), qz = clamp(this.pos.z, c.z0, c.z1);
      const dx = this.pos.x - qx, dz = this.pos.z - qz;
      const dist = Math.hypot(dx, dz);
      if (dist >= R) continue;
      let nx, nz;
      if (dist < 1e-4) {
        // centre is inside the box: leave through the nearest side
        const l = this.pos.x - c.x0, r = c.x1 - this.pos.x, t = this.pos.z - c.z0, bm = c.z1 - this.pos.z;
        const m = Math.min(l, r, t, bm);
        if (m === l) { nx = -1; nz = 0; this.pos.x = c.x0 - R; }
        else if (m === r) { nx = 1; nz = 0; this.pos.x = c.x1 + R; }
        else if (m === t) { nx = 0; nz = -1; this.pos.z = c.z0 - R; }
        else { nx = 0; nz = 1; this.pos.z = c.z1 + R; }
      } else {
        nx = dx / dist; nz = dz / dist;
        this.pos.x += nx * (R - dist);
        this.pos.z += nz * (R - dist);
      }
      const vn = this.vel.x * nx + this.vel.z * nz;
      if (vn < 0) {
        this.vel.x -= nx * vn * 1.35;
        this.vel.z -= nz * vn * 1.35;
        this.vel.x *= 0.7; this.vel.z *= 0.7;
        this.impact = Math.max(this.impact, -vn);
        if (-vn > hard) this.damage((-vn - hard) * k);
      }
    }
  }

  // Rivers: wading through water drags it almost to a stop
  wade(dt) {
    const water = this.world.waterAt(this.pos.x, this.pos.z);
    this.inWater = water !== null && this.pos.y < water - 0.2;
    if (this.inWater) {
      const k = Math.exp(-2.2 * dt);
      this.vel.x *= k; this.vel.z *= k;
      if (!this.splashed) { this.splashed = true; this.impact = Math.max(this.impact, 10); }
    } else {
      this.splashed = false;
    }
  }

  // Visuals
  pose(dt) {
    this.root.position.copy(this.pos);
    this.root.rotation.set(0, this.heading, 0);
    this.body.rotation.set(this.pitch, 0, this.roll);
    for (const wh of this.wheels) {
      wh.spin.rotation.x = this.wheelSpin * 0.42 / wh.r;
      wh.pivot.rotation.y = wh.front ? this.steer : 0;
    }
    if (this.turret) this.turret.rotation.y = this.turretYaw;
    if (this.flame) {
      this.flame.visible = this.throttle > 0.05 && this.health > 0;
      this.flame.scale.set(1, 1, 0.5 + this.throttle * 3.5 * (0.85 + Math.random() * 0.3));
    }
    if (this.rotor) {
      this.rotor.rotation.y = this.rotorAngle;
      this.tail.rotation.x = this.rotorAngle * 2.3;
      this.disc.visible = this.rotorSpeed > 0.5;
    }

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

  // In-car camera: hide the outside of the car, show the interior.
  // Only the car has an interior; everything else stays as it is.
  setCockpit(on) {
    this.cockpitOn = on;
    const inside = on && !!this.spec.cockpit;
    this.cockpit.visible = inside;
    this.exterior.visible = !inside;
    if (this.turret) this.turret.visible = !inside;
  }
}

// where the rider sits on each open vehicle
function riderFor(w, type) {
  if (type === 'bike') riderModel(w, 0.9, -0.3, 1.06, 0.42, true);
  else if (type === 'boat') riderModel(w, 1.25, -0.8, 1.35, 0.25, false);
  else riderModel(w, 0.75, -0.7, 1.1, 0.35, false);
}

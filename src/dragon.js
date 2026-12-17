// The dragon. Rule: the sky belongs to it. Stay in the air too long - a
// minute in a helicopter or under a parachute - and it comes for you.
//
//  - It arrives from behind and above, and it's faster than any helicopter
//    (55 m/s against 46): you can't outrun it, only fight or land.
//  - It makes passes: it flies at you, overshoots, and swings round again,
//    breathing fire whenever it's lined up within ~38 m (a 1.4 s burst, then
//    3 s to draw breath).
//  - Land (or reach the ground) and it loses interest after 8 s and leaves.
//  - Shoot it down for £500: vehicle guns lock on to it first, shots and
//    grenades on foot hit it, a tank shell that gets near goes off.
//  - When it dies it tumbles out of the sky and explodes where it lands.
//  - Or it's friendly (a setting: the start screen, or X in the game): it
//    still comes when you've been up a minute, but to keep you company - it
//    circles round you (DRAGON.escort), breathes fire into the sky now and
//    then for the show, never at you, and it's no target: your guns don't
//    lock on to it and your shots go through. It leaves when you land.
//
// Drawn as lines into the FX buffer (no draw calls of its own): a 16-joint
// spine that follows the head like a rope, so the neck and tail snake through
// every turn; flapping wings with bones and a scalloped trailing edge; a jaw
// that opens to breathe; spines down the back.
import * as THREE from 'three';
import { rgb } from './geo.js';

export const DRAGON = {
  after: 60,       // seconds in the air before it comes
  speed: 55,       // m/s (a helicopter tops out at 46)
  turn: 1.4,       // how hard it can turn
  health: 100,
  reach: 38,       // fire reaches this far...
  cone: 0.42,      // ...within this angle of its nose (radians)
  burn: 22,        // damage per second of fire to a vehicle (before armour)
  burnFoot: 45,    // ...and to you on foot
  bounty: 500,
  bored: 8,        // seconds on the ground before it gives up
  clearance: 6,    // it never flies lower than this above roofs and ground
  escort: { r: 45, up: 12, turn: 0.55, show: 7 },   // friendly: circles you this far out, this far up, this fast (rad/s); fire for show every ~7 s
};

const RED = rgb(0xff2a2a), DARK = rgb(0xc0301a), WING = rgb(0xff8a00), WINGDIM = rgb(0x8a3c08),
  EYE = rgb(0xffe23c), HORN = rgb(0xf0e0c0), WHITE = [1, 1, 1];
const N = 16, SEG = 1.5;
// body thickness along the spine: head, neck, chest, belly, tail to a point
const RAD = [0.75, 0.6, 0.7, 1.0, 1.35, 1.5, 1.45, 1.3, 1.1, 0.9, 0.7, 0.55, 0.42, 0.3, 0.2, 0.1];

const _v = new THREE.Vector3(), _w = new THREE.Vector3(), _t = new THREE.Vector3();
function randDir() { const z = Math.random() * 2 - 1, a = Math.random() * Math.PI * 2, r = Math.sqrt(1 - z * z); return [r * Math.cos(a), z, r * Math.sin(a)]; }

export class Dragon {
  constructor(world, chunks) {
    this.world = world; this.chunks = chunks;
    this.after = DRAGON.after;
    this.pos = new THREE.Vector3();
    this.dir = new THREE.Vector3(0, 0, 1);
    this.joints = Array.from({ length: N }, () => new THREE.Vector3());
    this.fire = [];
    this.events = [];
    this.reset();
  }

  reset() {
    this.state = 'away';   // away, chase, leaving, dying
    this.airT = 0; this.boredT = 0; this.passT = 0;
    this.breath = 0; this.cool = 1.5; this.flash = 0; this.t = 0; this.stateT = 0;
    this.health = DRAGON.health;
    this.fire.length = 0;
    this.vy = 0; this.spin = 0;
  }

  get active() { return this.state !== 'away'; }
  get alive() { return this.state === 'chase' || this.state === 'leaving'; }
  // for the aiming code, which treats targets like zombies (chest at y + 1.2)
  get x() { return this.pos.x; }
  get y() { return this.pos.y - 1.2; }
  get z() { return this.pos.z; }

  // the floor it won't fly below: the ground, or the tallest roof under it
  floorAt(x, z) { return Math.max(this.world.height(x, z), this.chunks.floorAt(x, z, 1e9)) + DRAGON.clearance; }

  // `who` is you or your vehicle; `aloft` says whether you're in the air.
  // Returns how many seconds of fire landed on `who` this frame.
  update(dt, who, aloft) {
    this.t += dt;
    this.flash = Math.max(0, this.flash - dt);
    this.updateFire(dt);
    if (this.state === 'away') {
      this.airT = aloft ? this.airT + dt : Math.max(0, this.airT - dt * 3);
      if (this.airT > this.after) this.arrive(who);
      return 0;
    }
    this.stateT += dt;
    let burned = 0;
    if (this.state === 'dying') {
      // tumbling out of the sky, still burning
      this.vy -= 20 * dt;
      this.pos.addScaledVector(this.dir, 25 * dt);
      this.pos.y += this.vy * dt;
      this.spin += dt * 4;
      if (Math.random() < dt * 30) this.flame(this.joints[(Math.random() * 8) | 0], 0.5);
      const g = this.floorAt(this.pos.x, this.pos.z) - DRAGON.clearance;
      if (this.pos.y <= g + 1) {
        this.events.push({ type: 'crash', x: this.pos.x, y: g + 1, z: this.pos.z });
        this.reset();
        return 0;
      }
    } else {
      const tx = who.pos.x, ty = who.pos.y + 3, tz = who.pos.z;
      _v.set(tx - this.pos.x, ty - this.pos.y, tz - this.pos.z);
      const dist = _v.length();
      _v.divideScalar(dist || 1);
      let speed = DRAGON.speed;
      if (this.state === 'leaving') {
        // up and away
        _w.set(this.dir.x, 0, this.dir.z).normalize().setY(0.6).normalize();
        if (this.stateT > 12) { this.reset(); return 0; }
      } else if (this.friendly) {
        // keeping you company: round and round you, a little above
        const a = this.t * DRAGON.escort.turn;
        _w.set(tx + Math.cos(a) * DRAGON.escort.r - this.pos.x, ty + DRAGON.escort.up - this.pos.y, tz + Math.sin(a) * DRAGON.escort.r - this.pos.z);
        const d = _w.length();
        _w.divideScalar(d || 1);
        speed = Math.min(DRAGON.speed * 1.3, 18 + d * 0.9);
        this.boredT = aloft ? 0 : this.boredT + dt;
        if (this.boredT > DRAGON.bored) { this.state = 'leaving'; this.stateT = 0; this.events.push({ type: 'leave' }); }
        // fire for the show, straight ahead, never at you
        this.cool -= dt;
        if (this.cool <= 0 && dist > 25 && this.dir.dot(_v) < 0.5) { this.breath = 1.2; this.cool = DRAGON.escort.show + Math.random() * 3; }
      } else {
        // a pass: close in, overshoot, swing round (it can't hover)
        if (dist < 16) this.passT = 1.6;
        if (this.passT > 0) { this.passT -= dt; _w.copy(this.dir); }
        else _w.copy(_v);
        if (dist > 160) speed *= 1.4;           // catching up from a long way off
        this.boredT = aloft ? 0 : this.boredT + dt;
        if (this.boredT > DRAGON.bored) { this.state = 'leaving'; this.stateT = 0; this.events.push({ type: 'leave' }); }
        // fire: lined up and close enough, a burst, then a breath
        const cosA = this.dir.dot(_v);
        this.cool -= dt;
        if (dist < DRAGON.reach && cosA > Math.cos(DRAGON.cone) && this.cool <= 0) { this.breath = 1.4; this.cool = 3.2; }
        if (this.breath > 0 && dist < DRAGON.reach && cosA > Math.cos(DRAGON.cone * 1.3)) burned = dt;
      }
      this.dir.lerp(_w, Math.min(1, DRAGON.turn * dt * 2)).normalize();
      this.pos.addScaledVector(this.dir, speed * dt);
      // never through the ground or a tower: pull up over them
      const floor = this.floorAt(this.pos.x, this.pos.z);
      if (this.pos.y < floor) { this.pos.y = floor; if (this.dir.y < 0.25) { this.dir.y = 0.25; this.dir.normalize(); } }
      this.breath = Math.max(0, this.breath - dt);
      if (this.breath > 0) for (let k = 0; k < 3; k++) this.flame(this.mouth(_t), 1);
    }
    this.follow();
    return burned;
  }

  arrive(who) {
    // from behind you and high up, so you see it coming in the mirror... or don't
    const h = who.heading || 0;
    this.pos.set(who.pos.x - Math.sin(h) * 260, who.pos.y + 60, who.pos.z - Math.cos(h) * 260);
    this.dir.set(who.pos.x - this.pos.x, who.pos.y - this.pos.y, who.pos.z - this.pos.z).normalize();
    for (let i = 0; i < N; i++) this.joints[i].copy(this.pos).addScaledVector(this.dir, -i * SEG);
    this.state = 'chase'; this.stateT = 0;
    this.health = DRAGON.health;
    this.boredT = 0; this.cool = 1.5;
    this.events.push({ type: 'arrive' });
  }

  // the spine follows the head like a rope
  follow() {
    this.joints[0].copy(this.pos);
    for (let i = 1; i < N; i++) {
      const a = this.joints[i - 1], b = this.joints[i];
      _w.subVectors(b, a);
      const L = _w.length() || 1;
      b.copy(a).addScaledVector(_w, SEG / L);
    }
  }

  mouth(out) { return out.copy(this.pos).addScaledVector(this.dir, 2.3); }

  flame(from, k) {
    if (this.fire.length > 120) return;
    const s = 7 * k;
    this.fire.push({
      p: from.clone(),
      v: new THREE.Vector3(this.dir.x * 38 * k + (Math.random() - 0.5) * s, this.dir.y * 38 * k + (Math.random() - 0.5) * s, this.dir.z * 38 * k + (Math.random() - 0.5) * s),
      life: 0.8, max: 0.8,
      // each flame is a star of three lines at its own random angles, so a
      // stream of them reads as fire, not as a grid
      a: randDir(), b: randDir(), c: randDir(), seed: Math.random() * 10,
    });
  }

  updateFire(dt) {
    for (let i = this.fire.length - 1; i >= 0; i--) {
      const f = this.fire[i];
      f.life -= dt;
      if (f.life <= 0) { this.fire.splice(i, 1); continue; }
      f.p.addScaledVector(f.v, dt);
      f.v.multiplyScalar(Math.exp(-1.6 * dt));
      f.v.y += 4 * dt;                 // heat rises
    }
  }

  // ---- being shot
  hit(dmg) {
    if (!this.alive || this.friendly) return false;   // grenades, shells: a friend is never hurt
    this.health -= dmg;
    this.flash = 0.1;
    if (this.health <= 0) {
      this.state = 'dying'; this.stateT = 0; this.vy = 0;
      this.events.push({ type: 'killed' });
    }
    return true;
  }

  // can your guns hurt it? (not if it's your friend)
  get target() { return this.alive && !this.friendly; }

  // distance along a ray (o + d t) to the body, or null
  rayHit(o, d, range) {
    if (this.friendly) return null;           // your shots go straight through a friend
    if (!this.alive) return null;
    let best = null;
    for (let i = 0; i < N; i += 1) {
      const j = this.joints[i], r = RAD[i] + 0.6;
      _w.subVectors(j, o);
      const t = _w.dot(d);
      if (t < 0 || t > range) continue;
      if (_w.lengthSq() - t * t < r * r && (best === null || t < best)) best = t;
    }
    return best;
  }

  near(x, y, z, r) {
    if (!this.alive) return false;
    for (let i = 0; i < 10; i++) { const j = this.joints[i]; if ((j.x - x) ** 2 + (j.y - y) ** 2 + (j.z - z) ** 2 < r * r) return true; }
    return false;
  }

  blast(x, y, z, R) {
    if (!this.alive) return;
    let d = Infinity;
    for (let i = 0; i < 10; i++) d = Math.min(d, this.joints[i].distanceTo(_t.set(x, y, z)));
    if (d < R + 2) this.hit(60 * (1 - d / (R + 2)) + 10);
  }

  // ---- drawing (into the FX line buffer)
  draw(fx) {
    // fire: white-hot at the mouth, through yellow and orange to a dull red,
    // each flame growing and flickering as it goes
    for (const f of this.fire) {
      const a = 1 - f.life / f.max, s = (0.35 + a * 2.6) * (0.75 + 0.25 * Math.sin(this.t * 30 + f.seed));
      const c = a < 0.15 ? [1, 1, 0.75] : a < 0.45 ? [1, 0.85 - (a - 0.15) * 1.3, 0.2] : [1.1 - a, 0.45 * (1 - a), 0.05];
      const p = f.p;
      for (const d of [f.a, f.b, f.c]) fx.seg(p.x - d[0] * s, p.y - d[1] * s, p.z - d[2] * s, p.x + d[0] * s, p.y + d[1] * s, p.z + d[2] * s, c);
    }
    if (!this.active) return;
    const lit = this.flash > 0, dying = this.state === 'dying';
    const col = (c) => (lit ? WHITE : dying ? [c[0] * 0.6, c[1] * 0.5, c[2] * 0.5] : c);
    const seg = (a, b, c) => fx.seg(a[0], a[1], a[2], b[0], b[1], b[2], col(c));
    const J = this.joints;
    // a frame (forward, side, up) at each joint, from the spine itself
    const frames = [];
    for (let i = 0; i < N; i++) {
      const f = i === 0 ? this.dir.clone() : new THREE.Vector3().subVectors(J[i - 1], J[i]).normalize();
      let s = new THREE.Vector3().crossVectors(f, new THREE.Vector3(0, 1, 0));
      if (s.lengthSq() < 1e-4) s.set(1, 0, 0);
      s.normalize();
      if (dying) s.applyAxisAngle(f, this.spin);       // rolling as it falls
      const u = new THREE.Vector3().crossVectors(s, f).normalize();
      frames.push({ f, s, u });
    }
    const P = (i, a, b, c) => {    // point at joint i: a along side, b along up, c along forward
      const { f, s, u } = frames[i], j = J[i];
      return [j.x + s.x * a + u.x * b + f.x * c, j.y + s.y * a + u.y * b + f.y * c, j.z + s.z * a + u.z * b + f.z * c];
    };
    // body: 6-sided rings joined by three lines, a little flattened
    let prev = null;
    for (let i = 1; i < N; i++) {
      const r = RAD[i];
      const ring = Array.from({ length: 6 }, (_, k) => { const a = (k / 6) * Math.PI * 2 + Math.PI / 6; return P(i, Math.cos(a) * r, Math.sin(a) * r * 0.8, 0); });
      for (let k = 0; k < 6; k++) seg(ring[k], ring[(k + 1) % 6], RED);
      if (prev) for (let k = 0; k < 6; k += 2) seg(prev[k], ring[k], DARK);
      // a spine on the back
      if (i >= 2 && i < N - 2) {
        const tip = P(i, 0, r * 0.8 + 0.25 + r * 0.45, -0.3);
        seg(P(i, 0, r * 0.8, 0.3), tip, HORN); seg(tip, P(i, 0, r * 0.8, -0.6), HORN);
      }
      prev = ring;
    }
    // the tail ends in an arrowhead
    seg(P(N - 1, 0, 0, 0), P(N - 1, 0.6, 0, -0.8), RED); seg(P(N - 1, 0, 0, 0), P(N - 1, -0.6, 0, -0.8), RED);
    seg(P(N - 1, 0.6, 0, -0.8), P(N - 1, 0, 0, -1.6), RED); seg(P(N - 1, -0.6, 0, -0.8), P(N - 1, 0, 0, -1.6), RED);
    // head: upper jaw, a lower jaw that drops open to breathe, eyes, horns
    const jaw = this.breath > 0 ? 0.55 : 0.08 + Math.sin(this.t * 2) * 0.03;
    const ub = [P(0, 0.55, 0.45, -0.2), P(0, -0.55, 0.45, -0.2)], uf = [P(0, 0.25, 0.2, 2.3), P(0, -0.25, 0.2, 2.3)];
    const lb = [P(0, 0.5, -0.25, -0.2), P(0, -0.5, -0.25, -0.2)];
    const drop = (x) => P(0, x, -0.25 - Math.sin(jaw) * 2.1, Math.cos(jaw) * 2.1);
    seg(ub[0], uf[0], RED); seg(ub[1], uf[1], RED); seg(uf[0], uf[1], RED); seg(ub[0], ub[1], RED);
    seg(P(0, 0, 0.6, -0.2), P(0, 0, 0.3, 2.2), RED);                                  // snout ridge
    seg(lb[0], drop(0.22), RED); seg(lb[1], drop(-0.22), RED); seg(drop(0.22), drop(-0.22), RED);
    for (let k = 0; k < 4; k++) {                                                      // teeth
      const c = 0.2 + k * 0.5;
      for (const x of [0.3, -0.3]) seg(P(0, x, 0.15, c), P(0, x, -0.05, c + 0.25), HORN);
    }
    for (const x of [0.42, -0.42]) {
      seg(P(0, x - 0.12, 0.5, 0.35), P(0, x + 0.12, 0.5, 0.35), EYE);                // eyes
      seg(P(0, x, 0.45, 0.25), P(0, x, 0.55, 0.45), EYE);
      seg(P(0, x * 0.8, 0.5, -0.2), P(0, x * 1.7, 1.5, -1.7), HORN);                 // horns
    }
    if (this.breath > 0) seg(P(0, 0, 0, 0.6), P(0, 0, -0.3, 2.4), [1, 0.9, 0.4]);    // the glow in its throat
    // wings from the shoulders (joint 4), flapping
    const flap = dying ? 1.1 : Math.sin(this.t * (this.breath > 0 ? 2.2 : 3.4)) * 0.7 + 0.1;
    for (const sd of [1, -1]) {
      const out = (d, up, fwd) => { const a = flap; return P(4, sd * (RAD[4] + d * Math.cos(a)), d * Math.sin(a) + up, fwd); };
      const root = P(4, sd * RAD[4], 0.3, 0.4), elbow = out(5, 0, 1.2), tip = out(11, 0.5, -0.8);
      const f1 = out(9, 0.2, -3.2), f2 = out(6.5, 0, -4.8), back = P(7, sd * RAD[7], 0.2, 0);
      seg(root, elbow, RED); seg(elbow, tip, RED);                                     // the arm and the long finger
      seg(P(4, sd * RAD[4], 0.5, 0.4), elbow, RED);
      seg(elbow, f1, DARK); seg(elbow, f2, DARK); seg(elbow, back, DARK);              // finger bones
      // trailing edge: scalloped between the fingers
      const scallop = (a, b) => {
        const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
        const s = [m[0] + (elbow[0] - m[0]) * 0.22, m[1] + (elbow[1] - m[1]) * 0.22, m[2] + (elbow[2] - m[2]) * 0.22];
        seg(a, s, WING); seg(s, b, WING);
      };
      scallop(tip, f1); scallop(f1, f2); scallop(f2, back);
      // membrane lines, for a bit of body
      for (const k of [0.35, 0.7]) {
        const a = [elbow[0] + (tip[0] - elbow[0]) * k, elbow[1] + (tip[1] - elbow[1]) * k, elbow[2] + (tip[2] - elbow[2]) * k];
        const b = [root[0] + (back[0] - root[0]) * k, root[1] + (back[1] - root[1]) * k, root[2] + (back[2] - root[2]) * k];
        seg(a, b, WINGDIM);
      }
    }
    // legs tucked under the belly, claws out
    for (const sd of [1, -1]) {
      const hip = P(9, sd * 0.7, -0.5, 0), knee = P(9, sd * 0.9, -1.3, 0.5), foot = P(9, sd * 0.8, -1.6, -0.6);
      seg(hip, knee, RED); seg(knee, foot, RED);
      for (const c of [-0.25, 0, 0.25]) seg(foot, P(9, sd * 0.8 + c, -1.9, -0.9), HORN);
    }
  }
}

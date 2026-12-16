// Playing golf (the courses themselves are golf.js). Walk onto any tee and
// press E; the hole is yours.
//
// The swing (Ed's design): press and HOLD to swing back - the power builds -
// and let go; the club comes down, and you click once more to hit. Click as
// the marker crosses the sweet spot and it flies straight; early and it hooks
// (curves left), late and it slices (right).
//
// Rules, and how forgiving it is (people shouldn't get angry):
//  - the right club is picked for every shot (the shortest that reaches the
//    pin; the putter on the green, the sand wedge in a bunker near the
//    green); the wheel or [ ] changes it, 1-8 picks one
//  - you aim at the pin to start with; A/D (or the mouse) turns you, and the
//    ball's flight is drawn ahead of you, with where it'll land - on a putt,
//    the whole roll, slopes and all
//  - the sweet spot is wide (10% of the meter either side), and the worst
//    hook or slice only bends a drive about 15 m; holding at the top costs
//    nothing (no overswing); forget to click and it's a gentle slice
//  - wind is a breeze (under 9 mph); the rough costs 15% of a shot, a
//    bunker 25% (none with the sand wedge)
//  - the cup is 40 cm across (a real one is 11), and anything that stops
//    within half a metre of it on the green is a gimme (a tap-in: anything
//    longer you putt yourself - 1.2 m took the putt away, Ed 16 Dec)
//  - water: dropped on the far bank (the side nearer the pin - kinder than
//    the real rule), one stroke added; out of bounds: dropped back in, one stroke
//  - par + 5 and the ball's picked up: no shame in it
//  - prizes, never fines: par £50, birdie £150, eagle £500, hole in one £1,000
import * as THREE from 'three';
import { courseOf, surfaceAt } from './golfcourse.js';
import { rgb } from './geo.js';

export const CLUBS = [
  { name: 'Driver', dist: 230, loft: 0.2 },
  { name: '3 wood', dist: 205, loft: 0.26 },
  { name: '5 iron', dist: 170, loft: 0.36 },
  { name: '7 iron', dist: 145, loft: 0.46 },
  { name: '9 iron', dist: 115, loft: 0.6 },
  { name: 'Wedge', dist: 85, loft: 0.78 },
  { name: 'Sand wedge', dist: 60, loft: 0.95 },
  { name: 'Putter', dist: 30, loft: 0, putter: true },
];
export const SWING = { back: 1.1, down: 1.5, sweet: 0.1, worst: 0.18, curve: 2.6, gimme: 0.5, cup: 0.2, cupSpeed: 3.2, over: 5 };
// how each lie plays: power kept, bounce, speed kept on the first landing and
// after, and how fast a rolling ball slows (m/s/s)
const LIE = {
  tee: { label: 'Tee', power: 1, bounce: 0.3, first: 0.15, keep: 0.7, roll: 3 },
  fairway: { label: 'Fairway', power: 1, bounce: 0.3, first: 0.15, keep: 0.7, roll: 3 },
  rough: { label: 'Rough', power: 0.85, bounce: 0.15, first: 0.1, keep: 0.45, roll: 7 },
  green: { label: 'Green', power: 1, bounce: 0.2, first: 0.15, keep: 0.8, roll: 1.1 },
  bunker: { label: 'Bunker', power: 0.75, bounce: 0, first: 0, keep: 0, roll: 99 },
};
const G = 9.81;
const C = { ball: rgb(0xffffff), arc: rgb(0xffe23c), land: rgb(0x3cff7a), trail: rgb(0xb0b0c8), putt: rgb(0x9af4ff) };
const PRIZES = [[-9, 1000, 'HOLE IN ONE!!! +£1,000 - drinks are on you'], [-3, 1000, 'ALBATROSS! +£1,000'], [-2, 500, 'EAGLE! +£500'], [-1, 150, 'Birdie! +£150'],
  [0, 50, 'Par. Lovely. +£50'], [1, 20, 'Bogey - not bad at all. +£20'], [99, 0, 'Holed! Every round has one of those']];
const yd = (m) => `${Math.round(m)} m`;

export class Golf {
  constructor(world) {
    this.world = world;
    this.on = null;                       // the hole you're playing
    this.cards = new Map();               // course name -> { hole number: strokes }
    this.onPrize = null;                  // main.js pays you
    this.onSay = null;                    // main.js puts the big news in the middle of the screen
    this.el = document.getElementById('golf');
    this.ui = Object.fromEntries(['g-hole', 'g-stroke', 'g-dist', 'g-lie', 'g-club', 'g-wind', 'g-fill', 'g-mark', 'g-zone', 'g-say'].map((id) => [id, document.getElementById(id)]));
  }

  W(s, [u, v]) { return this.world.siteToWorld(s, u, v); }
  ground(x, z) { return this.world.height(x, z) + 0.03; }

  // the tee you're standing on, if any
  teeAt(x, z) {
    const s = this.world.siteAt(x, z);
    if (!s || s.type !== 'golf') return null;
    const c = courseOf(this.world, s);
    for (const h of c.holes) { const [tx, tz] = this.W(s, h.tee); if (Math.hypot(tx - x, tz - z) < 5.5) return { s, c, h }; }
    return null;
  }

  start({ s, c, h }) {
    const [x, z] = this.W(s, [h.tee[0] + h.dir * 1.5, h.tee[1]]), [px, pz] = this.W(s, h.pin);
    this.on = {
      s, c, h, pin: [px, pz], strokes: 0, lie: 'tee', phase: 'address', power: 0, marker: 0, swing: 0, t: 0,
      ball: new THREE.Vector3(x, this.ground(x, z), z), vel: new THREE.Vector3(), air: false, trail: [], from: null,
      wind: [Math.sin(h.wind.a) * h.wind.s, Math.cos(h.wind.a) * h.wind.s], say: '', sayT: 0, predKey: '', pred: null,
    };
    this.address(true);
    this.el.classList.remove('hidden');
    this.message(`Hole ${h.n} · par ${h.par} · ${yd(h.len)}. Hold to swing back, let go, click in the green`);
  }
  quit() { this.on = null; this.el.classList.add('hidden'); }
  message(text) { if (this.on) { this.on.say = text; this.on.sayT = 4; } }

  distToPin() { const o = this.on; return Math.hypot(o.pin[0] - o.ball.x, o.pin[1] - o.ball.z); }
  // ready for the next shot: the lie, the club, aimed at the pin
  address(first = false) {
    const o = this.on;
    o.lie = first ? 'tee' : surfaceAt(o.c, o.ball.x, o.ball.z).kind;
    if (!LIE[o.lie]) o.lie = 'rough';
    o.aim = Math.atan2(o.pin[0] - o.ball.x, o.pin[1] - o.ball.z);
    o.club = this.bestClub();
    o.phase = 'address'; o.power = 0; o.marker = 0; o.swing = 0; o.predKey = '';
    o.trail.length = 0;
  }
  // the shortest club that gets there (the putter on the green, the sand wedge from a greenside bunker)
  bestClub() {
    const o = this.on, d = this.distToPin() / LIE[o.lie].power;
    if (o.lie === 'green') return CLUBS.length - 1;
    if (o.lie === 'bunker' && d < 70) return 6;
    for (let i = CLUBS.length - 2; i >= 0; i--) if (CLUBS[i].dist >= d) return i;
    return 0;
  }
  clubStep(k) { if (this.on && this.on.phase === 'address') { this.on.club = Math.max(0, Math.min(CLUBS.length - 1, this.on.club + k)); this.on.predKey = ''; } }
  clubPick(i) { if (this.on && this.on.phase === 'address' && CLUBS[i]) { this.on.club = i; this.on.predKey = ''; } }
  aimBy(da) { if (this.on && this.on.phase !== 'flight') this.on.aim += da; }

  // the mouse button (or Space) went down / up
  press() {
    const o = this.on;
    if (!o) return;
    if (o.phase === 'address') { o.phase = 'back'; o.power = 0; }
    else if (o.phase === 'down') this.hit(o.marker);
  }
  release() {
    const o = this.on;
    if (o && o.phase === 'back') { o.phase = 'down'; o.marker = Math.max(0.06, o.power); o.shot = o.marker; }
  }

  // The launch, from the club, the power and how well you timed it
  launch(club, power, curve) {
    const o = this.on, c = CLUBS[club], dir = [Math.sin(o.aim), Math.cos(o.aim)];
    if (c.putter) {
      // a putt rolls: the speed that would carry it `30 m x power` on a flat green
      const v = Math.sqrt(2 * LIE.green.roll * c.dist * power);
      const a = o.aim + curve * 0.03;
      return { v: [Math.sin(a) * v, 0, Math.cos(a) * v], air: false, curve: 0 };
    }
    // carry 85% of the club's distance (the rest is the roll): v from the range formula
    const carry = c.dist * power * 0.85, v = Math.sqrt((carry * G) / Math.sin(2 * c.loft));
    return { v: [dir[0] * Math.cos(c.loft) * v, Math.sin(c.loft) * v, dir[1] * Math.cos(c.loft) * v], air: true, curve };
  }

  hit(e) {
    const o = this.on, S = SWING;
    // the timing: inside the sweet spot it's straight; beyond it the ball bends,
    // early = a hook (left), late = a slice (right), up to the worst
    const miss = Math.abs(e) <= S.sweet ? 0 : Math.sign(e) * Math.min(1, (Math.abs(e) - S.sweet) / S.worst);
    const club = CLUBS[o.club], lie = LIE[o.lie];
    const lieK = o.lie === 'bunker' && o.club === 6 ? 1 : lie.power;
    const L = this.launch(o.club, o.shot * (1 - 0.12 * Math.abs(miss)) * lieK, miss);
    o.vel.set(...L.v); o.air = L.air; o.curve = L.curve;
    o.from = o.ball.clone();
    o.strokes++;
    o.phase = 'flight'; o.t = 0; o.swing = 0;
    o.trail.length = 0;
    this.message(Math.abs(e) <= S.sweet / 2 ? 'Sweet!' : miss > 0.4 ? 'Hooked it' : miss < -0.4 ? 'Sliced it' : miss ? (miss > 0 ? 'A little draw' : 'A little fade') : 'Nicely struck');
    if (club.putter) o.putting = true;
  }

  // One step of the ball's physics (also used to predict the shot)
  step(b, dt) {
    const o = this.on;
    if (b.air) {
      const sp = Math.hypot(b.v.x, b.v.z) || 1, lx = b.v.z / sp, lz = -b.v.x / sp;     // the left of the flight (heading grows to the left)
      b.v.y -= G * dt;
      b.v.x += (lx * b.curve * SWING.curve + o.wind[0] * 0.25) * dt;
      b.v.z += (lz * b.curve * SWING.curve + o.wind[1] * 0.25) * dt;
      b.p.addScaledVector(b.v, dt);
      const g = this.ground(b.p.x, b.p.z);
      if (b.p.y <= g) {
        b.p.y = g;
        const s = surfaceAt(o.c, b.p.x, b.p.z);
        if (s.kind === 'water' || s.kind === 'out') return s.kind;
        const L = LIE[s.kind] || LIE.rough;
        const k = b.bounced ? L.keep : L.first;
        b.v.set(b.v.x * k, -b.v.y * L.bounce, b.v.z * k);
        b.bounced = true;
        if (s.kind === 'bunker' || b.v.y < 1.2) { b.air = false; b.v.y = 0; if (s.kind === 'bunker') { b.v.set(0, 0, 0); return 'rest'; } }
      }
      return null;
    }
    // rolling: friction for the surface, and the slope pulling it downhill
    const s = surfaceAt(o.c, b.p.x, b.p.z);
    if (s.kind === 'water' || s.kind === 'out') return s.kind;
    const L = LIE[s.kind] || LIE.rough, w = this.world, e = 0.3;
    const gx = (w.height(b.p.x + e, b.p.z) - w.height(b.p.x - e, b.p.z)) / (2 * e), gz = (w.height(b.p.x, b.p.z + e) - w.height(b.p.x, b.p.z - e)) / (2 * e);
    // the slope pulls at half strength: putts break, but a ball that's stopped stays stopped
    const ax = -G * 0.35 * gx, az = -G * 0.35 * gz, sp = Math.hypot(b.v.x, b.v.z);
    if (sp < 0.12 && Math.hypot(ax, az) < L.roll) { b.v.set(0, 0, 0); return 'rest'; }
    const f = sp > 0 ? Math.min(sp / dt, L.roll) / sp : 0;
    b.v.x += (ax - b.v.x * f) * dt; b.v.z += (az - b.v.z * f) * dt;
    b.p.x += b.v.x * dt; b.p.z += b.v.z * dt; b.p.y = this.ground(b.p.x, b.p.z);
    // in the cup? (it's generous - and too fast, it lips out)
    if (Math.hypot(b.p.x - o.pin[0], b.p.z - o.pin[1]) < SWING.cup && Math.hypot(b.v.x, b.v.z) < SWING.cupSpeed) return 'holed';
    return null;
  }

  // the shot drawn ahead of you: the flight to where it lands (a putt: its whole roll)
  predict() {
    const o = this.on, key = `${o.club}|${o.aim.toFixed(3)}|${o.phase === 'back' ? o.power.toFixed(2) : 1}`;
    if (key === o.predKey) return o.pred;
    o.predKey = key;
    const power = o.phase === 'back' ? Math.max(0.05, o.power) : 1, club = CLUBS[o.club];
    const L = this.launch(o.club, power * (o.lie === 'bunker' && o.club === 6 ? 1 : LIE[o.lie].power), 0);
    const b = { p: o.ball.clone(), v: new THREE.Vector3(...L.v), air: L.air, curve: 0, bounced: false }, pts = [b.p.clone()];
    let land = null;
    for (let i = 0; i < 1500; i++) {
      const wasAir = b.air, r = this.step(b, 1 / 60);
      if (i % 3 === 0) pts.push(b.p.clone());
      if (wasAir && (b.bounced || r)) { land = b.p.clone(); if (!club.putter) break; }
      if (r) break;
    }
    o.pred = { pts, land: land || b.p.clone(), putt: club.putter };
    return o.pred;
  }

  // Each frame while you're playing. keys: the held keys (A/D aim)
  update(dt, keys) {
    const o = this.on;
    if (!o) return null;
    o.sayT -= dt;
    if (o.phase === 'address' || o.phase === 'back' || o.phase === 'down') {
      const turn = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
      if (turn) o.aim += turn * (CLUBS[o.club].putter ? 0.25 : 0.6) * dt;
    }
    if (o.phase === 'back') { o.power = Math.min(1, o.power + dt / SWING.back); o.swing = -2.3 * o.power; }
    else if (o.phase === 'down') {
      o.marker -= dt * SWING.down;
      o.swing = -2.3 * Math.max(0, o.marker);
      if (o.marker < -0.3) this.hit(-0.2);                 // never clicked: a gentle slice
    } else if (o.phase === 'flight') {
      o.t += dt;
      o.swing = Math.min(2.3, o.swing + dt * 7);           // the follow-through
      const b = { p: o.ball, v: o.vel, air: o.air, curve: o.curve, bounced: o.bounced };
      let r = null;
      for (let k = 0; k < 4 && !r; k++) r = this.step(b, dt / 4);
      o.air = b.air; o.bounced = b.bounced;
      if (o.t % 0.05 < dt) { o.trail.push(o.ball.clone()); if (o.trail.length > 80) o.trail.shift(); }
      if (o.t > 25) r = 'rest';
      if (r) return this.settle(r);
    } else if (o.phase === 'rest') {
      o.t += dt;
      if (o.t > 1.2) this.next();
    } else if (o.phase === 'holed') {
      o.t += dt;
      // Rule: straight on to the next hole's tee, ready to play (Ed: holing
      // out used to just hand you your gun back); after the 9th, the round's done
      if (o.t > 3.5) {
        const next = o.c.holes[o.h.n];
        if (next) { this.start({ s: o.s, c: o.c, h: next }); return { next: true }; }
        const card = this.cards.get(o.s.name) || {}, n = Object.keys(card).length;
        const total = Object.values(card).reduce((a, k) => a + k, 0), par = Object.keys(card).reduce((a, k) => a + o.c.holes[k - 1].par, 0);
        if (this.onSay) this.onSay(`Round over at ${o.s.name}: ${total} strokes over ${n} hole${n > 1 ? 's' : ''}, ${total === par ? 'level par' : total > par ? `${total - par} over` : `${par - total} under`}`, 6);
        const done = o; this.quit(); return { done };
      }
    }
    return null;
  }

  // the ball has stopped (or gone in the water, or out, or in the hole)
  settle(r) {
    const o = this.on;
    o.bounced = false; o.vel.set(0, 0, 0); o.air = false;
    if (r === 'holed') return this.holed();
    if (r === 'water' || r === 'out') {
      // dropped on dry ground, one stroke added: out of the water on the side
      // nearer the pin (so a pond you can't carry doesn't keep you there); back
      // in from out of bounds the way it went out
      const to = r === 'water' ? new THREE.Vector3(o.pin[0], 0, o.pin[1]) : o.from;
      const way = new THREE.Vector3().subVectors(to, o.ball).setY(0).normalize();
      for (let d = 2; d < 400; d += 2) {
        const x = o.ball.x + way.x * d, z = o.ball.z + way.z * d, s = surfaceAt(o.c, x, z).kind;
        if (s !== 'water' && s !== 'out' && s !== 'bunker') { o.ball.set(x, this.ground(x, z), z); break; }
      }
      o.strokes++;
      this.message(r === 'water' ? 'Splash! Dropped on the far bank - one stroke added' : 'Out of bounds - dropped back in, one stroke added');
    }
    o.phase = 'rest'; o.t = 0;
    return null;
  }
  next() {
    const o = this.on, d = this.distToPin(), on = surfaceAt(o.c, o.ball.x, o.ball.z).kind;
    if (on === 'green' && d < SWING.gimme) { o.strokes++; o.gimme = true; return this.holed(); }
    if (o.strokes >= o.h.par + SWING.over) { o.picked = true; return this.holed(); }
    this.address();
    if (o.lie === 'bunker') this.message('In the sand - the sand wedge will get you out');
    return null;
  }
  holed() {
    const o = this.on, over = o.strokes - o.h.par;
    o.phase = 'holed'; o.t = 0;
    let prize = 0, text;
    if (o.picked) text = `Picked up after ${o.strokes} - nobody saw that`;
    else {
      const row = o.strokes === 1 ? PRIZES[0] : PRIZES.slice(1).find(([k]) => over <= k);
      prize = row[1]; text = row[2];
    }
    const card = this.cards.get(o.s.name) || {};
    card[o.h.n] = o.strokes;
    this.cards.set(o.s.name, card);
    const played = Object.keys(card).length, vs = Object.entries(card).reduce((a, [n, k]) => a + k - o.c.holes[n - 1].par, 0);
    o.result = { prize, text, played, vs };
    if (prize && this.onPrize) this.onPrize(prize);
    const round = `round: ${played} hole${played > 1 ? 's' : ''}, ${vs === 0 ? 'level' : vs > 0 ? '+' + vs : vs}`;
    const next = o.c.holes[o.h.n];
    this.message(next ? `${round} · next: hole ${next.n} · E to walk off` : round);
    if (this.onSay) this.onSay(`${o.gimme ? "That's a gimme! " : ''}${text}`, 3.5);
    return { prize, text };
  }

  // ---- drawing: the ball, its trail, and the shot ahead of you
  draw(f) {
    const o = this.on;
    if (!o) return;
    const b = o.ball, r = 0.09;
    f.seg(b.x - r, b.y + r, b.z, b.x + r, b.y + r, b.z, C.ball); f.seg(b.x, b.y, b.z, b.x, b.y + 2 * r, b.z, C.ball); f.seg(b.x, b.y + r, b.z - r, b.x, b.y + r, b.z + r, C.ball);
    for (let i = 1; i < o.trail.length; i++) { const p = o.trail[i - 1], q = o.trail[i]; f.seg(p.x, p.y + r, p.z, q.x, q.y + r, q.z, C.trail); }
    if (o.phase === 'address' || o.phase === 'back') {
      const pr = this.predict(), col = pr.putt ? C.putt : C.arc;
      for (let i = 1; i < pr.pts.length; i += 1) { if (i % 2) continue; const p = pr.pts[i - 1], q = pr.pts[i]; f.seg(p.x, p.y + 0.1, p.z, q.x, q.y + 0.1, q.z, col); }
      const l = pr.land, n = 16, rr = pr.putt ? 0.4 : 3;
      for (let i = 0; i < n; i++) {
        const a0 = (i / n) * Math.PI * 2, a1 = ((i + 1) / n) * Math.PI * 2;
        f.seg(l.x + Math.cos(a0) * rr, l.y + 0.15, l.z + Math.sin(a0) * rr, l.x + Math.cos(a1) * rr, l.y + 0.15, l.z + Math.sin(a1) * rr, C.land);
      }
    }
  }

  // ---- the camera: behind the ball looking down the line; following it in flight
  camera(cam, dt, eye, look) {
    const o = this.on, b = o.ball;
    const putt = CLUBS[o.club].putter;
    if (o.phase === 'flight' || o.phase === 'rest' || o.phase === 'holed') {
      const sp = Math.hypot(o.vel.x, o.vel.z), fx = sp > 1 ? o.vel.x / sp : Math.sin(o.aim), fz = sp > 1 ? o.vel.z / sp : Math.cos(o.aim);
      eye.set(b.x - fx * (putt ? 4 : 11), b.y + (putt ? 2 : 4.5), b.z - fz * (putt ? 4 : 11));
      look.set(b.x, b.y + 0.5, b.z);
    } else {
      const fx = Math.sin(o.aim), fz = Math.cos(o.aim), rx = -fz, rz = fx;      // (the right of the aim line: the golfer stands on the left)
      eye.set(b.x - fx * (putt ? 3.2 : 5) + rx * 0.9, b.y + (putt ? 1.5 : 2.1), b.z - fz * (putt ? 3.2 : 5) + rz * 0.9);
      look.set(b.x + fx * (putt ? 6 : 30), b.y + (putt ? 0 : 1.5), b.z + fz * (putt ? 6 : 30));
    }
    const g = this.world.height(eye.x, eye.z) + 0.8;
    if (eye.y < g) eye.y = g;
    if (cam.position.distanceTo(eye) > 30) cam.position.copy(eye);
    else cam.position.lerp(eye, 1 - Math.exp(-dt * (o.phase === 'flight' ? 3 : 8)));
    cam.up.set(0, 1, 0);
    cam.lookAt(look);
  }

  // where you stand and how you swing (player.js draws it)
  stance() {
    const o = this.on, h = o.aim - Math.PI / 2, fx = Math.sin(h), fz = Math.cos(h);
    const at = o.phase === 'flight' || o.phase === 'rest' || o.phase === 'holed' ? (o.from || o.ball) : o.ball;
    return { x: at.x - fx * 0.55, z: at.z - fz * 0.55, heading: h, swing: o.swing, putt: !!CLUBS[o.club].putter, club: o.club };
  }

  // ---- the panel
  hud() {
    const o = this.on;
    if (!o) return;
    const u = this.ui, c = CLUBS[o.club];
    const set = (k, t) => { if (u[k].textContent !== t) u[k].textContent = t; };
    set('g-hole', `Hole ${o.h.n} · par ${o.h.par} · ${yd(o.h.len)}`);
    set('g-stroke', `Stroke ${o.strokes + (o.phase === 'holed' ? 0 : 1)}`);
    set('g-dist', `To the pin ${yd(this.distToPin())}`);
    set('g-lie', LIE[o.lie]?.label || '');
    set('g-club', `${c.name} (${yd(c.dist)}) · wheel or [ ] to change`);
    const ws = Math.hypot(...o.wind), rel = Math.atan2(o.wind[0], o.wind[1]) - o.aim;
    const arrows = ['↑', '↖', '←', '↙', '↓', '↘', '→', '↗'];
    set('g-wind', ws < 0.3 ? 'No wind' : `Wind ${Math.round(ws * 2.237)} mph ${arrows[((Math.round(rel / (Math.PI / 4)) % 8) + 8) % 8]}`);
    set('g-say', o.sayT > 0 ? o.say : '');
    // the meter: -0.3 (late) on the left ... 1.0 (full power) on the right
    const X = (e) => `${((e + 0.3) / 1.3) * 100}%`;
    u['g-zone'].style.left = X(-SWING.sweet); u['g-zone'].style.width = `${(2 * SWING.sweet / 1.3) * 100}%`;
    const p = o.phase === 'back' ? o.power : o.phase === 'down' ? o.shot : 0;
    u['g-fill'].style.left = X(0); u['g-fill'].style.width = `${(p / 1.3) * 100}%`;
    u['g-mark'].style.left = X(o.phase === 'down' ? o.marker : p);
    u['g-mark'].style.display = o.phase === 'back' || o.phase === 'down' ? 'block' : 'none';
  }
}

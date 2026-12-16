// Motorsport events you can enter for prize money: races at the racetracks
// and the demolition derby (arena.js lays the places out).
//
// Race rules:
//  - drive onto the starting grid in a car and press E: three laps against
//    five rivals; your car is put on the grid and held there through the
//    countdown
//  - rivals follow the racing line at the track's speed limits (so they
//    brake for corners), each with its own skill; they ease off a little
//    when far ahead of you and push harder when far behind, so a race stays
//    a race; a rival stuck behind another swaps lanes to pass
//  - your progress counts only along the track: cut across the infield and
//    you gain nothing
//  - prize money by finishing place: 1st £2,000, 2nd £1,000, 3rd £500
//  - get out, wreck the car or wander off the track for long and the race
//    is abandoned
//
// Derby rules:
//  - drive into the arena and press E: five wreckers, last car running wins
//  - wreckers pick a target (mostly you), charge it, back off after a hit and
//    come again; the wall bounces them back in
//  - damage depends on who hit whom: the car doing the ramming takes far
//    less than the one being rammed; side-on hits hurt most
//  - £300 for every wrecker that goes out after you've hit it, £1,000 more
//    for being the last car running; wrecked, out of the car or out of the
//    arena and you're out
import { drawVehicle, writer } from './vehicles.js';
import { siteItems } from './sites.js';

export const RACE = { laps: 3, rivals: 5, prize: [2000, 1000, 500, 0, 0, 0], countdown: 3.5, offTrack: 6 };
export const DERBY = { rivals: 5, perWreck: 300, win: 1000, speed: 17, turn: 2.0, hp: 200 };
// unarmed cars only (the car with a turret on its roof isn't a racer)
const RIVALS = [['supercar', 0xff2a2a], ['hatch', 0x3d6bff], ['supercar', 0xffd23c], ['hatch', 0x3cff7a], ['supercar', 0xff8a00], ['hatch', 0xf0f0f4]];
const WRECKERS = [['hatch', 0xff2a2a], ['van', 0xf0f0f4], ['hatch', 0xffd23c], ['van', 0x3cff7a], ['hatch', 0xff8a00]];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const wrapIdx = (i, n) => ((i % n) + n) % n;
const fmt = (t) => `${Math.floor(t / 60)}:${(t % 60).toFixed(1).padStart(4, '0')}`;

export class Events {
  constructor(world) {
    this.world = world;
    this.ev = null;       // the event running, if any
    this.offer = null;    // the event you could start here
    this.prompt = '';
  }

  // a racetrack's start area or an arena, in a car that can race
  findOffer(car) {
    const s = this.world.siteAt(car.pos.x, car.pos.z);
    if (!s || (s.type !== 'race' && s.type !== 'derby')) return null;
    siteItems(this.world, s);                              // lays the track out if it isn't yet
    if (s.type === 'race') {
      const t = s.track, i = t.start;
      return Math.hypot(car.pos.x - t.x[i], car.pos.z - t.z[i]) < 45 ? { s } : null;
    }
    const a = s.arena;
    return ((car.pos.x - a.x) / a.rx) ** 2 + ((car.pos.z - a.z) / a.rz) ** 2 < 0.9 ? { s } : null;
  }

  update(dt, g) {
    const { car, onFoot } = g;
    if (!this.ev) {
      const able = !onFoot && !car.spec.fly && !car.spec.boat && !car.spec.tracks && car.health > 0;
      this.offer = able ? this.findOffer(car) : null;
      this.prompt = !this.offer ? '' : this.offer.s.type === 'race'
        ? `<b>E</b> race at ${this.offer.s.name}: ${RACE.laps} laps against ${RACE.rivals} rivals · 1st £${RACE.prize[0].toLocaleString('en-GB')}`
        : `<b>E</b> enter the demolition derby: last car running wins £${DERBY.win.toLocaleString('en-GB')}, £${DERBY.perWreck} a wreck`;
      return;
    }
    if (this.ev.type === 'race') this.race(dt, g);
    else this.derby(dt, g);
  }

  start(g) {
    if (!this.offer || this.ev) return;
    const s = this.offer.s;
    this.offer = null;
    if (s.type === 'race') this.startRace(s, g); else this.startDerby(s, g);
  }

  end(text, g, secs = 4) { g.hud.message(text, secs); this.ev = null; this.prompt = ''; }

  // ---------------------------------------------------------------- racing
  pointAt(t, d, lane = 0) {
    const f = wrapIdx(d / t.step, t.n), i = Math.floor(f), j = (i + 1) % t.n, k = f - i;
    const x = t.x[i] + (t.x[j] - t.x[i]) * k, z = t.z[i] + (t.z[j] - t.z[i]) * k;
    const tx = t.tx[i], tz = t.tz[i];
    return { x: x - tz * lane, z: z + tx * lane, h: Math.atan2(tx, tz), i };
  }

  startRace(s, g) {
    const t = s.track, n = t.n;
    // grid slots: the third is yours, the rest go to the rivals
    const d0 = (i) => { let k = i - t.start; if (k > n / 2) k -= n; if (k < -n / 2) k += n; return k * t.step; };
    const slots = t.grid.map((gs) => ({ d: d0(gs.i), lane: gs.off }));
    const mine = slots[2];
    const rivals = slots.filter((_, k) => k !== 2).slice(0, RACE.rivals).map((sl, k) => ({
      d: sl.d, lane: sl.lane, baseLane: sl.lane, v: 0, bump: 0, skill: 0.88 + k * 0.03 + Math.random() * 0.03, type: RIVALS[k][0], col: RIVALS[k][1], done: false,
    }));
    const p = this.pointAt(t, mine.d, mine.lane);
    this.ev = { type: 'race', s, t, rivals, count: RACE.countdown, said: 4, pd: mine.d, idx: p.i, off: 0, time: 0, grid: { ...p, y: t.y } };
    g.car.place(p.x, t.y + 0.5, p.z, p.h);
    g.hud.message(`${s.name}: ${RACE.laps} laps`, 2);
  }

  race(dt, g) {
    const E = this.ev, t = E.t, { car } = g, len = t.len, goal = RACE.laps * len;
    if (g.onFoot) return this.end('Race abandoned - you got out', g);
    if (car.health <= 0) return this.end('Race over - your car is wrecked', g);
    // the countdown: hold the car on the grid, the lights go out on GO
    if (E.count > 0) {
      E.count -= dt;
      car.place(E.grid.x, Math.max(car.pos.y, E.grid.y), E.grid.z, E.grid.h);
      const n = Math.ceil(E.count);
      if (n !== E.said && n <= 3) { E.said = n; g.hud.message(n > 0 ? String(n) : 'GO!', 0.8); }
      if (E.count <= 0) g.hud.message('GO!', 1);
      this.prompt = `Get ready... ${Math.max(0, Math.ceil(E.count))}`;
      this.placeRivals();
      return;
    }
    E.time += dt;
    // your progress: the nearest track point, searched near the last one
    let best = E.idx, bd = Infinity;
    for (let k = -15; k <= 15; k++) {
      const i = wrapIdx(E.idx + k, t.n), d = Math.hypot(car.pos.x - t.x[i], car.pos.z - t.z[i]);
      if (d < bd) { bd = d; best = i; }
    }
    if (bd > 50) for (let i = 0; i < t.n; i += 2) { const d = Math.hypot(car.pos.x - t.x[i], car.pos.z - t.z[i]); if (d < bd) { bd = d; best = i; } }
    let step = best - E.idx;
    if (step > t.n / 2) step -= t.n; if (step < -t.n / 2) step += t.n;
    // Rule: only progress made on the track counts (no cutting corners)
    if (Math.abs(step) <= 12 && bd < t.width) E.pd += step * t.step;
    E.idx = best;
    E.off = bd > 60 ? E.off + dt : 0;
    if (E.off > RACE.offTrack) return this.end('Race abandoned - you left the track', g);
    // the rivals
    for (const r of E.rivals) {
      if (r.done) { r.v = Math.max(0, r.v - 6 * dt); r.d += r.v * dt; continue; }
      const p = this.pointAt(t, r.d), lim = Math.min(t.lim[p.i], t.lim[(p.i + 2) % t.n]);
      const gap = r.d - E.pd;
      const band = gap > 80 ? 0.9 : gap > 30 ? 0.96 : gap < -80 ? 1.08 : gap < -30 ? 1.03 : 1;
      let target = lim * r.skill * band;
      // stuck behind another rival in the same lane? go round it
      for (const o of E.rivals) if (o !== r && o.d > r.d && o.d - r.d < 9 && Math.abs(o.lane - r.lane) < 2.5) { r.baseLane = -r.baseLane || 3.5; target = Math.min(target, o.v); }
      r.lane += clamp(r.baseLane - r.lane, -2 * dt, 2 * dt);
      r.v += clamp(target - r.v, -16 * dt, 8 * dt);
      r.d += r.v * dt;
      if (r.d >= goal) r.done = true;
      // bumping you: both are pushed apart, you take a knock
      const q = this.pointAt(t, r.d, r.lane), dx = car.pos.x - q.x, dz = car.pos.z - q.z, dd = Math.hypot(dx, dz);
      r.bump -= dt;
      if (dd < 3.2 && dd > 0.01 && r.bump <= 0) {
        // (one knock per contact, not one per frame while touching)
        car.vel.x += dx / dd * 4; car.vel.z += dz / dd * 4;
        car.damage(2); r.v *= 0.85; r.bump = 0.8;
      }
    }
    this.placeRivals();
    const pos = 1 + E.rivals.filter((r) => r.d > E.pd).length;
    const lap = clamp(Math.floor(E.pd / len) + 1, 1, RACE.laps);
    this.prompt = `<b>LAP ${lap}/${RACE.laps}</b> · <b>P${pos}</b>/${E.rivals.length + 1} · ${fmt(E.time)}`;
    if (E.pd >= goal) {
      const place = 1 + E.rivals.filter((r) => r.done).length, prize = RACE.prize[place - 1] || 0;
      g.player.inv.cash += prize;
      return this.end(prize ? `${place === 1 ? 'YOU WIN!' : `P${place}!`} ${fmt(E.time)} · +£${prize.toLocaleString('en-GB')}` : `Finished P${place} · ${fmt(E.time)} · no prize`, g, 5);
    }
  }

  placeRivals() {
    const E = this.ev;
    for (const r of E.rivals) { const p = this.pointAt(E.t, r.d, r.lane); r.x = p.x; r.z = p.z; r.h = p.h; r.y = E.t.y; }
  }

  // ---------------------------------------------------------------- derby
  startDerby(s, g) {
    const a = s.arena, rivals = [];
    for (let k = 0; k < DERBY.rivals; k++) {
      const ang = (k + 0.5) / DERBY.rivals * Math.PI * 2;
      const x = a.x + Math.cos(ang) * a.rx * 0.75, z = a.z + Math.sin(ang) * a.rz * 0.75;
      rivals.push({ x, z, y: a.y, h: Math.atan2(a.x - x, a.z - z), v: 0, hp: DERBY.hp, type: WRECKERS[k][0], col: WRECKERS[k][1], t: Math.random() * 2, target: null, back: 0, touched: false, wrecked: false });
    }
    this.ev = { type: 'derby', s, a, rivals, count: 3, said: 4, out: 0, wrecks: 0 };
    g.hud.message(`${s.name}: last car running wins`, 2);
  }

  derby(dt, g) {
    const E = this.ev, a = E.a, { car } = g;
    if (g.onFoot) return this.end('Out of the derby - you got out', g);
    if (car.health <= 0) return this.end(`WRECKED! You're out${E.wrecks ? ` · ${E.wrecks} wreck${E.wrecks > 1 ? 's' : ''}` : ''}`, g, 5);
    const inside = ((car.pos.x - a.x) / a.rx) ** 2 + ((car.pos.z - a.z) / a.rz) ** 2;
    E.out = inside > 1.15 ? E.out + dt : 0;
    if (E.out > 3) return this.end('Out of the derby - you left the arena', g);
    if (E.count > 0) {
      E.count -= dt;
      const n = Math.ceil(E.count);
      if (n !== E.said) { E.said = n; g.hud.message(n > 0 ? String(n) : 'SMASH!', 0.8); }
      this.prompt = `Get ready... ${Math.max(0, n)}`;
      return;
    }
    const alive = E.rivals.filter((r) => !r.wrecked);
    for (const r of alive) {
      // choose who to go for: mostly you
      r.t -= dt;
      if (r.t <= 0 || (r.target && r.target.wrecked)) { r.t = 2.5 + Math.random() * 3; r.target = Math.random() < 0.7 || alive.length < 2 ? null : alive[Math.floor(Math.random() * alive.length)]; if (r.target === r) r.target = null; }
      const tx = r.target ? r.target.x : car.pos.x, tz = r.target ? r.target.z : car.pos.z;
      let want = Math.atan2(tx - r.x, tz - r.z) - r.h;
      want = Math.atan2(Math.sin(want), Math.cos(want));
      if (r.back > 0) { r.back -= dt; r.v = Math.max(-7, r.v - 22 * dt); }
      else r.v = Math.min(DERBY.speed * (0.8 + r.hp / DERBY.hp * 0.2), r.v + 9 * dt);
      r.h += clamp(want * (r.v < 0 ? -1 : 1), -DERBY.turn * dt, DERBY.turn * dt);
      r.x += Math.sin(r.h) * r.v * dt; r.z += Math.cos(r.h) * r.v * dt;
      // the wall: back inside, bounced
      const ex = (r.x - a.x) / (a.rx - 3), ez = (r.z - a.z) / (a.rz - 3), e = ex * ex + ez * ez;
      if (e > 1) { const k = 1 / Math.sqrt(e); r.x = a.x + (r.x - a.x) * k; r.z = a.z + (r.z - a.z) * k; r.v *= -0.3; r.back = 0.5; }
    }
    // rivals hitting rivals
    for (let i = 0; i < alive.length; i++) for (let j = i + 1; j < alive.length; j++) {
      const A = alive[i], B = alive[j], dx = B.x - A.x, dz = B.z - A.z, d = Math.hypot(dx, dz);
      if (d > 3.6 || d < 0.01) continue;
      const nx = dx / d, nz = dz / d;
      const va = Math.sin(A.h) * A.v * nx + Math.cos(A.h) * A.v * nz, vb = Math.sin(B.h) * B.v * nx + Math.cos(B.h) * B.v * nz;
      const close = va - vb;
      if (close > 1) { B.hp -= 3 + Math.max(0, va) * 2.2; A.hp -= 2 + Math.max(0, -vb) * 2.2; A.back = 0.6; B.back = 0.4; }
      const push = (3.6 - d) / 2; A.x -= nx * push; A.z -= nz * push; B.x += nx * push; B.z += nz * push;
    }
    // rivals hitting you (or you hitting them)
    for (const r of alive) {
      const dx = car.pos.x - r.x, dz = car.pos.z - r.z, d = Math.hypot(dx, dz);
      if (d > 3.8 || d < 0.01) continue;
      const nx = dx / d, nz = dz / d;
      const vr = Math.sin(r.h) * r.v * nx + Math.cos(r.h) * r.v * nz;      // the rival driving into you
      const vp = -(car.vel.x * nx + car.vel.z * nz);                         // you driving into the rival
      r.hit = (r.hit || 0) - dt;
      if (vr + vp > 1.5 && r.hit <= 0) {
        r.hit = 0.6;                                                         // one knock per contact
        // Rule: the rammer takes much less than the rammed; side-on hurts most
        const side = Math.abs(Math.sin(r.h) * nz - Math.cos(r.h) * nx);      // 1 = hit square in the side
        car.damage(1 + Math.max(0, vr) * 0.9);
        r.hp -= 3 + Math.max(0, vp) * (2 + side * 2);
        if (vp > 1) r.touched = true;
        car.vel.x += nx * (vr + vp) * 0.5; car.vel.z += nz * (vr + vp) * 0.5;
        r.v *= -0.35; r.back = 0.7;
      }
      const push = 3.8 - d; r.x -= nx * push; r.z -= nz * push;
    }
    for (const r of alive) {
      if (r.hp > 0) continue;
      r.wrecked = true; r.v = 0;
      if (r.touched) { E.wrecks++; g.player.inv.cash += DERBY.perWreck; g.hud.message(`WRECKED ONE! +£${DERBY.perWreck}`, 1.5); }
      else g.hud.message('One down!', 1.2);
    }
    const left = E.rivals.filter((r) => !r.wrecked).length;
    this.prompt = `<b>DERBY</b> · ${left} left · your car ${Math.round(car.health)}% · ${E.wrecks} wreck${E.wrecks === 1 ? '' : 's'}`;
    if (!left) {
      g.player.inv.cash += DERBY.win;
      return this.end(`LAST CAR RUNNING! +£${DERBY.win.toLocaleString('en-GB')} (and £${E.wrecks * DERBY.perWreck} for wrecks)`, g, 5);
    }
  }

  // ---------------------------------------------------------------- drawing
  // the rival cars, into the FX buffer: same models as everything else
  draw(f, time) {
    const E = this.ev;
    if (!E || !E.rivals[0] || E.rivals[0].x === undefined) return;
    const adapter = { line: (p, q, c) => f.seg(p[0], p[1], p[2], q[0], q[1], q[2], c), tri: (p, q, r) => f.tri(p, q, r), quad: (p, q, r, s) => f.quad(p, q, r, s) };
    for (const r of E.rivals) {
      const s = Math.sin(r.h), c = Math.cos(r.h), y = this.world.height(r.x, r.z);
      const P = ([x, yy, z]) => [r.x + x * c + z * s, y + yy, r.z - x * s + z * c];
      const col = r.wrecked ? 0x3a3a44 : r.col;
      drawVehicle(writer(adapter, P), r.type, col, true);
      if (r.wrecked || r.hp < 40) {
        // smoke curling up off the bonnet
        for (let k = 0; k < 4; k++) {
          const ph = (time * 0.6 + k / 4) % 1, h = 1.2 + ph * 6, w = Math.sin(time * 2 + k) * 0.6;
          const p = P([w, h, 1.2]), q = P([w + 0.4, h + 0.8, 1.2]);
          f.seg(p[0], p[1], p[2], q[0], q[1], q[2], [0.5 * (1 - ph), 0.5 * (1 - ph), 0.55 * (1 - ph)]);
        }
      }
    }
  }
}

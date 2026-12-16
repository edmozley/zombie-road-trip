// The shows: robots fighting zombies for the crowds in the amphitheatres
// (amphi.js builds the places and records each floor in out.shows).
//
// Rules:
//  - only arenas within 220 m of you put on a show (nobody's watching the
//    rest); a show starts when you come near and is forgotten when its chunk
//    unloads
//  - zombies shamble out of the gates in waves, each wave bigger than the
//    last (small pits: 2 to 5; national arenas: 6 to 16)
//  - the robots come out of their hangars and hunt the nearest zombie. Three
//    kinds: BLADE (quick, spinning blades, sparks), FLAME (slow, a cone of
//    fire that hits everything in front of it), HAMMER (heavy, a slam that
//    knocks down everything round it, a shockwave ring)
//  - zombies go for the nearest robot and claw at it; enough of them can
//    break one down (smoke, then it's dragged back to be rebuilt)
//  - wave cleared: the robots spin on the spot for the crowd, then the next
//    wave; every robot broken: the zombies win, the floor is cleared and the
//    show starts again from the first wave
//  - the crowd flashes cameras, more when something gets smashed
//  - nothing here can hurt you, and you can't hurt it: it's a show
import { rgb } from './geo.js';

const NEAR = 220;
const KINDS = {
  blade: { speed: 6.5, reach: 2.2, dmg: 34, cool: 0.45, hp: 120, col: rgb(0x00e5ff), size: 1 },
  flame: { speed: 3.8, reach: 6, dmg: 9, cool: 0.08, hp: 150, col: rgb(0xff8a00), size: 1.15 },
  hammer: { speed: 3.2, reach: 3.2, dmg: 120, cool: 1.6, hp: 220, col: rgb(0xffd23c), size: 1.4 },
};
const ZCOL = rgb(0x8acf6a), ZDARK = rgb(0x4a7a3a), SPARK = rgb(0xfff2a0), FIRE = [rgb(0xff4a2a), rgb(0xff8a00), rgb(0xffd23c)];
const FLASH = rgb(0xffffff);

export class Shows {
  constructor(world) {
    this.world = world;
    this.stages = new Map();   // chunk -> its show stages
    this.live = new Map();     // stage id -> the show running there
  }
  addChunk(ch) { if (ch.shows && ch.shows.length) this.stages.set(ch, ch.shows); }
  removeChunk(ch) {
    const l = this.stages.get(ch);
    if (!l) return;
    for (const st of l) this.live.delete(st.id);
    this.stages.delete(ch);
  }

  // every show near (x, z) runs and is drawn
  update(dt, x, z, f, time) {
    dt = Math.min(dt, 0.05);
    for (const list of this.stages.values()) for (const st of list) {
      if (Math.hypot(st.x - x, st.z - z) > NEAR + st.rx) continue;
      let show = this.live.get(st.id);
      if (!show) { show = this.begin(st); this.live.set(st.id, show); }
      this.step(show, dt);
      if (f) this.draw(show, f, time, Math.hypot(st.x - x, st.z - z));
    }
  }

  begin(st) {
    const grand = st.size === 'grand';
    const robots = (grand ? ['blade', 'flame', 'hammer'] : ['blade']).map((kind, i) => this.robot(st, kind, i, grand));
    return { st, grand, robots, zombies: [], wave: 0, pause: 2.5, cheer: 0, fx: [], flashT: 0 };
  }
  // (a pit's lone robot is built tougher: it has nobody to help it)
  robot(st, kind, i, grand = true) {
    const h = st.hangars[i % st.hangars.length];
    return { kind, x: h[0] + (i - 1) * 2, z: h[1], h: 0, hp: KINDS[kind].hp * (grand ? 1 : 2), cool: 0, swing: 0, broken: 0, spin: 0 };
  }
  inside(st, x, z, m = 0) { return ((x - st.x) / (st.rx - m)) ** 2 + ((z - st.z) / (st.rz - m)) ** 2 < 1; }
  clampIn(st, o, m = 0.5) {
    const ex = (o.x - st.x) / (st.rx - m), ez = (o.z - st.z) / (st.rz - m), e = ex * ex + ez * ez;
    if (e > 1) { const k = 1 / Math.sqrt(e); o.x = st.x + (o.x - st.x) * k; o.z = st.z + (o.z - st.z) * k; }
  }

  step(S, dt) {
    const st = S.st;
    S.cheer = Math.max(0, S.cheer - dt);
    for (const e of S.fx) e.t -= dt;
    S.fx = S.fx.filter((e) => e.t > 0);
    // between waves: the robots take a bow, then out come the zombies
    if (S.pause > 0) {
      S.pause -= dt;
      for (const r of S.robots) if (!r.broken) r.spin += dt * 4;
      if (S.pause <= 0) {
        S.wave++;
        const n = S.grand ? Math.min(16, 4 + S.wave * 2) : Math.min(5, 1 + S.wave);
        for (let i = 0; i < n; i++) {
          const g = st.gates[i % st.gates.length];
          S.zombies.push({ x: g[0] + (Math.random() - 0.5) * 3, z: g[1] + (Math.random() - 0.5) * 3, h: 0, hp: 60, step: Math.random() * 6, down: 0, delay: i * 0.6, claw: 0 });
        }
      }
      return;
    }
    const alive = S.robots.filter((r) => !r.broken);
    const walking = S.zombies.filter((z) => !z.down);
    // the zombies: out of the gate one by one, for the nearest robot
    for (const zo of walking) {
      if (zo.delay > 0) { zo.delay -= dt; continue; }
      let tgt = null, bd = Infinity;
      for (const r of alive) { const d = Math.hypot(r.x - zo.x, r.z - zo.z); if (d < bd) { bd = d; tgt = r; } }
      if (!tgt) { zo.step += dt * 2; continue; }
      zo.h = Math.atan2(tgt.x - zo.x, tgt.z - zo.z);
      if (bd > 1.6) { zo.x += Math.sin(zo.h) * 1.3 * dt; zo.z += Math.cos(zo.h) * 1.3 * dt; zo.step += dt * 5; }
      else { zo.claw -= dt; if (zo.claw <= 0) { zo.claw = 0.9; tgt.hp -= S.grand ? 5 : 2; } }
      this.clampIn(st, zo);
    }
    // the robots: hunt, strike, spin
    for (const r of S.robots) {
      if (r.broken) { r.broken -= dt; if (r.broken <= 0) Object.assign(r, this.robot(st, r.kind, S.robots.indexOf(r), S.grand)); continue; }
      const K = KINDS[r.kind];
      r.cool -= dt; r.swing = Math.max(0, r.swing - dt * 3); r.spin += dt * (r.kind === 'blade' ? 14 : 0);
      let tgt = null, bd = Infinity;
      for (const zo of walking) if (zo.delay <= 0) { const d = Math.hypot(zo.x - r.x, zo.z - r.z); if (d < bd) { bd = d; tgt = zo; } }
      if (tgt) {
        let want = Math.atan2(tgt.x - r.x, tgt.z - r.z) - r.h;
        want = Math.atan2(Math.sin(want), Math.cos(want));
        r.h += Math.max(-3 * dt, Math.min(3 * dt, want));
        if (bd > K.reach * 0.8) { r.x += Math.sin(r.h) * K.speed * dt; r.z += Math.cos(r.h) * K.speed * dt; }
        if (bd < K.reach && r.cool <= 0) {
          r.cool = K.cool; r.swing = 1;
          if (r.kind === 'flame') {
            // the cone: everything in front, within reach
            for (const zo of walking) { const dx = zo.x - r.x, dz = zo.z - r.z, d = Math.hypot(dx, dz); if (d < K.reach && (dx * Math.sin(r.h) + dz * Math.cos(r.h)) / (d || 1) > 0.8) zo.hp -= K.dmg; }
          } else if (r.kind === 'hammer') {
            for (const zo of walking) if (Math.hypot(zo.x - r.x - Math.sin(r.h) * 2, zo.z - r.z - Math.cos(r.h) * 2) < K.reach) zo.hp -= K.dmg;
            S.fx.push({ kind: 'ring', x: r.x + Math.sin(r.h) * 2, z: r.z + Math.cos(r.h) * 2, t: 0.6 });
            S.cheer = 1.2;
          } else { tgt.hp -= K.dmg; S.fx.push({ kind: 'spark', x: tgt.x, z: tgt.z, t: 0.25 }); }
        }
      } else r.spin += dt * 2;
      this.clampIn(st, r, 1);
      if (r.hp <= 0) { r.broken = 6; S.fx.push({ kind: 'smoke', x: r.x, z: r.z, t: 6 }); }
    }
    // zombies going down: they fall, lie a while, and are gone
    for (const zo of S.zombies) {
      if (!zo.down && zo.hp <= 0) { zo.down = 0.01; S.cheer = Math.max(S.cheer, 0.6); }
      else if (zo.down) zo.down += dt;
    }
    S.zombies = S.zombies.filter((zo) => !zo.down || zo.down < 5);
    // the wave is over: robots won (the next wave), or zombies won (start again)
    if (!S.zombies.some((zo) => !zo.down) && S.zombies.length === 0) { S.pause = 4; S.cheer = 3; }
    else if (S.robots.every((r) => r.broken) && S.zombies.some((zo) => !zo.down)) {
      S.zombies = []; S.wave = 0; S.pause = 7;
      for (const r of S.robots) r.broken = 6.5;
    }
  }

  // ---------------------------------------------------------------- drawing
  draw(S, f, time, dist) {
    const st = S.st, y0 = st.y;
    const seg = (a, b, c) => f.seg(a[0], a[1], a[2], b[0], b[1], b[2], c);
    // a box in a figure's frame (heading h), lines and faces
    const box = (x, z, h, cx, cz, y, w, d, hgt, col) => {
      const s = Math.sin(h), c = Math.cos(h), P = (a, b, yy) => [x + (cx + a) * c + (cz + b) * s, yy, z - (cx + a) * s + (cz + b) * c];
      const lo = [P(-w, -d, y), P(w, -d, y), P(w, d, y), P(-w, d, y)], hi = lo.map((p) => [p[0], y + hgt, p[2]]);
      for (let i = 0; i < 4; i++) { const j = (i + 1) % 4; seg(lo[i], lo[j], col); seg(hi[i], hi[j], col); seg(lo[i], hi[i], col); f.quad(lo[i], lo[j], hi[j], hi[i]); }
      f.quad(hi[0], hi[1], hi[2], hi[3]);
    };
    for (const r of S.robots) {
      const K = KINDS[r.kind], k = K.size, y = y0 + 0.1, col = r.broken ? rgb(0x505060) : K.col;
      if (r.broken && r.broken < 5.5) continue;                     // dragged off to be rebuilt
      // tracks, a body, a head with a lit visor, arms with the weapon
      for (const sd of [-1, 1]) box(r.x, r.z, r.h, sd * 0.75 * k, 0, y, 0.25 * k, 0.9 * k, 0.5 * k, col);
      box(r.x, r.z, r.h, 0, 0, y + 0.5 * k, 0.6 * k, 0.6 * k, 1.1 * k, col);
      box(r.x, r.z, r.h, 0, 0.1 * k, y + 1.6 * k, 0.35 * k, 0.3 * k, 0.45 * k, col);
      const s = Math.sin(r.h), c = Math.cos(r.h), at = (a, b, yy) => [r.x + a * c + b * s, yy, r.z - a * s + b * c];
      seg(at(-0.2 * k, 0.42 * k, y + 1.8 * k), at(0.2 * k, 0.42 * k, y + 1.8 * k), FLASH);
      const reach = 0.8 + r.swing * 0.6;
      for (const sd of [-1, 1]) seg(at(sd * 0.6 * k, 0, y + 1.3 * k), at(sd * 0.7 * k, reach * k, y + 1.1 * k), col);
      if (r.kind === 'blade') {
        // two spinning discs on the arms
        for (const sd of [-1, 1]) {
          const cx = sd * 0.7 * k, cz = reach * k + 0.3;
          for (let i = 0; i < 4; i++) { const a = r.spin + i * Math.PI / 2; seg(at(cx, cz, y + 1.1 * k), at(cx + Math.cos(a) * 0.6, cz + Math.sin(a) * 0.6, y + 1.1 * k), SPARK); }
        }
      } else if (r.kind === 'flame' && r.swing > 0) {
        // a flickering cone of fire
        for (let i = 0; i < 10; i++) {
          const t = Math.random(), sp = (Math.random() - 0.5) * 1.4 * t, L = 1 + t * 5;
          seg(at(0, 1, y + 1.1 * k), at(sp * 2, 1 + L, y + 1.1 * k + (Math.random() - 0.3) * t * 1.5), FIRE[Math.floor(Math.random() * 3)]);
        }
      } else if (r.kind === 'hammer') {
        const up = r.swing > 0.5 ? 2.6 : 1.2;
        box(r.x, r.z, r.h, 0, (reach + 0.6) * k, y + up * k, 0.5 * k, 0.4 * k, 0.6 * k, col);
      }
    }
    // the zombies: shambling, arms out; fallen ones lie flat and sink
    for (const zo of S.zombies) {
      if (zo.delay > 0) continue;
      const s = Math.sin(zo.h), c = Math.cos(zo.h), at = (a, b, yy) => [zo.x + a * c + b * s, yy, zo.z - a * s + b * c];
      const y = y0 + 0.1;
      if (zo.down) {
        const sink = Math.max(0, zo.down - 3) * 0.15;
        seg(at(0, -0.9, y + 0.15 - sink), at(0, 0.8, y + 0.15 - sink), ZDARK);
        seg(at(-0.4, 0.4, y + 0.15 - sink), at(0.4, 0.5, y + 0.15 - sink), ZDARK);
        continue;
      }
      const sw = Math.sin(zo.step) * 0.3;
      seg(at(-0.15, sw, y), at(-0.12, 0, y + 0.85), ZCOL); seg(at(0.15, -sw, y), at(0.12, 0, y + 0.85), ZCOL);
      seg(at(0, 0, y + 0.85), at(0, 0.1, y + 1.5), ZCOL);
      seg(at(-0.2, 0.1, y + 1.4), at(-0.2, 0.75, y + 1.35 + sw * 0.2), ZCOL); seg(at(0.2, 0.1, y + 1.4), at(0.2, 0.75, y + 1.35 - sw * 0.2), ZCOL);
      const hd = at(0, 0.15, y + 1.68);
      for (let i = 0; i < 6; i++) { const a = i / 6 * Math.PI * 2, b2 = (i + 1) / 6 * Math.PI * 2; seg([hd[0] + Math.cos(a) * 0.15, hd[1] + Math.sin(a) * 0.15, hd[2]], [hd[0] + Math.cos(b2) * 0.15, hd[1] + Math.sin(b2) * 0.15, hd[2]], ZCOL); }
    }
    // effects: sparks, shockwave rings, smoke from broken robots
    for (const e of S.fx) {
      const y = y0 + 0.2;
      if (e.kind === 'spark') for (let i = 0; i < 8; i++) { const a = Math.random() * 6.28, L = Math.random() * 1.2; seg([e.x, y + 1, e.z], [e.x + Math.cos(a) * L, y + 1 + Math.random(), e.z + Math.sin(a) * L], SPARK); }
      else if (e.kind === 'ring') { const R = (0.6 - e.t) * 9; let prev = null; for (let i = 0; i <= 16; i++) { const a = i / 16 * 6.28, p = [e.x + Math.cos(a) * R, y, e.z + Math.sin(a) * R]; if (prev) seg(prev, p, SPARK); prev = p; } }
      else if (e.kind === 'smoke') for (let k = 0; k < 4; k++) { const ph = (time * 0.5 + k / 4) % 1, h = 1 + ph * 7; seg([e.x + Math.sin(time + k) * 0.5, y + h, e.z], [e.x + Math.sin(time + k) * 0.5 + 0.4, y + h + 0.8, e.z], [0.5 * (1 - ph), 0.5 * (1 - ph), 0.55 * (1 - ph)]); }
    }
    // camera flashes round the stands (more when the crowd's cheering)
    if (dist < 160) {
      const n = Math.round((S.grand ? 10 : 3) * (1 + S.cheer * 2));
      for (let i = 0; i < n; i++) {
        if (Math.random() > 0.35) continue;
        const a = Math.random() * 6.28, rr = 1.35 + Math.random() * (S.grand ? 1.1 : 0.9);
        const x = st.x + Math.cos(a) * st.rx * rr, z = st.z + Math.sin(a) * st.rz * rr, y = y0 + 2 + (rr - 1.3) * (S.grand ? 32 : 9);
        seg([x - 0.25, y, z], [x + 0.25, y, z], FLASH); seg([x, y - 0.25, z], [x, y + 0.25, z], FLASH);
      }
    }
  }
}

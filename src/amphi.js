// Amphitheatres where crowds watch robots fight zombies: small robot pits
// in town blocks, and every country's grand national arena in its capital.
// The fights themselves are shows.js; this file builds the places.
//
// Rules:
//  - a robot pit takes a whole town block (world.placeForBlock decides
//    which): a round bowl of six tiers, a sand floor 13 m across behind a
//    low wall, the way in from the street, a zombie gate opposite
//  - the national arena is Colosseum-sized (200 x 168 m, 46 m tall): an
//    elliptical outer wall in the country's architecture, a bowl of 22
//    tiers packed with a crowd, a sand floor 80 x 52 m, two zombie gates at
//    the ends and two robot hangars at the sides, a royal box, giant
//    screens, floodlights, flags round the rim
//  - the outer wall by style: round-arched arcades (neoclassical,
//    beaux-arts), pointed arcades (gothic), vertical piers with gold bands
//    (art deco), raking concrete buttresses (brutalist), white ribs under a
//    floating roof ring (modernist)
//  - you can walk or drive in through the four entrance tunnels at the ends
//    of the axes, onto the floor (the show doesn't mind you). Each is a short
//    vaulted tunnel standing out from the wall (TUNNEL), lit inside, open at
//    both ends, and the wall is cut away behind it to the vault's shape: from
//    outside you see through to the floor and the crowd beyond
//    TRAP: the wall faces over a gate are drawn in slices with the vault
//    cut out (cutFace). Draw them whole again and the tunnel is a black wall
//    you can drive through
//  - each records where its floor is (out.shows) for shows.js
import { SURF, circlePoly, rgb } from './geo.js';
import { lerp, mulberry32, hash32 } from './noise.js';

const C = {
  stone: rgb(0xe8dcc0), sand: rgb(0xe8cf95), trim: rgb(0xfffaf0), gold: rgb(0xffd23c), concrete: rgb(0xb4b4bc), conDark: rgb(0x78788a),
  white: rgb(0xf0f4ff), ivory: rgb(0xf0e6d0), steel: rgb(0xb0b0c8), red: rgb(0xff2a2a), lamp: rgb(0xfff0b0), screen: rgb(0x5ce1ff),
};
const DIRT = [1, 0, 0, 1];
// the entrance tunnels (metres): half the width, the side walls' height, how
// much higher the crown of the vault is, how far they stand out from the wall
export const TUNNEL = { half: 6, wall: 7, rise: 3.5, out: 12, thick: 0.8 };
// how high the vault's opening is at `l` metres from the tunnel's middle (0: outside it)
const vaultH = (l) => Math.abs(l) >= TUNNEL.half ? 0 : TUNNEL.wall + TUNNEL.rise * Math.sqrt(1 - (l / TUNNEL.half) ** 2);
const CROWD = [0xff3b3b, 0x3d8bff, 0xffd23c, 0x3cff7a, 0xff4fd8, 0xf0f0f4, 0xff8a00, 0x00e5ff, 0xb04dff].map(rgb);
const WALL = { neoclassical: C.stone, beaux: C.stone, gothic: C.sand, deco: C.ivory, brutalist: C.concrete, modernist: C.white };

// people on a tier: a short line each in a bright colour, every `gap` metres
function crowd(b, pts, y, rnd, gap = 0.9) {
  for (let i = 0; i < pts.length - 1; i++) {
    const [ax, az] = pts[i], [bx, bz] = pts[i + 1], L = Math.hypot(bx - ax, bz - az);
    for (let d = rnd() * gap; d < L; d += gap) {
      if (rnd() < 0.12) continue;                                   // an empty seat
      const t = d / L, x = lerp(ax, bx, t), z = lerp(az, bz, t), h = 0.75 + rnd() * 0.25;
      b.line([x, y, z], [x, y + h, z], CROWD[Math.floor(rnd() * CROWD.length)]);
    }
  }
}

// ---------------------------------------------------------------- robot pit
export function buildPit(world, b, out, p, ax, az, bx, bz, front) {
  const cx = (ax + bx) / 2, cz = (az + bz) / 2, R = Math.min(bx - ax, bz - az) / 2 - 1;
  const y = world.height(cx, cz), rnd = mulberry32(hash32(p.bx, p.bz, 6161));
  const floorR = 6.5, wallH = 8.5, tiers = 6;
  // which way is the street: the entrance faces it, the zombie gate opposite
  const ang = { n: -Math.PI / 2, s: Math.PI / 2, w: Math.PI, e: 0 }[front];
  const n = 32, inGap = (a) => Math.abs(Math.atan2(Math.sin(a - ang), Math.cos(a - ang))) < 0.22;
  const ring = (r, k) => [cx + Math.cos(k / n * Math.PI * 2) * r, cz + Math.sin(k / n * Math.PI * 2) * r];
  // the outer wall: a ring of pieces with arched openings, the entrance gap kept
  for (let k = 0; k < n; k++) {
    const am = (k + 0.5) / n * Math.PI * 2;
    if (inGap(am)) continue;
    const [x0, z0] = ring(R, k), [x1, z1] = ring(R, k + 1);
    const lo = [[x0, y - 0.5, z0], [x1, y - 0.5, z1]], hi = [[x0, y + wallH, z0], [x1, y + wallH, z1]];
    b.line(lo[0], lo[1], C.stone); b.line(hi[0], hi[1], C.stone); b.line(lo[0], hi[0], C.stone);
    b.quad(lo[0], lo[1], hi[1], hi[0]);
    // an arch in every other piece
    if (k % 2 === 0) {
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2, ox = (x1 - x0) * 0.3, oz = (z1 - z0) * 0.3;
      const nx = Math.cos(am) * 0.05, nz = Math.sin(am) * 0.05;
      let prev = [mx - ox + nx, y + 3.2, mz - oz + nz];
      b.line([mx - ox + nx, y, mz - oz + nz], prev, C.sand); b.line([mx + ox + nx, y, mz + oz + nz], [mx + ox + nx, y + 3.2, mz + oz + nz], C.sand);
      for (let i = 1; i <= 6; i++) { const t = Math.PI * (1 - i / 6), q = [mx + ox * Math.cos(t) + nx, y + 3.2 + Math.sin(t) * 1.4, mz + oz * Math.cos(t) + nz]; b.line(prev, q, C.sand); prev = q; }
    }
    out.colliders.push({ x0: Math.min(x0, x1) - 0.4, z0: Math.min(z0, z1) - 0.4, x1: Math.max(x0, x1) + 0.4, z1: Math.max(z0, z1) + 0.4, top: y + wallH });
  }
  // the bowl: six tiers stepping up and out, a crowd on each
  for (let t = 0; t < tiers; t++) {
    const r0 = floorR + 1.5 + t * (R - floorR - 2) / tiers, r1 = floorR + 1.5 + (t + 1) * (R - floorR - 2) / tiers, h = 1.2 + t * 1.1;
    for (let k = 0; k < n; k++) {
      const am = (k + 0.5) / n * Math.PI * 2;
      if (inGap(am)) continue;
      const a0 = ring(r0, k), a1 = ring(r0, k + 1), b0 = ring(r1, k), b1 = ring(r1, k + 1);
      b.quad([a0[0], y + h, a0[1]], [a1[0], y + h, a1[1]], [b1[0], y + h, b1[1]], [b0[0], y + h, b0[1]]);
      b.quad([a0[0], y + h - 1.1, a0[1]], [a1[0], y + h - 1.1, a1[1]], [a1[0], y + h, a1[1]], [a0[0], y + h, a0[1]]);
      b.line([a0[0], y + h, a0[1]], [a1[0], y + h, a1[1]], C.stone);
      crowd(b, [ring((r0 + r1) / 2, k), ring((r0 + r1) / 2, k + 1)], y + h, rnd);
    }
  }
  // the floor: sand behind a low wall, the zombie gate opposite the way in
  b.decals(true); b.mat = DIRT;
  const fl = circlePoly(cx, cz, floorR + 1.5, 20);
  for (let i = 0; i < 20; i++) b.tri([cx, y + 0.1, cz], [fl[i][0], y + 0.1, fl[i][1]], [fl[(i + 1) % 20][0], y + 0.1, fl[(i + 1) % 20][1]]);
  b.mat = SURF.NONE; b.decals(false);
  b.ring(circlePoly(cx, cz, floorR + 1.5, 20).map(([x, z]) => [x, y + 1.2, z]), C.trim);
  const gx = cx - Math.cos(ang) * (floorR + 1.5), gz = cz - Math.sin(ang) * (floorR + 1.5);
  for (let k = -2; k <= 2; k++) { const px = gx + Math.sin(ang) * k * 0.6, pz = gz - Math.cos(ang) * k * 0.6; b.line([px, y, pz], [px, y + 2.6, pz], C.red); }
  // four floodlights and a neon sign over the way in
  for (let k = 0; k < 4; k++) {
    const a = (k + 0.5) * Math.PI / 2, [x, z] = [cx + Math.cos(a) * (R - 0.5), cz + Math.sin(a) * (R - 0.5)];
    b.line([x, y + wallH, z], [x, y + wallH + 6, z], C.steel);
    b.mat = SURF.LIT; b.box(x - 0.8, y + wallH + 6, z - 0.8, x + 0.8, y + wallH + 7, z + 0.8, C.lamp); b.mat = SURF.NONE;
  }
  const ex = cx + Math.cos(ang) * R, ez = cz + Math.sin(ang) * R, sx = -Math.sin(ang) * 3, sz = Math.cos(ang) * 3;
  b.ring([[ex - sx, y + wallH + 0.5, ez - sz], [ex + sx, y + wallH + 0.5, ez + sz], [ex + sx, y + wallH + 2.5, ez + sz], [ex - sx, y + wallH + 2.5, ez - sz]], rgb(0xff4fd8));
  for (let k = 0; k < 6; k++) { const t = (k + 0.5) / 6 * 2 - 1; b.line([ex + sx * t, y + wallH + 0.8, ez + sz * t], [ex + sx * t, y + wallH + 2.2, ez + sz * t], rgb(0xff4fd8)); }
  out.shows.push({ id: p.id, name: p.name, x: cx, z: cz, y, rx: floorR, rz: floorR, gates: [[gx, gz]], hangars: [[cx + Math.cos(ang) * floorR * 0.7, cz + Math.sin(ang) * floorR * 0.7]], size: 'small' });
}

// ---------------------------------------------------------------- the national arena
export function amphiLayout(T, s, rnd) {
  const style = s.style, col = WALL[style] || C.stone, y = T.y0;
  const cu = s.L / 2, cv = s.D / 2, A = 100, B = 84, H = 46, a = 40, bb = 26, wallT = 5;
  const n = 64, P = (u, h, v) => T.P(u, y + h, v);
  const E = (ra, rb, k) => [cu + Math.cos(k / n * Math.PI * 2) * ra, cv + Math.sin(k / n * Math.PI * 2) * rb];
  // the four entrance tunnels: at the ends of the two axes
  const gate = (k) => [0, n / 4, n / 2, 3 * n / 4].some((g) => Math.abs(k + 0.5 - g) < 1.1 || Math.abs(k + 0.5 - g - n) < 1.1);
  // across a gate, how far a point is from its tunnel's middle line (the gates sit on the axes)
  const lateral = (u, v) => Math.abs(u - cu) * B > Math.abs(v - cv) * A ? v - cv : u - cu;
  // a wall face from (ua, va) to (ub, vb), full height, with the vault cut out of its foot
  const cutFace = (b, ua, va, ub, vb) => {
    for (let i = 0; i < 12; i++) {
      const u0 = lerp(ua, ub, i / 12), v0 = lerp(va, vb, i / 12), u1 = lerp(ua, ub, (i + 1) / 12), v1 = lerp(va, vb, (i + 1) / 12);
      const h0 = vaultH(lateral(u0, v0)) || -0.5, h1 = vaultH(lateral(u1, v1)) || -0.5;
      b.quad(P(u0, h0, v0), P(u1, h1, v1), P(u1, H, v1), P(u0, H, v0));
    }
  };
  const storeys = 4, sh = H / storeys;
  for (let k = 0; k < n; k++) {
    const [u0, v0] = E(A, B, k), [u1, v1] = E(A, B, k + 1), [i0u, i0v] = E(A - wallT, B - wallT, k), [i1u, i1v] = E(A - wallT, B - wallT, k + 1);
    const um = (u0 + u1) / 2, vm = (v0 + v1) / 2, am = (k + 0.5) / n * Math.PI * 2;
    const nu = Math.cos(am) * 0.08, nv = Math.sin(am) * 0.08;               // just outside the wall face
    T.at(um, vm, (b) => {
      // the wall itself: outer face, inner face, the top
      const lo0 = P(u0, -0.5, v0), lo1 = P(u1, -0.5, v1), hi0 = P(u0, H, v0), hi1 = P(u1, H, v1);
      const ti0 = P(i0u, H, i0v), ti1 = P(i1u, H, i1v), bi0 = P(i0u, -0.5, i0v), bi1 = P(i1u, -0.5, i1v);
      if (gate(k)) { cutFace(b, u0, v0, u1, v1); cutFace(b, i0u, i0v, i1u, i1v); b.quad(hi0, hi1, ti1, ti0); }
      else { b.quad(lo0, lo1, hi1, hi0); b.quad(hi0, hi1, ti1, ti0); b.quad(bi1, bi0, ti0, ti1); }
      b.line(hi0, hi1, col); b.line(lo0, lo1, col);
      for (let st = 1; st < storeys; st++) b.line(P(u0 + nu, st * sh, v0 + nv), P(u1 + nu, st * sh, v1 + nv), col);
      // the face of each storey, by style
      const at = (t, h) => P(lerp(u0, u1, t) + nu, h, lerp(v0, v1, t) + nv);
      for (let st = 0; st < storeys; st++) {
        const y0 = st * sh, y1 = y0 + sh;
        if (gate(k) && st === 0) continue;          // the tunnel's mouth is there (below)
        if (style === 'neoclassical' || style === 'beaux' || style === 'gothic') {
          // an arcade: an arch per bay between half columns
          b.line(at(0, y0), at(0, y1 - 0.6), col);
          const top = y0 + sh * 0.62;
          b.line(at(0.2, y0 + 0.5), at(0.2, top), col); b.line(at(0.8, y0 + 0.5), at(0.8, top), col);
          let prev = at(0.2, top);
          for (let i = 1; i <= 6; i++) {
            const t = i / 6;
            const q = style === 'gothic' ? at(lerp(0.2, 0.8, t), top + (1 - Math.abs(2 * t - 1)) * sh * 0.25) : at(0.5 - Math.cos(t * Math.PI) * 0.3, top + Math.sin(t * Math.PI) * sh * 0.18);
            b.line(prev, q, col); prev = q;
          }
          if (st === storeys - 1) for (let t = 0.1; t < 1; t += 0.3) b.line(at(t, y1 - 2.5), at(t + 0.15, y1 - 2.5), col);   // attic windows
        } else if (style === 'deco') {
          for (const t of [0, 0.5]) b.line(at(t, y0), at(t, y1), col);
          b.line(at(0.12, y0 + 1), at(0.12, y1 - 1), col); b.line(at(0.38, y0 + 1), at(0.38, y1 - 1), col);
          b.line(at(0.62, y0 + 1), at(0.62, y1 - 1), col); b.line(at(0.88, y0 + 1), at(0.88, y1 - 1), col);
          if (st === storeys - 1) b.line(at(0, y1 - 0.8), at(1, y1 - 0.8), C.gold);
        } else if (style === 'brutalist') {
          // raking buttresses: a concrete fin leaning out from the wall
          if (st === 0) { b.beam(P(u0, 0, v0), P(u0 + Math.cos(am) * 6, 0, v0 + Math.sin(am) * 6), 1.2, C.concrete); b.beam(P(u0 + Math.cos(am) * 6, 0, v0 + Math.sin(am) * 6), P(u0, H - 4, v0), 1.0, C.concrete); }
          b.line(at(0, y1 - 0.4), at(1, y1 - 0.4), C.conDark);
          for (let t = 0.2; t < 0.9; t += 0.3) b.line(at(t, y0 + 2), at(t, y1 - 2), C.conDark);
        } else {
          // modernist: white ribs bowing out, glass between
          b.line(at(0, y0), at(0, y1), C.white);
          if (st === 1) { b.mat = SURF.LIT; b.quad(at(0.08, y0 + 2), at(0.92, y0 + 2), at(0.92, y0 + 4), at(0.08, y0 + 4)); b.mat = SURF.NONE; }
        }
      }
      // the rim: flags on poles round the top
      if (k % 4 === 0) {
        const p = P(u0 - nu * 20, H, v0 - nv * 20);
        b.line(p, [p[0], p[1] + 9, p[2]], C.steel);
        const fc = CROWD[k % CROWD.length];
        for (let j = 0; j < 4; j++) b.line([p[0], p[1] + 8.6 - j * 0.6, p[2]], [p[0] + Math.cos(am + 1.6) * 3, p[1] + 8.4 - j * 0.6, p[2] + Math.sin(am + 1.6) * 3], fc);
      }
      // modernist: the floating roof ring over the stands, on outrigger beams
      if (style === 'modernist') {
        const [r0u, r0v] = E(A + 6, B + 6, k), [r1u, r1v] = E(A + 6, B + 6, k + 1), [q0u, q0v] = E(A - 30, B - 26, k), [q1u, q1v] = E(A - 30, B - 26, k + 1);
        const roof = [P(r0u, H + 6, r0v), P(r1u, H + 6, r1v), P(q1u, H + 2, q1v), P(q0u, H + 2, q0v)];
        b.ring(roof, C.white); b.quad(...roof);
        if (k % 2 === 0) b.beam(P(u0, H, v0), P(r0u, H + 6, r0v), 0.6, C.white);
      }
    }, gate(k) ? [] : [T.col(Math.min(u0, u1, i0u, i1u), Math.min(v0, v1, i0v, i1v), Math.max(u0, u1, i0u, i1u), Math.max(v0, v1, i0v, i1v), y + H)]);
  }
  // the entrance tunnels: a short vault out from the wall at each end of the
  // two axes, open at both ends, a lit strip along the crown
  for (const g of [0, 1, 2, 3]) {
    const du = [1, 0, -1, 0][g], dv = [0, 1, 0, -1][g], eu = -dv, ev = du;     // out along the axis; across it
    const R = du ? A : B, s0 = R - wallT - 0.3, s1 = R + TUNNEL.out, w = TUNNEL.half, th = TUNNEL.thick;
    const Q = (sa, l, h) => P(cu + du * sa + eu * l, h, cv + dv * sa + ev * l);
    const top = TUNNEL.wall + TUNNEL.rise + 1.2;
    const sides = [-1, 1].map((sg) => [cu + du * s0 + eu * sg * w, cv + dv * s0 + ev * sg * w, cu + du * s1 + eu * sg * (w + th), cv + dv * s1 + ev * sg * (w + th)]);
    T.at(cu + du * (R + TUNNEL.out / 2), cv + dv * (R + TUNNEL.out / 2), (b) => {
      // the side walls, up to the parapet
      for (const [a0, b0, a1, b1] of sides) { const r = T.aabb(a0, b0, a1, b1); b.box(r.x0, y, r.z0, r.x1, y + top, r.z1, col); }
      // the vault: inside and out, ribs every 3 m
      const arc = [];
      for (let i = 0; i <= 10; i++) { const f = Math.PI * (1 - i / 10); arc.push([Math.cos(f) * w, TUNNEL.wall + Math.sin(f) * TUNNEL.rise]); }
      for (let i = 0; i < 10; i++) {
        const [la, ha] = arc[i], [lb, hb] = arc[i + 1];
        b.quad(Q(s0, la, ha), Q(s0, lb, hb), Q(s1, lb, hb), Q(s1, la, ha));
        for (let sa = s0 + 1.5; sa < s1; sa += 3) b.line(Q(sa, la, ha), Q(sa, lb, hb), col);
      }
      for (const [l] of [[-w], [w]]) b.line(Q(s0, l, TUNNEL.wall), Q(s1, l, TUNNEL.wall), col);
      // the roof over it and the facade above the mouth (between the vault and the parapet)
      b.quad(Q(s0, -w - th, top), Q(s0, w + th, top), Q(s1, w + th, top), Q(s1, -w - th, top));
      for (let i = 0; i < 10; i++) {
        const [la, ha] = arc[i], [lb, hb] = arc[i + 1];
        b.quad(Q(s1, la, ha), Q(s1, lb, hb), Q(s1, lb, top), Q(s1, la, top));
      }
      b.quad(Q(s1, -w - th, TUNNEL.wall), Q(s1, -w, TUNNEL.wall), Q(s1, -w, top), Q(s1, -w - th, top));
      b.quad(Q(s1, w, TUNNEL.wall), Q(s1, w + th, TUNNEL.wall), Q(s1, w + th, top), Q(s1, w, top));
      // the mouth outlined in gold, a keystone, the parapet's edge
      for (let i = 0; i < 10; i++) b.line(Q(s1 + 0.05, ...arc[i]), Q(s1 + 0.05, ...arc[i + 1]), C.gold);
      for (const l of [-w, w]) b.line(Q(s1 + 0.05, l, 0), Q(s1 + 0.05, l, TUNNEL.wall), C.gold);
      b.ring([Q(s1 + 0.06, -0.7, TUNNEL.wall + TUNNEL.rise - 0.3), Q(s1 + 0.06, 0.7, TUNNEL.wall + TUNNEL.rise - 0.3), Q(s1 + 0.06, 0.9, top - 0.2), Q(s1 + 0.06, -0.9, top - 0.2)], C.gold);
      b.line(Q(s1 + 0.05, -w - th, top), Q(s1 + 0.05, w + th, top), col);
      b.line(Q(s1 + 0.05, -w - th, top - 0.6), Q(s1 + 0.05, w + th, top - 0.6), col);
      // lit inside: a strip along the crown, a lamp each side of the mouth
      b.mat = SURF.LIT;
      b.quad(Q(s0, -0.6, TUNNEL.wall + TUNNEL.rise - 0.05), Q(s0, 0.6, TUNNEL.wall + TUNNEL.rise - 0.05), Q(s1, 0.6, TUNNEL.wall + TUNNEL.rise - 0.05), Q(s1, -0.6, TUNNEL.wall + TUNNEL.rise - 0.05));
      for (const l of [-w - th - 0.05, w + th + 0.05]) {
        const ll = l + Math.sign(l) * 0.6;
        b.quad(Q(s1 - 1.2, l, 4.6), Q(s1 - 2.4, l, 4.6), Q(s1 - 2.4, l, 5.8), Q(s1 - 1.2, l, 5.8));
        b.line(Q(s1 - 1.8, l, 4.6), Q(s1 - 1.8, ll, 4.2), C.gold);
      }
      b.mat = SURF.NONE;
    }, sides.map(([a0, b0, a1, b1]) => T.col(a0, b0, a1, b1, y + top)));
  }
  // the bowl: 22 tiers from the floor's wall up to the outer wall, a crowd
  // on every one, aisles of steps every eighth bay, gaps over the tunnels
  const tiers = 22, ya = 4.8, yb = H - 7;
  for (let k = 0; k < n; k++) {
    if (gate(k)) continue;
    const aisle = k % 8 === 0;
    const mid = E((A + a) / 2, (B + bb) / 2, k + 0.5);
    T.at(mid[0], mid[1], (b) => {
      for (let t = 0; t < tiers; t++) {
        const f0 = t / tiers, f1 = (t + 1) / tiers;
        const ra0 = lerp(a + 4, A - wallT, f0), rb0 = lerp(bb + 4, B - wallT, f0), ra1 = lerp(a + 4, A - wallT, f1), rb1 = lerp(bb + 4, B - wallT, f1);
        const h = lerp(ya, yb, f1);
        const p00 = E(ra0, rb0, k), p01 = E(ra0, rb0, k + 1), p10 = E(ra1, rb1, k), p11 = E(ra1, rb1, k + 1);
        b.quad(P(p00[0], h, p00[1]), P(p01[0], h, p01[1]), P(p11[0], h, p11[1]), P(p10[0], h, p10[1]));
        b.quad(P(p00[0], h - (yb - ya) / tiers, p00[1]), P(p01[0], h - (yb - ya) / tiers, p01[1]), P(p01[0], h, p01[1]), P(p00[0], h, p00[1]));
        b.line(P(p00[0], h, p00[1]), P(p01[0], h, p01[1]), col);
        if (aisle) { const q = E((ra0 + ra1) / 2, (rb0 + rb1) / 2, k); b.line(P(q[0], h, q[1]), P(q[0], h + 0.3, q[1]), C.gold); continue; }
        const m0 = E((ra0 + ra1) / 2, (rb0 + rb1) / 2, k), m1 = E((ra0 + ra1) / 2, (rb0 + rb1) / 2, k + 1);
        crowd(b, [T.W(...m0), T.W(...m1)], y + h, rnd);
      }
    }, [T.col(...E(a + 4, bb + 4, k), ...E(A - wallT, B - wallT, k + 1), y + yb)].map((c) => ({ ...c, x0: Math.min(c.x0, c.x1), x1: Math.max(c.x0, c.x1), z0: Math.min(c.z0, c.z1), z1: Math.max(c.z0, c.z1) })));
  }
  // the floor: sand behind a wall, two zombie gates (the long ends), two
  // robot hangars (the long sides)
  T.at(cu, cv, (b) => {
    b.decals(true); b.mat = DIRT;
    const c = P(cu, 0.1, cv);
    for (let k = 0; k < 40; k++) { const [p0u, p0v] = E(a + 4, bb + 4, k * n / 40), [p1u, p1v] = E(a + 4, bb + 4, (k + 1) * n / 40); b.tri(c, P(p0u, 0.1, p0v), P(p1u, 0.1, p1v)); }
    b.mat = SURF.NONE; b.decals(false);
    let prev = null;
    for (let k = 0; k <= n; k++) { const [u, v] = E(a + 4, bb + 4, k); const p = P(u, 4.6, v); if (prev) b.line(prev, p, C.trim); prev = p; }
    for (const sgn of [-1, 1]) {
      // the zombie gates: a portcullis at each end of the floor
      const gu = cu + sgn * (a + 4);
      for (let k = -3; k <= 3; k++) b.line(P(gu, 0, cv + k * 1.2), P(gu, 4.5, cv + k * 1.2), C.red);
      b.line(P(gu, 4.5, cv - 3.6), P(gu, 4.5, cv + 3.6), C.red);
      // the robot hangars: big lit doors in the long sides
      const hv = cv + sgn * (bb + 4);
      b.ring([P(cu - 6, 0, hv), P(cu + 6, 0, hv), P(cu + 6, 4.4, hv), P(cu - 6, 4.4, hv)], C.screen);
      for (let u = cu - 5; u <= cu + 5; u += 2) b.line(P(u, 0, hv), P(u, 4.4, hv), C.screen);
    }
  });
  // the royal box over one hangar, giant screens over the zombie gates,
  // floodlight masts round the rim
  T.at(cu, cv + bb + 14, (b) => {
    const r = T.aabb(cu - 12, cv + bb + 6, cu + 12, cv + bb + 16);
    b.box(r.x0, y + 10, r.z0, r.x1, y + 16, r.z1, col);
    b.mat = SURF.LIT; b.quad(P(cu - 11, 11, cv + bb + 5.95), P(cu + 11, 11, cv + bb + 5.95), P(cu + 11, 15, cv + bb + 5.95), P(cu - 11, 15, cv + bb + 5.95)); b.mat = SURF.NONE;
    const can = [P(cu - 13, 19, cv + bb + 4), P(cu + 13, 19, cv + bb + 4), P(cu + 13, 17, cv + bb + 16), P(cu - 13, 17, cv + bb + 16)];
    b.ring(can, C.gold); b.quad(...can);
    for (const u of [cu - 12, cu + 12]) b.line(P(u, 16, cv + bb + 6), P(u, 19, cv + bb + 4), C.gold);
  });
  for (const sgn of [-1, 1]) {
    const su = cu + sgn * (A - 12);
    T.at(su, cv, (b) => {
      b.mat = SURF.LIT; b.quad(P(su, H - 2, cv - 14), P(su, H - 2, cv + 14), P(su, H + 14, cv + 14), P(su, H + 14, cv - 14)); b.mat = SURF.NONE;
      b.ring([P(su, H - 2, cv - 14), P(su, H - 2, cv + 14), P(su, H + 14, cv + 14), P(su, H + 14, cv - 14)], C.screen);
      for (const v of [cv - 10, cv + 10]) b.beam(P(su + sgn * 2, yb, v), P(su, H - 2, v), 0.6, C.steel);
    });
  }
  for (let k = 0; k < 6; k++) {
    const [u, v] = E(A - 2, B - 2, (k + 0.5) / 6 * n);
    T.at(u, v, (b) => {
      const [x, , z] = P(u, 0, v);
      b.beam([x, y + H, z], [x, y + H + 24, z], 0.8, C.steel, 0.4);
      const lr = T.aabb(u - 4, v - 0.6, u + 4, v + 0.6);
      b.mat = SURF.LIT; b.box(lr.x0, y + H + 24, lr.z0, lr.x1, y + H + 26.5, lr.z1, C.lamp); b.mat = SURF.NONE;
    });
  }
  // the show's stage, for shows.js
  const [fx, fz] = T.W(cu, cv), [gx0, gz0] = T.W(cu - a + 1, cv), [gx1, gz1] = T.W(cu + a - 1, cv), [hx0, hz0] = T.W(cu, cv - bb + 1), [hx1, hz1] = T.W(cu, cv + bb - 1);
  const [ux, uz] = T.W(cu + 1, cv), alongX = Math.abs(ux - fx) > 0.5;
  T.add({ a: [fx, fz], show: { id: `amphi${s.i},${s.j}`, name: s.name, x: fx, z: fz, y, rx: (alongX ? a : bb) - 1, rz: (alongX ? bb : a) - 1, gates: [[gx0, gz0], [gx1, gz1]], hangars: [[hx0, hz0], [hx1, hz1]], size: 'grand' } });
  T.pickup(cu, cv - B - 8, 'repair');
}

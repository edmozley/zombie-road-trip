// The zombies near you, in detail - without paying for the whole horde.
//
// The trick is level of detail. There are hundreds of zombies, each written
// into one line buffer every frame (zombies.js), about 30 lines apiece - far
// away that's all you can see anyway. Only the NEAREST (up to 20, within 32 m;
// let go again past 36 m, so none flickers between the two) get a real body:
// built once, here, as templates of points, solid triangles and seam
// outlines, and each frame only placed on that zombie's bones - like your own
// figure (figure.js). About 400 triangles and 170 lines each, so 20 of them
// cost well under a millisecond and no draw calls of their own (FX buffer).
//
// Rules for how they read:
//  - hunched: the body pitched forward, the head forward and tilted to one
//    side (each zombie its own tilt), the jaw hanging open, eyes that glow
//  - what they're doing shows: chasing, both arms reach for you; wandering,
//    the arms hang and swing
//  - five outfits, picked per zombie: a torn shirt (ribs showing through the
//    rip, one sleeve gone), an office suit and tie, a hospital gown, a hi-vis
//    labourer, a tracksuit - the body stays red, so they still read as zombies
//  - clawed hands; shoes, or bare feet under a gown
import { rgb } from './geo.js';
import { Part, boneFrame } from './figure.js';

export const ZDETAIL = { max: 20, near: 32, far: 36 };
const C = {
  skin: rgb(0xff8a8a), red: rgb(0xff2a2a), dark: rgb(0xb0183a), eye: rgb(0xffe23c), mouth: rgb(0xff4f6a), rib: rgb(0xffd0d0),
  tie: rgb(0xffe23c), collar: rgb(0xffd0d0), gown: rgb(0xff9ab8), hivis: rgb(0xff8a00), band: rgb(0xffe23c), stripe: rgb(0xffffff), shoe: rgb(0xa8a8bc),
};
export const OUTFITS = ['shirt', 'suit', 'gown', 'hivis', 'track'];

// ---- templates (x = the zombie's left, y up, z forward; limbs along y 0..1)
function head() {
  const P = new Part(), n = 8;
  const r = [[0, 0.055, 0.06], [0.04, 0.08, 0.09], [0.11, 0.095, 0.105], [0.18, 0.09, 0.1], [0.23, 0.05, 0.055]].map(([y, rx, rz]) => P.ring(n, y, rx, rz, 0, 0.01));
  P.loft(r, C.skin, [0, 1, 0, 1, 0], 2);
  P.cap(r[4], 0, 0.245, 0.01);
  // the jaw hangs open: a dark mouth and the jaw line under it
  P.path([[-0.035, 0.055, 0.095], [0, 0.035, 0.1], [0.035, 0.055, 0.095], [0, 0.07, 0.1], [-0.035, 0.055, 0.095]], C.mouth);
  P.path([[-0.06, 0.02, 0.07], [0, -0.01, 0.085], [0.06, 0.02, 0.07]], C.skin);
  // eyes that glow, sunk under the brow
  for (const s of [-1, 1]) P.path([[s * 0.02, 0.125, 0.104], [s * 0.05, 0.12, 0.1], [s * 0.045, 0.135, 0.1], [s * 0.02, 0.125, 0.104]], C.eye);
  P.path([[-0.07, 0.145, 0.1], [0.07, 0.145, 0.1]], C.skin);                               // the brow
  return P;
}
// the torso, origin at the hips; each outfit draws its own details
function torso(outfit) {
  const P = new Part(), n = 10;
  const cloth = outfit === 'hivis' ? C.dark : outfit === 'gown' ? C.gown : C.red;
  const rings = [[0, 0.16, 0.1], [0.15, 0.17, 0.11], [0.32, 0.2, 0.12], [0.47, 0.235, 0.11], [0.55, 0.16, 0.09], [0.6, 0.06, 0.055]].map(([y, rx, rz]) => P.ring(n, y, rx, rz));
  P.loft(rings, cloth, [1, 0, 0, 1, 0, 0], 0);
  for (const i of [0, 5]) for (let k = 1; k < 4; k++) P.line(rings[k - 1][i], rings[k][i], cloth);       // side seams
  if (outfit === 'shirt') {
    // torn: a ragged hem and a rip across the chest with the ribs behind it
    P.path([[-0.16, 0.0, 0.0], [-0.1, 0.06, 0.1], [-0.05, -0.02, 0.105], [0.02, 0.07, 0.105], [0.08, 0.0, 0.1], [0.15, 0.05, 0.04]], C.red);
    for (let k = 0; k < 4; k++) { const y = 0.24 + k * 0.05; P.path([[0.02, y, 0.12], [0.13, y - 0.02, 0.108]], C.rib); }
    P.path([[0.0, 0.2, 0.118], [0.16, 0.18, 0.1], [0.15, 0.42, 0.115], [0.02, 0.44, 0.124]], C.red);
  } else if (outfit === 'suit') {
    // lapels down to the button, a white collar and a tie askew
    P.path([[-0.09, 0.56, 0.08], [-0.02, 0.3, 0.12], [0, 0.22, 0.12]], C.collar);
    P.path([[0.09, 0.56, 0.08], [0.02, 0.3, 0.12], [0, 0.22, 0.12]], C.collar);
    P.path([[0, 0.55, 0.095], [0.01, 0.45, 0.125], [0.04, 0.3, 0.125], [0.03, 0.26, 0.124], [0.0, 0.3, 0.124], [0.01, 0.45, 0.125]], C.tie);
    P.path([[-0.17, 0.02, 0.1], [0.17, 0.02, 0.1]], C.red);
  } else if (outfit === 'gown') {
    // a hospital gown down to the knees, tied at the back, open
    const hem = [P.ring(n, 0, 0.17, 0.11), P.ring(n, -0.42, 0.2, 0.14)];
    P.loft(hem, C.gown, [0, 1], 2);
    P.path([[0, 0.5, -0.11], [0.02, 0.45, -0.13], [-0.02, 0.43, -0.13]], C.gown);
    P.path([[0, 0.3, -0.12], [0.03, 0.26, -0.14], [-0.01, 0.24, -0.14]], C.gown);
  } else if (outfit === 'hivis') {
    // a hi-vis vest: orange over the shirt, two reflective bands
    const v = [P.ring(n, 0.05, 0.168, 0.106), P.ring(n, 0.48, 0.235, 0.112)];
    P.loft(v, C.hivis, [1, 1], 0);
    for (const y of [0.18, 0.3]) P.outline(P.ring(n, y, 0.178 + y * 0.12, 0.114), C.band);
  } else {
    // a tracksuit: zipped up, a stripe down each side
    P.path([[0, 0.02, 0.1], [0, 0.32, 0.12], [0, 0.56, 0.09]], C.stripe);
    for (const s of [-1, 1]) P.path([[s * 0.162, 0.0, 0], [s * 0.172, 0.15, 0], [s * 0.2, 0.32, 0], [s * 0.235, 0.47, 0]], C.stripe);
  }
  return P;
}
// a limb: a tapering six-sided tube; `torn` ends a sleeve early in rags
function limb(r0, r1, col, opts = {}) {
  const P = new Part(), n = 6;
  const rings = [P.ring(n, 0, r0, r0), P.ring(n, 0.5, (r0 + r1) / 2, (r0 + r1) / 2), P.ring(n, 1, r1, r1)];
  P.loft(rings, col, [0, 0, 0], 3);
  P.cap(rings[2], 0, 1, 0);
  if (opts.cuff) P.outline(P.ring(n, opts.cuff, (r0 + r1) / 2 + 0.006, (r0 + r1) / 2 + 0.006), opts.cuffCol || col);
  if (opts.stripe) P.path([[r0, 0.02, 0], [r1, 0.98, 0]], opts.stripe);
  return P;
}
// a clawed hand along y from the wrist: a palm and three long, spread fingers
function hand() {
  const P = new Part();
  const w = P.ring(5, 0, 0.035, 0.022), k = P.ring(5, 0.07, 0.042, 0.02);
  P.loft([w, k], C.skin, [0, 1], 0);
  P.cap(k, 0, 0.075, 0);
  for (const x of [-0.03, 0, 0.03]) P.path([[x, 0.07, 0.01], [x * 1.4, 0.12, 0.03], [x * 1.7, 0.15, 0.0]], C.skin);
  P.path([[0.035, 0.02, 0.02], [0.06, 0.06, 0.04]], C.skin);
  return P;
}
// a shoe (or a bare foot, under a gown), toe forward, origin at the ankle
function foot(bare) {
  const P = new Part(), col = bare ? C.skin : C.shoe;
  const r = [P.ring(6, -0.06, 0.05, 0.12, 0, 0.05), P.ring(6, 0.02, 0.045, 0.07, 0, 0.02)];
  P.loft(r, col, [1, 0], 3);
  P.cap(r[0], 0, -0.06, 0.05); P.cap(r[1], 0, 0.02, 0.02);
  return P;
}

// every outfit's parts, built once
const SET = Object.fromEntries(OUTFITS.map((o) => {
  const trousers = o === 'track' ? C.red : C.dark;
  return [o, {
    head: head(), torso: torso(o), hand: hand(), foot: foot(o === 'gown'),
    thigh: limb(0.08, 0.065, o === 'gown' ? C.skin : trousers, { stripe: o === 'track' ? C.stripe : null }),
    shin: limb(0.065, 0.05, o === 'gown' ? C.skin : trousers, { cuff: o === 'gown' ? 0 : 0.9, stripe: o === 'track' ? C.stripe : null }),
    upper: limb(0.06, 0.05, o === 'hivis' ? C.dark : o === 'gown' ? C.gown : C.red),
    // a torn shirt has lost one sleeve: that forearm is bare
    fore: limb(0.05, 0.04, o === 'gown' ? C.skin : o === 'hivis' ? C.dark : C.red, { cuff: 0.9, stripe: o === 'track' ? C.stripe : null }),
    bare: limb(0.045, 0.038, C.skin),
  }];
}));
export const ZOMBIE_SIZE = (() => { let t = 0, l = 0; for (const p of Object.values(SET.shirt)) { t += p.t.length / 3; l += p.l.length / 3; } return [t, l]; })();

// Write one part through tf (zombie-local -> world), recoloured when hit
// (flash: white) or fading (dead)
const _w = [];
function put(f, part, F, tf, k, white) {
  const { O, X, Y, Z } = F, p = part.p;
  for (let i = 0; i < p.length; i++) {
    const [x, y, z] = p[i];
    _w[i] = tf(O[0] + X[0] * x + Y[0] * y + Z[0] * z, O[1] + X[1] * x + Y[1] * y + Z[1] * z, O[2] + X[2] * x + Y[2] * y + Z[2] * z);
  }
  const t = part.t;
  if (k > 0.3) for (let i = 0; i < t.length; i += 3) f.tri(_w[t[i]], _w[t[i + 1]], _w[t[i + 2]]);
  const l = part.l;
  for (let i = 0; i < l.length; i += 3) {
    const a = _w[l[i]], b = _w[l[i + 1]], c = white ? [1, 1, 1] : l[i + 2];
    f.seg(a[0], a[1], a[2], b[0], b[1], b[2], k === 1 ? c : [c[0] * k, c[1] * k, c[2] * k]);
  }
}
// a rigid frame: pitched forward by `a`, rolled sideways by `r`
function rigid(o, a, r = 0) {
  const ca = Math.cos(a), sa = Math.sin(a), cr = Math.cos(r), sr = Math.sin(r);
  return { O: o, X: [cr, sr * ca, sr * sa], Y: [-sr, cr * ca, cr * sa], Z: [0, -sa, ca] };
}

// One zombie in detail. z: its state (zombies.js); its local -> world transform
// is the same as the line version's (yaw, and pitch about the feet when it falls)
export function drawZombie(f, z, fade) {
  const S = SET[z.outfit || 'shirt'];
  const cy = Math.cos(z.yaw), sy = Math.sin(z.yaw), cp = Math.cos(z.pitch), sp = Math.sin(z.pitch);
  const tf = (x, y, zz) => { const y1 = y * cp - zz * sp, z1 = y * sp + zz * cp; return [z.x + x * cy + z1 * sy, z.y + y1, z.z - x * sy + z1 * cy]; };
  const dead = z.state === 'dead', white = z.flash > 0;
  const bob = dead ? 0 : Math.abs(Math.sin(z.phase)) * 0.06, sway = Math.sin(z.phase * 0.5) * 0.08;
  const hip = 0.92 + bob, lean = (z.runner ? 0.32 : 0.2);
  const T = rigid([sway * 0.5, hip, 0], lean, sway * 0.4);
  put(f, S.torso, T, tf, fade, white);
  const at = (x, y) => [T.O[0] + T.X[0] * x + T.Y[0] * y, T.O[1] + T.X[1] * x + T.Y[1] * y, T.O[2] + T.X[2] * x + T.Y[2] * y];
  put(f, S.head, rigid(at(0, 0.6), lean + 0.25, z.tilt || 0.25), tf, fade, white);
  // arms: reaching for you when it's after you, hanging and swinging when it isn't
  const reach = z.state === 'chase', ar = Math.sin(z.phase * 0.7) * 0.08, swing = Math.sin(z.phase) * 0.25;
  for (const s of [1, -1]) {
    const sh = at(s * 0.22, 0.5);
    const hand = reach ? [s * 0.22, hip + 0.42 + ar * s, 0.62 + lean] : [s * 0.27, hip - 0.12, 0.12 + swing * s];
    const el = [(sh[0] + hand[0]) / 2 + s * 0.05, (sh[1] + hand[1]) / 2 - 0.08, (sh[2] + hand[2]) / 2];
    put(f, S.upper, boneFrame(sh, el, s), tf, fade, white);
    const torn = z.outfit === 'shirt' && s < 0;
    put(f, torn ? S.bare : S.fore, boneFrame(el, hand, s), tf, fade, white);
    const d = [hand[0] - el[0], hand[1] - el[1], hand[2] - el[2]], dl = Math.hypot(...d);
    put(f, S.hand, boneFrame(hand, [hand[0] + d[0] / dl, hand[1] + d[1] / dl, hand[2] + d[2] / dl], s), tf, fade, white);
  }
  // legs: the same swing as the line version
  const sw = dead ? 0 : Math.sin(z.phase) * (z.runner ? 0.6 : 0.4);
  for (const [sx, s] of [[-0.12, sw], [0.12, -sw]]) {
    const ky = hip - 0.46 * Math.cos(s), kz = 0.46 * Math.sin(s);
    const fy = Math.max(0.07, ky - 0.44 * Math.cos(Math.max(s, 0) * 0.3)), fz = kz - 0.1;
    put(f, S.thigh, boneFrame([sx, hip, 0], [sx, ky, kz], sx > 0 ? -1 : 1), tf, fade, white);
    put(f, S.shin, boneFrame([sx, ky, kz], [sx, fy, fz], sx > 0 ? -1 : 1), tf, fade, white);
    put(f, S.foot, rigid([sx, fy, fz], -s * 0.3), tf, fade, white);
  }
}

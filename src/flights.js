// Flights: every airport has a DEPARTURES door at the front of its terminal.
// Walk up to it, pick a destination, and you fly there in an airliner - not a
// teleport: pushback from the gate, taxi, take-off, climb up through the
// clouds, cruise above them, descend, land and taxi to the gate at the far
// end. Then you walk out of the terminal there.
//
// Rules:
//  - DESTINATIONS: airports in your own country 15-40 km away (the nearest
//    one to a point 25 km off in each of 8 directions, so they're spread
//    round you, the four nearest of those), your own capital's airport, and
//    the capital airports of the neighbouring countries within 90 km.
//    International flights go to capitals (that's where the government
//    district and the national arena are)
//  - a country's capital airport is the airport nearest its capital city
//  - fares: £40 plus £2 a km, to the nearest £5
//  - RUNWAYS: landing over clear ground first (approachBlock); otherwise used the way that suits the trip - take off pointing towards
//    where you're going, land carrying on the way you came (the wind is light
//    round here; taking off into a westerly turned a 26 km hop into 46 km)
//  - the ROUTE: straight out along the runway for 3 km while climbing, one
//    smooth curve (a Bezier) onto the final approach 6 km out from the other
//    runway, then straight down the glide slope
//  - HEIGHTS: climb at 12%, cruise 900 m above the higher airport with a cloud
//    deck 260 m below you, descend at 6% to the final approach (280 m up,
//    4 km out), then 7% - four degrees, steep but it's a short runway - and
//    never closer to the ground than a few metres a hundred metres out,
//    rising to 30 m (the land round an airport isn't levelled)
//  - TAXIING at a real airliner's 10 m/s (22 mph), pushback at 2.5
//  - SPEEDS: 70 m/s to lift off, 250 m/s (560 mph) cruise - faster on long
//    trips so none takes much over 5 minutes gate to gate - 90 m/s on the
//    final approach, and hard braking on the 540 m runway. Within 8 km of an
//    airport the plane speeds up and slows down gently; beyond that, up above
//    the clouds where nobody can see, twice as hard
//  - the plane only exists while you're on it, drawn into the FX buffer (no
//    draw calls). It leaves from and arrives at each airport's middle stand,
//    which is kept empty for it
import * as THREE from 'three';
import { HIGHWAY } from './world.js';
import { rgb } from './geo.js';
import { mulberry32, hash32, clamp, lerp } from './noise.js';

export const FLIGHT = {
  push: 2.5,         // m/s on the pushback
  taxi: 10,          // m/s on the taxiways (22 mph: a real airliner's taxi speed - Ed: people won't mind)
  turnG: 3,          // m/s/s sideways on the taxiway bends
  lift: 70,          // m/s: the wheels leave the runway
  rollAcc: 7,        // m/s/s down the runway (it's only 540 m long, so a light load)
  airAcc: 2.5, airDec: 2.5,          // near an airport
  highAcc: 5, highDec: 5, near: 8000, // further out than `near`, above the clouds
  brake: 5.0,        // m/s/s after touchdown (reverse thrust and the brakes, hard)
  cruise: 250,       // m/s (560 mph): a real airliner...
  maxCruise: 400,    // ...up to this on long trips (a generous tailwind)
  target: 300,       // seconds, gate to gate, that a trip should not go much over
  approach: 90,      // m/s down the final approach
  touch: 72,         // m/s over the touchdown zone
  climb: 0.12, descent: 0.06, glide: 0.07,
  faf: 4000,         // the final approach starts 4 km out
  high: 900,         // cruise this high above the higher airport
  deck: 260,         // the cloud deck, this far below the cruise
  climbOut: 3000,    // straight ahead after take-off before turning
  board: 4,          // seconds at the gate before the pushback
  ground: 5, air: 40,          // sample spacing (m)
  range: [15000, 40000],       // domestic flights
  abroad: 90000,               // international flights: capitals within this
  fare: (d) => Math.round((40 + 2 * d / 1000) / 5) * 5,
};

// the airport layout this relies on (sites.js airport()): the runway centre
// line, the taxiway, the middle stand's main wheels, the departures door
export const AIRPORT = { runway: 255, taxiway: 185, stand: 129, desk: 44, ends: 20, connector: 40 };

// ---------------------------------------------------------------- the airliner
// One model for the parked ones (baked into chunks) and the one you fly in
// (FX buffer). Q(a, up, sd) gives a world point: a = metres back from the
// nose, up = above the wheels, sd = sideways. b needs ring/line/quad/tri.
export const PLANE = { body: rgb(0xe8f0ff), steel: rgb(0xb0b0c8) };
export function airlinerModel(b, Q, scale, livery, gear = true) {
  const len = 40 * scale, span = 36 * scale, R = 2.3 * scale, hc = 3.4 * scale, C = PLANE.body;
  // fuselage: rings of an 8-sided tube, tapering at both ends
  const rings = [[1.2, 0.35], [4, 0.85], [8, 1], [30, 1], [36, 0.6], [len / scale, 0.15]].map(([a, k]) => [a * scale, k]);
  const ring = (a, k) => Array.from({ length: 8 }, (_, i) => {
    const t = (i / 8) * Math.PI * 2;
    return Q(a, hc + Math.sin(t) * R * k + (a > 30 * scale ? (a - 30 * scale) * 0.12 : 0), Math.cos(t) * R * k);
  });
  let prev = null;
  for (const [a, k] of rings) {
    const r = ring(a, k);
    b.ring(r, C);
    if (prev) for (let i = 0; i < 8; i++) { b.line(prev[i], r[i], C); b.quad(prev[i], prev[(i + 1) % 8], r[(i + 1) % 8], r[i]); }
    prev = r;
  }
  const nose = Q(0, hc - 0.2 * scale, 0), first = ring(rings[0][0], rings[0][1]);
  for (let i = 0; i < 8; i++) { b.line(nose, first[i], C); b.tri(nose, first[i], first[(i + 1) % 8]); }
  // livery stripe + cockpit windows
  b.line(Q(4 * scale, hc + 0.5 * scale, R * 0.95), Q(30 * scale, hc + 0.5 * scale, R * 0.95), livery);
  b.line(Q(4 * scale, hc + 0.5 * scale, -R * 0.95), Q(30 * scale, hc + 0.5 * scale, -R * 0.95), livery);
  // wings (swept)
  for (const sd of [-1, 1]) {
    const w = [Q(13 * scale, hc - 1 * scale, 0), Q(21 * scale, hc - 1 * scale, 0), Q(27 * scale, hc - 0.2 * scale, sd * span / 2), Q(24 * scale, hc - 0.2 * scale, sd * span / 2)];
    b.ring(w, C); b.quad(w[0], w[1], w[2], w[3]);
    // engine nacelle under the wing
    const ea = 15 * scale, es = sd * 7 * scale, er = 1.1 * scale, ey = hc - 2.6 * scale;
    const e0 = Array.from({ length: 6 }, (_, i) => { const t = i / 6 * Math.PI * 2; return Q(ea, ey + Math.sin(t) * er, es + Math.cos(t) * er); });
    const e1 = Array.from({ length: 6 }, (_, i) => { const t = i / 6 * Math.PI * 2; return Q(ea + 5 * scale, ey + Math.sin(t) * er, es + Math.cos(t) * er); });
    b.ring(e0, C); b.ring(e1, C);
    for (let i = 0; i < 6; i += 2) b.line(e0[i], e1[i], C);
    // tailplane
    const t = [Q(35 * scale, hc + 0.6 * scale, 0), Q(39 * scale, hc + 0.8 * scale, 0), Q(40 * scale, hc + 1 * scale, sd * 7 * scale), Q(38 * scale, hc + 1 * scale, sd * 7 * scale)];
    b.ring(t, C); b.quad(t[0], t[1], t[2], t[3]);
  }
  // tail fin in livery colour
  const fin = [Q(31 * scale, hc + 1.5 * scale, 0), Q(39.5 * scale, hc + 1.5 * scale, 0), Q(40 * scale, hc + 9 * scale, 0), Q(36 * scale, hc + 9 * scale, 0)];
  b.ring(fin, livery); b.quad(fin[0], fin[1], fin[2], fin[3]);
  // landing gear
  if (gear) for (const [a, sd] of [[5, 0], [19, -2.5], [19, 2.5]]) b.line(Q(a * scale, 0, sd * scale), Q(a * scale, hc - R * 0.9, sd * scale), PLANE.steel);
}

// ---------------------------------------------------------------- destinations
// the airport nearest (x, z), searching outwards ring by ring up to `cells`
export function nearestAirport(world, x, z, cells) {
  const i0 = Math.floor(x / HIGHWAY), j0 = Math.floor(z / HIGHWAY);
  let best = null, bd = Infinity;
  for (let r = 0; r <= cells; r++) {
    for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) {
      if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue;
      const s = world.siteForCell(i, j);
      if (s && s.type === 'airport') { const d = Math.hypot(s.cx - x, s.cz - z); if (d < bd) { bd = d; best = s; } }
    }
    if (best && bd < r * HIGHWAY) break;          // no further ring can hold a nearer one
  }
  return best;
}

// a country's capital airport (cached on the country)
export function capitalAirport(world, c) {
  if (c._airport !== undefined) return c._airport;
  const cap = world.capitalOf(c);
  c._airport = cap ? nearestAirport(world, cap.s.x, cap.s.z, 8) : null;
  return c._airport;
}

// the six countries round this one (the continents sit on a hex grid whose odd rows are shifted half a step)
function neighbours(world, c) {
  const { I, J } = c, odd = J & 1;
  const cells = [[I - 1, J], [I + 1, J], [I + (odd ? 0 : -1), J - 1], [I + (odd ? 1 : 0), J - 1], [I + (odd ? 0 : -1), J + 1], [I + (odd ? 1 : 0), J + 1]];
  return cells.map(([a, b]) => world.continent(a, b));
}

const COMPASS = ['east', 'south-east', 'south', 'south-west', 'west', 'north-west', 'north', 'north-east'];
// which way (x, z) lies from here, in words (+z is south on the map)
function compass(dx, dz) { return COMPASS[((Math.round(Math.atan2(dz, dx) / (Math.PI / 4)) % 8) + 8) % 8]; }

// Where you can fly from airport A: [{ site, d, fare, abroad, country, way }]
export function destinations(world, A) {
  if (A._dests) return A._dests;
  const home = world.countryAt(A.cx, A.cz), seen = new Set([A]), dom = [], intl = [];
  const entry = (s, abroad, capital = false) => {
    seen.add(s);
    const d = Math.hypot(s.cx - A.cx, s.cz - A.cz);
    return { site: s, d, fare: FLIGHT.fare(d), abroad, capital, country: world.countryAt(s.cx, s.cz), way: compass(s.cx - A.cx, s.cz - A.cz) };
  };
  const turn = mulberry32(hash32(A.i, A.j, world.seed * 5 + 909))() * Math.PI / 4;
  for (let k = 0; k < 8; k++) {
    const a = turn + k * Math.PI / 4, x = A.cx + Math.cos(a) * 25000, z = A.cz + Math.sin(a) * 25000;
    if (world.coast(x, z) < 400 || world.countryAt(x, z) !== home) continue;      // that way is the sea, or abroad
    const s = nearestAirport(world, x, z, 6);
    if (!s || seen.has(s) || world.countryAt(s.cx, s.cz) !== home) continue;
    const d = Math.hypot(s.cx - A.cx, s.cz - A.cz);
    if (d >= FLIGHT.range[0] && d <= FLIGHT.range[1]) dom.push(entry(s, false));
  }
  dom.sort((p, q) => p.d - q.d).splice(4);
  const mine = capitalAirport(world, home);
  if (mine && !seen.has(mine) && Math.hypot(mine.cx - A.cx, mine.cz - A.cz) > FLIGHT.range[0] / 2) dom.push(entry(mine, false, true));
  for (const c of neighbours(world, home)) {
    const s = capitalAirport(world, c);
    if (s && !seen.has(s) && Math.hypot(s.cx - A.cx, s.cz - A.cz) <= FLIGHT.abroad) intl.push(entry(s, true, true));
  }
  intl.sort((p, q) => p.d - q.d).splice(3);
  A._dests = [...dom.sort((p, q) => p.d - q.d), ...intl];
  for (const e of A._dests) e.plan = planFlight(world, A, e.site);
  return A._dests;
}

// ---------------------------------------------------------------- the route
// An airport's frame: W(u, v) -> world, the field height, the runway's axis
function frameOf(world, s) {
  const W = (u, v) => world.siteToWorld(s, u, v);
  const o = W(0, 0), pu = W(1, 0);
  return { s, W, h: s.h0, L: s.L, ux: pu[0] - o[0], uz: pu[1] - o[1] };
}
// Rule: the way along the runway that points along the trip (dx, dz).
// Returns +1 / -1 along the site's u.
function runwayDir(f, dx, dz) { return f.ux * dx + f.uz * dz >= 0 ? 1 : -1; }
// Rule: land over clear ground. How far the land in the last 2 km before
// touchdown pokes up through the glide path, landing along direction ld; the
// way that suits the trip is kept unless it's blocked and the other is less so
// (the land round an airport isn't levelled, and a hill past one end would
// mean a dive onto the runway)
function approachBlock(world, f, ld) {
  const N = AIRPORT, ut = ld > 0 ? N.ends + 6 : f.L - N.ends - 6, [tx, tz] = f.W(ut + ld * 50, N.runway);
  let worst = -Infinity;
  for (let d = 150; d <= 2000; d += 50) worst = Math.max(worst, world.ground(tx - f.ux * ld * d, tz - f.uz * ld * d) - (f.h + FLIGHT.glide * d - 10));
  return worst;
}
function landingDir(world, f, dx, dz) {
  const want = runwayDir(f, dx, dz), a = approachBlock(world, f, want);
  if (a <= 0) return want;
  return approachBlock(world, f, -want) < a ? -want : want;
}

// a polyline with its corners rounded (a quadratic curve from r before each
// corner to r after it), as a dense list of points
function rounded(pts, r) {
  const out = [pts[0]];
  for (let i = 1; i < pts.length - 1; i++) {
    const [a, p, c] = [pts[i - 1], pts[i], pts[i + 1]];
    const la = Math.hypot(p[0] - a[0], p[1] - a[1]), lc = Math.hypot(c[0] - p[0], c[1] - p[1]);
    const t = Math.min(r, la / 2, lc / 2);
    const p0 = [p[0] + (a[0] - p[0]) * t / la, p[1] + (a[1] - p[1]) * t / la];
    const p2 = [p[0] + (c[0] - p[0]) * t / lc, p[1] + (c[1] - p[1]) * t / lc];
    for (let k = 0; k <= 16; k++) {
      const u = k / 16, w0 = (1 - u) * (1 - u), w1 = 2 * u * (1 - u), w2 = u * u;
      out.push([w0 * p0[0] + w1 * p[0] + w2 * p2[0], w0 * p0[1] + w1 * p[1] + w2 * p2[1]]);
    }
  }
  out.push(pts[pts.length - 1]);
  return out;
}
// points every `step` m along a dense polyline (the last one included)
function resample(pts, step) {
  const out = [pts[0]];
  let carry = 0;
  for (let i = 1; i < pts.length; i++) {
    const [ax, az] = pts[i - 1], [bx, bz] = pts[i], L = Math.hypot(bx - ax, bz - az);
    let d = step - carry;
    while (d <= L) { out.push([ax + (bx - ax) * d / L, az + (bz - az) * d / L]); d += step; }
    carry = L - (d - step);
  }
  const last = pts[pts.length - 1], tail = out[out.length - 1];
  if (Math.hypot(last[0] - tail[0], last[1] - tail[1]) > step * 0.3) out.push(last); else out[out.length - 1] = last;
  return out;
}

// The whole trip from gate A to gate B as samples along the path, each with
// its distance s, speed v, height y, time t, heading, pitch and bank
export function planFlight(world, A, B) {
  const a = frameOf(world, A), b = frameOf(world, B), N = AIRPORT;
  const dx = B.cx - A.cx, dz = B.cz - A.cz;
  const td = runwayDir(a, dx, dz), ld = landingDir(world, b, dx, dz);
  const pts = [];                                    // { x, z, kind, rev, h }
  const add = (list, kind, f, rev = false) => {
    for (const [x, z] of list) {
      const p = pts[pts.length - 1];
      if (p && Math.hypot(p.x - x, p.z - z) < 0.5) { p.kind = kind; continue; }     // a join: it takes the new kind (but stays reversed if it was)
      pts.push({ x, z, kind, rev, h: f ? f.h : null });
    }
  };
  const toW = (f, list) => list.map(([u, v]) => f.W(u, v));
  // departure: back off the stand, swing round onto the taxiway, taxi to the
  // end you take off from, line up, roll
  const Lh = a.L / 2, tdir = -td, uc = td > 0 ? N.connector : a.L - N.connector, ue = td > 0 ? a.L - N.ends : N.ends;
  add(toW(a, resample(rounded([[Lh, N.stand], [Lh, N.taxiway], [Lh - tdir * 36, N.taxiway]], 18), FLIGHT.ground)), 'push', a, true);
  const taxi = resample(rounded([[Lh - tdir * 36, N.taxiway], [uc, N.taxiway], [uc, N.runway], [ue, N.runway]], 25), FLIGHT.ground);
  add(toW(a, taxi.filter(([u, v]) => Math.abs(v - N.runway) > 0.01 || Math.abs(u - uc) < 25)), 'taxi', a);
  add(toW(a, taxi.filter(([u, v]) => Math.abs(v - N.runway) <= 0.01 && Math.abs(u - uc) >= 25)), 'roll', a);
  // the air: straight out, the curve, the final approach
  const end = a.W(ue, N.runway), d0 = [a.ux * td, a.uz * td];
  const ut = ld > 0 ? N.ends + 6 : b.L - N.ends - 6, tdu = ut + ld * 50;
  const TD = b.W(tdu, N.runway), dB = [b.ux * ld, b.uz * ld];
  const F = [TD[0] - dB[0] * FLIGHT.faf, TD[1] - dB[1] * FLIGHT.faf];
  const P1 = [end[0] + d0[0] * FLIGHT.climbOut, end[1] + d0[1] * FLIGHT.climbOut];
  const k = Math.max(2500, Math.hypot(F[0] - P1[0], F[1] - P1[1]) * 0.35);
  const C1 = [P1[0] + d0[0] * k, P1[1] + d0[1] * k], C2 = [F[0] - dB[0] * k, F[1] - dB[1] * k];
  const curve = [end];
  for (let i = 0; i <= 600; i++) {
    const t = i / 600, m = 1 - t, w = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
    curve.push([w[0] * P1[0] + w[1] * C1[0] + w[2] * C2[0] + w[3] * F[0], w[0] * P1[1] + w[1] * C1[1] + w[2] * C2[1] + w[3] * F[1]]);
  }
  add(resample(curve, FLIGHT.air), 'air', null);
  add(resample([F, TD], FLIGHT.air / 2), 'final', null);
  // arrival: roll out, off at the far end, along the taxiway, nose-in to the stand
  const ux = ld > 0 ? b.L - N.connector : N.connector;
  const arr = resample(rounded([[tdu, N.runway], [ux, N.runway], [ux, N.taxiway], [b.L / 2, N.taxiway], [b.L / 2, N.stand]], 25), FLIGHT.ground);
  const onRunway = ([u, v]) => Math.abs(v - N.runway) <= 0.01 && Math.abs(u - ux) >= 25;
  add(toW(b, arr.filter(onRunway)), 'land', b);
  add(toW(b, arr.filter((p) => !onRunway(p))), 'in', b);

  measure(pts);
  const plan = { world, pts, A, B, a, b, td, ld, cruiseY: Math.max(a.h, b.h) + FLIGHT.high };
  plan.deckY = plan.cruiseY - FLIGHT.deck;
  plan.tdIndex = pts.findIndex((p) => p.kind === 'land');
  plan.cusp = pts.findIndex((p) => !p.rev) - 1;      // the end of the pushback
  // the fastest cruise you'd need (up to the limit) to get there in time
  let cruise = FLIGHT.cruise;
  speeds(plan, cruise);
  if (plan.total > FLIGHT.target) {
    let lo = cruise, hi = FLIGHT.maxCruise;
    for (let it = 0; it < 8; it++) { const m = (lo + hi) / 2; speeds(plan, m); if (plan.total > FLIGHT.target) lo = m; else hi = m; }
    cruise = hi;
  }
  speeds(plan, cruise);
  plan.cruise = cruise;
  heights(plan);
  attitude(plan);
  return plan;
}

// Distances and headings. A pushback runs backwards (the nose points the
// other way) and takes its heading from the way it came, so the sample where
// it stops - the cusp - still faces the right way
function measure(pts) {
  let s = 0;
  const last = pts.length - 1;
  pts.forEach((p, i) => {
    if (i) s += Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z);
    p.s = s;
    const back = (p.rev && i > 0) || i === last, o = back ? pts[i - 1] : p, q = back ? p : pts[i + 1];
    p.hd = Math.atan2(q.x - o.x, q.z - o.z) + (p.rev ? Math.PI : 0);
  });
  for (let i = 1; i < pts.length; i++) {             // unwrapped, so headings can be blended
    let d = pts[i].hd - pts[i - 1].hd;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    pts[i].hd = pts[i - 1].hd + d;
  }
}

// Autoland (the jet: L). From where the jet is now - position, heading,
// height, speed - one Bezier onto the final approach of the airport's runway,
// down the glide slope, the landing roll, and off onto the taxiway, where it
// stops and hands back to you. The same samples and passes as a flight.
// Rules: the runway is used the way that suits where you're coming from; the
// curve is stretched until it's long enough to come down at 20% (a fighter
// can); from your height it eases onto the glide path (down at 20% at most,
// up at 5%), never closer to the ground than the flight's rule; it flies at
// 200 m/s or more until it has to slow, at 5 m/s/s out of sight of the
// airport (airbrakes) and 2.5 near it.
const LAND = { descent: 0.2, speed: 200 };
export function planLanding(world, from, B) {
  const b = frameOf(world, B), N = AIRPORT;
  const ld = landingDir(world, b, B.cx - from.x, B.cz - from.z);
  const ut = ld > 0 ? N.ends + 6 : b.L - N.ends - 6, tdu = ut + ld * 50;
  const TD = b.W(tdu, N.runway), dB = [b.ux * ld, b.uz * ld];
  const F = [TD[0] - dB[0] * FLIGHT.faf, TD[1] - dB[1] * FLIGHT.faf];
  const P0 = [from.x, from.z], d0 = [Math.sin(from.h), Math.cos(from.h)];
  const fafY = b.h + FLIGHT.glide * FLIGHT.faf, need = Math.max(0, from.y - fafY) / LAND.descent;
  const bez = (k) => {
    const C1 = [P0[0] + d0[0] * k, P0[1] + d0[1] * k], C2 = [F[0] - dB[0] * k, F[1] - dB[1] * k], out = [];
    for (let i = 0; i <= 600; i++) {
      const t = i / 600, m = 1 - t, w = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
      out.push([w[0] * P0[0] + w[1] * C1[0] + w[2] * C2[0] + w[3] * F[0], w[0] * P0[1] + w[1] * C1[1] + w[2] * C2[1] + w[3] * F[1]]);
    }
    let L = 0;
    for (let i = 1; i < out.length; i++) L += Math.hypot(out[i][0] - out[i - 1][0], out[i][1] - out[i - 1][1]);
    return { out, L };
  };
  let k = Math.max(1500, Math.hypot(F[0] - P0[0], F[1] - P0[1]) * 0.35), curve = bez(k);
  for (let it = 0; it < 12 && curve.L < need; it++) { k *= 1.35; curve = bez(k); }
  const pts = [];
  const add = (list, kind, f) => {
    for (const [x, z] of list) {
      const p = pts[pts.length - 1];
      if (p && Math.hypot(p.x - x, p.z - z) < 0.5) { p.kind = kind; continue; }
      pts.push({ x, z, kind, rev: false, h: f ? f.h : null });
    }
  };
  // the curve and the final approach as ONE line, evenly spaced (the smoothing
  // counts samples: a short stub where they joined made a dip)
  const air = resample([...curve.out, TD], FLIGHT.air);
  let left = 0;
  const kinds = air.map((p, i) => { if (i) left += Math.hypot(p[0] - air[i - 1][0], p[1] - air[i - 1][1]); return left; });
  const total = left;
  for (let i = 0; i < air.length; i++) add([air[i]], total - kinds[i] <= FLIGHT.faf + 1 ? 'final' : 'air', null);
  const ux = ld > 0 ? b.L - N.connector : N.connector;
  const arr = resample(rounded([[tdu, N.runway], [ux, N.runway], [ux, N.taxiway]], 25), FLIGHT.ground);
  const onRunway = ([u, v]) => Math.abs(v - N.runway) <= 0.01 && Math.abs(u - ux) >= 25;
  add(arr.filter(onRunway).map(([u, v]) => b.W(u, v)), 'land', b);
  add(arr.filter((p) => !onRunway(p)).map(([u, v]) => b.W(u, v)), 'in', b);
  measure(pts);
  const plan = { world, pts, A: null, B, b, ld, landing: true, startV: Math.max(1, from.v), cusp: -1 };
  plan.tdIndex = pts.findIndex((p) => p.kind === 'land');
  plan.liftIndex = 0;
  speeds(plan, Math.max(from.v, LAND.speed));
  // heights: ease from where you are onto the glide path, clear of the ground
  const std = pts[plan.tdIndex].s;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (i >= plan.tdIndex) { p.y = b.h; continue; }
    const dd = std - p.s;
    const down = b.h + (dd <= FLIGHT.faf ? ramp(dd, FLIGHT.glide) : ramp(FLIGHT.faf, FLIGHT.glide) + (dd - FLIGHT.faf) * LAND.descent);
    p.y = clamp(down, from.y - LAND.descent * p.s, from.y + 0.05 * p.s);
    p.clear = world.ground(p.x, p.z) + Math.min(30, 0.05 * dd, 5 + 0.05 * p.s);
    p.y = Math.max(p.y, p.clear);
  }
  const y0 = pts.map((p) => p.y);
  for (let i = 3; i < plan.tdIndex - 8; i++) {
    let sum = 0, c = 0;
    for (let q = -6; q <= 6; q++) { const j = i + q; if (j >= 0 && j < plan.tdIndex) { sum += y0[j]; c++; } }
    pts[i].y = Math.max(sum / c, pts[i].clear);
  }
  plan.tocIndex = plan.todIndex = 0;
  attitude(plan);
  return plan;
}

// Speeds: each sample's limit (taxi speed and bends, cruise, approach), then
// a forward pass (how fast you can have got there) and a backward pass (how
// fast you can be and still slow down in time), then the times
const ACC = { push: 0.6, taxi: 1, roll: FLIGHT.rollAcc, air: FLIGHT.airAcc, final: FLIGHT.airAcc, land: 1, in: 1 };
const DEC = { push: 0.6, taxi: 1.5, roll: 2, air: FLIGHT.airDec, final: FLIGHT.airDec, land: FLIGHT.brake, in: FLIGHT.brake };
function speeds(plan, cruise) {
  const P = plan.pts, n = P.length;
  // how far each sample is from the nearer runway: out of sight of both, the
  // plane changes speed twice as hard
  let rollEnd = -1;
  for (let i = 0; i < n; i++) if (P[i].kind === 'roll') rollEnd = i;
  const s0 = rollEnd < 0 ? -1e9 : P[rollEnd].s, s1 = P[plan.tdIndex].s;     // (an autoland starts in the air: no runway behind it)
  const far = (p) => (p.kind === 'air' || p.kind === 'final') && Math.min(p.s - s0, s1 - p.s) > FLIGHT.near;
  const acc = (p) => (far(p) ? FLIGHT.highAcc : ACC[p.kind]), dec = (p) => (far(p) ? FLIGHT.highDec : DEC[p.kind]);
  for (let i = 0; i < n; i++) {
    const p = P[i];
    let lim = { push: FLIGHT.push, taxi: FLIGHT.taxi, roll: 120, air: cruise, final: FLIGHT.approach, land: 120, in: FLIGHT.taxi }[p.kind];
    if (p.kind === 'taxi' || p.kind === 'in' || p.kind === 'push') {
      // round the bends at a sensible lick: v = sqrt(sideways g x radius)
      const o = P[Math.max(0, i - 1)], q = P[Math.min(n - 1, i + 1)];
      const turn = Math.abs(Math.atan2(Math.sin(q.hd - o.hd), Math.cos(q.hd - o.hd))), ds = Math.max(0.5, q.s - o.s);
      if (turn > 0.01) lim = Math.min(lim, Math.max(3, Math.sqrt(FLIGHT.turnG * ds / turn)));
    }
    if (i === plan.tdIndex) lim = FLIGHT.touch;
    if (i === 0 || i === n - 1 || i === plan.cusp) lim = 0;
    if (i === 0 && plan.startV) lim = plan.startV;             // an autoland starts at the jet's speed
    p.v = lim;
  }
  for (let i = 1; i < n; i++) { const ds = P[i].s - P[i - 1].s; P[i].v = Math.min(P[i].v, Math.sqrt(P[i - 1].v ** 2 + 2 * acc(P[i]) * ds)); }
  for (let i = n - 2; i >= 0; i--) { const ds = P[i + 1].s - P[i].s; P[i].v = Math.min(P[i].v, Math.sqrt(P[i + 1].v ** 2 + 2 * dec(P[i + 1]) * ds)); }
  let t = 0;
  P[0].t = 0;
  for (let i = 1; i < n; i++) { t += (P[i].s - P[i - 1].s) / Math.max(0.4, (P[i].v + P[i - 1].v) / 2); P[i].t = t; }
  plan.total = t;
}

// Heights: on the ground the field; in the air the lowest of the climb, the
// cruise and the descent (each eased onto the ground at its end), smoothed
function heights(plan) {
  const P = plan.pts, n = P.length, ha = plan.a.h, hb = plan.b.h;
  let lift = P.findIndex((p) => (p.kind === 'roll' || p.kind === 'air') && p.v >= FLIGHT.lift);
  if (lift < 0) lift = P.findIndex((p) => p.kind === 'air');
  plan.liftIndex = lift;
  const sl = P[lift].s, std = P[plan.tdIndex].s;
  const fafY = FLIGHT.glide * FLIGHT.faf;
  for (let i = 0; i < n; i++) {
    const p = P[i];
    if (i < lift) { p.y = ha; continue; }
    if (i >= plan.tdIndex) { p.y = hb; continue; }
    const up = ha + ramp(p.s - sl, FLIGHT.climb), dd = std - p.s;
    const down = hb + (dd <= FLIGHT.faf ? ramp(dd, FLIGHT.glide) : ramp(FLIGHT.faf, FLIGHT.glide) + (dd - FLIGHT.faf) * FLIGHT.descent);
    p.y = Math.min(up, down, plan.cruiseY);
    // Rule: clear of the ground - a few metres 100 m from the wheels, 30 m from 600 m
    p.clear = plan.world.ground(p.x, p.z) + Math.min(30, 0.05 * Math.min(p.s - sl, dd));
    p.y = Math.max(p.y, p.clear);
  }
  // soften the top of the climb and of the descent (only well clear of the ground)
  const y0 = P.map((p) => p.y);
  for (let i = lift; i < plan.tdIndex; i++) {
    if (y0[i] - Math.min(ha, hb) < 60) continue;
    let sum = 0, c = 0;
    for (let k = -6; k <= 6; k++) { const j = i + k; if (j > lift && j < plan.tdIndex) { sum += y0[j]; c++; } }
    P[i].y = Math.max(sum / c, P[i].clear);      // TRAP: smoothing over a hilltop would dip into it - the clearance rule wins
  }
  // the top of the descent: the last sample at the highest you get (the
  // cruise, or on a short hop the top of the climb)
  let top = lift;
  for (let i = lift; i < plan.tdIndex; i++) if (P[i].y >= P[top].y - 1) top = i;
  plan.todIndex = top;
  // and the top of the climb: the first sample that gets there
  plan.tocIndex = P.findIndex((p, i) => i >= lift && p.y >= P[top].y - 1);
}

// a straight slope g, eased in over the first e metres (no kink at the wheels)
const ramp = (d, g, e = 150) => (d <= 0 ? 0 : d < e ? g * d * d / (2 * e) : g * e / 2 + g * (d - e));

// Pitch (the slope, plus the wing's angle of attack in the air, plus the
// rotation just before lift-off) and bank (from how fast you're turning)
function attitude(plan) {
  const P = plan.pts, n = P.length, lift = plan.liftIndex, tdI = plan.tdIndex;
  const raw = P.map((p, i) => {
    const o = P[Math.max(0, i - 1)], q = P[Math.min(n - 1, i + 1)];
    const slope = Math.atan2(q.y - o.y, Math.max(0.5, q.s - o.s));
    let pitch = slope, bank = 0;
    const air = i >= lift && i < tdI;
    if (air) pitch += 0.05;                                     // the wing's angle of attack
    // rotate: the nose comes up over the last 120 m of the roll, and stays up
    if (!air && i < lift && P[lift].s - p.s < 120 && p.kind === 'roll') pitch = 0.08 * (1 - (P[lift].s - p.s) / 120);
    if (air && !plan.landing && p.s - P[lift].s < 300) pitch = Math.max(pitch, 0.08);
    // and after touchdown the nose wheel comes down over 150 m
    if (i >= tdI && p.s - P[tdI].s < 150) pitch = 0.05 * (1 - (p.s - P[tdI].s) / 150);
    if (air) {
      const turn = Math.atan2(Math.sin(q.hd - o.hd), Math.cos(q.hd - o.hd)) / Math.max(1, q.s - o.s);   // radians per metre
      bank = -clamp(Math.atan(p.v * p.v * turn / 9.81), -0.45, 0.45);
    }
    return [pitch, bank];
  });
  for (let i = 0; i < n; i++) {
    let sp = 0, sb = 0, c = 0;
    for (let k = -4; k <= 4; k++) { const j = clamp(i + k, 0, n - 1); sp += raw[j][0]; sb += raw[j][1]; c++; }
    P[i].pitch = i < lift - 30 || i > tdI + 30 ? raw[i][0] : sp / c;
    P[i].bank = sb / c;
  }
}

// ---------------------------------------------------------------- a flight
export const LIVERY = [0xff3b3b, 0x3d8bff, 0xffcc00, 0x8a5cff, 0x3cff7a].map(rgb);
const NAV = { red: [1, 0.15, 0.15], green: [0.2, 1, 0.3], white: [1, 1, 1], trail: [0.85, 0.9, 1] };
export const FLIGHT_CAMS = ['CHASE', 'WINDOW', 'COCKPIT', 'FLYBY'];

export class Flight {
  constructor(world, dest, number) {
    this.world = world;
    this.plan = dest.plan;
    this.dest = dest;
    this.number = number;
    this.livery = LIVERY[number % LIVERY.length];
    this.t = -FLIGHT.board;
    this.i = 0;
    this.pose = { x: 0, y: 0, z: 0, h: 0, pitch: 0, bank: 0, v: 0, agl: 0, gear: true };
    this.phase = 'boarding';
    this.done = false;
    this.fly = null;               // the flyby camera's spot
    this.sample(0);
  }

  // where the plane is at time t (moving along the samples by time)
  sample(t) {
    const P = this.plan.pts, n = P.length;
    if (t <= 0) this.i = 0;
    while (this.i < n - 2 && P[this.i + 1].t <= t) this.i++;
    const p = P[this.i], q = P[this.i + 1], k = clamp((t - p.t) / Math.max(1e-6, q.t - p.t), 0, 1);
    const o = this.pose;
    o.x = lerp(p.x, q.x, k); o.z = lerp(p.z, q.z, k); o.y = lerp(p.y, q.y, k);
    o.h = lerp(p.hd, q.hd, k); o.pitch = lerp(p.pitch, q.pitch, k); o.bank = lerp(p.bank, q.bank, k);
    o.v = t <= 0 ? 0 : lerp(p.v, q.v, k);
    o.s = lerp(p.s, q.s, k);
    o.agl = o.y - this.world.ground(o.x, o.z);
    const air = this.i >= this.plan.liftIndex && this.i < this.plan.tdIndex;
    o.air = air;
    o.gear = !air || o.agl < 250;
    o.kind = p.kind;
  }

  // what's going on, in words (and when it changes, the cabin crew say so)
  phaseNow() {
    const p = this.plan, i = this.i, o = this.pose;
    if (this.t < 0) return 'boarding';
    if (this.t >= p.total) return 'arrived';
    if (o.kind === 'push') return 'pushback';
    if (o.kind === 'taxi') return 'taxiing';
    if (i < p.liftIndex || (o.air && i < p.todIndex && o.y < p.cruiseY - 1 && o.s - p.pts[p.liftIndex].s < 1500)) return 'take-off';
    if (o.air && i < p.tocIndex) return 'climbing';
    if (o.air && i < p.todIndex) return 'cruising';
    if (o.kind === 'final') return 'final approach';
    if (o.air) return 'descending';
    return o.kind === 'land' ? 'landing' : 'taxiing to the gate';
  }

  update(dt) {
    this.t += dt;
    this.sample(this.t);
    const ph = this.phaseNow();
    const changed = ph !== this.phase ? ph : null;
    this.phase = ph;
    if (this.t >= this.plan.total + 2) this.done = true;
    return changed;
  }

  // seconds left until the wheels touch at the other end
  toLanding() { return Math.max(0, this.plan.pts[this.plan.tdIndex].t - this.t); }
  // where to load the world around: the plane, unless it's too high to see the ground
  streamAt() { return this.pose.agl < 520 ? this.pose : null; }

  // the plane's axes: F forward, U up, S its +sd side (both with pitch and bank)
  axes() {
    const { h, pitch: th, bank: ph } = this.pose;
    const F = [Math.sin(h) * Math.cos(th), Math.sin(th), Math.cos(h) * Math.cos(th)];
    const S0 = [Math.cos(h), 0, -Math.sin(h)];
    const U0 = [-Math.sin(th) * Math.sin(h), Math.cos(th), -Math.sin(th) * Math.cos(h)];
    const c = Math.cos(ph), s = Math.sin(ph);
    const S = [S0[0] * c + U0[0] * s, S0[1] * c + U0[1] * s, S0[2] * c + U0[2] * s];
    const U = [U0[0] * c - S0[0] * s, U0[1] * c - S0[1] * s, U0[2] * c - S0[2] * s];
    return { F, U, S };
  }
  // model point -> world (the pose is at the main wheels, 19 m back from the nose)
  Q(ax) {
    const { F, U, S } = ax, o = this.pose;
    return (a, up, sd) => { const f = 19 - a; return [o.x + F[0] * f + U[0] * up + S[0] * sd, o.y + F[1] * f + U[1] * up + S[1] * sd, o.z + F[2] * f + U[2] * up + S[2] * sd]; };
  }

  draw(f, time) {
    const ax = this.axes(), Q = this.Q(ax);
    const ring = (pts, c) => { for (let i = 0; i < pts.length; i++) { const a = pts[i], b = pts[(i + 1) % pts.length]; f.seg(a[0], a[1], a[2], b[0], b[1], b[2], c); } };
    const b = { line: (p, q, c) => f.seg(p[0], p[1], p[2], q[0], q[1], q[2], c), tri: (p, q, r) => f.tri(p, q, r), quad: (p, q, r, s) => f.quad(p, q, r, s), ring };
    airlinerModel(b, Q, 1, this.livery, this.pose.gear);
    // lights: red on the left wingtip, green on the right, a white strobe on the tail
    const star = (p, c, r) => { b.line([p[0] - r, p[1], p[2]], [p[0] + r, p[1], p[2]], c); b.line([p[0], p[1] - r, p[2]], [p[0], p[1] + r, p[2]], c); b.line([p[0], p[1], p[2] - r], [p[0], p[1], p[2] + r], c); };
    star(Q(27, 3.2, 18), NAV.red, 0.6);
    star(Q(27, 3.2, -18), NAV.green, 0.6);
    if (time % 1.2 < 0.12) { star(Q(40, 12.4, 0), NAV.white, 1.4); star(Q(27, 3.2, 18.4), NAV.white, 0.9); star(Q(27, 3.2, -18.4), NAV.white, 0.9); }
    // contrails off the engines, high up in the cold air
    if (this.pose.y > this.plan.deckY + 80) {
      const k = Math.min(1, (this.pose.y - this.plan.deckY - 80) / 200);
      for (const sd of [-7, 7]) {
        let p = Q(20, 0.8, sd);
        for (let j = 1; j <= 6; j++) {
          const q = Q(20 + j * 40, 0.8 + j * 0.4, sd * (1 + j * 0.05)), c = (1 - j / 7) * k;
          b.line(p, q, [NAV.trail[0] * c, NAV.trail[1] * c, NAV.trail[2] * c]);
          p = q;
        }
      }
    }
  }

  // ---- cameras: chase, a window seat over the wing, the cockpit, a flyby
  camera(cam, mode, dt, look, eye, up) {
    const o = this.pose, ax = this.axes(), Q = this.Q(ax);
    const fx = Math.sin(o.h), fz = Math.cos(o.h);
    let cut = false;
    if (mode === 0) {
      // behind and above, steadied: it follows the heading, not the bank
      const back = 55, high = 14;
      eye.set(o.x - fx * back, o.y + high + Math.max(0, -ax.F[1]) * 30, o.z - fz * back);
      look.set(o.x + fx * 8, o.y + 6, o.z + fz * 8);
      up.set(0, 1, 0);
    } else if (mode === 1) {
      // a window seat on the left, just ahead of the wing: looking out, back
      // and down, with the wing a dark shape along the bottom
      const p = Q(10, 4.0, 2.5), q = Q(28, -8, 30);
      eye.set(...p); look.set(...q); up.set(...ax.U);
      cut = true;
    } else if (mode === 2) {
      // the cockpit: up over the flight deck, the nose below you
      const p = Q(5, 6.0, 0), q = Q(-80, 0, 0);
      eye.set(...p); look.set(...q); up.set(...ax.U);
      cut = true;
    } else {
      // a spot ahead and off to one side that the plane flies past; a new one
      // once it's well gone (on the ground: a spot beside the taxiway)
      const ahead = (x, z) => (x - o.x) * fx + (z - o.z) * fz;
      if (!this.fly || ahead(this.fly[0], this.fly[2]) < -Math.max(150, o.v * 3)) {
        const d = Math.max(110, o.v * 3.5), side = o.air ? 60 : 45;
        const x = o.x + fx * d + fz * side, z = o.z + fz * d - fx * side;
        const g = this.world.height(x, z);
        this.fly = [x, Math.max(g + 2, o.air ? o.y - 25 + o.v * 0.05 * Math.sin(this.t) : g + 2), z];
        cut = true;
      }
      eye.set(...this.fly);
      look.set(o.x, o.y + 4, o.z);
      up.set(0, 1, 0);
    }
    const g = this.world.height(eye.x, eye.z) + 1.5;
    if (eye.y < g) eye.y = g;
    if (cut || cam.position.distanceTo(eye) > 80) cam.position.copy(eye);
    else cam.position.lerp(eye, 1 - Math.exp(-dt * 6));
    cam.up.copy(up);
    cam.lookAt(look);
  }
}

// ---------------------------------------------------------------- the desk
// Flights: the departures desks, the board, and the flight you're on
const km = (d) => `${Math.round(d / 1000)} km`;
const mins = (s) => { const m = Math.floor(s / 60), r = Math.round((s % 60) / 10) * 10; return r === 60 ? `${m + 1} min` : r ? `${m} min ${r} s` : `${m} min`; };
export class Flights {
  constructor(world) {
    this.world = world;
    this.flight = null;
    this.open = false;
    this.el = document.getElementById('departures');
    this.listEl = document.getElementById('dep-list');
    this.el.addEventListener('click', (e) => {
      const t = e.target.closest('button');
      if (!t) return;
      if (t.dataset.act === 'close') this.hide();
      if (t.dataset.buy !== undefined) this.buy(+t.dataset.buy);
    });
    this.onBuy = null;
  }

  // the airport whose departures door you're standing at, if any
  deskAt(x, z) {
    const s = this.world.siteAt(x, z);
    if (!s || s.type !== 'airport') return null;
    const [dx, dz] = this.world.siteToWorld(s, s.L / 2, AIRPORT.desk);
    return Math.hypot(dx - x, dz - z) < 4.5 ? s : null;
  }
  // where you come out at an airport: the departures door, facing the car park
  doorOf(s) {
    const [x, z] = this.world.siteToWorld(s, s.L / 2, AIRPORT.desk - 2), [x2, z2] = this.world.siteToWorld(s, s.L / 2, AIRPORT.desk - 3);
    return { x, z, heading: Math.atan2(x2 - x, z2 - z) };
  }

  show(site, inv) {
    this.site = site; this.inv = inv;
    this.dests = destinations(this.world, site);
    this.open = true;
    document.getElementById('dep-name').textContent = site.name;
    this.render();
    this.el.classList.remove('hidden');
  }
  hide() { this.open = false; this.el.classList.add('hidden'); }

  render() {
    let html = '';
    this.dests.forEach((d, i) => {
      const ok = this.inv.cash >= d.fare;
      const where = d.abroad ? `${d.country.name}${d.capital ? ', the capital' : ''}` : d.capital ? `${d.country.name}'s capital` : d.country.name;
      html += `<div class="job flight"><span class="pay">£${d.fare}</span><h3>${i + 1}. ${d.site.name}</h3>
        <p>${where} · ${km(d.d)} ${d.way} · about ${mins(d.plan.total + FLIGHT.board)}</p>
        <p class="fit ${ok ? 'yes' : 'no'}">${ok ? 'Seats available' : `You have £${this.inv.cash}`}</p>
        <button data-buy="${i}"${ok ? '' : ' disabled'}>Fly</button></div>`;
    });
    if (!this.dests.length) html = '<div class="job"><p>No flights today. The runway is full of zombies.</p></div>';
    this.listEl.innerHTML = html;
  }

  key(code) {
    if (code === 'Escape' || code === 'KeyE') this.hide();
    const n = /^Digit(\d)$/.exec(code);
    if (n) this.buy(+n[1] - 1);
  }

  buy(i) {
    const d = this.dests[i];
    if (!d || this.inv.cash < d.fare) return;
    this.inv.cash -= d.fare;
    const number = 100 + (hash32(this.site.i, this.site.j, d.site.i * 7919 + d.site.j) % 900);
    this.flight = new Flight(this.world, d, number);
    this.flight.from = this.site;
    this.hide();
    if (this.onBuy) this.onBuy(this.flight);
  }

  // the line under the HUD while you're flying
  prompt() {
    const f = this.flight, o = f.pose;
    const left = f.toLanding(), mph = Math.round(o.v * 2.237);
    const ft = Math.round(o.y * 3.281 / 100) * 100;          // above the sea, like a real altimeter
    const where = f.phase === 'boarding' ? 'doors closing' : f.phase === 'arrived' ? 'arrived'
      : `${f.phase} · ${mph} mph${o.air ? ` · ${ft.toLocaleString('en-GB')} ft` : ''}${left > 0 ? ` · landing in ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : ''}`;
    return `<b>ZA${f.number}</b> to ${f.dest.site.name} · ${where} · <b>C</b> camera · hold <b>Space</b> to speed up`;
  }
}

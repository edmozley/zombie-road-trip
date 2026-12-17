// The sat nav (N): search everything within 100 km by name, filter by
// category, and pick one - a big arrow on screen points the way, with the
// distance - or teleport there.
//
// Rules:
//  - the index covers 100 km round you: every town and city (and village),
//    and every site - airports, golf clubs, arenas, racetracks, derbies,
//    estates, government districts, bases, power stations and the rest. It's
//    built a ring of 800 m cells at a time, a few milliseconds a frame,
//    nearest first (about 15 s to reach 100 km; the list fills in as it goes);
//    open sea far from land is skipped
//  - nearby things only the loaded world knows - petrol stations, gun shops,
//    compounds, robot pits, stations, harbours, forts - come from NEARBY
//  - TELEPORT never lands you anywhere daft (safeSpot): you arrive on a road
//    - a site's gate, a town's central crossroads - on dry land, outside every
//    building, never on a roof; if that spot fails, the nearest point along
//    the highways that passes. If you're in a vehicle it comes with you, on
//    its wheels (a plane or helicopter set down on the road); on foot, you go
//    alone and your vehicle stays where you left it
//  - the PREVIEW shows what the place you've picked actually looks like: the
//    world is a pure function of the seed, so its chunks can be built
//    anywhere, any time - a second, small ChunkManager builds the ground
//    round the place (a few milliseconds a frame, nearest first) into its own
//    scene, and its own little renderer circles it from the air. Nothing of
//    it touches the world you're in; it's all thrown away when you close
import * as THREE from 'three';
import { HIGHWAY, CHUNK } from './world.js';
import { resortFor } from './skiplan.js';
import { ChunkManager } from './chunks.js';

export const NAV = { radius: 100000, budget: 3, rings: 126 };
export const CATS = [
  ['all', 'All'], ['towns', 'Towns'], ['airport', 'Airports'], ['golf', 'Golf'], ['ski', 'Skiing'], ['robots', 'Robots v zombies'], ['racing', 'Racing'],
  ['estate', 'Estates'], ['gov', 'Capitals'], ['military', 'Military'], ['industry', 'Industry'], ['nearby', 'Nearby'],
];
const CAT_OF = {
  city: 'towns', town: 'towns', village: 'towns', airport: 'airport', golf: 'golf', ski: 'ski', amphi: 'robots', pit: 'robots', race: 'racing', derby: 'racing',
  estate: 'estate', gov: 'gov', military: 'military', fort: 'military', navy: 'military', power: 'industry', solar: 'industry', wind: 'industry', spaceport: 'industry',
};
const KIND = {
  city: 'city', town: 'town', village: 'village', airport: 'airport', golf: 'golf club', amphi: 'national arena', pit: 'robot pit', race: 'racetrack', derby: 'derby stadium',
  estate: 'estate', gov: 'government', military: 'army base', fort: 'fort', navy: 'naval base', power: 'power station', solar: 'solar farm', wind: 'wind farm', spaceport: 'spaceport',
  petrol: 'petrol', guns: 'gun shop', compound: 'compound', depot: 'food depot', rail: 'station', boats: 'boatyard', harbour: 'harbour', view: 'viewpoint', car: 'your vehicle',
};
const km = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// A site's gate: the end of its access road (what NEARBY navigates to), and
// the way you'd face driving in
export function siteGate(s) {
  const a = s.access, g = a.dir > 0 ? a.b : a.a;
  return { x: a.vertical ? a.c : g, z: a.vertical ? g : a.c, heading: a.vertical ? (a.dir > 0 ? 0 : Math.PI) : (a.dir > 0 ? Math.PI / 2 : -Math.PI / 2) };
}

// Rule: arrive somewhere sensible. Dry land (not the sea, not a river), not
// inside anything (a building, a wall, a parked vehicle), not on a roof; and
// if (x, z) won't do, the nearest point along the two highways through the
// nearest crossroads that will (roads have nothing built on them). The chunks
// round (x, z) must be loaded first (the caller does it).
export function safeSpot(world, chunks, x, z, heading = 0) {
  const ok = (px, pz) => {
    if (world.coast(px, pz) < 10 || world.wet(px, pz, 2)) return false;
    const g = world.height(px, pz);
    for (const [dx, dz] of [[0, 0], [1.5, 0], [-1.5, 0], [0, 1.5], [0, -1.5]]) if (chunks.blocked(px + dx, pz + dz)) return false;
    return chunks.floorAt(px, pz, g + 200) <= g + 0.5;
  };
  if (ok(x, z)) return { x, z, heading, moved: false };
  const X0 = Math.round(x / HIGHWAY) * HIGHWAY, Z0 = Math.round(z / HIGHWAY) * HIGHWAY;
  for (let d = 0; d <= 1600; d += 10) {
    for (const [px, pz, h] of [[X0 + 3, z + d, 0], [X0 + 3, z - d, Math.PI], [x + d, Z0 - 3, Math.PI / 2], [x - d, Z0 - 3, -Math.PI / 2], [X0 + 3, Z0 + d, 0], [X0 + d, Z0 - 3, Math.PI / 2]]) {
      if (ok(px, pz)) return { x: px, z: pz, heading: h, moved: true };
    }
  }
  return { x, z, heading, moved: false };
}

// the nearest site of a type round (x, z), searching out ring by ring
export function nearestSite(world, type, x, z, cells = 40) {
  const i0 = Math.floor(x / HIGHWAY), j0 = Math.floor(z / HIGHWAY);
  let best = null, bd = Infinity;
  for (let r = 0; r <= cells; r++) {
    for (let i = i0 - r; i <= i0 + r; i++) for (let j = j0 - r; j <= j0 + r; j++) {
      if (Math.max(Math.abs(i - i0), Math.abs(j - j0)) !== r) continue;
      const s = world.siteForCell(i, j);
      if (s && s.type === type) { const d = Math.hypot(s.cx - x, s.cz - z); if (d < bd) { bd = d; best = s; } }
    }
    if (best && bd < r * HIGHWAY) break;
  }
  return best;
}

export class SatNav {
  constructor(world, hud) {
    this.world = world;
    this.hud = hud;
    this.entries = new Map();      // id -> entry
    this.scan = null;
    this.open = false;
    this.cat = 'all';
    this.sel = 0;
    this.rows = [];
    this.onTeleport = null;        // main.js moves you
    this.el = document.getElementById('satnav');
    this.q = document.getElementById('nav-q');
    this.listEl = document.getElementById('nav-list');
    this.statusEl = document.getElementById('nav-status');
    const cats = document.getElementById('nav-cats');
    cats.innerHTML = CATS.map(([k, l]) => `<button data-cat="${k}">${l}</button>`).join('');
    cats.addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) { this.cat = b.dataset.cat; this.sel = 0; this.render(); this.q.focus(); } });
    this.q.addEventListener('input', () => { this.sel = 0; this.render(); });
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) { const row = e.target.closest('.nav-row'); if (row) { this.sel = +row.dataset.i; this.render(); } return; }
      if (b.dataset.act === 'close') this.hide();
      if (b.dataset.go !== undefined) this.go(this.rows[+b.dataset.go]);
      if (b.dataset.tp !== undefined) this.teleport(this.rows[+b.dataset.tp]);
    });
  }

  // ---- the index: rings of cells outwards from where you are
  startScan(x, z) {
    this.cx = x; this.cz = z;
    this.scan = this.scanner(Math.floor(x / HIGHWAY), Math.floor(z / HIGHWAY));
    this.scanned = 0;
  }
  *scanner(ci, cj) {
    const w = this.world, capitals = new Set();
    for (let r = 0; r < NAV.rings; r++) {
      for (let i = ci - r; i <= ci + r; i++) for (let j = cj - r; j <= cj + r; j++) {
        if (Math.max(Math.abs(i - ci), Math.abs(j - cj)) !== r) continue;
        const X = i * HIGHWAY, Z = j * HIGHWAY;
        if (w.coast(X + HIGHWAY / 2, Z + HIGHWAY / 2) < -2500) continue;          // open sea
        const st = w.settlementAt(i, j), c = w.countryAt(X, Z);
        if (st) {
          if (c && !capitals.has(c)) { capitals.add(c); const cap = w.capitalOf(c); if (cap) c._capitalName = cap.s.name; }
          const capital = c && c._capitalName === st.name && w.capitalOf(c) && w.capitalOf(c).s === st;
          this.add({ id: `s${i},${j}`, name: st.name, kind: st.kind, x: st.x, z: st.z, arrive: 80, country: c && c.name, capital, size: st.radius * 1.6 });
          // its ski resort: you arrive at the bottom of the lift; the preview looks at the summit
          const ski = resortFor(w, st);
          if (ski) { const L = ski.lift; this.add({ id: ski.id, name: ski.name, kind: 'ski', x: L.A.x - L.ux * 12, z: L.A.z - L.uz * 12, heading: Math.atan2(L.ux, L.uz), arrive: 15, country: c && c.name, cx: ski.top.x, cz: ski.top.z, size: 900 }); }
        }
        const s = w.siteForCell(i, j);
        if (s) { const g = siteGate(s); this.add({ id: `x${i},${j}`, name: s.name, kind: s.type, x: g.x, z: g.z, heading: g.heading, arrive: 30, country: c && c.name, cx: s.cx, cz: s.cz, size: Math.max(s.L, s.D) }); }
      }
      this.radius = r * HIGHWAY;
      yield r;
    }
  }
  add(e) { e.cat = CAT_OF[e.kind] || 'nearby'; e.lower = e.name.toLowerCase(); this.entries.set(e.id, e); }
  // each frame: a few more cells (more while the window is open)
  update(x, z) {
    if (!this.scan || Math.hypot(x - this.cx, z - this.cz) > 30000) this.startScan(x, z);
    const t0 = performance.now(), budget = this.open ? 8 : NAV.budget;
    let n = 0;
    while (performance.now() - t0 < budget) { const r = this.scan.next(); if (r.done) break; n++; }
    if (this.open && n) { this.renderT = (this.renderT || 0) + 1; if (this.renderT % 10 === 0) this.render(); }
    if (this.open) this.statusEl.textContent = this.radius >= NAV.radius ? `${this.entries.size} places within 100 km` : `searching… ${Math.round((this.radius || 0) / 1000)} km out`;
  }

  // ---- the window
  show(pos, skyColour) {
    this.skyColour = skyColour;
    this.pos = pos; this.open = true;
    this.el.classList.remove('hidden');
    this.q.value = ''; this.sel = 0;
    this.render();
    setTimeout(() => this.q.focus(), 0);
  }
  hide() { this.open = false; this.el.classList.add('hidden'); this.q.blur(); if (this.preview) this.preview.clear(); }

  // what's on the list: the index plus what's nearby, filtered, nearest first
  results() {
    const q = this.q.value.trim().toLowerCase(), { x, z } = this.pos, all = [...this.entries.values()];
    for (const p of this.hud.poiAll || []) if (!this.entries.has(p.id)) all.push({ ...p, cat: CAT_OF[p.kind] || 'nearby', lower: p.name.toLowerCase() });
    const out = [];
    for (const e of all) {
      if (this.cat !== 'all' && e.cat !== this.cat) continue;
      if (q && !e.lower.includes(q) && !(KIND[e.kind] || '').includes(q) && !(e.country || '').toLowerCase().includes(q)) continue;
      const d = Math.hypot(e.x - x, e.z - z);
      if (d > NAV.radius) continue;
      out.push([d, e]);
    }
    out.sort((a, b) => a[0] - b[0]);
    return out.slice(0, 80);
  }
  render() {
    if (!this.open) return;
    for (const b of document.querySelectorAll('#nav-cats button')) b.classList.toggle('on', b.dataset.cat === this.cat);
    const res = this.results(), here = this.world.countryAt(this.pos.x, this.pos.z);
    this.rows = res.map(([, e]) => e);
    this.sel = Math.max(0, Math.min(this.sel, this.rows.length - 1));
    const h = this.pos.heading || 0;
    this.listEl.innerHTML = res.length ? res.map(([d, e], i) => {
      const dx = e.x - this.pos.x, dz = e.z - this.pos.z, ang = Math.atan2(-dx * Math.cos(h) + dz * Math.sin(h), dx * Math.sin(h) + dz * Math.cos(h));
      const where = [KIND[e.kind] || e.kind, e.capital ? `capital of ${e.country}` : '', e.country && here && e.country !== here.name ? e.country : ''].filter(Boolean).join(' · ');
      return `<div class="nav-row${i === this.sel ? ' sel' : ''}" data-i="${i}"><span class="dot" style="background:${this.hud.colour(e.kind)}"></span>
        <span class="name">${esc(e.name)}<small>${esc(where)}</small></span><span class="dist">${km(d)}</span>
        <span class="arrow" style="transform:rotate(${ang}rad)">&#9650;</span><button data-go="${i}">Go</button><button data-tp="${i}">Teleport</button></div>`;
    }).join('') : `<div class="nav-empty">${this.radius < NAV.radius ? 'Still searching…' : 'Nothing by that name within 100 km'}</div>`;
    const selRow = this.listEl.querySelector('.nav-row.sel');
    if (selRow) selRow.scrollIntoView({ block: 'nearest' });
    // the preview follows the chosen row
    const e = this.rows[this.sel];
    if (!this.preview) this.preview = new Preview(this.world, document.getElementById('nav-view'));
    this.preview.show(e || null, this.skyColour);
    document.getElementById('nav-view-name').textContent = e ? e.name : '';
  }
  // each frame while open: the preview builds and turns
  tick(dt) { if (this.open && this.preview) this.preview.tick(dt); }
  key(e) {
    if (e.code === 'Escape' || (e.code === 'KeyN' && document.activeElement !== this.q)) { this.hide(); return true; }
    if (e.code === 'ArrowDown') { this.sel++; this.render(); return true; }
    if (e.code === 'ArrowUp') { this.sel = Math.max(0, this.sel - 1); this.render(); return true; }
    if (e.code === 'Tab') { const i = CATS.findIndex(([k]) => k === this.cat); this.cat = CATS[(i + (e.shiftKey ? CATS.length - 1 : 1)) % CATS.length][0]; this.sel = 0; this.render(); return true; }
    if (e.code === 'Enter' || e.code === 'NumpadEnter') { const r = this.rows[this.sel]; if (r) (e.shiftKey ? this.teleport(r) : this.go(r)); return true; }
    return false;                  // anything else is typing
  }
  // Go: the big arrow points there until you arrive
  go(e) {
    if (!e) return;
    this.hud.selected = { id: e.id, name: e.name, kind: e.kind, x: e.x, z: e.z, arrive: e.arrive || 30 };
    this.hud.renderPOI();
    this.hud.message(`Heading for ${e.name}`, 2);
    this.hide();
  }
  teleport(e) {
    if (!e) return;
    this.hide();
    if (this.onTeleport) this.onTeleport(e);
  }
}

// ---- what a place looks like, from the air
class Preview {
  constructor(world, box) {
    this.world = world;
    this.box = box;
    const w = box.clientWidth || 380, h = box.clientHeight || 260;
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(w, h);
    box.prepend(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(0x3c64b0, 200, 900);
    this.cam = new THREE.PerspectiveCamera(50, w / h, 1, 3000);
    this.chunks = new ChunkManager(world, this.scene, 2);
    this.status = box.querySelector('.nav-view-status');
    this.e = null; this.a = 0;
  }
  // a new place: where to look, how far out, how much of the world to build
  show(e, sky) {
    if (!e) { this.e = null; return; }
    if (this.e && this.e.id === e.id) return;
    this.e = e;
    const size = e.size || 60;
    this.cx = e.cx ?? e.x; this.cz = e.cz ?? e.z;
    this.dist = Math.max(110, Math.min(560, size * 0.85));
    this.chunks.radius = Math.max(2, Math.min(4, Math.ceil((size * 0.55 + this.dist * 0.4) / CHUNK)));
    this.a = Math.atan2(e.x - this.cx, e.z - this.cz) || 0.6;        // start looking from the gate side
    if (sky) { this.scene.fog.color.copy(sky); this.renderer.setClearColor(sky); }
    this.scene.fog.near = this.dist * 0.9; this.scene.fog.far = this.dist + this.chunks.radius * CHUNK * 0.9;
    this.cam.far = this.scene.fog.far + 200; this.cam.updateProjectionMatrix();
    this.ready = false;
  }
  tick(dt) {
    if (!this.e) return;
    const left = this.chunks.update(this.cx, this.cz, 6);
    const total = (this.chunks.radius * 2 + 1) ** 2;
    if (this.status) this.status.textContent = left > total * 0.35 ? 'Building the view…' : '';
    this.a += dt * 0.15;
    const g = this.world.height(this.cx, this.cz);
    // small places (a shop, a compound in town) are looked down on steeply, over the rooftops
    const up = (this.e.size || 60) < 200 ? 1.3 : 0.5;
    this.cam.position.set(this.cx + Math.sin(this.a) * this.dist, g + this.dist * up, this.cz + Math.cos(this.a) * this.dist);
    this.cam.lookAt(this.cx, g, this.cz);
    this.renderer.render(this.scene, this.cam);
  }
  // closed: let it all go
  clear() {
    for (const [k, ch] of [...this.chunks.chunks]) this.chunks.unload(k, ch);
    this.e = null;
  }
}

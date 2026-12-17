// HTML overlay: FPS/debug line, place name, dashboard gauges, messages,
// the heading-up minimap (settlements, sites, rivers, highways, stations,
// pickups, zombies) and the NEARBY points-of-interest panel with waypoint
// navigation (Tab / click to select; minimap shows the way and distance).
import { HIGHWAY } from './world.js';
import { resortFor } from './skiplan.js';
import { trackPos as railPos, trainAt, stationDoor } from './rail.js';

const $ = (id) => document.getElementById(id);

// Points of interest: colour + short label per kind
export const POI_COL = {
  city: '#00e5ff', town: '#ff4fd8', village: '#ffe066', petrol: '#33ff66',
  airport: '#00e5ff', spaceport: '#ff8a00', military: '#9acd32', power: '#b04dff', solar: '#3d6bff', wind: '#f0f0ff',
  car: '#ff8a00', guns: '#ff2a2a', compound: '#3cff7a', depot: '#ffcc00', mission: '#ffffff', rail: '#9ab8ff', boats: '#00e5ff', harbour: '#ffcc00', view: '#f0f0ff',
  estate: '#ffd23c', fort: '#d8c8a0', navy: '#5c9dff', gov: '#ffffff', race: '#ff3b3b', derby: '#ff8a00', amphi: '#ff4fd8', pit: '#ff4fd8', golf: '#6aff8a', sos: '#ff3b3b', ski: '#e8f4ff',
};
const POI_LABEL = {
  city: 'city', town: 'town', village: 'village', petrol: 'fuel',
  airport: 'airport', spaceport: 'spaceport', military: 'base', power: 'power', solar: 'solar', wind: 'wind',
  car: 'parked', guns: 'guns', compound: 'compound', depot: 'food', mission: 'job', rail: 'trains', boats: 'boats', harbour: 'harbour', view: 'view',
  estate: 'estate', fort: 'fort', navy: 'navy', gov: 'government', race: 'racing', derby: 'derby', amphi: 'arena', pit: 'robot pit', golf: 'golf', sos: 'help!', ski: 'skiing',
};
const WEAPON_LABEL = { pistol: 'PISTOL', shotgun: 'SHOTGUN', mg: 'MG', grenade: 'GRENADES', laser: 'LASER' };
const AMMO_OF = { pistol: '9mm', shotgun: 'shells', mg: 'rounds', grenade: 'grenades', laser: 'cells' };
const GUN_LABEL = { mg: 'AMMO', heavy: 'AMMO', chain: 'AMMO', cannon: 'SHELLS' };
const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

// Where is (x,z) relative to the car? right/fwd in metres from the driver's
// point of view, and the clockwise screen angle (0 = dead ahead)
export function relative(car, x, z) {
  const dx = x - car.pos.x, dz = z - car.pos.z;
  const s = Math.sin(car.heading), c = Math.cos(car.heading);
  const fwd = dx * s + dz * c, right = -dx * c + dz * s;
  return { fwd, right, dist: Math.hypot(dx, dz), angle: Math.atan2(right, fwd) };
}

export class HUD {
  constructor(world) {
    this.world = world;
    this.poiList = [];          // current nearby list
    this.selected = null;       // the POI we're navigating to
    this.guideWp = null;        // skiing: the way down your run ({ x, z, col, label }) - the big arrow shows it instead, and never arrives
    this.poiT = 0;
    this.listEl = $('poi-list');
    this.wpEl = $('waypoint');
    this.listEl.addEventListener('click', (e) => {
      const row = e.target.closest('.poi-row');
      if (row) this.select(row.dataset.id);
    });
    this.el = {
      fps: $('fps'), debug: $('debug'), place: $('place'),
      speed: $('speed'), fuel: $('fuel-bar'), health: $('health-bar'),
      ammo: $('ammo'), kills: $('kills'), msg: $('msg'),
      bar1: $('bar1-label'), bar2: $('bar2-label'), ammoLabel: $('ammo-label'), cash: $('cash'), unit: $('speed-unit'),
    };
    this.footMode = null;
    this.map = $('minimap');
    this.ctx = this.map.getContext('2d');
    this.msgT = 0;
    this.frames = 0; this.fpsT = 0; this.fps = 0;
    this.lastPlace = '';
    this.placeT = 0;
  }

  message(text, secs = 2) {
    this.el.msg.textContent = text;
    this.el.msg.style.opacity = 1;
    this.msgT = secs;
  }

  update(dt, s) {
    // FPS (averaged over half a second)
    this.frames++; this.fpsT += dt;
    if (this.fpsT >= 0.5) {
      this.fps = Math.round(this.frames / this.fpsT);
      this.frames = 0; this.fpsT = 0;
      this.el.fps.textContent = `${this.fps} FPS`;
      this.el.fps.style.color = this.fps >= 50 ? '#3cff7a' : this.fps >= 30 ? '#ffe23c' : '#ff3b3b';
      this.el.debug.textContent =
        `${s.quality} · view ${s.viewDist}m · chunks ${s.chunks}${s.pending ? ' (+' + s.pending + ')' : ''} · zombies ${s.zombies} · ${s.calls} draw calls`;
    }
    const mph = Math.round(s.car.speed * 2.237);
    this.el.speed.textContent = mph;
    // flying: height above the ground under you, next to the speed
    const v = s.vehicle, alt = !s.onFoot && v.spec.fly ? Math.max(0, Math.round(v.altitude)) : null;
    const unit = alt === null ? 'MPH' : `MPH · ${alt} M UP`;
    if (this.el.unit.textContent !== unit) this.el.unit.textContent = unit;
    // On foot the dashboard shows you: your health, the car's armour (so you
    // know whether it's worth walking back to) and pistol rounds
    if (this.footMode !== s.onFoot) {
      this.footMode = s.onFoot;
      this.el.bar1.textContent = s.onFoot ? 'HEALTH' : 'PETROL';
      this.el.bar2.textContent = s.onFoot ? 'VEHICLE' : 'ARMOUR';
    }
    // on foot: the weapon in your hands and its ammo; in the car: the turret
    if (s.onFoot) {
      const w = WEAPON_LABEL[s.inv.current] || 'GUN', t = AMMO_OF[s.inv.current];
      this.el.ammoLabel.textContent = w;
      this.el.ammo.textContent = s.inv.ammo[t];
    } else {
      this.el.ammoLabel.textContent = GUN_LABEL[s.vehicle.spec.gun] || 'NO GUN';
    }
    this.el.cash.textContent = '£' + s.inv.cash;
    const b1 = s.onFoot ? s.car.health : s.car.fuel, b2 = s.onFoot ? s.vehicle.health : s.car.health;
    this.el.fuel.style.width = b1 + '%';
    this.el.fuel.style.background = s.onFoot ? (b1 < 30 ? '#ff3b3b' : '#3ce8ff') : (b1 < 20 ? '#ff3b3b' : '#ff9a3c');
    this.el.health.style.width = b2 + '%';
    this.el.health.style.background = b2 < 30 ? '#ff3b3b' : '#3cff7a';
    if (!s.onFoot) this.el.ammo.textContent = s.vehicle.spec.gun ? s.car.ammo : '–';
    this.el.kills.textContent = s.kills;

    this.placeT -= dt;
    if (this.placeT <= 0) {
      this.placeT = 0.5;
      const p = this.world.describe(s.car.pos.x, s.car.pos.z);
      if (p !== this.lastPlace) { this.lastPlace = p; this.el.place.textContent = p; this.el.place.classList.remove('flash'); void this.el.place.offsetWidth; this.el.place.classList.add('flash'); }
    }

    if (this.msgT > 0) {
      this.msgT -= dt;
      if (this.msgT <= 0) this.el.msg.style.opacity = 0;
    }
    this.updatePOI(dt, s);
    this.drawMap(s);
  }

  // ---- Points of interest ---------------------------------------------
  gatherPOI(s) {
    const car = s.car, cx = car.pos.x, cz = car.pos.z;
    const ci = Math.floor(cx / HIGHWAY), cj = Math.floor(cz / HIGHWAY);
    const all = [];
    for (let i = ci - 7; i <= ci + 7; i++) {
      for (let j = cj - 7; j <= cj + 7; j++) {
        const st = this.world.settlementAt(i, j);
        if (st) all.push({ id: `s${i},${j}`, name: st.name, kind: st.kind, x: st.x, z: st.z, arrive: 80 });
        // its ski resort, if it has one: to the bottom of the lift
        const ski = st && resortFor(this.world, st);
        if (ski) all.push({ id: ski.id, name: ski.name, kind: 'ski', x: ski.lift.A.x, z: ski.lift.A.z, arrive: 15 });
        const site = this.world.siteForCell(i, j);
        if (site) {
          // navigate to the gate: the end of the access road
          const a = site.access, g = a.dir > 0 ? a.b : a.a;
          all.push({ id: `x${i},${j}`, name: site.name, kind: site.type, x: a.vertical ? a.c : g, z: a.vertical ? g : a.c, arrive: 30 });
        }
      }
    }
    // on foot, your car is the most important place in the world
    if (s.onFoot) all.push({ id: 'car', name: 'Your ' + s.vehicle.spec.name.toLowerCase(), kind: 'car', x: s.vehicle.pos.x, z: s.vehicle.pos.z, arrive: 4 });
    // people in distress (humans.js): someone who needs you
    for (const h of s.sos || []) all.push({ id: h.id, name: 'Survivor needs help', kind: 'sos', x: h.x, z: h.z, arrive: 3 });
    for (const g of s.gunShops) all.push({ id: g.id, name: g.name, kind: 'guns', x: g.x, z: g.z, arrive: 3 });
    for (const p of s.places || []) all.push({ id: p.id, name: p.name, kind: p.type, x: p.x, z: p.z, arrive: 20 });
    for (const y of s.boatyards || []) all.push({ id: y.id, name: 'Boatyard', kind: 'boats', x: y.x, z: y.z, arrive: 8 });
    for (const h of s.harbours || []) all.push({ id: h.id, name: h.name, kind: 'harbour', x: h.x, z: h.z, arrive: 20 });
    for (const c of s.coastal || []) all.push({ id: c.id, name: c.name, kind: c.kind, x: c.x, z: c.z, arrive: c.kind === 'fort' ? 25 : 60 });
    for (const v of s.viewpoints || []) all.push({ id: v.id, name: v.name, kind: 'view', x: v.x, z: v.z, arrive: 10 });
    // railway stations: navigate to the lift door
    for (const L of (s.rail && s.rail.lines) || []) for (const end of [0, 1]) {
      const [x, z] = stationDoor(L, end);
      all.push({ id: L.id + ':' + end, name: L.names[end] + ' station', kind: 'rail', x, z, arrive: 4 });
    }
    for (const p of s.stations) all.push({ id: `p${Math.round(p.x)},${Math.round(p.z)}`, name: 'Petrol station', kind: 'petrol', x: p.x, z: p.z, arrive: 15 });
    for (const p of all) p.dist = Math.hypot(p.x - cx, p.z - cz);
    all.sort((a, b) => a.dist - b.dist);
    this.poiAll = all;            // everything nearby, for the sat nav (satnav.js)
    // a mix: at most the 2 nearest petrol stations, then the closest towns
    // and sites out to ~6km
    let fuel = 0;
    let sosN = 0, guns = 0, havens = 0, depots = 0, trains = 0, yards = 0, ports = 0, views = 0;
    // (people in distress always make the list, nearest first)
    const list = all.filter((p) => p.dist < 6000 && (p.kind !== 'sos' || sosN++ < 2) && (p.kind !== 'petrol' || fuel++ < 2) && (p.kind !== 'guns' || guns++ < 2)
      && (p.kind !== 'compound' || havens++ < 2) && (p.kind !== 'depot' || depots++ < 1) && (p.kind !== 'rail' || trains++ < 1) && (p.kind !== 'boats' || yards++ < 1) && (p.kind !== 'harbour' || ports++ < 1) && (p.kind !== 'view' || views++ < 1)).slice(0, 8);
    // keep a selected car's position live (it can roll), and drop it once you're back in
    if (this.selected && this.selected.kind === 'car') {
      if (!s.onFoot) this.selected = null;
      else { this.selected.x = s.vehicle.pos.x; this.selected.z = s.vehicle.pos.z; }
    }
    // keep the selected place in the list even when it's further away
    if (this.selected && !list.some((p) => p.id === this.selected.id)) list.push(this.selected);
    return list;
  }

  colour(kind) { return POI_COL[kind] || '#ffffff'; }

  select(id) {
    if (this.selected && this.selected.id === id) { this.selected = null; }
    else this.selected = this.poiList.find((p) => p.id === id) || null;
    if (this.selected) this.message(`Heading for ${this.selected.name}`, 1.5);
    this.renderPOI();
  }

  // Tab / Shift+Tab: step through the list
  cyclePOI(dir) {
    if (!this.poiList.length) return;
    let i = this.selected ? this.poiList.findIndex((p) => p.id === this.selected.id) : -1;
    i = (i + dir + this.poiList.length) % this.poiList.length;
    this.select(this.poiList[i].id);
  }

  updatePOI(dt, s) {
    this.poiT -= dt;
    if (this.poiT <= 0) {
      this.poiT = 0.25;
      const list = this.gatherPOI(s);
      const changed = list.map((p) => p.id).join('|') !== this.poiList.map((p) => p.id).join('|');
      this.poiList = list;
      if (changed) this.renderPOI();
    }
    // live distances + arrows (cheap: just text and a transform per row)
    for (const p of this.poiList) {
      const r = relative(s.car, p.x, p.z);
      p.dist = r.dist; p.angle = r.angle;
      if (p.distEl) { p.distEl.textContent = fmtDist(r.dist); p.arrowEl.style.transform = `rotate(${r.angle}rad)`; }
    }
    // skiing: the big arrow points down your run (ski.js guide), over any waypoint
    if (this.guideWp) {
      const g = this.guideWp, r = relative(s.car, g.x, g.z);
      this.wpEl.classList.remove('hidden');
      this.wpEl.innerHTML = `<span class="big-arrow" style="color:${g.col};transform:rotate(${r.angle}rad)">&#9650;</span><span class="wp-name">${g.label}</span>`;
      return;
    }
    // the selected waypoint
    const sel = this.selected;
    if (sel) {
      const r = relative(s.car, sel.x, sel.z);
      if (r.dist < sel.arrive) {
        this.message(`Arrived: ${sel.name}`, 2.5);
        this.selected = null;
        this.renderPOI();
      } else {
        this.wpEl.classList.remove('hidden');
        // the big arrow at the top of the screen: which way, how far, where
        this.wpEl.innerHTML = `<span class="big-arrow" style="color:${POI_COL[sel.kind] || '#fff'};transform:rotate(${r.angle}rad)">&#9650;</span><b>${fmtDist(r.dist)}</b><span class="wp-name">${sel.name}</span>`;
      }
    }
    if (!this.selected) this.wpEl.classList.add('hidden');
  }

  renderPOI() {
    this.listEl.innerHTML = '';
    for (const p of this.poiList) {
      const row = document.createElement('div');
      row.className = 'poi-row' + (this.selected && this.selected.id === p.id ? ' sel' : '');
      row.dataset.id = p.id;
      row.innerHTML = `<span class="dot" style="background:${POI_COL[p.kind]}"></span>` +
        `<span class="name">${p.name}<span class="kind">${POI_LABEL[p.kind]}</span></span>` +
        `<span class="dist"></span><span class="arrow" style="color:${POI_COL[p.kind]}">&#9650;</span>`;
      p.distEl = row.querySelector('.dist');
      p.arrowEl = row.querySelector('.arrow');
      this.listEl.appendChild(row);
    }
  }

  // On the minimap: a dashed line towards the waypoint, a pulsing ring if it's
  // on the map, or an arrow on the rim if it's further away
  drawWaypoint(s, scale) {
    const sel = this.selected;
    if (!sel) return;
    const ctx = this.ctx, W = this.map.width, Hh = this.map.height;
    const r = relative(s.car, sel.x, sel.z);
    let sx = r.right * scale, sy = -r.fwd * scale;
    const R = W / 2 - 9, len = Math.hypot(sx, sy);
    const inside = len < R;
    if (!inside) { sx *= R / len; sy *= R / len; }
    const col = POI_COL[sel.kind];
    ctx.save();
    ctx.translate(W / 2, Hh / 2);
    ctx.strokeStyle = col; ctx.fillStyle = col; ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(sx, sy); ctx.stroke();
    ctx.setLineDash([]);
    if (inside) {
      const pulse = 4 + (performance.now() / 150) % 6;
      ctx.beginPath(); ctx.arc(sx, sy, pulse, 0, Math.PI * 2); ctx.stroke();
      ctx.beginPath(); ctx.arc(sx, sy, 2.5, 0, Math.PI * 2); ctx.fill();
    } else {
      const a = Math.atan2(sy, sx);
      ctx.translate(sx, sy); ctx.rotate(a);
      ctx.beginPath(); ctx.moveTo(8, 0); ctx.lineTo(-4, -6); ctx.lineTo(-4, 6); ctx.closePath(); ctx.fill();
    }
    ctx.restore();
  }

  drawMap(s) {
    const ctx = this.ctx, W = this.map.width, Hh = this.map.height;
    const scale = 0.25;                     // px per metre (map shows ~ +/-360m)
    const cx = s.car.pos.x, cz = s.car.pos.z;
    const rot = s.car.heading;
    ctx.save();
    ctx.fillStyle = 'rgba(0,0,0,0.75)';
    ctx.fillRect(0, 0, W, Hh);
    ctx.translate(W / 2, Hh / 2);
    // heading-up map: rotate so the car always points up
    ctx.rotate(rot - Math.PI);
    const toMap = (x, z) => [(x - cx) * scale, (z - cz) * scale];
    const range = W / scale;

    // settlements
    const i0 = Math.floor((cx - range) / HIGHWAY), i1 = Math.ceil((cx + range) / HIGHWAY);
    const j0 = Math.floor((cz - range) / HIGHWAY), j1 = Math.ceil((cz + range) / HIGHWAY);
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const st = this.world.settlementAt(i, j);
        if (!st) continue;
        const [x, y] = toMap(st.x, st.z);
        ctx.beginPath();
        ctx.arc(x, y, st.radius * 0.8 * scale, 0, Math.PI * 2);
        ctx.fillStyle = st.kind === 'city' ? 'rgba(0,229,255,0.18)' : st.kind === 'town' ? 'rgba(255,79,216,0.16)' : 'rgba(255,224,102,0.14)';
        ctx.fill();
      }
    }
    // industrial sites: outlined, colour-coded; airports show their runway
    const SITE_COL = { airport: '#00e5ff', spaceport: '#ff8a00', military: '#9acd32', power: '#b04dff', solar: '#3d6bff', wind: '#f0f0ff', estate: '#ffd23c', gov: '#ffffff', race: '#ff3b3b', derby: '#ff8a00', amphi: '#ff4fd8', golf: '#6aff8a' };
    ctx.lineWidth = 1.5;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        const st = this.world.siteForCell(i, j);
        if (!st) continue;
        const [ax, ay] = toMap(st.x0, st.z0), [bx, by] = toMap(st.x1, st.z1);
        ctx.strokeStyle = SITE_COL[st.type];
        ctx.fillStyle = SITE_COL[st.type] + '22';
        ctx.beginPath(); ctx.rect(ax, ay, bx - ax, by - ay); ctx.fill(); ctx.stroke();
        if (st.type === 'airport') {
          const [r0x, r0z] = this.world.siteToWorld(st, 20, 255), [r1x, r1z] = this.world.siteToWorld(st, st.L - 20, 255);
          const [p, q] = toMap(r0x, r0z), [p2, q2] = toMap(r1x, r1z);
          ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(p, q); ctx.lineTo(p2, q2); ctx.stroke(); ctx.lineWidth = 1.5;
        }
      }
    }
    // rivers (water cells from loaded chunks, every 10m)
    // open sea: whole chunks of it
    ctx.fillStyle = 'rgba(42,156,255,0.55)';
    const sc = s.seaChunks || [];
    for (let i = 0; i < sc.length; i += 2) {
      const [x, y] = toMap(sc[i] * 100, sc[i + 1] * 100);
      ctx.fillRect(Math.min(x, x + 100 * scale) - 0.5, Math.min(y, y + 100 * scale) - 0.5, 100 * scale + 1, 100 * scale + 1);
    }
    ctx.fillStyle = '#2a9cff';
    for (const arr of s.water) {
      for (let i = 0; i < arr.length; i += 2) {
        const [x, y] = toMap(arr[i], arr[i + 1]);
        ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
      }
    }
    // highways
    ctx.strokeStyle = 'rgba(232,232,240,0.7)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = i0; i <= i1; i++) { const [x] = toMap(i * HIGHWAY, 0); ctx.moveTo(x, -W); ctx.lineTo(x, W); }
    for (let j = j0; j <= j1; j++) { const [, y] = toMap(0, j * HIGHWAY); ctx.moveTo(-W, y); ctx.lineTo(W, y); }
    ctx.stroke();
    // petrol stations
    ctx.fillStyle = '#33ff66';
    for (const st of s.stations) { const [x, y] = toMap(st.x, st.z); ctx.fillRect(x - 3, y - 3, 6, 6); }
    // gun shops: red squares with a white centre
    for (const g of s.gunShops) {
      const [x, y] = toMap(g.x, g.z);
      ctx.fillStyle = '#ff2a2a'; ctx.fillRect(x - 4, y - 4, 8, 8);
      ctx.fillStyle = '#fff'; ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    // pickups
    for (const p of s.pickups) {
      const [x, y] = toMap(p.x, p.z);
      ctx.fillStyle = p.type === 'ammo' ? '#ffe23c' : p.type === 'fuel' ? '#ff7a1a' : '#3cff7a';
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    }
    // zombies
    ctx.fillStyle = '#ff2a2a';
    for (const z of s.zombieList) {
      if (z.state === 'dead') continue;
      const [x, y] = toMap(z.x, z.z);
      ctx.fillRect(x - 1, y - 1, 2, 2);
    }
    // railways: the line, the stations at its ends, and the train on it
    if (s.rail) for (const L of s.rail.lines) {
      const [ax, ay] = toMap(...railPos(L, L.s0)), [bx, by] = toMap(...railPos(L, L.s1));
      ctx.strokeStyle = 'rgba(154,184,255,0.8)'; ctx.lineWidth = 1.5; ctx.setLineDash([6, 3]);
      ctx.beginPath(); ctx.moveTo(ax, ay); ctx.lineTo(bx, by); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#9ab8ff';
      for (const [x, y] of [[ax, ay], [bx, by]]) ctx.fillRect(x - 3, y - 3, 6, 6);
      const st = trainAt(L, s.rail.time), [tx, ty] = toMap(...railPos(L, st.s));
      ctx.fillStyle = '#fff'; ctx.fillRect(tx - 3, ty - 3, 6, 6);
    }
    // boatyards: a cyan anchor-ish diamond on the water's edge
    for (const y of s.boatyards || []) {
      const [x, yy] = toMap(y.x, y.z);
      ctx.strokeStyle = '#00e5ff'; ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(x, yy - 4); ctx.lineTo(x + 4, yy); ctx.lineTo(x, yy + 4); ctx.lineTo(x - 4, yy); ctx.closePath(); ctx.stroke();
    }
    // harbours (a yellow anchor-ish mark) and viewpoints (a white eye)
    // forts (a sandstone star) and naval bases (a blue square)
    for (const c of s.coastal || []) {
      const [x, y] = toMap(c.x, c.z);
      ctx.strokeStyle = POI_COL[c.kind]; ctx.lineWidth = 2; ctx.beginPath();
      if (c.kind === 'fort') for (let k = 0; k <= 8; k++) { const a = k / 8 * Math.PI * 2, r = k % 2 ? 2.5 : 6; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); }
      else ctx.rect(x - 5, y - 5, 10, 10);
      ctx.stroke();
    }
    for (const h of s.harbours || []) { const [x, y] = toMap(h.x, h.z); ctx.strokeStyle = '#ffcc00'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.moveTo(x, y - 4); ctx.lineTo(x, y + 4); ctx.stroke(); }
    for (const v of s.viewpoints || []) { const [x, y] = toMap(v.x, v.z); ctx.strokeStyle = '#f0f0ff'; ctx.lineWidth = 1.5; ctx.beginPath(); ctx.ellipse(x, y, 4, 2.4, 0, 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = '#f0f0ff'; ctx.fillRect(x - 1, y - 1, 2, 2); }
    // compounds (green, walled) and food depots (yellow)
    for (const p of s.places || []) {
      const [x, y] = toMap(p.x, p.z), r = 40 * scale / 2 + 1;
      if (p.type === 'pit') { ctx.strokeStyle = '#ff4fd8'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); continue; }
      ctx.strokeStyle = p.type === 'compound' ? '#3cff7a' : '#ffcc00'; ctx.lineWidth = 2;
      ctx.fillStyle = p.type === 'compound' ? 'rgba(60,255,122,0.35)' : 'rgba(255,204,0,0.35)';
      ctx.beginPath(); ctx.rect(x - r, y - r, r * 2, r * 2); ctx.fill(); ctx.stroke();
    }
    // parked vehicles you could take: small squares in their own colour,
    // helicopters and tanks bigger (they're worth a detour)
    for (const v of s.vehicles) {
      const [x, y] = toMap(v.x, v.z), big = v.type === 'heli' || v.type === 'gunship' || v.type === 'tank';
      ctx.fillStyle = '#' + v.col.toString(16).padStart(6, '0');
      ctx.fillRect(x - (big ? 2.5 : 1.5), y - (big ? 2.5 : 1.5), big ? 5 : 3, big ? 5 : 3);
    }
    // the dragon: a big red diamond, pinned to the edge of the map when it's
    // further off, so you always know which way it's coming from
    if (s.dragon) {
      let [x, y] = toMap(s.dragon.x, s.dragon.z);
      const r = Math.hypot(x, y), edge = W / 2 - 8;
      if (r > edge) { x *= edge / r; y *= edge / r; }
      ctx.fillStyle = (performance.now() / 250 | 0) % 2 ? '#ff2a2a' : '#ffe23c';
      ctx.beginPath(); ctx.moveTo(x, y - 6); ctx.lineTo(x + 6, y); ctx.lineTo(x, y + 6); ctx.lineTo(x - 6, y); ctx.closePath(); ctx.fill();
    }
    // your parked car, when you're on foot
    if (s.onFoot) {
      const [x, y] = toMap(s.vehicle.pos.x, s.vehicle.pos.z);
      ctx.fillStyle = '#ff8a00';
      ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
    }
    ctx.restore();
    this.drawWaypoint(s, scale);
    // you (always centre, pointing up): orange in the car, cyan on foot
    ctx.save();
    ctx.translate(W / 2, Hh / 2);
    ctx.fillStyle = s.onFoot ? '#3ce8ff' : '#ff8a00';
    ctx.beginPath(); ctx.moveTo(0, -7); ctx.lineTo(5, 6); ctx.lineTo(0, 3); ctx.lineTo(-5, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }
}

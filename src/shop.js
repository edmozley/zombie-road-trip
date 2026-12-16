// The gun shop page: a glossy overlay on top of the paused game.
//  - left: the stock list (Buy tab) or what you're carrying (Sell tab)
//  - middle: the selected weapon on a turntable, glowing, slowly turning
//    (drag to spin it). It has its OWN little WebGL renderer, created when
//    the shop opens and thrown away when it closes, so the shop costs the
//    game nothing while you're driving about.
//  - right: the blurb, stat bars, price, and the ammo for it
// Prices and stats come from weapons.js; this file only shows and trades.
import * as THREE from 'three';
import {
  WEAPONS, WEAPON_ORDER, AMMO, SELL_RATE, weaponMesh, owns, sellPrice,
} from './weapons.js';

const $ = (id) => document.getElementById(id);
const money = (n) => '£' + n.toLocaleString('en-GB');

const WELCOME = [
  'Welcome in. No refunds, no questions, no zombies past the door.',
  'Browse all you like. Bite anyone and you\'re barred.',
  'Everything\'s pre-apocalypse prices. Well, nearly.',
  'Mind the step. And the thing on the step.',
  'If it goes bang, I\'ve got it. If it goes moan, shoot it.',
];
const BOUGHT = ['Lovely choice.', 'Treat it nicely.', 'Pleasure doing business.', 'That\'ll sort them out.', 'Cash only. Ta.'];
const SOLD = ['I\'ll give it a good home.', 'Fair enough.', 'No hard feelings.', 'Someone will want that.'];
const pick = (a) => a[Math.floor(Math.random() * a.length)];

export class Shop {
  constructor() {
    this.el = $('shop');
    this.open = false;
    this.tab = 'buy';
    this.sel = 'pistol';
    this.onClose = null;
    this.el.addEventListener('click', (e) => this.click(e));
    this.drag = null;
    const view = $('shop-view');
    view.addEventListener('pointerdown', (e) => { this.drag = { x: e.clientX, v: 0 }; view.setPointerCapture(e.pointerId); });
    view.addEventListener('pointermove', (e) => {
      if (!this.drag) return;
      const dx = e.clientX - this.drag.x; this.drag.x = e.clientX;
      this.spinV = dx * 0.012; if (this.model) this.model.rotation.y += dx * 0.012;
    });
    view.addEventListener('pointerup', () => { this.drag = null; });
  }

  show(info, inv) {
    this.info = info; this.inv = inv; this.open = true;
    this.tab = 'buy';
    this.sel = WEAPON_ORDER.find((id) => !owns(inv, id)) || 'pistol';
    $('shop-name').textContent = info.name;
    this.say(pick(WELCOME));
    this.el.classList.remove('hidden');
    this.startViewer();
    this.render();
  }

  hide() {
    if (!this.open) return;
    this.open = false;
    this.el.classList.add('hidden');
    this.stopViewer();
    if (this.onClose) this.onClose();
  }

  say(text) { $('shop-say').textContent = text; }

  // ---- the list + detail panels ---------------------------------------
  items() {
    if (this.tab === 'buy') return WEAPON_ORDER.map((id) => ({ kind: 'weapon', id }));
    const out = [];
    for (const id of WEAPON_ORDER) if (id !== 'grenade' && this.inv.owned.has(id)) out.push({ kind: 'weapon', id });
    for (const t of Object.keys(AMMO)) if (this.inv.ammo[t] > 0) out.push({ kind: 'ammo', id: t });
    return out;
  }

  render() {
    const inv = this.inv;
    $('shop-cash').textContent = money(inv.cash);
    for (const b of this.el.querySelectorAll('.shop-tab')) b.classList.toggle('on', b.dataset.tab === this.tab);
    const items = this.items();
    if (!items.some((it) => it.id === this.sel)) this.sel = items.length ? items[0].id : null;
    $('shop-list').innerHTML = items.map((it) => {
      if (it.kind === 'ammo') {
        const a = AMMO[it.id];
        return `<button class="shop-item${it.id === this.sel ? ' on' : ''}" data-sel="${it.id}">
          <span class="n">${a.name}</span><span class="p">${inv.ammo[it.id]} left</span></button>`;
      }
      const w = WEAPONS[it.id];
      const have = it.id === 'grenade' ? (inv.ammo.grenades ? `×${inv.ammo.grenades}` : '') : (inv.owned.has(it.id) ? 'Owned' : '');
      const price = this.tab === 'sell' ? money(sellPrice(it.id)) : it.id === 'grenade' ? money(AMMO.grenades.price) : money(w.price);
      return `<button class="shop-item${it.id === this.sel ? ' on' : ''}" data-sel="${it.id}">
        <span class="n">${w.name}</span>${have ? `<span class="badge">${have}</span>` : ''}<span class="p">${price}</span></button>`;
    }).join('') || '<p class="shop-empty">Nothing to sell. Come back with something shiny.</p>';
    this.renderDetail();
  }

  renderDetail() {
    const inv = this.inv, id = this.sel, d = $('shop-detail');
    if (!id) { d.innerHTML = ''; this.setModel(null); return; }
    if (AMMO[id]) {
      // Sell tab: an ammo type
      const a = AMMO[id], n = Math.min(a.pack, inv.ammo[id]);
      const get = Math.max(1, Math.round(a.price * SELL_RATE * n / a.pack));
      d.innerHTML = `<h2>${a.name}</h2><p class="blurb">You're carrying ${inv.ammo[id]}.</p>
        <div class="deal"><span class="big">${money(get)}</span><span>for ${n}</span>
        <button class="act" data-act="sell-ammo" data-id="${id}">Sell</button></div>`;
      this.setModel(id === 'grenades' ? 'grenade' : null);
      return;
    }
    const w = WEAPONS[id], a = AMMO[w.ammo];
    const bar = (label, v, txt) => `<div class="stat"><label>${label}</label><div class="track"><div style="width:${Math.round(v * 100)}%"></div></div><span>${txt}</span></div>`;
    const rate = (1 / w.cooldown).toFixed(w.cooldown < 0.2 ? 0 : 1);
    let html = `<h2>${w.name}</h2><p class="blurb">${w.blurb}</p>
      ${bar('Damage', w.stats.damage, w.kind === 'throw' ? 'kills' : w.kind === 'spread' ? `${w.pellets} pellets` : `${w.damage}${w.head > w.damage ? ` / head ${w.head}` : ''}`)}
      ${bar('Fire rate', w.stats.rate, `${rate}/s`)}
      ${bar('Range', w.stats.range, `${w.range} m`)}
      ${bar('Area', w.stats.area, w.kind === 'throw' ? `${w.radius} m blast` : w.kind === 'beam' ? 'pierces' : w.kind === 'spread' ? 'cone' : 'single')}`;
    if (this.tab === 'buy') {
      if (id !== 'grenade') {
        const has = inv.owned.has(id), poor = inv.cash < w.price;
        html += `<div class="deal"><span class="big">${money(w.price)}</span>
          <button class="act" data-act="buy" data-id="${id}" ${has || poor ? 'disabled' : ''}>${has ? 'Owned' : 'Buy'}</button>
          ${!has && poor ? `<span class="why">You need ${money(w.price - inv.cash)} more</span>` : ''}</div>`;
      }
      const poorA = inv.cash < a.price;
      html += `<div class="ammo"><div><b>${a.name}</b><span>pack of ${a.pack} · you have ${inv.ammo[w.ammo]}</span></div>
        <span class="big">${money(a.price)}</span>
        <button class="act" data-act="buy-ammo" data-id="${w.ammo}" ${poorA ? 'disabled' : ''}>Buy</button></div>`;
    } else {
      html += `<div class="deal"><span class="big">${money(sellPrice(id))}</span><span>half what it cost</span>
        <button class="act" data-act="sell" data-id="${id}">Sell</button></div>`;
    }
    d.innerHTML = html;
    this.setModel(id);
  }

  click(e) {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.tab) { this.tab = t.dataset.tab; this.render(); return; }
    if (t.dataset.sel) { this.sel = t.dataset.sel; this.render(); return; }
    if (t.id === 'shop-leave') { this.hide(); return; }
    const inv = this.inv, id = t.dataset.id;
    if (t.dataset.act === 'buy') {
      const w = WEAPONS[id];
      if (inv.cash < w.price || inv.owned.has(id)) return;
      inv.cash -= w.price; inv.owned.add(id); inv.current = id;
      // a new gun comes with one pack, so it's usable straight away
      inv.ammo[w.ammo] += AMMO[w.ammo].pack;
      this.say(`${w.name}, with a pack of ${AMMO[w.ammo].name.toLowerCase()} on the house. ${pick(BOUGHT)}`);
    } else if (t.dataset.act === 'buy-ammo') {
      const a = AMMO[id];
      if (inv.cash < a.price) return;
      inv.cash -= a.price; inv.ammo[id] += a.pack;
      this.say(`${a.pack} ${a.name.toLowerCase()}. ${pick(BOUGHT)}`);
    } else if (t.dataset.act === 'sell') {
      inv.cash += sellPrice(id); inv.owned.delete(id);
      if (inv.current === id) inv.current = [...inv.owned][0] || (inv.ammo.grenades ? 'grenade' : 'pistol');
      this.say(`${WEAPONS[id].name} sold. ${pick(SOLD)}`);
    } else if (t.dataset.act === 'sell-ammo') {
      const a = AMMO[id], n = Math.min(a.pack, inv.ammo[id]);
      inv.cash += Math.max(1, Math.round(a.price * SELL_RATE * n / a.pack)); inv.ammo[id] -= n;
      this.say(`${n} ${a.name.toLowerCase()} sold. ${pick(SOLD)}`);
    } else return;
    this.render();
  }

  // Arrow keys move through the list, Enter does the obvious thing
  key(code) {
    if (code === 'Escape' || code === 'KeyE') { this.hide(); return; }
    const items = this.items(), i = items.findIndex((it) => it.id === this.sel);
    if (code === 'ArrowDown' || code === 'ArrowUp') {
      const j = (i + (code === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
      this.sel = items[j].id; this.render();
    }
    if (code === 'ArrowLeft' || code === 'ArrowRight' || code === 'Tab') { this.tab = this.tab === 'buy' ? 'sell' : 'buy'; this.render(); }
    if (code === 'Enter') { const b = this.el.querySelector('#shop-detail .act:not([disabled])'); if (b) b.click(); }
  }

  // ---- the turntable ----------------------------------------------------
  startViewer() {
    const box = $('shop-view');
    const w = box.clientWidth || 520, h = box.clientHeight || 420;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(w, h);
    box.appendChild(this.renderer.domElement);
    this.scene = new THREE.Scene();
    this.cam = new THREE.PerspectiveCamera(30, w / h, 0.1, 50);
    this.cam.position.set(0, 0.95, 4.4);
    this.cam.lookAt(0, -0.05, 0);
    // the turntable: concentric rings and spokes, faint, with a bright rim
    const pos = [], col = [];
    const add = (a, b, c) => { pos.push(...a, ...b); col.push(...c, ...c); };
    for (const [r, k] of [[1.25, 0.9], [0.95, 0.35], [0.65, 0.25], [0.35, 0.2]]) {
      for (let i = 0; i < 64; i++) {
        const a0 = i / 64 * Math.PI * 2, a1 = (i + 1) / 64 * Math.PI * 2;
        add([Math.cos(a0) * r, -0.62, Math.sin(a0) * r], [Math.cos(a1) * r, -0.62, Math.sin(a1) * r], [0.24 * k, 0.9 * k, 1 * k]);
      }
    }
    for (let i = 0; i < 24; i++) { const a = i / 24 * Math.PI * 2; add([Math.cos(a) * 0.35, -0.62, Math.sin(a) * 0.35], [Math.cos(a) * 1.25, -0.62, Math.sin(a) * 1.25], [0.05, 0.2, 0.25]); }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    this.table = new THREE.LineSegments(g, new THREE.LineBasicMaterial({ vertexColors: true }));
    this.scene.add(this.table);
    this.spin = 0; this.spinV = 0;
    this.last = performance.now();
    const tick = () => {
      if (!this.open) return;
      this.raf = requestAnimationFrame(tick);
      const now = performance.now(), dt = Math.min(0.05, (now - this.last) / 1000);
      this.last = now;
      if (this.model) {
        if (!this.drag) { this.spinV *= Math.exp(-dt * 3); this.model.rotation.y += (0.55 + this.spinV * 20) * dt; }
        this.model.position.y = Math.sin(now / 900) * 0.04;
        this.reflect.rotation.y = this.model.rotation.y;
        this.reflect.position.y = -1.24 - this.model.position.y;
      }
      this.table.rotation.y -= dt * 0.08;
      this.renderer.render(this.scene, this.cam);
    };
    tick();
  }

  // Put a weapon on the turntable, scaled so every gun fills the same space
  // (a pistol and a laser rifle are very different sizes in real life)
  setModel(id) {
    if (this.modelId === id) return;
    this.modelId = id;
    for (const m of [this.model, this.reflect]) if (m) { this.scene.remove(m); m.geometry.dispose(); }
    this.model = this.reflect = null;
    if (!id || !this.scene) return;
    const m = weaponMesh(id);
    m.geometry.computeBoundingBox();
    const bb = m.geometry.boundingBox, size = new THREE.Vector3(), c = new THREE.Vector3();
    bb.getSize(size); bb.getCenter(c);
    // most things fill the turntable, but a grenade blown up to rifle size
    // looks like a giant pineapple
    const s = (id === 'grenade' ? 1.1 : id === 'pistol' ? 1.6 : 2.4) / Math.max(size.x, size.y, size.z);
    m.geometry.translate(-c.x, -c.y, -c.z);
    m.geometry.scale(s, s, s);
    m.rotation.y = 0.7;
    // the reflection: the same lines, upside down under the table, faint
    const r = new THREE.LineSegments(m.geometry, m.material.clone());
    r.material.opacity = 0.16;
    r.scale.y = -1;
    this.scene.add(m); this.scene.add(r);
    this.model = m; this.reflect = r;
    $('shop-view').dataset.name = WEAPONS[id] ? WEAPONS[id].name : '';
  }

  stopViewer() {
    cancelAnimationFrame(this.raf);
    this.setModel(null);
    this.modelId = undefined;
    if (this.renderer) {
      this.renderer.dispose();
      this.renderer.forceContextLoss();
      this.renderer.domElement.remove();
      this.renderer = null;
    }
    this.scene = null;
  }
}

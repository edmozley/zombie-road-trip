// Missions: jobs from a compound's board (M inside a compound). One job at a
// time; the beacon and the minimap guide you to each step.
//
//  - Food run: load crates at a food depot (stop in its hatched loading bay
//    for 2.5 s) and bring them back. Paid per crate, more for a longer haul,
//    so a van or a lorry earns far more than a hatchback.
//  - Passengers out: take a group from here to another compound.
//  - Passengers in: collect a group from another compound, bring them here.
//    Families stay together: you need a seat for every one of them.
//  - Steps happen when you STOP in the right place, in a vehicle (people and
//    crates don't walk). Wreck the vehicle with them aboard and the job fails.
//  - Swap vehicles mid-job and they come with you - if they fit.
//
// The board offers the same three jobs until you take one (they're picked
// when you first open it), so you can come back with a bigger vehicle.
import { SPECS } from './vehicles.js';

const ROUND = (n) => Math.max(5, Math.round(n / 5) * 5);
const km = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const DELIVERED = [
  'They\'re thanking you. One of them is crying. It might have been the driving.',
  'Everyone made it. Nobody is speaking to you about the bridge.',
  'Safe. They\'ve asked for your name for the memorial. The other kind of memorial.',
  'Delivered. One of them left a five-star review on the wall.',
];
const FED = [
  'Tinned peaches! Morale is up 40%.',
  'Someone is already arguing about the beans.',
  'Fed for another week. They\'re naming a tent after you.',
];

export class Missions {
  constructor(world) {
    this.world = world;
    this.job = null;          // the job you're on
    this.offersFor = new Map();   // compound id -> its three jobs
    this.open = false;
    this.el = document.getElementById('board');
    this.listEl = document.getElementById('board-list');
    this.el.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.take !== undefined) this.take(+b.dataset.take);
      if (b.dataset.act === 'abandon') { this.abandon(); this.render(); }
      if (b.dataset.act === 'close') this.hide();
    });
    this.holdT = 0;
    this.msg = null;          // (text, secs) for main.js to show
  }

  // ---- the board
  offers(home) {
    let o = this.offersFor.get(home.id);
    if (o) return o;
    o = [];
    const near = this.world.placesNear(home.x, home.z, 4000).filter((p) => p.id !== home.id);
    const depot = near.find((p) => p.type === 'depot');
    const others = near.filter((p) => p.type === 'compound' && Math.hypot(p.x - home.x, p.z - home.z) > 300);
    if (depot) {
      const d = Math.hypot(depot.x - home.x, depot.z - home.z);
      const per = ROUND(25 + d / 40);
      o.push({ type: 'food', title: 'Food run', home, from: depot, to: home, per,
        text: `Load up at ${depot.name} (${km(d)} away) and bring it back here. £${per} a crate.` });
    }
    const pick = (k) => others[Math.min(others.length - 1, Math.floor(Math.random() * Math.min(3, others.length)) + k)];
    if (others.length) {
      const to = pick(0), n = 2 + Math.floor(Math.random() * 4), d = Math.hypot(to.x - home.x, to.z - home.z);
      o.push({ type: 'out', title: 'Passengers', home, from: home, to, people: n, pay: ROUND(n * (30 + d / 25)),
        text: `${n} people need taking to ${to.name}, ${km(d)} away.` });
      const from = pick(others.length > 1 ? 1 : 0), m = 2 + Math.floor(Math.random() * 4), d2 = Math.hypot(from.x - home.x, from.z - home.z);
      o.push({ type: 'in', title: 'Rescue', home, from, to: home, people: m, pay: ROUND(m * (30 + d2 / 25)),
        text: `${m} people are waiting at ${from.name}, ${km(d2)} away. Bring them here.` });
    }
    this.offersFor.set(home.id, o);
    return o;
  }

  show(home, car) {
    this.home = home; this.car = car;
    this.open = true;
    document.getElementById('board-name').textContent = home.name;
    this.render();
    this.el.classList.remove('hidden');
  }
  hide() { this.open = false; this.el.classList.add('hidden'); }

  // will this job fit the vehicle you're in?
  fits(job, spec) {
    if (job.type === 'food') return spec.cargo > 0 ? `Your ${spec.name.toLowerCase()} carries ${spec.cargo} crate${spec.cargo > 1 ? 's' : ''}: £${spec.cargo * job.per}` : `Your ${spec.name.toLowerCase()} can't carry crates - you'll need another vehicle`;
    return spec.seats >= job.people ? `Your ${spec.name.toLowerCase()} has ${spec.seats} seat${spec.seats > 1 ? 's' : ''}` : `Needs ${job.people} seats - your ${spec.name.toLowerCase()} has ${spec.seats || 'none'}`;
  }
  ok(job, spec) { return job.type === 'food' ? spec.cargo > 0 : spec.seats >= job.people; }

  render() {
    const spec = SPECS[this.car.type];
    let html = '';
    if (this.job) {
      html += `<div class="job on"><h3>Your job: ${this.job.title}</h3><p>${this.job.text}</p><p class="step">Now: ${this.stepText()}</p>
        <button data-act="abandon">Abandon</button></div>`;
    }
    this.offers(this.home).forEach((j, i) => {
      const ok = this.ok(j, spec);
      const pay = j.type === 'food' ? `£${j.per}<small>/crate</small>` : `£${j.pay}`;
      html += `<div class="job${this.job ? ' dim' : ''}"><span class="pay">${pay}</span><h3>${i + 1}. ${j.title}</h3><p>${j.text}</p>
        <p class="fit ${ok ? 'yes' : 'no'}">${this.fits(j, spec)}</p>
        ${this.job ? '' : `<button data-take="${i}">Take</button>`}</div>`;
    });
    if (!this.offers(this.home).length) html += '<div class="job"><p>Nothing today. The radio is quiet.</p></div>';
    this.listEl.innerHTML = html;
  }

  key(code) {
    if (code === 'Escape' || code === 'KeyM') this.hide();
    const n = { Digit1: 0, Digit2: 1, Digit3: 2 }[code];
    if (n !== undefined && !this.job) this.take(n);
  }

  take(i) {
    const j = this.offers(this.home)[i];
    if (!j || this.job) return;
    this.offersFor.delete(this.home.id);       // next time, new jobs
    this.job = { ...j, step: 0, load: 0 };
    this.job.steps = j.type === 'food' ? [['load', j.from], ['deliver', j.to]] : [['board', j.from], ['deliver', j.to]];
    this.say(`${j.title}: ${this.stepText()}`, 3);
    this.hide();
  }

  abandon() {
    if (!this.job) return;
    this.say(this.job.load ? 'Job abandoned. They\'ll find their own way. Probably.' : 'Job abandoned', 2.5);
    this.job = null;
  }

  stepText() {
    const j = this.job, [kind, p] = j.steps[j.step];
    if (kind === 'load') return `stop in the loading bay at ${p.name}`;
    if (kind === 'board') return j.type === 'out' ? `pick up ${j.people} people here, at ${p.name} - stop in the yard` : `pick up ${j.people} people at ${p.name}`;
    return j.type === 'food' ? `bring ${j.load} crate${j.load > 1 ? 's' : ''} to ${p.name}` : `take them to ${p.name}`;
  }

  // the place the beacon should point at, for the HUD
  target() {
    if (!this.job) return null;
    const [, p] = this.job.steps[this.job.step];
    return { id: 'mission', name: p.name, kind: 'mission', x: p.x, z: p.z, arrive: 0 };
  }

  say(text, secs) { this.msg = [text, secs]; }

  // Can you swap into this vehicle with what you're carrying?
  canCarry(spec) {
    const j = this.job;
    if (!j || !j.load) return true;
    return j.type === 'food' ? spec.cargo >= j.load : spec.seats >= j.load;
  }

  // Each frame. `at(place)` says whether you're stopped in that place's yard
  // or loading bay, in a vehicle. Returns cash earned (0 most frames).
  update(dt, car, inVehicle, at) {
    const j = this.job;
    if (!j) return 0;
    // the vehicle they're in got wrecked: that's the end of it
    if (j.load && car.health <= 0) {
      this.say(j.type === 'food' ? 'The crates went up with the vehicle. Job failed.' : 'They didn\'t make it. Job failed.', 4);
      this.job = null;
      return 0;
    }
    const [kind, p] = j.steps[j.step];
    if (!inVehicle || car.speed > 1.5 || !at(p)) { this.holdT = 0; return 0; }
    const spec = car.spec;
    if (kind === 'load') {
      if (!spec.cargo) { if (this.holdT === 0) this.say(`A ${spec.name.toLowerCase()} can't carry crates`, 2); this.holdT = 1e-3; return 0; }
      this.holdT += dt;
      if (this.holdT < 2.5) { this.say('LOADING…', 0.4); return 0; }
      j.load = Math.min(spec.cargo, 12);
      j.step++; this.holdT = 0;
      this.say(`${j.load} crates loaded. ${this.stepText()}`, 3);
      return 0;
    }
    if (kind === 'board') {
      if (spec.seats < j.people) { if (this.holdT === 0) this.say(`${j.people} people - your ${spec.name.toLowerCase()} only has ${spec.seats} seat${spec.seats === 1 ? '' : 's'}`, 2.5); this.holdT = 1e-3; return 0; }
      this.holdT += dt;
      if (this.holdT < 2) { this.say('Climbing in…', 0.4); return 0; }
      j.load = j.people;
      j.step++; this.holdT = 0;
      this.say(`${j.people} aboard. ${this.stepText()}`, 3);
      return 0;
    }
    // deliver
    this.holdT += dt;
    if (this.holdT < 1.5) return 0;
    const pay = j.type === 'food' ? j.load * j.per : j.pay;
    const lines = j.type === 'food' ? FED : DELIVERED;
    this.say(`+£${pay}. ${lines[Math.floor(Math.random() * lines.length)]}`, 4.5);
    this.job = null; this.holdT = 0;
    return pay;
  }
}

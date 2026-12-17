// Entry point: sets up the renderer, world, car, zombies, HUD and sky, reads
// input, and runs the game loop (update everything -> stream chunks -> render).
// Also owns: quality presets, cameras (chase/far/close/drone/cockpit),
// shooting + auto-aim, refuelling at petrol stations, pickups, respawning,
// getting in and out of the car (E), the pistol on foot with its three aim
// settings, game over + resurrection, and the ?testing URL options (see README).
// Vehicles: E next to any parked vehicle takes it (vehicles.js has the rules
// for where they're left); the one you leave stays put; jumping out of a
// helicopter in the air is a parachute jump.
import * as THREE from 'three';
import { World, CHUNK, HIGHWAY } from './world.js';
import { ChunkManager } from './chunks.js';
import { Car } from './car.js';
import { Zombies } from './zombies.js';
import { FX } from './fx.js';
import { HUD, relative } from './hud.js';
import { DRIVER } from './car.js';
import { Sky, SKIES } from './sky.js';
import { Player } from './player.js';
import { WEAPONS, WEAPON_ORDER, AMMO, KILL_CASH, Grenades, owns, inventoryToSave, inventoryFromSave } from './weapons.js';
import { Shop } from './shop.js';
import { SPECS, GUNS, TAKEN, Fleet } from './vehicles.js';
import { Dragon, DRAGON } from './dragon.js';
import { Turrets } from './compounds.js';
import { Missions } from './missions.js';
import { linesNear, trainAt, nextAt, drawTrain, railPos, trackPos, railY, stationDoor, RAIL } from './rail.js';
import { Animals } from './animals.js';
import { Events } from './events.js';
import { Shows } from './shows.js';
import { Flights, Flight, FLIGHT_CAMS, destinations, planLanding, nearestAirport } from './flights.js';
import { FarView, FAR } from './far.js';
import { Overhead } from './overhead.js';
import { Golf, CLUBS } from './golfplay.js';
import { courseOf } from './golfcourse.js';
import { SatNav, safeSpot, nearestSite, siteGate } from './satnav.js';
import { siteItems } from './sites.js';
import { Humans } from './humans.js';
import { Traffic } from './traffic.js';
import { Skiing } from './ski.js';
import { Grass } from './grass.js';
import { resortFor } from './skiplan.js';

// ---------------------------------------------------------------- settings
const QUALITY = {
  low: { radius: 3, zombies: 120, pixelRatio: 1 },
  medium: { radius: 5, zombies: 250, pixelRatio: 1 },
  high: { radius: 7, zombies: 400, pixelRatio: 1.5 },
};
const params = new URLSearchParams(location.search);

// Aiming on foot is a setting, because people genuinely differ on it:
//   mouse  - the shot goes exactly where the crosshair is
//   assist - mouse aim, but a shot that just misses snaps to the zombie
//            nearest the crosshair (within ~5 degrees)
//   auto   - like the car's turret: the pistol picks the best target ahead
const AIM_MODES = ['mouse', 'assist', 'auto'];
const AIM_NAMES = { mouse: 'Mouse', assist: 'Assisted', auto: 'Auto' };
let aimMode = params.get('aim') || localStorage.getItem('zrt-aim') || 'assist';
if (!AIM_MODES.includes(aimMode)) aimMode = 'assist';
const seed = parseInt(params.get('seed') || '1337', 10);
let qualityName = params.get('q') || localStorage.getItem('zrt-quality') || 'medium';
if (!QUALITY[qualityName]) qualityName = 'medium';
let Q = QUALITY[qualityName];
const viewDist = () => Q.radius * CHUNK;

// ---------------------------------------------------------------- renderer
const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.pixelRatio));
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setClearColor(0x000000);
document.getElementById('game').appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.fog = new THREE.Fog(0x000000, 1, 2);
const camera = new THREE.PerspectiveCamera(68, window.innerWidth / window.innerHeight, 0.3, 1000);

// Sky: 'dusk' (default), 'day' or 'night' (the original black). K cycles.
const sky = new Sky(scene, renderer);
let skyName = params.get('sky') || localStorage.getItem('zrt-sky') || 'dusk';
if (!SKIES[skyName]) skyName = 'dusk';
sky.setMode(skyName);
function cycleSky() {
  const names = Object.keys(SKIES);
  skyName = names[(names.indexOf(skyName) + 1) % names.length];
  sky.setMode(skyName);
  far.setSky(skyName);
  if (grass) grass.setSky(skyName);
  localStorage.setItem('zrt-sky', skyName);
}

function applyQuality() {
  Q = QUALITY[qualityName];
  localStorage.setItem('zrt-quality', qualityName);
  const fogFar = viewDist() * 0.95;    // (not 'far': that's the far view, below)
  scene.fog.near = fogFar * 0.3;
  scene.fog.far = fogFar;
  camera.far = fogFar + 300;       // tall towers poke out of the fog a bit
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (chunks) { chunks.setRadius(Q.radius); chunks.setDetail(params.get('detail') === '0' ? 'off' : qualityName); }
  if (zombies) zombies.setMax(Q.zombies, scene);
  // the far view's towns and trees stay clear of the loaded world (far.js TRAP)
  far.tallHole = viewDist() + 50;
}

// ---------------------------------------------------------------- world
const world = new World(seed);
let chunks = null, zombies = null;
// people: other survivors in the towns (humans.js); the one in distress you're next to
let humans = null, nearSOS = null;
chunks = new ChunkManager(world, scene, Q.radius);
chunks.faceMat.uniforms.texOn.value = localStorage.getItem('zrt-ground') === '0' ? 0 : 1;
const fx = new FX(scene, world);
// the land seen from high up (a jet, a climbing airliner): far.js
const far = new FarView(world, scene);
far.setSky(skyName);
// grass round you (grass.js) - off at Low quality, or with ?grass=off
const grass = params.get('grass') === 'off' ? null : new Grass(world, chunks, scene);
if (grass) grass.setSky(skyName);
// airliners crossing high overhead, now and then (scenery: overhead.js)
const overhead = new Overhead(scene, seed);
let range = 0, holeX = 0, holeZ = 0;
const animals = new Animals(world);
const events = new Events(world);       // races and the demolition derby
const shows = new Shows(world);         // robots v zombies in the amphitheatres
chunks.onLoad = (ch) => { fx.addChunk(ch); animals.addChunk(ch); shows.addChunk(ch); };
chunks.onUnload = (ch) => { fx.removeChunk(ch); animals.removeChunk(ch); shows.removeChunk(ch); };
const car = new Car(world, chunks, chunks.faceMat, chunks.lineMat);
scene.add(car.root);
// the vehicles you've swapped for another one stay where you left them
const fleet = new Fleet(scene, world, chunks.faceMat, chunks.lineMat);
// what you bump into that isn't part of any chunk: vehicles you left, and the traffic (refilled each frame)
const extraCols = [];
chunks.extra = extraCols;
// a few cars, vans and delivery lorries on the roads (traffic.js)
const traffic = new Traffic(world);
const _tfwd = new THREE.Vector3();
// which way the camera looks, flat (traffic appears where you aren't looking)
const camFlat = () => { camera.getWorldDirection(_tfwd); const l = Math.hypot(_tfwd.x, _tfwd.z) || 1; return { x: _tfwd.x / l, z: _tfwd.z / l }; };
const player = new Player(world, chunks);
let onFoot = false;
const grenades = new Grenades(world, chunks);
// stay in the air too long and this comes for you (?dragon=N: after N seconds, for testing)
const dragon = new Dragon(world, chunks);
if (params.has('dragon')) dragon.after = parseFloat(params.get('dragon')) || 5;
const shop = new Shop();

// ---- saving your kit (cash, weapons, ammo) between visits ----
// The world needs no saving (it's rebuilt from the seed); your kit does.
// Saved when you leave a shop, every 15 s, and when the tab is hidden or
// closed. Restart (game over) and Forget (start screen) wipe it.
const SAVE_KEY = 'zrt-save';
let wiping = false, saveT = 0;
function saveGame() {
  if (wiping) return;      // TRAP: pagehide fires during the reload a wipe triggers - don't save it straight back
  // your kit, and the kind of vehicle you're in (you start the next visit in it)
  const vehicle = { type: car.type, col: car.col, fuel: Math.round(car.fuel), health: Math.round(car.health), ammo: car.ammo };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify({ ...inventoryToSave(player.inv), vehicle })); } catch (e) { /* storage full or blocked: play on */ }
}
function wipeSave() { wiping = true; localStorage.removeItem(SAVE_KEY); }
let savedVehicle = null;
try {
  const raw = localStorage.getItem(SAVE_KEY);
  if (raw) { const data = JSON.parse(raw); player.inv = inventoryFromSave(data); savedVehicle = data.vehicle; }
} catch (e) { /* unreadable: fresh kit */ }
addEventListener('pagehide', saveGame);
document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

zombies = new Zombies(world, chunks, scene, Q.zombies);
humans = new Humans(world, chunks);
// every kill pays, in the car or on foot (a runner is worth more)
zombies.onKill = (z) => { player.inv.cash += z.runner ? KILL_CASH.runner : KILL_CASH.walker; };
// compounds' turrets, and the jobs on their boards
const turrets = new Turrets(chunks, zombies, fx);
const missions = new Missions(world);
// the airports' departures desks, and the flight you're on (flights.flight)
const flights = new Flights(world);
let flightCam = 0;
// golf: the hole you're playing (golfplay.js), and the tee you're standing on
const golf = new Golf(world);

// skiing: the ski resorts up in the mountains (ski.js), and whether you're on the snow or the lift
const skiing = new Skiing(world, chunks);
let nearSki = null;
golf.onPrize = (n) => { player.inv.cash += n; saveGame(); };
golf.onSay = (text, secs) => hud.message(text, secs);
let nearTee = null;
// the sat nav (N), and a seat in an arena or robot pit (E there)
let satnav = null, seat = null, nearShow = null;
// zombies: hunt you, or run away so you can explore in peace (a setting: Z, and on the start screen)
let zombieMode = params.get('zombies') || localStorage.getItem('zrt-zombies') || 'hunt';
// the dragon: hostile (it hunts you in the air) or friendly (it keeps you company) - the start screen, or X
let dragonMode = params.get('dragonmode') || localStorage.getItem('zrt-dragon') || 'hostile';
// the compound whose walls (x, z) is inside, if its chunk is loaded
function compoundAt(x, z) {
  for (const ch of chunks.chunks.values()) for (const c of ch.compounds) if (x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return c;
  return null;
}
// are you (in your vehicle) in this place's yard, or its loading bay?
function atPlace(p) {
  const x = car.pos.x, z = car.pos.z;
  for (const ch of chunks.chunks.values()) for (const c of (p.type === 'compound' ? ch.compounds : ch.depots)) {
    if (c.id === p.id && x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1) return true;
  }
  return false;
}
const hud = new HUD(world);
satnav = new SatNav(world, hud);
satnav.onTeleport = (e) => teleportTo(e.x, e.z, e.heading || 0, e.name);
applyQuality();

// Start on the highway south of the starting city, facing into town
// (driving on the left, naturally)
function spawnAt(x, z, heading) {
  car.reset(x, z, heading);
  const t0 = performance.now();
  chunks.update(x, z, 1e9);   // load everything nearby before we start
  const ms = performance.now() - t0;
  console.log(`[zrt] ${chunks.chunks.size} chunks ready in ${ms.toFixed(0)}ms (${(ms / Math.max(1, chunks.chunks.size)).toFixed(1)}ms per chunk)`);
}
// ?x=&z=&heading= override the start point (handy for testing)
spawnAt(parseFloat(params.get('x') ?? 3), parseFloat(params.get('z') ?? -520), parseFloat(params.get('heading') ?? 0));
// which vehicles make sense parked on the highway where a visit starts
const ROAD_START = (spec, type) => !spec.boat && !spec.jet && type !== 'cart';
// how high the lowlands are (m): the view opens out with height above them (see the fog, in the loop)
const LOWLAND = 60;
// back in the vehicle you had (?vehicle=tank etc overrides it, for testing)
(function restoreVehicle() {
  const v = savedVehicle || {}, type = params.get('vehicle') || v.type;
  if (!SPECS[type] || type === 'car') return;
  // TRAP: you start on the highway, so only bring back what belongs on a road (or can lift off one):
  // a saved boat, fighter jet or golf cart sat on the tarmac making no sense - you get the car instead
  if (!params.get('vehicle') && !ROAD_START(SPECS[type], type)) return;
  car.setSpec(type, Number.isFinite(v.col) && v.type === type ? v.col : null);
  car.ammo = v.type === type && Number.isFinite(v.ammo) ? Math.max(0, Math.floor(v.ammo)) : car.spec.ammo;
  // TRAP: a new visit starts fuelled up and repaired (Ed, 16 Dec: "sometimes when you start a game you
  // start with no petrol"): the save kept the tank and armour as they were when you left - empty,
  // if it had run dry - and you were stranded on the highway before you'd started
  car.fuel = 100; car.health = 100;
})();

// ---------------------------------------------------------------- input
const keys = new Set();
let mouseFire = false;
const input = { throttle: 0, steer: 0, handbrake: false, fire: false, lift: 0 };
addEventListener('keydown', (e) => {
  // the sat nav has the keyboard while it's open (what it doesn't use is typing)
  if (satnav && satnav.open) { if (satnav.key(e)) e.preventDefault(); return; }
  // the start screen: 1-8 picks where to begin, Enter drives
  if (!started && !e.repeat && /^Digit[1-9]$/.test(e.code)) { begin(BEGIN[+e.code[5] - 1]); return; }
  // the shop page has the keyboard while it's open
  if (shop.open) { e.preventDefault(); if (!e.repeat) shop.key(e.code); return; }
  if (missions.open) { e.preventDefault(); if (!e.repeat) missions.key(e.code); return; }
  if (flights.open) { e.preventDefault(); if (!e.repeat) flights.key(e.code); return; }
  // playing golf: the swing (Space or the mouse), clubs, and E or Esc to walk off
  if (golf.on) {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'Space') golf.press();
    else if (e.code === 'KeyE' || e.code === 'Escape' || e.code === 'KeyR') { golf.quit(); player.golf = null; hud.message('You walk off the course', 1.5); }
    else if (e.code === 'BracketLeft') golf.clubStep(-1);
    else if (e.code === 'BracketRight') golf.clubStep(1);
    else if (/^Digit[1-8]$/.test(e.code)) golf.clubPick(+e.code[5] - 1);
    else if (e.code === 'KeyP') paused = !paused;
    else if (e.code === 'KeyH') document.getElementById('help').classList.toggle('hidden');
    return;
  }
  // skiing, or on the lift: carve, tuck, brake, jump (all read as held keys), B swaps skis and board, E takes them off
  if (skiing.active) {
    if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Tab'].includes(e.code)) e.preventDefault();
    keys.add(e.code);
    if (e.repeat) return;
    if (e.code === 'KeyB') skiing.setMode(skiing.mode === 'ski' ? 'board' : 'ski', hud);
    else if (e.code === 'KeyE' || e.code === 'Escape') { if (skiing.lift) hud.message('Sit tight - enjoy the view', 1.5); else { skiing.stop(hud, `${skiing.mode === 'ski' ? 'Skis' : 'Board'} off`); player.ski = null; } }
    else if (e.code === 'KeyR') { skiing.quit(); player.ski = null; respawn(); }
    else if (e.code === 'KeyP') paused = !paused;
    else if (e.code === 'KeyH') document.getElementById('help').classList.toggle('hidden');
    else if (e.code === 'KeyN' && started && !gameOver && !skiing.lift) { skiing.stop(); player.ski = null; unlockMouse(); keys.clear(); satnav.show({ x: focusPos().x, z: focusPos().z, heading: player.heading }, scene.fog.color); }
    return;
  }
  if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) hud.cyclePOI(e.shiftKey ? -1 : 1); return; }
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Enter' && !started) start();
  if (e.code === 'KeyR' && !gameOver) { if (flights.flight) hud.message('Not on a plane, you don’t', 1.5); else { if (seat) leaveSeat(); respawn(); } }
  if (e.code === 'KeyN' && started && !gameOver) { unlockMouse(); keys.clear(); satnav.show({ x: focusPos().x, z: focusPos().z, heading: (onFoot ? player : car).heading }, scene.fog.color); return; }
  if (e.code === 'KeyZ') setZombieMode(zombieMode === 'flee' ? 'hunt' : 'flee', true);
  if (e.code === 'KeyX') setDragonMode(dragonMode === 'friendly' ? 'hostile' : 'friendly', true);
  if (e.code === 'KeyE' && started && !gameOver) {
    if (flights.flight) hud.message(flights.flight.phase === 'boarding' ? 'The doors are closed' : 'Please remain seated until the plane is at the gate', 1.8);
    else if (seat) leaveSeat();
    else if (riding) { const st = trainAt(riding.line, time); if (st.end !== null) leaveTrain({ line: riding.line, end: st.end }); else hud.message('Wait for the next stop', 1); }
    else if (!onFoot && events.offer && !events.ev) events.start({ car, player, hud });
    else if (onFoot && nearSOS) hud.message(nearSOS.left ? `Clear the zombies round them first (${nearSOS.left} left)` : humans.help(nearSOS.h, player.inv), nearSOS.left ? 2 : 4.5);
    else if (onFoot && nearTee) { golf.start(nearTee); player.golf = golf.stance(); unlockMouse(); }
    else if (onFoot && nearSki) { skiing.use(nearSki, player, hud); skiing.resetCam(); unlockMouse(); }
    else if (onFoot && nearShow) takeSeat(nearShow);
    else if (onFoot && nearShop) openShop();
    else if (onFoot && nearDesk) openDepartures();
    else if (stationSpot()) stationKey(stationSpot());
    else toggleVehicle();
  }
  if (e.code === 'KeyQ' && onFoot) cycleWeapon(1);
  if (e.code === 'KeyM' && started && !gameOver) openBoard();
  if (e.code === 'KeyO') setAim(AIM_MODES[(AIM_MODES.indexOf(aimMode) + 1) % AIM_MODES.length], true);
  if (e.code === 'KeyC' && flights.flight) { flightCam = (flightCam + 1) % FLIGHT_CAMS.length; hud.message('Camera: ' + FLIGHT_CAMS[flightCam], 1); }
  if (e.code === 'KeyC' && !onFoot) { camMode = (camMode + 1) % CAMS.length; hud.message('Camera: ' + CAM_NAMES[camMode], 1); }
  if (e.code === 'KeyL' && started && !onFoot && car.spec.jet && !gameOver) toggleAutoland();
  if (e.code === 'KeyV' && !onFoot) {
    if (!car.spec.cockpit && !car.spec.jet) { hud.message(`No cockpit view in the ${car.spec.name.toLowerCase()}`, 1.2); return; }
    camMode = camMode === COCKPIT ? 0 : COCKPIT; hud.message('Camera: ' + CAM_NAMES[camMode], 1);
  }
  if (e.code === 'KeyK') { cycleSky(); hud.message('Sky: ' + skyName.toUpperCase()); }
  if (e.code === 'KeyG') {
    const u = chunks.faceMat.uniforms.texOn;
    u.value = u.value ? 0 : 1;
    localStorage.setItem('zrt-ground', u.value);
    hud.message('Ground textures: ' + (u.value ? 'ON' : 'OFF'));
  }
  if (e.code === 'KeyP') paused = !paused;
  if (e.code === 'KeyH') document.getElementById('help').classList.toggle('hidden');
  if (e.code === 'Digit1' && onFoot) { selectWeapon(WEAPON_ORDER[0]); return; }
  if (e.code === 'Digit1') { qualityName = 'low'; applyQuality(); hud.message('Quality: LOW'); }
  if (e.code === 'Digit2' && onFoot) { selectWeapon(WEAPON_ORDER[1]); return; }
  if (e.code === 'Digit2') { qualityName = 'medium'; applyQuality(); hud.message('Quality: MEDIUM'); }
  if (e.code === 'Digit3' && onFoot) { selectWeapon(WEAPON_ORDER[2]); return; }
  if (e.code === 'Digit3') { qualityName = 'high'; applyQuality(); hud.message('Quality: HIGH'); }
  if (e.code === 'Digit4' && onFoot) selectWeapon(WEAPON_ORDER[3]);
  if (e.code === 'Digit5' && onFoot) selectWeapon(WEAPON_ORDER[4]);
  if (e.code === 'Digit6' && onFoot) selectWeapon(WEAPON_ORDER[5]);
});
// mouse wheel cycles weapons on foot
addEventListener('wheel', (e) => { if (golf.on) golf.clubStep(e.deltaY > 0 ? 1 : -1); else if (onFoot && !shop.open && !gameOver) cycleWeapon(e.deltaY > 0 ? 1 : -1); }, { passive: true });
addEventListener('keyup', (e) => { keys.delete(e.code); if (golf.on && e.code === 'Space') golf.release(); });
addEventListener('blur', () => { keys.clear(); mouseFire = false; });
renderer.domElement.addEventListener('mousedown', (e) => {
  if (golf.on) { if (e.button === 0) golf.press(); return; }      // golf: hold to swing back, click to hit
  // on foot, the first click captures the mouse for aiming (and doesn't fire)
  if (onFoot && !gameOver && document.pointerLockElement !== renderer.domElement) { lockMouse(); return; }
  if (e.button === 0) mouseFire = true;
  if (e.button === 2 && onFoot && WEAPONS[player.inv.current].scope) scoped = true;     // the scope, while held
});
addEventListener('mouseup', (e) => { if (e.button === 2) scoped = false; });
// Mouse look on foot: x turns, y looks up and down.
// TRAP: heading grows to the LEFT (forward = (sin h, cos h) and local +x is
// the left side), so moving the mouse right must DECREASE it.
const MOUSE_SENS = 0.0024;
addEventListener('mousemove', (e) => {
  if (golf.on) { if (document.pointerLockElement === renderer.domElement) golf.aimBy(-e.movementX * 0.0015); return; }
  if (!onFoot || document.pointerLockElement !== renderer.domElement || player.health <= 0) return;
  const sens = MOUSE_SENS * (scoped ? camera.fov / 70 : 1);      // through a scope, the mouse is finer
  player.heading -= e.movementX * sens;
  player.pitch = Math.max(-0.9, Math.min(0.75, player.pitch - e.movementY * sens));
});
function lockMouse() {
  const p = renderer.domElement.requestPointerLock();
  if (p && p.catch) p.catch(() => {});   // refused (no user gesture yet): the next click tries again
}
function unlockMouse() { if (document.pointerLockElement) document.exitPointerLock(); }
addEventListener('mouseup', (e) => { if (e.button === 0) { mouseFire = false; if (golf.on) golf.release(); } });
addEventListener('contextmenu', (e) => e.preventDefault());

const footInput = { moveF: 0, moveR: 0, sprint: false, jump: false };
const parked = { throttle: 0, steer: 0, handbrake: true, fire: false, lift: 0 };
function readInput() {
  const k = (c) => keys.has(c);
  if (onFoot) {
    footInput.moveF = (k('KeyW') ? 1 : 0) - (k('KeyS') ? 1 : 0);
    footInput.moveR = (k('KeyD') ? 1 : 0) - (k('KeyA') ? 1 : 0);
    footInput.sprint = k('ShiftLeft') || k('ShiftRight');
    footInput.jump = k('Space');
    input.fire = mouseFire || k('KeyF') || k('KeyJ') || !!DEMO;
    // arrow keys look around too, for anyone without a mouse
    const turn = (k('ArrowLeft') ? 1 : 0) - (k('ArrowRight') ? 1 : 0);
    const look = (k('ArrowUp') ? 1 : 0) - (k('ArrowDown') ? 1 : 0);
    if (player.health > 0) {
      player.heading += turn * 2.2 * lastDt;
      player.pitch = Math.max(-0.9, Math.min(0.75, player.pitch + look * 1.2 * lastDt));
    }
    return;
  }
  input.throttle = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
  input.steer = (k('KeyA') || k('ArrowLeft') ? 1 : 0) - (k('KeyD') || k('ArrowRight') ? 1 : 0);
  input.handbrake = k('Space');
  // helicopters: Space climbs, Shift (or Ctrl) descends
  input.lift = (k('Space') ? 1 : 0) - (k('ShiftLeft') || k('ShiftRight') || k('ControlLeft') ? 1 : 0);
  input.fire = mouseFire || k('KeyF') || k('KeyJ');
  if (DEMO) { input.throttle = time < DEMO ? 1 : 0; input.fire = true; }
}
// ?demo=N : auto-start and drive forward for N seconds (for testing)
const DEMO = params.has('demo') ? parseFloat(params.get('demo') || '4') : 0;

// ---------------------------------------------------------------- game state
let started = false, paused = false;
const CAMS = [[9, 3.6], [15, 6], [5.5, 2.2], [42, 28], null];   // chase, far, close, drone, cockpit
const CAM_NAMES = ['CHASE', 'FAR', 'CLOSE', 'DRONE', 'COCKPIT'];
const COCKPIT = 4;
let camMode = parseInt(params.get('cam') || '0', 10) % CAMS.length;
let shake = 0, fireCooldown = 0, ammoMsgT = 0, refuelMsgT = 0;
let target = null;
let deadShown = false;

function start() {
  started = true;
  document.getElementById('start').classList.add('hidden');
  hud.message('Find petrol. Find ammo. Don’t stop.', 3);
}
// The start screen: where do you want to begin? (and the zombie setting)
const BEGIN = ['drive', 'golf', 'robots', 'airport', 'jet', 'race', 'derby', 'estate', 'ski'];
for (const b of document.querySelectorAll('[data-begin]')) b.addEventListener('click', (e) => { e.stopPropagation(); begin(b.dataset.begin); });
for (const b of document.querySelectorAll('[data-zombies]')) b.addEventListener('click', (e) => { e.stopPropagation(); setZombieMode(b.dataset.zombies, false); });
for (const b of document.querySelectorAll('[data-dragon]')) b.addEventListener('click', (e) => { e.stopPropagation(); setDragonMode(b.dataset.dragon, false); });
function setDragonMode(mode, announce) {
  dragonMode = mode === 'friendly' ? 'friendly' : 'hostile';
  localStorage.setItem('zrt-dragon', dragonMode);
  dragon.friendly = dragonMode === 'friendly';
  for (const b of document.querySelectorAll('[data-dragon]')) b.classList.toggle('on', b.dataset.dragon === dragonMode);
  if (announce) hud.message(dragon.friendly ? 'Dragon: FRIENDLY - it keeps you company' : 'Dragon: HOSTILE - stay low', 1.8);
}
function setZombieMode(mode, announce) {
  zombieMode = mode === 'flee' ? 'flee' : 'hunt';
  localStorage.setItem('zrt-zombies', zombieMode);
  if (zombies) zombies.flee = zombieMode === 'flee';
  for (const b of document.querySelectorAll('[data-zombies]')) b.classList.toggle('on', b.dataset.zombies === zombieMode);
  if (announce) hud.message(zombieMode === 'flee' ? 'Zombies: RUN AWAY - explore in peace' : 'Zombies: HUNT YOU', 1.8);
}

function respawn() {
  if (skiing.active) { skiing.quit(); player.ski = null; }
  if (onFoot) { onFoot = false; player.active = false; car.engineOn = true; unlockMouse(); }
  // drop back onto the nearest highway
  const x = car.pos.x, z = car.pos.z;
  const X0 = Math.round(x / HIGHWAY) * HIGHWAY, Z0 = Math.round(z / HIGHWAY) * HIGHWAY;
  if (Math.abs(x - X0) < Math.abs(z - Z0)) spawnAt(X0 + 3, z, 0);
  else spawnAt(x, Z0 - 3, Math.PI / 2);
  zombies.kills = 0;
  zombies.list.length = 0;
  dragon.reset();
  deadShown = false;
  hud.message('Back on the road', 2);
}

// ---------------------------------------------------------------- on foot
// E gets out (only when nearly stopped) on the driver's side - the right,
// it's a UK car - or the other side, behind, or in front if that's blocked.
// In a helicopter in the air, E is a parachute jump: you go, it falls.
// On foot, E gets into whatever you're next to: your own vehicle, one you
// left earlier, or any parked one (that's stealing it).
const name = (type) => SPECS[type].name.toLowerCase();
// how far you are from a vehicle's side (it has to be at your level: not a helicopter overhead)
const reach = (rec) => (Math.abs((rec.y ?? world.height(rec.x, rec.z)) - player.pos.y) > 2.5 ? Infinity
  : Math.hypot(rec.x - player.pos.x, rec.z - player.pos.z) - SPECS[rec.type].radius);
// the nearest vehicle you could get into from where you're standing
function vehicleNearby() {
  let best = null, bd = 2.2;
  const consider = (rec, from) => { const d = reach(rec); if (d < bd) { bd = d; best = { rec, from }; } };
  consider({ x: car.pos.x, y: car.pos.y, z: car.pos.z, type: car.type }, 'mine');
  for (const rec of fleet.left) consider(rec, 'fleet');
  for (const ch of chunks.chunks.values()) for (const rec of ch.vehicles) consider(rec, 'parked');
  for (const rec of traffic.stopped()) consider(rec, 'traffic');
  return best;
}
function getIn(text) {
  onFoot = false;
  player.active = false;
  car.engineOn = true;
  deadShown = false;
  unlockMouse();
  hud.message(text, 1.6);
}
// swap the vehicle you were in for this one (the old one stays where it is)
function takeVehicle({ rec, from }) {
  if (!missions.canCarry(SPECS[rec.type])) {
    const j = missions.job;
    hud.message(j.type === 'food' ? `Your ${j.load} crates won't fit in the ${name(rec.type)}` : `Your ${j.load} passengers won't fit in the ${name(rec.type)}`, 2);
    return;
  }
  fleet.leave(car);
  if (from === 'parked') { TAKEN.add(rec.id); chunks.rebuildAt(rec.x, rec.z); }
  else if (from === 'traffic') traffic.remove(rec.id);
  else fleet.take(rec);
  car.setSpec(rec.type, rec.col);
  car.place(rec.x, rec.y ?? world.height(rec.x, rec.z), rec.z, rec.yaw);
  car.fuel = rec.fuel; car.health = rec.health; car.ammo = rec.ammo;
  if (camMode === COCKPIT && !car.spec.cockpit) camMode = 0;
  const s = car.spec;
  getIn(from === 'fleet' ? `Back in the ${name(rec.type)}`
    : s.jet ? 'Fighter jet! W/S throttle, A/D roll, Space/Shift nose up/down, L lands it for you'
    : s.fly ? `${s.name}! Space to climb, Shift to descend`
    : from === 'traffic' ? `You took the ${name(rec.type)} - the driver legged it` : `You took the ${name(rec.type)}`);
}
function toggleVehicle() {
  if (onFoot) {
    if (player.health <= 0 || !player.onGround) return;
    const near = vehicleNearby();
    if (near && near.from === 'mine') getIn(`Back in the ${name(car.type)}`);
    else if (near) takeVehicle(near);
    else hud.message(`Your ${name(car.type)} is ${Math.round(player.pos.distanceTo(car.pos))} m away`, 1.5);
    return;
  }
  const s = car.spec;
  const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
  const rx = -fz, rz = fx;                    // the right (driver's side)
  if (s.fly && car.altitude > 0.6) {
    // out of the door in mid-air: the parachute does the rest. The helicopter
    // has nobody flying it, so it comes down (main loop: car.crashed). Out of
    // a jet it's the ejection seat: up and clear, slowed to a survivable
    // speed, falling free until 800 m above the ground
    if (autoland) endAutoland('Autopilot off');
    const k = s.jet ? Math.min(1, 20 / Math.max(1, car.speed)) : 1;
    if (s.jet) player.drop(car.pos.x, car.pos.y + 4, car.pos.z, car.heading, car.vel.x * k, car.vel.z * k, 800);
    else player.drop(car.pos.x + rx * 1.8, car.pos.y + 0.6, car.pos.z + rz * 1.8, car.heading, car.vel.x, car.vel.z);
    onFoot = true;
    player.active = true;
    car.engineOn = false;
    if (camMode === COCKPIT) camMode = 0;
    wasCockpit = null;
    hud.message(s.jet ? 'EJECT! EJECT!' : car.altitude > 3 ? 'GERONIMO!' : 'Out you hop', 2);
    lockMouse();
    return;
  }
  if (car.speed > 4) { hud.message('Slow down to get out', 1.2); return; }
  const side = s.radius + 0.5, end = Math.max(-s.size[1], s.size[3]) + 1.2;
  let spots = [[rx * side, rz * side], [-rx * side, -rz * side], [-fx * end, -fz * end], [fx * end, fz * end]];
  // from a boat you step onto the jetty or the bank - anywhere dry within a stride or two
  if (s.boat) {
    spots = [];
    for (const d of [side, side + 1.5, side + 3]) for (let k = 0; k < 8; k++) { const a = car.heading + (k * Math.PI) / 4 - Math.PI / 2; spots.push([Math.sin(a) * d, Math.cos(a) * d]); }
  }
  for (const [dx, dz] of spots) {
    if (player.place(car.pos.x + dx, car.pos.z + dz, car.heading, car.pos.y)) {
      onFoot = true;
      player.active = true;
      car.engineOn = false;
      if (camMode === COCKPIT) camMode = 0;
      wasCockpit = null;
      hud.message(aimMode === 'auto' ? 'On foot - E to get back in' : 'On foot - click to aim, E to get back in', 2.5);
      lockMouse();
      return;
    }
  }
  hud.message(s.boat ? 'Nowhere to step off - pull up at the bank or a jetty' : 'No room to get out', 1.6);
}

function setAim(mode, announce) {
  aimMode = mode;
  localStorage.setItem('zrt-aim', mode);
  for (const b of document.querySelectorAll('#aim-pick button')) b.classList.toggle('on', b.dataset.aim === mode);
  if (announce) hud.message('Aim: ' + AIM_NAMES[mode].toUpperCase(), 1.2);
}
// clicks on the setting mustn't fall through to the start screen behind it
document.getElementById('aim-pick').addEventListener('click', (e) => e.stopPropagation());
for (const b of document.querySelectorAll('#aim-pick button')) {
  b.addEventListener('click', (e) => { e.stopPropagation(); setAim(b.dataset.aim, false); });
}

// ---- weapons and the gun shop ----
function selectWeapon(id) {
  if (!id || !owns(player.inv, id)) { if (id) hud.message(`No ${WEAPONS[id].name.toLowerCase()} - try a gun shop`, 1.2); return; }
  player.inv.current = id;
  fireCooldown = Math.max(fireCooldown, 0.25);      // a moment to swap
  hud.message(WEAPONS[id].name.toUpperCase(), 0.8);
}
function cycleWeapon(dir) {
  const have = WEAPON_ORDER.filter((id) => owns(player.inv, id));
  if (have.length < 2) return;
  const i = have.indexOf(player.inv.current);
  selectWeapon(have[(i + dir + have.length) % have.length]);
}
// M inside a compound: its job board. Elsewhere: what you're meant to be doing.
function openBoard() {
  const who = onFoot ? player : car;
  const c = compoundAt(who.pos.x, who.pos.z);
  if (!c) {
    hud.message(missions.job ? `Job: ${missions.stepText()}` : 'Job boards are in the walled compounds (green on the map)', 2.5);
    return;
  }
  unlockMouse();
  mouseFire = false;
  keys.clear();
  missions.show(c, car);
}
// Gun shops come from the loaded chunks (like petrol stations). You go in by
// walking up to the glowing door.
let nearShop = null;
function findShop() {
  nearShop = null;
  if (!onFoot || player.health <= 0) return;
  for (const ch of chunks.chunks.values()) {
    for (const s of ch.shops) if (Math.hypot(s.x - player.pos.x, s.z - player.pos.z) < 2.8) { nearShop = s; return; }
  }
}
function openShop() {
  unlockMouse();
  mouseFire = false;
  keys.clear();
  shop.onClose = () => {
    saveGame();
    if (!player.inv.owned.size && !player.inv.ammo.grenades) hud.message('Unarmed. Bold.', 2);
  };
  shop.show(nearShop, player.inv);
}

// ---- the jet: autoland (L) and its camera ----
// L in the air: the jet flies itself to the nearest airport and lands - a real
// approach (flights.js planLanding), not a teleport. L again hands it back.
let autoland = null, supersonic = false;
function toggleAutoland() {
  if (autoland) { endAutoland('Autopilot off - you have control'); return; }
  if (car.onGround) { hud.message('Autoland lands you - take off first', 1.8); return; }
  if (car.health <= 0) return;
  const B = nearestAirport(world, car.pos.x, car.pos.z, 50);
  if (!B) { hud.message('No airport within 40 km', 2); return; }
  const plan = planLanding(world, { x: car.pos.x, y: car.pos.y, z: car.pos.z, h: car.heading, v: Math.max(car.v, 80) }, B);
  autoland = new Flight(world, { plan, site: B, country: world.countryAt(B.cx, B.cz) }, 0);
  autoland.t = 0; autoland.sample(0);
  autoland.blend = 1; autoland.from = [car.pitch, car.roll];      // the jet's own attitude, eased into the plan's over a second
  car.autopilot = true;
  hud.message(`Autoland: ${B.name}, ${Math.round(Math.hypot(B.cx - car.pos.x, B.cz - car.pos.z) / 1000)} km · L to take back control`, 3);
}
function stepAutoland(dt) {
  const f = autoland, ph = f.update(dt), o = f.pose;
  if (ph === 'final approach') hud.message('Established on the final approach', 2);
  if (ph === 'landing') hud.message('Touchdown', 1.5);
  f.blend = Math.max(0, f.blend - dt);
  car.pos.set(o.x, o.y, o.z);
  car.heading = o.h;
  car.pitch = -o.pitch + (f.from[0] + o.pitch) * f.blend;
  car.roll = o.bank + (f.from[1] - o.bank) * f.blend;
  car.v = o.v; car.gamma = o.pitch - (o.air ? 0.05 : 0); car.bank = o.bank;
  car.vel.set(Math.sin(o.h) * o.v, 0, Math.cos(o.h) * o.v); car.vy = 0;
  car.onGround = !o.air;
  car.throttle = o.air ? 0.25 : 0.05;
  if (f.t >= f.plan.total) endAutoland(`Landed at ${f.dest.site.name} - stop here to refuel`);
}
function endAutoland(msg) {
  const f = autoland;
  autoland = null;
  car.autopilot = false;
  if (f && f.t >= f.plan.total) { car.v = 0; car.vel.set(0, 0, 0); car.onGround = true; car.gamma = 0; car.bank = 0; car.throttle = 0; }
  hud.message(msg, 2.5);
}
// Behind the jet along its flight path, rolled a little with it, so a dive
// looks like a dive and a turn like a turn. TRAP: the OFFSET is smoothed, not
// the position - at 400 m/s a lagging camera would fall hundreds of metres behind
const _jOff = new THREE.Vector3(), _jWant = new THREE.Vector3(), _jF = new THREE.Vector3(), _jU = new THREE.Vector3();
function jetCamera(dt) {
  const cockpit = camMode === COCKPIT;
  if (wasCockpit !== 'jet' + cockpit) {
    wasCockpit = 'jet' + cockpit;
    car.setCockpit(false);
    car.exterior.visible = !cockpit;
    camera.fov = cockpit ? 75 : 70; camera.near = 0.5;
    camera.updateProjectionMatrix();
    _jOff.set(0, 0, 0);
  }
  const h = car.heading, g = -car.pitch, r = car.roll;
  _jF.set(Math.sin(h) * Math.cos(g), Math.sin(g), Math.cos(h) * Math.cos(g));
  // up: the jet's up, rolled (the left side is (cos h, 0, -sin h); a positive roll lifts it)
  const u0x = -Math.sin(g) * Math.sin(h), u0y = Math.cos(g), u0z = -Math.sin(g) * Math.cos(h), cr = Math.cos(r), sr = Math.sin(r);
  _jU.set(u0x * cr - Math.cos(h) * sr, u0y * cr, u0z * cr + Math.sin(h) * sr);
  shake = Math.max(0, shake - dt * 0.6);
  if (cockpit) {
    camera.position.copy(car.pos).addScaledVector(_jF, 4.2).addScaledVector(_jU, 3.5);
    camera.up.copy(_jU);
    _look.copy(camera.position).addScaledVector(_jF, 100);
    camera.lookAt(_look);
    return;
  }
  const k = camMode === 1 ? 1.7 : camMode === 3 ? 3.2 : camMode === 2 ? 0.7 : 1;      // far, drone and close sit further back / nearer
  _jWant.copy(_jF).multiplyScalar(-30 * k).addScaledVector(_jU, 7 * k);
  if (_jOff.lengthSq() === 0) _jOff.copy(_jWant);
  _jOff.lerp(_jWant, 1 - Math.exp(-dt * 4));
  camera.position.copy(car.pos).add(_jOff);
  const gy = world.height(camera.position.x, camera.position.z) + 1.5;
  if (camera.position.y < gy) camera.position.y = gy;
  if (shake > 0.002) { camera.position.x += (Math.random() - 0.5) * shake * 3; camera.position.y += (Math.random() - 0.5) * shake * 3; }
  camera.up.set(0, 1, 0).lerp(_jU, 0.5).normalize();
  _look.copy(car.pos).addScaledVector(_jF, 40).addScaledVector(_jU, 3);
  camera.lookAt(_look);
}

// ---- a seat at the robots v zombies: at any arena or robot pit, E sits you
// in the stands looking down on the floor; A/D look round; E again to leave
function showNearby() {
  const p = player.pos;
  for (const list of shows.stages.values()) for (const st of list) {
    const d = Math.hypot(st.x - p.x, st.z - p.z);
    if (d < (st.size === 'grand' ? Math.max(st.rx, st.rz) * 3.2 : st.rx * 4.5)) return st;
  }
  return null;
}
function takeSeat(st) {
  seat = { st, a: Math.atan2(player.pos.x - st.x, player.pos.z - st.z), from: player.pos.clone() };
  player.active = false;
  unlockMouse();
  hud.message(`${st.name}: robots v zombies. A / D look round · E to leave`, 3.5);
}
function leaveSeat(quiet) {
  if (!seat) return;
  player.pos.copy(seat.from); player.vel.set(0, 0, 0); player.vy = 0;
  player.active = true;
  seat = null;
  if (!quiet) { hud.message('Back outside', 1.2); lockMouse(); }
}
// high in the stands (a national arena) or the top tiers (a pit), looking down at the floor
function seatCamera(dt) {
  if (wasCockpit !== 'seat') { wasCockpit = 'seat'; car.setCockpit(false); camera.fov = 60; camera.near = 0.3; camera.up.set(0, 1, 0); camera.updateProjectionMatrix(); }
  const st = seat.st, grand = st.size === 'grand';
  const turn = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
  seat.a += (turn * 0.5 + 0.015) * dt;
  // TRAP: sit ON the stands, not in them. The tiers rise evenly from the
  // floor's edge to the outer wall (a national arena: 40 x 26 m floor, 100 x
  // 84 m wall, 46 m high - deeper on the short sides), so a seat 45% of the way
  // out is 45% of the way up; the eye goes 6 m above that
  const f = 0.45, out = (r, long) => 1 + f * ((long ? 100 / 40 : 84 / 26) - 1);
  const longX = st.rx >= st.rz, kx = grand ? out(st.rx, longX) : 1.9, kz = grand ? out(st.rz, !longX) : 1.9, up = grand ? 46 * f + 6 : 10.5;
  _eye.set(st.x + Math.sin(seat.a) * st.rx * kx, st.y + up, st.z + Math.cos(seat.a) * st.rz * kz);
  if (camera.position.distanceTo(_eye) > 20) camera.position.copy(_eye); else camera.position.lerp(_eye, 1 - Math.exp(-dt * 4));
  _look.set(st.x, st.y + (grand ? 2 : 1), st.z);
  camera.lookAt(_look);
}

// ---- getting somewhere at once: the sat nav's teleport, and the start screen ----
// Never somewhere daft: satnav.js safeSpot puts you on a road on dry land,
// outside every building, never on a roof. If you're in a vehicle it comes too
function teleportTo(x, z, heading = 0, name = '') {
  if (flights.flight) { hud.message('You can’t teleport off a plane', 2); return null; }
  if (events.ev) { hud.message('Finish the race first', 2); return null; }
  if (golf.on) { golf.quit(); player.golf = null; }
  if (skiing.active) { skiing.quit(); player.ski = null; }
  if (seat) leaveSeat(true);
  if (riding) { riding = null; player.active = true; }
  if (autoland) endAutoland('Autopilot off');
  chunks.update(x, z, 1e9);                                  // the world there first: the checks need it
  const spot = safeSpot(world, chunks, x, z, heading), y = world.height(spot.x, spot.z);
  if (onFoot) {
    player.pos.set(spot.x, y, spot.z); player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
    player.heading = spot.heading; player.pitch = -0.05; player.chute = 0; player.chuteState = null;
  } else {
    car.place(spot.x, y, spot.z, spot.heading);
    car.engineOn = true;
  }
  zombies.list.length = 0; dragon.reset(); run.lastX = NaN; hud.selected = null;
  wasCockpit = null;
  if (name) hud.message(spot.moved ? `${name} - just down the road` : `Welcome to ${name}`, 2.5);
  return spot;
}
function outOnFoot() { if (!onFoot) { onFoot = true; player.active = true; car.engineOn = false; } }
function onFootAt(x, z, heading) {
  outOnFoot();
  player.pos.set(x, world.height(x, z), z); player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
  player.heading = heading; player.pitch = -0.05;
}
// Where do you want to begin? (the start screen)
function begin(kind) {
  if (started) return;
  start();
  if (kind === 'drive') return;
  const near = (type) => nearestSite(world, type, 0, 0, 60);
  const atGate = (s) => { const g = siteGate(s); return teleportTo(g.x, g.z, g.heading, s.name); };
  // a car for the races (not a helicopter, a boat or a tank)
  if ((kind === 'race' || kind === 'derby') && (car.spec.fly || car.spec.boat || car.spec.tracks)) car.setSpec('car');
  if (kind === 'ski') {
    // the nearest ski resort to the start: on foot at the bottom of its lift
    let best = null;
    for (let i = -14; i <= 14; i++) for (let j = -14; j <= 14; j++) {
      const r = resortFor(world, world.settlementAt(i, j));
      if (r && (!best || Math.hypot(r.base.x, r.base.z) < Math.hypot(best.base.x, best.base.z))) best = r;
    }
    if (!best) { hud.message('No ski resort near here', 3); return; }
    // your car parked a little way back down the hill, you on foot by the station
    const L = best.lift, x = L.A.x - L.ux * 10, z = L.A.z - L.uz * 10;
    if (!teleportTo(L.A.x - L.ux * 40, L.A.z - L.uz * 40, Math.atan2(L.ux, L.uz), best.name)) return;
    onFootAt(x, z, Math.atan2(L.ux, L.uz));
    hud.message(`${best.name}, above ${best.town}: E at the lift to go up`, 5);
    return;
  }
  if (kind === 'golf') {
    const s = near('golf'); if (!s || !atGate(s)) return;
    const c = courseOf(world, s), h = c.holes[0];
    const [tx, tz] = world.siteToWorld(s, ...h.tee);
    chunks.update(tx, tz, 1e9);
    onFootAt(tx, tz, 0);
    golf.start({ s, c, h }); player.golf = golf.stance();
    hud.message(`${s.name}, hole 1. Hold to swing back, let go, click in the green`, 4);
  } else if (kind === 'robots') {
    const cap = world.capitalOf(world.countryAt(0, 0)), s = cap && cap.arena;
    if (!s || !atGate(s)) return;
    if (!onFoot) toggleVehicle();            // out of the car at the gate (so leaving your seat puts you back there)
    const st = [...shows.stages.values()].flat().find((t) => t.id === `amphi${s.i},${s.j}`);
    if (st) takeSeat(st);
  } else if (kind === 'airport') {
    const s = near('airport'); if (!s || !atGate(s)) return;
    const d = flights.doorOf(s);
    onFootAt(d.x, d.z, d.heading + Math.PI);
    hud.message(`${s.name}: E at the lit DEPARTURES door`, 4);
  } else if (kind === 'jet') {
    const s = near('airport'); if (!s || !atGate(s)) return;
    const [x0, z0] = world.siteToWorld(s, 60, 255), [x1, z1] = world.siteToWorld(s, 61, 255);
    chunks.update(x0, z0, 1e9);
    car.setSpec('jet'); car.place(x0, world.height(x0, z0), z0, Math.atan2(x1 - x0, z1 - z0)); car.engineOn = true;
    hud.message('Fighter jet: W throttle up, Space to pull up past 160 mph · L lands it for you', 5);
  } else if (kind === 'race') {
    const s = near('race'); if (!s || !atGate(s)) return;
    siteItems(world, s);
    const t = s.track, i = t.start;
    chunks.update(t.x[i], t.z[i], 1e9);
    car.place(t.x[i], world.height(t.x[i], t.z[i]), t.z[i], Math.atan2(t.tx[i], t.tz[i]));
  } else if (kind === 'derby') {
    const s = near('derby'); if (!s || !atGate(s)) return;
    siteItems(world, s);
    const a = s.arena;
    chunks.update(a.x, a.z, 1e9);
    car.place(a.x, world.height(a.x, a.z), a.z, car.heading);
  } else if (kind === 'estate') {
    const s = near('estate'); if (!s || !atGate(s)) return;
    hud.message(`${s.name} - the supercars are in the garages`, 4);
  }
}

// ---- golf: you stand at the ball, the swing is golfplay.js's ----
function playGolf(dt) {
  const r = golf.update(dt, keys);
  if (golf.on) {
    const st = golf.stance();
    player.golf = st;
    player.pos.set(st.x, world.height(st.x, st.z), st.z);
    player.heading = st.heading;
    player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
  } else player.golf = null;
  if (r && r.done) lockMouse();
}

// ---- flights: the departures door at the front of every airport terminal ----
let nearDesk = null;
function findDesk() {
  nearDesk = !flights.flight && onFoot && player.onGround && player.health > 0 ? flights.deskAt(player.pos.x, player.pos.z) : null;
}
function openDepartures() {
  unlockMouse();
  mouseFire = false;
  keys.clear();
  flights.show(nearDesk, player.inv);
}
// you're on: the plane has you now (main loop: fly)
flights.onBuy = (f) => {
  if (!onFoot) { onFoot = true; car.engineOn = false; }
  player.active = false;
  flightCam = 0;
  saveGame();
  hud.message(`Welcome aboard Zombie Air flight ZA${f.number} to ${f.dest.site.name}`, 4);
};
// the cabin crew, at each stage of the flight
function cabin(phase, f) {
  const place = f.dest.site.name.replace(' International Airport', '');
  const say = {
    pushback: 'Cabin crew, doors to automatic',
    'take-off': 'Cabin crew, seats for take-off',
    cruising: 'We’ve reached our cruising altitude. The zombies can’t get you up here',
    descending: `We’re starting our descent into ${place}. Seat backs upright, please`,
    landing: `Welcome to ${f.dest.country.name}. Please stay in your seat until we’re at the gate`,
    arrived: 'Thank you for flying Zombie Air',
  }[phase];
  if (say) hud.message(say, 3.5);
}
// in the plane: you go where it goes (hold Space to speed up, except while
// it's close to the ground and moving fast - the world has to keep up)
function fly(dt) {
  const f = flights.flight, o = f.pose;
  const fast = keys.has('Space') && (o.agl > 500 || (!o.air && o.kind !== 'roll' && o.kind !== 'land'));
  const ph = f.update(dt * (fast ? 4 : 1));
  if (ph) cabin(ph, f);
  player.pos.set(o.x, o.y + 4, o.z);
  player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
  if (f.done) arrive(f);
}
// off the plane, through the terminal, out of the front door
function arrive(f) {
  const d = flights.doorOf(f.dest.site);
  flights.flight = null;
  player.active = true;
  player.pos.set(d.x, world.height(d.x, d.z), d.z);
  player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
  player.heading = d.heading; player.pitch = -0.05;
  hud.message(`${f.dest.site.name} · your ${name(car.type)} is back at ${f.from.name.replace(' International Airport', '')}`, 4);
  lockMouse();
}
function flightCamera(dt) {
  if (wasCockpit !== 'flight') { wasCockpit = 'flight'; car.setCockpit(false); camera.fov = 68; camera.near = 0.3; camera.updateProjectionMatrix(); }
  flights.flight.camera(camera, flightCam, dt, _look, _eye, _up);
}

// The run's score: kills, distance and time since the start (or the last resurrection)
const run = { t: 0, dist: 0, lastX: 0, lastZ: 0 };
function resetRun() { run.t = 0; run.dist = 0; run.lastX = NaN; zombies.kills = 0; }
const score = () => zombies.kills * 10 + Math.floor(run.dist / 100);

// Dying on foot is game over. The jokes are the resurrection offer.
const RESURRECT_LINES = [
  'Good news: death is mostly a mindset. Your car is right where you left it, keys in the ignition.',
  'The zombies have lodged a complaint. Apparently you were very chewy. Back to the car?',
  'Technically you are one of them now. But we know a guy. Wake up in the driver\'s seat?',
  'Your insurance covers one resurrection per apocalypse. Terms and conditions apply. Claim it?',
  'Walking was a bold choice. The car has doors and a gun. Shall we try that again?',
  'You have been recycled. Please collect your body from the car.',
];
let gameOver = false, deathT = 0;
function showGameOver() {
  gameOver = true;
  hud.el.msg.style.opacity = 0;     // no stale message behind the title
  unlockMouse();
  mouseFire = false;
  const best = Math.max(score(), parseInt(localStorage.getItem('zrt-best') || '0', 10));
  localStorage.setItem('zrt-best', best);
  const mins = Math.floor(run.t / 60), secs = Math.floor(run.t % 60);
  document.getElementById('go-score').textContent = score();
  document.getElementById('go-best').textContent = best;
  document.getElementById('go-kills').textContent = zombies.kills;
  document.getElementById('go-dist').textContent = (run.dist / 1000).toFixed(1) + ' km';
  document.getElementById('go-time').textContent = `${mins}:${String(secs).padStart(2, '0')}`;
  document.getElementById('go-line').textContent = RESURRECT_LINES[Math.floor(Math.random() * RESURRECT_LINES.length)];
  document.getElementById('gameover').classList.remove('hidden');
}
function resurrect() {
  document.getElementById('gameover').classList.add('hidden');
  gameOver = false;
  onFoot = false;
  player.active = false;
  player.health = 100;
  // the resurrection kit includes a pistol, in case you sold yours
  player.inv.owned.add('pistol');
  player.inv.ammo['9mm'] = Math.max(player.inv.ammo['9mm'], 24);
  car.engineOn = true;
  car.health = Math.max(car.health, 50);
  car.fuel = Math.max(car.fuel, 25);
  // clear the crowd round the car so you don't die again on the spot
  zombies.list = zombies.list.filter((z) => Math.hypot(z.x - car.pos.x, z.z - car.pos.z) > 40);
  resetRun();
  dragon.reset();
  deadShown = false;
  hud.message('Resurrected. Maybe stay in the car.', 3);
}
document.getElementById('go-resurrect').addEventListener('click', resurrect);
// Restart means a fresh start: the saved kit goes too
document.getElementById('go-restart').addEventListener('click', () => { wipeSave(); location.reload(); });

// The start screen shows what you've got saved, with a way to forget it
(function showSaved() {
  const el = document.getElementById('save-line'), inv = player.inv;
  if (!localStorage.getItem(SAVE_KEY)) { el.classList.add('hidden'); return; }
  const kit = WEAPON_ORDER.filter((id) => owns(inv, id)).map((id) => WEAPONS[id].name).join(', ') || 'no weapons';
  const ride = car.type !== 'car' ? ` · ${car.spec.name}` : '';
  document.getElementById('save-kit').textContent = `£${inv.cash} · ${kit}${ride}`;
  el.addEventListener('click', (e) => e.stopPropagation());
  document.getElementById('save-forget').addEventListener('click', () => {
    wipeSave();
    location.reload();
  });
})();

const _fwd = new THREE.Vector3(), _muzzle = new THREE.Vector3(), _end = new THREE.Vector3();
const _desired = new THREE.Vector3(), _look = new THREE.Vector3();

// ---- weapons on foot ----
// Every shot starts from the same ray: from the camera through the screen
// centre (where the crosshair is). The aim setting decides what happens when
// that ray misses; the weapon's kind decides what the shot does.
const _o = new THREE.Vector3(), _d = new THREE.Vector3(), _c = new THREE.Vector3(), _p = new THREE.Vector3();
const _u = new THREE.Vector3(), _v = new THREE.Vector3();
// a random direction within `spread` radians of `dir`
function jitter(dir, spread, out) {
  if (!spread) return out.copy(dir);
  _u.set(-dir.z, 0, dir.x).normalize(); _v.crossVectors(dir, _u);
  const a = Math.random() * Math.PI * 2, r = spread * Math.sqrt(Math.random());
  return out.copy(dir).addScaledVector(_u, Math.cos(a) * r).addScaledVector(_v, Math.sin(a) * r).normalize();
}
const LASER = [1, 0.25, 0.85], PELLET = [1, 0.85, 0.5], RIFLE = [1, 1, 0.85];
// Is there a clear line from `from` to a zombie's chest? (auto/assisted aim
// and the car's turret mustn't lock on to zombies behind buildings)
const _los = new THREE.Vector3();
function canSee(from, z) {
  _los.set(z.x - from.x, z.y + 1.2 - from.y, z.z - from.z);
  const dist = _los.length();
  _los.divideScalar(dist || 1);
  return chunks.rayBlock(from, _los, dist) >= dist - 0.3;
}
function footShoot(dt) {
  camera.getWorldPosition(_o);
  camera.getWorldDirection(_d);
  const inv = player.inv, w = WEAPONS[inv.current];
  if (w.kind === 'throw') target = null;
  else if (aimMode === 'auto') target = zombies.findTarget(player, Math.min(w.range, 70), 0.7);
  else if (aimMode === 'assist') target = zombies.nearestToRay(_o, _d, w.range);
  else target = null;
  // the dragon trumps zombies for the aim assists: it's the thing trying to kill you
  if (aimMode !== 'mouse' && w.kind !== 'throw' && dragon.target && dragon.pos.distanceTo(_o) < w.range) {
    _v.subVectors(dragon.pos, _o).normalize();
    if (aimMode === 'auto' || _v.dot(_d) > Math.cos(0.3)) target = dragon;
  }
  if (target && !canSee(_o, target)) target = null;     // no locking on through walls
  fireCooldown -= dt;
  ammoMsgT -= dt;
  if (!input.fire || player.health <= 0 || fireCooldown > 0) return;
  if (inv.ammo[w.ammo] <= 0) {
    if (ammoMsgT <= 0) { hud.message(`Out of ${AMMO[w.ammo].name.toLowerCase()} - Q to switch, or find a gun shop`, 1.6); ammoMsgT = 1.6; }
    return;
  }
  fireCooldown = w.cooldown;
  inv.ammo[w.ammo]--;
  player.recoil = 1;
  zombies.noise = 4;
  shake = Math.max(shake, w.kind === 'spread' ? 0.08 : 0.03);
  player.muzzle(_muzzle);

  if (w.kind === 'throw') {
    grenades.throw(_muzzle, _d);
    if (!inv.ammo.grenades) cycleWeapon(1);
    return;
  }
  // which way the shot goes: the crosshair, unless the aim setting steers it
  // to a target (auto always; assisted only if the exact ray misses)
  const exact = aimMode === 'auto' ? null : zombies.rayHit(_o, _d, chunks.rayBlock(_o, _d, w.range));
  _c.copy(_d);
  if (!exact && target) _c.set(target.x - _o.x, target.y + 1.2 - _o.y, target.z - _o.z).normalize();

  if (w.kind === 'beam') {
    // the laser burns through everything in line - up to the first wall
    const reach = chunks.rayBlock(_o, _c, w.range);
    for (const h of zombies.rayHitAll(_o, _c, reach)) zombies.hit(h.z, w.damage, _c.x * 4, 3, _c.z * 4);
    if (dragon.rayHit(_o, _c, reach) !== null) dragon.hit(w.damage);
    _end.copy(_o).addScaledVector(_c, reach);
    fx.tracer(_muzzle, _end, LASER, 0.14);
    return;
  }
  if (w.pierce) {
    // a rifle round goes on through the first few zombies in line, up to a wall
    const reach = chunks.rayBlock(_o, _c, w.range), hits = zombies.rayHitAll(_o, _c, reach).slice(0, w.pierce);
    for (const h of hits) zombies.hit(h.z, h.head ? w.head : w.damage, _c.x * w.knock, 3, _c.z * w.knock);
    const dh = dragon.rayHit(_o, _c, reach);
    if (dh !== null) dragon.hit(w.damage * 3);
    _end.copy(_o).addScaledVector(_c, hits.length === w.pierce ? hits[hits.length - 1].t : reach);
    fx.tracer(_muzzle, _end, RIFLE, 0.12);
    shake = Math.max(shake, 0.12);
    return;
  }
  const n = w.kind === 'spread' ? w.pellets : 1;
  for (let i = 0; i < n; i++) {
    jitter(_c, w.spread, _p);
    const reach = chunks.rayBlock(_o, _p, w.range);       // shots stop at buildings
    const hit = zombies.rayHit(_o, _p, reach);
    const dh = dragon.rayHit(_o, _p, reach);
    if (dh !== null && (!hit || dh < hit.t)) {
      dragon.hit(w.damage);
      _end.copy(_o).addScaledVector(_p, dh);
    } else if (hit) {
      const k = w.knock || 6;
      zombies.hit(hit.z, hit.head ? w.head : w.damage, _p.x * k, 2 + Math.random() * 2, _p.z * k);
      _end.set(hit.x, hit.y, hit.z2);
    } else {
      _end.copy(_o).addScaledVector(_p, reach);         // the spark lands on the wall
    }
    fx.tracer(_muzzle, _end, n > 1 ? PELLET : null);
  }
}

// The vehicle's own gun (vehicles.js GUNS): it auto-aims like the car's
// turret always has. Some vehicles have none - vans don't come armed.
function shoot(dt) {
  if (onFoot) return footShoot(dt);
  const s = car.spec, g = GUNS[s.gun];
  if (!g) {
    target = null;
    ammoMsgT -= dt;
    if (input.fire && ammoMsgT <= 0 && !DEMO) { hud.message(`The ${name(car.type)} has no gun`, 1.2); ammoMsgT = 1.5; }
    return;
  }
  // the gun's pivot in the world: it can't lock on to zombies behind buildings
  const ch = Math.cos(car.heading), sh = Math.sin(car.heading), [tx, ty, tz] = s.turret;
  _o.set(car.pos.x + tx * ch + tz * sh, car.pos.y + ty + 0.3, car.pos.z - tx * sh + tz * ch);
  // a dragon in range is target number one; otherwise the best zombie ahead
  target = dragon.target && dragon.pos.distanceTo(_o) < g.range && canSee(_o, dragon) ? dragon : zombies.findTarget(car, g.range);
  if (target && target !== dragon && !canSee(_o, target)) target = null;
  // swing the turret towards the target
  let want = 0;
  if (target) {
    want = Math.atan2(target.x - _o.x, target.z - _o.z) - car.heading;
    want = Math.atan2(Math.sin(want), Math.cos(want));
  }
  let diff = want - car.turretYaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  car.turretYaw += diff * Math.min(1, dt * 14);

  fireCooldown -= dt;
  ammoMsgT -= dt;
  if (!input.fire || car.health <= 0 || fireCooldown > 0) return;
  if (car.ammo <= 0) {
    if (ammoMsgT <= 0) { hud.message(`OUT OF ${g.label} — find a yellow crate`, 1.5); ammoMsgT = 1.5; }
    return;
  }
  fireCooldown = g.cooldown;
  car.ammo--;
  zombies.noise = 4;
  const a = car.heading + car.turretYaw;
  const dx = Math.sin(a), dz = Math.cos(a);
  const barrel = g.cannon ? 5.3 : 1.6;
  _muzzle.set(_o.x + dx * barrel, _o.y - 0.1, _o.z + dz * barrel);
  if (g.cannon) {
    // the shell flies at the target's chest (or straight ahead) and goes off where it lands
    if (target) _d.set(target.x - _muzzle.x, target.y + 1 - _muzzle.y, target.z - _muzzle.z).normalize();
    else _d.set(dx, 0.02, dz).normalize();
    grenades.fire(_muzzle, _d, g.speed, g.blast);
    fx.tracer(_muzzle, _end.copy(_muzzle).addScaledVector(_d, 2), [1, 0.9, 0.5], 0.1);
    shake = Math.max(shake, 0.25);
    car.impact = Math.max(car.impact, 4);
    return;
  }
  if (target === dragon) {
    _end.set(dragon.pos.x + (Math.random() - 0.5) * 1.5, dragon.pos.y + (Math.random() - 0.5) * 1.5, dragon.pos.z + (Math.random() - 0.5) * 1.5);
    dragon.hit(g.damage);
  } else if (target) {
    _end.set(target.x + (Math.random() - 0.5) * 0.3, target.y + 1.1 + Math.random() * 0.5, target.z);
    zombies.hit(target, g.damage, dx * 9, 3 + Math.random() * 3, dz * 9);
  } else {
    // no target: the burst flies ahead and stops at the first wall
    _d.set(dx, (Math.random() - 0.5) / 90, dz).normalize();
    _end.copy(_muzzle).addScaledVector(_d, chunks.rayBlock(_muzzle, _d, 90));
  }
  fx.tracer(_muzzle, _end);
  shake = Math.max(shake, 0.05);
}

const _eye = new THREE.Vector3(), _up = new THREE.Vector3();
let wasCockpit = null;

// Over-the-shoulder camera on foot: behind and to the right of your head,
// looking where you aim. It's pulled in if a wall is in the way, so it never
// ends up inside a building (which would fill the screen with black faces).
const _head = new THREE.Vector3(), _aim = new THREE.Vector3(), _cam = new THREE.Vector3();
// the sniper rifle's scope (right mouse, held): you look down it from your eye, zoomed
let scoped = false;
function footCamera(dt) {
  const w = WEAPONS[player.inv.current];
  if (scoped && (!w.scope || player.health <= 0)) scoped = false;
  player.scoped = scoped;
  document.getElementById('scope').classList.toggle('hidden', !scoped);
  if (scoped) {
    wasCockpit = 'scope';
    const fov = 70 / w.scope;
    if (Math.abs(camera.fov - fov) > 0.01) { camera.fov = fov; camera.near = 0.1; camera.updateProjectionMatrix(); }
    const h = player.heading, p = player.pitch;
    _aim.set(Math.sin(h) * Math.cos(p), Math.sin(p), Math.cos(h) * Math.cos(p));
    camera.position.set(player.pos.x, player.pos.y + 1.62, player.pos.z).addScaledVector(_aim, 0.4);
    _look.copy(camera.position).addScaledVector(_aim, 40);
    camera.lookAt(_look);
    return;
  }
  if (wasCockpit !== 'foot') {
    wasCockpit = 'foot';
    car.setCockpit(false);
    camera.fov = 70; camera.near = 0.1; camera.up.set(0, 1, 0);
    camera.updateProjectionMatrix();
  }
  const h = player.heading, p = player.pitch;
  const dead = player.health <= 0;
  _aim.set(Math.sin(h) * Math.cos(p), Math.sin(p), Math.cos(h) * Math.cos(p));
  const rx = -Math.cos(h), rz = Math.sin(h);
  // shoulder offset: you stand left of the crosshair, so you never hide what you're aiming at
  // under a parachute the camera hangs further back and higher, so you see the canopy
  const ch = player.chuteState === 'open' ? player.chute : 0;
  _head.set(player.pos.x + rx * 1.05, player.pos.y + 2.05 + ch * 2.5, player.pos.z + rz * 1.05);
  const back = dead ? 7 : 3.1 + ch * 6;
  let reach = back;
  for (let t = 0.5; t <= back; t += 0.5) {
    const x = _head.x - _aim.x * t, y = _head.y - _aim.y * t + (dead ? t * 0.6 : 0), z = _head.z - _aim.z * t;
    if (chunks.collidersNear(x, z, 0.3, _camCols).some((c) => y < c.top && x > c.x0 - 0.3 && x < c.x1 + 0.3 && z > c.z0 - 0.3 && z < c.z1 + 0.3)) { reach = t - 0.5; break; }
  }
  _cam.set(_head.x - _aim.x * reach, _head.y - _aim.y * reach + (dead ? reach * 0.6 : 0), _head.z - _aim.z * reach);
  const g = world.height(_cam.x, _cam.z) + 0.4;
  if (_cam.y < g) _cam.y = g;
  // TRAP: a long way off (you just bailed out of a helicopter): cut, don't swoop
  if (camera.position.distanceTo(_cam) > 15) camera.position.copy(_cam);
  else camera.position.lerp(_cam, 1 - Math.exp(-dt * 25));
  shake = Math.max(0, shake - dt * 0.3);
  if (shake > 0.002) camera.position.y += (Math.random() - 0.5) * shake;
  _look.copy(_head).addScaledVector(_aim, 40);
  camera.lookAt(_look);
}
const _camCols = [];

function updateCamera(dt) {
  if (seat) return seatCamera(dt);
  if (golf.on) {
    if (wasCockpit !== 'golf') { wasCockpit = 'golf'; car.setCockpit(false); camera.fov = 62; camera.near = 0.1; camera.updateProjectionMatrix(); }
    return golf.camera(camera, dt, _eye, _look);
  }
  if (skiing.active) {
    if (wasCockpit !== 'ski') { wasCockpit = 'ski'; car.setCockpit(false); camera.fov = 68; camera.near = 0.1; camera.updateProjectionMatrix(); }
    return skiing.camera(camera, dt, _eye, _look);
  }
  if (flights.flight) return flightCamera(dt);
  if (riding) return trainCamera(dt);
  if (onFoot) return footCamera(dt);
  if (car.spec.jet) return jetCamera(dt);
  const cockpit = camMode === COCKPIT && !!car.spec.cockpit;
  if (cockpit !== wasCockpit) {
    wasCockpit = cockpit;
    car.setCockpit(cockpit);
    camera.fov = cockpit ? 78 : 68;
    camera.near = cockpit ? 0.05 : 0.3;
    camera.updateProjectionMatrix();
    if (!cockpit) camera.up.set(0, 1, 0);
  }
  // sat-nav arrow on the dashboard
  car.navAngle = hud.selected ? relative(car, hud.selected.x, hud.selected.z).angle : null;

  if (cockpit) {
    // the driver's eye rides with the car body, so it pitches and rolls
    // over bumps, crests and jumps
    car.root.updateMatrixWorld(true);
    _eye.set(DRIVER.x, DRIVER.eyeY, DRIVER.eyeZ);
    car.body.localToWorld(_eye);
    _look.set(DRIVER.x, DRIVER.eyeY - 0.35, DRIVER.eyeZ + 10);
    car.body.localToWorld(_look);
    _up.set(0, 1, 0).transformDirection(car.body.matrixWorld);
    shake = Math.max(shake * Math.exp(-dt * 7), car.impact * 0.02);
    if (shake > 0.002) { _eye.x += (Math.random() - 0.5) * shake; _eye.y += (Math.random() - 0.5) * shake; }
    camera.position.copy(_eye);
    camera.up.copy(_up);
    camera.lookAt(_look);
    return;
  }

  // bigger vehicles get the camera further back (a helicopter's rotor is 12 m across)
  const view = CAMS[camMode] || CAMS[0], dist = view[0] * car.spec.cam, height = view[1] * car.spec.cam;
  car.forward(_fwd);
  _desired.set(car.pos.x - _fwd.x * dist, car.pos.y + height, car.pos.z - _fwd.z * dist);
  const k = 1 - Math.exp(-dt * 5);
  if (camera.position.distanceTo(_desired) > 60) camera.position.copy(_desired);   // a cut, not a long swoop
  else camera.position.lerp(_desired, k);
  const g = world.height(camera.position.x, camera.position.z) + 1.2;
  if (camera.position.y < g) camera.position.y = g;
  shake = Math.max(shake * Math.exp(-dt * 7), car.impact * 0.04);
  if (shake > 0.002) {
    camera.position.x += (Math.random() - 0.5) * shake;
    camera.position.y += (Math.random() - 0.5) * shake;
  }
  _look.set(car.pos.x + _fwd.x * 4, car.pos.y + 1.4, car.pos.z + _fwd.z * 4);
  camera.lookAt(_look);
}

// ---------------------------------------------------------------- loop
const clock = new THREE.Clock();
let time = 0;
let splashMsg = false;
let NAV_TEST = parseInt(params.get('nav') || '0', 10);
let lastDt = 0;
camera.position.set(car.pos.x, car.pos.y + 5, car.pos.z - 12);

const focusPos = () => (onFoot ? player.pos : car.pos);
// ---- trains: the lines near you, whether you're riding one
let railLines = [], railT = 0, riding = null;
const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
// Where you are at a station, if you're at one: at the lift's street door
// ('door'), or up on the platform ('platform', with `lift` true when you're
// by the lift's top)
function stationSpot() {
  if (!onFoot || riding || flights.flight || !player.onGround) return null;
  const x = player.pos.x, y = player.pos.y, z = player.pos.z;
  for (const ch of chunks.chunks.values()) for (const p of ch.platforms) {
    const r = p.plat;
    if (r && x > r.x0 && x < r.x1 && z > r.z0 && z < r.z1 && Math.abs(y - p.top) < 0.5) return { p, where: 'platform', lift: Math.hypot(p.lift[0] - x, p.lift[1] - z) < 3 };
    if (Math.hypot(p.x - x, p.z - z) < 3.2 && y < p.top - 3) return { p, where: 'door' };
  }
  return null;
}
const platformNearby = () => { const s = stationSpot(); return s && s.p; };
// the lift: up from the street door to the platform, or back down
function lift(p, up) {
  if (up) { player.pos.set(p.lift[0], p.top, p.lift[1]); hud.message(`${p.name} - trains to ${p.dest}`, 2); }
  else { player.pos.set(p.x, world.height(p.x, p.z), p.z); hud.message('Ground floor', 1.2); }
  player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
}
// E at a station: lift up, board, or lift down
function stationKey(spot) {
  const p = spot.p, st = trainAt(p.line, time);
  if (spot.where === 'door') return lift(p, true);
  if (st.end === p.end) return boardTrain(p);
  if (spot.lift) return lift(p, false);
  hud.message(`The train to ${p.dest} is due in ${mmss(nextAt(p.line, p.end, time))}`, 2.5);
}
function boardTrain(p) {
  const st = trainAt(p.line, time);
  if (st.end !== p.end) { hud.message(`The train to ${p.dest} is due in ${mmss(nextAt(p.line, p.end, time))}`, 2.5); return; }
  riding = { line: p.line };
  player.active = false;
  unlockMouse();
  mouseFire = false;
  hud.message(`All aboard for ${p.dest}`, 2.5);
}
// off onto the platform: the steps or the lift take you down to the street
function leaveTrain(st) {
  const L = st.line || riding.line, sc = st.end ? L.s1 : L.s0;
  const [x, z] = railPos(L, sc - 6 * (st.end ? 1 : -1), -9.8 /* the road-side platform, 9.8 m out from the road's centre line */), y = railY(world, L, sc) + 1;
  riding = null;
  player.active = true;
  player.pos.set(x, y, z); player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
  player.heading = Math.atan2(...(L.vertical ? [0, st.end ? 1 : -1] : [st.end ? 1 : -1, 0]));
  player.pitch = -0.05;
  hud.message('Mind the gap - the steps and the lift go down to the street', 2.5);
  lockMouse();
}
// on the train: you go where it goes
function ride(dt) {
  const L = riding.line, st = trainAt(L, time);
  const [x, z] = trackPos(L, st.s, 0);
  player.pos.set(x, railY(world, L, st.s) + 1.5, z);
  player.vel.set(0, 0, 0); player.vy = 0; player.onGround = true;
  riding.st = st;
}
// alongside the train, a little behind and above, looking at it
const _tc = new THREE.Vector3(), _tl = new THREE.Vector3();
function trainCamera(dt) {
  if (wasCockpit !== 'train') { wasCockpit = 'train'; car.setCockpit(false); camera.fov = 68; camera.near = 0.3; camera.up.set(0, 1, 0); camera.updateProjectionMatrix(); }
  const L = riding.line, st = riding.st || trainAt(L, time), d = st.dir;
  const s = st.s - d * 30;
  const [x, z] = trackPos(L, s, 24);     // out over the road side, looking back across at the train
  _tc.set(x, railY(world, L, s) + 9, z);
  if (camera.position.distanceTo(_tc) > 60) camera.position.copy(_tc);
  else camera.position.lerp(_tc, 1 - Math.exp(-dt * 4));
  const [lx, lz] = trackPos(L, st.s + d * 15, 0);
  _tl.set(lx, railY(world, L, st.s) + 1.5, lz);
  camera.lookAt(_tl);
}
let placesT = 0, places = [], countryT = 0, lastCountry = null;
function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  lastDt = dt;
  if (!paused && !gameOver && !shop.open && !missions.open) {
    time += dt;
    readInput();
    if (!started) { input.throttle = 0; input.steer = 0; input.fire = false; }
    if (autoland) stepAutoland(dt);
    car.update(dt, onFoot ? parked : input);
    if (riding) ride(dt);
    else if (flights.flight) fly(dt);
    else if (golf.on) playGolf(dt);
    else if (skiing.active) { skiing.update(dt, keys, player, zombies, hud); player.ski = skiing.pose(); if (!skiing.active) player.ski = null; }
    else if (seat) { /* in the stands */ }
    else if (onFoot) player.update(dt, footInput);
    if (started && !flights.flight) events.update(dt, { car, onFoot, player, hud });
    const who = onFoot ? player : car;
    saveT += dt;
    if (saveT > 15) { saveT = 0; saveGame(); }
    if (started) {
      run.t += dt;
      const step = Math.hypot(who.pos.x - run.lastX, who.pos.z - run.lastZ);
      if (step < 50) run.dist += step;          // not a respawn or resurrection jump
      run.lastX = who.pos.x; run.lastZ = who.pos.z;
    }
    if (car.inWater && car.splashed && !splashMsg) { hud.message('SPLASH! You’re in the river', 1.5); }
    splashMsg = car.inWater;

    // petrol station: stop under the canopy to refuel + patch up
    refuelMsgT -= dt;
    if (!onFoot && car.onGround && chunks.stationNear(car.pos.x, car.pos.z) && car.speed < 2.5 && car.health > 0) {
      if (car.fuel < 100 || car.health < 100) {
        car.fuel = Math.min(100, car.fuel + 14 * dt);
        car.health = Math.min(100, car.health + 5 * dt);
        if (refuelMsgT <= 0) { hud.message('REFUELLING…', 0.6); refuelMsgT = 0.5; }
      }
    }

    // a jet refuels, rearms and is patched up at any airport, stopped
    if (!onFoot && car.spec.jet && car.onGround && car.speed < 2 && car.health > 0 && !autoland) {
      const st = world.siteAt(car.pos.x, car.pos.z);
      if (st && st.type === 'airport' && (car.fuel < 100 || car.health < 100 || car.ammo < car.spec.ammo)) {
        car.fuel = Math.min(100, car.fuel + 14 * dt);
        car.health = Math.min(100, car.health + 5 * dt);
        car.ammo = Math.min(car.spec.ammo, car.ammo + 100 * dt);
        if (refuelMsgT <= 0) { hud.message('REFUELLING AND REARMING…', 0.6); refuelMsgT = 0.5; }
      }
    }
    // through the sound barrier
    if (!onFoot && car.spec.jet) {
      const sup = car.v > 343;
      if (sup && !supersonic) { hud.message('SONIC BOOM', 1.5); shake = Math.max(shake, 0.5); }
      supersonic = sup;
    }

    // on foot: ammo crates fill the pistol, repair kits patch you up, and
    // jerry cans stay where they are (too heavy to carry)
    if (riding || flights.flight) { /* nothing to pick up on a train or a plane */ }
    else if (onFoot) {
      for (const p of fx.collect(player, (q) => q.type !== 'fuel')) {
        if (p.type === 'ammo') {
          // a crate holds half a pack of whatever you're holding
          const t = WEAPONS[player.inv.current].ammo, n = Math.ceil(AMMO[t].pack / 2);
          player.inv.ammo[t] += n; hud.message(`+${n} ${AMMO[t].name.toUpperCase()}`);
        }
        if (p.type === 'repair') { player.health = Math.min(100, player.health + 40); hud.message('+40 HEALTH'); }
        if (p.type === 'cash') { player.inv.cash += p.amount; hud.message(`THE BUNKER STASH! +£${p.amount}`, 3); }
      }
    } else for (const p of fx.collect(car, (q) => q.type !== 'ammo' || !!GUNS[car.spec.gun])) {
      if (p.type === 'ammo') { const g = GUNS[car.spec.gun]; car.ammo += g.crate; hud.message(`+${g.crate} ${g.label}`); }
      if (p.type === 'fuel') { car.fuel = Math.min(100, car.fuel + 35); hud.message('+35 PETROL'); }
      if (p.type === 'repair') { car.health = Math.min(100, car.health + 40); hud.message('+40 REPAIR'); }
      if (p.type === 'cash') { player.inv.cash += p.amount; hud.message(`THE BUNKER STASH! +£${p.amount}`, 3); }
    }

    if (started && !riding && !flights.flight && !golf.on && !skiing.active) shoot(dt);
    // up in the air, the zombies are left behind (they'd only spawn and vanish under you)
    const highJet = (!onFoot && car.spec.jet && car.altitude > 300) || !!seat;      // (in the stands, nothing bites)
    if ((!flights.flight || flights.flight.pose.agl < 300) && !highJet) {
      zombies.update(dt, car, viewDist(), time, onFoot ? player : null);
      if (started) humans.update(dt, { x: who.pos.x, z: who.pos.z, vehicle: car, driving: !onFoot, zombies });
      // the traffic: it keeps clear of you and your vehicle (unless that's up in the air)
      if (started && !flights.flight) {
        const blockers = [{ x: car.pos.x, z: car.pos.z, r: car.spec.radius }];
        if (car.spec.fly && car.pos.y - world.height(car.pos.x, car.pos.z) > 3) blockers.length = 0;
        if (onFoot) blockers.push({ x: player.pos.x, z: player.pos.z, r: 0.5 });
        traffic.update(dt, { x: who.pos.x, z: who.pos.z }, camFlat(), viewDist(), qualityName, blockers, zombies);
      }
      extraCols.length = 0;
      for (const c of fleet.colliders) extraCols.push(c);
      for (const c of traffic.colliders) extraCols.push(c);
    }
    fx.waypoint = hud.selected;
    // grenades: blasts kill everything nearby - and hurt you if you're close
    // a helicopter with nobody flying it (or no fuel) hits the ground and goes up
    if (car.crashed) {
      car.crashed = false;
      grenades.explode(car.pos.x, car.pos.y + 1, car.pos.z, 10);
      hud.message(onFoot ? 'Well. It was nice while it lasted.' : 'CRASHED — press R, or E to get out', onFoot ? 2.5 : 9999);
      deadShown = !onFoot;
    }
    // compounds' turrets, and the job you're on
    turrets.update(dt, who.pos.x, who.pos.z);
    const earned = missions.update(dt, car, !onFoot, atPlace);
    if (earned) player.inv.cash += earned;
    if (missions.msg) { hud.message(...missions.msg); missions.msg = null; }
    const mt = missions.target();
    if (mt && (!hud.selected || hud.selected.id !== 'mission' || hud.selected.name !== mt.name)) hud.selected = mt;
    else if (!mt && hud.selected && hud.selected.id === 'mission') hud.selected = null;
    // the dragon: it counts how long you've been up, chases, burns, leaves
    const aloft = started && !flights.flight && (onFoot ? !player.onGround && player.pos.y - player.floor() > 4 : !!car.spec.fly && car.altitude > 4);
    const burned = dragon.update(dt, onFoot ? player : car, aloft);
    if (burned > 0 && !flights.flight) {
      if (onFoot) player.health = Math.max(0, player.health - DRAGON.burnFoot * burned);
      else car.damage(DRAGON.burn * burned);
      shake = Math.max(shake, 0.12);
    }
    for (const e of dragon.events) {
      if (e.type === 'arrive') hud.message(dragon.friendly ? 'A dragon - a friendly one. It keeps you company' : 'A DRAGON! Land, or shoot it down', 3.5);
      if (e.type === 'leave') hud.message(dragon.friendly ? 'The dragon flies off home' : 'The dragon has lost interest. For now.', 2.5);
      if (e.type === 'killed') { player.inv.cash += DRAGON.bounty; hud.message(`DRAGON DOWN! +£${DRAGON.bounty}`, 3); }
      if (e.type === 'crash') grenades.explode(e.x, e.y, e.z, 12);
    }
    dragon.events.length = 0;
    const shellNear = (x, y, z) => dragon.near(x, y, z, 3) || zombies.list.some((q) => q.state !== 'dead' && Math.abs(q.x - x) < 1.3 && Math.abs(q.z - z) < 1.3 && y < q.y + 2.2);
    for (const b of grenades.update(dt, shellNear)) {
      const R = b.r;
      zombies.blast(b.x, b.y, b.z, R);
      dragon.blast(b.x, b.y, b.z, R);
      const dp = Math.hypot(player.pos.x - b.x, player.pos.z - b.z, player.pos.y - b.y);
      if (onFoot && dp < R) player.health = Math.max(0, player.health - 120 * (1 - dp / R));
      const dc = Math.hypot(car.pos.x - b.x, car.pos.z - b.z, car.pos.y - b.y);
      if (dc < R) car.damage(45 * (1 - dc / R));
      shake = Math.max(shake, Math.max(0.05, 0.6 - Math.hypot(dp) * 0.02));
    }
    fx.update(dt, time, who, target, viewDist(), (f) => {
      player.draw(f); zombies.drawNear(f); humans.draw(f, time); traffic.draw(f, who.pos, viewDist()); skiing.draw(f, who.pos, time); grenades.draw(f); dragon.draw(f); turrets.draw(f); events.draw(f, time);
      if (flights.flight) flights.flight.draw(f, time);
      golf.draw(f);
      shows.update(dt, who.pos.x, who.pos.z, f, time);   // the amphitheatres' shows near you
      // the farm animals near you: they wander, graze, and run from you
      animals.update(dt, onFoot ? { x: player.pos.x, z: player.pos.z, vehicle: false, speed: 0 }
        : { x: car.pos.x, z: car.pos.z, vehicle: !riding && !(car.spec.fly && car.pos.y - world.height(car.pos.x, car.pos.z) > 15), speed: Math.abs(car.speed) }, f);
      // a boat's wake: a V spreading from the stern, longer the faster it goes
      if (car.spec.boat && car.speed > 2 && !onFoot) {
        const h = car.heading, fx2 = Math.sin(h), fz2 = Math.cos(h), y = car.pos.y + 0.05, k = Math.min(1, car.speed / 25);
        const sx = car.pos.x - fx2 * 3.4, sz = car.pos.z - fz2 * 3.4, L = 6 + 22 * k, spread = 0.45;
        const foam = [0.75 * k + 0.25, 0.85 * k + 0.15, 1];
        for (const sd of [-1, 1]) {
          const a = h + Math.PI + sd * spread;
          f.seg(sx, y, sz, sx + Math.sin(a) * L, y, sz + Math.cos(a) * L, foam);
          for (let i = 1; i <= 4; i++) {
            const t = i / 5, px = sx + Math.sin(a) * L * t, pz = sz + Math.cos(a) * L * t, w = 0.6 + t;
            f.seg(px, y, pz, px + Math.cos(a) * w * sd, y, pz - Math.sin(a) * w * sd, foam);
          }
        }
        f.seg(sx, y, sz, sx - fx2 * L * 0.6, y, sz - fz2 * L * 0.6, foam);        // the prop wash
      }
      // the trains near you (positions from the timetable)
      for (const L of railLines) {
        const st = trainAt(L, time), [x, z] = trackPos(L, st.s);
        if (Math.hypot(x - who.pos.x, z - who.pos.z) < viewDist() + 150) drawTrain(f, world, L, st);
      }
    });
    updateCamera(dt);

    if (onFoot) {
      // a moment to see yourself fall before the score comes up
      if (player.health <= 0) { deathT += dt; if (deathT > 1.6) showGameOver(); }
      else deathT = 0;
    } else if (!deadShown && car.health <= 0) { deadShown = true; hud.message('WRECKED — press R, or E to get out', 9999); }
    else if (!deadShown && car.fuel <= 0 && car.speed < 0.5) { deadShown = true; hud.message('OUT OF PETROL — press R, or E to get out', 9999); }
  }
  document.getElementById('crosshair').classList.toggle('hidden', !onFoot || scoped || !!riding || !!flights.flight || !!golf.on || skiing.active || gameOver || shop.open || missions.open || player.health <= 0);
  if (!flights.flight && !golf.on) findShop(); else nearShop = null;
  findDesk();
  nearSOS = started && onFoot && !golf.on && !seat && player.health > 0 ? humans.helpable(player.pos.x, player.pos.z, zombies) : null;
  nearTee = started && onFoot && !golf.on && !flights.flight && player.onGround && player.health > 0 ? golf.teeAt(player.pos.x, player.pos.z) : null;
  nearSki = started && onFoot && !skiing.active && !golf.on && !flights.flight && player.onGround && player.health > 0 ? skiing.near(player.pos.x, player.pos.z) : null;
  nearShow = started && onFoot && !seat && !nearTee && !golf.on && !flights.flight && player.health > 0 ? showNearby() : null;
  satnav.update(focusPos().x, focusPos().z);
  satnav.tick(dt);
  golf.hud();
  const promptEl = document.getElementById('prompt');
  const nearCar = onFoot && !flights.flight && player.onGround && !nearShop && !nearDesk && player.health > 0 && !gameOver ? vehicleNearby() : null;
  const here = started && !gameOver && !riding && !flights.flight ? compoundAt(focusPos().x, focusPos().z) : null;
  const plat = started && !gameOver ? platformNearby() : null;
  promptEl.classList.toggle('hidden', (!nearShop && !nearDesk && !nearSOS && !nearTee && !nearSki && !skiing.active && !nearShow && !seat && !nearCar && !here && !plat && !riding && !flights.flight && !events.prompt) || shop.open || missions.open || flights.open);
  const jetLine = started && !onFoot && car.spec.jet && !gameOver && car.health > 0;
  if (jetLine) promptEl.classList.remove('hidden');
  if (flights.flight) promptEl.innerHTML = flights.prompt();
  else if (jetLine && autoland) promptEl.innerHTML = `<b>AUTOLAND</b> ${autoland.dest.site.name} · ${autoland.phase} · <b>L</b> take back control`;
  else if (jetLine) promptEl.innerHTML = `Throttle ${Math.round(car.throttle * 100)}% · Mach ${(car.v / 343).toFixed(2)} · ${Math.round(car.pos.y * 3.281).toLocaleString('en-GB')} ft · <b>L</b> autoland${car.onGround ? ' · pull up (Space) past 160 mph' : ''}`;
  else if (events.prompt) promptEl.innerHTML = events.prompt;   // a race or derby on, or one on offer here
  else if (skiing.lift) promptEl.innerHTML = `${skiing.lift.r.name} · up the lift · hold <b>Space</b> to hurry · <b>B</b> ${skiing.mode === 'ski' ? 'snowboard' : 'skis'}`;
  else if (skiing.on) { const S = skiing.st, t = S.t, g = skiing.guideNow, RC = { blue: '#4d8cff', red: '#ff3b3b', black: '#c8c8d0' }; promptEl.innerHTML = `${g ? (g.on ? `<b style="color:${RC[g.run.colour]}">${g.run.name}</b> (${g.run.colour}) ${g.left > 50 ? `${(g.left / 1000).toFixed(1)} km to go` : 'nearly down'} · ` : `<b>Off piste</b>: follow the arrows back to ${g.run.name} · `) : ''}${skiing.mode === 'ski' ? 'Skis' : 'Board'} · ${Math.round(skiing.speed() * 2.237)} mph${t !== null ? ` · ${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}` : ''} · <b>A D</b> carve · <b>W</b> tuck · <b>S</b> brake · <b>Space</b> jump · <b>E</b> off`; }
  else if (nearSki) promptEl.innerHTML = nearSki.kind === 'lift' ? `<b>E</b> ride the lift · ${nearSki.r.name} · ${nearSki.r.runs.length} runs` : `<b>E</b> ${skiing.mode === 'ski' ? 'skis' : 'snowboard'} on · <b>B</b> on the snow to swap · ${nearSki.r.name}`;
  else if (riding) {
    const st = riding.st || trainAt(riding.line, time), L = riding.line;
    promptEl.innerHTML = st.end !== null ? `<b>E</b> get off at ${L.names[st.end]} · leaves in ${Math.ceil(st.leaves)} s`
      : `Next stop ${L.names[st.dir > 0 ? 1 : 0]} · ${mmss(st.arrives)} · ${Math.round(st.speed * 2.237)} mph`;
  } else if (plat) {
    const spot = stationSpot(), st = trainAt(plat.line, time), due = mmss(nextAt(plat.line, plat.end, time));
    promptEl.innerHTML = spot.where === 'door' ? `<b>E</b> lift up to the platform · train to ${plat.dest} ${st.end === plat.end ? 'is in' : 'in ' + due}`
      : st.end === plat.end ? `<b>E</b> board the train to ${plat.dest}`
      : spot.lift ? `<b>E</b> lift down · train to ${plat.dest} in ${due}` : `Train to ${plat.dest} in ${due}`;
  } else if (nearShop) promptEl.innerHTML = `<b>E</b> enter ${nearShop.name}`;
  else if (nearDesk) promptEl.innerHTML = `<b>E</b> departures · ${nearDesk.name}`;
  else if (nearSOS) promptEl.innerHTML = nearSOS.left ? `A survivor in trouble: clear the ${nearSOS.left} zombie${nearSOS.left > 1 ? 's' : ''} round them` : `<b>E</b> help them`;
  else if (seat) promptEl.innerHTML = `${seat.st.name} · robots v zombies · <b>A D</b> look round · <b>E</b> leave`;
  else if (nearShow) promptEl.innerHTML = `<b>E</b> take a seat · ${nearShow.name} · robots v zombies`;
  else if (nearTee) promptEl.innerHTML = `<b>E</b> play hole ${nearTee.h.n} · par ${nearTee.h.par} · ${nearTee.h.len} m · ${nearTee.s.name}`;
  else if (nearCar) promptEl.innerHTML = nearCar.from === 'parked' ? `<b>E</b> take the ${name(nearCar.rec.type)}` : `<b>E</b> get in`;
  else if (here) promptEl.innerHTML = `<b>M</b> ${here.name} job board`;
  // the job you're on, under the place name
  const missionEl = document.getElementById('mission');
  missionEl.classList.toggle('hidden', !missions.job);
  if (missions.job) {
    const t = missions.target(), d = Math.hypot(t.x - focusPos().x, t.z - focusPos().z);
    const text = `<b>${missions.job.title.toUpperCase()}</b>${missions.stepText()} · ${d < 1000 ? Math.round(d / 10) * 10 + ' m' : (d / 1000).toFixed(1) + ' km'}`;
    if (missionEl.innerHTML !== text) missionEl.innerHTML = text;
  }
  document.getElementById('hurt').style.opacity = onFoot ? Math.min(0.7, (100 - player.health) / 140 + (zombies.attackers ? 0.25 : 0)) : 0;
  const focus = onFoot ? player : car;
  // on a flight the world loads round the plane only while it's low enough
  // to see the ground (up above the cloud deck there's nothing to load)
  const at = flights.flight ? flights.flight.streamAt() : focus.pos;
  const tLoad = performance.now();
  const pending = at ? chunks.update(at.x, at.z, 5) : 0;
  if (at) { holeX = at.x; holeZ = at.z; }
  // close-up building detail gets what loading left of ~7 ms (but anything
  // about to fade in is always built - see updateDetail)
  if (at) chunks.updateDetail(at.x, at.z, Math.max(0.5, 7 - (performance.now() - tLoad)));
  sky.setDeck(flights.flight ? flights.flight.plan.deckY : null);
  // The higher you are, the further you see: the fog draws back with height
  // (from the usual 475 m at 150 m up to 11.5 km by 1.7 km up) and the far view
  // fills in the land beyond the loaded world
  const near = viewDist() * 0.95;
  // measured from the ground under you, or from the lowlands if that's lower: up a
  // mountain (a hotel terrace, the top of a ski run) the view opens out over the valley
  const under = world.height(camera.position.x, camera.position.z), camH = camera.position.y - Math.min(under, LOWLAND);
  // standing on a mountain it opens out faster: from a summit hotel you see the town 4 km below
  const want = camH < 150 ? near : Math.min(FAR.fog, near + (camH - 150) * (under > LOWLAND + 100 ? 16 : 7));
  range = range ? range + (want - range) * Math.min(1, dt * 1.5) : near;
  scene.fog.far = range;
  scene.fog.near = range < near * 1.05 ? near * 0.3 : range * 0.35;
  if (Math.abs(camera.far - (range + 300)) > 1) { camera.far = range + 300; camera.updateProjectionMatrix(); }
  far.update(camera.position.x, camera.position.z, holeX, holeZ, range > near * 1.15);
  sky.update(dt, camera);
  chunks.faceMat.uniforms.time.value = time;   // animates the rivers
  overhead.update(paused || gameOver ? 0 : dt, camera, skyName === 'night', scene.fog.color);
  if (grass) { const gp = focusPos(); grass.update(gp.x, gp.z, time, qualityName); }
  renderer.render(scene, camera);

  placesT -= dt; railT -= dt; countryT -= dt;
  // arriving in another country (on land)
  if (countryT <= 0 && started) {
    countryT = 1;
    const fp = focusPos(), c = world.coast(fp.x, fp.z), here = world.countryAt(fp.x, fp.z);
    if (c > 0 && here !== lastCountry) {
      if (lastCountry) hud.message(`Welcome to ${here.name}${here.drive !== lastCountry.drive ? ` - they drive on the ${here.drive} here` : ''}`, 4);
      lastCountry = here;
    }
  }
  if (car.tooDeep && !onFoot) { car.tooDeep = 0; if (!car.spec.boat) hud.message('Too deep - you need a boat', 1.2); }
  if (railT <= 0) { railT = 2; railLines = linesNear(world, focusPos().x, focusPos().z, 3500); }
  if (placesT <= 0) { placesT = 2; places = world.placesNear(focusPos().x, focusPos().z, 3000); }
  const stations = [], water = [], seaChunks = [], pickups = [...fx.pickups.values()], gunShops = [], vehicles = [...fleet.left], boatyards = [], harbours = [], viewpoints = [], coastal = [];
  for (const ch of chunks.chunks.values()) {
    for (const s of ch.stations) stations.push(s);
    for (const v of ch.vehicles) vehicles.push(v);
    for (const y of ch.boatyards) boatyards.push(y);
    for (const h of ch.harbours) harbours.push(h);
    for (const c of ch.coastal || []) coastal.push(c);
    for (const v of ch.viewpoints) viewpoints.push(v);
    for (const s of ch.shops) gunShops.push(s);
    water.push(ch.water);
    if (ch.sea) seaChunks.push(ch.cx, ch.cz);
  }
  // skiing: the big arrow points down your run (or back to it)
  const sg = skiing.on ? skiing.guideNow : null;
  hud.guideWp = sg ? { x: sg.x, z: sg.z, col: sg.on ? { blue: '#4d8cff', red: '#ff3b3b', black: '#c8c8d0' }[sg.run.colour] : '#ffd23c', label: sg.on ? `${sg.run.name} - ${(sg.left / 1000).toFixed(1)} km` : `Back to ${sg.run.name}` } : null;
  hud.update(dt, {
    car: focus, vehicle: car, onFoot, aimMode: AIM_NAMES[aimMode], inv: player.inv, gunShops, kills: zombies.kills, quality: qualityName.toUpperCase(), viewDist: viewDist(),
    chunks: chunks.chunks.size, pending, zombies: zombies.list.length,
    calls: renderer.info.render.calls, sos: humans.sos(), stations, pickups, zombieList: zombies.list, water, seaChunks, vehicles, boatyards, harbours, viewpoints, coastal, places, rail: { lines: railLines, time }, dragon: dragon.active ? dragon.pos : null,
  });
  // ?nav=N : preselect the Nth nearby place (testing)
  if (NAV_TEST && hud.poiList.length) { for (let i = 0; i < NAV_TEST; i++) hud.cyclePOI(1); NAV_TEST = 0; }
}
setAim(aimMode, false);
setZombieMode(zombieMode, false);
setDragonMode(dragonMode, false);
if (DEMO) start();
// ?foot=1 : start on foot (testing)
if (params.has('foot')) { started = true; document.getElementById('start').classList.add('hidden'); toggleVehicle(); }
// ?horde=N : drop N zombies on the road just ahead (testing)
if (params.has('horde')) {
  const n = parseInt(params.get('horde') || '20', 10);
  for (let i = 0; i < n; i++) {
    const d = 10 + Math.random() * 30, s = (Math.random() - 0.5) * 14;
    const fx = Math.sin(car.heading), fz = Math.cos(car.heading);
    const x = car.pos.x + fx * d + fz * s, z = car.pos.z + fz * d - fx * s;
    zombies.add(x, z, car.heading + Math.PI);
  }
}
frame();

addEventListener('resize', () => {
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// handy for debugging from the console
// fire one shot of the current weapon now (testing: headless runs few frames)
const fireOnce = () => { input.fire = true; footShoot(1); input.fire = false; };
window.zrt = { skiing, dragon, scope: (b) => { scoped = b; }, humans, animals, events, shows, flights, far, autoland: () => autoland, toggleAutoland, golf, CLUBS, satnav, teleportTo, begin, seat: () => seat, takeSeat, setZombieMode,
  // testing: play hole n of the nearest golf course, as if you'd walked onto its tee
  playHole: (n = 1) => {
    const p = focusPos(), ci = Math.floor(p.x / HIGHWAY), cj = Math.floor(p.z / HIGHWAY);
    for (let a = ci - 4; a <= ci + 4; a++) for (let b = cj - 4; b <= cj + 4; b++) {
      const s = world.siteForCell(a, b);
      if (!s || s.type !== 'golf') continue;
      const h = courseOf(world, s).holes[n - 1];
      if (!onFoot) { onFoot = true; car.engineOn = false; }
      player.active = true;
      golf.start({ s, c: courseOf(world, s), h });
      player.golf = golf.stance();
      return s.name;
    }
    return null;
  },
  // testing: fly from the airport nearest you to its destination i (on the house)
  fly: (i = 0) => {
    let A = null, bd = Infinity;
    const p = focusPos(), ci = Math.floor(p.x / HIGHWAY), cj = Math.floor(p.z / HIGHWAY);
    for (let a = ci - 4; a <= ci + 4; a++) for (let b = cj - 4; b <= cj + 4; b++) {
      const s = world.siteForCell(a, b);
      if (s && s.type === 'airport' && Math.hypot(s.cx - p.x, s.cz - p.z) < bd) { bd = Math.hypot(s.cx - p.x, s.cz - p.z); A = s; }
    }
    flights.site = A; flights.inv = player.inv; flights.dests = destinations(world, A);
    player.inv.cash += 1000;
    flights.buy(i);
    return flights.flight;
  },
  flightCam: (m) => { flightCam = m; },
  // testing: how far you see right now (headless runs too few frames for it to draw back by itself)
  setRange: (r) => { range = r; }, overhead, traffic,
  frame,       // testing: run a frame by hand (headless Chrome's animation frames all but stop)
  saveGame, fireOnce, world, chunks, car, zombies, scene, camera, renderer, player, showGameOver, resurrect, shop, openShop: (s) => { nearShop = s; openShop(); },
  fleet, toggleVehicle, vehicleNearby, input, grenades, TAKEN, dragon, missions, turrets, compoundAt, openBoard,
  rail: { lines: () => railLines, refresh: () => { railLines = linesNear(world, focusPos().x, focusPos().z, 3500); }, platformNearby, boardTrain, stationSpot, stationKey, leaveTrain, riding: () => riding, time: () => time, setTime: (t) => { time = t; } }, setFoot: (v) => { onFoot = v; player.active = v; },
  // testing: settle the camera at once (headless Chrome draws very few frames)
  settle: () => { car.pose(0); for (let i = 0; i < 4; i++) updateCamera(1); },
  // testing: one shot of the vehicle's gun now
  vehicleFire: () => { input.fire = true; fireCooldown = 0; shoot(1 / 60); input.fire = false; return target; } };

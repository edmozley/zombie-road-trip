// Entry point: sets up the renderer, world, car, zombies, HUD and sky, reads
// input, and runs the game loop (update everything -> stream chunks -> render).
// Also owns: quality presets, cameras (chase/far/close/drone/cockpit),
// shooting + auto-aim, refuelling at petrol stations, pickups, respawning,
// and the ?testing URL options (see README).
import * as THREE from 'three';
import { World, CHUNK, HIGHWAY } from './world.js';
import { ChunkManager } from './chunks.js';
import { Car } from './car.js';
import { Zombies } from './zombies.js';
import { FX } from './fx.js';
import { HUD, relative } from './hud.js';
import { DRIVER } from './car.js';
import { Sky, SKIES } from './sky.js';

// ---------------------------------------------------------------- settings
const QUALITY = {
  low: { radius: 3, zombies: 120, pixelRatio: 1 },
  medium: { radius: 5, zombies: 250, pixelRatio: 1 },
  high: { radius: 7, zombies: 400, pixelRatio: 1.5 },
};
const params = new URLSearchParams(location.search);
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
  localStorage.setItem('zrt-sky', skyName);
}

function applyQuality() {
  Q = QUALITY[qualityName];
  localStorage.setItem('zrt-quality', qualityName);
  const far = viewDist() * 0.95;
  scene.fog.near = far * 0.3;
  scene.fog.far = far;
  camera.far = far + 300;          // tall towers poke out of the fog a bit
  camera.updateProjectionMatrix();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, Q.pixelRatio));
  renderer.setSize(window.innerWidth, window.innerHeight);
  if (chunks) chunks.setRadius(Q.radius);
  if (zombies) zombies.setMax(Q.zombies, scene);
}

// ---------------------------------------------------------------- world
const world = new World(seed);
let chunks = null, zombies = null;
chunks = new ChunkManager(world, scene, Q.radius);
chunks.faceMat.uniforms.texOn.value = localStorage.getItem('zrt-ground') === '0' ? 0 : 1;
const fx = new FX(scene, world);
chunks.onLoad = (ch) => fx.addChunk(ch);
chunks.onUnload = (ch) => fx.removeChunk(ch);
const car = new Car(world, chunks, chunks.faceMat, chunks.lineMat);
scene.add(car.root);
zombies = new Zombies(world, chunks, scene, Q.zombies);
const hud = new HUD(world);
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

// ---------------------------------------------------------------- input
const keys = new Set();
let mouseFire = false;
const input = { throttle: 0, steer: 0, handbrake: false, fire: false };
addEventListener('keydown', (e) => {
  if (e.code === 'Tab') { e.preventDefault(); if (!e.repeat) hud.cyclePOI(e.shiftKey ? -1 : 1); return; }
  keys.add(e.code);
  if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) e.preventDefault();
  if (e.repeat) return;
  if (e.code === 'Enter' && !started) start();
  if (e.code === 'KeyR') respawn();
  if (e.code === 'KeyC') { camMode = (camMode + 1) % CAMS.length; hud.message('Camera: ' + CAM_NAMES[camMode], 1); }
  if (e.code === 'KeyV') { camMode = camMode === COCKPIT ? 0 : COCKPIT; hud.message('Camera: ' + CAM_NAMES[camMode], 1); }
  if (e.code === 'KeyK') { cycleSky(); hud.message('Sky: ' + skyName.toUpperCase()); }
  if (e.code === 'KeyG') {
    const u = chunks.faceMat.uniforms.texOn;
    u.value = u.value ? 0 : 1;
    localStorage.setItem('zrt-ground', u.value);
    hud.message('Ground textures: ' + (u.value ? 'ON' : 'OFF'));
  }
  if (e.code === 'KeyP') paused = !paused;
  if (e.code === 'KeyH') document.getElementById('help').classList.toggle('hidden');
  if (e.code === 'Digit1') { qualityName = 'low'; applyQuality(); hud.message('Quality: LOW'); }
  if (e.code === 'Digit2') { qualityName = 'medium'; applyQuality(); hud.message('Quality: MEDIUM'); }
  if (e.code === 'Digit3') { qualityName = 'high'; applyQuality(); hud.message('Quality: HIGH'); }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => { keys.clear(); mouseFire = false; });
renderer.domElement.addEventListener('mousedown', (e) => { if (e.button === 0) mouseFire = true; });
addEventListener('mouseup', (e) => { if (e.button === 0) mouseFire = false; });
addEventListener('contextmenu', (e) => e.preventDefault());

function readInput() {
  const k = (c) => keys.has(c);
  input.throttle = (k('KeyW') || k('ArrowUp') ? 1 : 0) - (k('KeyS') || k('ArrowDown') ? 1 : 0);
  input.steer = (k('KeyA') || k('ArrowLeft') ? 1 : 0) - (k('KeyD') || k('ArrowRight') ? 1 : 0);
  input.handbrake = k('Space');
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
document.getElementById('start').addEventListener('click', start);

function respawn() {
  // drop back onto the nearest highway
  const x = car.pos.x, z = car.pos.z;
  const X0 = Math.round(x / HIGHWAY) * HIGHWAY, Z0 = Math.round(z / HIGHWAY) * HIGHWAY;
  if (Math.abs(x - X0) < Math.abs(z - Z0)) spawnAt(X0 + 3, z, 0);
  else spawnAt(x, Z0 - 3, Math.PI / 2);
  zombies.kills = 0;
  zombies.list.length = 0;
  deadShown = false;
  hud.message('Back on the road', 2);
}

const _fwd = new THREE.Vector3(), _muzzle = new THREE.Vector3(), _end = new THREE.Vector3();
const _desired = new THREE.Vector3(), _look = new THREE.Vector3();

function shoot(dt) {
  target = zombies.findTarget(car);
  // swing the turret towards the target
  let want = 0;
  if (target) {
    want = Math.atan2(target.x - car.pos.x, target.z - car.pos.z) - car.heading;
    want = Math.atan2(Math.sin(want), Math.cos(want));
  }
  let diff = want - car.turretYaw;
  diff = Math.atan2(Math.sin(diff), Math.cos(diff));
  car.turretYaw += diff * Math.min(1, dt * 14);

  fireCooldown -= dt;
  ammoMsgT -= dt;
  if (!input.fire || car.health <= 0 || fireCooldown > 0) return;
  if (car.ammo <= 0) {
    if (ammoMsgT <= 0) { hud.message('OUT OF AMMO — find a yellow crate', 1.5); ammoMsgT = 1.5; }
    return;
  }
  fireCooldown = 0.1;
  car.ammo--;
  zombies.noise = 4;
  const a = car.heading + car.turretYaw;
  const dx = Math.sin(a), dz = Math.cos(a);
  _muzzle.set(car.pos.x + dx * 1.6, car.pos.y + 1.9, car.pos.z + dz * 1.6);
  if (target) {
    _end.set(target.x + (Math.random() - 0.5) * 0.3, target.y + 1.1 + Math.random() * 0.5, target.z);
    zombies.hit(target, 1, dx * 9, 3 + Math.random() * 3, dz * 9);
  } else {
    _end.set(_muzzle.x + dx * 90, _muzzle.y + (Math.random() - 0.5), _muzzle.z + dz * 90);
  }
  fx.tracer(_muzzle, _end);
  shake = Math.max(shake, 0.05);
}

const _eye = new THREE.Vector3(), _up = new THREE.Vector3();
let wasCockpit = null;

function updateCamera(dt) {
  const cockpit = camMode === COCKPIT;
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

  const [dist, height] = CAMS[camMode];
  car.forward(_fwd);
  _desired.set(car.pos.x - _fwd.x * dist, car.pos.y + height, car.pos.z - _fwd.z * dist);
  const k = 1 - Math.exp(-dt * 5);
  camera.position.lerp(_desired, k);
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
camera.position.set(car.pos.x, car.pos.y + 5, car.pos.z - 12);

function frame() {
  requestAnimationFrame(frame);
  const dt = Math.min(clock.getDelta(), 0.05);
  if (!paused) {
    time += dt;
    readInput();
    if (!started) { input.throttle = 0; input.steer = 0; input.fire = false; }
    car.update(dt, input);
    if (car.inWater && car.splashed && !splashMsg) { hud.message('SPLASH! You’re in the river', 1.5); }
    splashMsg = car.inWater;

    // petrol station: stop under the canopy to refuel + patch up
    refuelMsgT -= dt;
    if (chunks.stationNear(car.pos.x, car.pos.z) && car.speed < 2.5 && car.health > 0) {
      if (car.fuel < 100 || car.health < 100) {
        car.fuel = Math.min(100, car.fuel + 14 * dt);
        car.health = Math.min(100, car.health + 5 * dt);
        if (refuelMsgT <= 0) { hud.message('REFUELLING…', 0.6); refuelMsgT = 0.5; }
      }
    }

    for (const p of fx.collect(car)) {
      if (p.type === 'ammo') { car.ammo += 60; hud.message('+60 AMMO'); }
      if (p.type === 'fuel') { car.fuel = Math.min(100, car.fuel + 35); hud.message('+35 PETROL'); }
      if (p.type === 'repair') { car.health = Math.min(100, car.health + 40); hud.message('+40 REPAIR'); }
    }

    if (started) shoot(dt);
    zombies.update(dt, car, viewDist(), time);
    fx.waypoint = hud.selected;
    fx.update(dt, time, car, target, viewDist());
    updateCamera(dt);

    if (!deadShown && car.health <= 0) { deadShown = true; hud.message('WRECKED — press R', 9999); }
    else if (!deadShown && car.fuel <= 0 && car.speed < 0.5) { deadShown = true; hud.message('OUT OF PETROL — press R', 9999); }
  }
  const pending = chunks.update(car.pos.x, car.pos.z, 5);
  sky.update(dt, camera);
  chunks.faceMat.uniforms.time.value = time;   // animates the rivers
  renderer.render(scene, camera);

  const stations = [], water = [], pickups = [...fx.pickups.values()];
  for (const ch of chunks.chunks.values()) {
    for (const s of ch.stations) stations.push(s);
    water.push(ch.water);
  }
  hud.update(dt, {
    car, kills: zombies.kills, quality: qualityName.toUpperCase(), viewDist: viewDist(),
    chunks: chunks.chunks.size, pending, zombies: zombies.list.length,
    calls: renderer.info.render.calls, stations, pickups, zombieList: zombies.list, water,
  });
  // ?nav=N : preselect the Nth nearby place (testing)
  if (NAV_TEST && hud.poiList.length) { for (let i = 0; i < NAV_TEST; i++) hud.cyclePOI(1); NAV_TEST = 0; }
}
if (DEMO) start();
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
window.zrt = { world, chunks, car, zombies, scene, camera, renderer };

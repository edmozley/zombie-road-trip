# Zombie Road Trip: notes for Claude

A browser game: drive a wireframe car through an endless, procedurally generated wireframe world, shooting zombies. Plain ES modules and Three.js r160 (stored in `vendor/`). There is no build step, no npm and no Node on this machine.

- **Design and rules:** [docs/DESIGN.md](docs/DESIGN.md)
- **What's done, ideas and known issues:** [docs/ROADMAP.md](docs/ROADMAP.md)
- **Controls and URL options:** [README.md](README.md)

## Running

WAMP serves the folder at http://localhost/zombie-road-trip/. ES modules need a server; `file://` won't work.

## Hard constraint: performance

It must run at about 60fps on ordinary i7 laptops with integrated Intel graphics, because other people will play it. Every feature has to respect this:

- **One merged geometry per chunk.** Each chunk is 100m square, with up to 3 draw calls: faces, decals and lines. Never add per-object meshes.
- **One dynamic buffer for everything that moves.** All zombies go in one dynamic line buffer (`zombies.js`). Tracers, pickups, spinners, the beacon, the player, the dragon, turrets and trains go in another (`fx.js`), plus one dynamic face buffer (`fx.tri` / `fx.quad`) for moving things that must look solid (trains).
- **Budgeted streaming.** Chunk generation takes about 5-6ms per chunk and streams within a per-frame time budget (`ChunkManager.update`). Keep it under ~8ms per chunk.
- **The world is deterministic.** Everything is a pure function of `(seed, x, z)`. Use `rand2`, `hash32` and `mulberry32` from `noise.js`; never `Math.random()` in world generation. `Math.random` is fine for zombies and effects.

## How the code fits together (`src/`)

| File | What it does |
|---|---|
| `main.js` | Game loop, input, cameras (0 chase, 1 far, 2 close, 3 drone, 4 cockpit, plus the shoulder camera on foot), shooting (vehicle guns and weapons on foot, with the three aim modes), getting in/out and taking vehicles (E), parachute jumps, game over + resurrection, refuelling, URL test options |
| `world.js` | World rules, pure maths, no rendering: continents and the sea (`coast(x, z)` = metres inland, `shore`, `cliffiness`, countries), noise terrain, biomes, settlements and urban density, rivers, industrial site planning, and the height layers |
| `chunks.js` | Builds a chunk: terrain mesh and grid, water, roads, junctions, bridges, blocks and lots, countryside props. Also `ChunkManager` (streaming and colliders) |
| `buildings.js` | Town architecture: 6 skyscraper styles, offices and flats, shops, houses, facades (windows and doors rules), rooftops, street furniture |
| `sites.js` | Site layouts: airport, spaceport, military, power, solar, wind, and billionaire estates. Uses a local frame: u along the gate side, v inward from the gate |
| `geo.js` | `GeoBuilder` (faces, decals, lines, surface weights) and 2D footprint helpers |
| `ground.js` | One ShaderMaterial for all faces: grass, sand, rock, snow, pavements, concrete, water, lit windows |
| `car.js` | The vehicle you're in (one `Car`, re-dressed by `setSpec`): per-vehicle arcade driving, tracks, helicopter flight (`fly`), fast jets (`jetFly`: throttle, roll, pull, stall, touchdown; `autopilot` while main.js autolands it), collisions, and the car's cockpit interior |
| `vehicles.js` | Every vehicle: `SPECS` (handling), `GUNS`, wireframe models, `bakeVehicle` (parked ones are part of the chunk geometry; `TAKEN` + `rebuildAt` removes one), and the `Fleet` (vehicles you left behind: one small mesh + `chunks.extra` colliders) |
| `humans.js` | People: `Humans` (spawn in towns, potter / flee / shoot / distress, dodge cars, `helpable`/`help` rewards, `sos()` for NEARBY), drawn with figure.js `buildParts` sets (12 looks + 2 armed), nearest 6 in full |
| `zombiefig.js` | Detailed zombies for the nearest few (level of detail): templates for 5 outfits built once, `drawZombie` places them on a zombie's bones into the FX buffer; `ZDETAIL` (max 20, within 32 m, let go at 36) - `zombies.js` `pick()`/`drawNear()` |
| `figure.js` | The figure you play: body-part templates (points, triangles, seam outlines) built once; `drawFigure` places each on its bone (`boneFrame`) or the body and writes it into the FX buffer (~1,100 triangles, ~700 lines, 0.07 ms) |
| `player.js` | On foot: walking, jumping, collisions, falls, the parachute, the inventory (`player.inv`) and the cyan figure holding the selected weapon, drawn into the FX buffer (no extra draw calls) |
| `weapons.js` | The five weapons (stats, prices, ammo packs, wireframe models shared by the hands and the shop), `KILL_CASH`, `SELL_RATE`, and thrown `Grenades` |
| `shop.js` | The gun shop page: DOM overlay plus its own small turntable renderer, created on open and disposed on close |
| `zombies.js` | Spawning, AI and the batched rendering |
| `compounds.js` | Walled compounds and food depots (geometry, in a local frame that turns to face the gate's street) and the compounds' `Turrets` (FX buffer, only near you). Where they go: `world.placeForBlock` |
| `missions.js` | The job board (M in a compound) and jobs: food runs, passengers, rescues; cargo and seats come from `SPECS` |
| `seaside.js` | Seafront blocks (promenade, hotels/shops), harbours (`harbourFor` per town, built in pieces per chunk), clifftop viewpoints |
| `boatyards.js` | Boatyards on the rivers (`boatyardFor`: ~1 per km, pure, spaced by a hash contest; `buildBoatyard`; `nearBoatyard` keeps trees off). Speedboats are a vehicle (`SPECS.boat`, `Car.sail`) |
| `rail.js` | Railways: lines between cities along highways (`railLine`), the track 14 m beside the road (`trackPos`), town blocks set back for it (`railClearance`), the deck height profile per line (`railY`: clearance, 4% slopes, level stations), viaduct/stations geometry (`buildRail`), trains to a timetable (`trainAt`, `drawTrain`, solid via FX faces) |
| `amphi.js` | Amphitheatres: town robot pits (`buildPit`, a `pit` place from `world.placeForBlock`) and each capital's national arena (`amphiLayout`, site `amphi` from `govSite`), styled per country; both record their floor in `out.shows` |
| `shows.js` | The robots v zombies shows: waves, three robot kinds, effects, crowd flashes; simulated and drawn into the FX buffer only near you |
| `arena.js` | Racetrack and derby stadium layouts (sites `race`, `derby`): the Catmull-Rom circuit sampled every 3 m with speed limits per point (`s.track`), the arena ellipse (`s.arena`) |
| `flights.js` | Flights: the DEPARTURES desk (`Flights`: `deskAt`, the board, `buy`), where you can fly (`destinations`: domestic in 8 directions, capitals by `capitalAirport`), the whole trip as samples (`planFlight`: path, `speeds` passes, `heights`, `attitude`), the flight at runtime (`Flight`: sampled by time, drawn into the FX buffer, 4 cameras, `streamAt`), and the airliner model shared with the parked ones (`airlinerModel`). Relies on the airport layout numbers in `AIRPORT` |
| `events.js` | The races and derbies themselves: offer + E to start, AI rivals/wreckers drawn into the FX buffer, progress along the track, prizes |
| `capitol.js` | Government districts (a `gov` site per capital, planned in `world.js` `capitalOf`/`govSite`): the layout and six architectures (`BUILD[style]`: seat, ministry, monument), each drawn in a local frame and `place`d (turned/scaled through the `Xf` builder) |
| `detail.js` | Close-up detail for town/city buildings: built from records the buildings leave (`buildings.js` `record`, `detailTarget`), only for chunks near you (`ChunkManager.updateDetail`/`addDetail`), faded in by distance (`ground.js`: dithered faces, alpha lines). ADD-ONLY: never change the base |
| `navy.js` | Coastal forts (`fortFor`: star forts, ~1 per 2-3 km of mainland coast) and naval bases (`dockFor`: carrier, submarines, pen, quay on reclaimed land, square to the compass). Both pure and cached; a spot must FIT before it enters the hash contest. `coastalClaim` keeps farms/trees out |
| `mansion.js` | The estate's house and luxuries: wall-frame facades (rustication, quoins, pedimented sash windows, cornice + dentils, roof balustrade with urns), hipped roofs with dormers, the dome, the portico; lamp posts, statues, balustrades, the pool temple |
| `animals.js` | Farm animals: chunks list pens (`out.animals`), `Animals` keeps the nearby herds alive (wander, graze, flee) and draws them into the FX buffer (lines + faces) |
| `dragon.js` | The dragon: comes after a minute in the air, chases, breathes fire, can be shot down; drawn into the FX buffer |
| `fx.js` | Pickups, tracers, target marker, spinners and the navigation beacon |
| `hud.js` | DOM HUD, the minimap and the NEARBY points-of-interest panel |
| `golfcourse.js` | A golf course's plan, pure (only noise.js, so world.js can use it): `courseOf` (9 holes from the site + seed), `surfaceAt`, `golfGrade` (levels greens/tees, digs ponds - called by `world.graded`), `pondLevel` |
| `golf.js` | Golf course rules and drawing: `golfLayout` (clubhouse, carts, fairways, greens with flags, bunkers, ponds, trees); re-exports the plan |
| `golfplay.js` | The golf game: `CLUBS`, `SWING`, lies, the `Golf` class (hold/let go/click swing, ball physics, prediction, scoring, prizes, camera, the #golf panel) |
| `satnav.js` | The sat nav (N): `SatNav` (a generator indexing settlements and sites a ring of cells at a time out to 100 km; the window: search, categories, Go/Teleport), `safeSpot` (teleports land on a road, dry, outside colliders, not on a roof), `nearestSite`, `siteGate`. main.js has `teleportTo`, `begin` (the start screen's choices), the arena seat and the zombie setting |
| `traffic.js` | Traffic: `TRAFFIC` (numbers, speeds, gaps), `roadKind` (what road is on a grid line, mirrors chunks.js), the `Traffic` class (spawn out of sight, junction choices, give way by nearest-the-middle, following distance, delivery lorries to depots/harbours, colliders, `stopped()` for taking, `draw` into the FX buffer) |
| `overhead.js` | Airliners crossing high overhead: `OVERHEAD`, the `Overhead` class (own buffers, fog off; drawn nearer and scaled so the far plane can't clip them - TRAP), contrails by day, strobes at night |
| `grass.js` | Grass round you: `GRASS`, the `Grass` class (cells with fixed slots in one instanced buffer, refilled as you move; blades placed and swayed in the vertex shader; `grassy` decides where it grows) |
| `skiplan.js` | Ski resorts planned, pure (only noise.js, so world.js can level their pads): `SKI`, `resortFor` (summit, bottom station, lift towers, hotel, runs), `resortsForCell`, `skiPadAt`, `pisteNear` |
| `ski.js` | Ski resorts built and played: `buildSkiChunk` (lift towers and cables, stations, the summit hotel and its terrace, piste markers), the `Skiing` class (lift ride, skiing/snowboard physics, falls, jumps, run times, camera, the chairs in FX) |
| `far.js` | The far view: what you see from high up - 2 km tiles out to 13 km of the land shaded by slope, contours, woods, rivers, sea and coast, highways, and towns as blocks with lights (no plain grid lines), byte RGBA colours (A = 'tall': a bigger hole so blocks can't poke up beside real buildings), slots sized from measured use, built nearest-first into fixed slots of one line and one face buffer (2 draw calls), a hole where the chunks are loaded; main.js draws the fog back with height |
| `sky.js` | Sky dome and wrapping clouds, plus the cloud deck flights cruise over (`setDeck`) |
| `noise.js` | Seeded hash, PRNG and simplex noise |

### Height layers (`world.js`): use the right one

| Function | What it is | Used for |
|---|---|---|
| `baseHeight` | natural land, plus a plateau under cities | site planning only (no recursion risk) |
| `graded` | baseHeight with highways and site access roads graded flat, and sites levelled | |
| `ground` | graded with river channels carved in | the terrain mesh |
| `height` | ground or a bridge deck, whichever is higher | anything you stand or drive on: car, zombies, roads, props |

`siteForCell` must never call `graded`, `ground` or `height` while planning. It guards against re-entry, but use `baseHeight` and `river` there.

### Face surface encoding (GeoBuilder → ground shader)

Each face vertex carries `surf = [sand, rock, snow, w]` and `surf2 = concrete`:

| Value | Meaning |
|---|---|
| `w > 0` | natural ground |
| `w < 0` | paved town ground; the shader draws pavements by formula on the 50m grid |
| `w = 0` | black (buildings, the car) |
| `x = -1` | lit window |
| `x = -2` | water |

Use the `SURF.*` constants in `geo.js`. Don't let interpolation cross these sentinel values: never blend a water or lit vertex with ordinary ground in the same face.

### Grids (all aligned)

| Unit | Size |
|---|---|
| Chunk | 100m |
| City block / street grid | 50m |
| Highway grid | 800m (settlements sit on intersections; industrial sites sit inside the 800m cells) |
| Terrain sample | 5m (`CELL`) |
| Terrain grid lines | every 10m |

### Colliders

Colliders are AABBs `{x0, z0, x1, z1, top, bottom?}`. They're stored per chunk, and big site colliders are copied into every chunk they overlap. `collidersNear` dedupes them with a stamp, so keep that.

## Conventions

- Rules over randomness. When adding content, write the rule that makes it realistic and put the rule in a comment. The user loves this: zoning by density, front doors facing the road, odd numbers of window bays, kerb radii, the type of power station.
- Colours come from palettes at the top of each file, using `rgb(hex)`, which returns linear RGB for the buffers. Lines are bright neon; faces are black or dark textures.
- UK setting: drive on the left, right-hand-drive car, mph, "petrol", "pavement". Abroad (other continents) they drive on the right.
- **Sea level is 0 and the land sits `LAND_LIFT` (18 m) above it.** Any absolute height threshold (tree line, rock, snow) must allow for the lift.
- Comment the *why* in code, as the existing files do.

## Testing (no Node, so use headless Chrome)

Screenshot with a **fresh profile every time**. WAMP's Apache has mod_headers off, so a reused profile can serve stale cached modules; that once caused a fake "teleport" bug.

```powershell
$chrome="C:\Program Files\Google\Chrome\Application\chrome.exe"; $out="<scratchpad>"
Remove-Item -Recurse -Force "$out\chrome-fresh" -ErrorAction SilentlyContinue
Start-Process -FilePath $chrome -ArgumentList @("--headless=new","--use-angle=swiftshader","--enable-unsafe-swiftshader","--window-size=1280,720","--virtual-time-budget=5000","--enable-logging=stderr","--v=0","--user-data-dir=$out\chrome-fresh","--screenshot=$out\shot.png","http://localhost/zombie-road-trip/?demo=0.01&q=medium&x=3&z=-300&cam=1") -RedirectStandardError "$out\err.txt" -Wait
Select-String -Path "$out\err.txt" -Pattern "\[zrt\]|Uncaught|Error"
```

- **URL options:**
  - `x`, `z`, `heading`: start position and direction
  - `cam=0-4`: camera
  - `sky=dusk|day|night`: sky mode
  - `q=low|medium|high`: quality preset
  - `seed`: world seed
  - `demo=N`: auto-start (drive for N seconds)
  - `horde=N`: drop N zombies ahead
  - `nav=N`: preselect the Nth nearby place
  - `foot=1`: start on foot; `aim=mouse|assist|auto`: the aim setting
  - `vehicle=tank` etc: start in that vehicle; `dragon=N`: the dragon after N seconds in the air
- **Limits of headless testing:** it renders only a few frames, and SwiftShader FPS means nothing. Use it for errors and visuals, not performance or long simulations.
- **`[zrt]` console log:** reports how many chunks were built at spawn and how long they took. Watch the per-chunk time.
- **Testing pure logic:** put a temporary HTML page in `tools/` with an import map (`{"three":"../vendor/three.module.js"}`), import `../src/world.js` etc, write results into the DOM and read them with `--dump-dom`. Delete `tools/` afterwards.
- **Finding a spot to screenshot:** search with a tools page (e.g. for river crossings or sites), then spawn the car there. Don't spawn inside a building.
- **Testing on real hardware:** only the user can do that. Ask for their FPS (top-left) after big visual changes.

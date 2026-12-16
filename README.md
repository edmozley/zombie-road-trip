# Zombie Road Trip

A procedurally generated, endless wireframe world. Drive, shoot zombies, find petrol.

## Run it

With WAMP running, open <http://localhost/zombie-road-trip/>.
It's static files (Three.js is in `vendor/`), so any web server works. Opening `index.html` directly from disk won't work, because ES modules need a server.

## Controls

| Key | Action |
| --- | --- |
| W / S | accelerate / brake & reverse |
| A / D | steer |
| Space | handbrake (drift) |
| Mouse / F | fire (auto-aims at zombies ahead) |
| C | camera: chase / far / close / drone / cockpit |
| V | jump straight to / from the cockpit view |
| Tab / Shift+Tab | pick a destination from NEARBY (or click it) |
| K | sky: dusk / day / night |
| R | respawn |
| 1 / 2 / 3 | quality: low / medium / high |
| H | help, P pause |

## URL options

- `?seed=42`: a different world
- `?q=low|medium|high`: quality preset
- `?sky=dusk|day|night`: sky
- `?x=..&z=..&heading=..`: start position
- `?demo=N`: auto-start and drive for N seconds; `?horde=N` drops N zombies ahead; `?nav=N` preselects the Nth nearby place; `?cam=0-4` picks the camera (testing)

## How the world is made

| File | What it does |
| --- | --- |
| `src/world.js` | terrain height, biomes, settlements, urban density |
| `src/chunks.js` | builds and streams 100 m chunks: terrain, roads, pavements, buildings |
| `src/car.js` | arcade driving |
| `src/zombies.js` | horde AI, drawn in one batch |
| `src/fx.js` | pickups, tracers, target marker |
| `src/buildings.js` | tower styles, rooftops, walls, street furniture |
| `src/sites.js` | industrial site layouts: airports, spaceports, military bases, power stations, solar and wind farms |
| `src/sky.js` | gradient sky dome and wrapping wireframe clouds |
| `src/hud.js` | dashboard and minimap |

- **Settlements** sit on highway intersections (every 800 m), so roads always connect them.
- **Urban density** `d = peak × (1 − dist/radius)^1.3` decides the zone:
  - suburbs at d ≥ 0.12 (streets and pavements start here)
  - town at d ≥ 0.25
  - city at d ≥ 0.45
  - downtown at d ≥ 0.7
- **Building height**: `floors = round(70 × d³ × (0.5 + r))`, where `r` is seeded per plot. The type follows from the floors:
  - 25 or more: skyscraper
  - 6 or more: office
  - 2 or more: shops
  - otherwise: house
- **Rendering**: every chunk is black faces (which hide what's behind) plus coloured edges. That's two draw calls per chunk, and fog hides the streaming edge.

## Industrial sites

Each 800 m highway square can hold one site. `world.js` decides where it goes and what type it is. `sites.js` lays it out.

**Placement rules:**
- clear of towns (plus a buffer), on flat ground, with no river inside
- airports only within one square of a town or city
- spaceports only where there are no settlements nearby; deserts preferred
- power stations get cooling towers only if a river runs behind them; otherwise they're built as gas plants
- solar farms in the desert, wind farms on the hills
- every site has an access road from the nearest highway to its gate, on the 50 m street grid, meeting the highway at a T-junction

**Layout:** each site is laid out front (the gate) to back, with the big, noisy or dangerous parts at the back: runways, launch pads, cooling towers.

## Browser caching

The included `.htaccess` makes browsers check for updated files on every load. It needs Apache's `headers_module`, which WAMP ships switched off. You can enable it from the WAMP tray menu under Apache, then Apache modules. Until then, use Ctrl+F5 after updating the game.
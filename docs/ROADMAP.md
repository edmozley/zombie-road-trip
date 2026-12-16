# Roadmap and status

_Last updated: 2026-12-16_

## Done (in build order)
1. A prototype that tested performance: chunk streaming, the car, zombies, shooting, pickups, petrol stations, HUD and minimap
2. Zoning by density and the building-height formula
3. Six skyscraper styles, rooftops, balconies and fins, shop fronts, street furniture, abandoned cars
4. The gradient sky with dusk/day/night modes and wireframe clouds
5. Procedural ground textures (grass, sand, rock, snow), desert and highland boulders
6. Windows and doors by rules, including lit windows
7. Terrain lines clipped at the road edge, with a crisp texture edge too
8. Pavement paving in four styles
9. Rounded junction kerbs
10. Rivers and bridges (beam, arch, truss), with the river rules
11. Front doors centred on the road side (odd bay counts) and buildings snapped to the street
12. Industrial sites: airport, spaceport, fortified military base, power station, solar farm, wind farm
13. The NEARBY points-of-interest panel with waypoint navigation and a beacon
14. The cockpit camera with working dials, steering wheel and sat-nav; the drone camera
15. On foot: E to get out and back in, walking/running/jumping, a pistol, an over-the-shoulder camera, the aim setting (mouse / assisted / auto), game over with a score and resurrection at your car
16. Gun shops in town centres (red neon GUNS sign, door registered in `out.shops`), cash from kills, five weapons (pistol, shotgun, machine gun, grenades, laser rifle) with their own ammo, and a glossy shop page with a turning 3D model, stats, buying and selling at half price
17. Shots stop at buildings (`ChunkManager.rayBlock`), auto-aim and the turret need a clear line of sight, and your kit (cash, weapons, ammo) is saved in localStorage
18. Vehicles (16 Dec): take any parked vehicle with E - motorbike, hatchback, van, dune buggy, army lorry, armoured car, tank, helicopter, army helicopter (`vehicles.js`). Parked by rules (car parks by town density, petrol station pumps, desert roadsides, military vehicle parks, airport and base helipads), baked into chunk geometry and removed by a one-chunk rebuild when taken. Helicopters fly (spin-up, hover, flare, crash with nobody at the controls); a mid-air exit is a parachute jump on a static line; tank shells explode; armour divides damage; the vehicle you're in is saved
19. Roofs and the dragon (16 Dec): anything wider than 3 m is a floor (`ChunkManager.floorAt`) - helicopters land on skyscrapers, parachutes too, and a roof landing keeps the canopy for a base jump. Stay airborne a minute and a dragon (`dragon.js`) hunts you: faster than any helicopter, fire in bursts, bored 8 s after you land, worth £500 shot down
20. Compounds and missions (16 Dec): walled compounds in towns (`world.placeForBlock`, `compounds.js`) that zombies can't enter, with corner turrets; food depots in the suburbs; a job board (M) with food runs, passengers and rescues (`missions.js`), cargo and seats per vehicle
21. Railways (16 Dec): high-speed lines between cities on viaducts beside the highways (`rail.js`; first built over the road, moved beside it so the high cameras can see your car), town blocks set back for them, solid trains (an FX face buffer); the deck's height worked out per line (8 m clearance, 4% max, level stations); stations with lift towers; trains to a timetable you can board on foot and ride
22. Boatyards and speedboats (16 Dec): a boatyard about every km of river (`boatyards.js`) with a floating jetty and moored speedboats; boats sail on water only (`Car.sail`: aground stops you, rudder needs speed), with a wake
23. The sea (16 Dec): continents on a hex grid ~17 km apart (~10 min by speedboat), coasts with beaches and cliffs, islands, mountain spines; other countries with their own names, driving on the right. The seaside (`seaside.js`): promenades with hotels and shops, harbours with lighthouses and boats, clifftop viewpoints

24. Billionaire estates and farm animals (16 Dec): an `estate` site type (`world.planSite` → `placeSite`; layout `estate()` in `sites.js`) only in cells no industry took, so nothing existing moved: walls and lodge, avenue, fountain, house with portico and wings, pool, tennis court, servants' cottages, garages with supercars (new `SPECS.supercar`), helipad, a bunker with a one-off £1,000 `cash` pickup. Farms gain a pig pen, a chicken run and fenced fields on every block round them (`farmNear`/`field` in `chunks.js`: sheep on hills, cows/sheep/crops in the lowlands); the animals (`animals.js`) wander, graze and flee, drawn into the FX buffer within 120 m
25. The luxurious mansion (16 Dec, Ed: "make it look magnificent"): `mansion.js` - a classical house built on wall frames like the town buildings (rustication, quoins, pedimented and mostly lit sash windows, cornice and dentils, roof balustrades with urns, hipped slate roofs with dormers, chimney stacks, a dome with a lantern), a hexastyle portico on steps, pavilion wings; gold lamp posts, statues, a terrace balustrade, a temple pool house, a gold arch over the gate. Worst estate chunk 5.3 ms rebuilt (8.3 ms the first time, laying out the whole estate)

26. Coastal forts and naval bases (16 Dec, Ed's idea): `navy.js`. Star forts on mainland coasts (fit first, then a hash contest within 1.3 km: 10 in a 28 km square), level rampart (a floor) with steps, cannons, keep, magazine, flag. Naval bases (fit, then a contest within 5 km): quay square to the compass on a reclaimed 3 m platform, a 300 m carrier (deck = floor, gangway, two takeable gunships), submarine pen, pier with submarines, cranes, HQ, barracks, warehouses, fuel tanks, radar, helipads. Pickups carry their own height (`p.y`) and parked vehicles a `deck` height

27. Chunky cranes (16 Dec, Ed: "legs that look like they could support the weight"): `GeoBuilder.beam()` (a solid, optionally tapered tube between any two points); the naval base's ship-to-shore cranes (`stsCrane` in `navy.js`) and the harbours' portal jib cranes rebuilt from it

28. Close-up detail / LOD (16 Dec, Ed: "more geometry up close, but no popping"): `detail.js`. Buildings record themselves during the chunk build; detail is built only near you, ADDED on top (never swaps), worked out from the same bay grids and seeds, faded by camera distance (dithered faces, alpha lines; Medium 170-110 m, High 230-150 m, Low off), built well ahead (240 / 310 m). Pop test: 75 m/s round a corner - no chunk ever inside the fade distance without detail. About 3x the lines near you downtown

29. Government districts (16 Dec, Ed: "grand government buildings, different architecture per country, always about scale"): `capitol.js` + `world.js` (`capitalOf`, `govSite`, `govAt`). A `gov` site per capital (the nearest city to the country's middle - home: to the start - with room), 752 x 280 m beside a highway from the centre: seat of government, a mall with reflecting pool, trees, lamps, flags and six ministries, a monument. Six styles (home: Gothic Revival; abroad: neoclassical, brutalist, beaux-arts, art deco, modernist). Buildings drawn in a local frame and placed through a transforming builder (`Xf`), which lets mansion.js's house become a 2.3x capitol

30. Variety within a style (16 Dec, Ed asked after "procedural or hand crafted?"): `variantOf(s)` in `capitol.js` - each district's own choices from its capital's seed (a separate stream from lit windows): seat options per style (`BUILD[style].vary`), each ministry's own (`varyMinistry`), pool shape, tree shape, 3 or 4 ministries a side, the monument from its style's set (`MONUMENTS`, `MON`: 12 monuments). `mansion.grandHouse` takes options (floors, columns, dome, wings) with the estate's house as the default

31. Modernist buildings that stand up (16 Dec, Ed: "defying the laws of physics?"): ministries on square columns with a glazed lobby and a stair core, solid undersides on raised slabs (Brutalist too), fins joined to the glass, the bowl on a drum
32. Racetracks and demolition derbies (16 Dec, Ed's idea): `arena.js` (sites `race` 520 x 340, `derby` 240 x 200, taking the next slices of the "no site" roll so nothing moved) and `events.js` (E to start; races: 3 laps, 5 AI rivals on the racing line with speed limits and rubber-banding, progress only on the track, £2,000/1,000/500; derby: 5 wreckers, ram damage by who hit whom, £300 a wreck + £1,000 to the last car running)

33. Amphitheatres (16 Dec, Ed's idea): `amphi.js` + `shows.js`. Robot pits in town blocks (`pit` place, r 0.03-0.04 of the block roll, so no compound or depot moved) and a national arena per capital (site `amphi`, 230 x 200, fitted by `govSite` in a different corner of the centre from the district); outer wall per style; 22 tiers of crowd; robots v zombie waves within 220 m

34. Flights (16 Dec, Ed's idea: "board a plane... it actually flies there rather than a teleport... people could cope with 5 minutes"): `flights.js`. A DEPARTURES door on every terminal; destinations by rule (domestic 15-40 km in 8 directions, your capital, neighbours' capitals within 90 km); the whole trip planned gate to gate as samples (pushback, taxi, take-off roll, climb-out, one Bezier onto a 4 km final, landing roll, taxi in) with speed limits and forward/backward passes, heights (climb, cruise, descent, ground clearance), pitch and bank; the plane in the FX buffer; 4 cameras; a cloud deck in `sky.js`; streaming only below 520 m. The middle stand is kept free (its rolls still made). Sites abroad are named in the country's style. About 5 min at home, 6 abroad; Space speeds up

35. Fast jets, autoland and the far view (16 Dec, Ed: "high altitude fast jets... can the plane land automatically - an actual landing sequence"; and "people won't mind the airplane taxiing" -> flights taxi at a real 10 m/s again, 5.5-7 min): `SPECS.jet` + `jetModel` (vehicles.js), `Car.jetFly` (throttle that stays, roll + auto-level, pull, stall, gentle-touchdown-or-crash, ceiling 9 km, Mach 1.2), two per airport behind the helipads, cannon 700 m, refuel at airports, sonic boom, ejection (`player.drop` openBelow 800); `planLanding` in flights.js (L: a Bezier from where you are, stretched to come down at 20%, onto the final; even sample spacing; re-uses speeds/attitude) and `landingDir` (land over clear ground); `far.js` (2 km tiles, 200 m samples, slot buffers, a hole round the loaded chunks) with the fog drawn back by height in main.js

36. The figure you play, rebuilt (16 Dec, Ed: "significantly increase geometry of our main character without hammering compute"): `figure.js` - every body part a template built once (points, triangles, seam outlines), placed on its bone each frame and written into the FX buffer: 686 lines + 1,140 solid triangles (was ~150 lines), 0.066 ms a frame, no draw calls; head with face and goggles, shaped torso with collar/zip/pockets, belt and pouches, cargo trousers with knee pads, boots with laces, gloves, backpack with bedroll and straps; leans into a run, head tips with the aim. FX limits up to 48k/30k vertices

37. Golf (16 Dec, Ed: "make golf playable - club selection etc. One click that you hold to swing and then one click to hit. 2nd click either hooks or slices if not at right time. Make it very forgiving so people don't get angry"): `golfcourse.js` (the plan: 9 holes one to a row, out and back, par 36, doglegs, bunkers, ponds; `surfaceAt`; `golfGrade` levels greens/tees and digs ponds via world.graded), `golf.js` (layout, clubhouse, carts, trees), `golfplay.js` (8 clubs, hold/let go/click swing with a wide sweet spot, hook early/slice late, ball physics with lies, wind, slopes; the shot drawn ahead; gimmes, far-bank water drops, pick up at par+5, prizes only). Courses take roll slice 0.76-0.84 near towns (49 in 40 km square, 0 sites moved). Zombies keep off courses. Golf cart vehicle. A perfect bot scores 33 on par 36

38. Getting around (16 Dec, Ed: a start screen to choose where to begin; zombies that run away; how to get into the Colosseum; a sat nav with search, categories, a big arrow and safe teleports within 100 km): `satnav.js` (a generator indexing settlements + sites in rings of cells, 23,280 places within 100 km of the start; search by name/kind/country; categories; Go = the HUD waypoint, now a big arrow; `safeSpot`: a road on dry land outside every collider, not on a roof - 40/40 teleports clean); start-screen choices `begin()` (drive, golf, robots, airport, jet, race, derby, estate); E at any arena/pit = a seat in the stands (`seatCamera`, 45% out and up the tiers); `zombies.flee` (Z / the start screen, saved)

## Known issues and loose ends
- **Browser caching:** WAMP's Apache has `headers_module` off, so browsers can keep stale JS. The `.htaccess` file fixes this once the module is enabled (WAMP tray menu → Apache → Apache modules → headers_module). Until then, use Ctrl+F5.
- **Cockpit:** the bottom-centre dashboard HUD covers the bottom of the steering wheel. Maybe hide or shrink it in that view.
- **Street lamps** have no colliders, so you drive through them. Trees, buildings, wrecks and site structures do collide.
- **Zombie collision checks** only look at their own chunk, so zombies can pass through wrecks or props that poke over a chunk edge.
- **Roads** are a straight grid. Curvy country roads, road bends and roundabouts are not done.
- **No bridges for town streets:** suburb streets just dead-end at rivers.
- **Startup hitch:** the first NEARBY scan plans sites for about 225 cells, a one-off cost of tens of milliseconds.
- **Untested types:** solar and wind farms weren't checked visually in screenshots. Worth a look.
- **Windows add a lot of lines** in dense cities. If FPS drops downtown, add a distance limit for windows.
- **The sat-nav arrow** in the cockpit is drawn in the car's local frame. It's correct, but check it feels right while turning.
- **Parked vehicle colliders are boxes on the world axes,** so a vehicle parked at an angle (the desert buggies, airport helicopters) is a little bigger to bump into than it looks.
- **Vehicles you leave behind:** only the last 8 are kept (`Fleet`, MAX_LEFT); older ones quietly vanish. Taken vehicles aren't saved either: reload and they're all parked again (only the kind you're in is saved).
- **Only the car has a cockpit view;** V in anything else says so.
- **The dragon flies through nothing but it doesn't steer round towers either:** it just pulls up over anything in its way. Its numbers (`DRAGON` in `dragon.js`: speed, fire reach, burn) are first guesses too.
- **The sea:** highways just stop at the coast (no ferries yet, no coast road); only cities and towns near the coast reach it; driving on the right only shows in where abandoned cars sit (there's no traffic); a beach is plain sand (no dunes, no rock pools); towns abroad reuse the same buildings.
- **Boats:** rivers dwindle in town centres, so there are no boatyards in towns; the river doesn't flow (no current); you can't drive a boat under a low bridge into a town that the river doesn't reach.
- **Railways:** only cities get stations (towns are passed over); lines only run along one highway, so two cities on different rows and columns aren't joined; trains don't hit anything (you, a helicopter); you can't take a vehicle on the train.
- **Missions:** the active job isn't saved (reload and it's gone; the cash you earned stays). Passengers aren't drawn in the vehicle. Job pay is a first guess.
- **Estates and farms:** the bunker can't be entered (the portal is solid; the stash waits at the door); the stash only stays taken until you reload; the pool is a decal (you can drive over it); estate rooms are solid like every building. Animals can't be hurt (shots and cars pass through them), zombies ignore them, and they have no colliders; a field's fence is drawn but doesn't stop you.
- **Amphitheatres:** the show ignores you (you can walk onto the floor; its zombies and robots don't react, and the real zombies wandering in don't join the show); you can't bet on it; the crowd is still (only camera flashes move); no sound.
- **Getting around:** the sat nav doesn't index forts, naval bases, harbours or compounds beyond NEARBY's few km; the index takes ~15 s to reach 100 km (the list says how far it's got); teleport won't leave a plane or a race; the seat is a camera (you don't sit in a modelled seat, and the crowd doesn't make room).
- **Golf:** always right-handed; trees don't stop a ball; no other golfers; no hole number on the tee itself; the round card only lasts the session; the swing's numbers haven't been tried by a person yet.
- **Fast jets:** no missiles (the cannon only); no flaps or airbrake control (autoland has them); a stall can't spin; it can't loop (the climb angle stops at 80 degrees); the parked jets don't come back once taken (until reload); the cockpit view has no instruments; autoland only goes to the nearest airport and can't be aimed at another; the jet can land on any flat ground, even a road.
- **The far view:** no rivers, forests, buildings or other sites - just land, sea, coast, highways and town lights; the lights are a random cluster, not the real streets; the height is `baseHeight` so roads and rivers aren't cut in, and from a few hundred metres up its edge with the real world can show; at night it's only lines.
- **Flights:** you're a passenger (you can't fly the airliner yourself); no other planes move (the parked airliners are scenery, and no flight ever lands while you watch); runway direction follows the trip, not the wind; the plane flies through anything in its way except the ground (a tower by a runway end could be clipped); destinations are worked out when the board opens (about 0.3 s the first time at a new airport, while the neighbouring capitals are found); a flight isn't saved (reload mid-flight and you're back at the start); no sound.
- **Racing and derby:** rivals and wreckers are drawn, not solid (bumps are worked out by distance); rivals never crash or spin; there's one circuit design (each track the same shape); no lap records are kept; you can't bet or pay an entry fee.
- **Government districts:** the buildings are solid (no interiors); the arch's attic has no collider (you can't land on it); a district can be far from where you are - abroad, the capital is the nearest city with room, which can be some way from the middle.
- **Forts and naval bases:** the carrier, submarines and cannons are scenery (they don't sail, dive or fire); no road leads to a naval base (drive across country to its gate); a car spawned on the reclaimed platform by a test can end up under it; the first fort chunk takes ~12-17 ms while the browser compiles the new code (6.6 ms after).
- **Helicopter feel** hasn't been tried by a person yet: climb rate, turn rate and the chase camera distance (`HELI` in `car.js`, `cam` in `SPECS`) are first guesses.

## Ideas: next steps (agreed or likely)
- **Player figure polish:** the rounded head and the lean are done (item 36); still open: a slumped dead pose instead of tipping flat; the zombies could get the same treatment (they're still boxes and lines, and there are hundreds, so it would need a near/far version); check the figure against the night sky. A level crosshair passes just over zombie heads at range (the camera is 2.05 m up) - fine with mouse aim, worth a look.
- **More neon signs:** the stroke font in `buildings.js` only has G, U, N and S.
- **Vehicle follow-ups:** cockpit views for the others (the tank's periscope, the helicopter's bubble); boats on the big rivers; NEARBY listing the nearest helicopter; the airliners you can ride but not fly (flying one yourself would need a take-off and landing model a person can steer).
- **Car upgrades in shops:** turret ammo, armour, a better turret (garages rather than gun shops?).
- **On foot loose ends:** you can't enter buildings (they're solid).
- **Sound:** engine pitch from speed, gunfire, zombie groans, splashes, radio static.
- **Gamepad support:** the Gamepad API is easy to add to `readInput`.
- **Curvy country roads** between towns, generated as a road graph instead of the grid; with bridges and junctions as now.
- **Zombie variety:** crawlers, brutes that can flip the car, zombies on rooftops that drop down, hordes migrating along roads.
- **Day/night cycle,** with headlights (a cone of brighter lines) and lit windows switching on at dusk.
- **Weather:** rain streaks, fog banks, dust storms in the desert.
- **Missions and progression:** fuel runs, rescuing survivors at sites, clearing military bases for weapon upgrades, saving progress in localStorage.
- **Car upgrades:** armour plates, ram bars, better guns, more tank capacity. Different vehicles.
- **Interior decor** for the cockpit: rear-view mirror showing behind, a speedometer readout.
- **More site types:** docks and ports on big rivers, a prison, a hospital in town, a quarry or mine in the highlands, oil refinery, motorway service stations.
- **More river features:** lakes, waterfalls in the highlands, ferries.
- **Minimap zoom** (+/−) and a full-screen map (M).

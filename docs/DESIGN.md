# Zombie Road Trip: design document

## Vision

An endless, procedurally generated wireframe world in multiple colours. You drive a wireframe car with a GTA-style chase camera, shoot zombies, and stop for petrol and ammo. The style is neon lines on black faces under a gradient sky; the black faces hide what's behind them, so it never looks like a see-through tangle.

The world should feel *alive and believable*. That comes from **rules, not randomness**: every placement has a reason, like a town planner would have.

**Hard constraint:** it must run smoothly on ordinary laptops with integrated graphics, so that friends can play it.

## How the world is built

### Big structure
- **Highways** run along an 800m grid. They are straight for now.
- **Settlements** sit on highway intersections. Each intersection rolls for nothing, a village, a town or a city, so roads always connect places. Every settlement gets a generated British-sounding name (Dunbridge, Blackmoor, Marshfield...). The start intersection (0,0) is always a city.
- **Industrial sites** sit inside the 800m squares between highways, at most one per square.
- **Biomes** come from slow noise: grassland, desert ("The Wastes") and highlands, plus forests.
- **Rivers** wind across the world (see below).

### Urban density: the key number
For every point, `d = peak × (1 − distance/radius)^1.3`, measured from the nearest settlement, with the edge wobbled by noise. The zone follows from d:

| d | Zone | What appears |
|---|---|---|
| < 0.12 | Countryside | No pavements. Trees or cacti, boulders, farms, masts, roadside petrol stations |
| ≥ 0.12 | Suburbs | Streets every 50m with pavements, houses with gardens |
| ≥ 0.25 | Town centre | Shops |
| ≥ 0.45 | City | Offices and flats |
| ≥ 0.70 | Downtown | Skyscrapers |

**Building height:** `floors = round(70 × d³ × (0.5 + r))`, where r is seeded per plot. The type follows from the floors: 25 or more is a skyscraper, 6 or more is an office or block of flats, 2 or more is a shop, otherwise a house.

### Architecture rules
- **Skyscrapers** come in six silhouettes: setback tiers, podium plus tower, round, chamfered, Art Deco (stepped crown and spire) and twin towers with a sky bridge.
- **Rooftops** get one of: helipad, water tank on stilts, antennas with red lights, billboard, or plant room.
- **Windows and doors:**
  - windows sit on a grid of equal bays, all the same size on one building
  - they keep margins from corners and floor lines, and a wall too narrow for a bay gets none
  - the ground floor is special: doors, or shop display windows
  - the window style follows the building type: houses and shops get paned windows, low flats plain ones, offices and tall flats ribbon glazing, towers curtain-wall glass
  - about 5% of windows are lit
- **Front doors:**
  - every building's front faces a road (streets preferred over highways)
  - road-facing walls always get an odd number of bays, so the door sits dead centre with windows balanced either side
  - buildings slide forward to the street: shops sit on the pavement, offices 1.5m back, houses keep a front garden
- **Street furniture:** lamps every 25m on alternating sides, traffic lights at town junctions, and abandoned cars (which you can crash into) but never in junctions.

### Roads and junctions
- Kerb lines are clipped exactly at the crossing road.
- Corners are quarter-circle kerbs with a radius of 3m (street/street), 5m (street/highway) or 8m (highway/highway).
- The outer pavement edges meet in a square corner.
- Terrain grid lines never cross a highway; they're clipped at the edge.
- **Pavement paving** is drawn by the shader: four styles (slabs, brick, cobbles, concrete), one per 50m stretch of street, with a kerb strip and the odd stain. The paving follows the kerb curves at junctions.

### Rivers and bridges
- **Shape:** a river follows the zero line of a slow noise. Its distance is |n| / |∇n|. Another noise lets rivers rise from a source and fade out, and a third varies the width.
- **Channel:** a river is carved into a channel with levees, so water never spills out, and its banks are sandy.
- **Rules:**
  - no town is founded on a river
  - rivers dwindle away at a town centre
  - suburb streets end at the riverbank
  - nothing is built in the water
- **Bridges** carry every highway crossing. The deck is 4.5m above the water and slopes down at 12%. The river's width picks the type: narrow gets a concrete beam bridge, medium a stone arch, wide a red steel truss.
- Driving into a river slows you to a crawl.

### Industrial sites (`sites.js`)
Every site is laid out in a local frame from the gate at the front to the back, so the big, noisy or dangerous parts end up at the back. Each one has an access road from the nearest highway that meets it at a T-junction, and its ground is levelled and concreted.

- **Placement rules:**
  - clear of towns, plus a buffer
  - flat ground, with no river inside
  - airports within one square of a town or city
  - spaceports only where there are no settlements nearby; deserts preferred
  - power stations get cooling towers only if a river runs behind them, otherwise they're gas plants
  - solar farms in deserts, wind farms on hills
- **Airport:** car park, terminal, jet bridges and parked airliners, apron, taxiway, runway (threshold "piano keys", touchdown bars, edge lights). Helipads with helicopters, a control tower, hangars and a fuel farm. Nothing tall in the runway strip.
- **Spaceport:** assembly building with a flag, control centre with dishes, a crawler track to two pads at least 280m away. Each pad has a rocket, a launch tower, lightning masts with wires and propellant spheres.
- **Military base:** fortified. Concrete walls with battlements, corner watchtowers, and a gate between towers with a gantry, a raised barrier and a chicane, which you can still drive through. Inside: barracks, HQ with flag, parade ground, tanks and trucks, hangars with gunships, a spinning radar and ammo bunkers.
- **Power station:** switchyard and pylons, turbine hall, boiler house, banded chimneys, coal store, and hyperboloid cooling towers (two families of twisting straight lines) with drifting steam, by the river.
- **Solar farm:** panels tilted to face the equator, rows spaced so they never shade each other.
- **Wind farm:** turbines at least 200m apart in staggered rows, all facing the westerly wind, with spinning rotors.
- **Loot:** military bases have ammo, airports and spaceports fuel, power stations repairs.

### Ground textures (`ground.js`)
One shader covers all ground, with no image files: patchy grass, rippled sand, rock, snow, the four pavement styles, slabbed concrete, animated water and glowing windows. Fine detail fades out with distance, so nothing shimmers.

### Sky
A gradient dome with modes dusk (the default), day and night. The fog colour matches the horizon, so distant buildings melt into blue silhouettes. Wireframe clouds are fixed in the world, drift on the wind, and wrap around you.

## Gameplay
- **Car:** arcade handling with handbrake drifts, jumps off crests and crashes. Petrol drains as you drive; armour drops from crashes and zombie attacks.
- **Weapon:** a roof turret that auto-aims at the best zombie ahead.
- **Zombies:** walkers (2 hits) and runners (1 hit). Gunfire attracts them from further away. You can run them over (they go flying), and they claw at you if you stop. They're denser in towns and at industrial sites.
- **Supplies:** stop under a petrol station canopy to refuel and repair. Crates give ammo, petrol or repairs, and respawn after 2 minutes.
- **Navigation:** the NEARBY panel lists the closest towns, sites and petrol stations. Tab or a click sets a waypoint; the minimap shows the route and distance, a beacon marks the destination, and you get "Arrived" when you reach it.
- **Cameras:** chase, far, close, drone, and a cockpit view (right-hand drive) with working dials, a steering wheel and a sat-nav arrow.

## Performance budget
- Chunks are 100m and merged, with up to 3 draw calls each. Zombies and effects use one batched buffer each.
- Chunk generation takes about 5-6ms in the browser and streams within a time budget.
- Quality presets: 1 = low (300m view, 120 zombies), 2 = medium (500m, 250), 3 = high (700m, 400). G turns ground textures off.
- The user reported a solid 60fps on their laptop after the ground textures, windows and boulders were added (before rivers and sites). Recheck after big additions.

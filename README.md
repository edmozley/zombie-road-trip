# Zombie Road Trip

A procedurally generated, endless wireframe world. Drive, shoot zombies, find petrol.

![Driving into Dunbridge at dusk](docs/images/city-chase.png)

The world never ends and is never stored. Every hill, river, town, skyscraper window and airport runway is worked out on the fly from a seed and a position, and the same seed always builds the same world. The world follows a town planner's rules, not dice rolls: front doors face the road, power stations only get cooling towers if there's a river behind them for water, and rivers dwindle as they reach a town centre.

It runs in the browser on plain JavaScript modules and [Three.js](https://threejs.org/), with no build step, and is designed to hold about 60fps on an ordinary laptop with integrated graphics.

## What it looks like

| | |
|---|---|
| ![City from the drone camera](docs/images/city-drone.png) | ![The cockpit camera, looking at the skyline](docs/images/cockpit.png) |
| **City streets** from the drone camera: pavements, rounded kerbs, lit windows | **Cockpit view** with working dials and steering wheel |
| ![A horde of zombies in town](docs/images/horde.png) | ![A coal power station with cooling towers](docs/images/power.png) |
| **The horde**: hundreds of zombies, all drawn in one draw call | **A power station** with cooling towers, because a river runs behind it |
| ![A spaceport in the desert](docs/images/spaceport.png) | ![A fortified military base in the woods](docs/images/military.png) |
| **A spaceport**, only ever built far from any town | **A military base**: walls, watchtowers, hangars |
| ![A river beside the highway](docs/images/bridge.png) | ![A town with wind turbines on the hills](docs/images/wind.png) |
| **Rivers** wind across the country; highways bridge them | **Wind farms** sit on the hills above town |
| ![On foot with the pistol, facing a horde](docs/images/on-foot.png) | ![The game-over screen](docs/images/game-over.png) |
| **On foot**: get out with E and take on the horde with a pistol | **Die on foot** and it's game over, with a score and an offer you can't refuse |
| ![A gun shop in town, with its neon sign](docs/images/gun-shop.png) | ![The laser rifle burning through a queue of zombies](docs/images/laser.png) |
| **Gun shops** trade in town centres: walk up to the red door | **The laser rifle** goes straight through a whole queue of them |
| ![The vehicle park at a military base: tanks, lorries, an armoured car and a helicopter](docs/images/army-base.png) | ![Flying an army helicopter over the hills towards the city](docs/images/helicopter.png) |
| **Take anything**: the army keeps its tanks fuelled and armed | **Helicopters** fly: Space climbs, Shift descends, it hovers when you let go |
| ![A parachute jump over the suburbs](docs/images/parachute.png) | ![Every vehicle parked in a row](docs/images/vehicles.png) |
| **Jump out in mid-air** and a static line opens your parachute | **The line-up**: tank, armoured car, lorry, buggy, van, hatchback, motorbike |
| ![Flying a helicopter between the towers of Dunbridge](docs/images/heli-city.png) | ![A parachute jump over the city](docs/images/parachute-city.png) |
| **Fly over the city**, between towers over 200 m tall | **Bail out** over the city and pick a roof |
| ![Coming in to land on a skyscraper roof](docs/images/roof-landing.png) | ![A dragon breathing fire at a helicopter](docs/images/dragon.png) |
| **Land on a skyscraper**, then base-jump off it | **Stay up too long** and the dragon comes for you |
| ![A walled compound, its turrets firing at zombies outside](docs/images/compound.png) | ![A compound's job board](docs/images/job-board.png) |
| **Compounds**: survivors behind walls, turrets on the corners | **Jobs**: food runs and passengers, paid by the crate or the head |
| ![A high-speed train on its viaduct beside the highway](docs/images/train-viaduct.png) | ![Riding the train at 117 mph](docs/images/train-ride.png) |
| **Railways** run on viaducts beside the highways between cities | **Ride the train** at up to 157 mph |
| ![A boatyard on the river](docs/images/boatyard.png) | ![A speedboat at speed on the river](docs/images/speedboat.png) |
| **Boatyards** about every kilometre of river | **Speedboats**: take one and open it up |
| ![Cliffs above the sea](docs/images/cliffs.png) | ![A harbour with a lighthouse](docs/images/harbour.png) |
| **The coast**, 3.5 km south of the start: cliffs here, beaches in the bays | **Harbours** in seaside towns: breakwaters, a lighthouse, boats to take |
| ![Seafront hotels behind the promenade](docs/images/seafront.png) | ![A clifftop viewpoint](docs/images/viewpoint.png) |
| **Seafronts**: a promenade, hotels and shops facing the sea | **Viewpoints** on the cliff tops |

![Inside the gun shop: the laser rifle on the turntable](docs/images/shop.png)

## On foot

Press **E** to get out of the car and walk, with a pistol. The car stays where you left it and shows on the minimap and in NEARBY. Aiming on foot is a setting (**Mouse**, **Assisted** or **Auto**). Ammo crates fill the pistol, repair kits patch you up, and dying on foot is game over: you get your score, and an offer of resurrection at your car.

You're a proper survivor: goggles pushed up on your head, a jacket with a collar and zip, a belt with pouches, cargo trousers with knee pads, laced boots, gloves, and a backpack with a bedroll. About 1,100 solid triangles, built once and moved onto the skeleton every frame, so it costs next to nothing (0.07 ms a frame, no extra draw calls). You lean into a run, and your head tips with your aim.

![You, from the front](docs/images/figure-front.png)

## Vehicles

Walk up to any parked vehicle and press **E** to take it. The one you were in stays where you left it (you can go back for it). Each handles differently:

| Vehicle | Where it's left | What it's like |
|---|---|---|
| Motorbike | town car parks, petrol stations, the odd suburban driveway | the quickest thing on wheels; leans into corners; takes double damage |
| Hatchback | town car parks, petrol stations, suburban driveways | like your car without the turret |
| Van | town car parks, petrol stations, suburban driveways | slow and sturdy, no gun |
| Delivery lorry | on the road (traffic) | big and slow, carries the most, no gun |
| Dune buggy | desert petrol stations and roadsides | light, drifty, with a turret on the roll cage |
| Army lorry | military bases | heavy and tough, no gun |
| Armoured car | military bases (every fourth lorry bay) | armour 3, a twin heavy machine gun |
| Tank | military bases | crawls, turns on the spot, armour 6, a cannon whose shells blow up whole groups |
| Helicopter | airport helipads | flies |
| Army helicopter | military base helipads | flies, armour 2, a chain gun under the nose |
| Speedboat | boatyards on the rivers | water only; needs speed to turn, slides through corners |

**Where they're left follows rules:** the busier the town, the fuller its car parks; half the petrol stations have a vehicle at the pump (someone was filling up when it all started), a buggy in the desert; the army keeps its vehicles fuelled and armed, while anything civilian has whatever was left in the tank. Parked vehicles show on the minimap in their own colour.

**Helicopters:** W / S tilt the nose to fly forward and back, A / D turn, **Space** climbs and **Shift** descends. Let go and it hovers. The rotor takes a couple of seconds to spin up, and the autopilot slows the last few metres of a landing. Press **E** in the air and you jump: a static line opens your parachute 0.7 s later (if there's room), the canopy glides forward (W faster, S slower, A / D slip sideways, mouse to turn - you can still shoot), and the helicopter, with nobody flying it, falls out of the sky and explodes. Falls without a parachute hurt.

**Roofs:** anything wider than 3 m is a floor. Helicopters land on skyscraper roofs and you can step out onto one. A parachute can land there too (hold S to slow the canopy - it always glides forward), and a roof landing bundles it up again: walk off the edge and it reopens. Base jumping. It's only spent when you land on the ground.

**The dragon:** the sky belongs to it. Stay in the air for a minute - in a helicopter or under a parachute - and it comes for you: faster than any helicopter, making passes and breathing fire whenever it's lined up behind you. Land and it loses interest after 8 seconds. Or shoot it down for £500: vehicle guns lock on to it first, and shots and grenades on foot hit it. It shows on the minimap as a flashing red diamond, pinned to the edge when it's further away so you know which way it's coming from.

**A friendly dragon:** a setting on the start screen, and **X** in the game. A friendly dragon still comes when you've been up a minute, but to keep you company: it circles round you, breathes fire into the sky now and then for the show, and never at you. Your guns won't lock on to it and your shots go straight through it.

![The friendly dragon circling a helicopter](docs/images/dragon-friendly.png)

**Driveways:** in the suburbs about half the houses (a fifth in town) have a car, van or bike parked beside them, nose to the street, so there's usually something to take within a street or two.

**The hatchback, van and lorry are detailed:** shaped bodies rather than boxes, with door shut lines and handles, side windows, wheel arches, mirrors, lights front and back, number plates, wipers and bumpers; the van has a sliding door and split rear doors, the lorry a cab-over, a box body with a roller shutter, side guards and mudflaps.

![The hatchback and van](docs/images/vehicles-detail.png)
![The delivery lorry](docs/images/lorry.png)

The kind of vehicle you're in is saved with your kit, so you start the next visit in it (a boat, fighter jet or golf cart gives you the car instead: you start on the highway).

## Traffic and the sky

**Traffic:** a handful of cars, vans, bikes and delivery lorries drive round you (6 to 12, by quality setting), on the correct side of the road for the country. They turn at junctions, slow for corners, queue behind each other and stop for you; zombies in the road get knocked down. At a crossroads the car nearest the middle goes first and the others wait, so four cars arriving together never jam.

**Delivery lorries** run between the food depots outside towns and the harbours. At each junction they take the road that heads that way; when they get there they stop with the hazards flashing to unload, then set off for the next one.

**Taking one:** any traffic vehicle that's stopped next to you can be taken with **E**. The driver legs it.

**Airliners** cross high overhead now and then: a contrail by day, red, green and white lights at night. They're scenery (they don't land anywhere).

Traffic appears out of your sight (behind you or beyond the fog) and goes when it's far away, so only the few vehicles near you are ever worked out: it costs almost nothing.

![Town traffic](docs/images/traffic-town.png)
![An airliner overhead](docs/images/airliner-overhead.png)

## Grass

Real grass grows round you: tens of thousands of blades swaying in the wind, on grass ground only (not on roads, in towns, on the snow, sand or desert, in water or on a site's concrete). The world is endless, so the grass is a patch that follows you, about 70 m across at High quality, 45 m at Medium, none at Low; it's always the same grass when you come back. `?grass=off` turns it off.

![Grass](docs/images/grass.png)

## Mountains and ski resorts

**Mountain ranges** run down the middle of every continent: ridged peaks up to about 1,800 m (slopes like the Alps: half steeper than 28 degrees, crags past 60), snow above the snowline (100 m), bare rock on the steep faces. Nobody builds a town up there, rivers rise in the foothills, and highways stop at the edge of a range the way they stop at the coast, so you go round by the low ground at its ends, or over the top on foot, by helicopter or on skis. Railways and petrol stations stop there too. Up a mountain the view opens out for miles.

![A mountain range](docs/images/mountains.png)

**Ski resorts** sit above the towns and cities in the foothills: a handful per range, each on its own mountain. In the sat nav they're under Skiing, and NEARBY lists the one you're near.

- **The lift:** a chairlift from the bottom station to the summit, its chairs going round. **E** at the bottom station rides it; hold **Space** to hurry it along.
- **The hotel:** a chalet on the summit facing the town, four storeys of balconies, a glass-walled restaurant, its name lit on the roof. Its **terrace** hangs out over the slope towards the town, with a glass rail, tables and parasols, loungers, a telescope and strings of lights: you can walk out on it and look down the valley.
- **The runs:** three or four from the summit to the bottom station, 3-6 km long, named and coloured by how steep they are (blue, red, black), with marker poles down both sides and groomed snow all the way down, even below the snowline.

**Which way:** every run's edges are drawn on the snow in its colour, with a pole every 24 m; a signpost at the top station points to each run's start gate, and each gate has an arrow on the snow. While you ski, the big arrow at the top of the screen points down the run you're on, with its name and how far is left (or back to it, if you've gone off piste), and chevrons on the snow point the same way.

**Skiing or snowboarding.** At the top you step off at the first run's start gate on your skis; **B** swaps to a snowboard (and back) any time. **A/D** carve, **W** tucks (and on the flat skates you along), **S** digs in to slow down, **Space** jumps. Gravity pulls you down the fall line, your edges turn you the way you're pointing, and sliding sideways scrubs off speed; a snowboard turns a little slower and slides a little more. Where the slope drops away faster than you do you fly: land pointing the way you're going, or you go over. Hit anything solid and you fall. Ski into a zombie and it goes down. Off the snow you grind to a stop. A run is timed from the summit to the bottom station: your time and top speed when you get there, and your best this visit. **E** takes your skis off anywhere; **E** on the summit or the terrace puts them back on.

![On the lift](docs/images/ski-lift.png)
![Skiing down](docs/images/ski-run.png)
![Snowboarding](docs/images/ski-board.png)
![The hotel terrace at night](docs/images/ski-terrace.png)

## The sea, the coast and other countries

The world is a set of continents in the sea, each its own country, about 17 km apart - roughly **10 minutes flat out in a speedboat** to the next one (a hexagonal grid keeps the gaps even). You start about 3.5 km - a couple of minutes' drive - inland from the south coast of home, Albion. Inland, a mountain range runs down each continent's spine; at sea there are islands.

- **Coasts** are beaches in the bays and in front of towns, and cliffs on high, rugged headlands. Rivers run down to meet the sea; roads, towns and railways stop at it; cars and people can't go into deep water - you need a boat.
- **Seaside towns** sprawl down to the shore. Their seafront has a promenade (railing, lamps, benches, parasols on the sand) with hotels or shops facing the sea, and each town or city gets a **harbour**: breakwaters, a lighthouse with a sweeping beam, piers with speedboats moored (take one), a crane and the harbourmaster's office.
- **Viewpoints** on the cliff tops: a fence at the edge, a coin telescope, a bench and a car park.
- **Other countries** have their own names and their own style of town names, and **they drive on the right** - you'll see the abandoned cars sit in the other lane. A message welcomes you when you arrive.

## Getting around

**Where do you want to begin?** The start screen offers nine starts, 1-9 or a click:

- drive into town
- play golf (on the first tee)
- robots v zombies (a seat in the national arena)
- catch a flight (at the departures door)
- fly a fighter jet (lined up on the runway)
- go racing (on the start line)
- a demolition derby
- a billionaire's estate
- go skiing (on foot at the bottom of the nearest ski lift)

Enter just drives.

![The start screen](docs/images/nav-start.png)

**The sat nav (N)** searches everything within 100 km by name: every town and village, golf club, airport, arena, racetrack, estate, government district, base and power station, plus what's nearby (petrol, gun shops, compounds, robot pits). Filter by category, then pick one:

- **Go:** a big arrow at the top of the screen points the way, with the distance, until you arrive.
- **See it first:** a live aerial view of the place you've picked circles beside the list: the Colosseum, a golf course, an airport, a town. The world comes from the seed, so the sat nav builds the place on the spot, however far away it is.
- **Teleport:** takes you there, and never anywhere daft. You arrive on a road (a site's gate, a town's central crossroads), on dry land, outside every building, never on a roof. If you're in a vehicle, it comes with you.

The index fills in as you play, about 15 seconds to reach 100 km.

![Searching for golf](docs/images/nav-satnav-golf.png)
![The big arrow](docs/images/nav-arrow.png)

**Watching the robots:** walk up to any national arena or robot pit and press **E** to take a seat high in the stands. A/D look round, and E leaves.

**Zombies: hunt you, or run away.** A setting on the start screen, and **Z** in the game. With "run away" they flee from you and never bite, for exploring in peace.

## Flights

Every airport has a lit cyan **DEPARTURES** door in the middle of its terminal front. Walk up to it and press **E** for the departures board, pick a destination, and you fly there in an airliner. It's a real flight, not a teleport: the plane pushes back from the gate, taxis out, takes off, climbs up through the clouds, cruises above them, comes back down and lands. Then it taxis to the gate, and you walk out of the terminal's front door at the other end.

![Above the cloud deck](docs/images/flight-cruise.png)

- **Where you can go:** up to four airports in your own country 15-40 km away (spread round you: the nearest to a point 25 km off in each of eight directions), your own capital's airport, and the capital airports of the neighbouring countries within 90 km. Foreign airports are named in their country's own style, like its towns.
- **Fares:** £40 plus £2 a km, to the nearest £5: a domestic hop is about £90, a flight abroad about £150.
- **How long it takes:** about 5½-6 minutes gate to gate at home and 6½-7 minutes abroad. The plane really flies the whole way:
  - **Speeds:** it lifts off at 70 m/s, cruises at 250 m/s (560 mph), and on longer trips speeds up to 400 m/s above the clouds.
  - **Taxiing:** at a real airliner's 22 mph, with a proper pushback from the gate.
  - **Height:** it cruises 900 m up, with a cloud deck 260 m below it and the land below that: highways, coastlines and the lights of towns.
  - **Landing:** over clear ground: if hills block the approach to one end of the runway, it lands from the other end.
  - **Landing:** it comes in at 90 m/s on a four-degree approach and brakes hard on the 540 m runway.
  - **Fast-forward:** hold **Space** to run time four times as fast, except during take-off and landing.
- **On board:** **C** cycles the cameras: chase, a window seat, the cockpit, and a flyby from beside the runway or the route. The cabin crew keep you posted. Your car stays at the airport you left.
- **Your plane** uses each airport's middle gate, which is always kept free for it. It's drawn only while you're on it, so it costs nothing the rest of the time.

![The departures board](docs/images/flight-departures.png)
![The final approach](docs/images/flight-final.png)

## Fast jets

Helicopters are for pottering about a city. For going high and fast, every airport keeps **two fighter jets** on the apron behind its helipads. Walk up and press **E**.

![High over the home country](docs/images/jet-land.png)

- **Flying it:**
  - **W / S** set the throttle, and it stays where you leave it.
  - **A / D** roll; it turns while it's banked and levels itself when you let go.
  - **Space / Shift** pull the nose up and push it down. Pull in a bank and the turn tightens.
  - **Taking off:** go down any long straight and pull up once you're past 70 m/s (160 mph).
- **Speed and height:** about 940 mph flat out (Mach 1.2, with a sonic boom on the way), and up to 9 km high.
  - Climbing costs speed and diving gains it.
  - Below 60 m/s in the air it stalls: the nose drops until it picks up speed.
- **The cannon** reaches 700 m: strafing runs on zombies, and dragons. It refuels, rearms and repairs whenever you stop at an airport.
- **Landing it yourself:** touch down gently and nearly level, sinking under 6 m/s and slower than 110 m/s. Anything else, or a building at speed, is a crash. **E** in the air ejects you: a free fall to 800 m above the ground, then the parachute.
- **L - autoland:** the jet flies itself to the nearest airport and lands. It's a real sequence:
  - one smooth curve from wherever you are onto the final approach
  - down at no more than 20%, slowing with the airbrakes
  - the glide slope, touchdown, the roll-out, and off onto the taxiway, where it stops and hands back to you
  - **L** again takes control back at any time.
- **Cameras:** **C** gives chase, far, close and drone, all following the flight path and rolling with you. **V** is the cockpit.

**The far view.** The real world only exists for 500 m around you, so high up there's a very low-detail copy of the land out to 11.5 km: hills shaded by their slopes with contour lines, woods, rivers, the sea and the coastline, the highways, and towns as blocks of buildings with their street lights. It dims at night, so the lights stand out. The fog draws back as you climb, from 475 m near the ground to 11.5 km by about 1.7 km up. It's built in 2 km tiles in two draw calls, and gives way to the detailed world near you. Airliner flights and helicopters near their ceiling see it too.

![Low over Dunbridge](docs/images/jet-low.png)
![Autoland on the final approach](docs/images/auto-final.png)

## Golf

Golf courses sit on the edge of towns: green squares on the minimap, "... Golf Club" in NEARBY. Each has nine holes on the natural roll of the land, plus a clubhouse with golf carts you can take. The holes have fairways with doglegs, level greens with a flag, bunkers, a pond or two and trees between. Walk onto any tee and press **E**.

![On the tee](docs/images/golf-address.png)

- **The swing:**
  1. **Hold** the mouse button (or Space) to swing back, which builds the power. Then let go.
  2. **Click** as the marker crosses the green sweet spot.
  3. **Early** hooks the ball left, **late** slices it right.
- **Clubs:** driver to putter, and the right one is picked for every shot. The wheel, `[` `]` or 1-8 change it. A/D or the mouse aim.
- **Very forgiving:**
  - **Swing:** a wide sweet spot, and the worst hook or slice only bends a drive about 15 m.
  - **Aim line:** the shot's flight is drawn ahead of you, and a putt's whole roll, breaks and all.
  - **Short putts:** the cup is generous, and anything that stops within half a metre of the cup is given (longer, you putt it).
  - **Water:** drops you on the far bank, for one stroke.
  - **Picking up:** you pick up at par + 5.
- **Prizes, never fines:** par £50, birdie £150, eagle £500, hole in one £1,000.
- **No zombies on the course:** the groundskeepers see to that.

![The course from above](docs/images/golf-course.png)

## Amphitheatres: robots v zombies

Crowds pack amphitheatres to watch robots fight zombies:

- **Robot pits:** small round arenas filling a town block. They show as pink circles on the minimap and as "... Robot Pit" in NEARBY. A lone robot takes on small waves.
- **A national arena in every capital:** Colosseum-sized (200 x 168 m, 46 m tall), next to the government district, in the country's architecture:
  - round arcades (Neoclassical, Beaux-Arts);
  - pointed Gothic arcades (Dunbridge Colosseum, at home);
  - Art Deco piers with gold bands;
  - raking Brutalist buttresses;
  - white Modernist ribs under a floating roof ring.

  Inside: 22 tiers packed with a crowd, a royal box, giant screens, floodlights and flags. Walk or drive in through the four entrance tunnels, one in the middle of each side: short vaults standing out from the wall, lit inside, with the arena floor in view through them.
- **The show:** zombies pour out of the gates in growing waves. Robots hunt them:
  - BLADE: quick, with spinning discs and sparks;
  - FLAME: a cone of fire;
  - HAMMER: a slam with a shockwave.

  The robots take a bow between waves. If they're all broken, they're rebuilt and the show starts again. The crowd's camera flashes go off when something gets smashed. Shows run only near you.

![The Dunbridge Colosseum](docs/images/arena-outside.png)
![An entrance tunnel](docs/images/arena-tunnel.png)
![The show](docs/images/arena-show.png)
![A robot pit](docs/images/robot-pit.png)

## Racetracks and demolition derbies

Prize money for driving well:

- **Racetracks** (red squares on the minimap, "Raceway", "Motor Circuit" and so on in NEARBY) are out in the countryside: a 1.3 km circuit with kerbs, tyre walls, a start gantry, grandstands, pit garages and a control tower.
  - **Starting:** drive onto the starting grid and press **E**. Your car goes on the grid for a countdown, then it's three laps against five rivals.
  - **The rivals** follow the racing line, braking for the corners, each with its own pace. They ease off a little when well ahead and push when well behind, so it stays a race. They pass each other.
  - **Rules:** cutting across the infield doesn't count.
  - **Prizes:** 1st £2,000, 2nd £1,000, 3rd £500.
- **Demolition derby stadiums** (orange, near towns) have a walled dirt arena with tiered stands and floodlights.
  - **Starting:** drive in and press **E**. Five wreckers come for you, and for each other.
  - **Damage:** the car doing the ramming takes far less than the one being rammed, and side-on hits hurt most.
  - **Prizes:** £300 for every wrecker that goes out after you've hit it, and £1,000 for the last car running.
- **When it's over:** get out, wreck your car, or leave the track or arena, and your race or derby ends.

![A racetrack](docs/images/race-circuit.png)
![On the grid](docs/images/race-grid.png)
![The demolition derby](docs/images/derby.png)

## Capitals and their government districts

Every country has a capital, and every capital has a government district built for scale. Think of Capitol Hill, the Mall in London or the Champs-Élysées. At home it's in Dunbridge, the city you start in, just west of the centre. A **white square on the minimap** marks it, and it's in NEARBY as "Dunbridge Houses of Parliament".

- **The layout:** a 750 m axis running out from the city centre beside a highway. The seat of government is at the city end on its grounds, with flags and fountains in front. Then comes the mall: a lawn with a long reflecting pool, avenues of trees, gold lamps and flags, and three great ministries down each side. A monument stands in a circle at the far end.
- **The architecture changes from country to country:**
  - **Gothic Revival** at home (Albion): a parliament with buttresses, pinnacles and pointed windows, a clock tower with lit faces, a great tower and a lantern spire; Victorian Gothic ministries; a column with a statue, guarded by lions.
  - **Neoclassical:** a domed capitol with a columned portico and wings, porticoed ministries, and a 120 m obelisk in a ring of flags.
  - **Brutalist:** an inverted ziggurat on huge columns with a drum for the chamber, slab ministries on stilts with deep concrete fins, and a three-sided concrete needle with an eternal flame.
  - **Beaux-Arts:** a palace with a great glass dome and mansard roofs, Haussmann ministries with iron balconies, and a **triumphal arch you can drive through**.
  - **Art Deco:** a stepped tower capitol with a gold dome, ministries with vertical piers and gold bands, and a deco needle.
  - **Modernist:** a long plinth you can walk up onto, with a dome and an upturned bowl on its roof and twin towers behind, glass slab ministries, and a 100 m flagpole flying a giant flag.
- **Which city is the capital:** the city nearest the middle of the country that has room for the district (dry, back from the sea, and level enough; inland cities among the hills often aren't). At home it's the city nearest the start.
- **No two districts are the same, even in one style.** Each district makes its own choices from its capital's seed:
  - **Seat of government:** options for its style. A Gothic parliament's length, floors and roof pitch, which end the clock tower stands at, whether there's a great tower or a central spire. A Neoclassical capitol's size, 6, 8 or 10 columns, a dome or not, wings or not. A Brutalist assembly's tiers, how far they step out, its crown. A Beaux-Arts palace's glass dome, square cupola or towering mansard. An Art Deco tower's height, setbacks and cap. A Modernist congress with twin towers, one or none, and domes or bowls on its roof.
  - **Ministries:** each one has its own height and touches (porticoes, gables, turrets, balconies, crowns, fins, stilts).
  - **The water:** one long pool, twin pools with a fountain, or a narrow canal with a round basin.
  - **The trees:** cone, round or clipped. There are three or four ministries a side.
  - **The monument,** from its style's set:
    - Neoclassical: an obelisk, a memorial temple or a rotunda.
    - Gothic: a column or a Gothic canopy memorial.
    - Brutalist: a needle, a steel parabolic arch or a monolith.
    - Beaux-Arts: the arch, an obelisk or a column.
    - Art Deco: a needle or twin pylons.
    - Modernist: a giant flagpole or a parabolic arch.

![Dunbridge Houses of Parliament (Gothic Revival)](docs/images/gov-gothic.png)
![A Neoclassical capitol](docs/images/gov-neoclassical.png)
![Brutalist](docs/images/gov-brutalist.png)
![Art Deco](docs/images/gov-deco.png)
![Modernist](docs/images/gov-modernist.png)
![Beaux-Arts](docs/images/gov-beaux.png)
![The triumphal arch](docs/images/gov-arch.png)
![One style, different buildings](docs/images/gov-variety.png)
![More monuments](docs/images/gov-monuments.png)

## Close-up detail on town and city buildings

Drive into town and the buildings grow finer as you get near:

- **Towers:** a mullion every 1.6 m, a line at every floor and lit offices.
- **Office blocks:** finer glazing, spandrels and lit desks.
- **Flats:** balconies with glass balusters, pot plants and air-conditioning units.
- **Shops:** striped awnings with a scalloped edge, sills and lintels, blade signs and iron fire escapes.
- **Houses:** sills, lintels, shutters, a door lamp, roof tiles, gutters and downpipes, chimney pots and TV aerials.
- **Roofs:** plant and window-cleaning rails.

**No popping:** the detail is only ever added on top of the building you already saw (nothing changes shape). It's worked out from the same window grid and seed, so it always lines up and is the same every visit. It fades in gradually with distance: surfaces dissolve in through a fine dither, and lines fade smoothly. It's built for streets well before they start to fade in. On Medium it's built within 240 m and fades in between 170 and 110 m; on High between 230 and 150 m; on Low it's off. A simulated supercar run (75 m/s) through Dunbridge with a hard corner never reached a building before its detail was ready. `?detail=0` turns it off for comparison.

![Without and with close-up detail](docs/images/detail-off.png)
![Close-up detail on](docs/images/detail-on.png)
![Fading in as you approach](docs/images/detail-fade.png)

## Coastal forts and naval bases

The big countries guard their coasts:

- **Forts** every few kilometres along the mainland shore (never on the little islands): star forts with four arrowhead bastions, a level rampart you can climb to by steps inside, cannons pointing out to sea, a gate on the landward side, a keep with battlements, a powder magazine and a flag. Ammo and a repair kit inside. Sandstone stars on the minimap.
- **Naval bases**, much rarer (about one every 10-15 km of suitable coast), on low shores with deep water off them. A long quay on reclaimed land with an **aircraft carrier** moored alongside: a 300 m hull with an angled flight deck, landing markings, catapults, its island tower with turning radar, parked jets, and two **army helicopters you can take**. Walk up the gangway (or land on the deck: it's solid). At one end a concrete **submarine pen**, at the other a pier with two **submarines** moored alongside (sail, planes, missile hatches). Container cranes that look like they can take the weight (four tapered box-section legs, braced, on wheeled bogies on rails, under heavy girders, an A-frame and a trussed boom, the driver's cab lit under the trolley, a container on the hook), and behind the fence the headquarters, barracks, warehouses, a fuel tank farm, a radar mast, helipads with more helicopters, army lorries and armoured cars. Blue squares on the minimap.

![A naval base from the air](docs/images/navy-aerial.png)
![The carrier from the sea](docs/images/navy-carrier.png)
![Submarines at the pier](docs/images/navy-subs.png)
![A container crane](docs/images/navy-crane.png)
![A coastal fort](docs/images/fort.png)

## Billionaire estates

Out in the countryside, away from the towns, the rich have walled themselves in - gold squares on the minimap, "<Name> Hall", "Manor", "Park", "Towers" in NEARBY. Drive in through the gate piers and up the tree-lined avenue:

- **The house:** a classical country house. Six fluted columns on a flight of steps hold up a pediment with a gold roundel, over a gold double door with a lit fanlight. It has a rusticated ground floor, quoins on the corners, and pedimented sash windows (most of them lit). A cornice with dentils and a balustrade with urns run along the roof. The roof is hipped slate, with dormers and chimney stacks and a dome with a lantern and a gold ball. Pavilion wings with pilasters and pediments sit either side.
- **The gardens:** gold lamp posts and a tree avenue up the drive, a gold arch over the gates, statues in the box-hedged formal garden and the forecourt, and a fountain.
- **The toys** (on the side with more room): a tennis court, a row of garages with **supercars** you can take - the fastest thing on wheels (about 170 mph), low and twitchy, and it won't take much of a beating - and a helipad with a helicopter.
- **Behind the house:** a balustraded terrace, the swimming pool with sun loungers, and a pool house built like a little temple.
- **The staff:** a lodge by the gate, a terrace of servants' cottages and their kitchen garden.
- **The bunker:** a grassy mound in the back corner with a concrete portal and an open blast door. The family's **cash stash (£1,000)** is waiting at the door - once per visit, it doesn't come back.

Estates only go in map squares that no industrial site wanted, so adding them moved nothing that was already there.

![A billionaire's estate from the air: house, pool, bunker, helipad, tennis court and cottages](docs/images/estate-aerial.png)
![Taking a supercar up the drive](docs/images/estate-supercar.png)
![The portico](docs/images/estate-portico.png)
![The house at night](docs/images/estate-night.png)

## Farms and animals

Every farmyard (farmhouse, barn, silo) now has a pig pen and a chicken run with a coop, and every block round it is a fenced field: **sheep up on the hills; cows, sheep or crops (wheat, or something green) in the lowlands**. Pastures have a water trough. The animals wander about their field, stop to graze, and run from you - on foot when you get close, and much sooner from a vehicle (the faster it's going, the sooner). Sheep keep together as a flock; chickens dart about and peck.

![A farm: cows, pigs, sheep, wheat](docs/images/farm-aerial.png)

## Boatyards and speedboats

About every kilometre along the rivers, out in the countryside, there's a boatyard: a boathouse on the bank, a gangway down to a floating jetty, and a speedboat or two moored alongside - cyan diamonds on the minimap. Walk down the jetty and take one. Boats only go on water: run aground on the bank and you stop dead (it hurts at speed). The rudder needs water flowing past it, so a boat won't turn until it's moving, and it slides through corners; the bow lifts as you open it up and it leaves a wake. Stop by the jetty's pump to refuel, and step off onto a jetty or the bank. Rivers run under the highway bridges, so a boat is a way through the country the roads don't take.

## Compounds and missions

Survivors have walled themselves into town blocks: one or two per town, a few per city, green on the minimap and in NEARBY. Zombies can't get in - not even through the open gate - and an automatic turret on each corner tower shoots the ones that crowd round it (those kills aren't yours). Inside: tents, a water tower, people round a fire, and a clear yard for vehicles and helicopters.

Press **M** inside a compound for its **job board**, three jobs at a time:

| Job | What you do | Paid |
|---|---|---|
| Food run | load crates at a **food depot** (yellow on the map: warehouses in the suburbs) by stopping in its hatched loading bay, and bring them back | per crate, more for a longer haul |
| Passengers | take a group from here to another compound | by the head and the distance |
| Rescue | collect a group from another compound and bring them here | by the head and the distance |

What you can carry depends on the vehicle: a lorry takes 12 crates or 12 people, a van 8 crates but only 2 seats, a hatchback 3 crates or 4 people, a motorbike one person, a tank nothing. Families stay together, so you need a seat for everyone. Each step happens when you stop in the right place in a vehicle; the beacon and a line under the place name show where to go. Wreck the vehicle with them aboard and the job fails, and you can't swap into a vehicle your load won't fit in.

## Railways

High-speed lines join each city to the next one along the same highway (up to 6.4 km), on a viaduct beside the road - 14 m to the west or north of it, 8 m up, so side streets pass underneath and the train races along next to you. Pale blue dashes on the minimap. The highway has already dealt with the terrain, so the line simply follows it: smoothed over hills, never steeper than 4%, and held level through the stations, so cities at different heights are joined by a gentle climb. Town blocks on the railway's side are set back so nothing stands under it, and pillars stand between side streets, never in them. Trains are solid.

Each end has a station beside the highway, 200 m out from the city's junction. To catch a train, walk up the **steps** at the station's town end (or press **E** at the lift's street door) to the platform, and wait - the prompt counts down to the next train. When it's in, **E** boards it; your vehicle stays where you left it. The train runs to a timetable - up to 157 mph, 20 seconds at each end - with a camera riding alongside; press **E** at a stop to step off onto that station's platform, then take the steps or the lift (**E** beside it) down to the street.

## Gun shops and weapons

**People.** Other survivors are out on the town streets, men and women in their own clothes, skin tones and hairstyles:

- **Most potter about:** they walk somewhere nearby, stop, look about and walk on. A zombie within 15 m and they run.
- **Armed survivors** (in olive, with rifles) stand their ground and shoot zombies.
- **Some are in distress:**
  - **Spotting them:** a red **!** bobs over their head, a red beam rises into the sky, and they show as "Survivor needs help" in NEARBY.
  - **The danger:** they're waving for help with zombies round them.
  - **Helping:** clear those zombies, walk up and press **E**. They thank you and pay you (£150-400, sometimes ammo).

Cars never hit them; they jump out of the way.

![People in town](docs/images/people.png)
![Someone in distress](docs/images/people-sos.png)

Zombies near you are drawn in detail: hunched, heads lolling, jaws open, eyes glowing, clawed hands reaching for you when they're after you (hanging when they aren't). They come in five outfits: a torn shirt with the ribs showing, an office suit and tie, a hospital gown, a hi-vis labourer, a tracksuit. Only the nearest 20 get the detail, so a horde of hundreds still costs the same.

![Zombies up close](docs/images/zombies-front.png)

Every zombie is slower than you walk: if one gets you from behind, a few strides (twice as fast sprinting) put distance between you, and you can turn round and shoot. Kills earn cash (£10 a walker, £15 a runner, in the car or on foot). Spend it in the **gun shops** in town and city centres: look for the red neon GUNS sign, or the red squares on the minimap. Walk up to the door and press **E**, and the game pauses for a glossy shop page with each weapon turning on a turntable, its stats, the price, and its ammo. Shops buy back at half price.

| Weapon | Price | Ammo | What it does |
|---|---|---|---|
| Pistol | £150 (you start with one) | 9mm, 24 for £20 | Two body shots or one head shot |
| Shotgun | £450 | shells, 8 for £30 | Eight pellets in a cone: brutal up close |
| Machine gun | £900 | 5.56, 60 for £45 | Hold the trigger |
| Hand grenades | | 3 for £75 | Lobbed, 2.2 s fuse, kills everything within 7.5 m (you too) |
| Laser rifle | £2,000 | power cells, 12 for £90 | The beam goes through every zombie in line |
| Sniper rifle | £1,400 | .308, 10 for £60 | Bolt action, 1.4 s a shot; one shot drops anything out to 500 m, and the round goes through the next two in line. Hold the **right mouse button** for the 6x scope |

On foot, switch weapons with **Q**, the mouse wheel or **1-6**. Shots stop at buildings, and auto-aim won't lock on to zombies you can't see.

**The sniper scope:** hold the right mouse button with the sniper rifle out and you look down it, 6x closer, with a red crosshair and range marks; the mouse moves finer while you're scoped. A round fired through it starts at your eye, so it goes straight down a line of zombies - on a slope, the line of fire doesn't follow the ground.

![The sniper rifle](docs/images/sniper-rifle.png)
![Through the scope](docs/images/sniper-scope.png)

**Your kit is saved** in the browser (cash, weapons, ammo): the start screen shows what you've got, with **Forget** to start afresh. **Restart** after a game over also starts afresh; **Resurrect** keeps it.

## Run it

It's static files (Three.js is in `vendor/`), so any web server works. Serve the folder and open `index.html`, for example:

```
python -m http.server 8000
```

then open <http://localhost:8000/>. Opening `index.html` directly from disk won't work, because ES modules need a server.

## How it works: the wiki

The game is simple to play; the code that builds the world is not. The **[developer wiki](https://github.com/edmozley/zombie-road-trip/wiki)** walks through it with real code: the world maths, the height layers, chunk streaming, the ground shader, the architecture rules, the industrial sites, the car physics, the zombie batching, the performance rules and how to test.

The design rules and roadmap live in [docs/DESIGN.md](docs/DESIGN.md) and [docs/ROADMAP.md](docs/ROADMAP.md).

## Controls

| Key | Action |
| --- | --- |
| W / S | accelerate / brake & reverse |
| A / D | steer |
| Space | handbrake (drift) |
| Mouse / F | fire (in the car the turret auto-aims at zombies ahead) |
| E | get out (when nearly stopped) / get back in / take any parked vehicle you're standing next to |
| Helicopter: W / S, A / D | fly forward / back, turn |
| Helicopter: Space / Shift | climb / descend (let go to hover); E in the air = parachute jump |
| On a parachute: W / S, A / D, mouse | glide faster / slower, slip sideways, turn |
| On foot: W A S D, Shift, Space | walk, run, jump |
| On foot: mouse or arrow keys | aim (click once to capture the mouse; Esc frees it) |
| O | aim setting on foot: mouse / assisted / auto (also on the start screen) |
| On foot: Q, mouse wheel, 1-5 | switch weapon (in the car 1-3 still set the quality) |
| E at a red GUNS door | go into the gun shop |
| E at an airport's cyan DEPARTURES door | the departures board: 1-7 buys a ticket |
| E on a golf tee | play the hole: hold click (or Space) to swing back, let go, click in the green; wheel / [ ] / 1-8 club; A D or mouse aim; E walk off |
| N | the sat nav: type to search, Tab category, Enter go (big arrow), Shift+Enter teleport, Esc close |
| Z | zombies: hunt you / run away |
| E next to someone in distress | help them (once the zombies round them are cleared): a reward |
| E at an arena or robot pit | take a seat in the stands (A D look round, E leave) |
| On a flight: C, hold Space | camera: chase / window / cockpit / flyby; speed time up (not during take-off or landing) |
| Jet: W / S, A / D, Space / Shift | throttle up / down (it stays put), roll, nose up / down; pull up past 160 mph to take off |
| Jet: L, E, V | autoland at the nearest airport (again: take back control); eject; cockpit view |
| M | inside a compound: its job board (elsewhere: what your job needs next) |
| E at a station | at the lift's street door: up to the platform; on the platform: board the train when it's in (or, by the lift, back down); on the train at a stop: get off |
| C | camera: chase / far / close / drone / cockpit (the cockpit is the car's only) |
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
- `?foot=1`: start on foot; `?aim=mouse|assist|auto`: the aim setting
- `?vehicle=bike|hatch|van|buggy|truck|armoured|tank|heli|gunship|boat`: start in that vehicle
- `?dragon=N`: the dragon comes after N seconds in the air (normally 60)
- `?demo=N`: auto-start and drive for N seconds (on foot: keep firing); `?horde=N` drops N zombies ahead; `?nav=N` preselects the Nth nearby place; `?cam=0-4` picks the camera (testing)

## How the world is made

| File | What it does |
| --- | --- |
| `src/world.js` | terrain height, biomes, settlements, urban density |
| `src/chunks.js` | builds and streams 100 m chunks: terrain, roads, pavements, buildings |
| `src/car.js` | the vehicle you're in: arcade driving per vehicle, tracks, helicopter flight |
| `src/vehicles.js` | every vehicle: handling, guns, wireframe models, parking them in chunks, the ones you left behind |
| `src/dragon.js` | the dragon: when it comes, how it chases and breathes fire, being shot down, its wireframe |
| `src/compounds.js` | walled compounds and food depots (built into chunks) and the compounds' turrets |
| `src/missions.js` | the job board and the jobs: food runs, passengers, rescues |
| `src/flights.js` | flights: the departures board, where you can fly, the route gate to gate, the airliner and its cameras |
| `src/seaside.js` | the seaside: promenades with hotels and shops, harbours, clifftop viewpoints |
| `src/boatyards.js` | where boatyards go on the rivers, and what's in one |
| `src/rail.js` | railways: the network, the viaduct's height profile, stations, trains and their timetable |
| `src/player.js` | on foot: walking, jumping, collisions, the inventory, posing the figure |
| `src/figure.js` | the figure you play: a low-poly body (about 1,100 triangles) built once and moved onto its bones each frame |
| `src/weapons.js` | the five weapons: stats, prices, ammo, wireframe models; thrown grenades |
| `src/shop.js` | the gun shop page and its turntable renderer |
| `src/zombies.js` | horde AI, drawn in one batch |
| `src/fx.js` | pickups, tracers, target marker |
| `src/buildings.js` | tower styles, rooftops, walls, street furniture |
| `src/sites.js` | industrial site layouts: airports, spaceports, military bases, power stations, solar and wind farms |
| `src/golf.js`, `golfcourse.js`, `golfplay.js` | golf: the courses (where, the layout, levelling the greens) and the game (clubs, the swing, the ball) |
| `src/humans.js` | people: wanderers, armed survivors, people in distress, and their rewards |
| `src/satnav.js` | the sat nav: the 100 km index, search and categories, safe teleports |
| `src/far.js` | the far view: a very low-detail copy of the land (hills, woods, rivers, roads, towns) out to 11.5 km, seen from high up |
| `src/sky.js` | gradient sky dome and wrapping wireframe clouds (plus the cloud deck a flight cruises over) |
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
- **Rendering**: every chunk is black faces (which hide what's behind) plus coloured edges, with flat decals (runways, pads) on top. That's at most three draw calls per chunk, and fog hides the streaming edge.

## Industrial sites

Each 800 m highway square can hold one site. `world.js` decides where it goes and what type it is. `sites.js` lays it out.

**Placement rules:**
- clear of towns (plus a buffer), on flat ground, with no river inside
- airports only within one square of a town or city
- spaceports only where there are no settlements nearby; deserts preferred
- power stations get cooling towers only if a river runs behind them; otherwise they're built as gas plants
- solar farms in the desert, wind farms on the hills
- billionaire estates only in squares no industry took (the next 15% of the same roll), away from towns and cities, not in the desert or the mountains
- every site has an access road from the nearest highway to its gate, on the 50 m street grid, meeting the highway at a T-junction

**Layout:** each site is laid out front (the gate) to back, with the big, noisy or dangerous parts at the back: runways, launch pads, cooling towers.

**Airports** keep their middle stand free for [flights](#flights), their terminal has a lit DEPARTURES door, and two [fast jets](#fast-jets) wait on the apron behind the helipads.

**Vehicles:** the helicopters on the airport's pads and the military base's tanks, lorries, armoured cars and helicopters are real vehicles you can take.

## Browser caching

The included `.htaccess` makes browsers check for updated files on every load. It needs Apache's `headers_module` (WAMP ships it switched off: tray menu, Apache, Apache modules). Without it, use Ctrl+F5 after updating the game.
# OpenCraft Evolution: game design

An open source block game for the browser. Punch a tree, make a pickaxe, dig, build, get through the night, alone or with
friends, and change the whole game between four graphics styles at any moment. The rules are the ones of the genre, so whoever has
played one of these games knows this one. The land, the names, the texts and every picture and sound are its own.

**This page gives away the whole story.** Play first if you would rather find out yourself.

## Pillars

1. **One world, four looks.** The simulation never knows which style is drawn. Switching keeps the
   camera, creature poses, particles and time of day.
2. **Building feels great in ten seconds**, on mouse, thumbs or a controller.
3. **Friends arrive in one tap.** Signed-out players lose nothing in solo play.

## Premise

You wake on a meadow at the edge of a wood, with bare hands. A tree gives wood, wood a table, the table a pickaxe, and from there
the way leads through stone, iron and gold down to diamonds. The day is yours. At night zombies, skeletons and spiders walk
where no light falls, so the first thing to have before dark is a roof and a torch.

Whoever wants more finds it standing about: four old towers with dead lamps, the **Waylamps**. Each asks for a Wayspark and for a fight
with the **Dimming**, a storm that lives in the dark. When all four burn, the old trails light up and lead home, to a fifth lamp that
nobody wrote about. Building without a goal is equally valid.

Modes: **Survival** (gather, craft, stay alive, five lamps) and **Creative** (every block, flight, no danger). In the code and in saved
worlds they are called `journey` and `workshop`, their names from version 1.

## World

Land version 4, `src/world/gen`. Height 128, the sea at 40, everything from a seed.

- **Regions**: plains, forest, birch forest, taiga, snowy peaks, desert, red canyon, swamp, rivers, lakes, beaches, and the
  caves below. Warmth, rain and mountains are slow noises of their own, so a walk of two or three minutes leads into other
  land, and no two worlds share a map.
- **Hills** come from smooth 3D noise. A meadow moves by hardly two blocks, mountains by up to seventeen, and it is the wild
  places that have overhangs. A hill stands in shelves: level ground to walk on, then a short wall of bare rock or a steeper
  slope, and no such line runs along a whole hill. Gullies cut through them. The red canyon has five walls with a path at the
  foot of each.
- **Rivers** wind through valleys of their own, also between mountains, and join the lakes. Their banks have bays and tongues
  of land, here of sand and there of grass. The bed is sand, with gravel in rivers and patches of clay.
- A full day lasts 20 minutes. Dusk is a readable five-step warning, not a sudden switch.
- **A world stays on the land it was made on.** Edits are changes to one land, so a world refuses the edits
  of another `GENERATOR_VERSION` (`OtherLandError` in `src/world/edits.ts`) instead of laying them over
  hills they were not made for, and it never writes its own number over an older one. The app asks first.

**The first view** is the same promise in every world (`Layout.valley`). One wakes on a low rise in a meadow, with the edge of a
wood to the left, two stumps of old pillars in the grass, a lake ahead, a snowy mountain behind it, and a rock with the mouth of a cave to the right. Wood is within ten
steps, stone within thirty, coal and iron in the walls of that cave, and it leads down to a hall at height 22. No tree stands
between the camp and the lake. `tests/world-start.test.ts` holds all of it, and walks to the towers and down the cave.

**Under the ground**

- Soil three or four deep, then stone with pockets of granite, diorite, andesite and limestone, dirt and gravel. Below about 15
  the rock turns dark, and 0 to 3 is bedrock.
- Caves are wide and narrow tunnels with rooms where they meet. In some parts of the land the rooms are wide halls, in others
  tall clefts split the rock, and in others every hollow up to height 15 is a lake behind a dam of rock. They reach the light
  only here and there. Every other hollow at 10 or lower is a lake of lava, so lava is always at rest.
- Here and there a **shaft** falls from the grass to height 18 (`shafts.ts`). Daylight reaches the pool at its bottom, and a
  ledge winds up the wall, one block at every step.
- Ore lies by depth, and every vein is written down in one table (`VEINS` in `ore.ts`): coal and copper high, iron through the
  whole stone, gold low and in the walls of the red canyon, diamond and umbrite only near the bottom. Glow crystals hang from the ceilings of deep caves.
- Under every camp lies the **Well**: a round hall with the deep lamp on an island, closed by a lid of umbrite in bedrock.

**What grows.** Oak with trunks of four to six logs, birch of five to seven, spruce of seven to twelve, a branching oak now and
then, and rarely an old giant of twelve to twenty-seven. One walks under every crown: three blocks stay free below oak and birch,
two below spruce. Oaks lean and spread a flat roof in the hot meadows beside a desert. A wood has clearings and light on its
ground, bushes where it begins, fallen trunks and big stones (`strewn.ts`). Flowers stand in drifts of one kind. Sugar cane grows only at the
water, cactus only with free sides, lilies on the swamp, berries in the taiga and at the edge of woods, pumpkins in patches.
Where it is cold, snow lies on whatever is highest, and still water is ice.

**What people left.** Four towers with dead lamps, 176 to 320 blocks out and one to each side, in two to four regions, each at
the end of a trail with flags. Between them small places on about 95 spots in two by two kilometres: a cottage without a
roof, a broken watchtower, a temple in the sand, a hut on stilts, and a camp somebody has just left, whose fire still smokes.
Each has a chest. `tests/world-places.test.ts` walks into them.

**Nothing hangs in the air.** No leaf, log or clod is loose, and no plant stands on what it cannot grow on
(`tests/world-gen.test.ts`, `tests/world-grow.test.ts`).

## The guide and the story

`src/sim/guide.ts` holds the order, `src/content/story.ts` every text in English and French. The guide shows one goal at a time, skips
what is already met, and asks for the night only once dusk begins. Nobody has to follow it.

**The first day.** Four logs, a crafting table, a wooden pickaxe, a stone one, torches, a shelter, a bed, the morning.

**Down to the diamonds.** A furnace, a cooked meal, an iron ingot, an iron pickaxe, a piece of armor, bow and arrows, a diamond,
a diamond pickaxe.

**The ring.** A Wayspark is four glow crystals around a gold ingot. One lights a Waylamp, if its four braziers burn at once. Four towers want
four of them.

- *Gliding* is taught where it is useful and safe. In front of a clear step of four to eight metres, by day and with nothing hostile near,
  one line says how to open the glider to somebody who carries one (`src/sim/lesson.ts`). At most five times, and never again once
  somebody has glided.
- *Old camps.* Once the first Waylamp burns, one stands half way along the trail to each of the others: a dark lantern and a chest
  (`src/sim/waycamp.ts`). A touch wakes the lantern, and the chest keeps part of the next Wayspark. Nothing new to learn, and the longest
  walk has something on it.

**The Well.** The second act begins when the fourth lamp catches.

1. *The lights home.* Lanterns come alight along the old trails, one after another. The floor of the first camp glows in the shape of
   what lies under it: wherever it shines, digging works. Whoever hits the bedrock beside the lid is told where the way in is.
2. *The gear.* A diamond pickaxe, because the lid turns every softer one away. A bow and sixteen Glow Arrows. One more Wayspark.
3. *The way down.* Dig straight down through the lid, take three umbrite from it, then glide or jump down the shaft. Warm air rises from the
   ring of glowspring and slows every fall in the hall and its shaft to 7 m/s, so whoever does nothing at all lands unhurt. There is an
   old bed, a chest and a bricked-up door, so nobody can be locked in.
4. *The deep storm.* See below.
5. *The ring burns.* Nothing of the night settles inside the ring again, the lid falls, and the warm air carries a glider up the Well. Holding jump beside
   the lamp is enough, and the last text says so. The maker is Keeper of the Ring.

The story belongs to the world. Whoever joins during the second act starts there, not at the first tree: a whole ring settles everything
before it, somebody who has stood in the hall settles the way to it, lid included, and a Wayspark in the deep lamp settles the last
Wayspark. Who comes down without umbrite reads at the lamp what it wants and where to find it. Bow, Glow Arrows and the way down stay everybody's
own. A guide that does not know where the hall is waits; it never skips.

Beside all that the almanac (`src/sim/almanac.ts`) offers twenty-one goals for people who like lists. They count from the first day and
nothing depends on them. `almanacPage(sim, "en" | "fr")` gives a screen all it needs: title, text, how far, done, what is under way first
and what is done last. A guest in a shared world gets the same page, because it reads only the profile and the lamps the room sends anyway.

**How the texts speak.** One thing to do per sentence, what to press or where to go, no riddles, no blame. An amount in a hint is the
amount of the recipe, and `tests/story-words.test.ts` holds that. A line on the screen stays under 108 characters in both languages.

## Storms

Rules a player can see, not hidden numbers. Values are in `src/sim/tuning.ts`.

| Rule | Waylamps | Deep lamp |
| --- | --- | --- |
| To win | All four braziers alight at once | All four flames turned to gold |
| A fresh flame | Holds for 3 seconds | Holds for 3 seconds |
| A flame put out | Tires the storm by a notch for good | The same, and throws 2 Glow Arrows behind its pillar |
| A long fight | A tired storm is slower, down to 0.45 of its pace | After five lost flames it wears thin as well, step by step until the twelfth: it bends twice as long, a dying flame throws up to 6 Glow Arrows, and a flame needs 0.6 of the hits. A line says so |
| Hits | Stun, never win | Count while the storm bends over a flame, and add up from flame to flame |
| Lighting | Touch and hold | Out of reach: a Glow Arrow |
| Pressure | Each lamp's storm is a little quicker and its gusts a little harder | Gusts between two dives: step back or stand by a fire. It splits in two at two gold flames |
| Losing | The Wayspark stays spent, another try is free | The same, gold flames stay gold, and the next visit is kinder |
| Giving up | Walk away: it settles after 8 seconds | The same, or stay: 45 seconds after the last Glow Arrow and the last plain flame it lies down by itself, and a line says so |
| Arrows | | Three arrows through the storm in a row and a line says when they count. Out of arrows, a line says that gold flames stay and more are needed. When the storm first splits it shakes 8 Glow Arrows down beside the old bed |
| A proud win | It put out no more than 1, 2, 4 and 6 flames at the first, second, third and last lamp: the lamp gives the Wayspark back | It put out one at most: the three umbrite come back |

A proud win makes every later storm in the ring a tenth quicker and its gusts a quarter harder, for each proud win before it, but only
while that fight can still become a proud win itself. After a few lost flames both are gone, so the storms rise to meet those who win
easily and stay as they were for everybody else.

**Nobody is meant to lose a storm above ground for good.** Slow hands get there too, late. What a storm asks of quick hands is the proud
win, not survival. The deep storm is the one fight that can be lost, and gold flames stay gold even then.

**A visit that was lost makes the next one kinder.** A visit counts as lost once a flame has caught in it and the storm has settled again
without the lamp burning; a look around does not count (`lost` of the fifth lamp). It settles when everybody has left the hall, at once after a faint when
nobody else is there, and after `DEEP_STORM.patience` seconds without an arrow or a plain flame also while its makers stay below: whoever is
out of Glow Arrows need not climb out to be heard. From then on a hit counts a little at any moment while a flame
burns, not only while the storm bends, and a flame needs fewer of them. One line says that the storm is still tired, and that the bend is still the best moment.

| Lost visits | A hit at the wrong time counts | A flame needs at most |
| --- | --- | --- |
| 0 | 0 | all of the hits |
| 1 | 0.2 | 0.95 |
| 2 | 0.45 | 0.8 |
| 3 or more | 1 | 0.5 |

It never applies while a proud win is still open, that is until the storm has put out a second flame, counted over all visits. So a proud
win is always won against the whole storm.

**What stands behind these numbers.** They were found in version 1, with bots of five kinds that fought 400 storms above ground and 200 below. All of those above
were won. Of forty first visits below, the slowest hands won 39. Version 2 keeps the pace of the storms, but a bow takes the place of the slingbow and twenty points of health
that of ten points of vigor. Nobody has measured the storms again since, and no person has tried them.

## The first night

- **The first of a new world is one to learn in** (`FIRST` in `src/sim/tuning.ts`). It begins later, at .58 of the day and not with the dusk, and holds at
  most two of the night's own around one maker. Whoever dies in it has two minutes in which nothing comes within 24 steps of where they got up. From the
  second night on nothing of that is left.
- **A shelter counts when it is closed**, with or without a torch. The game says so, and how many minutes the night still lasts. The light is the next goal.
- **A blow shows its side**: an arc round the middle and a red glow at that rim, which wander to the front as one turns round. What hunts somebody
  is heard before it is there, and oftener the nearer it is.
- **What is lost can be found.** Things that fell at a death lie there for 30 minutes. A mark in the view and on the map shows the way, how far it is and
  how long they still lie. It goes when the last of them is picked up. Whoever carried nothing is told that nothing is lost.
- A bed carries you to the morning once it is dark, and marks where you wake from the first touch on. With something hostile within 8 m it
  refuses, and the game says why.
- Nothing of the night settles in light of 6 or more. A torch reaches eight steps with it, a lantern nine. So a lit room is safe, a dark
  corner of it is not.
- One thing of the night goes for the light itself. A **Hushling** drinks a lone torch or lantern in 4 seconds, and one that stands in the light of another in 16. Then
  it comes for you. A dimmed one burns again at a touch. So two lights are better than one.
- An Emberwisp's sparks go out in lamplight.

## What others may read

**Signs** (`src/sim/cues.ts`, read once a frame with `sim.drainCues()`). They are never saved, never
part of the hash, and nobody has to listen. Each has a place `x, y, z`.

| Sign | Says |
| --- | --- |
| `flameHolds` | A brazier has caught and nothing puts it out for `secs` |
| `stormTires` | A flame went out and the storm is weaker: `tired` flames, `pace` 0..1 of its speed |
| `flameGold` | A deep flame turned to gold, the `gold`-th of four |
| `stormBreath` | A gust comes from here after `secs` |
| `woken`, `befriended` | Which creature, and its kind |
| `digStroke` | The `block` under the pick and the progress when the tool makes contact |
| `footfall` | The `block` stepped on |
| `warmAir` | The air of the Well has caught somebody who fell at `speed` |
| `waycampLit` | An old camp beside the trail of `lamp` is awake |

**What the simulation reads of a world** (`src/sim/world-port.ts`), and what happens without it. A
guest's world has to pass these on like the rest of the land.

| Field | Used for | While it is missing |
| --- | --- | --- |
| `deep` `x y z` | Place of the deep lamp, the camp above it, `lights_home`, the marker of the lid | The guide waits at `lights_home` without a marker until the room sends the fifth lamp |
| `deep.plate` | Height of the camp floor, top of the warm air | The marker sits at the height of the maker, the air ends at y 60 |
| `deep.lid` | A lid that only a diamond pickaxe opens, top of the shaft | A softer pickaxe seems to dig it until the room says no, `lid_hard` never shows |
| `deep.hammock`, `deep.basket` | The old bed and the chest below, by their names from version 1: goal and marker, the bundle of the storm, what the chest holds | `descend` is met as soon as somebody is below, its marker is the lamp, the bundle falls 13 m west of the lamp |
| `deep.braziers` | Calls up the fifth lamp in solo play and in the room | A guest gets them with the lamp from the room |
| `roads` | Lights along the trails, old camps | The marker of the old camp points at the next Waylamp |

The story of a world also needs `met` of the fifth lamp beside `state` and `sparked`: somebody has
stood in the hall.

## Blocks

The table is `src/content/blocks.ts`. Ids count from 0 in its order and are the save format from version 2.0 on: new blocks go
to the end, and none is ever taken out.

| Group | Blocks |
| --- | --- |
| Ground | Grass Block, Dirt, Coarse Dirt, Forest Floor, Snowy Grass, Snow Block, Snow, Ice, Sand, Red Sand, Gravel, Clay, Farmland, Mud |
| Rock | Stone, Cobblestone, Mossy Cobblestone, Granite, Diorite, Andesite, Limestone, Dark Stone, Sandstone, Red Sandstone, Obsidian, Bedrock (cannot be dug) |
| Wood | Oak, Birch, Spruce: log, leaves, planks, slab, stairs, fence, fence gate, door, trapdoor, sapling |
| Ore | Coal, Iron, Copper, Gold, Diamond, and our own Umbrite Ore and Glow Crystal |
| Plants | Short Grass, Fern, Dandelion, Poppy, Cornflower, two mushrooms, Sugar Cane, Dead Bush, Cactus, Wheat, Pumpkin, Berry Bush, Lily Pad, Vines |
| Built | Stone Bricks (plain, mossy), Bricks, Glass, Glass Pane, Amber Glass, Iron Bars, Wool in five colours, Bookshelf, Hay Bale, Thatch, Ladder, slabs and stairs of stone, cobblestone, stone brick, brick and sandstone, Cobblestone Wall, blocks of coal, copper, iron, gold and diamond |
| Useful | Crafting Table, Furnace, Chest, Bed, Torch, Lantern, Jack-o'-Lantern, Campfire, Powder Keg, Signal Flag |
| Ours | Waylamp (dark, lit), Brazier, Glowspring, the warm liquid of the Well that lifts you |
| Liquid | Water, Lava |

- **Hardness.** Earth and sand by hand in under a second, a log in three, stone by hand in over seven and then for nothing. Coal
  needs any pickaxe, iron a stone one, gold and diamond an iron one, obsidian and umbrite a diamond one. `digSeconds` in
  `src/content/items.ts` is the only place that says how long.
- **What falls** is a list of rolls (`lootOf`): cobblestone from stone, dirt from grass, now and then flint from gravel, seeds from
  short grass, a sapling, a stick or an apple from leaves. Shears bring home the plant itself. Page and room share the function,
  and the caller hands in the dice.
- **Shape and state** are apart. `shape` says how a block is built, the six variant bits (`src/world/variants.ts`) which way it
  looks, how far it has grown, and whether it burns.
- **Gates** span the way of whoever sets them down and swing away from whoever opens them. Shut, a gate is as high as a fence for every
  body, and no animal opens it. Fences and walls join it along its span only.
- **Trapdoors** hinge on the wall they are set against, in the lower or the upper half, or toward whoever sets them on a floor. An open one
  above a ladder with the same wall behind it carries the climb on, so a shaft can be shut over one's head. A shut one keeps the rain out.
- **Nine to a block and back.** Coal, copper, iron, gold and diamond. A block of coal burns ten times as long as a piece.

## Making things

- **Shaped recipes** in a grid: two by two in the pack, three by three at a crafting table. A pattern matches anywhere in the grid and
  mirrored, never turned. A few recipes are shapeless. `any_planks` and its like take every kind of wood, wool or coal, also mixed.
- **One matcher.** `matchGrid` in `src/content/recipes.ts` is a pure function. The page shows with it what the grid makes, the room
  server decides with it what is made.
- **The recipe book** stands beside the grid. It shows what is known and what can be made now, and one press lays a recipe out
  (`layOut`), which keeps it quick on phones and with a controller. A recipe turns up when its first material has been held, those of
  the big grid once somebody has had a crafting table. What is known stays known.
- **The furnace** has an input, a fuel and an output, takes ten seconds for a piece, and works while nobody looks. A piece of coal
  or charcoal smelts eight things, a bucket of lava a hundred.
- **Tools** in wood, stone, iron, gold and diamond: pickaxe, axe, shovel, hoe, sword. Each step digs faster, bites harder and lasts longer. Gold
  digs fastest and wears out first. Shears, flint and steel, bow and shield come in one kind, and so do two of ours: the grapple
  line and the glider. Everything wears out.
- **Armor** in leather, iron, gold and diamond, four pieces. A point takes four per cent off a blow: a full iron suit 60, a diamond one 80.
- **The pack** holds 27 stacks and nine in the bar, four pieces of armor and one thing in the off hand. A stack is 64, 16 for eggs and
  empty buckets, one for tools. `SLOT` in `src/contract.ts` numbers all of them.
- **Hold place to draw a row** (`src/sim/laying.ts`). The first block goes down as ever. Where it does not fit yet, the held
  button waits for it: it goes down in the tick in which the marks show a place that fits, without letting go. While the button stays down,
  the row follows the view along one axis, never ahead of it. Whoever rises on a block gets a pillar, and whoever backs out over a
  drop, looking at their own feet, gets the next block of the bridge as soon as the body hangs over its cell. A column that only
  the view asks for begins after 0.45 seconds, so a button let go late sets nothing on top. A faint or a rest ends the row.
- **One plan for placing and for showing.** The marks of `sim.preview()` ask the same plan as the press, and a press that
  is refused gives the reason once.

## Hands and feet

In Survival the feel of the genre's classic wins wherever a veteran and a newcomer want opposite things; what helps newcomers lives in the
hints and in the first night. The numbers are in `src/sim/tuning.ts` and hold for the page and the room server alike.

| What | Value | Why |
| --- | --- | --- |
| Walk, run, sneak | 4.3, 5.6, 1.3 m/s | |
| A jump out of a run | A push of 2.4 m/s, up to 7.7, which the air wears down | About 7.1 m/s over a row of jumps. A gap of four blocks is sure, one of five is not to be had |
| Swimming at a run | 5.6 m/s | |
| Reach | 4.5 blocks in Survival, 7 in Creative | In Creative we stay further out on purpose: who builds stands back, and a finger or a stick aims better from there |
| Between two blocks | A quarter of a second, unless the block went at once | |
| Digging in the air or with the head under water | A fifth of the pace | |
| Things on the ground | Picked up at 1.4 metres, and they drift over the last half metre only | |
| Ice that is dug | Becomes water if anything lies under it | |
| Snow | A second by hand, and a shovel is needed to keep it. A snow block stays a block: there are no snowballs | |

Stairs turn around corners by themselves, outside and inside, after the stair before or behind them (`stairCorner` in `src/world/shapes.ts`).
Nothing of it is stored: it follows from the neighbours, for the picture, the aiming ray and the feet at once.

## Staying alive

- **Ten hearts and ten pieces of food**, counted in points, two to each. Well fed, hearts come back. With food at zero they fall, but
  only to the last one.
- **What hurts:** blows, arrows, falls, drowning, fire, lava, cactus, a powder keg. Armor softens blows, arrows and blasts, not hunger
  or water.
- **Food** fills by what it is: a cooked piece feeds more than twice as well as a raw one. A golden apple also heals fast for ten seconds.
- **A faint drops the pack** where it happened, and a marker shows the way back. You wake in your bed, or at camp.
- **Light is safety.** Nothing of the night settles where a torch shines.
- **A day has 20 minutes.** Sleep in a bed skips the night once everybody sleeps.
- **Survival and Creative.** In Creative every block and item is one press away, digging is instant, and a double jump flies.
- **No save is a trap.** A maker who comes back inside rock, or in a pocket no tool opens, is set down in
  the nearest free place with a way out, or at home (`src/sim/rescue.ts`). Never in the hall under the camp
  while its lid is whole and nobody has been inside: that way in is earned.
- **You get up inside your room** (`wakeSpot` in `src/sim/movement.ts`). Where the ceiling is too low to stand on the bed,
  a rest and a faint end on the free floor beside it. Only a room that is built full is left through the roof.
- **What the story needs is never swept away** (`src/sim/drops.ts`). Waysparks, Storm Veils and Umbrite lie where they
  fell until somebody comes for them.
  When too much lies
  about, the maker with the most piles gives way first.
- **Thrown away is thrown away** (`src/sim/drops.ts`). What a maker throws neither drifts after them nor jumps back into the
  pack. They get it by stepping onto it, or like anything else once they have walked off. A friend may take it at once.
- **Friends arrive in the open** (`server/arrival.ts`). Whoever comes into a shared world for the first time stands within eight
  steps of the waking spot, on ground from which they can walk back to it, with three free sides, and clear of the others.
  On the seeds 1 to 40 and 905 everybody walks to the middle of the camp in less than three seconds.
- **A closed gate is for newcomers** (`server/room.ts`). Whoever was inside this evening may come back in after a lost line,
  whoever was sent away may not. When the last one has gone home, those who were inside behind the closed gate still have three
  minutes from when they left, so a party that starts once more finds everybody together again. After that the gate is closed to
  them too, and it is at once for whoever had gone before it was closed.

## Creatures

The table is `src/content/creatures.ts`: health, blows, food they follow, what they leave, where and when they settle.

| Creature | What it does | Leaves |
| --- | --- | --- |
| Cow | Grazes in herds, follows wheat | Leather, beef |
| Pig | Noses about in the woods, follows apples | Pork |
| Sheep | Shears take its wool without harm, and it grows back | Wool, mutton |
| Chicken | Lays an egg every five to ten minutes, never hurts itself falling | Feathers, chicken |
| Horse | Tamed with apples, then ridden. Nothing on legs is faster | Leather |
| Wolf | Tamed with bones, then follows, sits and fights at your side | |
| Fish | Swims in lakes and rivers, only to be watched | |
| Zombie | Slow and stubborn. Burns in the morning sun | Feathers, seldom iron or bread |
| Skeleton | Keeps its distance and shoots. Burns in the morning sun | Bones, arrows |
| Spider | Climbs walls and leaps. Peaceful by day | String |
| Emberwisp | A coal spark in a wire-thin shell, in caves. Lobs slow sparks | Gunpowder, coal |
| Hushling | A trailing veil with no face. Drinks torch light first, then comes for you | String, glow crystal |
| The Dimming | A hollow bell of singed felt with one pale mask. The boss at the towers and in the Well, beaten by keeping four braziers alight. Bends low over the flames in the Well | Storm Veil, glow crystals |

A kind never exceeds its own cap, whatever the size of its groups, and the gentle limit is the sum of
all gentle caps, so no kind can crowd out another.

- **A night grows with the days** (`SPAWN` in `src/sim/tuning.ts`). Around one maker the open sky holds at most two of the night's own
  in the first night (see there), seven in the second and nine from the third on. Those under a roof of rock are counted apart, seven at most. A place
  that was cleared stays empty for a while, and whoever is left 40 steps behind is soon gone.
- **One can get away.** On foot they see 16 steps far and give up at 22, or after three and a half seconds without a look. Nothing on foot is as fast as
  somebody who runs, and an arrow flies to where its mark is, not to where it will be. Who strikes stands a bit more than a step away, so that one sees what
  hits them, and strikes through no wall and no closed door.
- **Nobody is forgotten.** One zombie at a time finds its way to whoever stays in one place, from up to 48 steps. Whoever walks on leaves no trail.
- **How hard that is, is measured** (`tools/nights`). Bots of four kinds spend a night in the open, with a stone sword and
  six loaves. Of 24 careless ones without armor 14 see the first morning, before the first night was made milder it was 2, and of 12 in the second night none does. In
  11 worlds all average and careful ones lived through the first night, whatever they wore, and 8 of those who never lift a hand and only run. Behind a ring of earth two blocks above the ground
  outside everybody lived even in the third night, and only the Hushling, which flies, took a heart or two; in a small house with a door nobody was so much
  as touched. Where the land rises beside the ring it has to be a block higher there: they walk up one step, never two. `tests/sim-nights.test.ts` holds it.
- **Raising animals** (`src/sim/creatures/brood.ts`). Two of a kind that were both fed go to each other and bring a young one: half the size, with
  a large head and a high voice, in every look the same rule. It follows its parent, gives nothing, carries nobody, and is grown after one day, sooner when it
  is fed. A pair rests for five minutes. Horses and wolves have to be tame first. What somebody has fed stays for good: at most 20 of a kind in
  one place and 200 in a world.
- **Fetch** (`src/sim/creatures/fetch.ts`). An adult tame wolf can chase a single stick or pickaxe its owner throws.
  A friend at the landing spot gets the first chance to pick it up. The wolf carries the original drop back, preserving wear.
  Sitting, fighting, leaving or losing the wolf releases it. A shared room reopened from disk leaves it at its last position.
- **Fields bear walking and a step down, no jump** (`Sim.trample`). Whoever jumps or falls on a field turns it into plain earth and loses the crop. Creative spares it.

## The four styles

| | Name | Look |
| --- | --- | --- |
| 1 | Pixel | Our own tiles of 16 x 16 texels, one texel grid through the whole world, crisp at native resolution; smooth light with corner shade, fixed shade per face, square sun and moon, flat blocky clouds |
| 2 | Voxel | Micro-voxel relief on every block, soft occlusion, rich props and avatars |
| 3 | Toon | "Enamel", flat pools of colored glass, a thin brass wire along outer edges, cartoon clouds in three flat paints, crowns with layers of leaves and gaps of sky |
| 4 | Real | Physically based materials, bounced light (traced on a desktop with WebGPU), lamps brighter than white where WebGPU runs on a screen that reports a high dynamic range, except in Safari on a Mac |

The switch is a wipe through the world, bound to the F1 to F4 keys, a touch button and the controller
d-pad. The game starts in one style and prepares each other style on demand.

## What a release has to hold

- Same seed, same inputs, same world hash in all four styles.
- Switch in under 300 ms after the first load, with no lost input.
- 60 fps on desktop in every style; 30 fps or better on a phone, with automatic scaling.
- The memory on the graphics card within the budgets of [ARCHITECTURE.md](ARCHITECTURE.md), measured with all four styles warm (`node tools/memory.mjs`).
- Every action reachable by keyboard and mouse, touch, and controller.
- Solo works signed out and offline after loading. Signed-in players get cloud saves.
- No block, creature, icon, sound or screen is taken from another game.

# Architecture

## Decisions

| Topic | Decision |
| --- | --- |
| Renderer | three.js exactly 0.183.2, one copy, `WebGPURenderer` with its WebGL 2 fallback. TSL materials only |
| World data | Our own chunks, light fill and mesher in a worker. Transferable buffers, no `SharedArrayBuffer` |
| Mesh | One style-neutral mesh per 32x32 region (`RegionMesh` in `src/contract.ts`). Styles swap materials, never geometry |
| Light | Sky and RGB block light from one flood fill, owned by the simulation, used by all styles |
| Real style | Desktop WebGPU can trace nearby light from face to face. The fallback carries daylight between cells under roofs. Both use flood fill beyond their local grid. |
| Toon style | "Enamel": flat pools of colored glass, a thin brass wire only along the outer edges of blocks, never between two materials in one plane |
| Ticks | Player 60 Hz, creatures, liquids and growth 20 Hz. Rendering interpolates |
| Saves | Seed plus edits, under 1 MiB, never chunks |
| Other projects | No code is taken over, but for short published formulas. They are named in [CREDITS.md](CREDITS.md) |

## Rules

1. `src/world`, `src/sim` and `src/content` import neither three.js nor the DOM, and never see a `StyleId`.
2. World generation uses integer hashing. No `Math.random`, `Math.sin`, `Math.pow` or `Date` in the simulation.
3. No new render pipeline during play once a style is warm. Vary regions and time of day through uniforms.
4. Fixed light counts per style. Fixed material list per style, 10 at most.
5. All content is original: names, silhouettes, colors, icons, sounds.

## Ownership

| Folder | Holds |
| --- | --- |
| `src/content` | Blocks, items, recipes, creatures as data |
| `src/world` | Generation, chunks, light, mesher, worker, raycast |
| `src/sim` | Physics, player, inventory, crafting, survival, creature behaviour, saves |
| `src/art` | The drawings of 16 x 16 texels (`tiles`), which side shows which (`shown.ts`), what Voxel and Toon make of them (`styles`), icons |
| `src/render/core` | Renderer, regions, quality tiers, style manager, wipe, capture hooks |
| `src/render/styles/*` | One folder per style |
| `src/actors` | Everything alive, held or lying on the ground, in four looks |
| `src/actors/people` | Players, zombies and skeletons: a body of PlayDrop's character level for each look, moved by its avatar kit |
| `src/actors/armor` | Armor, bent around each of those bodies when it is loaded |
| `src/actors/beasts` | Animals: gait and actions (`kit`, `beast.ts`), the box bodies of Pixel (`pixel`), what `tools/beasts` baked for the other looks (`data`), coat and hair (`nodes.ts`) |
| `src/actors/dangers` | Emberwisp, Hushling, Dimming: how they move, when their blows land (`blows.ts`), cloth, fire and smoke (`nodes.ts`) |
| `src/input`, `src/ui` | Keyboard and mouse, touch, controller; HUD and menus |
| `src/audio`, `src/platform` | Synthesized sound and music; PlayDrop SDK, saves, party |
| `src/net`, `server` | Shared worlds: the client's side; the room and its store |
| `src/app` | Start, session, what joins the parts |
| `tools`, `tests` | [Tools](../tools/README.md) and tests |

**First play.** On PlayDrop web, `public/prepare-host.js` lets the SDK find its runtime while the title downloads.
It skips native hosts, standalone games and pages with a preinstalled SDK. The platform adapter joins an in-flight
script and is the only caller of `init()`. An early network failure uses the adapter's normal retry.
The title can accept a press while the renderer downloads. The first screen needs the simulation, controls
and local previews. Three and the avatar layer load through `src/app/graphics.ts` at the same time as cloud preferences.
Both must arrive before the renderer picks an initial style and quality. Pixel travels with the renderer because it also
serves as the fallback. A worker in `src/app/land.ts` can generate the first unedited columns while the GPU
compiles shaders. Only a matching seed with no saved edits can take those meshes. If a different save or party
arrives, the loader disposes the speculative world. Later worlds each start a fresh worker.

**Discovering the graphics.** `src/app/discovery.ts` tracks the local player's actions across saves. In a first
Pixel world, break three blocks for Voxel, place two for Toon, then craft or defeat a creature for Real. In
Creative, placing twelve blocks also earns Real. A player who crafts first keeps credit. Open Looks to
skip the guide. Choosing a style never changes simulation state, the camera or the seed.

The HUD previews use the same camera in all four renderers. The comparison uses the title thumbnails and
respects reduced motion. An offer gets twelve seconds of visible play. A menu, an explicit request for the
survival goal, a style transition or immediate danger pauses that clock. A capable device can prepare Voxel
after the first break. Only a player choice starts a transition or changes the saved look. The host receives
`playable` after the first controllable frame and `style_1`, `style_2` or `style_3` after the chosen look
appears. The preview alone never counts.

**Retrying a script.** WebKit can remember a failed import until navigation. The build records the cold
dependencies of the renderer, styles, avatars and icon painter in meta tags. `src/retry-module.ts`
warms these hashed files in the HTTP cache on WebKit before importing them. A retry bypasses the
cached error for that one file. Loaders share successful dependencies. Keep immutable cache headers on hashed assets.
A host with caching disabled may transfer the files twice. Keep the module URLs identical across retries,
styles and the avatar kit so they all use the same instance of Three.

Run `node tools/rehearse.mjs slow` after `npm run package` to measure a cold start in Chrome at 1.6 Mbit/s and
150 ms latency. It checks the uncompressed transfer through the interactive title against a 1.5 MB budget, presses
Play immediately and checks that a world opens with a running renderer. It prints both times separately.

How `src/world/gen` makes a chunk, in this order. Every step reads the seed and the bare land of the eight chunks around, never a
finished neighbour, so the order in which chunks arrive changes nothing.

1. `climate.ts`: fourteen slow noises give each column a height, a region, how `wild` it is, how cold, and how many trees it bears.
   `shape` makes the big forms, `sculpt` cuts shelves, walls and gullies into them and frays every line.
2. `layout.ts` has the last word on that: the first valley, the trails and the level ground under towers and places. Whoever wants
   to know one far column asks `Layout.column`. Its places are planned once per seed.
3. `terrain.ts`: a cell is solid where `height - y + wild * noise` is above zero. The 3D noise is worked out every four blocks and
   drawn out between. Then soil, `ore.ts`, bedrock, the caves and `shafts.ts`.
4. `mend.ts` takes loose crumbs out of the finished ground.
5. `well.ts`, `towers.ts` and `places.ts` build, `trees.ts` grows, `strewn.ts` lays down stones, bushes
   and fallen trunks, and `cover.ts` grows what is small.

**Nothing lies about by itself.** A single square of another ground in the grass reads as something a player has left there. So a trail is one
strip of trodden earth, three wide, without a gap (`treadTrail`); the stones of the first ring lie at the foot of its pillars; a boulder is of
one stone, with moss only at its foot; and the topmost blocks of a hill are all of one stone with level bands of andesite (`SKIN` and `BAND`
in `ore.ts`): the lumps of other stone and the pockets of earth and gravel begin below them. Scree lies on mountains only.

`relief.ts` answers for the land seen from afar: the same height and skin without any blocks, right on 98 columns of 100 (the others
are mouths of caves). The coarse land of `core/far-tile.ts` stands on it. `node tools/landmap.mjs` draws all of this without a browser.

## Budgets

| | Desktop | Phone |
| --- | --- | --- |
| Output | 1920x1080 at 60 fps | 1280x720 at 30 fps |
| Draws, all passes | under 150 | under 120 |
| Triangles | under 1.1M | under 350k |
| GPU memory | under 300 MB, Real up to 320 MB | under 300 MB, aim for 160 |
| Page memory | under 1 GB | under 1 GB for 15 minutes with sound |

The menu can be ready while graphics are still loading. The first style is prepared alongside the player's saves.
A failed WebGPU startup gets one fresh WebGL 2 canvas with Pixel. The original choice stays in the save.
A failed renderer download gets an automatic retry. On PlayDrop the next retry stays in the same frame so the
world, pending press and SDK session survive. If that fails too, the game protects the local save and sends a
terminal error so the host can relaunch it. The platform adapter owns reloads. Once SDK initialization
has begun, the game never reloads that document. A late script also checks for pending navigation before
calling `init()`. A download still pending after 20 seconds can finish while a save is in flight. A successful
download or a cancelled join cancels the stale retry. Back remains available while joining a party.
Other styles load on demand. A desktop wipes between two live styles. Phones keep a frozen frame for the outgoing style.

Run `node tools/memory.mjs --size 1920x1080 --tour --full-scale` in Chrome. Add `--webgl` to exercise WebGL 2.
The tour warms all four looks on High, visits each, walks and revisits each one. Values below are the
largest settled readings per look on seed 7 in decimal MB. The last column includes transitions.
The game estimates GPU allocations and excludes driver and browser overhead. Other worlds, devices
and settings can give different numbers.

| Canvas and backend | Pixel | Voxel | Toon | Real | Peak during tour |
| --- | ---: | ---: | ---: | ---: | ---: |
| 1280×720 WebGPU | 158.3 | 168.6 | 198.8 | 216.3 | 343.7 |
| 1280×720 WebGL 2 | 144.2 | 150.8 | 190.0 | 215.3 | 357.3 |
| 1920×1080 WebGPU | 204.9 | 199.7 | 245.5 | 305.6 | 448.1 |
| 1920×1080 WebGL 2 | 189.0 | 175.2 | 234.7 | 293.7 | 455.0 |

The default settled budgets are 300 MB for Pixel, Voxel and Toon and 320 MB for Real. A desktop
transition needs both looks for a few frames. Two seconds after Real leaves the screen it trims
the extra sky map, terrain sheets and close-up photo arrays. Desktop builds that support block
compression keep the loaded base maps in CPU memory and release their GPU arrays. This allows
a complete first frame when the player switches back offline.

Real draws sparse construction separately from the land. A distant region keeps only sunlit faces
until a view or a shadow needs its cave walls. `ground/shadow-window.ts` culls blocks outside the
near sun camera using a conservative margin for motion and changes in sun angle. The light tracer
also follows edits made by other players. Mist and distant mountains share scratch space in the next
history buffer. Finish both reads before writing the temporal frame.

**Frame pacing and display.** The renderer measures the interval between frames and samples the time
until the graphics queue drains. In addition to the normal ten-point drop in render scale, three
consecutive windows of 45 frames that run slightly late with a full queue cost five points. This smaller
adjustment requires a graphics clock and keeps the current quality tier. A fresh scene clears that history.

Real reconstructs reduced frames in the final canvas pass. It adds a cubic correction along each axis
and bounds the result by the four adjacent texels before converting to display values. This keeps detail
in bright reflections without introducing a dark outline. It uses the existing colour target, so there is
no additional full-size buffer. Keep both placeholder textures on linear filtering when warming this pass.
The WebGPU compiler chooses the sampling instruction before the first game frame arrives.

**Warming a style.** `core/warmup.ts` shares spare frame time across shader jobs. A long link can interrupt
frame callbacks for a quarter second or more. Release at most one job per retry while a visible canvas has
stopped reporting frames. `core/webgl-links.ts` defers the blocking link check on WebGL 2 drivers without
parallel shader compilation. Real starts the photo decoder and shader jobs together. Wait for both to
settle before disposing their shared targets, including when either job fails.

A WebGL 2 driver may finish a program only on the first draw. `StyleManager.rehearse` includes
water, fire and post-processing in its list of materials. It reveals one at a time and waits for a
fence between draws. Two complete draws follow to cover combinations the individual steps miss.
WebGPU can compile the pipelines in advance and rehearse several materials together.

`core/rows.ts` handles pixel reads. WebGL 2 starts at the bottom. WebGPU rounds the row stride up
to a multiple of 256 bytes and can omit the padding after the last row. Capture the dimensions before
issuing the read because dynamic resolution can resize the target before the pixels arrive.

A phone sees 64 blocks (medium) or 65 (high): Real in the spruce woods of Highcold, creatures included, needs all 350k
triangles for that. A style that warms behind another one works at an eighth of its size, shadow maps included.
The phone's sun map covers 24 m, in Real 14 m (`src/render/styles/real/shadows.ts`), because the near land is drawn once more for it.

**The tier in "auto"** falls when even the smallest picture is too slow, and it can rise again (`TierKeeper` in
`core/quality.ts`): after half a minute of spare time at full size, one step, never above the tier it began with. A step
that does not last is taken back at once, and the next try waits three times as long.

**Values shared by the two shader stages.** three r183 keeps a value that the vertex stage has used in one place for the
whole shader. The pixel shader then writes it into the first branch that asks for it, and after that branch it is zero.
So nothing that moves a vertex may share a value with the pixels: work it out again from the packed words, as the reach of
the hair does in `core/decode.ts`. `tests/render/shader-shared-values.test.ts` reads the finished shaders of the land for that.
**The same holds for branches of one stage.** A value that is first asked for inside one side of an `If` or a `select` is
written down there only, and the other side reads zero. Give it a name before the branch: `.toVar()`.

**A choice between two vectors.** `select(a.lessThan(b), x, y)` with vectors asks three r183 one question for all parts: it wraps
the answer in `all()`. Mix by `step` instead (`mix(x, y, step(b, a))`), or choose part by part. Real's light tracer once stood still
that way (`tests/render/real-tracer.test.ts`).
**A part of a target.** `renderTarget.scissorTest` is not read, only the canvas has one. To draw a tile, set
`renderTarget.viewport`, as the maps of the clouds do (`styles/real/clouds.ts`).
**WebKit shader memory.** WebKit 26.5 limits WebGPU mutable function locals to 8192 bytes.
Three generates more than that for some Real terrain and character fragments. `core/wgsl-locals.ts`
keeps typed temporary values with a single assignment in a `let` at that same point in the program.
It leaves writes, escaping values and other stages alone. After an engine update, run
`node tools/rehearse.mjs --webkit looks` against a fresh package. Check the four switches on both backends.

**Whole numbers on WebGL 2.** `min`, `max` and sums of `uint` with plain numbers do not compile there, and the pass stays
black. Count in floats and turn the end into a `uint` (`tests/render/real-passes.test.ts`).

The same is true for `max` of two `int`: choose with `select` there (`styles/real/ground/made.ts`).
**Materials of Real's scene.** `MeshBasicNodeMaterial` draws nothing there. A thing without light takes a plain `NodeMaterial`
with `lights = false` and a `fragmentNode` (`ground/fires.ts`).

**Things that join a warm style.** `StyleRenderer.join` builds what a late layer needs, and the layer stays hidden until it
is there, because three draws a pipeline that is asked for but not finished. A body is then drawn unseen, one material a frame.

**"Ready" waits for the graphics card.** WebGL leaves the last step of a shader to its first draw, 50 to 250 ms each where
no cache knows it yet. A style that warms behind a picture is therefore drawn unseen one material at a time (`inPieces` in
`warmup.ts`), each piece is waited for (`RenderContext.finished`), and only then may somebody switch to it.

**Buffers that change** say so with `needsUpdate`, with a range where only a part is new. Never mark one with
`DynamicDrawUsage`: three r183 then sends the whole buffer again in every pass of every frame, whether it changed or not.
Real sent 5 MB a frame that way (`tests/render/uploads.test.ts`).

**People.** Four bodies (two players, zombie, skeleton) exist at PlayDrop's character levels 1, 3, 4 and 5, one level for each look,
in `src/actors/people/bodies`. A file holds the body at rest, a coarse one for far away, and its pictures; `tools/people/bodies` cooks them. The rules say where somebody is and what they do. `Mover` turns that into
a pose of 20 joints with PlayDrop's avatar kit, `writeSkin` writes the pose into the texture that all actors share, and `Troupe`
draws all copies of a body at once. The kit and the bodies are fetched after the first picture. Until the body of a new look has
come, `Wardrobe.best` lends the one of the look before, and only then are the old ones let go. `suitMesh` bends the armor around
a body while it is loaded, a few milliseconds at a time; which pieces somebody wears is one number beside the pose.
A change of look never changes who somebody is: `PEOPLE` in `cast.ts` names skin, hair and clothes of each body once for all four
levels, and `tests/people-same.test.ts` measures the pictures of the files against it. It also looks for blood: the game is for
everyone, so the dead have neither blood nor wounds in any look.

**Equipped avatars.** On PlayDrop the authenticated profile may supply one of the 18 built-in skins listed in
`src/content/avatars.ts`. The room reads it from the authenticated client and sends a short id once with the crew.
A player without a supported selection gets Josh or Nat consistently across rooms. The host preloads the
equipped model while terrain loads and refreshes the selection on profile changes.
Each guest asks the host's Avatar Kit for a visible skin at the current level. In `src/actors/people/profile`,
`fitProfile` poses the rig at rest, scales it to the same height, packs the materials, and builds an index for distant
players. Then the usual grip, armor and movement code runs. Only the two local builders and the vendored motion
subset ship with the game for players. Profile models stay in memory while visible and for a short time afterward.
When the host or model is unavailable, the local builders can still play. Custom upload references stay private.

Only the look on screen is posed, and the second one while a wipe runs: all four together had filled the texture of the poses with
some 24 people. Oneself comes first in it, then whoever is nearest, so in a crowd it is the farthest who are missing.

**A file that does not come** (`src/actors/again.ts`) is asked for again after 2, 5 and 15 seconds, and at every change of look. Until
then animals and people wear the simple bodies of Pixel, which need no file, or the body of another level that is there.

**Character and animal textures.** `src/actors/pictures.ts` gives distant characters maps at a quarter
of the original width. It restores the full set up close, one character at a time, and returns to the
small copies after 300 frames away. Fixed pixel art keeps its original size. On desktop WebGPU,
a worker can compress 2048 px WebP colour maps and 1024 px surface maps into BC7 or ASTC blocks.
It filters in linear light and preserves the mask. A pair takes about 7 MB on the GPU. The worker's
compressed mip levels stay in CPU memory for return visits until the character is released.

When compression is available but the worker fails, the game uses half-width bitmaps within the
same budget. If the first decode exceeds 2.5 seconds, a nearby character gets one more chance
after four seconds. That attempt has a five-second limit. Other characters waiting for their first
upgrade go first. WebGL 2 and mobile use ordinary bitmaps.

**The aimed block** wears one thin line along its edges in every look (`src/render/core/overlay.ts`). The cracks of digging are one
drawing for all looks (`src/render/core/cracks.ts`); each look only decides how a crack is painted.

**Nothing hides the view right before the eye.** Flakes and leaves fade there, and a body dissolves grain by grain between
`EYE_FULL` and `EYE_FROM` blocks (`src/actors/draw/nodes.ts`), which is closer than any attacker comes: whoever strikes leaves
an arm's length between the bodies (`ARM` in `src/sim/creatures/brain.ts`) and is pushed back to it, so that everybody sees in
full what hits them. Only one's own hands stand closer. A blow tips the view for a third of a second (`tipAt` in
`src/app/camera.ts`) and draws a thin red rim; the middle of the picture stays clear.

**Animals are baked.** `tools/beasts/bake.mjs` sculpts, paints and thins them and writes one packed file for each look into
`src/actors/beasts/data`. The game fetches the file of the look on screen, after the first picture; until it is there no animal is
drawn. Weak devices never unpack the finest level and load the small pictures of the coats. Pixel needs no file: its animals are
boxes of 16 texels a metre, painted at the start.

**Hair stands in shells and cards.** Near the eye Real draws the coat again as nine thin shells for wool and wolves and four for hide,
fewer at the middle level, none far off, where the picture of the coat is enough; manes and tails are strips of hair. The dangers' fire and smoke are marched through a small box of noise, in as few steps as
the quality level allows.

**Panes, rails and screens.** Parts that meet inside one block have no edge and no hidden face there: the mesher leaves them
out (`src/world/mesher.ts`), so no style has to guess. `screenPost(v)` in `core/surface-table.ts` tells where a screen shows
its post, on its narrow ends, and all four styles paint palewillow there.

**Signs of building.** Once a frame the app hands `sim.preview()` to `core.plan(...)`. A finger cannot hover, so on glass one
faint thin line runs around the place of the next block (`core/plan-marks.ts`); with a mouse or a controller the line of the
aimed block is enough and nothing else floats in the view. Every cue goes to `core.sign(cue)`; a press that was refused shows
the place in coral for a third of a second on every device, and the line shakes its head once.

**Pictures of items** go through one queue (`src/art/icons-queue.ts`) that sends visible requests first.
The title loads the queue and icon keys. The painter runs in a worker. If the browser blocks workers,
the queue loads the same painter on demand and yields between pictures. A failed module request gets
one automatic retry after half a second. A failed picture leaves the previous style visible when possible
and can be requested again on the next draw. Tools that need synchronous drawing use `IconStudio`
from `src/art/icons-studio.ts`.
They are made from the same drawings as the land (`src/art/icons/forms.ts` says whether a thing is a block of boxes or a flat card), so
a new drawing changes land, icon, drop and hand at once. Pixel shows the texels, Voxel sets a cube for each, Real lights them.

**Toon draws every thing once more, as shapes.** Sixteen texels made round still look like sixteen texels beside its painted leaves.
So `src/art/styles/toon-things.ts` (what one carries) and `toon-built.ts` (plants, walls, furniture) hold a list of parts for each
key: an outline on the grid of sixteen, three flat tones, one light edge, one dark line. The icon, the picture in the land and the mesh
in the hand and on the ground (`src/actors/mesh/painted.ts`) are all cut from that one list; a lump is given a `round` and gets
sloping sides, and the bow has a slimmer `held` outline, whose string lies where the fingers take it. Blocks in the bar wear Toon's enamel, poured on the processor from the same numbers as in the land
(`src/art/icons/pour.ts`). A new item needs its parts there as well: `tests/art-toon-things.test.ts` names every key that has none, and
compares its outline with the drawing of the other looks, so that nobody has to learn a thing anew.

## Contract notes

Additions to `src/contract.ts` and facts that several folders rely on:

- `MeshBucket.surfaceIndex` (optional): in an index sorted by depth below the open air, the first index of buried faces. The
  terrain store draws those only near the camera.
- The material-change mask in `w2` marks an edge where the neighbour in the same plane is another block. Plants, ladders and
  liquids are emitted once and drawn double-sided. The top water cell of the sea is y = 39.
- `FrameView.grapple` (optional): where the local maker's line is hooked. `src/render/core/cord.ts` draws it.
- Variant bits per shape are defined in `src/world/variants.ts` and are part of the save format. Bit 5 is a lamp that was put
  out or a furnace that is cold: `awake()` in `src/render/core/surface-table.ts` turns its light off in every style.
- One row of numbers names every slot (`SLOT` in `src/contract.ts`): 0 to 35 bar and pack, 36 to 39 armor, 40 the off hand, 41 to 49 the
  crafting grid, 50 what it makes, 64 and up the open box. The pack's own grid of two by two is 41, 42, 44 and 45.
- What a player has picked up with the pointer stays in its slot until it is put down: the page only draws it at the pointer,
  and then sends one `moveStack`. So nothing is ever between two slots, and a lost line loses nothing.
- `craft` makes what lies in the grid, after the sim has asked `matchGrid` itself. `take` is for Creative, and Survival ignores it.
- Health, food, harm and armor are counted in points, two to a heart, a piece of food or a plate.
- `src/app/session.ts` runs the simulation and knows no style. `tests/parity.test.ts` proves it in Node, `tools/parity.mjs`
  with real renderers in Chrome.
- Only the style on screen keeps its large textures. `StyleManager` calls `sleep()` and `resize(1, 1)` on the others, and a
  resized texture does not exist until something is written to it. So a style that skips a pass must still clear that pass's
  texture after waking, or the first frame reads a texture that is gone.
- The Hush must hide about the same distance in every style. The simulation is shared, so no look may hide more of the game.
- The app saves through `CloudSaves` in `src/platform/cloud`: one document for each player, in the PlayDrop cloud and as a copy
  on the device, joined region by region when two devices have changed it. `src/platform/save.ts` is an older store from
  before version 1.0.0. Only `src/app/import-local.ts` still reads it, to bring worlds from that time into the save.
- In a shared world, the sword or axe starts moving on the player's input. The contact tick is the same as in
  solo play. When the swing starts on a target, `bladeTime` in `src/net/guest-sim.ts` slows the blade through
  contact until the room answers or 150 ms have passed. The arm finishes on its usual tick. Only the room
  can award damage or a hit marker. Mining tracks which blows each player has made, so skipping or replaying
  a tick in a room cannot drop or double a sound. The particle limit applies separately to each block.
- Zombies raise their arms for 300 ms. The room tracks the intended player for the duration of the swing
  and checks reach, direction, barriers and defense at contact. The victim sees the swing on the room clock.
  When snapshots arrive in bursts, `Blow.approach` catches up along the recorded path. Everyone else sees
  both actors on the same delayed clock. See `tests/net-zombie-contact.test.ts` for the timing and gap checks.
- Ordinary joins use a world code. A guest arriving on a PlayDrop reservation has empty options and may
  lack the party launch hint. In that case `server/party.ts` asks the **host** for that player's current
  party and checks both their membership and the launch's destination against this room. In an existing
  world the leader must also be its owner or already known here. Closed worlds
  and bans still apply. The local SDK in `server/testing/social.mjs` supplies this view only in tests and
  the loopback server. The hosted bundle imports `@playdrop/server` directly.
- A shared world stays on its land too. `server/room.ts` opens a stored world only when its `gen` is `GENERATOR_VERSION` and its
  storage has the present layout. Otherwise it lets go of the world without writing and refuses with `old_land`, or with
  `version_mismatch` when its land is newer than the server's. Such a world does not count among the places its owner has.
- A block that a player saw standing is still there after they have gone, however they go, as far as the line could carry it. So a
  tick that changes the land is sent at once while there is a message left for it. `Together.sendRest()` sends what still waits
  before the room is left, also when PlayDrop's SDK leaves it, and when the page is hidden or taken away (`Platform.onAway`). And
  the room plays what has arrived before it lets go of a maker (`playOut` in `server/room.ts`): never more ticks than time has
  gone by, and none of somebody who is sent away.
- A line may stand still for ten seconds (`LONGEST_HOLE` in `src/net/limits.ts`) and takes nothing away. The page plays on and
  keeps what it cannot send, the room keeps what then comes at once, and `Seat.take()` makes up for it at twice the pace at most
  and never beyond what the clock has given. After ten seconds of play without a word from the room the page takes the line for a
  dead one (`Together.hangUp()`). From there on it is a line that broke: the maker stands still, and the room holds the place.

## Rules for the looks

- **Same thing, same mark.** A plant, block or creature keeps its color family and its motif in every style, so that a player
  who switches knows it again at once. Hues come from the drawings in `src/art/tiles`; lamplight and crystals from `src/art/bible.ts`.
- **Fair in every style.** No style may show more or less than another. The targets for brightness stand under **Pictures** below,
  and the caves lie between 28 and 60; at each view the four styles lie within 30% of each other.
- **The Hush threatens through color, fog and sound, never through a black screen.** Terrain steps within 12 m stay visible
  without a lamp, and lamps are the only warm thing in a Hush night.
- **A lamp that is out gives no light**, in no style. Lighting one is the heart of the story.
- **Under ground there is rock, never sky.** The air in a cave is a dark rock color, not black and not pale. What one style
  shows in the caves, all four show.
- **Far things fade into the sky behind them, clouds included.**
- **Natural tones.** Green grass on brown dirt, grey stone, tan sand, brown bark, blue water. Every drawing is our own work: none is
  copied, traced or redrawn from another game.
- **Calm areas first.** Large tone patches come before relief, and relief fades with distance.

## Shared air

How far one sees is one rule for all styles. It lives in `src/render/core/hush.ts`; a style decides how the air is drawn (steps, bands, drift, film), never how much it hides. No style may bring back a reach of its own.

**The Hush, in metres.** Contrast a surface keeps under a full Hush: all of it up to 9 m, 1/2 at 30 m, 1/10 at 70 m, nothing at 90 m. A thinner Hush stretches the way behind the first 9 m by `1 / hush`. Phone and desktop are the same. If the loaded land ends earlier (`nodes.viewDistance`, the live value, shorter while land is missing), the last fifth before that end closes on top (see **Far land**). Lamplight cuts through: at full block light the way counts a quarter, so a lit camp at 45 m looks as clear as a dark one at 18 m.

| Name | What it gives |
| --- | --- |
| `airShare(nodes, metres, own, lamp, ground)` | Share of air over a surface, 0..1. `own` is the haze your style has in clear weather, 0..1; the rule takes `HAZE_MOST` of it at the most. `ground` is `overGround(nodes, world)`. Use this in every fog function. |
| `landEnd(nodes, ground)`, `overGround`, `hazeMost`, `skyShows` | How far the loaded land has ended at a place, 0..1; distance as a map shows it; the most that haze may take before that end; how much of the finished sky may show in the air. Real, which lays air over a finished picture, puts its own `max(..., 1 - hazeMost())` and `landEnd` together in `Air.between`. |
| `waterKeep(metres)`, `bedKeep(depth, way)` | Contrast that is left under water, and of a bed seen from above. See **Water**. |
| `lampPeak(blockLight)` | What `lamp` wants: `lampPeak(v.blockLight)` on terrain, `lampPeak(light.yzw)` on objects. |
| `hushSky(nodes, dir, up?)` | Colour of the Hush in a direction, moon smear included, linear, as it should look on screen. The sky and the fog must both use it, or towers past 90 m come back as ghosts. Cut `up` into steps if your sky has steps. |
| `hushCover(nodes)`, `clearSky(nodes)` | Mix sky colours toward `hushSky` by the first. Multiply stars, clouds, curtains, discs and glows by the second. Both are done at hush 0.68, so a glowing plant beside the camera brings no star back. |
| `caveAir(nodes)`, `skyBehind(sky)` | Colour of far rock inside the ground, and where to use it: `mix(caveAir(n), skyColour, skyBehind(surfaceSkyLight))`. It reads `cameraOpen` (core/surroundings.ts: 0 deep in a cave, 1 under open sky). Never let a cave end in sky, white or black. |
| `hushKeep`, `lampGain`, `HUSH_TRACE` | For air laid over a finished picture (Real): `lampGain` brightens lamplit things in the material, the pass then lays `max(hushKeep(n, metres), HUSH_TRACE)` over everything. |
| `hushKeepAt`, `airShareAt`, `landEndAt`, `hushCoverAt`, `waterKeepAt`, `bedKeepAt` | The same formulas on plain numbers, for tests and code on the CPU. |

Colours are `HUSH_LOW`, `HUSH_HIGH`, `HUSH_MOON`, `CAVE_AIR`, `CAVE_HUSH` in the same file. A style with a film curve or exposure has to undo it first: Voxel does so in `beforeFilm` (voxel/sky.ts), Real scales with `HUSH_POWER` and `CAVE_POWER` (real/air.ts).

**Where each style uses it.** Pixel `throughAir` and `skyTone`, Voxel `fog` and `skyGradient`, Toon `ToonLight.fog` and `ToonLight.hushGlaze`, Real `Air.between`, `Air.gloom` and `Air.behind`. All fog functions take the surface's sky light and lamp light. Pixel's is `throughAir` in `styles/pixel/light.ts`. In Real, `restLight` (real/light.ts) stands in for light that rock hands on to rock wherever light is not traced: far walls, phones, WebGL 2.

**Far land.** Before the land ends, clear air takes less than half of any surface (`HAZE_MOST`), and it is one even tone: sky pictures and clouds may show in the air only by `skyShows(nodes, air, ground)`, or a tower would look like glass, and where the Hush has swallowed a thing its outline would stay. The end itself runs from 0.8 to 0.95 of the view distance *over the ground*, so a giant tree goes from root to crown at once. Terrain comes and goes at the view distance less 4 m, when nothing of it shows any more. Inside the ground the style's own haze counts in full.

**The land behind the land** (`core/far-land.ts`). Where the loaded land ends, a coarse one goes on, cut from the rules of the world (`src/world/gen/relief.ts`, `treesIn`) and not from its blocks: to 160 blocks on phones, 184 on a desktop in low, 224 otherwise. One draw, two flat tones a tile, and a tile gives way as soon as its real blocks stand. A style only says how its air lies over it. A change of what grows on the land has to be told to `core/far-tile.ts` as well, or trees jump when one comes near. **Far crowns in Toon** are cushions made of the corners that are there anyway, so they cost no triangle: the mesher tells every corner of a leaf block how it lies on its crown (`crownCode` in `src/world/quads.ts`, by the place alone, so that all faces there move together), the far tiles do the same in the unused byte of their tone (`crownCorner`), and only Toon's materials read either.

**One sky** (`core/sky-rule.ts`). How much cloud there is, where the four banks stand and how everything drifts is one rule: a great bank beside the mountain of the first view (`World.peak`), three smaller ones at fixed turns from it (`BANK_TURNS`), and an open window over the mountain (`skyWindow`). All four styles place their banks by `bankPlace` and `bankHeight`, and each paints them its own way. So a switch keeps the same bank behind the same hill. `tests/render/one-sky.test.ts` reads that from the finished shaders. At dusk the vault turns to rose and lilac in every style, and the gold stays low.

**Smoke** over the camps of the land (`moments/smoke.ts`) is one draw, seen from 80 blocks. `smokeOf` in `src/world/gen/places.ts` says where; a campfire that was put out or carried off smokes no more. Every look cuts its puffs from its own stuff (squares of whole texels, small cubes, a painted puff, a cloud), all in one warm grey (`ASH`); they leave the fire at uneven times and wear away each at its own height, so that a column thins out and never becomes a string of balls.

**Water.** One total for all styles, whatever a style lays between eye and thing. A diver sees 2 m in full, half at 9 m, a tenth at 22 m, nothing at 30 m. From above the bed keeps half under 1.6 blocks of water, a tenth under 5.4, nothing under 8; who looks along the water counts 0.6 of the way instead, if that is more. Colour, silt, foam, mirror and glints are the style's own. Voxel and Real measure the water behind the surface. Pixel and Toon draw water together with the land and read the depth from `WaterMap` (`src/render/core/water-map.ts`), which walks the columns around the player again and again, so it needs no word about edits; `waterBelow` gives depth, distance to the bank, and `BED_UNKNOWN` under a roof.

**Lamps far away.** A halo, card or glow of a lamp fades with `hushKeep(nodes, metres, 1)` and `landEnd`, like the lamp itself, and does not grow with distance. No style may draw a sign of its own for a far Waylamp.

**Real lighting and display.** `src/render/styles/real/sky.ts` measures sunlight, skylight and moonlight in
the same units. One unit represents about 730 lux. An open surface at noon receives 135 to 160 units.
`natural.ts` supplies each block's reflectance. `clouds.ts` updates the sky one tile at a time and blends
between completed maps. Two shadow maps cover nearby blocks. Desktop WebGPU also updates a ninth
of a terrain shadow map each frame. A screen-space pass fills small gaps in the sun shadows.

`post.ts` meters the picture, adjusts exposure and white balance and applies the film curve. Judge changes
on the grey, white, black, chrome and skin samples in `tools/light-sheet.html`. Try each of
`?hour=noon|autumn|overcast|dusk|blue|night|cave`. Use `node tools/light-room.mjs --cards` to read
the upright cards on both backends. At noon, the 18% grey card (`grey18up`) should read 115–135
and the 80% white card (`white80up`) 220–240 in SDR. Both should stay neutral. The horizontal row
faces the sky and receives more light. The sealed cave gets a torch and the world's actual block light.

The film estimates local firelight from two changes in the surrounding light, red over green
and green over blue. Checking both in stops prevents red surfaces from cancelling their own
reflected tint. `node tools/light-room.mjs` swaps coloured walls around two neutral pillars in
the game to check the effect, then covers the opening with slabs.

Real keeps high dynamic range through lighting. Extended output additionally requires a capable display,
WebGPU and a canvas that accepts `rgba16float` with extended tone mapping. `core/device.ts` validates the
actual configuration. Check the SDR path too, including when the display range changes mid-session.
A simulated range change verifies shader output and cannot establish the luminance of a physical screen.

**Underwater light.** `caustics.ts` uses the surface waves and wading ripples to estimate where
sunlight concentrates on the bed. Both views across the waterline use the same response to depth,
cloud cover and darkness. A submerged camera can still see a sunlit bed beyond a jetty even when
the water overhead is in shadow. Check a crossing in both directions, plus a covered pool at noon.

**What the eye reflects.** `around.ts` samples the scene in 1,024 directions, updates a bounded number
per frame and stores three roughness levels in the sky texture. Metal uses that directional distribution
together with the local light level. Test sky and ground, a lamp in a cave, and a doorway opening onto
sunlight. Keep the shared irradiance accumulator initialized on the non-metal path as well.

**Daylight in rooms.** When Real starts on WebGL 2, a mobile profile or low detail, `room-light.ts`
propagates skylight and sunlight on the CPU. The normal grid spans 48 × 28 × 48 cells. Low detail and
mobile use 40 × 24 × 40. Each sweep follows a fixed direction. Light that strikes a wall returns in
the wall's colour on the next round. The grid follows the player in small steps and reuses cells that
stay in range. Lamps still come from the world's flood fill. Test with `node tools/light-room.mjs --webgl2`.
Covering the skylight with slabs should bring the two columns and the floor close to their readings
under a solid roof. Swapping the wall colours should reverse the tint on the columns.

When desktop WebGPU drops to Low during play, the small room grid takes over the texture slot used by
the traced volume. The two never need separate samplers. A light attached to the hand fills in for the
carried torch as tracing stops. On the way back the room grid stays visible until the traced volume is
ready. Run `node tools/light-room.mjs` to test the handoff. It also measures the light after taking
the torch away and bringing it back at Low.

**Bounced light on desktop WebGPU** at medium and high detail lives in a grid of 64 × 32 × 64 cells that follows the camera. `occupancy.ts` holds the blocks, `faces.ts` lists every face
between a block and open air and decides whose turn it is, `tracer.ts` walks the rays, `relight.ts` finds the light, `bounce.ts` hands it to pixels.
A face remembers what each of its 64 rays ended on, retraces 16 of them when its turn comes, and then adds up what all of those ends send back now. So:

- A change of light alone (lamp, sun, hour) needs no new ray and arrives one wall further with every turn. A change of blocks is known to all rays after four turns.
- Nothing is averaged over time. In a still scene each number is exactly the same in every frame, and a flicker is a bug.
- Neighbours in a wall share the 256 directions among them, four sets in a pattern of two by two. The picture weighs three by three faces, which sees all four sets equally.
- A face keeps what it sends back twice, for itself and as the mean with the faces around it. Rays from far away read the mean, or a small pool of lava would leave blotches on the ceiling.
- All lamps that are followed, sixteen at most and none farther than `LAMP_SIGHT`, are asked in every look, so one that goes out is gone at once. They fade in and out by distance and rank (`strength`), and `unlit` hands what is missing of a crowd back to the flood fill. A face asks every lamp from the same four places: with places by number the shadow of one would change when another leaves the list.
- The grid moves only once the eye has gone a few cells (`SLACK` in faces.ts). What a pixel gets of it fades by the distance from the eye, never by that from the border, which would jump.
- Pixels ask at the place that `spot` gives them. The filter mixes eight cells, and `held` walks through them from the own one: from those that hold light but cannot be reached (past the edge where two blocks touch, a roof of slabs, the leaf of a door) the place keeps away. Read the picture anywhere else and daylight gets into sealed rooms. Hold it back from any other cell and a hard line runs over the wall.
  What is no face of a block (bodies, things, pebbles) says so with `userData.loose` and is asked `amid` the cells, or its round side would jump from one to the next. Dust asks its own cell only (`mote`).
- Rays pass through ice and glass, but both have faces where they meet open air (`clear` in occupancy.ts), or a frozen lake would stay black beside a torch on medium settings.
- On high settings pixels trace two beams for all lamps: the strongest, and one for the rest, along their mean direction and only as strong as that mean is long. Without its length lamps on opposite sides of a floor light it as if one hung over the middle. The second fades in where it begins to count (`second`), or its border would show as a line. Land too far away to follow its lamps takes `farLamps`, a guess that knows how far a lamp is but not how high it hangs.
- A leap in time (`daylight` in bounce.ts) starts the light anew like a journey does, and the flood fill bridges the moment. The hours as they pass never do that.
- What rays find in the sky (`Sky.glow`) has to add up to what `openSky` gives the land beyond the grid, at every hour and in the Hush. Change one and `real-bounce-hours.test.ts` asks for the other.
- Light is only what sky, sun, lamps and glowing blocks send. There is no fill for looks: a sealed room is black but for `restLight`. Do not add any here; ask the exposure.
- A ray that leaves the grid takes a guess from the sky over the place it ends on, and one that runs out below ground brings nothing.
- The work of a frame is fixed (`EFFORT` in bounce.ts), whatever happens in the world. All of it takes 18 MB on the card.

`tests/render/light-rig.ts` runs these shaders in Node, in rooms made of boxes or in the generated land. Try a change there first: it shows light in numbers.
`light-truth.ts` beside it follows the same light path by path with random numbers, and `real-bounce-truth.test.ts` holds one against the other. A change that moves them apart is wrong, however good it looks.
`real-limits.test.ts` counts what the largest pixel shaders need of a graphics card, with this light in them.

**The Hush arriving.** While it climbs it must stand dark before the last light. Styles with exposure have to wait with it: Real's exposure never stops down while the Hush climbs and its light meter does not read the Hush, it draws the curtain at `HUSH_CURTAIN` of its brightness, and keeps some `afterglow` in the dome after sunset, because between sunset and moonrise nothing shines directly.

**Sun and moon.** The simulation hands over from one to the other in a single tick, and the light's direction with it. Pictures never show that: `sunSide` in the frame uniforms falls to 0 before the handover and rises on the other side of it (`src/render/core/evening.ts`). Whatever turns with `sunDir`, a shadow, a glint, a disc, is multiplied by `keyLight`, `sunlit` or `moonlit`; whatever belongs to the place of the sunset uses `sunAt`, the true sun, which never jumps. `node tools/views/evening.mjs --strict` finds the place that forgot.

**Lamps that are out.** Bit 5 of the variant (`V_DIMMED`). World light and `surfaceLookup().glow` know it already. Whoever finds lamps by block id has to check it: Real's `Occupancy` and Toon's `scan.ts` do. The glass of a lamp without a flame is the same in all styles, for the unlit Waylamp and for a post lamp the Hush has put out: `deadGlass(v, texels)` in `src/render/core/lamps.ts` tells where it is, and which of the four tones of `DEAD_GLASS` (bible.ts, dull teal with one pale ring) belongs there. A style must also take the shine out of its own picture of the lamp there. The body stays that of a lamp: a dark Waylamp is no green lump in any style.

**Beside a burning lamp** nothing burns out. Voxel bends the light of a lamp above `LAMP_NEAR.from`, so that it never passes `LAMP_NEAR.most`; farther off, where night is judged, it is untouched. The glass of a lamp is not lit once more by its own light.

**Lamps in caves.** One torch shows all of a room of nine by nine blocks, walls and ceiling. In a cave it is an island: bright for about six blocks, a glimmer at twelve, and what lies between two of them stays dark, but never so dark that the way is lost. Each style blends to a steeper curve with `cameraOpen`. A cave also looks the same at every hour: nothing that follows `daylight` or the hour may reach lamplight without `cameraOpen`.

**Light of glowsprings** is mint on everything, `SPRING_LIGHT` in bible.ts. The world stores it as green block light; `springLit(light)` gives the light with the right hue, `springShare(light)` how much of it comes from a spring.

**Shared colours in `src/art/bible.ts`:** `LAMP_LIGHT` (light of every made lamp), `CRYSTAL_GLOW` (colour and strength of glow crystal, umbrite and the other shining ores), `DEAD_GLASS`, `SPRING_LIGHT`. `surfaceFor(block)` gives the tones of a block, read from its drawing.

**Steps.** `tools/ticks/run.mjs` plays small scenes in Node and names the longest single step of the simulation and who spent it, in the page's world or with `--room` in the room's. A search that can grow (a zombie's way around a house, a maker's way out of rock) takes turns or remembers what it has seen. No test counts the cells since 2.0; the tool does.

**Drawings** (`src/art/tiles`). Each is 16 x 16 texels, so a texel is 1/16 m everywhere: rows of letters with a legend for made things and plants, a small generator with a fixed seed for ground and rock. Besides colour a drawing says where it has holes, where it shines, where it is living green (takes the tint of the land) and how high each texel stands; Voxel builds from the height, Toon rounds the shapes, Real may use what it likes. Rules, held by `tests/art-tiles.test.ts`: natural ground keeps to a handful of close tones, has no light or dark patch that would come back on every block, and meets itself at its edges; `settled` brings anything shaded by a formula down to a few inks. `shownOn(block, variant, face)` in `src/art/shown.ts` is the one place that says which drawing a side shows, how it is turned, and whether it may turn from block to block (`loose`), which is what keeps a field of grass from showing its tile. `pack.ts` lays all of it into two array textures of 231 layers (the limit of every card is 256) and one small table for the shader.

**Ores** are grains in the stone around them: the drawing of the stone goes on between the grains, so a vein never shows square borders. Coal, iron, copper, gold, diamond and umbrite differ in the shape of the grain as well as in colour, in every look.

**Pixel** (`styles/pixel`). Native resolution, no low picture, no dither, no palette. `tiles.ts` reads the nearest texel and smooths only the seam between two texels over one pixel of the screen, so an edge is crisp and does not crawl; far away the mipmaps take over. `light.ts` holds the light: sky light follows the hour, torch light is warm and stays warm, a face has a fixed shade (`SHADE`: top 1, north and south 0.82, east and west 0.66, bottom 0.52) and the four corners of a face carry the smooth light and the corner shade of the mesher. `sky.ts` draws gradient, sunset band, square sun, square moon, stars; `clouds.ts` one flat layer of white blocks. Flames are drawn frames on crossed cards (`moments/flames.ts`).

**Pictures.** `tools/views/shoot.mjs --noon | --dusk | --hush | --lamps`, each with `--phone` or `--webgl` if wanted; unknown options are refused. A picture with a frozen `clock` also keeps its `time`, however long the page took to start. Two views bring their own hour: `waylamp_lit` (a lit Waylamp on a clear night) and `camp_lit` (three lanterns and a dimmed one, about 45 m away in a full Hush). `tools/shot.mjs --put "lantern@x,y,z;lantern:32@x,y,z"` sets blocks before a picture. `tools/views/measure.mjs <folder>` prints median, 5th and 95th percentile luma and the spread between the styles, and names what misses a target. Targets for the median: noon 110 to 165, snow at noon up to 180 (nobody should darken snow to please a number), a clear night with a lit Waylamp in the picture 45 to 58, a full Hush 25 to 45.

## The land of Real

`src/render/styles/real/ground` draws the land, the leaves and the plants of Real. The cubes stay the truth: digging, building, the
marks of the aim and every collision know nothing of it.

- **`src/world/skin.ts`** walks over the faces of a region, in the worker that also makes the mesh, and writes short records: twelve
  words for a face of land, four for a cell of leaves, two for a plant. They capture nearby block types and light.
  The optional `RegionMesh.skin.ladders` count
  lets Real expand each ladder card into solid rails and rungs in the same draw as the other cutouts. The shadow pass
  sees that same mesh. Dense builds and older meshes retain the cards. A ladder pins only the four corners on its wall.
  When a region contains light fixtures, `skin.fixtures` holds their local coordinates and states, two words per fixture.
  The worker sends the list with that mesh so a torch and its flame appear and disappear in the same frame.
- **Playable ground** uses the same block boundaries in all four styles. `ground/sheets.ts` submits the
  faces. `rim-cuts.ts` shapes exposed edges within their cell. An edit cannot leave a protrusion in a
  neighbour. Doors, rails and other partial shapes keep their own geometry.
- **Materials** come from `stuff-table.ts`. `ground/maps.ts` exposes each material's scale, depth, mean colour
  and roughness. `ground/shade.ts` applies them to natural faces. `ground/stones.ts` joins contiguous stone
  patches across some grid lines and breaks up the rest. `ground/frost.ts` varies snow with exposure and
  relief. `ground/craft.ts`, `motifs.ts` and `made.ts` describe the built objects.
- **Experimental slopes** are a developer comparison. Run the dev build with `?ground=b` for the alternative
  ground mesh. `src/world/body.ts` and `ground/shape.ts` agree on displaced corners. `footing.ts` adjusts
  drawn feet and drops to that surface. The production build uses form A and skips this extra worker work.
  Keep aim, placement, collisions and the simulation independent of both visual treatments.
- **`meadow.ts`** grows blades of grass near the eye, **`crowns.ts`** gives leaves to the trees, **`plants.ts`** draws flowers, crops,
  mushrooms and bushes, **`fires.ts`** the flames of torches, braziers and campfires.
- **Crowns** hang on two kinds of cards. Up to 2.4 metres (`CHANGE`) a spray of single leaves, further off a whole bough of 1.5 to 2 metres, made
  from the same leaves (`tools/materials/cards.py`), so that a leaf keeps its true size at any distance. A card seen from its edge draws back.
- **A living branch shows no sawn end**: bit 29 of the first word of a skin (`src/world/skin.ts`) says that leaves are near the wood.
- **Pictures are laid along nine ways** on natural matter (`PLANES` in `shade.ts`): the three axes and the six halfway between. With three, slopes were drawn out into fibres.
- **Steep rock steps out in banks and shelves** (`BANK`, `SHELF` in `shape.ts`; `shapeAt` is the same sum for feet). Beyond 38 metres the shape gives way and only the light on it
  remembers; from 16 metres on ribs of some metres are added to the normal alone (`craggy` in `shade.ts`), and snow follows them.
- **The mark of the aim** on a whole block is drawn by the block itself (`FrameNodes.aim`, `cracks.ts`; a style says so with `ownAimMarks`). Core draws a thin frame only around the rest.
- **Whatever shall throw a shadow** in Real has to be on `SHADOW_LAYER`, because the cameras of the sun see that layer only.
- **The short walk to the sun** in `post.ts` finds shadows that the maps miss. Bent land sets a mark in the picture of ways (`LAND` in
  `view.ts`), and land then throws no such shadow on land: sheets that lie nearly flat would spot each other with black specks.
- **Spots of sun under trees** are made in `gap()` in `crowns.ts`, in the shadow of the leaves: uneven, many small and a few wide, the same along
  each ray of the sun, so that they fit from the crown down to the ground.
- **Shade by day** is opened a little (`LIFT` in `post.ts`), as a camera with a curve for the shadows does. It reads a very small,
  soft copy of the picture, so edges get no halo; after the curve the very darkest goes back to black, or the shade would look like mist. Light from the blue sky is made more than half grey for dull matter (`CALM` in `sky.ts`), as an eye does that has got used to it.
- **Water** combines the wave field in `waves.ts` with the shore and underwater tests in `fluids.ts`.
  Check ripples on both sides of a jetty, glass at the waterline and a submerged camera looking up. Keep
  molten rock and luminous springs separate from ordinary water.
- **Clouds** are read from their maps by four looks around each point, weighed by the cloud they hold (`rested` in `clouds.ts`), or the dice of the walk show as a weave.
- **Mist** uses one third of the render size on each axis from 720p up. At smaller sizes the short side
  approaches 240 samples, capped at half resolution. `air.mist.at(metres)` weighs four neighbours by depth
  to keep the background off a foreground reed.
- **Hands** use the player's body, skin and sleeve. `src/actors/people/carry.ts` defines the size, orientation
  and contact point of each palm-held object. `grip.ts` fits the fingers and thumb to the same shapes
  that `hold.ts` draws. `hand-poses.ts` turns the whole grip together on a narrow screen. Retest both hands,
  both camera aspects, and the contact frame of a swing when changing a held model. `hand-shadow.ts` resolves
  small shadows between fingers and tools on desktop Medium and High.
- **Local light** uses the occupancy grid and the solid portions of partial blocks. Check the hinge and
  free edge of a door in both positions. Held lights move with the player. On WebGL 2 and mobile the
  renderer combines flood fill with local lamp lighting. High on desktop WebGPU also projects shadows
  from nearby moving objects.
- **A value that two branches of a shader need is worked out before the first of them** (`.toVar()` inside the `Fn`). `select` is a branch too: one inside another left the carried blocks bare on all sides but two.
- **On a phone** the shadow map ends 14 metres away, and all shadows pale toward its end (`shadows.ts`): one that is cut off looks like a dark bar on the meadow.
- **Snow** asks how steep the ground is, not where a block ends. Deep snow on the body of a mountain slides off as well.
- **Cracks** (`cracks.ts`) run along the borders of a net of planes through the block, so they turn at angles and go on around its edges.
- **A torch and glowing crystal** are not boxes: the pixel stage lets the ray of the eye meet a round stick and a body like rock salt with a flame in it (`motifs.ts`, `shade.ts`).
- **Ore knows where it ends**: four bits of a skin say on which edges the same mineral goes on (`src/world/skin.ts`), so a seam runs from block to block
  and frays only at its true end (`end` in `shade.ts`). On bark one of these bits says that the trunk stands on earth here; a birch is old and dark there.
- **The horizon** uses `far-tones.ts` for both the terrain mesh and the ridges behind it. Desktop
  WebGPU at Medium or High follows the view ray across implied block steps in `far-steps.ts`. Other
  tiers use the mean contribution of the tops and sides. On desktop High with WebGPU, `survey-worker.ts`
  samples the same seed every eight blocks, replacing only exposed strips as the player travels.
  `Air.see` and `ridges.ts` share a single fade so the sky cannot show through the join.
- **Thin things** are never narrower than a point of the picture (`picture()` in `ground/index.ts`), and half as wide again where no
  average over pictures is taken, which is the case on phones.

`node tools/ground/places.mjs` takes the same eleven pictures every time; seed, places, hours and what is put there are in
`tools/ground/places.json`. `tools/ground/hitch.mjs` tells whether anything halts while the photo materials come in.

## Photo materials

`src/render/styles/real/stuff.ts` brings the photo materials of the Real look to the graphics card. `stuff-table.ts`, written by
`tools/materials/pack.py`, names every layer with its metres, depth, mean colour and roughness. `docs/CREDITS.md` names the photos.

- **Initialize after `renderer.init()`.** The renderer reports support for BC7 or ASTC 4×4.
  Without either extension, use the first 256 px mip level and RGBA throughout. Up to three workers
  decode WebP files and pack them for the GPU. Each field has an 8 px rim to prevent colour bleed.
- **The base covers all 54 materials.** Terrain uses 46 layers. Plant cards use eight. Until a layer
  arrives, a tile uses its mean colour and roughness with zero relief. A missing cutout covers nothing.
  `when(...)` reports whether every requested base layer loaded.
- **Desktop detail.** On both WebGPU and WebGL 2, High enables a second set of arrays if BC7 or ASTC
  is available and the longer canvas edge exceeds 1440 pixels for 1.8 seconds. `near-photos.ts`
  chooses up to seven nearby tiles and three plant cards. A layer in use stays reserved for another
  950 ms. The game fetches one pair at a time and publishes it only after both writes succeed.
  An interrupted upload falls back to the base. Returning from offline works with the base alone.
  Individual detail requests time out after eight seconds. Failed names become eligible again every
  30 seconds. Idle workers close after three seconds.
- **Heights are metres**: `(height - facts.z) * facts.y` above the face of the block.
- **Boards and courses.** `rows` tells how many fit in a metre. Begin a cut-out of the map at a multiple of `1 / rows` metres down the
  picture and joints meet the edges of blocks. `upright` maps must not be turned.
- **Ore** is laid over a rock: where its height in metres is above 0 there is a grain, elsewhere it lies 4 mm below. A soft edge from
  -3.5 to 0.5 mm holds in small sizes too. Use grain or rock, colour, roughness and normal alike. Layers with `metal` are bare metal
  where they are smooth.
- **`glass_smudge`** is no surface: height is the amount of dust, 0..1, the normals are the waves of old glass.
- **Plants** (`CARDS`) have cells with the size in metres and the place where the stem holds on. Coverage is kept in small sizes, so cut at
  `CARD_CUT`. The third number of the second map tells how much light comes through a leaf.
- **Where a photo falls short** (grass, leaves, straw, ores) the recipe builds the thing as geometry, and Blender draws colour, normals, height
  and occlusion from straight above (`geo.py`, `blend.py`). Light is never in the colour.
- **A map repeats** every 0.5 to 2.7 m. Over a wide field that shows, whatever the picture; mix shifted copies in the shader. Shift bark and
  thatch only up and down, the beds of sandstone and dark stone and the ripples of red sand only sideways. Never mix two copies of something
  built of parts (bricks, boards, cobbles): move it by whole courses and whole bonds. `field()` in `tools/materials/sheet.ts` does all this.
- **Small sizes keep contrast.** Averaging makes a surface flat and plastic from afar. The loader gives small sizes of tiles up to 1.4 times
  their contrast in colour around the mean of the tile (`KEEP` in `stuff-work.ts`); the mean stays the same.
- **Wet, frozen and glassy things** (mud, ice, obsidian, iron) go down to a roughness of 0.05. A shader that lifts the lowest roughness makes
  them look like plastic.

| Photo materials | Base set | Nearby detail |
| --- | ---: | ---: |
| Source resolution | 512 px | 1024 px |
| Files in the package | 108 | 108 |
| WebP bytes | 6,353,122 | 17,335,508 |
| Maximum resident pairs | 54 | 10 |
| Packed GPU arrays with mips | 37.75 MB | 27.96 MB |
| Uncompressed GPU arrays with mips | 37.75 MB at 256 px | disabled |

The package holds both source sets. A phone requests only the base. A desktop fetches detail
according to the current view, so transfer varies with the route through the world and the browser cache.
`LESS` in `tools/materials/pack.py` controls WebP compression.

# OpenCraft Evolution

**[Play free on PlayDrop](https://www.playdrop.ai/@mnouz/opencraft-evolution)** · **[Watch the trailer on YouTube](https://www.youtube.com/watch?v=ia3G9zH7FS0)** · [Watch the Short](https://www.youtube.com/shorts/LYxTc5T7Ulw) · [Contribute](#contribute)

OpenCraft Evolution is a free, open-source voxel sandbox game for desktop and mobile browsers.
Mine ore, craft tools and survive the night, or fly over a town you build with friends in Creative.
Play solo without signing in. No download required.

[![Watch OpenCraft Evolution on YouTube. A pickaxe strikes diamond ore beside a mountain lake.](listing/social-landscape.jpg)](https://www.youtube.com/watch?v=ia3G9zH7FS0)

**One world, four looks.** Stand at the door of your first cabin and switch from Pixel to Voxel, Toon or Real.
The light, trees and tools change. Every block stays where you placed it. Friends in the same world can each pick their own look.
Press **F1–F4** or tap the brush. The optional guide reveals each look as you play.

[Compare the four looks](#four-looks-one-world) · [Play with friends](#play-with-friends) · [Run locally](#run-it-on-your-computer) · [Architecture](docs/ARCHITECTURE.md) · [Download the game trailers](https://github.com/playdrop-ai/opencraft-evolution/releases/tag/v2.4.0)

OpenCraft Evolution is inspired by the genre that Minecraft made popular. OpenCraft Evolution is not affiliated with or endorsed by Mojang or Microsoft.

## The game

You start with empty hands in a world grown from a seed. Chop a tree, build a crafting table, then mine stone, coal, iron, gold
and diamonds. After sunset, zombies, skeletons and spiders roam the land. Four walls, a few torches and a bed get you to the morning.

- **Survival** has an optional story. Four great lamps have gone out, and storms guard them.
- **Creative** gives you every block, lets you fly and has no danger at night.
- Crafting is a grid of two by two in your pack and three by three on a crafting table. The recipe book lays things out for you.
- Eleven kinds of land, from birch woods to red canyons, with caves, ores and lava below.
- Cows, pigs, sheep and chickens to raise, wolves to tame, horses to ride, wheat and carrots to grow.
  Break a fern with a hoe for a carrot. Plant it in tilled ground beside water, feed it to a pig, or roast it in a furnace.
  Use a ripe crop to harvest and replant in one step. Break it to clear the field and keep every seed.
- A day lasts 20 minutes. If you faint, your things stay where you fell for half an hour.
- You can keep eight playable worlds of your own. Old worlds that can no longer open stay in the save
  and use cloud storage without taking a slot. Up to eight people can build in a shared world.
- Give bones to a wolf to tame it. While it follows you, throw a single stick or pickaxe with **Q** to play fetch.
  Tell the wolf to sit when you want it to stay put.
- Craft a rod from three sticks and two pieces of string. Cast into open water and reel in when the float dips.
  Fish bite sooner near a school. Cook the trout in a furnace.
- Choose one of [20 languages](src/ui/text/languages.ts) in Settings or follow PlayDrop’s language automatically.

## Play with friends

On [PlayDrop](https://www.playdrop.ai/@mnouz/opencraft-evolution), sign in and open **Friends**. Start a Party with up to
three friends, or host a shared world and pass around its link or code. A world fits eight players, including the host.
You can bring a copy of a solo build and keep the original private. Friends can return while you’re away.
Keep the room code with the players you want to join.

To play together right away, choose **PlayDrop Party**, pick whether to use voice chat and send the invite.
Leave the waiting window open until the first friend accepts. If you close it early, choose **Play with friends**
when they arrive. If the invitation has been open for a while, you can also start from **Friends**.
Choose **Play with friends** there when a friend is waiting.

For two players on one machine, see [local multiplayer](#local-multiplayer).

## Four looks, one world

These two moments come from the [in-game camera](tools/listing/screens.mjs). Each row uses the same seed, camera and action.
Open a picture to see the crops, torch, ore and tools up close. Run `node tools/listing/gallery.mjs` to capture both scenes again.

| Pixel | Voxel | Toon | Real |
| --- | --- | --- | --- |
| [![Harvesting carrots next to the red barn in pixel](docs/looks/farm-pixel.jpg)](docs/looks/farm-pixel.jpg) | [![Harvesting carrots next to the red barn in voxel](docs/looks/farm-voxel.jpg)](docs/looks/farm-voxel.jpg) | [![Harvesting carrots next to the red barn in toon](docs/looks/farm-toon.jpg)](docs/looks/farm-toon.jpg) | [![Harvesting carrots next to the red barn in real](docs/looks/farm-real.jpg)](docs/looks/farm-real.jpg) |
| [![A diamond vein beside a lava fall in pixel](docs/looks/mine-pixel.jpg)](docs/looks/mine-pixel.jpg) | [![A diamond vein beside a lava fall in voxel](docs/looks/mine-voxel.jpg)](docs/looks/mine-voxel.jpg) | [![A diamond vein beside a lava fall in toon](docs/looks/mine-toon.jpg)](docs/looks/mine-toon.jpg) | [![A diamond vein beside a lava fall in real](docs/looks/mine-real.jpg)](docs/looks/mine-real.jpg) |

| Look | What you see | How it is made | Code |
| --- | --- | --- | --- |
| **Pixel** | Angular characters, crisp blocks and warm torchlight | Original 16 × 16 textures and soft corner shadows | [pixel](src/render/styles/pixel) |
| **Voxel** | Bark, soil, wheat and tools built from tiny cubes | The shader steps through a 16 × 16 grid to cut relief into block faces. Nearby plants and animals use smaller cubes of their own. | [voxel](src/render/styles/voxel) |
| **Toon** | Painted surfaces, rounded foliage and bands of shadow | The renderer generates surface patterns from shapes and uses a limited palette for light and shade. | [toon](src/render/styles/toon) |
| **Real** | Worn stone edges, moving flames and rippling water | Material-specific cuts stay inside each block. Desktop WebGPU can trace indirect light through the grid. On mobile, WebGL 2 and Low, the CPU carries daylight between blocks and picks up colour from nearby walls. | [real](src/render/styles/real) |

Starting in Pixel? Try building your first shelter in four looks. Break three blocks for Voxel. Walk over the drops
and place two blocks for Toon. Craft something or defeat a creature for Real. In Creative, placing twelve blocks
also reveals Real. The guide is optional. Pick a look on the title screen or choose **Use all looks now** in
**Looks**. Returning players keep access to all four.

Switch looks while holding a pickaxe or standing next to a tame wolf. The tool, animal and collar all change with the scenery.
The blocks you can stand on, break and place stay exactly where they were.

In a world, open **Looks → Postcard**. Pick up to four looks, then save the picture in a standalone browser or
open the share sheet. The link starts a fresh copy of the same terrain in solo play. In a party, the game
keeps running between shots and the link opens OpenCraft without a room code or seed. Chat, player labels and
controls stay out of the picture. Closing the postcard restores your original look.

For the full lighting and distant terrain, pick **High** in Settings before entering Real on desktop WebGPU.
A few effects are built once when the look first loads. If you raise detail later, reload after your world saves to get all of them.

HDR output is experimental on compatible WebGPU displays. It is disabled on macOS Safari.

## How to play

Start in first person and press **N** or use **Looks** to see your PlayDrop avatar. PlayDrop uses your equipped skin when supported. Guests start as Josh. Signed-in players without a supported skin get Josh or Nat.

The keys are positions on the keyboard, so on AZERTY and QWERTZ your fingers stay in the same place. You can change them in
the settings. This list comes from [bindings.ts](src/input/bindings.ts) and [gamepad.ts](src/input/gamepad.ts).

| | Keyboard and mouse | Controller |
| --- | --- | --- |
| Walk | W A S D | Left stick |
| Look | Mouse, or the arrow keys | Right stick |
| Dig, strike | Left button, or Enter | Right trigger |
| Place, use, ride. Hold it to lay a row | Right button, or the right Shift | Left trigger |
| Jump. With a glider in your pack, hold it while you fall | Space | A |
| Run | Double-tap W, R or Ctrl with full-screen keyboard lock | Press the left stick |
| Sneak | Left Shift, or C | B |
| Fly, in Creative | U, or Space twice | A twice |
| Choose on the bar | 1 to 9, or the wheel | LB and RB |
| Take the block in front in hand | Z, or press the wheel | D-pad left |
| Pack | E | Y / △ |
| Recipe book | B | X / □ |
| Swap with the off hand | F | Hold Y / △ |
| Throw | Q | D-pad down |
| Eat | G | Hold X / □ |
| Rest | T in solo play | Hold the right stick |
| Map | M | View |
| What to do next | O | D-pad right in solo play |
| Change the view | F5 or N | Press the right stick |
| Show the controls | H | Hold View |
| Pause | P | Menu |
| **Switch the look** | **F1 Pixel, F2 Voxel, F3 Toon, F4 Real**, or V for all of them | **D-pad up** opens the page of looks |

In a shared world, press **T** or **J**, or tap **D-pad right** to send a short phrase or place a marker for your friends. Use a bed to rest.

On PlayDrop, Escape and the Menu button belong to PlayDrop.

**On a phone or tablet**, drag your left thumb to walk. Tap the double arrow or push further to run. Tap **…** to open your inventory. Slide on the other side to look
around. Tap to place or use something. Hold a finger still on a block nearby to dig it. Tap a creature to attack. Hold a hotbar slot still for about two seconds to drop one item. The large button jumps. Hold it to
glide. There is a setting for left-handed players.

## Run it on your computer

You need [Node](https://nodejs.org) 22.12 or newer, npm, Git and a browser with WebGPU or WebGL 2.
Use Pixel on older devices. Real can take a few seconds to prepare on first use.

```sh
git clone https://github.com/playdrop-ai/opencraft-evolution.git
cd opencraft-evolution
npm ci
npm run dev
```

Then open http://127.0.0.1:5199/. No PlayDrop account is needed. Your worlds are kept in this browser.

The lockfile pins the browser, room server and test dependencies. Run `npm audit` to check them.
The hosted room uses PlayDrop’s copy of Colyseus and the MongoDB driver. The local server uses the versions in this repository.

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the game with live reload |
| `npm test` | Runs the simulation, rendering and multiplayer suites. Browser tests use Google Chrome. Live database tests require an isolated MongoDB instance. |
| `npm run typecheck` | Checks the types |
| `npm run build` | Builds the game into `dist` |
| `npm run server` | Builds the server for shared worlds into `server/dist` |
| `npm run package` | Does both builds, checks the limits of PlayDrop and packs everything for it. It uploads nothing |

The package includes the [store art](tools/listing/art.md), screenshots, translations, server and library notices.
The checked-in catalogue defaults to private. To prepare a public copy after building, run
`node tools/package.mjs --public`. Add `--trailer /path/to/opencraft.mp4` for landscape,
`--trailer-portrait /path/to/phone.mp4` for portrait, or both.
The [film rig](tools/film/README.md) records the game. [Record the four trailers](tools/film/HORIZON.md) with the separately supplied PlayDrop cast. Rendered video stays outside Git.

### Local multiplayer

In a second terminal, start the temporary room server from the project folder while `npm run dev` is running.

```sh
node server/dev.mjs
```

Open these two addresses in separate browser profiles. Create a shared world in one and enter its code in the other.

```text
http://127.0.0.1:5199/?room=ws://127.0.0.1:2577&as=Ann@1
http://127.0.0.1:5199/?room=ws://127.0.0.1:2577&as=Bob@2
```

This server keeps shared worlds in memory. They are gone when it stops.

To test sign-in, cloud saves and Party joins locally, open the
[mock host](http://127.0.0.1:5199/tools/mock-host.html?rooms=ws://127.0.0.1:2577&party=on) with both servers running.

More tools, for pictures, sound, measurements and the trailer, are explained in [tools/README.md](tools/README.md).

## How it is built

The browser client uses TypeScript, [three.js](https://threejs.org) and a [subset of PlayDrop’s Avatar Kit](vendor/README.md).
On PlayDrop it also loads the [platform SDK](src/platform/loader.ts).

1. **World data.** Each 32 × 32 region has a shared mesh format, `RegionMesh` in [src/contract.ts](src/contract.ts).
2. **Background work.** A [worker](src/world/world.worker.ts) generates terrain, computes lighting and
   [builds the meshes](src/world/mesher.ts).
3. **Rendering.** Each [style](src/render/styles) interprets the same blocks with its own surface detail, lighting and effects.
   Collision, targeting and edits use the same grid across all four styles.
4. **Switching.** The [style manager](src/render/core/style-manager.ts) builds the look you start with and prepares the
   others on demand. Once the new look is ready, the wipe takes about a quarter of a second.
5. **Fair in every look.** How far you can see at night is [one rule](src/render/core/hush.ts) for all four, so that no look
   hides a danger that another one shows.
6. **The same result everywhere.** The land uses [integer hashing](src/world/hash.ts). Chance in the simulation comes from
   [a generator with a seed](src/sim/num.ts), so it repeats. Sine and cosine are our own too, because browsers may round
   theirs differently.
7. **Fixed steps.** Players move at 60 steps a second. Creatures, liquids and plants run at 20. Drawing is separate.
8. **Consistency.** The [parity test](tests/parity.test.ts) replays the same inputs with each look and during transitions.
   It checks that the simulation ends in the same state every time.
9. **Sound.** The game [synthesizes the soundtrack and effects](src/audio/synth.ts) in the browser.

Read [Architecture](docs/ARCHITECTURE.md) for implementation details and [Design](docs/DESIGN.md) for game rules and story spoilers.

## Shared worlds and saves

- **One set of rules.** The server runs [the same simulation](server/shared-sim.ts) as the browser. No rule is written twice.
- **You send what your hands do.** The browser sends [presses and turns](src/net/inputs.ts), never a position or a block. The
  [room](server/room.ts) plays them and answers. Your own moves [show at once](src/net/guest-sim.ts) and are corrected if the
  room disagrees.
- **Small saves.** A world is its seed plus [your changes](src/world/edits.ts), never whole chunks of land. All your own worlds
  share [one document](src/platform/cloud/doc.ts) of less than a megabyte.
- **Two devices.** If you played on both, their changes are [merged](src/platform/cloud/merge.ts) region by region.

  If two devices changed what you carry in Survival, the game keeps up to four alternate saves for that world.
  Leave the world and choose **Switch saves** on its row to change both the world and your pack together.
  If your save exceeds the cloud limit, keep the local copy on that device.

## What PlayDrop does for this game

[PlayDrop](https://www.playdrop.ai) hosts web games, gives each one a page, and runs them on its website and in its apps for iOS,
Android, Windows and macOS. If you make games, this is what this project did not have to build itself.

| PlayDrop gives | How this game uses it | Where in the code | Guide |
| --- | --- | --- | --- |
| **Hosting** | One package with the built game, the server and the listing | [package.mjs](tools/package.mjs) | [Packaging](https://www.playdrop.ai/create/learn/packaging) |
| **A frame around the game** | Pause and resume, sound permission, language, room for PlayDrop's own buttons | [host.ts](src/platform/host.ts) | [Lifecycle](https://www.playdrop.ai/create/learn/lifecycle) |
| **Cloud saves** | Your worlds follow you to another device | [src/platform/cloud](src/platform/cloud) | [Cloud saves](https://www.playdrop.ai/create/learn/cloud-saves) |
| **A realtime game server** | Shared worlds run in Colyseus rooms and are stored in the game's own MongoDB database. PlayDrop checks who each player is | [server](server/index.ts), [connect.ts](src/net/connect.ts) | [Game servers](https://www.playdrop.ai/create/learn/game-servers) |
| **A social network** | You can invite a friend with a link, or arrive together as a party of up to four. The catalogue asks for room voice, which PlayDrop runs where it is available | [share.ts](src/platform/share.ts), [course.ts](src/app/course.ts) | [Friends](https://www.playdrop.ai/create/learn/social), [Parties](https://www.playdrop.ai/create/learn/online-party) |
| **Achievements** | 14 goals with icons | [goals.ts](src/platform/goals.ts) | [Achievements](https://www.playdrop.ai/create/learn/achievements) |
| **Listing, search and distribution** | One file holds the title, copy in twenty languages, tags and links to the pictures. PlayDrop lists public games, and their pages are open to search engines | [catalogue.json](catalogue.json) | [Reach](https://www.playdrop.ai/create/learn/distribution) |
| **Ways to earn** | See below | [review.ts](src/platform/review.ts) | [Monetization](https://www.playdrop.ai/create/learn/monetization) |

On PlayDrop, sign in to play with friends. Solo play works as a guest. Voice availability depends on the host app.
The game can ask for a review after a player restores a Waylamp. PlayDrop controls whether to show the prompt.

## Testing and credits

The main browser checks use Google Chrome, including simulated touch and gamepad input.
After `npm run package`, run `node tools/rehearse.mjs looks` to check both camera views and the player avatar in each graphics mode. This test needs WebGPU and WebGL 2.
With Playwright WebKit installed, `node tools/rehearse.mjs --webkit` also covers interrupted downloads.
For a WebGL 2 check on a computer without WebGPU, [install Playwright Firefox](tools/README.md) and run `node tools/rehearse.mjs --firefox`.
This uses a smaller picture at low detail so even a software renderer can check each look.
The manual [Phone checks](.github/workflows/phones.yml) workflow builds test apps for physical Android and iOS devices.
Their [observer](tools/phones/observer.js) reads visible controls and timing marks while native tests tap the title,
hold to break a block and switch to Voxel. It is only included in test builds. Run the resulting test packages in a device lab.
Actual phones, controllers, browsers and graphics drivers can behave differently. If you encounter a problem, include your device, browser, graphics style
and steps to reproduce it when you [open an issue](https://github.com/playdrop-ai/opencraft-evolution/issues/new/choose).
Please keep account information and world invite codes out of reports.

PlayDrop started OpenCraft Evolution in December 2026. Claude Code and Codex helped write the simulation, art tools,
translations, tests and release scripts. The game draws its own world in the browser.

## Contribute

**We welcome pull requests for bug fixes, performance improvements and new content.** A single reproducible
fix, a faster chunk rebuild or one original crafting recipe makes a good first contribution.

- [Report a bug](https://github.com/playdrop-ai/opencraft-evolution/issues/new?template=bug.yml), [describe a slowdown](https://github.com/playdrop-ai/opencraft-evolution/issues/new?template=performance.yml) or [suggest new content](https://github.com/playdrop-ai/opencraft-evolution/issues/new?template=content.yml).
- [Find the right files and tests](CONTRIBUTING.md), then [open a pull request](https://github.com/playdrop-ai/opencraft-evolution/compare) against `main`.
- For security problems, use [private reporting](SECURITY.md). Please follow our [code of conduct](CODE_OF_CONDUCT.md).

## License and origin

OpenCraft's code is available under the [MIT license](LICENSE). Keep the license and copyright notice with copies.
See [Credits](docs/CREDITS.md) for third-party materials, licensing and acknowledgements.

- We created the [covers and icon](tools/listing/art.md) with AI image generation. All twelve screenshots show the running game.
- The project generates the blocks, recipes, item icons, Pixel lettering, sounds, music and most surface patterns in code.
  Real also uses processed CC0 photographs.
- The animal models come from the project's sculpting scripts. The cow, horse and wolf use PlayDrop's wildlife pack.
- The [bundled Avatar Kit subset](vendor/README.md) is MIT licensed. That grant covers only the included skeleton, animator,
  motions and their support files. The Voxel, Toon and Real character models began in PlayDrop's Character Studio.

The game contains [three.js](https://github.com/mrdoob/three.js) (MIT). Every build carries the license of each library in it in
`third-party-notices.txt`. The server uses [Colyseus](https://github.com/colyseus/colyseus) (MIT) and the
[MongoDB driver](https://github.com/mongodb/node-mongodb-native) (Apache 2.0), which its host provides.
[docs/CREDITS.md](docs/CREDITS.md) names everything that comes from others, with its license, and the published formulas we used. The
build puts that whole list into `third-party-notices.txt` too, and the game shows it under Settings, Credits.

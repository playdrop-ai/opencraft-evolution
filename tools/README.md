# Tools

None of these are part of the game. They take pictures, listen, measure, play and pack. Every one says at the top of its file
what it does and which options it knows. Run them from the project folder, after `npm ci`. None of them uploads anything.

| Tool | What it does | Needs |
| --- | --- | --- |
| `node tools/listing/gallery.mjs` | Captures the two rows of the README gallery in all four looks. Add `--out <folder>` to preview them. | Local Chrome with WebGPU, FFmpeg |
| `node tools/light-room.mjs` | Opens and closes a skylight, lights and removes a torch, swaps coloured walls and carries a torch through detail changes. Checks the light received by two white columns and the floor. Add `--webgl2` to test the fallback and `--out captures/light` for screenshots and RGB readings. | Local Chrome with desktop WebGPU or WebGL2 |
| `node tools/light-room.mjs --cards` | Measures the three upright noon cards before and after tone mapping on WebGPU and WebGL2. Add `--out captures/cards` to save images and readings. | Local Chrome with desktop WebGPU and WebGL2 |
| `node tools/package.mjs` | Packs the finished game for PlayDrop and checks the limits. `npm run package` does the builds first | |
| `node tools/rehearse.mjs` | Plays the finished package from `dist/package`, page and room server, inside a pretend PlayDrop | Chrome, a package |
| `node tools/rehearse.mjs mixed` | Puts three players in one room, switching styles and building on WebGPU and WebGL 2 at the same time | Chrome with WebGPU, a package |
| `node tools/rehearse.mjs --webkit` | Checks the matching player avatar and both cameras for every look on WebGPU and WebGL 2, plus retries and icons. Install the matching runtime with `node node_modules/playwright-core/cli.js install webkit` | Playwright WebKit, a package |
| `node tools/rehearse.mjs --firefox` | Checks all four looks, cameras, avatars, texture units and the inventory icon fallback on WebGL 2 at low detail. Install Firefox with `node node_modules/playwright-core/cli.js install firefox`. | Playwright Firefox, a package |
| `node tools/rehearse.mjs --firefox guest account party invite` | Walks and reloads a solo world, checks every saved edit on another device before play resumes and tests joining friends. Add `--headed` under a virtual display if needed. | Playwright Firefox, WebGL 2, an audio output, a package |
| `node tools/rehearse.mjs --webkit room party invite` | Exercises joining, reconnecting, saved worlds and returning keyboard focus after a host declines an invitation. A local Colyseus header probe only passes if that page receives room data. | Playwright WebKit, a package |
| `node tools/play.mjs` | Presses the real buttons in the real game, alone and with friends, and says what worked | Chrome |
| `node tools/parity.mjs` | Plays the same minute in every look and compares the results | Chrome, macOS |
| `node tools/gpu-time.mjs --view forest --size 1600x900 --frames 120` | Measures the interval between completed frames and the time spent in each GPU pass at full resolution. Passes can overlap. Use `--out file.json` for the samples. | Chrome with WebGPU timestamp queries |
| `node tools/memory.mjs` | Says how much memory of the graphics card each look holds once all are warm, and fails above the budget. `--webgl` for the other backend, `--size 1920x1080` | Chrome |
| `node tools/shot.mjs` | Takes repeatable pictures of the game | Chrome |
| `node tools/ui-shots.mjs "pack?look=pixel"` | Takes pictures of the pages of the interface at 1920x1080, 844x390 and 390x844, without a world | Chrome |
| `node tools/landmap.mjs map 7 map.png` | Draws the land of a seed without a browser: `map` from above, two by two kilometres; `cut` a profile through hills and caves; `view` what one sees from a place, or at first; `count` how much of each block there is | |
| `node tools/views/run.mjs 42` | Finds standard places for pictures in a world, here the one of seed 42, and writes them to `tools/views/seed-42.json`. The places of seed 7 are part of the repository, so a run with 7 writes over those that were not picked by hand | |
| `node tools/views/shoot.mjs` | Takes those pictures in all four looks. `measure.mjs` beside it tells how bright they are | Chrome |
| `node tools/views/evening.mjs` | Plays dusk and dawn in all four looks and tells how much the picture changes from one frame to the next, and when it changes most. `--webgl` for the other backend | Chrome |
| `node tools/journey/run.mjs 7 40-52` | A bot plays the first evening on the worlds of these seeds and tells the minute of each step | |
| `node tools/nights/run.mjs --seeds=1-16` | Bots of four kinds, in three dresses, live through one night in many worlds, in the open or behind walls (`--place=open,fence,house`), and tell who saw the morning and what hurt them | |
| `node tools/ticks/run.mjs` | Plays small scenes and names the longest single step of the simulation, and who spent it | |
| `node tools/listen/run.mjs clips` | Renders the sounds, measures them and draws them. Other words listen to music, scenes and whole evenings | Chrome |
| `node tools/badges/build.mjs` | Draws the fourteen achievement badges | Chrome |
| `node tools/listing/gallery.mjs` | Repeats the farm and mine in four styles for the README | Chrome, FFmpeg, macOS |
| `node tools/listing/previews.mjs` | Renders the style cards for the menu, hints and settings | Chrome, FFmpeg, cwebp, macOS |
| `node tools/listing/shoot.mjs` | Takes [all twelve screenshots](listing/art.md) from the running game | Chrome, ffmpeg, macOS |
| `node tools/film/film.mjs` | Films the game frame by frame and cuts the trailer, see [its own readme](film/README.md) | Chrome, ffmpeg, macOS |
| `python3 -I tools/materials/build.py <photos> --scans <scans>` | Makes all photo materials of the Real look again: colour, height, normals, roughness and occlusion of 46 surfaces and 10 sheets of plants. Half an hour on a free machine. `tiles.py` and `cards.py` hold one recipe each; `geo.py` builds leaves, blades, straws and lumps and `blend.py` has Blender draw them from above; `pack.py` writes `public/stuff` and the table of numbers | Python 3 with numpy, opencv, pillow, Blender 4 or later (`BLENDER` names it if it is not in Applications), and the photos named in `docs/CREDITS.md` |
| `node tools/ground/serve.mjs 5341` | A dev server for the pictures of the Real look that reads every file anew for each page | |
| `node tools/ground/places.mjs --url http://127.0.0.1:5341/ --out <folder>` | Takes the eleven fixed pictures of Real (`places.json`). `--only meadow,cave`, `--phone`, `--webgl`, `--tier medium`, `--bench 60`, `--time 0.3`, `--put "torch@1,50,2"`, `--tag text`, `--list` | Chrome |
| `node tools/ground/hitch.mjs --url http://127.0.0.1:5341/` | Changes to Real while the game runs and lists the longest gaps between two pictures. `--from real`, `--phone`, `--webgl` | Chrome |
| `node tools/ground/walk.mjs --url http://127.0.0.1:5341/ --out <folder>` | Films Real on the routes of `walks.json` at a fixed step of a sixtieth of a second, every picture kept, and lists where something popped. `--only forest,dig`, `--phone`, `--webgl`, `--files 512`, `--tier medium`, `--tag text`, `--list`. `look <film> <picture>` puts three pictures in a row at 100 % over their differences, `over <film> <from> <to> <every>` lays out a stretch | Chrome, ffmpeg |
| `node tools/materials/shoot.mjs --out <folder>` | Takes pictures of the materials on `materials/sheet.html`: a slab of 2 x 2 m and a block, or with `--views tiled` 12 x 12 m to find repeats, with `--views field` the same as the game lays it, two shifted copies mixed by a slow noise | Chrome, `npm run dev` |
| `node tools/beasts/bake.mjs [kinds] [--cast]` | Sculpts the animals and the dangers and packs them for the game. Only needed when one of them changes. `--cast` keeps the cloth that already fell | Blender, python3 with Pillow |
| `node tools/png.mjs <file.png>` | Packs a picture more tightly, without changing a pixel | |

Pages to open while `npm run dev` runs, under http://127.0.0.1:5199/tools/:

| Page | What it shows |
| --- | --- |
| `mock-host.html` | A pretend PlayDrop around the game: slow hosts, late sign-ins, a second device, parties |
| `ui-sheet.html` | The pages of the interface, without a world |
| `art-sheet.html` | The surfaces and icons of every block, in each look |
| `light-sheet.html` | Real's camera before a grey, a white and a black card, a chrome ball and skin: `?hour=noon`, `autumn`, `overcast`, `dusk`, `blue`, `night`, `cave`, and `&view=cards`, `close`, `cave`, `mouth`, `pool`, `wide`; `__light.read()` gives the readings |
| `materials/sheet.html?name=stone` | One photo material in neutral light, sun at 35 degrees. `&view=tiled`, `&view=field`, `&view=cards`, `&size=512`, `&blocks=astc` or `none`, `&webgl` |
| `actors-sheet.html` | The animals and creatures, and every thing in the hand and on the ground |
| `people-sheet.html` | Players, zombies and skeletons in every look, with armor and tools, or through their own eyes (`first=1`); `crowd=1` measures a party with ten zombies |

`notices.mjs`, `quiet.mjs`, `land.mjs` and `ways.mjs` (the ways through the title, for `play.mjs` and `rehearse.mjs`) are parts of the build and of the other tools.

**Pictures and other output** go to `captures` or `shots`, which git ignores.

**Chrome** means the installed one. The tools start it by themselves. We tested Chrome and WebKit on macOS and
Playwright Firefox in a Linux container with software rendering and a virtual audio output. A fresh Linux installation may need
`node node_modules/playwright-core/cli.js install --with-deps firefox`. We have yet to test these tools on Windows.

**macOS** is required for `parity.mjs`, which uses a Mac graphics setting, and for `film.mjs` and `shoot.mjs` in
`listing`, which use Mac file locks.

**If a tool has finished and then seems to hang** on a Mac, look whether the variable `NODE_USE_SYSTEM_CA` is set. With it, Node
waits for the keychain before it ends. Start the tool with `env -u NODE_USE_SYSTEM_CA node ...` then.

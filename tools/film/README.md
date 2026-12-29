# The film rig

Films OpenCraft Evolution from the running game: no editor scenes, no second renderer, no captured screen. A shot is a
piece of data. The rig plays it in Chrome one film frame at a time, draws every frame in as many styles as wanted from the
same instant of the same simulation, cuts the pictures and renders the sound from `src/audio` at the same times.

```sh
export OC_FILM_DIR=/somewhere/with/space                     # films never go into the project
alias film='nice -n 10 node tools/film/film.mjs'

film plan test            # what will be recorded and cut, and what is wrong with it. Needs no browser
film scout test glide     # five stills of a shot, four styles on each, and what its place gives it, without recording it
film place trailer run    # places in the land that have all that a shot needs. Needs no browser
film record test          # lossless takes
film beats test           # frames on which the chords of the music fall
film stills test          # frames of the cut as pictures, one in the middle of each transition
film sound test           # test-sound.wav and its three stems
film cut trailer          # the finished films: transitions, devices, words, sound, a file for YouTube and one for the store in each language
film final trailer teaser-wide teaser-tall   # all films at full size with one command, see "The final shoot"
node tools/film/selfcheck.mjs                                # the rig's own arithmetic, and whether the game still has all it touches
ONLY="entrance|split" node tools/film/selfcheck.mjs           # only the checks whose name matches. Run all of them before a commit
```

It needs what the project has (three, vite, playwright-core, esbuild), an installed Chrome, and `ffmpeg` 4.4 or newer.

### Recording with limited disk space

Set `OC_FILM_COMPACT=1` before `film record` to capture colour in high-quality, lossy RGB.
Allow roughly 8 MB per second per camera and style, plus 2 MB per stream for the encoder buffer.
Depth stays lossless. Budget separately for depth, sound, copies of the game, cut pieces and finished movies.
Each compact stream has `encoding: "compact-rgb"` in `take.json`. The `sha1` list describes the original game output.
For a compact stream the cutter checks `decodedSha1` instead. Record older compact takes again to generate these hashes.
Unset the variable and record the shots again to return to lossless takes. Changing the setting leaves existing takes untouched.

## The current trailers

[Horizon](HORIZON.md) covers the four 2.4 edits, their PlayDrop cast and the recording and export commands.
[Afterlight](AFTERLIGHT.md) documents the 2.3 edits. The earlier launch and teaser films below are still reproducible.

## The launch films

YouTube, TikTok and both slots of the PlayDrop listing have cuts of their own: `launch`, `launch-tall`, `store-wide` and `store-tall`.
[LAUNCH.md](LAUNCH.md) says what to record, what to look at and how to end them. They borrow takes from the film below, so record that one first.

## The 30-second film

With the workspace and command above, these steps make the English launch cut. Allow at least 20 GiB of free space
outside the checkout. The last group shot runs three clients. Tavi's camera records all four looks of that one moment.
The mine and the lantern placement use the player's view. The house goes up in a time lapse, with the players placing
the lanterns in real time. The score and the sounds come from the game.

```sh
film plan evolution
film record evolution dash dig crew ride fight lamp name --lang en
film record evolution party --only Tavi --lang en
film cut evolution --lang en --jobs 3
```

For the phone edit, repeat the four commands with `evolution-tall` in place of `evolution`.
It renders new cameras at 1080 × 1920 and shows the four views of the party in a grid.
Both `cut` commands verify the encoded frame sizes, frame count, timing, audio sync, loudness
and fast start. Check both store cuts in a player. The on-screen words use the selected film
language. The listing translates each cut's title and description in all supported languages.
After building the client and server, include either or both store cuts.

```sh
node tools/package.mjs --public \
  --trailer "$OC_FILM_DIR/store-wide/store-wide-none-store.mp4" \
  --trailer-portrait "$OC_FILM_DIR/store-tall/store-tall-none-store.mp4"
```

Keep the store cuts and the larger masters outside Git. The game runs without any film files.

## How it stays exact

- **Time stands still.** `page/clock.js` runs before the game and owns `performance.now`, `Date`, timers, animation frames
  and CSS animations. A frame may take a second; for the game a sixtieth has passed. Chance comes from one seeded row.
- **One simulation, four pictures.** The game is stepped once a frame. Then the same view is drawn by each style in turn.
  Cuts, wipes and splits between styles therefore line up to the pixel, whatever moves in the picture.
- **Nothing pops up.** Before the first frame all land in view, all models and all styles stand, and the shot runs two
  seconds of standing pre-roll, so that light and shadows have settled.
- **Full size.** In play the game draws fewer pixels when a machine is slow. The rig turns that off before the first frame
  and compares the pictures that each style paints with the size of the film. Too few, and the take is refused.
- **No loss on the way.** Pictures leave the graphics card as 8-bit RGBA and go into ffmpeg as H.264 RGB at quality 0,
  which keeps every bit. `take.json` holds a SHA-1 of every frame; the editor checks each frame it reads against it.
- **One state of the game for a whole film.** The first recording freezes a copy of the source, the *print*, in
  `$OC_FILM_DIR/prints`. Later takes use it until `--renew`. It holds the source as it stood in that second, with the scripts
  that `vite.config.ts` loads.
  A copy that cannot be bundled is refused, but a half finished edit can still slip through and fail in the page: then
  take another. Only the sound is always taken from `src/audio` of the same source as it is today.
- **Any copy of the game can be filmed.** `--source <folder>`, or `source: "../some/folder"` in the film, names it. A film
  stays with the source it was told until it is told another one; one that was told none films the project the rig stands in. Use this for drafts while the project is being changed.

Two takes of a shot have the same simulation, event for event. Their pictures are the same bit by bit in nearly all frames.
Now and then a few pixels of a single frame come out with a slightly different value. Once, 33 frames in a row of the Real
style differed in some trees and shaded faces and then agreed again. The cause was not proven; the graphics card and a
shadow map that keeps its picture for a while are the likely ones.
`film compare <film> <shot> --take a --with b` tells for any two takes. Within one take nothing of this can be seen as an
error: every style and every transition uses the pictures of that same take.

## What it warns about

A line that begins with "Careful" is no mistake, the rig goes on. It names frames, so that one can look there.

- **A place that does not give what the shot needs.** `scout` and `place` say for each need whether it is met, `record` names what is
  missing. See "Places" below.
- **Somebody stands before the title.** `plan` knows creatures on a route and tells it without a browser, from boxes measured on
  the models. In the one case that was compared with the picture it named 12 of 13 frames, but a share about four times too
  large. `scout` and `record` count
  in the running scene, in every frame they play, also plants, the land and whoever has no route. Told are at least 5 % of what
  is in the picture for at least 3 frames, while at least 30 % of the title is in the picture.
- **Chips that vanish in one frame.** Chips live for half a second of the scene and hang near their block. `plan` says when the
  camera flies past blocks that have just burst, or when a cut leaves the shot while chips are in the air. It knows only
  `blocks` that are taken away `at` a time, not what the maker digs.
- **A first stroke that is faded.** `sound` says so when a film asks for a fade `in` where music or a cue begins.

## A film

`films/<name>.mjs` exports `{ name, shots, cut, sound }`, and if wanted `size` and `source`. `films/test.mjs` is the example to
copy, and `films/bench.mjs` uses nearly every other word there is. `films/scenes.mjs` is no film: it holds the scenes that the trailer, both teasers and the
pictures of the store page share, all told from the first valley of world 2 and from one tower in the desert of world 7. If the land there changes, this is the file
to change.

**Two versions of one film** share their takes with `cuts: { long: [...], short: [...] }` instead of `cut`. Every task then takes
`--cut short`; without it the first one is meant. Files made from any other than the first carry its name, `trailer-short-film.mp4`.

### shots

| Word | Meaning |
| --- | --- |
| `seconds` or `frames` | length, 60 frames a second |
| `seed`, `mode` | the world, and `"workshop"` (default, Creative) or `"journey"` (Survival) |
| `time` | time of day 0..1, or keys `[[second, value], ...]`. 0 dawn, 0.13 morning, 0.42 to 0.50 dusk, 0.7 night |
| `freshSky` | `true` where the clock of `time` runs fast, as in a sunrise of three seconds: the Real style then solves its whole sky for every frame. Otherwise it does so a few rows a frame, falls behind, and catches up in steps that one sees |
| `styles`, `depth` | which styles to film (default all four), and whether to keep the depth for transitions in the world |
| `camera` | a move, see below, or `"eyes"` for the maker's own view |
| `fov` | vertical angle in degrees, or keys |
| `speed` | 1, or keys: `[[0, 1], [1, 0.25]]` runs into slow motion |
| `lead`, `preroll` | seconds the scene already runs at the first frame; frames that are drawn before it |
| `maker` | the player: `at`, `look`, `belt`, `count`, `worn` (what they wear, from the head down), `fly`, `health`, `food`, and `do`, see below. Left out, nobody is there |
| `creatures` | `{ kind, at, yaw, friend, dye }`, or with `route` and `times` to pass points at given seconds. `dye` 0 to 3 is one of its coats |
| `wild` | `true` lets the game's own creatures turn up |
| `blocks` | set dressing and time-lapse building: `put` or `fill`, `block`, `v`, `at`, `over`, `order`, `hollow`, `heard` |
| `title` | the name of the game in the world, see below |
| `needs` | what the shot needs of its place, see "Places" |
| `scene` | a scene from `page/scenes.js`, for things that need code: `"untiring"`, or a storm, see below |
| `ui`, `hands` | `true` shows the interface; `"keyboard"`, `"pad"` or `"touch"` decides whose buttons it names. Such a shot is taken once for every language, see "Languages" |
| `screens` | `[{ at, go: "pack" }, { at, press: ".oc-slot" }]` opens, closes and presses, in seconds of film |
| `css` | style rules for this shot only, for example to leave the buttons of the title away |
| `device` | another screen, for example a phone: `{ size: [640, 360], touch: true }`, its size as the game sees it. The rig gives it as many pixels as the film needs, so a draft and the final film show the interface equally large |
| `super`, `quality`, `tier` | extra pixels, and overrides of the game's quality profile |
| `players` | friends in one shared world, see below |

Points are `[x, y, z]`. A height of `null` means on the ground there.

**Camera.** `path` and `look` are smooth curves through their points; `ease` moves along both (`inOut`, `glide`, `punch`,
`rush`, `linear`, ...). `times`, one for each point, replaces the easing. `turn: { yaw, pitch }` replaces `look`. `hand`
from 0 to 1 lets the camera breathe. `follow: { who: "maker" }` carries path and look along with somebody. Its `soft` and `rise`
are the seconds by which it smooths their way, along the ground and up. It follows through the `lead` too, so it is in step in
frame 0. Path and look are then given for where they stand when the scene begins to run, not for frame 0.

**Creatures** with a `route` pass its points at their times, and their speed goes evenly over from one stretch into the next. Where a
flier turns from climbing to sinking, give it two points close together, so that it slows down there: the game draws its lean from how fast
it climbs, and a sharp corner is a snap of its nose.

Once somebody climbs on, they belong to their rider and never go back to the route, so the maker's hands have to steer from
there. The rig takes both through that moment without a jump: place, turn, nod and the lean that is drawn go on from what one saw last,
the ray gives way under the weight, and the rider settles without sinking into its back. The same when they part. The game itself sets
both down at once; only a film smooths it. The self check climbs on and off 384 times, fast, steep, rising, diving and turning.

**Hands.** `do` is a list of moments of the same input a player gives, so what is filmed is really played:
`{ at: 1, route: [[24, 6], [28, 6]] }`, `{ at: 2, aim: [26, null, 7] }`, `{ at: 2.4, slot: 1, place: true, for: 0.05 }`,
`dig`, `jump`, `sprint`, `look`, `move`, `fly`, `command`. `tread: 10.7` keeps somebody in a glowspring, which would shoot them out again,
with the feet at that height. The full list stands above `Hands` in `page/actors.js`.

`scout --map` draws the land around a shot from above, with the way of the camera on it. `scout --at 60,200` shows those
frames of the shot, and `--only toon,real` only those styles; the sheet then has one, two or three pictures, all of the
same size, and the file name lists them from left to right. For drafts, `--size 960x540` works with every task and keeps
its files in a folder of their own.

**The name of the game** stands in the world with `title`. It is the lettering of the title page
(`src/ui/screens/wordmark.ts`) laid out of small blocks, a thing among other things: lit and shaded by each style, hidden
by hills, part of the depth. So it goes through a change of style like everything around it.

```js
title: { at: [4, 53.6, 2], yaw: -61, width: 17, on: 30, by: "rise", lamp: 110 }
```

| Word | Meaning |
| --- | --- |
| `at`, `yaw`, `width` | middle of its lower edge, the way it faces in degrees (0 looks towards +z), its width in blocks |
| `on`, `by`, `over` | the frame that shows the first of it, how it comes in, and how many frames that takes |
| | `"rise"` letter by letter out of the ground (72), `"gather"` blocks fly in from all around (84), `"write"` the letters are written as with a pen, one after the other (96) |
| `lamp` | the frame in which a real lantern lights up in the first O, once the name stands; it lights the land too. Without it there is none |
| `small`, `glow` | `false` leaves "Evolution" away, `"under"` sets it large and in the middle for an upright picture; light of its own, 0 to 1, for a night shot |
| `rim` | a colour for the inside of the O, for a flight through it: cord, dark rim and sky in turn flicker |

`scout` says how much of the title is in the picture and who hides how much of it: the land, plants, or a creature or player by
name. Place it so that the sun falls on the side you see, in the Real style it is dark otherwise.

**A storm** around a Waylamp is `scene: { name: "storm", ... }`. Its times are frames, its rules are those of the game, and
`film plan` names every time that could not happen there: a flame holds for three seconds after it has caught, the storm
needs time to come over to the next one, and with the fourth flame the Waylamp catches and the storm is over.

```js
scene: { name: "storm", lamp: 0, burning: [1, 2, 3], out: [[150, 1]], light: [[200, 0, "maker"], [430, 1, "maker"]] }
```

`lamp` is the number of the Waylamp; `scout` prints where they and their braziers stand. `burning` are braziers that burn at
the start, `wake` is the frame in which the storm comes up, otherwise it is there from the beginning. `light` and `out` are
`[frame, brazier]`; with `"maker"` the hands of the maker do it, who has to stand within reach. `gust` lists frames in which
it throws itself at the maker. `log.jsonl` keeps the state of lamp and braziers for every frame, under `stage`.

### Places

The rig can play a shot without a browser, in the real land with the game's own rules, in two or three seconds
(`lib/rehearse.mjs`). While it does, rays tell what the place gives. A shot says what it needs, otherwise a few plain
things are asked:

```js
needs: [{ what: "free", by: 0.6 }, { what: "see", who: "maker", tall: 0.08, to: 359 }, { what: "letters" }, { what: "sky", from: 330, to: 359, least: 0.4 }]
```

| `what` | Asks | Options |
| --- | --- | --- |
| `free` | is there room around the lens on its whole way? | `by` blocks |
| `see` | is somebody in the picture, hidden neither by land nor by the letters of the name, and tall enough? | `who`, `tall` and `share` of the body from 0 to 1, `miss` frames in a row that do no harm |
| `letters` | does the name have room, down to the last letter, and does nothing stand before it? | `most`, the share that may be hidden |
| `light` | does the sun stand before the letters? | `least`, 1 is straight before them, below 0 is behind |
| `sky` | how much of the picture is sky? | `least`, `most` |
| `far` | how far away is the land one sees, in the middle? | `least` blocks |
| `turn` | how fast does the lens turn? | `most` degrees a second |
| `apart` | do two points keep different colours in every look? Or: does somebody's coat keep apart from what is around them? | `pairs` of points or `who`, `least`, see `lib/needs.mjs` |

All take `from` and `to`, frames of the shot. A rehearsal knows no shared worlds, no scenes and no shot through the maker's eyes.
It does not see colours. `apart` is measured in pictures: `scout` does it in those one asks for, `place` takes eight by itself.

With `who` it compares the coat with the ring of picture around them, and takes the quarter that is most like it. Hue counts more than
light. 0.15 is needed. The number was read off from 308 pictures of the maker at five places, 74 of them judged by eye, by one pair of eyes:
up to 0.13 the maker was hard to find in every one, from 0.18 on in none. Between the two the rig says that it is too close to call. It
looks at single pictures, so it does not know that a body that moves is easier to find.

**A film that is told from one anchor** can be put elsewhere. It exports `place`, `{ o: [x, y, z], d: [dx, dz], seed, time }`,
and `at(place)`, which gives its shots for any other. Then `film place <film>` looks for the best places and prints a line for
each that shows it: `--near x,z` is the middle of the search, `--reach` how far it goes each way, `--seed` another world.
If the shot asks whether somebody is found, it then opens the browser and looks at the five best in all four looks, about twenty seconds each, and
keeps the pictures in `places/`. With `--blind` it does not, and then it calls no place fit.
`film scout <film> <shot> --here x,y,z,dx,dz,time,seed` plays it there without changing the file.

### cut

A list of clips. Each names a shot, may start `from` a frame of it, and lists `looks`: which style stands from which frame
on, and how it comes in.

```js
{ shot: "glide", frames: 900, looks: [
  { at: 0, style: "pixel" },
  { at: 140, style: "voxel", by: "diagonal", over: 44 },
  { at: 595, style: "real", by: "ring", over: 100, center: "maker" },
  { at: 800, split: { panes: ["pixel", "voxel", "toon", "real"], open: 24 } },
] }
```

| `by` | What happens | Options |
| --- | --- | --- |
| nothing | a hard cut; `film beats` tells the frames of the music | |
| `diagonal` | a slanted edge that climbs in blocks | `angle`, `steps`, `from` |
| `tiles` | squares of the screen turn over | `side`, `order`, `way` |
| `blocks` | every block of the land turns over for itself, near ones first | `center`, `order`, `reach`, `sky`, `first` |
| `depth` | a front runs from the camera into the distance, or back | `back`, `near`, `sky`, `first` |
| `ring` | a ring travels over the land from a point, a player or a creature | `center`, `width`, `flat`, `sky`, `first`, `solid` |

**The frame named by `at` is the first one with something new in it:** between one and a few hundredths of the picture,
wherever the camera stands. The editor measures where the front has to begin for that. Put `at` on the beat itself.

All take `over` (frames), `ease` and `glow`, and `first`, the share of the picture that is new in the first frame (0.016).
The last three follow the world and need `depth: true` in the shot. There the sky has a front of its own that rises from the
horizon, `sky: [0.38, 1]` tells during which part of the transition. Depth comes from the Voxel style, so grass and leaves of
the Real style, which reach a little further, change with what is behind them. Water is not in the depth: it changes with its
ground. A change over fewer than about 40 frames hides the front of the sky; 60 to 100 suit `depth` and `ring`.

**Whoever a change starts from stays whole.** With `center: "maker"`, or another name, that one wears the new look from the first
frame on, whole, in its own colours: no glow on the skin, no front that runs through the body, and between two shots no leg of
the old picture beside the new ones. A mount and its rider count as one. The rig finds them in the depth of the take, inside the
room that `lib/bodies.mjs` gives to each kind, so a new creature needs a line there. `solid: ["horse"]` names others who are
to turn as a whole, in the frame in which the front reaches their middle, and `solid: false` switches all of it off. It works for
`blocks`, `depth` and `ring`. What stands within that room and touches somebody, a blade of grass for example, goes with them.

**A blow gets weight** with `impacts`, made by the editor from the recorded frames, so nothing has to be filmed again:

```js
{ shot: "hands", frames: 132, impacts: [{ at: 120, kick: 9, flash: 1, hold: 2 }], looks: [...] }
```

For 16 frames the camera is kicked by a few pixels and swings back, light falls from the place of the blow on what stands
around it, and the scene is held for `hold` frames and then catches up, so that the sound stays in step. After that the
picture is bit for bit the recorded one. `place` is `"blow"`, the block that the maker breaks nearest to that frame, or a
point of the world, or `[x, y]` on the picture from 0 to 1, or somebody's name: then the light falls on everything around them
and leaves their own colours alone. `off: true` switches one of them off, `punch: false` all of a
clip. One or two in a film are strong, ten are a habit.

`split` has the layouts `quarters`, `columns` and `slants`. With `fit: "window"` the panes are cuts through one picture, with
`fit: "whole"` each quarter holds the whole picture at half size. With `fit: "each"` every column or slant shows the same upright part of
the picture, around `hero` (0 to 1 from the left), so that whoever the shot is about is in all of them. With `slants`, `shut: { at: 153, over: 26 }` sends the strips back
out the way they came, until the first of `panes` fills the picture; let the look that follows be the same one.

A clip needs as many frames of its shot as it is long, plus those of the transition that leads out of it. `film plan` counts.

### Friends in one world

```js
friends: { seconds: 6, seed: 7, time: 0.13, players: [
  { name: "Mira", style: "toon", at: [18.5, null, 5.5], camera: {...}, do: [...] },
  { name: "Juno", style: "real", at: [29.5, null, 3.5], camera: "eyes", do: [..., { at: 4, say: "hail" }] },
] }
```

Every player is a page of its own with its own style, camera and hands, joined to the game's own server on a free port of
this machine. Pages and room move in lockstep, see `lib/together.mjs`; it may take any time, but never less than the scene lasts,
because the server closes the line to a player who talks too fast. In the cut a picture is called by the name of its
player, or `Mira-toon` when that player has several `styles`. `unseen: true` makes a player the camera operator. A shared
world has one time of day and no slow motion, because it belongs to everybody in it.

### sound

`lib/sound.mjs` explains every word. `world` replays the log of each take to the game's own sound director, `music` places a
piece of the score so that a chosen chord falls on a chosen frame, `cues` are single sounds. Nothing is faded in unless the film
or a piece of music says `in`: a stroke on frame 0 is there in full. Only the scene comes in over 5 ms, because it begins in the
middle of its waves and would click. At the end the film fades over `out`, 0.6 s, and a piece over 1.5 s. The mix gets one gain to reach
its loudness, -14 LUFS, and a gentle limiter (`lib/limiter.mjs`) takes down only the short peaks, so that no wave between the
samples passes -1 dBTP even after the AAC of the finished film. `film sound` says how far it went and for how long. It never
takes more than 6 dB; a film that would need more stays quieter and says so: then turn down the loudest `cues`. `film cut`
measures the finished files once more. The stems are without limiter.

**To shorten a piece of music** take out whole bars. End the piece on the frame of a cut with `ring: 1.6`: what was struck dies away over
1.6 s, what is still held is let go, and nothing new begins. Let the same piece go on from that very frame with a later chord. `film sound
<film> --only music,cues` renders these two stems alone, in seconds and without a take, so that one can listen to a join and measure it.

The rig measures. Whether anything sounds or looks good has to be judged by somebody who listens and looks.

### words and devices

```js
words: [{ line: "dig", at: 610, until: 720, lay: 14, place: "top" }],
desk: { at: 6715, frames: 190, takes: { phone: ["phone", "toon"], tv: ["pad", "voxel"], laptop: ["keys", "pixel"] }, presses: { phone: [26, 80], tv, laptop }, leave: 164 },
```

`line` names a line of the table in `lib/words.mjs`, which has every language. A word is written from `at` on, within `lay` frames, and has left at
`until`. What is different in one language stands under its name, `fr: { x: 0.16, wide: 0.25 }`. `place` is `"low"`, `"top"` (over pictures with the interface, whose belt lies along the lower edge) or `"end"`. `size` makes it larger for a
film that is seen small, `x` and `y` move it to where the picture is calm, `wide` says how much of the width it may fill, and in an upright picture
a long line stands in two rows. `desk` shows three takes at once on drawn devices. On the frames in
`presses` a thumb or a key goes down, so write down there what the hands of the takes do; from `leave` on the view flies into the television. See `lib/desk.mjs`.

## Languages

A French film shows the game in French. A shot with `ui: true` holds words of the game, so it is taken once for every language: `glass` in English and
`glass~fr` beside it, the same scene event for event. All other shots have one take for all languages. In the films of the store page no shot shows the interface.

Nothing has to be said for it in a film. `record` takes both, or only the ones named with `--lang fr`; `scout` and `stills` show one, English if nothing is said.
`cut` takes for each language the takes of that language, `final` films only what is missing, and `plan` and `--state` name the French takes with `~fr`. A take
that names no language in its `take.json` is English. The film without words, `none`, shows the English takes, and all languages share one sound.

## The finished files

`film cut <film>` makes them in one step, for every film alike, `--lang en,fr,none` names the languages:

- `<film>-en-youtube.mp4`, for a site that packs the film again: H.264 High, about 40 Mbit/s, AAC with 320 kbit/s.
- `<film>-en-store.mp4`, for a shop with a limit: the same picture in two passes, at most 45 MiB, or `store: { mib: 24 }` of the film.

The film is cut into pieces of at most four seconds, `--jobs` of them are made side by side (5), each with its transitions, devices and words, and
strung together without touching a picture again. The name of a piece holds all that it depends on, so after a change only the pieces
it touches are made anew, and the second language shares those in which neither the film nor the game says a word. Every file is then decoded and measured: frames, times, black,
size, loudness, peak, length of the sound. What was found stands in `<film>-cut.json`.

## The final shoot

```sh
film final trailer teaser-wide teaser-tall --background   # everything. The window may be closed, and the Mac stays awake for it
film final trailer teaser-wide teaser-tall --state        # how far it is, and when it will be ready
film final trailer --check          # only the look at the places, a few minutes
film final trailer --go             # go on although a place differs, once somebody has looked at it
film final trailer ride fight       # only these takes, without a cut
```

Every film works in a folder with its size, `trailer-1920x1080` or `teaser-tall-1080x1920`, beside its draft in `trailer-960x540`, where every other
task finds its files with `--size`. The same command with `--size 960x540` makes such a draft of everything; upright films turn the size.

1. **Places.** The first, the middle and the last frame that the cut takes from every shot are drawn from the game as it is, in the size of the
   draft and in the looks that the cut shows, and laid beside the same frames of the draft. Two different questions are asked, see `lib/alike.mjs`:
   - *Does it look different?* Another light, sky, colour or pattern on a stone. **It is told and nothing stops**, so nobody has to sit beside it when the
     looks have been worked on since the draft. The number is the mean difference of the twentieth part of the picture that differs most, in hundredths:
     the same game stays below 5, above 8 it is told, in shots with flying chips above 32.
   - *Is something wrong?* **Then the shoot stops before the first take.** Wrong is: a lens in a block or without room; more than a fifth of the picture with
     another pattern of light and dark than in the draft (a wall before the lens; new light and colours leave that pattern alone, at most 0.11 of it was
     lost between two states of the game; other clouds do not count as long as the land below the horizon is the same); somebody whom the draft shows and who is not in the picture any more, or stands somewhere else, or is there
     by the log and not drawn; a block that has to break in the cut and does not; a need of the shot that is not met; and a shot that could not be
     played twice. A block that breaks up to 24 frames early or late, because one digs faster or slower than in the draft, is only told.

   `check/check.html` shows all pairs, `check/differs.jpg` those that differ, the wrong ones first. Repair the shot and record its draft again, or go on
   with `--go`. A shot without a draft, or with another text than its draft, is told and not compared.
2. **Takes**, two at a time (`--lanes 1` for one), only the looks and frames that the cuts need. A shot that two films show is
   recorded once, for a film that names the other one under `borrow`. One with the interface is recorded for every language, its place is looked at once. A take that fails, or says nothing for five minutes, is stopped
   and tried once more, then the others go on.
3. **Cut**, `film cut` for all films side by side, each tried once more if it fails.

**Stop it** with `kill` and the number it has told, or by closing the lid. The same command goes on: takes that are whole and fit stay, every piece of a cut
whose sources are the same too. All takes come from the print of the first start. Only `--renew` films the game as it is now, and then everything again.

**How long, and how much room:** the draft of all three films in two languages, 960x540, took 22 minutes on a Mac with 18 cores that many others used at the
same time: 16 for the 13 takes and 6 for the cut. Its takes fill 4.5 GB. Nobody has filmed 2.0 in full size yet; reckon with four times the room, and with an hour.
What a step said stands in `final-logs/`. Leave the film files alone while it runs: a take of a shot that has been changed meanwhile is recorded again.

Film from a clone with its own `node_modules`, not with a link to those of another one: installing packages there empties the folder while the shoot still reads it.

## Two people at the same time

Give each one a name, `--as ada` or `export OC_FILM_AS=ada`, and the work folder, takes and films are apart. The prints are
shared; each run films a private copy of its print, on a port that the system gives out, so nothing of one run can change
under another. Where a step has to be alone, a lock lets the second one wait or tells who is at work: making a print, one
take, and the finished files of one work folder. The locks are those of macOS and vanish with the program that holds them.
Two browsers share one graphics card, so each of them is slower.

## Files

| | |
| --- | --- |
| `film.mjs` | the command |
| `films/` | shot lists |
| `lib/path.mjs`, `shot.mjs`, `timeline.mjs` | curves and easings, the words of a shot, the layout of a cut. No browser needed |
| `lib/title.mjs`, `storm.mjs` | the blocks and entrances of the name, the rules a storm has to keep. No browser needed |
| `lib/needs.mjs`, `rehearse.mjs`, `places.mjs`, `letters.mjs` | what a place gives to a shot, the rehearsal, the search, the shape of the name. No browser needed |
| `lib/bodies.mjs`, `foresee.mjs` | how much room everybody takes in the world and in the picture, and the warnings |
| `lib/touched.mjs`, `present.mjs` | what the rig touches inside the game, and whether the present source still has it |
| `lib/print.mjs`, `browser.mjs`, `lock.mjs` | the frozen copy of the game, Chrome with it, and what two people share |
| `lib/record.mjs`, `together.mjs`, `rooms.mjs`, `screen.mjs` | one player, several, their server, frames with the interface |
| `lib/masks.mjs`, `split.mjs`, `impact.mjs`, `editor.mjs` | transitions, splits, blows, the editor |
| `lib/words.mjs`, `desk.mjs` | what is drawn over the pictures of a cut |
| `lib/cut.mjs`, `takes.mjs`, `final.mjs` | from the takes to the finished files, which take still fits, and the final shoot |
| `lib/sound.mjs`, `limiter.mjs`, `ff.mjs`, `png.mjs`, `sheet.mjs` | sound and its limiter, ffmpeg, PNG, contact sheets |
| `page/` | what runs inside the game's page: clock, stage, actors, title, scenes, map, silent sound, offline sound |
| `server/clock.mjs` | what is loaded into the game server to walk it step by step |

A take is a folder: one `.mov` for each style, `log.jsonl` (view and events of every frame), `land.bin.gz` (blocks in earshot,
for the sound) and `take.json`. Fifteen seconds in four styles with depth are about 6.5 GB and took two minutes here.

## Store film and earlier drafts

The listing uses [`films/store-wide.mjs`](films/store-wide.mjs) and [`films/store-tall.mjs`](films/store-tall.mjs), see [LAUNCH.md](LAUNCH.md).
[`films/evolution.mjs`](films/evolution.mjs), the [30-second film](#the-30-second-film) above, and its tall version came before them and lend them takes.

`films/trailer.mjs` (35 seconds, 1920x1080), `films/teaser-wide.mjs` (20 seconds, 1920x1080) and `films/teaser-tall.mjs` (12 seconds, 1080x1920) are cut from
the scenes in `films/scenes.mjs`. They are made with one command, `film final trailer teaser-wide teaser-tall`. A shot is changed in `scenes.mjs`; the tall teaser
gives most of them another lens. These earlier cuts remain available as examples.

- `part(clip, from, frames)` in `lib/timeline.mjs` shows a piece of a clip as another film cuts it; `needed(cut, shots)` keeps the
  shots and the looks that the cut really shows.
- `borrow: ["trailer"]` in a film uses takes of the trailer in the same `$OC_FILM_DIR` where print, size, words and pictures fit.
- `store: { mib }` sets the target size of the store video in MiB. `store: false` writes just the social master when the store has a separate edit.

## Other scenes, words and devices

- `scene: "untiring"` keeps health and food full. `{ name: "manners", do: [[0.8, 0, "idle"]] }` does that too and lets creature 0 change what
  it does from that second of the scene on. `{ name: "belongings", seen, counts }` fills the belt and says which stations the maker knows.
  `{ name: "road", ways, ahead }` lets the lanterns along a way catch ahead of the lens.
- A storm also knows `hand: true` (the maker's hand lies on the lamp as it wakes), `angle` (where on its circle it begins) and `over`.
- A creature with `until` is taken out of the world in that second. It is for one who has left the picture and would come back into it.
- A `move` or `dig` of the maker goes on until the next moment that says something else about it.
- With `fit: "whole"` and `open` a split draws back from one full picture, `first`, to all four.
- A cue with `skip` begins inside its sound, so that the stroke after a long swell falls on the frame.
- The world waits while a page of the interface is open: what the maker does after it is told as if the page had taken no time.
- `maker: { count: 1 }` puts one of each thing in the belt, "belongings" with `counts` another number of each.
- `plan`, `stills` and `cut` say when a take was recorded from an older text than the film has now.

## When the game changes

The rig uses the game as it is, through `window.__game` (`debug=1`). It also touches some members that TypeScript calls
private; they are all listed in `lib/touched.mjs`, and only what the rig really uses may stand there. The self check asks the
TypeScript compiler for each of them in the present source (`lib/present.mjs`), so a change is noticed in seconds, without a browser. When one of them is gone, a take
stops before its first frame and names it. After larger changes to the game run `film scout trailer`, `film record bench` and
`film sound bench` once.

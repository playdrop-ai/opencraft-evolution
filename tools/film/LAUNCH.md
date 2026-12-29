# The launch films

For the current PlayDrop and social films, use [Afterlight](AFTERLIGHT.md).

Four cuts of one story: somebody plays alone, two friends come along, they build a house, keep its door through the night and
leap into the morning together. The films in `evolution.mjs` and `evolution-tall.mjs` stay as they are, for comparison.

| Film | For | Size | Length | Words | Borrows from |
| --- | --- | --- | --- | --- | --- |
| [`launch`](films/launch.mjs) | YouTube | 1920x1080 | 50.0 s, 3000 frames | three lines | `evolution` |
| [`launch-tall`](films/launch-tall.mjs) | TikTok, Shorts, Reels | 1080x1920 | 14.4 s, 864 frames | two lines | `evolution-tall` |
| [`store-wide`](films/store-wide.mjs) | PlayDrop, landscape slot | 1920x1080 | 30.0 s, 1800 frames | none | `evolution`, `launch` |
| [`store-tall`](films/store-tall.mjs) | PlayDrop, portrait slot | 1080x1920 | 14.1 s, 846 frames | none | `evolution-tall`, `launch-tall` |

The new shots stand in [`films/launch-scenes.mjs`](films/launch-scenes.mjs). `meet`, `hold` and `dawn` are shared worlds with three real clients.
The command finds a film by its file name, there is no list to add it to.

## 1. Use the takes that are there

`OC_FILM_DIR` and `film` are set as in the [README](README.md). Keep the takes of `evolution` and `evolution-tall`. Give the new films the same
print of the game **before their first recording**, or old and new shots show two states of it:

```sh
mkdir -p "$OC_FILM_DIR/launch" "$OC_FILM_DIR/launch-tall"
cp -n "$OC_FILM_DIR/evolution/print.json"      "$OC_FILM_DIR/launch/"
cp -n "$OC_FILM_DIR/evolution-tall/print.json" "$OC_FILM_DIR/launch-tall/"
```

- `source` in that file is the folder the old takes were filmed from. If it is another one than this checkout, add `--source <that folder>` to every `record`.
- **If the work on speed changes the picture**, do not copy. Record `evolution` and `evolution-tall` again with `--renew`, then copy.
- Leave `--size` and `final` away. Both use folders of their own, where the borrowed takes are not found.
- `cut` warns when takes come from different prints.

## 2. Check without recording

```sh
node tools/film/selfcheck.mjs
for f in launch launch-tall store-wide store-tall; do film plan $f; film beats $f; done
film scout launch farm
film scout launch sunrise
```

`plan` looks only into the film's own folder, so it calls borrowed shots "not recorded". `stills` and `cut` do find them.

## 3. Record only what is new

**Always name the shots.** Without names `record` takes the borrowed ones again too.

```sh
film record launch meet hold --only Tavi,Mira --lang en
film record launch dawn --only Tavi --lang en
film record launch farm sunrise --lang en
film record launch-tall hold --only Tavi,Mira --lang en
film record launch-tall dawn --only Tavi --lang en
```

`--only` saves pictures, not players: all three clients join and act in every take. The store cuts need no recording.

## 4. Look before the cut

`film stills <film> --at <frames>` shows frames of the cut straight from the takes.

| Look at | `launch` | `launch-tall` | What to see |
| --- | --- | --- | --- |
| `meet` | 370,480,530,590 | | all three in the picture, nobody runs through the lens |
| `farm` | 940,1000,1026,1090 | | the hand reaches the carrots, nothing hides them |
| `hold` | 1660,1740,1780,1870,1918 | 95,130,155,192 | nobody hides Tavi; the last zombie falls on 1918 and 192 |
| `dawn` | 2200,2254,2374,2494,2600 | 630,654,774,860 | all three in the air as the look changes, the sun reaches the yard |
| `sunrise` | 2720,2760,2850,2990 | | the letters are bright in Real too |

- **The last blow.** `FALLS` in `launch-scenes.mjs` is the frame of `hold` in which the last zombie falls, 264 by reckoning. Compare it with the
  `defeated` event in `takes/hold/log-Tavi.jsonl` and set the number to what is there. Light, kick and sound of all four cuts follow it, no new take is needed.
- **Dark letters in Real.** Take the second look out of `sunrise` in `launch.mjs`. Its sound at `NAME + 130` goes with it.
- **A cut with a split** (`launch` 1246, `store-wide` 810): Tavi has to stand whole in each strip. `hero` moves the part that is shown.

## 5. Cut

In this order, because the store cuts borrow from the first two:

```sh
film cut launch --lang en
film cut launch-tall --lang en
film cut store-wide --lang none
film cut store-tall --lang none
```

| Upload | File in `$OC_FILM_DIR` |
| --- | --- |
| YouTube | `OpenCraft-Evolution-YouTube.mp4` |
| TikTok, Shorts, Reels | `OpenCraft-Evolution-Short.mp4` |
| PlayDrop | `store-wide/store-wide-none-store.mp4` and `store-tall/store-tall-none-store.mp4` |

`cut` measures frames, black, loudness and sync and prints `WRONG` if something is off. Then watch each film once with sound, the tall ones on a phone.

## 6. Finish the social exports

Run these with the same `OC_FILM_DIR`. Add `--preview` to render just the hero and address bar.

```sh
node tools/film/social.mjs youtube
node tools/film/social.mjs short
```

The script checks the source and the final timing of both exports. The editable cuts remain in `launch/launch-en-youtube.mp4` and `launch-tall/launch-tall-en-youtube.mp4`.

- **YouTube** shows the game's name built into the landscape. The picture settles at frame 2804. A 30-frame wipe in block steps begins at frame 2940 (49.0 seconds).
  The hero fills the screen from 49.5 to 54.0 seconds. The original cut fades out underneath.
- **TikTok, Shorts, Reels.** The short cut ends on the three friends with “Free on PlayDrop”. A 15-frame wipe at 13.7 seconds takes it into the portrait hero. The final file runs 15.5 seconds.
- **PlayDrop** supplies the title and Play button around both clean cuts.

The card pairs the hero picture with `playdrop.ai` and “Play free · No download”. Keep both lines in the middle of an upright picture.

## 7. Package

```sh
node tools/package.mjs --public \
  --trailer "$OC_FILM_DIR/store-wide/store-wide-none-store.mp4" \
  --trailer-portrait "$OC_FILM_DIR/store-tall/store-tall-none-store.mp4"
```

The titles in `tools/listing/trailer.json` describe the 30-second film. `tools/listing/trailer-portrait.json` supplies separate titles for the shorter edit in all 20 languages.

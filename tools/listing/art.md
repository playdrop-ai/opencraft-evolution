# Store art

The [icon](../../listing/icon.png) shows a single block. Follow the diamond seam across its front edge
to see the world change from pixel tiles to individual blades of grass and chipped rock.

The [landscape](../../listing/hero-landscape.png) and [portrait](../../listing/hero-portrait.png)
covers are separate promotional illustrations of building by the lake and mining diamonds.
Each keeps the exact two-line title at the centre so that the store can crop it for different screens.
All 20 listings use the same game name. The only words on the covers are **OpenCraft Evolution**.

We used built-in OpenAI image generation with [these prompts](art-prompts.md).
The visual references were the Pixel cabin, the Real mine and the Voxel night defence from our own game.
PlayDrop’s listing art tool fitted the three full images to 1024 × 1024, 1920 × 1080 and 1080 × 1920.
The [link preview](../../listing/social-landscape.jpg) is a 1280 × 720 JPEG of the wide composition.

## Reproduce the screenshots

Run `npm ci` first. On a Mac with Chrome and FFmpeg installed, use the [film rig](../film/README.md)
to capture to a separate folder and compare the results before replacing any files.

```sh
node tools/listing/shoot.mjs --out captures/store
node tools/listing/shoot.mjs --only farm-landscape,toon-portrait --draft
```

The [six landscapes and six portraits](../../listing/screenshots) show the running game. [screens.mjs](screens.mjs)
sets the seed, action, player, look and time for each one. The group scenes run several clients in the same room.
The camera and action repeat, although individual particles can move between runs.
The packer in [lib.mjs](lib.mjs) keeps the PNGs within PlayDrop’s upload limits.
Text and localized descriptions live in [catalogue.json](../../catalogue.json).

## Compare graphics styles

The [README gallery](../../docs/looks) repeats two shots across all four styles. The [style picker](../../src/ui/previews)
uses a closer view of the pig from the same farm. Each style has one 672 × 378 picture for Settings and a 336 × 189
version for the title and the in-game hints. The smaller files load with the menu and do not start another renderer.

With the same tools as above and `cwebp` on your path, run these commands. Omit `--out` to replace the checked-in pictures.

```sh
node tools/listing/gallery.mjs --out captures/gallery
node tools/listing/previews.mjs --out captures/previews
```

## Alternate designs

To make the earlier in-engine rider covers or the procedural lantern icon, choose them explicitly.
Use a different output folder so the illustrated covers stay in place.

```sh
node tools/listing/shoot.mjs --only hero-landscape,hero-portrait --out captures/alternate
node tools/badges/build.mjs --only icon --out captures/alternate
```

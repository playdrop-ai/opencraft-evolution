# Store art

The wolf and diamond pickaxe appear on the [icon](../../listing/icon.png), [wide cover](../../listing/hero-landscape.png)
and [tall cover](../../listing/hero-portrait.png). These are original illustrations made with OpenAI image generation for OpenCraft
Evolution. The covers use the game’s own PlayDrop builders, wolf and mountain landscape as visual references.
We composed each orientation separately to keep the title readable with the PlayDrop navigation and controls over it.
The release files are opaque RGB PNGs, 768 × 768, 1920 × 1080 and 1080 × 1920, respectively.
The [link preview](../../listing/social-landscape.jpg) uses a smaller 1280 × 720 JPEG of the wide composition.

## Reproduce the screenshots

Run `npm ci` first. On a Mac with Chrome and FFmpeg installed, use the [film rig](../film/README.md)
to capture to a separate folder and compare the results before replacing any files.

```sh
node tools/listing/shoot.mjs --out captures/store
node tools/listing/shoot.mjs --only farm-landscape,toon-portrait --draft
```

The [six landscapes and two portraits](../../listing/screenshots) show the running game. [screens.mjs](screens.mjs)
sets the seed, action, player, look and time for each one. The group scenes run several clients in the same room.
The camera and action repeat, although individual particles can move between runs.
The packer in [lib.mjs](lib.mjs) keeps the PNGs within PlayDrop’s upload limits.
Text and localized descriptions live in [catalogue.json](../../catalogue.json).

## Alternate designs

To make the earlier in-engine rider covers or the procedural lantern icon, choose them explicitly.
Use a different output folder so the illustrated covers stay in place.

```sh
node tools/listing/shoot.mjs --only hero-landscape,hero-portrait --out captures/alternate
node tools/badges/build.mjs --only icon --out captures/alternate
```

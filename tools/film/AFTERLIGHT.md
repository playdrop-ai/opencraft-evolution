# Afterlight · OpenCraft Evolution 2.3

The same pig sees its world change three times in the first second. Three friends meet by the lake,
build a cabin and defend it. At dawn they jump together through four versions of the same place.
The social cuts return to the pig for its verdict.

| Cut | Picture | Frames at 60 fps | Audience |
| --- | --- | ---: | --- |
| [afterlight](films/afterlight.mjs) | 1920 × 1080 | 3484 | YouTube |
| [afterlight-wide](films/afterlight-wide.mjs) | 1920 × 1080 | 1800 | PlayDrop landscape |
| [afterlight-tall](films/afterlight-tall.mjs) | 1080 × 1920 | 1232 | Vertical social |
| [afterlight-phone](films/afterlight-phone.mjs) | 1080 × 1920 | 1014 | PlayDrop portrait |

[Shared scenes](films/afterlight-scenes.mjs) set the camera paths, combat and jump timing. The two store cuts
have no overlays or end cards. Their translated descriptions live in [trailer.json](../listing/trailer.json)
and [trailer-portrait.json](../listing/trailer-portrait.json). Each store cut borrows takes from the matching
social film. The social scripts set `store: false` to skip producing an unused store transcode.

## Record the game

Use the [film rig](README.md) from the project root with Chrome, Node and FFmpeg.
Choose a new directory outside the repository. Keep the game source unchanged until both orientations finish.
The game generates every frame and plays its own sound. The party shots run three clients in the same room.

```sh
export OC_FILM_DIR="$(mktemp -d)"
export OC_FILM_COMPACT=1
film() { node tools/film/film.mjs "$@"; }
node tools/film/selfcheck.mjs
```

These commands capture the streams and frames needed across both cuts in each orientation.
If you edit a timeline, run `film plan NAME` and check the required frame ranges again.
To render the French titles, substitute `fr` for `en` on the two social cut commands.

### Landscape

```sh
film record afterlight pig --only pixel,voxel,toon,real --to 184 --lang en
film record afterlight meet --only Tavi-pixel,Tavi-voxel,Tavi-toon,Tavi-real --to 252 --lang en
film record afterlight cloudline --only real --to 228 --lang en
film record afterlight dash --only real --to 372 --lang en
film record afterlight vein --only real --to 142 --lang en
film record afterlight dig --only pixel,real --to 162 --lang en
film record afterlight crew --only Mira,Tavi --to 192 --lang en
film record afterlight ride --only real --to 232 --lang en
film record afterlight farm --only real --to 192 --lang en
film record afterlight party --only Tavi --to 270 --lang en
film record afterlight breeze --only real --to 228 --lang en
film record afterlight fight --only real --to 236 --lang en
film record afterlight hold --only Mira,Tavi-real --to 312 --lang en
film record afterlight guard --only Tavi --to 98 --lang en
film record afterlight lamp --only real --to 322 --lang en
film record afterlight dawn --only Tavi-pixel,Tavi-voxel,Tavi-toon,Tavi-real --to 312 --lang en
film record afterlight sunrise --only real --to 398 --lang en
film cut afterlight --lang en --jobs 3
film cut afterlight-wide --lang none --jobs 3
```

### Portrait

```sh
film record afterlight-tall pig --only pixel,voxel,toon,real --to 184 --lang en
film record afterlight-tall crew --only Tavi-pixel,Tavi-voxel,Tavi-toon,Tavi-real --to 192 --lang en
film record afterlight-tall cloudline --only real --to 192 --lang en
film record afterlight-tall dig --only real,pixel --to 160 --lang en
film record afterlight-tall hold --only Tavi-real,Mira --to 312 --lang en
film record afterlight-tall guard --only Tavi --to 302 --lang en
film record afterlight-tall lamp --only real --to 232 --lang en
film record afterlight-tall dawn --only Tavi-pixel,Tavi-voxel,Tavi-toon,Tavi-real --to 312 --lang en
film record afterlight-tall breeze --only real --to 186 --lang en
film cut afterlight-tall --lang en --jobs 3
film cut afterlight-phone --lang none --jobs 3
```

## Review and package

Check the pig around frame 142 of its take, diamond breaks on 28, 76 and 124 in the mine,
and first-person sword contacts on 96, 123 and 258 in the defence. Check portrait captions at
frames 1100 and 1200 of the short. Verify the frame counts above, the audio mix and the join between
the final leap and the next shot. Keep the video files outside Git.

Use `afterlight/afterlight-en-youtube.mp4` and `afterlight-tall/afterlight-tall-en-youtube.mp4` in
the film directory for social posts. After building the client and server, package the two PlayDrop cuts with

```sh
node tools/package.mjs --public \
  --trailer "$OC_FILM_DIR/afterlight-wide/afterlight-wide-none-store.mp4" \
  --trailer-portrait "$OC_FILM_DIR/afterlight-phone/afterlight-phone-none-store.mp4"
```

# Horizon · OpenCraft Evolution 2.4

Josh and Nat run into the same valley in four looks. Nat mines the ore. Three friends raise a cabin, Josh defends it at dusk, and the two meet again above the valley.

| Film | Use | Picture | Frames at 60 fps | Seconds |
| --- | --- | --- | ---: | ---: |
| `horizon-wide` | PlayDrop landscape | 1920 × 1080 | 1800 | 30 |
| `horizon-phone` | PlayDrop portrait | 1080 × 1920 | 1696 | 28.27 |
| `horizon` | YouTube | 1920 × 1080 | 2226 | 37.1 |
| `horizon-tall` | Short video | 1080 × 1920 | 1250 | 20.83 |

The two store films have no baked-in copy. Their titles and accessible descriptions are in the [listing files](../listing/). Each orientation has its own camera tracks.

## Set up the cast

Follow the [film rig setup](README.md) from the repository root. For these films the operator needs a separately licensed PlayDrop Avatar Kit. Set `OC_FILM_AVATARS` to a local folder containing a browser ESM bundle named `kit.mjs` exporting `createAvatarKit` and its matching `assets/` directory. Include the assets for Josh, Nat and Sol, including the looks being filmed. Keep that folder and the output outside the checkout. No user session or account data is needed.

The recorder fits the selected profiles through the game's wardrobe before the first frame. It stops if a required skin cannot load. The kit and its models are outside the game's MIT license. To exercise the rig without them, run `node tools/film/film.mjs plan test` and try the examples in the rig setup.

An opt-in rehearsal loads the same kit in a mock PlayDrop host using the packaged game. It checks Nat in all four looks and changes to Sol and Josh in Real without replacing the world. With the environment variables below set, run `npm run package` and then `node tools/rehearse.mjs profiles --out "$OC_FILM_DIR/profiles"`. Only this rehearsal page enables model decoding and reading local blob textures. The other local tests stay independent of the kit.

## Record and cut

Choose an empty output directory. The first recording of each orientation takes a snapshot of the project. Keep the same snapshot for every take on that orientation.

```sh
export OC_FILM_DIR=/path/to/your/film-output
export OC_FILM_AVATARS=/path/to/your/licensed-cast
export OC_FILM_COMPACT=1
film() { node tools/film/film.mjs "$@"; }

node tools/film/selfcheck.mjs
for project in horizon horizon-phone; do
  film record "$project" chase --only Josh-pixel,Josh-voxel,Josh-toon,Josh-real --renew
  film record "$project" run
  film record "$project" ride
  film record "$project" crew --only Josh,Nat
  film record "$project" vein dig duel clash
  film record "$project" ridge --only Josh
  film record "$project" cloudline breeze farm lamp
done
film record horizon sunrise
node tools/film/check-horizon.mjs "$OC_FILM_DIR/horizon" "$OC_FILM_DIR/horizon-phone"

film cut horizon-wide --lang none
film cut horizon-phone --lang none
film cut horizon --lang en
film cut horizon-tall --lang en
```

The store package takes `horizon-wide/horizon-wide-none-store.mp4` and `horizon-phone/horizon-phone-none-store.mp4`. Use the English masters from `horizon` and `horizon-tall` for the other two exports. Append `--size 960x540` to every capture and cut for a draft. The rig turns that size for portrait. For the draft log check use the corresponding folders suffixed with `-960x540` and `-540x960`.

## Review

- Compare the four panes at the same instant. Check foot plants, opposing arm swing, silhouettes at the dividers and the transition to Real. The runners use normal ground movement.
- Follow Nat's pick to the wall and match the chips to the gameplay events. Check the player's grip in first person and the angle from the side.
- The construction shot uses three local party clients and an accelerated, scripted block sequence. Check the switch from Nat's view to Josh's camera and all three players at the cabin.
- The ride uses three new renders per frame, blended in linear light. Check the road, grass, mane, seat and rider at normal speed and one frame at a time.
- The two sword angles replay the same encounter. The creature starts wounded. The edit changes cameras during the wind-up and retains only one impact at source frame 65. The game determines contact, knockback, fall and loot.
- The storm shot begins with three braziers lit. Check that the wraith and the player both remain visible as the last one catches.
- Inspect the final compressed exports, including sound sync and the first and last frames. Keep the movies, derived images and take logs out of Git.

# Credits

## Taken over from others

| What | From | Where it lies | What became of it |
| --- | --- | --- | --- |
| Wildlife pack, version 2: skeletons, gaits, clips and the sculpting kit for animals; the cow, the horse and the wolf | PlayDrop, © 2026 PlayDrop, MIT license | `src/actors/beasts/kit` (moves in the game), `tools/beasts/playdrop` (only for baking), each with its `LICENSE` | Cow, horse and wolf were taken further: new proportions, muscles, coats, faces and colours. Pig, sheep, chicken, spider and fish are our own sculptures on the same kit |
| Reading packed vertices and triangles (`EXT_meshopt_compression`) | the reference decoder by Jasper St. Pierre in [meshoptimizer](https://github.com/zeux/meshoptimizer), © 2016-2025 Arseny Kapoulkine, MIT license | `src/actors/people/unpack`, with its `LICENSE` | Written anew in plain code for the three filters and versions our bodies use, because a page may forbid WebAssembly |

The build writes the license into `third-party-notices.txt` by itself, because a `LICENSE` lies beside the code (`tools/notices.mjs`).

Our own three dangers, the Emberwisp, the Hushling and the Dimming, are our own sculptures (`tools/beasts/dangers`), and so are
all animals of the Pixel look (`src/actors/beasts/pixel`). Blender and the packer of meshoptimizer only help to bake; neither is part of the game.

## Published formulas in this code

This code was written for this project. Some of it uses short formulas, functions and constants that other people worked out
and published. Our thanks to them. If you know a source that is missing here, please tell us. The libraries are another matter: every build carries their licenses in
`third-party-notices.txt`.

| Formula | From | For example in |
| --- | --- | --- |
| Interleaved gradient noise, `52.9829189` | Jorge Jimenez, SIGGRAPH 2014 | `src/render/styles/real/tsl.ts`, `src/actors/draw/materials.ts`, `src/actors/dangers/nodes.ts` |
| Three random numbers from three integers, `1664525` | Mark Jarzynski and Marc Olano, "Hash Functions for GPU Rendering", 2020 | `src/render/styles/real/tsl.ts` |
| Factors for hashing on the graphics card, `1597334673` | Dave Hoskins, "Hash without Sine" (MIT license) | `src/render/core/tsl.ts` |
| Measured values for air, dust and ozone, `5.802e-3` | Sébastien Hillaire, "A Scalable and Production Ready Sky and Atmosphere Rendering Technique", 2020 | `src/render/styles/real/atmosphere.ts` |
| Film curve, `2.51` | Krzysztof Narkowicz, 2015 | `src/render/styles/voxel/shade.ts`, `src/render/styles/voxel/sky.ts`, `src/actors/draw/preview.ts` |
| OKLab color space, `0.4122214708` | Björn Ottosson, 2020 | `src/art/color.ts` |
| Quick sRGB to linear, `0.305306011` | Chilli Ant, 2012 | `src/render/styles/toon/enamel.ts`, `src/actors/draw/nodes.ts`, `src/actors/beasts/nodes.ts`, `src/actors/dangers/nodes.ts` |
| Mixing step of MurmurHash3, `0x85ebca6b`, and the factor of MurmurHash2, `0x5bd1e995` | Austin Appleby | `src/world/hash.ts`, `src/sim/num.ts`, `src/net/messages.ts` |
| Factors of xxHash, `2246822519` or `0x85ebca77` | Yann Collet | `src/world/hash.ts`, `src/render/core/tsl.ts`, `src/render/styles/voxel/field.ts` |
| Factors for hashing a place, `73856093` | Matthias Teschner and others, "Optimized Spatial Hashing for Collision Detection of Deformable Objects", 2003 | `src/sim/sim.ts`, `src/render/styles/real/grass.ts` |
| Random generator Mulberry32, `0x6d2b79f5` | Tommy Ettinger | `src/render/styles/toon/marks.ts`, `src/render/styles/voxel/clouds.ts` |
| Lehmer's generator with the factor `16807` | D. H. Lehmer, 1951; the factor by Lewis, Goodman and Miller, 1969 | `src/render/styles/pixel/sky.ts` |
| FNV-1a, a number from a text, `0x811c9dc5` or `2166136261` | Glenn Fowler, Landon Curt Noll and Kiem-Phong Vo | `src/world/hash.ts`, `src/audio/synth.ts` |
| Constants of the random generator and of hashes, `0x21f0aaad` and `0x2c1b3c6d` | Chris Wellons, "hash-prospector" | `src/sim/num.ts`, `src/net/messages.ts`, `src/render/styles/real/bits.ts`, `src/render/styles/voxel/field.ts` |
| Xorshift generator, `s ^= s << 13` | George Marsaglia, 2003 | `src/audio/synth.ts` |
| Sine hash, `43758.5453` | in wide use, first author unknown | `src/actors/draw/nodes.ts`, `src/render/styles/toon/sky.ts` |

## Photographs

The materials of the Real look are made from photographs that their makers gave to everybody (CC0 1.0, no conditions). Thank you!
Scripts under `tools/materials` take the light of the day out of them, bring them to measured brightness and mix them; the originals
are not part of this project. `public/stuff` holds the result.

From [Poly Haven](https://polyhaven.com), [CC0](https://polyhaven.com/license):

| Set | Used for |
| --- | --- |
| [brown_mud_dry](https://polyhaven.com/a/brown_mud_dry) | dirt, mud |
| [cobblestone_floor_04](https://polyhaven.com/a/cobblestone_floor_04) | cobblestone, mossy cobblestone |
| [dark_wooden_planks](https://polyhaven.com/a/dark_wooden_planks) | spruce planks |
| [dry_ground_rocks](https://polyhaven.com/a/dry_ground_rocks) | not used any more |
| [forest_ground_04](https://polyhaven.com/a/forest_ground_04) | coarse dirt, the ground under the forest floor |
| [ganges_river_pebbles](https://polyhaven.com/a/ganges_river_pebbles) | gravel |
| [leafy_grass](https://polyhaven.com/a/leafy_grass) | what lies under the blades of the lawn |
| [medieval_red_brick](https://polyhaven.com/a/medieval_red_brick) | bricks |
| [pine_bark](https://polyhaven.com/a/pine_bark) | not used any more |
| [raw_plank_wall](https://polyhaven.com/a/raw_plank_wall) | not used any more |
| [red_sand](https://polyhaven.com/a/red_sand) | red sand, sand, mortar of the stone bricks |
| [rock_boulder_dry](https://polyhaven.com/a/rock_boulder_dry) | limestone, stone bricks; a little in cobblestone and the cut ends of logs |
| [rock_face_03](https://polyhaven.com/a/rock_face_03) | stone, dark stone, stone bricks; the relief of granite, diorite and andesite |
| [sand_01](https://polyhaven.com/a/sand_01) | clay |
| [sandstone_cracks](https://polyhaven.com/a/sandstone_cracks) | the grain of both sandstones |
| [snow_02](https://polyhaven.com/a/snow_02) | snow |
| [thatch_roof_angled](https://polyhaven.com/a/thatch_roof_angled) | thatch |
| [weathered_brown_planks](https://polyhaven.com/a/weathered_brown_planks) | oak planks, bleached for birch planks |
| [mossy_rock](https://polyhaven.com/a/mossy_rock) | not used so far |
| [stone_brick_wall_001](https://polyhaven.com/a/stone_brick_wall_001) | not used so far |

From [ambientCG](https://ambientcg.com), [CC0](https://docs.ambientcg.com/license/):

| Set | Used for |
| --- | --- |
| [Bark001](https://ambientcg.com/view?id=Bark001) | oak bark, rim of the cut oak, the scars in birch bark |
| [Foliage001](https://ambientcg.com/view?id=Foliage001) | not used so far |
| [Foliage002](https://ambientcg.com/view?id=Foliage002) | not used so far |
| [Foliage006](https://ambientcg.com/view?id=Foliage006) | not used so far |
| [Grass004](https://ambientcg.com/view?id=Grass004) | not used so far |
| [LeafSet016](https://ambientcg.com/view?id=LeafSet016) | oak leaves and boughs, forest floor |
| [LeafSet019](https://ambientcg.com/view?id=LeafSet019) | not used so far |
| [LeafSet024](https://ambientcg.com/view?id=LeafSet024) | petals of the poppy, forest floor |
| [LeafSet026](https://ambientcg.com/view?id=LeafSet026) | leaves of the dandelion |
| [LeafSet030](https://ambientcg.com/view?id=LeafSet030) | dead leaves, forest floor |
| [PineNeedles001](https://ambientcg.com/view?id=PineNeedles001) | not used so far |
| [LeafSet014](https://ambientcg.com/view?id=LeafSet014) | birch leaves and boughs, forest floor |

Five older scans that came with an earlier game of the owner, whose papers name them as CC0 from Poly Haven without the names of the
sets: `carpet` (moss), `flora4` (spruce bark), 1 and 7 (iron), 15 (the stains of leather).

One picture from that game is **no photograph**: `gen_redrock`, which its papers say was drawn by an image generator (Codex) for that game. The
beds and ledges of sandstone and red sandstone come from it; their grain comes from the photographs of sandstone_cracks.

Made by our own scripts, without a photograph: ice, obsidian, wool, the pores and folds of leather, straw, the dust on glass, all ores, the
crystals of granite, diorite and andesite, the rings of cut logs, birch bark, blades of grass, seed heads, spruce needles and boughs, ferns, dead bushes, twigs and the
blossoms. What has leaves, blades, straws or lumps is real geometry, drawn from above by [Blender](https://www.blender.org).

# Bodies of the people

Every body that has a human shape was made for this game. These are the things they are made with. The page Credits in the settings of the
game names them too (`src/content/credits.json`), and every build carries this whole file in `third-party-notices.txt`. How each body came about is
written beside its recipe in `tools/people/bodies/`.

| What | From | License | Where |
| --- | --- | --- | --- |
| Of the avatar kit 0.4.0: skeleton, limbs, animator, walk, run, stand, flinch | PlayDrop, `@playdrop/avatar-kit` | © 2026 PlayDrop Inc., [MIT for the bundled animation subset](../vendor/avatar-kit/LICENSE) ([scope](../vendor/README.md)) | `vendor/avatar-kit`, `src/actors/people` |
| The character builder that made the raw bodies of the levels 3, 4 and 5 | PlayDrop, "Character Studio" | the bodies belong to who makes them; the parts in them are named below | `tools/people/bodies` |
| Human shape, skin, eyes, teeth, lashes in level 5 | [MakeHuman](https://github.com/makehumancommunity/makehuman) | CC0 | player, second player, zombie |
| Zip hoodie [elvs_hooded_sweat_jacket1](http://www.makehumancommunity.org/node/1450), workwear trousers [elvs_jeans_straight_leg](http://www.makehumancommunity.org/node/1802), oxford shirt [elvs_male_shirt_untucked_bd1](http://www.makehumancommunity.org/node/1800) | Elvaerwyn, MakeHuman Community | [CC-BY](https://creativecommons.org/licenses/by/); refitted by PlayDrop, recoloured, cut and simplified by us | player, zombie |
| Cable knit [mindfront_knitted_sweater_01](http://www.makehumancommunity.org/node/660), laced shoes and boots from the pack [shoes02](https://static.makehumancommunity.org/assets/assetpacks/shoes02.html) | Mindfront, MakeHuman Community | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/); changed the same way | second player, zombie |
| Shape of the ears | [HUTUBS database](https://doi.org/10.14279/depositonce-8487), Fabian Brinkmann, Manoj Dinakaran, Robert Pelzer, Jan Joschka Wohlgemuth, Fabian Seipel, Daniel Voss, Peter Grosche, Stefan Weinzierl, TU Berlin, 2019 | [CC-BY 4.0](https://creativecommons.org/licenses/by/4.0/); cut out, remeshed, reshaped, mirrored and joined to the heads by PlayDrop | level 5 |
| Fields of body and head | [SOMA-X](https://huggingface.co/nvidia/SOMA-X), Copyright (c) 2026 NVIDIA CORPORATION & AFFILIATES, all rights reserved; [GNM v3](https://huggingface.co/google/gnm-v3), Copyright 2026 Google LLC | [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0), its text lies in `docs/licenses`; made symmetric, reduced and fitted to the skeleton and the heads by PlayDrop | level 5 |
| Muscle detail | [Human Base Meshes](https://www.blender.org/download/demo-files/), Dan Ulrich, Blender Studio | CC0 | level 5 |

The skins of level 1, the skeletons of every level, the rags of the zombie, the armor and the tools are drawn, carved and shaped by this
project's own code.

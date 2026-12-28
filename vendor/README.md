# Bundled animation code

The files in [avatar-kit/](avatar-kit/) are available under the [MIT License](avatar-kit/LICENSE).
This permission covers only the bundled subset described here. Other PlayDrop software, characters and
artwork have their own terms. See the [notice](avatar-kit/NOTICE) and [model credits](../docs/CREDITS.md).

`avatar-kit/` holds the part of `@playdrop/avatar-kit` 0.4.0 that the game uses: skeleton, limbs, animator and four motions (stand, walk,
run, flinch). It came from PlayDrop's template `gameplay_voxel_sandbox` as `playdrop-avatar-kit-0.4.0.tgz`, SHA-256
`e9560457cf7bf8aee71ee439c9d4f8c007a69a902c9072294d53cf6fecfad764`. The kit's own people, faces and pictures are left out: our bodies lie in
`src/actors/people/bodies`, and a game should carry only what it shows.

| File | Where it is from |
| --- | --- |
| `avatar-kit.chunk-KV6X5PPF.mjs`, `avatar-kit.chunk-NGJV2PT3.mjs` | The package, unchanged |
| `motions.mjs` | The class `ClipBank` and the standing legs, cut out of `avatar-kit.chunk-5ZFOPH7T.mjs`, and `readMotions` of ours |
| `motions.bin` | The motions as `createAvatarKit().createCharacter({ kind: "skin", skin: "nat", level: 1 }).motion.bank` holds them, turns in 16 bits. A length, a list in JSON, then for each motion the way of the hips and the turns of 20 joints at 30 frames a second |
| `index.mjs`, `index.d.ts`, `package.json` | Ours: they hand on what we use |

The kit itself works its motions out of a whole body at every start, with 1.6 MB of code. With them in a file it is 0.2 MB.
`package.json` names the folder as a file dependency; `tsconfig.json` and `vite.config.ts` point straight at it, so nothing in
`node_modules` is needed. It uses our own copy of three.

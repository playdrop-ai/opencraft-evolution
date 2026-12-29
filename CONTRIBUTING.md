# Contributing to OpenCraft Evolution

We welcome bug fixes, performance improvements and new content. Small pull requests are especially useful.
You can also help by [reporting a problem or proposing an idea](https://github.com/playdrop-ai/opencraft-evolution/issues/new/choose).
For a security concern, follow [SECURITY.md](SECURITY.md).

## Pick a starting point

| Change | Where to look | What helps us check it |
| --- | --- | --- |
| Fix a bug | [Simulation](src/sim), [controls](src/input), [shared worlds](src/net) | Steps that fail before the change and pass after it. For a save problem, try [the save tests](tests/sim-save.test.ts). |
| Improve performance | [Chunk meshing](src/world/mesher.ts), [lighting](src/world/light.ts), [renderers](src/render) | Before and after timings on the same hardware, seed, camera, resolution and graphics settings. |
| Add original content | [Recipes](src/content/recipes.ts), [items](src/content/items.ts), [blocks](src/content/blocks.ts), [creatures](src/content/creatures.ts) | How a player finds or crafts it, how it changes play and a test for the new behavior. |

For a larger feature, [open a proposal](https://github.com/playdrop-ai/opencraft-evolution/issues/new?template=content.yml) first so we can discuss how it fits.

## From a fork to a pull request

1. [Fork the repository](https://github.com/playdrop-ai/opencraft-evolution/fork). Follow the [local setup](README.md#run-it-on-your-computer), using your fork's clone URL. Create a branch with `git switch -c my-change`.
2. Reproduce the issue or try the idea in a local world. Keep the change focused. Run a single test file while you work, for example `npx vitest run tests/content-recipes.test.ts`.
3. Check the [architecture rules](docs/ARCHITECTURE.md#rules). The simulation, world and content modules have no dependency on three.js, the page or the selected look.
4. Build and test from the repository root. Some tests load the built game and server.

   ```sh
   npm run typecheck
   npm run build
   npm run server
   npm test
   ```

5. Commit the relevant files and push your branch to your fork with `git push -u origin HEAD`.
6. [Open a pull request](https://github.com/playdrop-ai/opencraft-evolution/compare) against `playdrop-ai/opencraft-evolution:main`. Choose **compare across forks** if needed. Describe the change from a player's point of view, what you tested and anything you could not check locally.

## Check the parts you changed

- **Visuals.** Try [all four looks](README.md#four-looks-one-world) in the same scene. Include before and after images if useful. The [parity test](tests/parity.test.ts) checks that the same inputs still produce the same simulation.
- **Multiplayer.** [Open two clients locally](README.md#local-multiplayer) and try the change as both host and guest. Leave invite links, room codes and account details out of public reports and screenshots.
- **Text.** Update the English and French sources and the [other language packs](src/ui/text/locales). Keep placeholders intact. Run `npx vitest run tests/ui-languages.test.ts` to check coverage.
- **Performance.** For simulation timing, run `node tools/ticks/run.mjs herd storm --seeds=7,42 --cold=0`. For rendering on a local WebGPU device with timestamp queries and Chrome, run `node tools/gpu-time.mjs --view forest --size 1600x900 --frames 120`. Repeat the same measurement on both branches and share the range you saw.

## Credit and community

Send original work or material whose license permits its use here. Name the source and license of any third-party material.
Please keep assets and names from other games out of contributions. The code is [MIT licensed](LICENSE).
We ask everyone to follow the [code of conduct](CODE_OF_CONDUCT.md).

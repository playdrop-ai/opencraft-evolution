# Contributing

Bug reports, ideas and changes are welcome.

**A bug.** Open an issue. Tell us the look, the device and the browser, what you did and what happened. The seed of the world
helps, if you know it. For a security problem read [SECURITY.md](SECURITY.md) instead.

**A change.**

1. For a large one, open an issue first, so that nobody works for nothing.
2. Set the project up as the [README](README.md#run-it-on-your-computer) says.
3. Keep the [rules of the code](docs/ARCHITECTURE.md#rules). `src/world`, `src/sim` and `src/content` never import three.js, never
   touch the page and never know which look is on screen.
4. If you change how something looks, look at it in all four looks. For a text change, update the English and French sources and the [other language packs](src/ui/text/locales). Keep placeholders intact. Run `npx vitest run tests/ui-languages.test.ts` to check coverage.
5. Run `npm run typecheck` and `npm test`. While you work, `npx vitest run tests/content-recipes.test.ts` runs a single file.
6. Open a pull request against `main` and say what changes for a player. The same checks run there by themselves.

**Whose work.** Send only work of your own, or work whose license allows it, and name the source. Please do not send blocks,
creatures, textures, sounds or names from other games. What you send is published under the [MIT license](LICENSE).

**Tone.** Be kind and speak about the work, not about the person.

import { App } from "./app/app";
import { startPlatform } from "./platform";

// The host first: it wants an answer within seconds, and what it says decides the language, the sound and the corners.
let app: App | null = null;
const platform = startPlatform({ calm: () => app?.atEase ?? false });
await platform.scriptReady;
app = new App(document.querySelector<HTMLCanvasElement>("#game")!, document.querySelector<HTMLElement>("#ui")!, platform);
if (import.meta.env.DEV || app.opening.debug) Object.assign(window, { __game: app });

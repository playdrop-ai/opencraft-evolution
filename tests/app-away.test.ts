/** The page goes away: the app passes the platform's word on to whatever visit it is in just then. Run on a stand-in for the page. */
import "./stand-in-page";
import { expect, it } from "vitest";
import { App } from "../src/app/app";
import { Signal } from "../src/platform/signal";

it("a page that goes away sends the last of the visit it is in, and of no earlier one", () => {
  const none = () => new Signal<never>(), onAway = new Signal<void>(), sent: string[] = [], a = Object.create(App.prototype);
  const visit = (name: string) => ({ sendRest: () => { sent.push(name); } });
  const host = { corners: {}, onSession: none(), onPause: none(), onResume: none(), onAudio: none(), onLanguage: none(), onCorners: none(), onWho: none() };
  Object.assign(a, { actors: { people: { wardrobe: { profiles: {} } } }, friends: { play: null }, ui: { setCorners() {} }, platform: { saves: { status: { state: "none" }, onStatus: none(), onWorlds: none() }, onAway, onSdk: none(), hosted: true, host } });
  a.listen(); onAway.emit(); expect(sent).toEqual([]);
  a.friends.play = visit("first"); onAway.emit(); a.friends.play = visit("second"); onAway.emit(); expect(sent).toEqual(["first", "second"]);
});

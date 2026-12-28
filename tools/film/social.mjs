/** Finish the two social exports with the store's hero. PlayDrop itself gets clean cuts without a card. */
import assert from "node:assert/strict";
import { readFile, rename, rm, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative, resolve, sep } from "node:path";
import { chromium } from "playwright-core";
import { QUIET } from "../quiet.mjs";
import { ffmpeg, probe } from "./lib/ff.mjs";
import { REPO } from "./lib/print.mjs";
import { YOUTUBE } from "./lib/cut.mjs";

const exportsByName = {
  youtube: { film: "launch", name: "YouTube", hero: "landscape", width: 1920, height: 1080, source: 3000, at: 2940, fade: 30, frames: 3240 },
  short: { film: "launch-tall", name: "Short", hero: "portrait", width: 1080, height: 1920, source: 864, at: 822, fade: 15, frames: 930 },
};

async function card({ width, height, hero }, path) {
  const art = await readFile(join(REPO, "listing", `hero-${hero}.png`), "base64");
  const browser = await chromium.launch({ channel: "chrome", args: [QUIET, "--force-color-profile=srgb"] });
  try {
    const page = await browser.newPage({ viewport: { width, height } });
    await page.setContent(`<!doctype html><meta charset="utf-8"><style>
      body { margin:0; color:white; text-align:center; font:800 56px/1.2 system-ui,sans-serif; letter-spacing:-1.5px }
      img { width:100%; height:100%; position:absolute; inset:0 }
      main { position:absolute; inset:785px 0 0; background:linear-gradient(transparent,rgba(0,0,0,.8)) }
      section { margin:0 auto 20px; display:flex; align-items:center; gap:28px; width:fit-content;
        color:#1d172e; background:white; border-radius:98px; padding:12px 12px 12px 40px;
        box-shadow:0 8px 16px #000c,0 0 36px #000a; font-size:74px; letter-spacing:-2.5px }
      strong { text-shadow:0 5px 7px black,0 2px 18px black,0 0 25px black }
      svg { width:96px; height:96px }
      @media (orientation: portrait) {
        main { top:1140px; padding-right:54px }
        section { font-size:84px }
        strong { font-size:59px }
      }
    </style>
    <img alt="" src="data:image/png;base64,${art}">
    <main><section>playdrop.ai<svg viewBox="0 0 96 96" aria-hidden="true">
      <circle cx="48" cy="48" r="48" fill="#9D55F8"/>
      <path d="M26 48H70 M50 28L70 48L50 68" fill="none" stroke="white" stroke-width="9" stroke-linecap="round" stroke-linejoin="round"/>
    </svg></section><strong>Play free · No download</strong></main>`);
    await page.evaluate(async () => { await document.fonts.ready; await document.images[0].decode(); });
    await page.screenshot({ path });
  } finally { await browser.close(); }
}

async function finish(edition, folder, preview) {
  const { film, width, height, name, at, fade, frames, source } = edition;
  const raw = join(folder, film, `${film}-en-youtube.mp4`);
  const base = join(folder, `OpenCraft-Evolution-${name}`), image = base + ".png", tmp = base + ".new.mp4";
  await mkdir(folder, { recursive: true });
  await card(edition, image);
  if (preview) return;
  const input = await probe(raw, false);
  assert.deepEqual([input.width, input.height, input.fps, input.frames], [width, height, 60, source], "unexpected source cut");
  // A staircase advances from the lower left in 64-pixel steps. Unlike a dissolve it never
  // superimposes the address and title over the last line of gameplay text.
  const edge = "(floor((H-1-Y)/64)+0.35*floor(X/64)+0.5)/(ceil(H/64)+0.35*ceil(W/64))";
  const filter = [
    "[0:v]fps=60,format=yuv444p,settb=1/60,setpts=N[game]",
    "[1:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv444p,settb=1/60,setpts=N[card]",
    `[game][card]xfade=transition=custom:expr='if(lt(${edge},1-P),B,A)':duration=${fade / 60}:offset=${at / 60},format=yuv420p[v]`,
  ].join(";");
  try {
    await ffmpeg(["-threads", "4", "-i", raw, "-loop", "1", "-framerate", "60", "-i", image,
      "-filter_complex_threads", "3", "-filter_complex", filter, "-map", "[v]", "-map", "0:a:0",
      "-af", "apad", "-t", String(frames / 60), "-c:a", "aac", "-b:a", String(YOUTUBE.audio), "-ar", "48000",
      "-c:v", "libx264", "-threads", "5", "-profile:v", "high", "-level:v", "4.2", "-preset", "medium",
      "-crf", "14", "-maxrate", String(YOUTUBE.peak), "-bufsize", "62500000", "-flags", "+cgop", "-g", "30",
      "-colorspace", "bt709", "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
      "-video_track_timescale", "15360", "-movflags", "+faststart", tmp]);
    const result = await probe(tmp);
    assert.deepEqual([result.width, result.height, result.fps, result.frames], [width, height, 60, frames]);
    assert(result.worstTimeError < 0.001 && Math.abs(result.sound.seconds - frames / 60) < 0.025);
    await rename(tmp, base + ".mp4");
    console.log(name, result);
  } finally { await rm(tmp, { force: true }); }
}

const [edition, mode] = process.argv.slice(2);
assert(Object.hasOwn(exportsByName, edition) && (!mode || mode === "--preview"), "node tools/film/social.mjs youtube|short [--preview]");
const folder = resolve(process.env.OC_FILM_DIR ?? join(tmpdir(), "opencraft-film"));
assert(relative(REPO, folder).split(sep)[0] === "..", "Keep the exports outside the checkout");
await finish(exportsByName[edition], folder, mode === "--preview");

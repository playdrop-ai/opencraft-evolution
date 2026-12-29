/**
 * Everything that talks to ffmpeg. Frames travel as raw RGBA through pipes, one buffer for each frame, so what arrives is
 * counted and compared here and never guessed from a file.
 */
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";

const quiet = ["-hide_banner", "-loglevel", "error", "-nostdin"];
/** For takes: H.264 in RGB at quality 0 keeps every bit and is written in a few milliseconds a frame. */
export const TAKE = ["-c:v", "libx264rgb", "-qp", "0", "-preset", "ultrafast", "-g", "60", "-bf", "0", "-pix_fmt", "bgr0", "-video_track_timescale", "15360"];

/** Smaller colour takes for limited scratch space. No subsampling until delivery.
 * The peak and buffer limit the working set even in fast, detailed scenes. */
export const COMPACT = ["-c:v", "libx264rgb", "-crf", "11", "-preset", "fast", "-maxrate", "64M", "-bufsize", "16M",
  "-threads", "4", "-g", "60", "-bf", "0", "-pix_fmt", "bgr0", "-video_track_timescale", "15360"];

function start(args, stdio) {
  const child = spawn("nice", ["-n", "10", "ffmpeg", ...quiet, ...args], { stdio });
  let errors = "";
  child.stderr.on("data", (d) => { errors += d; });
  child.done = once(child, "close").then(([code]) => { if (code !== 0) throw new Error(`ffmpeg ended with ${code}: ${errors.trim() || args.join(" ")}`); });
  child.done.catch(() => undefined);
  return child;
}

/** Runs one ffmpeg command to its end. */
export const ffmpeg = (args) => start(["-y", ...args], ["ignore", "ignore", "pipe"]).done;

/** Takes raw RGBA frames one after the other. `outputs` are ffmpeg arguments; the default is one lossless file. */
export class FrameWriter {
  constructor({ file, size: [w, h], fps, inputs = [], outputs }) {
    this.bytes = w * h * 4; this.frames = 0;
    this.child = start(["-y", "-f", "rawvideo", "-pix_fmt", "rgba", "-s", `${w}x${h}`, "-r", String(fps), "-i", "pipe:0", ...inputs, ...(outputs ?? [...TAKE, file])], ["pipe", "ignore", "pipe"]);
    this.child.stdin.on("error", () => undefined);   // the reason is in `done`
  }
  async write(frame) {
    if (frame.length !== this.bytes) throw new Error(`A frame of ${frame.length} bytes instead of ${this.bytes}`);
    this.frames++;
    if (!this.child.stdin.write(frame)) await Promise.race([once(this.child.stdin, "drain"), this.child.done.then(() => { throw new Error("ffmpeg stopped early"); })]);
  }
  async end() { this.child.stdin.end(); await this.child.done; return this.frames; }
}

// FFmpeg 9 dropped -vsync. Some older installations only understand
// that spelling. Probe once, on the first read, before opening any pipes.
let timing;
function passthrough() {
  if (!timing) {
    const mode = ["-fps_mode", "passthrough"];
    const check = spawnSync("ffmpeg", [...quiet, ...mode, "-version"], { stdio: "ignore" });
    if (check.error) throw check.error;
    timing = check.status === 0 ? mode : ["-vsync", "0"];
  }
  return timing;
}

/** Gives the frames of a file back, raw and in order, from frame `from` on. */
export class FrameReader {
  constructor({ file, size: [w, h], fps, from = 0 }) {
    this.bytes = w * h * 4; this.parts = []; this.held = 0; this.at = from; this.file = file;
    // ffmpeg decodes from the last whole picture and drops what comes before the time. Half a frame early rules out rounding.
    const seek = from > 0 ? ["-ss", ((from - 0.5) / fps).toFixed(6)] : [];
    this.child = start([...seek, "-i", file, ...passthrough(), "-f", "rawvideo", "-pix_fmt", "rgba", "pipe:1"], ["ignore", "pipe", "pipe"]);
    this.source = this.child.stdout[Symbol.asyncIterator]();
  }
  /** The next frame, or null after the last one. */
  async next() {
    while (this.held < this.bytes) {
      const { value, done } = await this.source.next();
      if (done) { await this.child.done; if (this.held) throw new Error(`${this.file} ends inside a frame`); return null; }
      this.parts.push(value); this.held += value.length;
    }
    const all = this.parts.length === 1 ? this.parts[0] : Buffer.concat(this.parts, this.held), rest = all.subarray(this.bytes);
    this.parts = rest.length ? [rest] : []; this.held = rest.length; this.at++;
    return all.subarray(0, this.bytes);
  }
  async close() { this.child.stdout.destroy(); this.child.kill("SIGKILL"); await this.child.done.catch(() => undefined); }
}

/** Compact RGB changes pixel values. Fingerprint the decoded frames in exactly
 * the RGBA format used by FrameReader, without piping whole images through JS. */
export async function decodedSha1(file, frames) {
  const child = start(["-threads", "4", "-i", file, ...passthrough(), "-pix_fmt", "rgba", "-f", "framehash", "-hash", "SHA160", "pipe:1"], ["ignore", "pipe", "pipe"]);
  let output = "";
  for await (const chunk of child.stdout) output += chunk;
  await child.done;
  const hashes = output.split("\n").filter((line) => line && !line.startsWith("#")).map((line) => line.split(",").at(-1).trim());
  if (hashes.length !== frames || hashes.some((h) => !/^[a-f0-9]{40}$/.test(h))) throw new Error(`Cannot verify ${frames} decoded frames of ${file}`);
  return hashes;
}

/** What a finished file really holds: frames counted by decoding them (or only their packets), and the times of all. */
export async function probe(file, decode = true) {
  const run = async (args) => {
    const child = spawn("nice", ["-n", "10", "ffprobe", "-v", "error", "-of", "json", ...args, file], { stdio: ["ignore", "pipe", "pipe"] });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; }); child.stderr.on("data", (d) => { err += d; });
    const [code] = await once(child, "close");
    if (code !== 0) throw new Error(`ffprobe: ${err.trim()}`);
    return JSON.parse(out);
  };
  const { streams, format } = await run(["-show_streams", "-show_format"]), has = (type) => streams.find((s) => s.codec_type === type), v = has("video"), a = has("audio");
  const report = { file, seconds: Number(format.duration), megabytes: Math.round(Number(format.size) / 10485.76) / 100 };
  if (v) {
    const { packets } = await run(["-select_streams", "v:0", "-show_entries", "packet=pts"]), counted = decode ? (await run(["-select_streams", "v:0", "-count_frames", "-show_entries", "stream=nb_read_frames"])).streams[0].nb_read_frames : packets.length;
    const [tn, td] = v.time_base.split("/").map(Number), times = packets.map((p) => (p.pts * tn) / td).sort((x, y) => x - y), [rn, rd] = v.r_frame_rate.split("/").map(Number), step = rd / rn;
    // Largest distance between the time of a frame and where that frame belongs.
    let worst = 0;
    times.forEach((t, i) => { worst = Math.max(worst, Math.abs(t - times[0] - i * step)); });
    Object.assign(report, { codec: v.codec_name, profile: v.profile, level: v.level, pixels: v.pix_fmt, width: v.width, height: v.height, fps: rn / rd, frames: Number(counted), firstTime: times[0], worstTimeError: worst });
  }
  if (a) Object.assign(report, { sound: { codec: a.codec_name, rate: Number(a.sample_rate), channels: a.channels, seconds: Number(a.duration), start: Number(a.start_time) } });
  return report;
}

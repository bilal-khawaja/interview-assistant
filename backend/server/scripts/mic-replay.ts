/**
 * Plays a YouTube video's audio into the live-microphone path as if someone were speaking, against
 * the real Deepgram. It exercises what a fake socket cannot: Flux turns, interim text, and PCM input.
 *
 *   bun run scripts/mic-replay.ts [url] [--seconds 60] [--model flux-general-en|nova-3] [--speed 1]
 *
 * The audio is fetched and decoded to 16 kHz mono PCM once (needs ffmpeg: FFMPEG env var or PATH) and
 * cached under spool/mic-replay. Chunks of 100 ms are then pushed every 100 ms / speed, like a microphone.
 * Costs Deepgram minutes roughly equal to --seconds. Exits 1 if no final segment came back.
 */
import { mkdir } from "node:fs/promises";
import { parseArgs } from "node:util";
import { Innertube } from "youtubei.js";
import { env } from "../src/env";
import { LIVE_BYTES_PER_SECOND, LiveAudioSource } from "../src/producer/live-audio";
import { downloadInRanges, parseVideoId } from "../src/producer/youtube";

const { values, positionals } = parseArgs({
  args: Bun.argv.slice(2),
  allowPositionals: true,
  options: {
    seconds: { type: "string", default: "60" },
    model: { type: "string", default: env.DEEPGRAM_LIVE_MODEL },
    speed: { type: "string", default: "1" },
  },
});

if (!env.DEEPGRAM_API_KEY) {
  console.error("DEEPGRAM_API_KEY is not set");
  process.exit(1);
}
const seconds = Number(values.seconds);
const speed = Number(values.speed);
const model = values.model!;
const url = positionals[0] ?? env.YOUTUBE_URL;
const videoId = parseVideoId(url);
const ffmpeg = process.env.FFMPEG || "ffmpeg";
const cacheFile = `spool/mic-replay/${videoId}-${seconds}s.pcm`;

const PROFILES = [
  { name: "VISIONOS", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 15_7_3) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15" },
  { name: "IOS", userAgent: "com.google.ios.youtube/20.11.6 (iPhone16,2; U; CPU iOS 18_1_0 like Mac OS X;)" },
] as const;

async function fetchPcm(): Promise<Uint8Array> {
  const cached = Bun.file(cacheFile);
  if (await cached.exists()) {
    console.log(`using cached ${cacheFile}`);
    return new Uint8Array(await cached.arrayBuffer());
  }
  const youtube = await Innertube.create({ retrieve_player: true });
  let lastError: unknown;
  for (const profile of PROFILES) {
    try {
      const info = await youtube.getBasicInfo(videoId, { client: profile.name });
      const format = info.chooseFormat({ type: "audio", quality: "best" });
      if (!format.content_length) throw new Error("audio format has no content length");
      const bytesPerSecond = Math.max(1, Math.round((format.bitrate ?? 128_000) / 8));
      // A little extra so the decoded audio is not short of --seconds.
      const maxBytes = Math.min(format.content_length, bytesPerSecond * (seconds + 10));
      const audioUrl = await format.decipher(youtube.session.player);
      const abort = new AbortController();
      const proc = Bun.spawn(
        [ffmpeg, "-loglevel", "error", "-i", "pipe:0", "-t", String(seconds), "-f", "s16le", "-ar", "16000", "-ac", "1", "pipe:1"],
        { stdin: "pipe", stdout: "pipe", stderr: "inherit" },
      );
      const out = new Response(proc.stdout).arrayBuffer();
      const feeding = (async () => {
        try {
          for await (const chunk of downloadInRanges({ url: audioUrl, userAgent: profile.userAgent, contentLength: format.content_length!, maxBytes, signal: abort.signal })) {
            proc.stdin.write(chunk);
          }
        } finally {
          proc.stdin.end();
        }
      })();
      await feeding;
      const pcm = new Uint8Array(await out);
      if (pcm.length === 0) throw new Error("ffmpeg produced no audio");
      await mkdir("spool/mic-replay", { recursive: true });
      await Bun.write(cacheFile, pcm);
      return pcm;
    } catch (error) {
      lastError = error;
      console.error(`${profile.name} failed: ${error instanceof Error ? error.message : error}`);
    }
  }
  throw lastError;
}

const pcm = await fetchPcm();
console.log(`audio ${(pcm.length / LIVE_BYTES_PER_SECOND).toFixed(1)}s, model ${model}, speed ${speed}x`);

const t0 = Date.now();
const stamp = () => `${((Date.now() - t0) / 1000).toFixed(1).padStart(5)}s`;
let interims = 0;
let lastInterim = "";
const finals: { text: string; startMs: number; endMs: number; atMs: number }[] = [];

const source = new LiveAudioSource({
  baseMs: 0,
  idleTimeoutMs: 0,
  deepgram: {
    apiKey: env.DEEPGRAM_API_KEY,
    model,
    interim: true,
    onInterim: (interim) => {
      interims++;
      lastInterim = interim.text;
      console.log(`${stamp()} ~ ${interim.text}`);
    },
  },
});

const abort = new AbortController();
process.on("SIGINT", () => abort.abort());

const CHUNK = LIVE_BYTES_PER_SECOND / 10;
const pusher = (async () => {
  for (let at = 0; at < pcm.length && !abort.signal.aborted; at += CHUNK) {
    source.push(pcm.subarray(at, Math.min(at + CHUNK, pcm.length)));
    await Bun.sleep(100 / speed);
  }
  // Let the last words settle before closing the stream.
  await Bun.sleep(2_000);
  source.end();
})();

try {
  for await (const segment of source.stream(abort.signal)) {
    if (segment.source === "gap") {
      console.log(`${stamp()} GAP ${segment.startMs}-${segment.endMs}ms`);
      continue;
    }
    finals.push({ text: segment.text, startMs: segment.startMs, endMs: segment.endMs, atMs: Date.now() - t0 });
    console.log(`${stamp()} = [${segment.startMs}-${segment.endMs}ms] ${segment.speakerKey ?? "-"} ${segment.text}`);
  }
} catch (error) {
  console.error(`stream failed: ${error instanceof Error ? error.message : error}`);
}
await pusher;

const ordered = finals.every((f, i) => i === 0 || f.startMs >= finals[i - 1]!.startMs);
const lagMs = finals.map((f) => f.atMs - f.endMs / speed);
console.log("\n--- summary");
console.log(`final segments: ${finals.length}`);
console.log(`interim updates: ${interims}${interims === 0 ? " (none arrived)" : ""}`);
console.log(`segments in time order: ${ordered}`);
if (lagMs.length) console.log(`final lag after speech end: median ${Math.round(lagMs.sort((a, b) => a - b)[Math.floor(lagMs.length / 2)]!)} ms`);
if (lastInterim && !finals.some((f) => f.text.includes(lastInterim.slice(0, 12)))) console.log(`last interim never finalized: "${lastInterim}"`);
process.exit(finals.length > 0 ? 0 : 1);

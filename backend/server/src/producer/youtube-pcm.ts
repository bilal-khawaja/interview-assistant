import { rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Innertube } from "youtubei.js";
import { LIVE_BYTES_PER_SECOND } from "./live-audio";
import { CLIENT_PROFILES, downloadInRanges, parseVideoId, resolveAudio } from "./youtube";

export type YoutubePcmOptions = {
  url: string;
  maxSeconds: number;
  signal: AbortSignal;
  /** Path of the ffmpeg binary. Defaults to "ffmpeg" on PATH. */
  ffmpeg?: string;
};

const CHUNK_BYTES = LIVE_BYTES_PER_SECOND / 10; // 100 ms

/**
 * A YouTube video's audio as a microphone would deliver it: 16 kHz mono 16-bit PCM in 100 ms chunks,
 * one chunk per 100 ms of wall clock time. For trying the live-microphone path (Flux, partial text)
 * with a recording; the download itself is much faster than speech, so the pacing is done here.
 */
export async function* youtubeAsMicrophone(options: YoutubePcmOptions): AsyncGenerator<Uint8Array> {
  const videoId = parseVideoId(options.url);
  const youtube = await Innertube.create({ retrieve_player: true });
  const abort = new AbortController();
  const stop = () => abort.abort();
  options.signal.addEventListener("abort", stop, { once: true });

  let lastError: unknown;
  for (const profile of CLIENT_PROFILES) {
    let proc: ReturnType<typeof Bun.spawn> | undefined;
    let file: string | undefined;
    try {
      const audio = await resolveAudio(youtube, videoId, profile);
      const maxBytes = Math.min(audio.contentLength, audio.bytesPerSecond * (options.maxSeconds + 10));
      // Downloaded first and decoded from a file: ffmpeg closes a pipe as soon as it has enough audio,
      // and a write to it then fails in a way that cannot be caught where it is written.
      const parts: Uint8Array[] = [];
      for await (const chunk of downloadInRanges({
        url: audio.url,
        userAgent: audio.userAgent,
        contentLength: audio.contentLength,
        maxBytes,
        signal: abort.signal,
      })) {
        parts.push(chunk);
      }
      if (abort.signal.aborted) return;
      file = join(tmpdir(), `yt-mic-${videoId}-${crypto.randomUUID()}.bin`);
      await Bun.write(file, new Blob(parts as BlobPart[]));
      proc = Bun.spawn(
        [options.ffmpeg || "ffmpeg", "-loglevel", "error", "-i", file, "-t", String(options.maxSeconds), "-f", "s16le", "-ar", "16000", "-ac", "1", "pipe:1"],
        { stdin: "ignore", stdout: "pipe", stderr: "inherit" },
      );

      const startedAt = Date.now();
      let sent = 0;
      let pending = new Uint8Array(0);
      for await (const part of proc.stdout as ReadableStream<Uint8Array>) {
        const joined = new Uint8Array(pending.length + part.length);
        joined.set(pending);
        joined.set(part, pending.length);
        let at = 0;
        for (; at + CHUNK_BYTES <= joined.length; at += CHUNK_BYTES) {
          const wait = startedAt + (sent / LIVE_BYTES_PER_SECOND) * 1000 - Date.now();
          if (wait > 0) await Bun.sleep(wait);
          if (abort.signal.aborted) return;
          yield joined.subarray(at, at + CHUNK_BYTES);
          sent += CHUNK_BYTES;
        }
        pending = joined.subarray(at);
      }
      if (pending.length > 0 && !abort.signal.aborted) yield pending;
      return;
    } catch (error) {
      if (abort.signal.aborted) return;
      lastError = error;
    } finally {
      proc?.kill();
      if (file) await rm(file, { force: true }).catch(() => undefined);
      options.signal.removeEventListener("abort", stop);
      abort.abort();
    }
  }
  throw lastError instanceof Error ? lastError : new Error("could not read the video's audio");
}

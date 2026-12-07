import { createHash, randomUUID } from "node:crypto";
import { mkdir, stat, rm } from "node:fs/promises";
import path from "node:path";
import { allowedMedia, storage } from "./db";
import { probeHardwareEncoder } from "./encoder";
import { command } from "./media";
import { createTaskLimiter } from "./media-jobs";
import { createProxyCache } from "./proxy-cache";

const megabytes = Number(process.env.VIBE_PROXY_CACHE_MB ?? 2048);
const shared = globalThis as typeof globalThis & {
  vibeProxyCache?: ReturnType<typeof createProxyCache>;
};
const proxyCache = (shared.vibeProxyCache ??= createProxyCache(
  path.join(storage, "cache", "proxies"),
  (Number.isFinite(megabytes) && megabytes > 0 ? megabytes : 2048) *
    1024 *
    1024,
));

const run = createTaskLimiter(1);
const jobs = new Map<string, Promise<string>>();
async function identity(input: string) {
  if (!path.isAbsolute(input) || !allowedMedia(path.resolve(input)))
    throw new Error("Media not registered");
  const file = path.resolve(input);
  const info = await stat(file);
  if (!info.isFile()) throw new Error("Not a media file");
  const key = createHash("sha256")
    .update(JSON.stringify([file, info.size, info.mtimeMs, "preview-v2_540p"]))
    .digest("hex");
  return {
    file,
    key,
    output: path.join(storage, "cache", "proxies", key + ".mp4"),
  };
}

export async function cachedProxy(input: string) {
  const entry = await identity(input);
  return proxyCache.use(entry.output);
}

function proxyVideoArgs(encoder: string): string[] {
  if (encoder === "h264_nvenc") {
    return [
      "-c:v",
      "h264_nvenc",
      "-preset",
      "p4",
      "-cq",
      "24",
      "-g",
      "12",
      "-pix_fmt",
      "yuv420p",
    ];
  }
  if (encoder === "h264_videotoolbox") {
    return [
      "-c:v",
      "h264_videotoolbox",
      "-b:v",
      "2500k",
      "-g",
      "12",
      "-pix_fmt",
      "yuv420p",
    ];
  }
  return [
    "-c:v",
    "libx264",
    "-preset",
    "veryfast",
    "-crf",
    "24",
    "-threads",
    "2",
    "-g",
    "12",
    "-pix_fmt",
    "yuv420p",
  ];
}

async function encodeProxy(input: string, output: string, encoder: string) {
  await command(
    "ffmpeg",
    [
      "-v",
      "error",
      "-y",
      "-i",
      input,
      "-map",
      "0:v:0",
      "-map",
      "0:a:0?",
      "-sn",
      "-dn",
      "-vf",
      "scale=w='if(gt(min(iw,ih),540),if(gt(iw,ih),-2,540),trunc(iw/2)*2)':h='if(gt(min(iw,ih),540),if(gt(iw,ih),540,-2),trunc(ih/2)*2)'",
      ...proxyVideoArgs(encoder),
      "-c:a",
      "aac",
      "-b:a",
      "128k",
      "-ac",
      "2",
      "-movflags",
      "+faststart",
      output,
    ],
    "background",
  );
}

export async function createProxy(input: string): Promise<string> {
  const entry = await identity(input);
  const pending = jobs.get(entry.key);
  if (pending) return pending;
  const job = run(async () => {
    let cached = false;
    try {
      await proxyCache.use(entry.output);
      cached = true;
    } catch {}
    if (cached) {
      await proxyCache.prune();
      return proxyUrl(entry.file, entry.key);
    }
    await mkdir(path.dirname(entry.output), { recursive: true });
    const temporary = entry.output + "." + randomUUID() + ".mp4";
    try {
      const hardware = (await probeHardwareEncoder()).encoder;
      try {
        await encodeProxy(entry.file, temporary, hardware ?? "libx264");
      } catch (err) {
        if (!hardware) throw err;
        await rm(temporary, { force: true });
        await encodeProxy(entry.file, temporary, "libx264");
      }
      // Never publish a proxy if the original changed while it was encoding.
      if ((await identity(input)).key !== entry.key)
        throw new Error("Source changed; retry proxy");
      await proxyCache.publish(temporary, entry.output);
      return proxyUrl(entry.file, entry.key);
    } finally {
      await rm(temporary, { force: true });
    }
  });
  jobs.set(entry.key, job);
  try {
    return await job;
  } finally {
    jobs.delete(entry.key);
  }
}

function proxyUrl(file: string, key: string) {
  return `/api/media/stream?path=${encodeURIComponent(file)}&proxy=1&v=${key}`;
}

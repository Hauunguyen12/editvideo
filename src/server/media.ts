import { spawn } from "node:child_process";
import { stat, mkdir, access } from "node:fs/promises";
import { mediaScheduler, MediaJobKind } from "./media-jobs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { registerMedia, storage } from "./db";
import type { MediaAsset } from "@/types/timeline";
export function command(
  bin: string,
  args: string[],
  kind: MediaJobKind = "interactive",
  captureStderr = false,
): Promise<string> {
  return mediaScheduler.run(
    kind,
    () =>
      new Promise<string>((resolve, reject) => {
        const child = spawn(bin, args, { windowsHide: true });
        let out = "",
          err = "";
        child.stdout.on("data", (d) => (out += d));
        child.stderr.on("data", (d) => {
          err += d;
          if (!captureStderr) err = err.slice(-2500);
        });
        child.on("error", reject);
        child.on("close", (code) =>
          code === 0
            ? resolve(captureStderr ? err : out)
            : reject(new Error(err.slice(-2500) || `${bin} failed`)),
        );
      }),
  );
}
export async function probe(
  input: string,
  register = true,
): Promise<MediaAsset> {
  if (!path.isAbsolute(input))
    throw new Error("Enter an absolute local file path");
  const p = path.resolve(input),
    s = await stat(p);
  if (!s.isFile()) throw new Error("Not a media file");
  const data = JSON.parse(
    await command("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      p,
    ]),
  );
  const v = data.streams.find(
      (s: { codec_type: string }) => s.codec_type === "video",
    ),
    a = data.streams.find(
      (s: { codec_type: string }) => s.codec_type === "audio",
    );
  const image =
    !!v &&
    [".png", ".jpg", ".jpeg", ".webp", ".bmp"].includes(
      path.extname(p).toLowerCase(),
    );
  const duration = image ? 5 : Number(data.format.duration);
  if ((!v && !a) || !Number.isFinite(duration) || duration <= 0)
    throw new Error("Unsupported media");
  const hash = createHash("sha256")
    .update(p + s.mtimeMs)
    .digest("hex");
  let thumbnailUrl: string | undefined;
  if (v) {
    await mkdir(path.join(storage, "cache"), { recursive: true });
    const thumbnail = path.join(storage, "cache", `${hash}.webp`);
    try {
      await access(thumbnail);
    } catch {
      await command("ffmpeg", [
        "-y",
        "-ss",
        "0",
        "-i",
        p,
        "-frames:v",
        "1",
        "-vf",
        "scale=180:180:force_original_aspect_ratio=decrease",
        thumbnail,
      ]);
    }
    thumbnailUrl = `/api/media/thumbnail?id=${hash}`;
  }
  if (register) registerMedia(p);
  const rates = (v?.avg_frame_rate ?? "30/1").split("/").map(Number);
  return {
    id: randomUUID(),
    name: path.basename(p),
    localPath: p,
    type: image ? "image" : v ? "video" : "audio",
    tag: v ? "BODY" : "VO",
    duration,
    width: v?.width,
    height: v?.height,
    fps: image ? undefined : v ? rates[0] / rates[1] : undefined,
    audioChannels: a?.channels,
    thumbnailUrl,
  };
}

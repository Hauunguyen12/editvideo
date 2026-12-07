import { spawn } from "node:child_process";
import { stat, mkdir, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";
import { storage, allowedMedia } from "./db";
import { command } from "./media";
import { runMediaTask } from "./media-jobs";
export interface WaveformData {
  step: number;
  duration: number;
  peaks: number[];
  rms: number[];
  hasAudio: boolean;
}
const jobs = new Map<string, Promise<WaveformData>>();
export async function waveform(input: string): Promise<WaveformData> {
  const file = path.resolve(input);
  if (!allowedMedia(file)) throw new Error("Media not registered");
  const info = await stat(file),
    key = createHash("sha256")
      .update(file + info.size + info.mtimeMs + "wave-v2")
      .digest("hex");
  if (jobs.has(key)) return jobs.get(key)!;
  const job = (async () => {
    const dir = path.join(storage, "cache"),
      cached = path.join(dir, key + ".wave.json");
    try {
      return JSON.parse(await readFile(cached, "utf8")) as WaveformData;
    } catch {}
    const streams = JSON.parse(
      await command("ffprobe", [
        "-v",
        "error",
        "-select_streams",
        "a:0",
        "-show_entries",
        "stream=channels",
        "-of",
        "json",
        file,
      ]),
    );
    if (!streams.streams.length)
      return { step: 0.02, duration: 0, peaks: [], rms: [], hasAudio: false };
    const channels = streams.streams[0].channels === 1 ? 1 : 2;
    const result = await runMediaTask(
      () =>
        new Promise<WaveformData>((resolve, reject) => {
          const child = spawn(
            "ffmpeg",
            [
              "-v",
              "error",
              "-i",
              file,
              "-map",
              "0:a:0",
              "-vn",
              "-ac",
              String(channels),
              "-ar",
              "8000",
              "-f",
              "s16le",
              "pipe:1",
            ],
            { windowsHide: true },
          );
          const peaks: number[] = [],
            rms: number[] = [];
          let odd: Buffer = Buffer.alloc(0);
          let count = 0,
            max = 0,
            sum = 0,
            total = 0,
            error = "";
          const flush = () => {
            if (!count) return;
            peaks.push(Math.round(max * 100000) / 100000);
            rms.push(Math.round(Math.sqrt(sum / count) * 100000) / 100000);
            count = 0;
            max = 0;
            sum = 0;
          };
          child.stdout.on("data", (chunk: Buffer) => {
            const data = odd.length ? Buffer.concat([odd, chunk]) : chunk;
            const bytes = channels * 2,
              size = data.length - (data.length % bytes);
            for (let i = 0; i < size; i += bytes) {
              let power = 0;
              for (let channel = 0; channel < channels; channel++) {
                const value = Math.abs(
                  data.readInt16LE(i + channel * 2) / 32768,
                );
                max = Math.max(max, value);
                power += value * value;
              }
              sum += power / channels;
              total++;
              if (++count === 160) flush();
            }
            odd = data.subarray(size);
          });
          child.stderr.on("data", (d) => (error = (error + d).slice(-1000)));
          child.on("error", reject);
          child.on("close", (code) => {
            if (code !== 0) {
              reject(new Error(error || "Audio analysis failed"));
              return;
            }
            flush();
            resolve({
              step: 0.02,
              duration: total / 8000,
              peaks,
              rms,
              hasAudio: true,
            });
          });
        }),
    );
    await mkdir(dir, { recursive: true });
    await writeFile(cached, JSON.stringify(result));
    return result;
  })();
  jobs.set(key, job);
  try {
    return await job;
  } finally {
    jobs.delete(key);
  }
}

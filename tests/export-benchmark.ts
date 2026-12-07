import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { command, probe } from "../src/server/media";
import { buildRender } from "../src/server/ffmpeg/builder";
import { newProject, normalize, ProjectState } from "../src/types/timeline";

const dir = path.resolve("storage/test/export-benchmark");
await mkdir(dir, { recursive: true });
const baseline = process.argv.includes("--baseline");
let project: ProjectState;
if (baseline) {
  const source = path.join(dir, "long-source.mp4");
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=320x180:r=30:d=95",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=95",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-g",
    "150",
    "-c:a",
    "aac",
    "-shortest",
    source,
  ]);
  const asset = await probe(source);
  project = newProject();
  project.assets = [asset];
  project.clips = normalize(
    [1, 0.75, 1.4].map((speed, i) => ({
      id: String(i),
      assetId: asset.id,
      trackId: "V1",
      order: i,
      sourceStart: 82.05 + i,
      sourceEnd: 83.05 + i,
      timelineStart: 0,
      speed,
      volume: 0.5,
      transitionOut: { type: "none", duration: 0 },
    })),
    project.fps,
  );
} else
  project = JSON.parse(
    await readFile(path.join(dir, "baseline.json"), "utf8"),
  ).project;

const times: number[] = [];
const output = path.join(dir, baseline ? "before.mp4" : "after.mp4");
for (let i = 0; i < 3; i++) {
  const start = performance.now();
  await command("ffmpeg", buildRender(project, output, "libx264", { seekInputs: !baseline }).args);
  times.push(performance.now() - start);
}
const video = await command("ffmpeg", [
  "-v",
  "error",
  "-i",
  output,
  "-map",
  "0:v",
  "-f",
  "framemd5",
  "-",
]);
const audio = await command("ffmpeg", [
  "-v",
  "error",
  "-i",
  output,
  "-map",
  "0:a",
  "-f",
  "framemd5",
  "-",
]);
const result = {
  project,
  times,
  medianMs: [...times].sort((a, b) => a - b)[1],
  video,
  audio,
};
if (!baseline) {
  const before = JSON.parse(
    await readFile(path.join(dir, "baseline.json"), "utf8"),
  );
  assert.equal(video, before.video, "Decoded video frames changed");
  assert.equal(audio, before.audio, "Decoded audio changed");
  console.log(
    JSON.stringify({
      beforeMs: before.medianMs,
      afterMs: result.medianMs,
      speedup: before.medianMs / result.medianMs,
      identicalDecodedVideoAndAudio: true,
    }),
  );
}
await writeFile(
  path.join(dir, baseline ? "baseline.json" : "after.json"),
  JSON.stringify(result),
);
console.log(JSON.stringify({ times, medianMs: result.medianMs }));

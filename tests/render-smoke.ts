import { mkdir } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { command, probe } from "../src/server/media";
import { buildRender } from "../src/server/ffmpeg/builder";
import { waveform } from "../src/server/waveform";
import { ProjectState, TimelineClip, normalize } from "../src/types/timeline";
const dir = path.resolve("storage", "test");
await mkdir(dir, { recursive: true });
await command("ffmpeg", [
  "-y",
  "-f",
  "lavfi",
  "-i",
  "testsrc2=size=320x180:rate=24",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=440:sample_rate=48000",
  "-t",
  "1.2",
  "-c:v",
  "libx264",
  "-pix_fmt",
  "yuv420p",
  "-c:a",
  "aac",
  path.join(dir, "visual.mp4"),
]);
await command("ffmpeg", [
  "-y",
  "-f",
  "lavfi",
  "-i",
  "sine=frequency=220:sample_rate=48000",
  "-t",
  "8",
  "-c:a",
  "pcm_s16le",
  path.join(dir, "audio.wav"),
]);
const video = await probe(path.join(dir, "visual.mp4")),
  audio = await probe(path.join(dir, "audio.wav"));
const clips: TimelineClip[] = Array.from({ length: 6 }, (_, i) => ({
  id: String(i),
  assetId: video.id,
  trackId: "V1",
  order: i,
  sourceStart: 0.05,
  sourceEnd: 1.15,
  timelineStart: 0,
  speed: 1,
  volume: 0.4,
  transitionOut: {
    type: (
      ["fade", "fadeblack", "slideleft", "smoothzoom", "none", "none"] as const
    )[i],
    duration: i < 4 ? 0.3 : 0,
  },
}));
clips.push(
  ...(["A1", "A2"] as const).map((trackId, i) => ({
    id: trackId,
    assetId: audio.id,
    trackId,
    order: 0,
    sourceStart: 0,
    sourceEnd: i ? 7 : 3,
    timelineStart: 0,
    speed: 1,
    volume: 0.3,
    transitionOut: { type: "none" as const, duration: 0 },
  })),
);
const project: ProjectState = {
  id: "smoke",
  title: "Smoke",
  aspectRatio: "9:16",
  fps: 30,
  autoDuckBGM: true,
  assets: [video, audio],
  clips: normalize(clips),
};
const output = path.join(dir, "smoke.mp4"),
  build = buildRender(project, output);
await command("ffmpeg", build.args);
const result = await probe(output);
assert.equal(result.width, 1080);
assert.equal(result.height, 1920);
assert.equal(result.fps, 30);
assert.ok(Math.abs(result.duration - build.duration) < 0.15);
assert.equal(result.audioChannels, 2);
console.log(
  "Render smoke passed:",
  result.width,
  result.height,
  result.duration,
  "seconds",
);
const mutedFile = path.join(dir, "muted.mp4");
const mutedProject = {
  ...project,
  clips: normalize([
    {
      ...project.clips[0],
      transitionOut: { type: "none" as const, duration: 0 },
    },
  ]),
  mutedTracks: ["V1" as const],
};
await command("ffmpeg", buildRender(mutedProject, mutedFile).args);
await probe(mutedFile);
const mutedSound = await waveform(mutedFile);
assert.ok(mutedSound.hasAudio);
assert.ok(mutedSound.peaks.every((p) => p < 0.0001));
console.log("Muted-track render passed: decoded output is silent.");

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  median,
  percentile,
  numericAverage,
  numericMax,
} from "../src/lib/performance";
import { newProject } from "../src/types/timeline";

process.env.VIBE_STORAGE_DIR = mkdtempSync(
  path.join(tmpdir(), "vibe-performance-"),
);
const { parseGpu } = await import("../src/server/performance");
const { stressProject } = await import("../src/server/benchmark");
const { buildRender } = await import("../src/server/ffmpeg/builder");
const { validateProject } = await import("../src/server/validate");

test("performance statistics distinguish unavailable values from measured zero", () => {
  assert.equal(median([4, 1, 9]), 4);
  assert.equal(median([4, 1, 9, 2]), 3);
  assert.equal(percentile([16, 16, 17, 55], 0.95), 55);
  assert.equal(numericAverage([null, 0, 20]), 10);
  assert.equal(numericMax([null, 0]), 0);
  assert.equal(numericMax([null]), null);
  assert.equal(median([]), null);
  assert.deepEqual(parseGpu("RTX Example, [N/A], 0, 4096"), {
    name: "RTX Example",
    utilizationPercent: null,
    usedMiB: 0,
    totalMiB: 4096,
  });
  assert.equal(parseGpu(""), null);
});

test("load benchmark copies real media without changing the project; tiny padding stays valid for FFmpeg", () => {
  const p = newProject();
  p.assets = [
    {
      id: "real",
      name: "video.mp4",
      localPath: "C:/video.mp4",
      type: "video",
      tag: "BODY",
      duration: 19.989524,
      audioChannels: 2,
      fps: 30,
      width: 720,
      height: 1280,
    },
  ];
  p.clips = [
    {
      id: "clip",
      assetId: "real",
      trackId: "V1",
      order: 0,
      sourceStart: 0,
      sourceEnd: 19.989524,
      timelineStart: 0,
      speed: 1,
      volume: 1,
      transitionOut: { type: "none", duration: 0 },
    },
  ];
  const before = JSON.stringify(p);
  const sample = stressProject(p)!;
  validateProject(sample);
  assert.equal(JSON.stringify(p), before);
  assert.equal(sample.clips.length, 13);
  assert.equal(sample.assets[0].localPath, p.assets[0].localPath);
  const { args } = buildRender(sample, "test.mp4");
  const graph = args[args.indexOf("-filter_complex") + 1];
  const durations = [...graph.matchAll(/stop_duration=([^,;\[]+)/g)].map(
    (match) => match[1],
  );
  assert.ok(durations.length > 0);
  assert.ok(
    durations.every((duration) => /^\d+(\.\d+)?$/.test(duration)),
    durations.join(","),
  );
  assert.equal(stressProject(newProject()), null);
});

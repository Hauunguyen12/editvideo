import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { detectSilences } from "../src/lib/editing";
process.env.VIBE_STORAGE_DIR = mkdtempSync(
  path.join(tmpdir(), "vibe-wave-test-"),
);
const { command, probe } = await import("../src/server/media");
const { waveform } = await import("../src/server/waveform");
test("FFmpeg waveform exposes real silence and reuses disk cache", async () => {
  const file = path.join(process.env.VIBE_STORAGE_DIR!, "pauses.wav");
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    String.raw`aevalsrc=if(between(t\,1\,2)\,0\,0.4*sin(2*PI*440*t)):s=8000:d=3`,
    "-c:a",
    "pcm_s16le",
    file,
  ]);
  await probe(file);
  const data = await waveform(file);
  assert.equal(data.hasAudio, true);
  assert.equal(data.peaks.length, 150);
  assert.equal(data.duration, 3);
  assert.ok(data.rms[20] > 0.2);
  assert.equal(data.rms[75], 0);
  const cuts = detectSilences(data, 0, 3);
  assert.equal(cuts.length, 1);
  assert.ok(Math.abs(cuts[0].start - 1.08) < 0.03);
  assert.ok(Math.abs(cuts[0].end - 1.92) < 0.03);
  assert.deepEqual(await waveform(file), data);
});
test("opposite-phase stereo channels do not cancel into a false silent waveform", async () => {
  const file = path.join(process.env.VIBE_STORAGE_DIR!, "stereo.wav");
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "aevalsrc=0.4*sin(2*PI*440*t)|-0.4*sin(2*PI*440*t):s=8000:d=1",
    "-c:a",
    "pcm_s16le",
    file,
  ]);
  await probe(file);
  const data = await waveform(file);
  assert.ok(data.rms.every((v) => v > 0.2));
  assert.equal(detectSilences(data, 0, 1).length, 0);
});
test("waveform endpoint rejects paths that were not imported", async () => {
  await assert.rejects(waveform("C:/not-imported.wav"), /not registered/);
});

import assert from "node:assert/strict";
import path from "node:path";
import { mkdir } from "node:fs/promises";
import { command } from "../src/server/media";
const dir = path.resolve("storage/test");
await mkdir(dir, { recursive: true });
const file = path.join(dir, "pauses.wav");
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
const post = (route: string, body: unknown) =>
  fetch("http://127.0.0.1:3000" + route, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: "http://127.0.0.1:3000",
    },
    body: JSON.stringify(body),
  });
assert.equal((await post("/api/media/probe", { paths: [file] })).status, 200);
const response = await post("/api/media/waveform", { path: file });
assert.equal(response.status, 200);
const data = await response.json();
assert.equal(data.peaks.length, 150);
assert.equal(data.rms[75], 0);
assert.ok(data.rms[10] > 0.2);
assert.deepEqual(
  await (await post("/api/media/waveform", { path: file })).json(),
  data,
);
assert.equal(
  (await post("/api/media/waveform", { path: "C:/not-imported.wav" })).status,
  400,
);
console.log(
  "Waveform API passed: real PCM peaks, quiet interval, cached response and path guard.",
);

import assert from "node:assert/strict";
import path from "node:path";
import { copyFile, mkdir, readdir } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { newProject, normalize } from "../src/types/timeline";

const base = process.env.VIBE_TEST_URL ?? "http://127.0.0.1:3101";
const fixture = path.resolve("storage/test/performance-api");
await mkdir(fixture, { recursive: true });
const source = path.join(fixture, crypto.randomUUID() + ".mp4");
await copyFile(
  path.resolve("storage/test/export-benchmark/long-source.mp4"),
  source,
);
async function request(route: string, body?: unknown, signal?: AbortSignal) {
  return fetch(base + route, {
    method: body ? "POST" : "GET",
    headers: { "Content-Type": "application/json", Origin: base },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
}
assert.equal((await request("/api/status")).status, 200);
const response = await request("/api/media/probe", { paths: [source] });
assert.equal(response.status, 200);
const [{ asset }] = await response.json();
const session = crypto.randomUUID();
await request("/api/media/activity", { session, playing: true });
let completed = false;
const waveform = request(
  "/api/media/waveform",
  { path: source },
  AbortSignal.timeout(15_000),
).then(async (r) => {
  completed = true;
  assert.equal(r.status, 200);
  return r.json();
});
try {
  await delay(250);
  assert.equal(
    completed,
    false,
    "waveform should wait while preview plays across route modules",
  );
} finally {
  await request("/api/media/activity", { session, playing: false });
}
assert.ok((await waveform).peaks.length);

const project = newProject();
project.assets = [asset];
project.clips = normalize([
  {
    id: "video",
    assetId: asset.id,
    trackId: "V1",
    order: 0,
    sourceStart: 80.05,
    sourceEnd: 90.05,
    timelineStart: 0,
    speed: 1,
    volume: 0.5,
    transitionOut: { type: "none", duration: 0 },
  },
]);
const first = await request("/api/render", {
  project,
  filename: "QueueFirst",
  encoder: "libx264",
});
assert.equal(first.status, 200);
const reader = first.body!.getReader();
let text = "";
while (!text.includes('"queued":false')) {
  const { value, done } = await reader.read();
  assert.equal(done, false);
  text += new TextDecoder().decode(value);
}
const abort = new AbortController();
const second = await request(
  "/api/render",
  { project, filename: "QueueCancelled", encoder: "libx264" },
  abort.signal,
);
const queued = await second.body!.getReader().read();
assert.match(new TextDecoder().decode(queued.value), /"queued":true/);
abort.abort();
while (true) {
  const { done, value } = await reader.read();
  if (done) break;
  text += new TextDecoder().decode(value);
}
const events = text
  .split("\n\n")
  .filter((s) => s.startsWith("data: "))
  .map((s) => JSON.parse(s.slice(6)));
assert.ok(events.some((e) => e.done));
assert.ok(!events.some((e) => e.error), text);
const file = events.find((e) => e.file);
assert.ok(file);
const download = await fetch(base + file.url);
assert.equal(download.status, 200);
assert.ok((await download.arrayBuffer()).byteLength > 1000);
for (let i = 0; i < 5; i++) {
  const abortStream = new AbortController();
  const streaming = await fetch(
    base + "/api/media/stream?path=" + encodeURIComponent(source),
    { signal: abortStream.signal },
  );
  const streamingReader = streaming.body!.getReader();
  assert.equal((await streamingReader.read()).done, false);
  abortStream.abort();
  await streamingReader.cancel().catch(() => {});
}
assert.equal((await request("/api/status")).status, 200);
if (process.env.VIBE_TEST_STORAGE) {
  const outputs = await readdir(
    path.join(process.env.VIBE_TEST_STORAGE, "exports"),
  );
  assert.ok(!outputs.some((name) => name.startsWith("QueueCancelled")));
}
console.log(
  "Performance API passed: shared preview priority, queued export cancellation, export completion/download and repeated media stream cancellation.",
);

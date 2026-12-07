import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, stat, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";

process.env.VIBE_STORAGE_DIR = await mkdtemp(
  path.join(tmpdir(), "vibe-proxy-"),
);
const { command, probe } = await import("../src/server/media");
const { createProxy, cachedProxy } = await import("../src/server/proxy");
const { GET } = await import("../src/app/api/media/stream/route");
const { POST } = await import("../src/app/api/media/proxy/route");

test("proxy preserves timing/audio, caches concurrent requests, streams ranges and invalidates changed sources", async () => {
  const input = path.join(process.env.VIBE_STORAGE_DIR!, "source.mp4");
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "testsrc2=s=1280x720:r=30:d=2",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=2",
    "-c:v",
    "libx264",
    "-preset",
    "ultrafast",
    "-c:a",
    "aac",
    "-shortest",
    input,
  ]);
  await probe(input);
  const [first, second] = await Promise.all([
    createProxy(input),
    createProxy(input),
  ]);
  assert.equal(first, second);
  const output = await cachedProxy(input);
  assert.notEqual(output, input);
  const metadata = JSON.parse(
    await command("ffprobe", [
      "-v",
      "error",
      "-show_streams",
      "-show_format",
      "-of",
      "json",
      output,
    ]),
  );
  const video = metadata.streams.find(
    (s: { codec_type: string }) => s.codec_type === "video",
  );
  assert.equal(video.width, 960);
  assert.equal(video.height, 540);
  assert.equal(video.codec_name, "h264");
  assert.equal(video.pix_fmt, "yuv420p");
  assert.equal(Number(video.nb_frames), 60);
  assert.ok(Math.abs(Number(metadata.format.duration) - 2) < 0.1);
  assert.ok(
    metadata.streams.some(
      (s: { codec_type: string }) => s.codec_type === "audio",
    ),
  );
  const before = await stat(output);
  assert.equal(await createProxy(input), first);
  assert.equal((await stat(output)).mtimeMs, before.mtimeMs);
  const response = await GET(
    new NextRequest("http://localhost" + first, {
      headers: { host: "localhost", range: "bytes=0-63" },
    }),
  );
  assert.equal(response.status, 206);
  assert.equal(response.headers.get("content-type"), "video/mp4");
  assert.equal((await response.arrayBuffer()).byteLength, 64);
  const original = await stat(input);
  await utimes(input, original.atime, new Date(original.mtimeMs + 2000));
  await assert.rejects(cachedProxy(input));
  assert.notEqual(await createProxy(input), first);
});

test("proxy rejects unregistered files and cross-origin requests", async () => {
  await assert.rejects(
    createProxy(path.join(tmpdir(), "unregistered.mp4")),
    /not registered/,
  );
  const response = await POST(
    new NextRequest("http://localhost/api/media/proxy", {
      method: "POST",
      headers: {
        host: "localhost",
        origin: "https://outside.example",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ path: "anything" }),
    }),
  );
  assert.equal(response.status, 400);
  assert.match((await response.json()).error, /Cross-origin/);
});

test("portrait preview scales 720x1280 to 540x960 and avoids upscaling smaller sources", async () => {
  const input = path.join(process.env.VIBE_STORAGE_DIR!, "portrait.mp4");
  await command("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=720x1280:r=24:d=0.5", "-c:v", "libx264", "-preset", "ultrafast", input]);
  await probe(input);
  await createProxy(input);
  const info = JSON.parse(await command("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_streams", "-of", "json", await cachedProxy(input)]));
  assert.equal(info.streams[0].width, 540);
  assert.equal(info.streams[0].height, 960);
  assert.equal(info.streams[0].codec_name, "h264");
  assert.equal(Number(info.streams[0].nb_frames), 12);

  const small = path.join(process.env.VIBE_STORAGE_DIR!, "small.mp4");
  await command("ffmpeg", ["-v", "error", "-y", "-f", "lavfi", "-i", "testsrc2=s=320x240:r=24:d=0.5", "-c:v", "libx264", "-preset", "ultrafast", small]);
  await probe(small);
  await createProxy(small);
  const smallInfo = JSON.parse(await command("ffprobe", ["-v", "error", "-select_streams", "v:0", "-show_streams", "-of", "json", await cachedProxy(small)]));
  assert.equal(smallInfo.streams[0].width, 320);
  assert.equal(smallInfo.streams[0].height, 240);
});

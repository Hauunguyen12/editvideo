import { spawn } from "node:child_process";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { probe, command } from "../src/server/media";
import { buildRender } from "../src/server/ffmpeg/builder";
import { newProject, normalize, projectDuration } from "../src/types/timeline";
const dir = path.resolve("storage/test/preview");
await mkdir(dir, { recursive: true });
const assets = [];
for (const [i, color] of ["red", "green", "blue"].entries()) {
  const file = path.join(dir, color + ".mp4");
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `color=c=${color}:s=180x320:r=${[24, 30, 60][i]}:d=1`,
    "-c:v",
    "libx264",
    file,
  ]);
  assets.push(await probe(file));
}
const p = newProject();
p.assets = assets;
p.clips = normalize(
  assets.map((a, i) => ({
    id: String(i),
    assetId: a.id,
    trackId: "V1",
    order: i,
    sourceStart: 0.05,
    sourceEnd: 0.87,
    timelineStart: 0,
    speed: [1, 1.35, 1.7][i],
    volume: 1,
    transitionOut: { type: "none", duration: 0 },
  })),
  p.fps,
);
function raw(args: string[]): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const c = spawn("ffmpeg", ["-v", "error", ...args], { windowsHide: true }),
      chunks: Buffer[] = [];
    let error = "";
    c.stdout.on("data", (d) => chunks.push(d));
    c.stderr.on("data", (d) => (error += d));
    c.on("error", reject);
    c.on("close", (code) =>
      code === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(error)),
    );
  });
}
const output = path.join(dir, "cuts.mp4");
await command("ffmpeg", buildRender(p, output).args);
const frames = await raw([
  "-i",
  output,
  "-vf",
  "scale=1:1",
  "-f",
  "rawvideo",
  "-pix_fmt",
  "rgb24",
  "pipe:1",
]);
assert.equal(frames.length / 3, Math.round(projectDuration(p) * p.fps));
for (let i = 0; i < frames.length; i += 3)
  assert.ok(
    Math.max(frames[i], frames[i + 1], frames[i + 2]) > 60,
    `Black frame at ${i / 3}`,
  );
console.log("Hard cuts passed: no black frame, exact output frame count.");
p.texts = [
  {
    id: "caption",
    text: 'Xin chào Việt Nam: "A/B" 100%\nHOOK / CTA',
    start: 0.2,
    end: 1.1,
    x: 50,
    y: 50,
    fontSize: 64,
    color: "#ffffff",
    font: "sans",
    background: true,
    bold: true,
  },
];
const textOutput = path.join(dir, "text.mp4");
await command("ffmpeg", buildRender(p, textOutput).args);
const whiteCount = (data: Buffer) => {
  let count = 0;
  for (let i = 0; i < data.length; i += 3)
    if (data[i] > 200 && data[i + 1] > 200 && data[i + 2] > 200) count++;
  return count;
};
const crop = [
  "-vf",
  "crop=800:350:140:780",
  "-frames:v",
  "1",
  "-f",
  "rawvideo",
  "-pix_fmt",
  "rgb24",
  "pipe:1",
];
assert.ok(
  whiteCount(await raw(["-ss", "0.5", "-i", textOutput, ...crop])) > 500,
);
assert.ok(
  whiteCount(await raw(["-ss", "1.5", "-i", textOutput, ...crop])) < 50,
);
console.log(
  "Vietnamese text render passed: special characters, visible interval and clean end.",
);

p.texts[0].end = 3.5;
const tailOutput = path.join(dir, "text-tail.mp4");
await command("ffmpeg", buildRender(p, tailOutput).args);
const tailProbe = JSON.parse(
  await command("ffprobe", [
    "-v",
    "error",
    "-show_format",
    "-of",
    "json",
    tailOutput,
  ]),
);
assert.ok(Math.abs(Number(tailProbe.format.duration) - 3.5) < 0.05);
assert.ok(
  whiteCount(await raw(["-ss", "3.2", "-i", tailOutput, ...crop])) > 500,
);
console.log(
  "Extended text tail passed: full duration and text remains visible after source ends.",
);

import { mkdir } from "node:fs/promises";
import path from "node:path";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { probe, command } from "../src/server/media";
import { newProject, type TimelineClip } from "../src/types/timeline";
import { buildRender } from "../src/server/ffmpeg/builder";
const dir = path.resolve("storage/test/layers");
await mkdir(dir, { recursive: true });
for (const color of ["red", "blue"])
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    `color=c=${color}:s=180x320:r=30:d=1`,
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1",
    "-c:v",
    "libx264",
    "-c:a",
    "aac",
    "-shortest",
    path.join(dir, color + ".mp4"),
  ]);
const assets = await Promise.all(
  ["red", "blue"].map((c) => probe(path.join(dir, c + ".mp4"))),
);
const p = newProject();
p.assets = assets;
p.magnetic = false;
const clip = (
  id: string,
  asset: number,
  trackId: TimelineClip["trackId"],
  time: number,
): TimelineClip => ({
  id,
  assetId: assets[asset].id,
  trackId,
  order: 0,
  sourceStart: 0,
  sourceEnd: 1,
  timelineStart: time,
  speed: 1,
  volume: 0.3,
  transitionOut: { type: "none", duration: 0 },
});
p.clips = [
  { ...clip("red", 0, "V1", 0), sourceEnd: 0.5 },
  clip("blue", 1, "V2", 1),
];
async function pixels(file: string, time: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const c = spawn(
        "ffmpeg",
        [
          "-v",
          "error",
          "-ss",
          String(time),
          "-i",
          file,
          "-frames:v",
          "1",
          "-vf",
          "scale=3:3",
          "-f",
          "rawvideo",
          "-pix_fmt",
          "rgb24",
          "pipe:1",
        ],
        { windowsHide: true },
      ),
      chunks: Buffer[] = [];
    let err = "";
    c.stdout.on("data", (d) => chunks.push(d));
    c.stderr.on("data", (d) => (err += d));
    c.on("error", reject);
    c.on("close", (code) =>
      code === 0 ? resolve(Buffer.concat(chunks)) : reject(Error(err)),
    );
  });
}
const out = path.join(dir, "free.mp4");
await command("ffmpeg", buildRender(p, out).args);
let px = await pixels(out, 0.2);
assert.ok(px[12] > 180 && px[14] < 60, "red clip at start");
px = await pixels(out, 0.7);
assert.ok(
  Math.max(...px) < 20,
  "intentional gap stays black, no repeated video",
);
px = await pixels(out, 1.2);
assert.ok(px[14] > 180 && px[12] < 60, "overlay starts at exact time");
p.clips = [
  clip("red", 0, "V1", 0),
  { ...clip("blue", 1, "V2", 0), scale: 0.5 },
];
p.visualTracks = ["V1", "V2"];
await command("ffmpeg", buildRender(p, out).args);
px = await pixels(out, 0.3);
assert.ok(px[0] > 150 && px[14] > 150, "inset blue above red");
p.visualTracks = ["V2", "V1"];
await command("ffmpeg", buildRender(p, out).args);
px = await pixels(out, 0.3);
assert.ok(px[12] > 180 && px[14] < 60, "custom track order renders red on top");
// Existing transition graph must survive additional visual tracks.
p.magnetic = true;
p.visualTracks = ["V1", "V2"];
p.clips = [
  {
    ...clip("red", 0, "V1", 0),
    transitionOut: { type: "slideleft", duration: 0.3 },
  },
  { ...clip("next", 1, "V1", 0), order: 1 },
  { ...clip("overlay", 0, "V2", 0.2), scale: 0.2 },
];
await command("ffmpeg", buildRender(p, out).args);
assert.ok(
  (await pixels(out, 1.3))[14] > 150,
  "legacy transition reaches next visual",
);
// A PNG logo keeps its alpha and can be timed like a source clip.
const png = path.join(dir, "logo.png");
await command("ffmpeg", [
  "-v",
  "error",
  "-y",
  "-f",
  "lavfi",
  "-i",
  "color=c=blue:s=180x320,format=rgba,geq=r='0':g='0':b='255':a='if(between(X,50,130)*between(Y,100,220),255,0)'",
  "-frames:v",
  "1",
  png,
]);
const image = await probe(png);
assert.equal(image.type, "image");
p.assets.push(image);
p.magnetic = false;
p.clips = [
  clip("red", 0, "V1", 0),
  { ...clip("image", 0, "V2", 0), assetId: image.id },
];
await command("ffmpeg", buildRender(p, out).args);
px = await pixels(out, 0.3);
assert.ok(
  px[0] > 150 && px[14] > 50,
  "PNG alpha preserves background and shows logo",
);
console.log(
  "Layer render passed: free gaps, exact placement, inset, stack order, legacy transition and transparent PNG.",
);
for (const transition of [
  "fade",
  "fadeblack",
  "slideleft",
  "smoothzoom",
] as const) {
  p.magnetic = true;
  p.clips = [
    {
      ...clip("red", 0, "V1", 0),
      scale: 0.8,
      transitionOut: { type: transition, duration: 0.3 },
    },
    { ...clip("next", 1, "V1", 0), order: 1 },
  ];
  await command("ffmpeg", buildRender(p, out).args);
  assert.ok(
    (await pixels(out, 1.3))[14] > 150,
    `${transition} on positioned V1 reaches next source`,
  );
}
console.log("Positioned V1 transitions passed.");

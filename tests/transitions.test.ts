import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { newProject, normalize, type TimelineClip } from "../src/types/timeline";
import { validateProject } from "../src/server/validate";
import {
  applyDurationToClips,
  applyTransitionToAllV1,
  buildFfmpegSlideExpr,
  slideShiftPercent,
} from "../src/lib/transitions";
import { buildRender } from "../src/server/ffmpeg/builder";
import { command, probe } from "../src/server/media";

const v1Clip = (id: string, assetId: string, order: number, dur = 1): TimelineClip => ({
  id,
  assetId,
  trackId: "V1",
  order,
  sourceStart: 0,
  sourceEnd: dur,
  timelineStart: 0,
  speed: 1,
  volume: 1,
  transitionOut: { type: "none", duration: 0 },
});

test("slideShiftPercent combines incoming and outgoing transitions cleanly", () => {
  // Middle clip in a slideleft chain: enters from +100% -> 0%, exits 0% -> -100%
  assert.deepEqual(slideShiftPercent("slideleft", 0, "slideleft", 0), { x: 100, y: 0 });
  assert.deepEqual(slideShiftPercent("slideleft", 0, "slideleft", 0.5), { x: 50, y: 0 });
  assert.deepEqual(slideShiftPercent("slideleft", 0.5, "slideleft", 1), { x: -50, y: 0 });

  assert.deepEqual(slideShiftPercent("slideright", 0.5, "none", 1), { x: 50, y: 0 });
  assert.deepEqual(slideShiftPercent("none", 0, "slideright", 0.5), { x: -50, y: 0 });
  assert.deepEqual(slideShiftPercent("slideup", 0.5, "none", 1), { x: 0, y: -50 });
  assert.deepEqual(slideShiftPercent("none", 0, "slidedown", 0.25), { x: 0, y: -75 });
});

test("buildFfmpegSlideExpr includes both incoming and outgoing expressions", () => {
  const expr = buildFfmpegSlideExpr("x", 0, 1080, 1.25, 1, "slideleft", 0.25, "slideleft", 0.25);
  assert.ok(expr.startsWith("'") && expr.endsWith("'"));
  assert.ok(expr.includes("-1080*clip("));
  assert.ok(expr.includes("+1080*(1-clip("));
  assert.equal(buildFfmpegSlideExpr("y", 0, 1920, 0, 1, "slideleft", 0.25, "slideleft", 0.25), "0");
});

test("applyTransitionToAllV1 and applyDurationToClips support 8-photo carousel workflow", () => {
  const p = newProject();
  p.fps = 60;
  p.assets = Array.from({ length: 8 }, (_, i) => ({
    id: `img-${i}`,
    name: `Slide ${i}.png`,
    localPath: `C:/slides/${i}.png`,
    type: "image" as const,
    tag: "BODY" as const,
    duration: 5,
  }));
  p.clips = normalize(
    p.assets.map((a, i) => v1Clip(`c-${i}`, a.id, i, 5)),
    60,
    true,
  );

  // Carousel timing: 1.5s -> 1.0s x 6 -> 3.0s
  p.clips = applyDurationToClips(p, p.assets, ["c-0"], 1.5);
  p.clips = applyDurationToClips(
    p,
    p.assets,
    ["c-1", "c-2", "c-3", "c-4", "c-5", "c-6"],
    1.0,
  );
  p.clips = applyDurationToClips(p, p.assets, ["c-7"], 3.0);
  p.clips = applyTransitionToAllV1(p, { type: "slideleft", duration: 0.25 });

  validateProject(p);
  assert.equal(p.clips[0].sourceEnd, 1.5);
  assert.equal(p.clips[1].sourceEnd, 1.0);
  assert.equal(p.clips[7].sourceEnd, 3.0);
  for (let i = 0; i < 7; i++) {
    assert.equal(p.clips[i].transitionOut.type, "slideleft");
    assert.equal(p.clips[i].transitionOut.duration, 0.25);
  }
  assert.equal(p.clips[7].transitionOut.type, "none");
  assert.equal(p.clips[7].transitionOut.duration, 0);
});

test("validateProject accepts slideright, slideup, slidedown at 0.25s", () => {
  const p = newProject();
  p.assets = [
    { id: "v", name: "v.mp4", localPath: "C:/v.mp4", type: "video", tag: "BODY", duration: 3 },
  ];
  for (const type of ["slideright", "slideup", "slidedown"] as const) {
    p.clips = [{ ...v1Clip("c1", "v", 0, 2), transitionOut: { type, duration: 0.25 } }];
    validateProject(p);
  }
});

test("FFmpeg renders consecutive image slideleft Push transitions through middle clips", async () => {
  const dir = path.resolve("storage/test/transitions-carousel");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  try {
    const colors = [
      ["red", "0xdc2626"],
      ["green", "0x16a34a"],
      ["blue", "0x2563eb"],
    ] as const;
    const files: string[] = [];
    for (const [name, hex] of colors) {
      const file = path.join(dir, `${name}.png`);
      await command("ffmpeg", [
        "-v", "error", "-y", "-f", "lavfi", "-i", `color=c=${hex}:s=180x320`,
        "-frames:v", "1", file,
      ]);
      files.push(file);
    }
    const assets = await Promise.all(files.map((f) => probe(f)));
    const p = newProject();
    p.aspectRatio = "9:16";
    p.fps = 60;
    p.assets = assets;
    p.clips = normalize(
      assets.map((a, i) => v1Clip(`img-${i}`, a.id, i, 1)),
      60,
      true,
    );
    p.clips = applyTransitionToAllV1(p, { type: "slideleft", duration: 0.25 });

    const out = path.join(dir, "carousel.mp4");
    await command("ffmpeg", buildRender(p, out).args);

    const samplePx = (timeSec: number, xFrac: number) => {
      const buf = execFileSync("ffmpeg", [
        "-v", "error", "-ss", timeSec.toFixed(3), "-i", out, "-frames:v", "1",
        "-vf", `scale=100:100,crop=10:10:${Math.round(xFrac * 90)}:45,scale=1:1`,
        "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
      ]);
      return [buf[0], buf[1], buf[2]] as const;
    };

    // Cut 1 midpoint (~0.875s): red sliding out left, green sliding in right
    const [r1L, g1L] = samplePx(0.875, 0.1);
    const [r1R, g1R] = samplePx(0.875, 0.9);
    assert.ok(r1L > 180 && g1L < 60, `cut1 left should be outgoing red, got ${r1L},${g1L}`);
    assert.ok(g1R > 130 && r1R < 60, `cut1 right should be incoming green, got ${r1R},${g1R}`);

    // Cut 2 midpoint (~1.625s): middle clip (green) sliding out left, blue sliding in right
    const [, g2L, b2L] = samplePx(1.625, 0.1);
    const [, g2R, b2R] = samplePx(1.625, 0.9);
    assert.ok(g2L > 130 && b2L < 100 && g2L > b2L, `cut2 left should be outgoing green, got ${g2L},${b2L}`);
    assert.ok(b2R > 180 && g2R < 120 && b2R > g2R, `cut2 right should be incoming blue, got ${b2R},${g2R}`);

    // Verify video-only xfade fast-path also renders slideright cleanly
    const vRed = path.join(dir, "r.mp4");
    const vBlue = path.join(dir, "b.mp4");
    await command("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0xdc2626:s=180x320:r=60:d=1",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", vRed,
    ]);
    await command("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x2563eb:s=180x320:r=60:d=1",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", vBlue,
    ]);
    const vAssets = await Promise.all([probe(vRed), probe(vBlue)]);
    const vp = newProject();
    vp.aspectRatio = "9:16";
    vp.fps = 60;
    vp.assets = vAssets;
    vp.clips = normalize(
      [
        { ...v1Clip("v0", vAssets[0].id, 0, 1), transitionOut: { type: "slideright", duration: 0.25 } },
        v1Clip("v1", vAssets[1].id, 1, 1),
      ],
      60,
      true,
    );
    await command("ffmpeg", buildRender(vp, path.join(dir, "xfade-right.mp4")).args);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { newProject, type TimelineClip } from "../src/types/timeline";
import { validateProject } from "../src/server/validate";
import {
  COLOR_PRESETS,
  CHROMA_PRESETS,
  buildFfmpegColorFilter,
  buildFfmpegKeyFilter,
  buildSvgColorMatrix,
  isNeutralKeyColor,
  hasColorAdjust,
  hasChromaKey,
} from "../src/lib/color-filters";
import { applyFxToAllVisuals } from "../src/components/clip-fx-panel";
import { buildRender } from "../src/server/ffmpeg/builder";
import { command, probe } from "../src/server/media";

const clip = (
  id: string,
  assetId: string,
  trackId: TimelineClip["trackId"],
): TimelineClip => ({
  id,
  assetId,
  trackId,
  order: 0,
  sourceStart: 0,
  sourceEnd: 0.5,
  timelineStart: 0,
  speed: 1,
  volume: 1,
  transitionOut: { type: "none", duration: 0 },
});

test("color and chroma key math helpers and presets behave deterministically", () => {
  const strong = COLOR_PRESETS.find((x) => x.id === "deyellow-strong")!.color!;
  assert.equal(hasColorAdjust(strong), true);
  assert.equal(hasColorAdjust(undefined), false);

  const svg = buildSvgColorMatrix(strong);
  const parts = svg.matrix.split(" ").map(Number);
  // Cool / de-yellowing lowers red multiplier (< 1) and boosts blue multiplier (> 1)
  assert.ok(parts[0] < 1, "red scale lowers yellow cast");
  assert.ok(parts[12] > 1, "blue scale neutralizes yellow cast");

  const ffColor = buildFfmpegColorFilter(strong);
  assert.ok(ffColor.includes("colorchannelmixer="));
  assert.ok(ffColor.includes("eq=brightness="));

  assert.equal(isNeutralKeyColor("#f4f4f4"), true);
  assert.equal(isNeutralKeyColor("#080808"), true);
  assert.equal(isNeutralKeyColor("#00b140"), false);

  const green = CHROMA_PRESETS.find((x) => x.id === "green")!.key;
  const white = CHROMA_PRESETS.find((x) => x.id === "white")!.key;
  assert.equal(hasChromaKey(green), true);
  assert.ok(buildFfmpegKeyFilter(green).includes("chromakey="));
  assert.ok(buildFfmpegKeyFilter(green).includes("despill="));
  assert.ok(buildFfmpegKeyFilter(white).includes("colorkey="));
  assert.ok(!buildFfmpegKeyFilter(white).includes("despill="));
});

test("validateProject validates color and chromaKey bounds cleanly", () => {
  const p = newProject();
  p.assets = [
    {
      id: "v",
      name: "clip.mp4",
      localPath: "C:/clip.mp4",
      type: "video",
      tag: "BODY",
      duration: 5,
    },
  ];
  const valid = clip("c1", "v", "V1");
  valid.color = { temperature: -68, tint: -8, brightness: 6, contrast: 8, saturation: 0 };
  valid.chromaKey = { enabled: true, color: "#00b140", similarity: 0.22, blend: 0.08, despill: 0.6 };
  p.clips = [valid];
  validateProject(p);

  assert.throws(() =>
    validateProject({
      ...p,
      clips: [{ ...valid, color: { temperature: -200 } }],
    }),
  );
  assert.throws(() =>
    validateProject({
      ...p,
      clips: [{ ...valid, chromaKey: { ...valid.chromaKey!, color: "green" } }],
    }),
  );
  assert.throws(() =>
    validateProject({
      ...p,
      clips: [{ ...valid, chromaKey: { ...valid.chromaKey!, similarity: 0.99 } }],
    }),
  );
});

test("applyFxToAllVisuals propagates color/chroma only to visual tracks", () => {
  const p = newProject();
  const c1 = clip("v1", "a", "V1");
  c1.color = { temperature: -50 };
  const c2 = clip("v2", "a", "V2");
  const a1 = clip("a1", "a", "A1");
  p.clips = [c1, c2, a1];

  const updated = applyFxToAllVisuals(p, c1, "color");
  assert.deepEqual(updated[0].color, { temperature: -50 });
  assert.deepEqual(updated[1].color, { temperature: -50 });
  assert.equal(updated[2].color, undefined);
});

test("FFmpeg render pipeline applies de-yellowing and greenscreen overlay over V1", async () => {
  const dir = path.resolve("storage/test/color-key");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  try {
    const redBg = path.join(dir, "red.mp4");
    const greenFg = path.join(dir, "green.mp4");
    const warmClip = path.join(dir, "warm.mp4");
    await command("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0xdc2626:s=160x160:r=30:d=0.4",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", redBg,
    ]);
    await command("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x00b140:s=160x160:r=30:d=0.4",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", greenFg,
    ]);
    await command("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0xead280:s=160x160:r=30:d=0.4",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", warmClip,
    ]);

    const assets = await Promise.all([probe(redBg), probe(greenFg), probe(warmClip)]);
    const p = newProject();
    p.aspectRatio = "9:16";
    p.assets = assets;
    p.visualTracks = ["V1", "V2"];

    const bg = { ...clip("bg", assets[0].id, "V1"), sourceEnd: 0.4 };
    const fg = {
      ...clip("fg", assets[1].id, "V2"),
      sourceEnd: 0.4,
      chromaKey: { enabled: true, color: "#00b140", similarity: 0.25, blend: 0.05, despill: 0.5 },
    };
    p.clips = [bg, fg];

    const out = path.join(dir, "keyed.mp4");
    await command("ffmpeg", buildRender(p, out).args);
    const px = execFileSync("ffmpeg", [
      "-v", "error", "-ss", "0.1", "-i", out, "-frames:v", "1",
      "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
    ]);
    assert.ok(px[0] > 180 && px[1] < 60, "keyed green screen V2 reveals red V1 underneath");

    // Neutral dark subjects (e.g. black sweater / dark hair) on greenscreen must survive similarity=0.35 (matching WebGL preview)
    const subjectClip = path.join(dir, "subject.mp4");
    await command("ffmpeg", [
      "-v", "error", "-y", "-f", "lavfi", "-i", "color=c=0x181818:s=160x160:r=30:d=0.4",
      "-c:v", "libx264", "-pix_fmt", "yuv420p", subjectClip,
    ]);
    const subjectAsset = await probe(subjectClip);
    p.assets.push(subjectAsset);
    p.clips = [
      bg,
      {
        ...clip("subj", subjectAsset.id, "V2"),
        sourceEnd: 0.4,
        chromaKey: { enabled: true, color: "#00b140", similarity: 0.35, blend: 0.08, despill: 0.95 },
      },
    ];
    const outSubject = path.join(dir, "subject-keyed.mp4");
    await command("ffmpeg", buildRender(p, outSubject).args);
    const pxSubj = execFileSync("ffmpeg", [
      "-v", "error", "-ss", "0.1", "-i", outSubject, "-frames:v", "1",
      "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
    ]);
    assert.ok(
      pxSubj[0] < 60 && pxSubj[1] < 60 && pxSubj[2] < 60,
      `dark neutral subject must stay opaque at similarity=0.35, got ${pxSubj[0]},${pxSubj[1]},${pxSubj[2]}`,
    );

    // Verify de-yellowing lowers yellow cast / raises blue channel relative to raw
    p.visualTracks = ["V1"];
    const graded = {
      ...clip("warm", assets[2].id, "V1"),
      sourceEnd: 0.4,
      color: { temperature: -80, brightness: 0, contrast: 0, saturation: 0 },
    };
    p.clips = [graded];
    const outColor = path.join(dir, "deyellow.mp4");
    await command("ffmpeg", buildRender(p, outColor).args);
    const pxColor = execFileSync("ffmpeg", [
      "-v", "error", "-ss", "0.1", "-i", outColor, "-frames:v", "1",
      "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
    ]);
    assert.ok(pxColor[2] > pxColor[0] * 0.72, "de-yellowing meaningfully lifts blue vs red");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

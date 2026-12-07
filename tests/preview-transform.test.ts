import { test } from "node:test";
import assert from "node:assert/strict";
import { newProject, normalize, type TimelineClip } from "../src/types/timeline";
import {
  computeClipDragMove,
  computeClipScaleResize,
  computePreviewSnap,
  hitTestVisualClip,
  isClipVisibleAtFrame,
} from "../src/lib/preview-transform";

const clip = (
  id: string,
  trackId: TimelineClip["trackId"],
  start = 0,
  end = 2,
  patch: Partial<TimelineClip> = {},
): TimelineClip => ({
  id,
  assetId: "a1",
  trackId,
  order: 0,
  sourceStart: start,
  sourceEnd: end,
  timelineStart: 0,
  speed: 1,
  volume: 1,
  transitionOut: { type: "none", duration: 0 },
  ...patch,
});

test("hitTestVisualClip selects topmost layer containing the pointer", () => {
  const p = newProject();
  p.visualTracks = ["V1", "V2"];
  p.fps = 30;
  p.assets = [
    {
      id: "a1",
      name: "clip.mp4",
      localPath: "C:/clip.mp4",
      type: "video",
      tag: "BODY",
      duration: 5,
    },
  ];
  const bg = clip("bg", "V1", 0, 3);
  const pip = clip("pip", "V2", 0, 2, { x: 75, y: 75, scale: 0.4 });
  p.clips = normalize([bg, pip], 30, true);

  assert.equal(isClipVisibleAtFrame(p, p.clips[1], 15), true);
  assert.equal(hitTestVisualClip(p, 15, 75, 75)?.id, "pip");
  assert.equal(hitTestVisualClip(p, 15, 15, 15)?.id, "bg");
  // After V2 ends (frame 75 = 2.5s), hit hits V1 everywhere
  assert.equal(hitTestVisualClip(p, 75, 75, 75)?.id, "bg");
});

test("computeClipDragMove clamps to canvas bounds and snaps cleanly to center", () => {
  const snapped = computeClipDragMove(40, 60, 9.4, -9.5, false);
  assert.deepEqual(snapped, { x: 50, y: 50, snapX: true, snapY: true });

  const unsnapped = computeClipDragMove(40, 60, 9.4, -9.5, true);
  assert.deepEqual(unsnapped, { x: 49.4, y: 50.5, snapX: false, snapY: false });

  const clamped = computeClipDragMove(90, 10, 40, -30, false);
  assert.deepEqual(clamped, { x: 100, y: 0, snapX: false, snapY: false });
});

test("computeClipScaleResize clamps scale safely within validateProject bounds", () => {
  assert.equal(computeClipScaleResize(1, 100, 150), 1.5);
  assert.equal(computeClipScaleResize(1, 100, 500), 2);
  assert.equal(computeClipScaleResize(1, 100, 1), 0.1);
});

test("computePreviewSnap snaps to center and safe margins within threshold, and respects freeSnap", () => {
  assert.deepEqual(computePreviewSnap(49.1, 50.8), {
    x: 50,
    y: 50,
    snapX: 50,
    snapY: 50,
  });
  assert.deepEqual(computePreviewSnap(11.1, 14.0), {
    x: 10,
    y: 15,
    snapX: 10,
    snapY: 15,
  });
  assert.deepEqual(computePreviewSnap(89.2, 85.9), {
    x: 90,
    y: 85,
    snapX: 90,
    snapY: 85,
  });
  assert.deepEqual(computePreviewSnap(49.1, 14.0, true), {
    x: 49.1,
    y: 14,
    snapX: null,
    snapY: null,
  });
  assert.deepEqual(computePreviewSnap(-10, 120), {
    x: 0,
    y: 100,
    snapX: null,
    snapY: null,
  });
});

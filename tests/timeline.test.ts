import { test } from "node:test";
import assert from "node:assert/strict";
import {
  normalize,
  clipDuration,
  ProjectState,
  TimelineClip,
} from "../src/types/timeline";
import { useTimelineStore } from "../src/lib/store";
import { buildRender } from "../src/server/ffmpeg/builder";
const clip = (id: string, order: number, seconds = 4): TimelineClip => ({
  id,
  assetId: id,
  order,
  trackId: "V1",
  sourceStart: 0,
  sourceEnd: seconds,
  timelineStart: 0,
  speed: 1,
  volume: 1,
  transitionOut: { type: "fade", duration: 0.5 },
});
const fixture = (): ProjectState => ({
  id: "test",
  title: "Test",
  aspectRatio: "9:16",
  fps: 30,
  autoDuckBGM: true,
  assets: Array.from({ length: 6 }, (_, i) => ({
    id: String(i),
    name: `Clip ${i}`,
    localPath: `C:/media/${i}.mp4`,
    type: "video" as const,
    tag: "BODY" as const,
    duration: 4,
    audioChannels: 2,
  })),
  clips: normalize(Array.from({ length: 6 }, (_, i) => clip(String(i), i))),
});
test("six transitions accumulate offsets without drift", () => {
  const p = fixture();
  assert.deepEqual(
    p.clips.map((c) => c.timelineStart),
    [0, 3.5, 7, 10.5, 14, 17.5],
  );
  assert.equal(p.clips[5].transitionOut.duration, 0.5);
  const { args, duration } = buildRender(p, "test.mp4");
  assert.equal(duration, 21.5);
  assert.match(args[args.indexOf("-filter_complex") + 1], /offset=17.5/);
});
test("split preserves source time at playback speed and ripple deletion closes gap", () => {
  const p = fixture();
  p.clips = [
    { ...clip("0", 0), speed: 2, transitionOut: { type: "none", duration: 0 } },
  ];
  useTimelineStore.getState().setProject(p);
  useTimelineStore.getState().select("0");
  useTimelineStore.getState().split(0.8);
  let clips = useTimelineStore.getState().project.clips;
  assert.equal(clips.length, 2);
  assert.equal(clips[0].sourceEnd, 1.6);
  assert.equal(clips[1].sourceStart, 1.6);
  assert.equal(clips[1].timelineStart, 0.8);
  useTimelineStore.getState().select("0");
  useTimelineStore.getState().remove();
  clips = useTimelineStore.getState().project.clips;
  assert.equal(clips[0].timelineStart, 0);
  assert.equal(clipDuration(clips[0]), 1.2);
});
test("undo restores project after a trim and invalid trims are bounded", () => {
  useTimelineStore.getState().setProject(fixture());
  useTimelineStore.temporal.getState().clear();
  useTimelineStore.getState().updateClip("0", { sourceEnd: 2 });
  assert.equal(useTimelineStore.getState().project.clips[0].sourceEnd, 2);
  useTimelineStore.temporal.getState().undo();
  assert.equal(useTimelineStore.getState().project.clips[0].sourceEnd, 4);
  useTimelineStore
    .getState()
    .updateClip("0", { sourceStart: 20, sourceEnd: 50, speed: 9 });
  const c = useTimelineStore.getState().project.clips[0];
  assert.ok(c.sourceEnd <= 4 && c.sourceStart < c.sourceEnd);
  assert.equal(c.speed, 2);
});
test("reorder stays in one track and recalculates magnetic positions", () => {
  useTimelineStore.getState().setProject(fixture());
  useTimelineStore.getState().reorder("0", "2");
  assert.deepEqual(
    useTimelineStore
      .getState()
      .project.clips.slice(0, 3)
      .map((c) => c.id),
    ["1", "2", "0"],
  );
});

test("magnetic move inserts by timeline position and undo restores the order", () => {
  useTimelineStore.getState().setProject(fixture());
  useTimelineStore.temporal.getState().clear();
  useTimelineStore.getState().moveClipTo("0", 7, "V1");
  assert.deepEqual(
    useTimelineStore
      .getState()
      .project.clips.slice(0, 3)
      .map((c) => c.id),
    ["1", "0", "2"],
  );
  useTimelineStore.temporal.getState().undo();
  assert.deepEqual(
    useTimelineStore.getState().project.clips.map((c) => c.id),
    ["0", "1", "2", "3", "4", "5"],
  );
});

test("magnetic cross-track drop inserts at requested slot and respects locked target", () => {
  const p = fixture();
  p.clips = p.clips.map((c, i) =>
    i > 2 ? { ...c, trackId: "A1" as const, order: i - 3 } : c,
  );
  useTimelineStore.getState().setProject(p);
  useTimelineStore.getState().moveClipTo("3", 0, "A2");
  assert.equal(
    useTimelineStore.getState().project.clips.find((c) => c.id === "3")
      ?.trackId,
    "A2",
  );
  useTimelineStore.getState().moveClipTo("3", 4, "A1");
  assert.deepEqual(
    useTimelineStore
      .getState()
      .project.clips.filter((c) => c.trackId === "A1")
      .map((c) => c.id),
    ["3", "4", "5"],
  );
  useTimelineStore.getState().patchProject({ lockedTracks: ["A2"] });
  useTimelineStore.getState().moveClipTo("3", 0, "A2");
  assert.equal(
    useTimelineStore.getState().project.clips.find((c) => c.id === "3")
      ?.trackId,
    "A1",
  );
});

test("A1 and A2 preserve timelineStart and gaps in magnetic mode, and migrate missing starts", () => {
  const p = fixture();
  p.magnetic = true;
  p.clips = [
    clip("0", 0),
    {
      ...clip("a1", 0),
      trackId: "A1",
      order: 0,
      timelineStart: 3,
      transitionOut: { type: "none", duration: 0 },
    },
    {
      ...clip("a2", 1),
      trackId: "A2",
      order: 0,
      timelineStart: 6,
      transitionOut: { type: "none", duration: 0 },
    },
  ];
  useTimelineStore.getState().setProject(p);
  const loaded = useTimelineStore.getState().project.clips;
  assert.equal(loaded.find((c) => c.id === "a1")?.timelineStart, 3);
  assert.equal(loaded.find((c) => c.id === "a2")?.timelineStart, 6);

  useTimelineStore.getState().moveClipTo("a1", 9, "A1");
  assert.equal(
    useTimelineStore.getState().project.clips.find((c) => c.id === "a1")
      ?.timelineStart,
    9,
  );

  // Legacy project where A1 clips had undefined timelineStart
  const legacyA1 = [
    {
      ...clip("l1", 0),
      trackId: "A1" as const,
      order: 0,
      timelineStart: undefined as unknown as number,
    },
    {
      ...clip("l2", 1),
      trackId: "A1" as const,
      order: 1,
      timelineStart: undefined as unknown as number,
    },
  ];
  const migrated = normalize(legacyA1, 30, true);
  assert.deepEqual(
    migrated.map((c) => c.timelineStart),
    [0, 4],
  );
});

import { test } from "node:test";
import assert from "node:assert/strict";
import {
  newProject,
  normalize,
  type TimelineClip,
} from "../src/types/timeline";
import { useTimelineStore as store } from "../src/lib/store";
import { validateProject } from "../src/server/validate";
const clip = (
  id: string,
  trackId: TimelineClip["trackId"],
  start: number,
): TimelineClip => ({
  id,
  assetId: "source",
  trackId,
  timelineStart: start,
  order: Number(id) || 0,
  sourceStart: 0,
  sourceEnd: 2,
  speed: 1,
  volume: 1,
  transitionOut: { type: "none", duration: 0 },
});
function fixture() {
  const p = newProject();
  p.magnetic = false;
  p.assets = [
    {
      id: "source",
      name: "Video",
      type: "video",
      tag: "BODY",
      duration: 10,
      localPath: "C:/source.mp4",
      audioChannels: 2,
    },
  ];
  p.clips = [clip("1", "V1", 1), clip("2", "V2", 2), clip("3", "A1", 3)];
  store.getState().setProject(p);
  store.temporal.getState().clear();
  return p;
}
test("free placement survives loading, trim, speed, delete and undo without closing gaps", () => {
  fixture();
  store.getState().updateClip("1", { sourceEnd: 1, speed: 2 });
  assert.deepEqual(
    store.getState().project.clips.map((c) => c.timelineStart),
    [1, 2, 3],
  );
  store.getState().select("2");
  store.getState().remove();
  assert.deepEqual(
    store.getState().project.clips.map((c) => c.timelineStart),
    [1, 3],
  );
  store.temporal.getState().undo();
  assert.equal(store.getState().project.clips.length, 3);
});
test("overlay tracks retain independent positions with magnetic primary track", () => {
  const clips = normalize(
    [clip("1", "V1", 5), clip("2", "V2", 3), clip("3", "V3", 4)],
    30,
    true,
  );
  assert.deepEqual(
    clips.map((c) => c.timelineStart),
    [0, 3, 4],
  );
});
test("cross-track drag preserves timing and is one undo step", () => {
  fixture();
  const p = structuredClone(store.getState().project);
  store.getState().moveClipTo("1", 4, "V3");
  const c = store.getState().project.clips.find((c) => c.id === "1")!;
  assert.equal(c.trackId, "V3");
  assert.equal(c.timelineStart, 4);
  store.temporal.getState().undo();
  assert.deepEqual(store.getState().project, p);
});
test("persistent mixed group selects together, moves with offsets and duplicates independently", () => {
  fixture();
  const text = store.getState().addText(1.5);
  store.getState().select("1");
  store.getState().select(text, true);
  store.getState().groupSelection();
  const group = store.getState().project.clips[0].groupId;
  assert.ok(group);
  store.getState().select(null);
  store.getState().select(text);
  assert.deepEqual(new Set(store.getState().selectedIds), new Set(["1", text]));
  store.getState().moveSelectionTo(4);
  assert.equal(store.getState().project.texts![0].start, 4.5);
  assert.equal(store.getState().project.clips[0].timelineStart, 4);
  store.getState().duplicate();
  const copies = [
    ...store.getState().project.clips,
    ...store.getState().project.texts!,
  ].filter((v) => store.getState().selectedIds.includes(v.id));
  assert.equal(copies.length, 2);
  assert.ok(copies[0].groupId);
  assert.equal(copies[0].groupId, copies[1].groupId);
  assert.notEqual(copies[0].groupId, group);
});
test("group lock blocks clip and text editing, removal and movement until unlocked", () => {
  fixture();
  const text = store.getState().addText(1.5);
  store.getState().select("1");
  store.getState().select(text, true);
  store.getState().groupSelection();
  store.getState().toggleGroupLock();
  const before = structuredClone(store.getState().project);
  store.getState().updateClip("1", { sourceEnd: 1 });
  store.getState().updateText(text, { text: "changed" });
  store.getState().deleteText(text);
  store.getState().moveSelectionTo(8);
  store.getState().remove();
  assert.deepEqual(store.getState().project, before);
  store.getState().select(text);
  store.getState().toggleGroupLock();
  store.getState().remove();
  assert.equal(store.getState().project.texts!.length, 0);
  assert.ok(!store.getState().project.clips.some((c) => c.id === "1"));
});
test("new layout fields validate and invalid tracks or positions are rejected", () => {
  const p = fixture();
  p.visualTracks = ["V1", "V2", "V3"];
  validateProject(p);
  assert.throws(() => validateProject({ ...p, visualTracks: ["A1"] }));
  assert.throws(() =>
    validateProject({ ...p, clips: [{ ...p.clips[0], timelineStart: -1 }] }),
  );
  assert.throws(() =>
    validateProject({ ...p, clips: [{ ...p.clips[0], scale: Infinity }] }),
  );
});
test("duplicating a free group preserves gaps across visual tracks", () => {
  fixture();
  store.getState().select("1");
  store.getState().select("2", true);
  store.getState().groupSelection();
  const before = store
    .getState()
    .project.clips.filter((c) => store.getState().selectedIds.includes(c.id));
  store.getState().duplicate();
  const copies = store
    .getState()
    .project.clips.filter((c) => store.getState().selectedIds.includes(c.id));
  assert.equal(copies.length, 2);
  assert.equal(
    copies[1].timelineStart - copies[0].timelineStart,
    before[1].timelineStart - before[0].timelineStart,
  );
});
test("image layers can extend beyond their default duration and reject audio tracks", () => {
  const p = fixture();
  p.assets[0].type = "image";
  p.assets[0].audioChannels = undefined;
  p.clips = p.clips.filter((c) => c.trackId !== "A1");
  store.getState().setProject(p);
  store.getState().updateClip("1", { sourceEnd: 15 });
  assert.equal(store.getState().project.clips[0].sourceEnd, 15);
  validateProject(store.getState().project);
  assert.throws(() =>
    validateProject({ ...p, clips: [{ ...p.clips[0], trackId: "A1" }] }),
  );
});

test("free tracks repair overlaps in order while retaining gaps and cross-layer timing", () => {
  const clips = normalize(
    [
      clip("1", "V1", 1),
      clip("2", "V1", 2),
      clip("3", "V1", 8),
      clip("4", "V2", 1),
      clip("5", "V2", 1),
    ],
    30,
    false,
  );
  assert.deepEqual(
    clips.filter((c) => c.trackId === "V1").map((c) => c.timelineStart),
    [1, 3, 8],
  );
  assert.deepEqual(
    clips.filter((c) => c.trackId === "V2").map((c) => c.timelineStart),
    [1, 3],
  );
  assert.equal(clips.find((c) => c.id === "4")!.timelineStart, 1);
  assert.deepEqual(normalize(clips, 30, false), clips);
});

test("moving, adding and extending a free clip never overlaps its track and undo restores it", () => {
  const p = fixture();
  p.clips = [clip("1", "V1", 0), clip("2", "V1", 3), clip("3", "V2", 0)];
  store.getState().setProject(p);
  const assertSeparated = () => {
    for (const track of ["V1", "V2", "A1", "A2"]) {
      const clips = store
        .getState()
        .project.clips.filter((c) => c.trackId === track);
      for (let i = 1; i < clips.length; i++)
        assert.ok(
          clips[i].timelineStart >=
            clips[i - 1].timelineStart +
              (clips[i - 1].sourceEnd - clips[i - 1].sourceStart) /
                clips[i - 1].speed -
              1e-8,
        );
    }
  };
  const before = structuredClone(store.getState().project);
  store.getState().moveClipTo("2", 1, "V1");
  assertSeparated();
  store.temporal.getState().undo();
  assert.deepEqual(store.getState().project, before);
  store.getState().updateClip("1", { sourceEnd: 5 });
  assertSeparated();
  store.getState().addClip("source", "V1", undefined, 1);
  assertSeparated();
  store.getState().moveClipTo("3", 1, "V1");
  assertSeparated();
});

test("magnetic overlay layers also prevent same-track overlaps", () => {
  const clips = normalize(
    [clip("1", "V2", 2), clip("2", "V2", 3), clip("3", "V3", 2)],
    60,
    true,
  );
  assert.deepEqual(
    clips.map((c) => c.timelineStart),
    [2, 4, 2],
  );
});

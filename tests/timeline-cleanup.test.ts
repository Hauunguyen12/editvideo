import assert from "node:assert/strict";
import test from "node:test";
import { cleanupTrack } from "../src/lib/timeline-cleanup";
import { newProject, type TimelineClip } from "../src/types/timeline";

const clip = (id: string, at: number, duration: number, order: number): TimelineClip => ({
  id, assetId: id, timelineStart: at, sourceStart: 0, sourceEnd: duration,
  order, trackId: "V1", speed: 1, volume: 1, transitionOut: { type: "none", duration: 0 },
});

test("black cleanup trims brief edge frames, keeps internal and long black, and closes gaps", () => {
  const a = clip("a", 0, 2, 0);
  a.transitionOut = { type: "fadeblack", duration: 0.3 };
  const b = clip("b", 3, 2, 1);
  const p = { ...newProject(), magnetic: false, clips: [a, b] };
  const result = cleanupTrack(p, "V1", "black", new Map([
    ["a", [{ start: 0, end: 0.100001 }, { start: 1, end: 1.1 }, { start: 1.9, end: 2 }]],
    ["b", [{ start: 0, end: 0.5 }]],
  ])).project;
  assert.equal(result.clips[0].sourceStart, 0.1);
  assert.equal(result.clips[0].sourceEnd, 1.9);
  assert.equal(result.clips[0].transitionOut.type, "none");
  assert.equal(result.clips[1].timelineStart, 1.8);
  assert.equal(result.clips[1].sourceStart, 0);
});

test("scrap cleanup keeps other tracks in place and respects linked and locked clips", () => {
  const clips = [clip("a", 0, 2, 0), clip("tiny", 2, 0.2, 1), clip("b", 2.2, 1, 2)];
  const audio = { ...clip("audio", 1, 5, 0), trackId: "A1" as const };
  const p = { ...newProject(), clips: [...clips, audio] };
  const result = cleanupTrack(p, "V1", "scraps").project;
  assert.deepEqual(result.clips.map((c) => [c.id, c.timelineStart]), [["a", 0], ["b", 2], ["audio", 1]]);
  assert.equal(result.clips[2], audio);
  for (const protectedProject of [
    { ...p, lockedTracks: ["V1" as const] },
    { ...p, clips: [{ ...clips[0], groupId: "linked" }, ...clips.slice(1), audio] },
  ]) assert.equal(cleanupTrack(protectedProject, "V1", "scraps").project, protectedProject);
});

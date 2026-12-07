import { test } from "node:test";
import assert from "node:assert/strict";
import { detectSilences, keepRanges, SoundData } from "../src/lib/editing";
import { useTimelineStore as store, commitTrimGesture } from "../src/lib/store";
import { newProject, normalize, TimelineClip } from "../src/types/timeline";
function setup() {
  const p = newProject();
  p.assets = [
    {
      id: "v",
      name: "Video",
      localPath: "C:/video.mp4",
      type: "video",
      tag: "BODY",
      duration: 6,
      audioChannels: 2,
    },
  ];
  const clip = (id: string, order: number): TimelineClip => ({
    id,
    assetId: "v",
    trackId: "V1",
    order,
    sourceStart: 0,
    sourceEnd: 6,
    timelineStart: 0,
    speed: 1,
    volume: 1,
    transitionOut: { type: "none", duration: 0 },
  });
  p.clips = normalize([clip("a", 0), clip("b", 1), clip("c", 2)]);
  store.getState().setProject(p);
  store.temporal.getState().clear();
  return store.getState();
}
test("silence detector respects trim, minimum pause, threshold and speech padding", () => {
  const data: SoundData = {
    hasAudio: true,
    duration: 3,
    step: 0.02,
    peaks: Array(150).fill(0.3),
    rms: Array.from({ length: 150 }, (_, i) => (i >= 50 && i < 100 ? 0 : 0.2)),
  };
  const cuts = detectSilences(data, 0, 3, -35, 0.35, 0.08);
  assert.equal(cuts.length, 1);
  assert.ok(Math.abs(cuts[0].start - 1.08) < 0.00001);
  assert.ok(Math.abs(cuts[0].end - 1.92) < 0.00001);
  assert.equal(detectSilences(data, 0, 0.9).length, 0);
  assert.equal(detectSilences(data, 1.4, 1.5).length, 0);
  assert.deepEqual(keepRanges(0, 3, cuts), [
    { start: 0, end: 1.08 },
    { start: 1.92, end: 3 },
  ]);
});
test("batch selection, duplicate, delete and undo operate on all selected clips", () => {
  let s = setup();
  s.select("a");
  s.select("c", true);
  s.duplicate();
  let p = store.getState().project;
  assert.equal(p.clips.length, 5);
  assert.equal(store.getState().selectedIds.length, 2);
  store.getState().remove();
  assert.equal(store.getState().project.clips.length, 3);
  store.temporal.getState().undo();
  assert.equal(store.getState().project.clips.length, 5);
  store.temporal.getState().undo();
  assert.equal(store.getState().project.clips.length, 3);
});
test("selection and clipboard changes do not consume undo entries", () => {
  const s = setup();
  s.select("a");
  s.copy();
  s.select("b");
  assert.equal(store.temporal.getState().pastStates.length, 0);
  s.updateClip("b", { volume: 0.5 });
  s.select("c");
  s.copy();
  store.temporal.getState().undo();
  assert.equal(store.getState().project.clips[1].volume, 1);
});
test("one trim undo restores exact neighboring transition durations", () => {
  const s = setup();
  s.updateClip("a", { transitionOut: { type: "fade", duration: 1 } });
  const before = store.getState().project;
  store.temporal.getState().clear();
  store.temporal.getState().pause();
  s.updateClip("a", { sourceEnd: 0.3 });
  s.updateClip("a", { sourceEnd: 1 });
  commitTrimGesture(before);
  assert.equal(store.temporal.getState().pastStates.length, 1);
  store.temporal.getState().undo();
  assert.deepEqual(store.getState().project, before);
});
test("duplicate without a selection never pastes an older clipboard", () => {
  const s = setup();
  s.select("a");
  s.copy();
  s.select(null);
  s.duplicate();
  assert.equal(store.getState().project.clips.length, 3);
  assert.equal(store.temporal.getState().pastStates.length, 0);
});
test("track lock blocks trim, delete, split, reorder, duplicate and silence edits", () => {
  const s = setup();
  s.select("a");
  s.patchProject({ lockedTracks: ["V1"] });
  const initial = JSON.stringify(store.getState().project.clips);
  s.updateClip("a", { sourceEnd: 2 });
  s.split(1);
  s.reorder("a", "b");
  s.duplicate();
  s.removeSilences("a", [{ start: 1, end: 2 }]);
  s.remove();
  assert.equal(JSON.stringify(store.getState().project.clips), initial);
});
test("pause removal creates frame-aligned source segments in one undo step", () => {
  const s = setup();
  s.select("a");
  s.updateClip("a", { speed: 2 });
  store.temporal.getState().clear();
  s.removeSilences("a", [
    { start: 1, end: 2 },
    { start: 3, end: 4 },
  ]);
  const clips = store.getState().project.clips;
  assert.equal(clips.length, 5);
  assert.deepEqual(
    clips.slice(0, 3).map((c) => [c.sourceStart, c.sourceEnd]),
    [
      [0, 1],
      [2, 3],
      [4, 6],
    ],
  );
  assert.deepEqual(
    clips.slice(0, 3).map((c) => c.timelineStart),
    [0, 0.5, 1],
  );
  assert.equal(store.temporal.getState().pastStates.length, 1);
  store.temporal.getState().undo();
  assert.equal(store.getState().project.clips.length, 3);
  assert.equal(store.getState().project.clips[0].sourceEnd, 6);
});
test("quick Q/W trim uses playback speed and mute is preserved on split", () => {
  const s = setup();
  s.select("a");
  s.updateClip("a", { speed: 2 });
  s.trimTo(0.5, "start");
  assert.equal(store.getState().project.clips[0].sourceStart, 1);
  s.toggleMute();
  s.split(0.5);
  assert.ok(
    store
      .getState()
      .project.clips.slice(0, 2)
      .every((c) => c.muted),
  );
});

test("batch speed changes unlocked selection in one undo step",()=>{const s=setup();s.select("a");s.select("b",true);s.setSelectedSpeed(2);assert.deepEqual(store.getState().project.clips.map(c=>c.speed),[2,2,1]);assert.equal(store.getState().project.clips[2].timelineStart,6);store.temporal.getState().undo();assert.deepEqual(store.getState().project.clips.map(c=>c.speed),[1,1,1]);store.getState().patchProject({lockedTracks:["V1"]});store.getState().setSelectedSpeed(.5);assert.deepEqual(store.getState().project.clips.map(c=>c.speed),[1,1,1]);});

test("remove media removes its clips in one undo, preserves other sources, and respects locked tracks",()=>{const s=setup();s.addAssets([{...s.project.assets[0],id:"other",name:"Other"}]);s.removeAsset("v");assert.equal(store.getState().project.clips.length,0);assert.deepEqual(store.getState().project.assets.map(a=>a.id),["other"]);store.temporal.getState().undo();assert.equal(store.getState().project.clips.length,3);assert.equal(store.getState().project.assets.length,2);store.getState().patchProject({lockedTracks:["V1"]});store.getState().removeAsset("v");assert.equal(store.getState().project.clips.length,3);assert.equal(store.getState().project.assets.length,2);});

test("source drop inserts the full source before a target in one undo step",()=>{const s=setup();s.addClip("v","V1","b");const clips=store.getState().project.clips;assert.equal(clips.length,4);assert.equal(clips[0].id,"a");assert.equal(clips[2].id,"b");assert.equal(clips[1].sourceEnd,6);assert.deepEqual(clips.map(c=>c.timelineStart),[0,6,12,18]);store.temporal.getState().undo();assert.deepEqual(store.getState().project.clips.map(c=>c.id),["a","b","c"]);store.getState().patchProject({lockedTracks:["A2"]});store.getState().addClip("v","A2");assert.equal(store.getState().project.clips.length,3);});

test("source compatibility rejects audio on V1 and silent video on audio tracks",()=>{const s=setup();s.addAssets([{...s.project.assets[0],id:"silent",audioChannels:0},{...s.project.assets[0],id:"audio",type:"audio"}]);s.addClip("silent","A1");s.addClip("audio","V1");assert.equal(store.getState().project.clips.length,3);s.addClip("audio","A2");assert.equal(store.getState().project.clips.at(-1)?.trackId,"A2");});

test("mixed text and clip selection copies, pastes and deletes in one undo step",()=>{const s=setup(),text=s.addText(7);s.select("b");s.select(text,true);s.copy();assert.equal(store.getState().clipboard?.texts?.length,1);s.paste();let p=store.getState().project;assert.equal(p.clips.length,4);assert.equal(p.texts?.length,2);assert.equal(p.texts?.[1].start,13);s.remove();assert.equal(store.getState().project.clips.length,3);assert.equal(store.getState().project.texts?.length,1);store.temporal.getState().undo();assert.equal(store.getState().project.clips.length,4);assert.equal(store.getState().project.texts?.length,2);});
test("moving a mixed group follows magnetic source order and shifts selected text only",()=>{const s=setup(),text=s.addText(7),other=s.addText(2);s.select("b");s.select(text,true);s.moveSelectionTo(0);const p=store.getState().project;assert.equal(p.clips[0].id,"b");assert.equal(p.texts?.find(t=>t.id===text)?.start,1);assert.equal(p.texts?.find(t=>t.id===other)?.start,2);store.temporal.getState().undo();assert.equal(store.getState().project.clips[1].id,"b");assert.equal(store.getState().project.texts?.find(t=>t.id===text)?.start,7);});

test("split a mixed selection cuts only selected video and text in one undo",()=>{const s=setup(),t=s.addText(0),other=s.addText(0);s.select("a");s.select(t,true);s.split(1);assert.equal(store.getState().project.clips.length,4);assert.equal(store.getState().project.texts?.length,3);assert.equal(store.getState().project.texts?.find(v=>v.id===other)?.end,3);store.temporal.getState().undo();assert.equal(store.getState().project.clips.length,3);assert.equal(store.getState().project.texts?.length,2);});

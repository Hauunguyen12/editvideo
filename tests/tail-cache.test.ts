import test from "node:test";
import assert from "node:assert/strict";
import { newProject, normalize, type TimelineClip } from "../src/types/timeline";
import {
  buildHookProject,
  buildTailProject,
  canUseTailCache,
} from "../src/server/ffmpeg/tail-cache";

function makeClip(
  id: string,
  trackId: TimelineClip["trackId"],
  timelineStart: number,
  duration = 3,
  patch: Partial<TimelineClip> = {},
): TimelineClip {
  return {
    id,
    assetId: "a1",
    trackId,
    order: 0,
    sourceStart: 0,
    sourceEnd: duration,
    timelineStart,
    speed: 1,
    volume: 1,
    transitionOut: { type: "none", duration: 0 },
    ...patch,
  };
}

function baseProject() {
  const p = newProject();
  p.fps = 30;
  p.magnetic = true;
  p.assets = [
    {
      id: "a1",
      name: "hook1.mp4",
      localPath: "C:/hook1.mp4",
      type: "video",
      tag: "HOOK",
      duration: 3,
      audioChannels: 2,
    },
    {
      id: "h2",
      name: "hook2.mp4",
      localPath: "C:/hook2.mp4",
      type: "video",
      tag: "HOOK",
      duration: 5,
      audioChannels: 2,
    },
    {
      id: "bgm",
      name: "bgm.mp3",
      localPath: "C:/bgm.mp3",
      type: "audio",
      tag: "BGM",
      duration: 10,
      audioChannels: 2,
    },
  ];
  p.clips = normalize(
    [
      makeClip("v1-0", "V1", 0, 3, { order: 0 }),
      makeClip("v1-1", "V1", 3, 4, { order: 1 }),
    ],
    30,
    true,
  );
  return p;
}

test("canUseTailCache approves clean magnetic split and shifts tail/hook projects", () => {
  const p = baseProject();
  p.clips.push(makeClip("a1-pre", "A1", 0.5, 2));
  p.clips.push(makeClip("a1-post", "A1", 3.5, 2));
  p.texts = [
    {
      id: "t-pre",
      text: "Hook text",
      start: 0,
      end: 2.5,
      x: 50,
      y: 50,
      fontSize: 48,
      color: "#ffffff",
      background: true,
      bold: true,
      font: "sans",
    },
    {
      id: "t-post",
      text: "Body text",
      start: 3,
      end: 6,
      x: 50,
      y: 50,
      fontSize: 48,
      color: "#ffffff",
      background: true,
      bold: true,
      font: "sans",
    },
  ];

  const check = canUseTailCache(p, 2);
  assert.equal(check.eligible, true);
  assert.equal(check.splitTime, 3);

  const tail = buildTailProject(p, check.splitTime!);
  assert.equal(tail.clips.find((c) => c.id === "v1-1")?.timelineStart, 0);
  assert.equal(tail.clips.find((c) => c.id === "a1-post")?.timelineStart, 0.5);
  assert.equal(tail.clips.some((c) => c.id === "a1-pre"), false);
  assert.deepEqual(
    tail.texts?.map((t) => [t.id, t.start, t.end]),
    [["t-post", 0, 3]],
  );

  const hook = buildHookProject(p, "h2", check.splitTime!);
  assert.equal(hook.clips.find((c) => c.id === "v1-0")?.assetId, "h2");
  assert.equal(hook.clips.find((c) => c.id === "v1-0")?.sourceEnd, 5);
  assert.equal(hook.clips.some((c) => c.id === "a1-pre"), true);
  assert.equal(hook.clips.some((c) => c.id === "a1-post"), false);
  assert.deepEqual(
    hook.texts?.map((t) => t.id),
    ["t-pre"],
  );
});

test("canUseTailCache rejects single variant, non-magnetic, transitionOut, and crossing BGM/Text", () => {
  const single = baseProject();
  assert.equal(canUseTailCache(single, 1).eligible, false);

  const free = baseProject();
  free.magnetic = false;
  assert.equal(canUseTailCache(free, 2).eligible, false);

  const withTrans = baseProject();
  withTrans.clips[0] = {
    ...withTrans.clips[0],
    transitionOut: { type: "fade", duration: 0.5 },
  };
  assert.equal(canUseTailCache(withTrans, 2).eligible, false);

  const withCrossingBgm = baseProject();
  withCrossingBgm.clips.push(makeClip("bgm-1", "A2", 0, 7, { assetId: "bgm" }));
  assert.equal(canUseTailCache(withCrossingBgm, 2).eligible, false);

  const withCrossingText = baseProject();
  withCrossingText.texts = [
    {
      id: "t-cross",
      text: "Cross",
      start: 2,
      end: 4,
      x: 50,
      y: 50,
      fontSize: 48,
      color: "#ffffff",
      background: true,
      bold: true,
      font: "sans",
    },
  ];
  assert.equal(canUseTailCache(withCrossingText, 2).eligible, false);
});

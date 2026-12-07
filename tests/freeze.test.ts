import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { newProject, normalize, clipDuration, type TimelineClip } from "../src/types/timeline";
import { useTimelineStore } from "../src/lib/store";
import { validateProject } from "../src/server/validate";
import { buildRender } from "../src/server/ffmpeg/builder";
import { command, probe } from "../src/server/media";

const vClip = (
  id: string,
  assetId: string,
  trackId: TimelineClip["trackId"],
  duration = 5,
): TimelineClip => ({
  id,
  assetId,
  trackId,
  order: 0,
  sourceStart: 0,
  sourceEnd: duration,
  timelineStart: 0,
  speed: 1,
  volume: 1,
  transitionOut: { type: "none", duration: 0 },
});

test("freeze inserts a muted still frame segment, shifts remainder, and undoes cleanly", () => {
  const p = newProject();
  p.fps = 30;
  p.assets = [
    {
      id: "v1",
      name: "talk.mp4",
      localPath: "C:/talk.mp4",
      type: "video",
      tag: "BODY",
      duration: 5,
      audioChannels: 2,
    },
  ];
  p.clips = normalize([vClip("c1", "v1", "V1", 5)], 30, true);
  useTimelineStore.getState().setProject(p);
  useTimelineStore.temporal.getState().clear();
  useTimelineStore.getState().select("c1");

  useTimelineStore.getState().freeze(2, 3);
  const frozenClips = useTimelineStore.getState().project.clips;
  assert.equal(frozenClips.length, 3);
  assert.equal(frozenClips[0].sourceEnd, 2);
  assert.equal(frozenClips[1].freezeAt, 2);
  assert.equal(frozenClips[1].muted, true);
  assert.equal(clipDuration(frozenClips[1]), 3);
  assert.equal(frozenClips[1].timelineStart, 2);
  assert.equal(frozenClips[2].sourceStart, 2);
  assert.equal(frozenClips[2].timelineStart, 5);
  validateProject(useTimelineStore.getState().project);

  // Frozen segment can extend beyond original source duration like an image
  useTimelineStore.getState().updateClip(frozenClips[1].id, { sourceEnd: 9 });
  assert.equal(
    clipDuration(useTimelineStore.getState().project.clips[1]),
    9,
  );
  validateProject(useTimelineStore.getState().project);

  // Undo restores original clip
  useTimelineStore.temporal.getState().undo();
  useTimelineStore.temporal.getState().undo();
  const undone = useTimelineStore.getState().project.clips;
  assert.equal(undone.length, 1);
  assert.equal(undone[0].sourceEnd, 5);
  assert.equal(undone[0].freezeAt, undefined);
});

test("validateProject rejects invalid freezeAt bounds or audio-track freeze", () => {
  const p = newProject();
  p.assets = [
    {
      id: "v1",
      name: "talk.mp4",
      localPath: "C:/talk.mp4",
      type: "video",
      tag: "BODY",
      duration: 4,
    },
  ];
  assert.throws(() =>
    validateProject({
      ...p,
      clips: [{ ...vClip("c1", "v1", "V1", 2), freezeAt: 9 }],
    }),
  );
  assert.throws(() =>
    validateProject({
      ...p,
      clips: [{ ...vClip("a1", "v1", "A1", 2), freezeAt: 1 }],
    }),
  );
});

test("FFmpeg renders frozen video frame cleanly on V1 fast path and V2 layered path", async () => {
  const dir = path.resolve("storage/test/freeze");
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  try {
    // 0..0.5s pure red, 0.5..1.0s pure blue
    const changing = path.join(dir, "change.mp4");
    await command("ffmpeg", [
      "-v", "error", "-y",
      "-f", "lavfi", "-i", "color=c=0xdc2626:s=160x160:r=30:d=0.5",
      "-f", "lavfi", "-i", "color=c=0x2563eb:s=160x160:r=30:d=0.5",
      "-filter_complex", "[0:v][1:v]concat=n=2:v=1:a=0[v]",
      "-map", "[v]", "-c:v", "libx264", "-pix_fmt", "yuv420p", changing,
    ]);
    const asset = await probe(changing);
    const p = newProject();
    p.aspectRatio = "9:16";
    p.fps = 30;
    p.assets = [asset];
    // Freeze at 0.75s (blue section) for 1.5s, inserted cleanly at start
    p.clips = normalize(
      [
        {
          ...vClip("fr", asset.id, "V1", 1.5),
          sourceStart: 0,
          sourceEnd: 1.5,
          freezeAt: 0.75,
          muted: true,
          volume: 0,
        },
        { ...vClip("rest", asset.id, "V1", 1.0), order: 1, sourceStart: 0, sourceEnd: 1.0 },
      ],
      30,
      true,
    );

    const outFast = path.join(dir, "fast.mp4");
    await command("ffmpeg", buildRender(p, outFast).args);
    const sample = (file: string, t: number) =>
      execFileSync("ffmpeg", [
        "-v", "error", "-ss", String(t), "-i", file, "-frames:v", "1",
        "-vf", "scale=1:1", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1",
      ]);

    // Inside frozen window (1.1s): holds blue even though it is after 0.5s
    const pxFrozen = sample(outFast, 1.1);
    assert.ok(pxFrozen[2] > 180 && pxFrozen[0] < 80, `fast freeze should hold blue, got ${pxFrozen[0]},${pxFrozen[2]}`);
    // Inside live clip window (1.65s = 0.15s into rest): plays red
    const pxLive = sample(outFast, 1.65);
    assert.ok(pxLive[0] > 180 && pxLive[2] < 80, `after freeze should resume red, got ${pxLive[0]},${pxLive[2]}`);

    // Layered path check: frozen clip overlaid on V2
    p.visualTracks = ["V1", "V2"];
    p.clips = normalize(
      [
        { ...vClip("bg", asset.id, "V1", 1.0), sourceStart: 0, sourceEnd: 0.4 },
        {
          ...vClip("fgFreeze", asset.id, "V2", 0.5),
          sourceStart: 0,
          sourceEnd: 0.5,
          freezeAt: 0.75,
          muted: true,
          volume: 0,
        },
      ],
      30,
      true,
    );
    const outLayer = path.join(dir, "layered.mp4");
    await command("ffmpeg", buildRender(p, outLayer).args);
    const pxLayer = sample(outLayer, 0.2);
    assert.ok(pxLayer[2] > 180 && pxLayer[0] < 80, `layered V2 freeze should show blue over V1 red, got ${pxLayer[0]},${pxLayer[2]}`);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

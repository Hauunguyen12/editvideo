import { clipFrames, normalize, type ProjectState, type TimelineClip, type TrackId } from "@/types/timeline";
import type { TimeRange } from "./editing";

export const blackFlashLimit = 0.25;
export const scrapLimit = 0.2;

export function trimBlackEdges(clip: TimelineClip, fps: number, ranges: TimeRange[]) {
  const { sourceStart: start, sourceEnd: end, speed } = clip;
  const step = speed / fps;
  const frames = clipFrames(clip, fps);
  const limit = Math.floor(blackFlashLimit * fps);
  const head = ranges.find((r) => r.start <= start + 0.00001 && r.end > start);
  const tail = ranges.find((r) => r.start < end && r.end >= end - 0.00001);
  const headFrames = head ? Math.ceil((head.end - start) / step - 0.001) : 0;
  const tailFrames = tail ? Math.ceil((end - tail.start) / step - 0.001) : 0;
  const left = headFrames <= limit ? headFrames : 0;
  const right = tailFrames <= limit ? tailFrames : 0;
  if ((!left && !right) || left + right >= frames) return clip;
  return { ...clip, sourceStart: start + left * step, sourceEnd: end - right * step };
}

export function cleanupTrack(
  p: ProjectState,
  track: TrackId,
  action: "black" | "scraps",
  detected: ReadonlyMap<string, TimeRange[]> = new Map(),
) {
  const list = p.clips.filter((c) => c.trackId === track)
    .sort((a, b) => a.timelineStart - b.timelineStart || a.order - b.order);
  if (p.lockedTracks?.includes(track) || list.some((c) => c.groupId))
    return { project: p, count: 0 };
  const survivors = action === "scraps"
    ? list.filter((c) => clipFrames(c, p.fps) / p.fps > scrapLimit)
    : list;
  // Keep a track intact if every clip qualifies as a scrap.
  if (!survivors.length) return { project: p, count: 0 };
  const nextBefore = new Map(list.map((c, i) => [c.id, list[i + 1]]));
  let count = list.length - survivors.length;
  const edited = survivors.map((original, i) => {
    const c = action === "black"
      ? trimBlackEdges(original, p.fps, detected.get(original.id) ?? [])
      : original;
    const reset = (action === "black" && c.transitionOut.type === "fadeblack") ||
      (action === "scraps" && nextBefore.get(c.id) !== survivors[i + 1]);
    if (action === "black" && (c !== original || reset)) count++;
    return { ...c, order: i, transitionOut: reset ? { type: "none" as const, duration: 0 } : c.transitionOut };
  });
  let cursor = 0;
  const packed = p.magnetic !== false && track === "V1"
    ? normalize(edited, p.fps, true)
    : edited.map((c) => {
      const timelineStart = cursor / p.fps;
      cursor += clipFrames(c, p.fps);
      return { ...c, timelineStart };
    });
  const byId = new Map(packed.map((c) => [c.id, c]));
  const moved = packed.filter((c, i) => c.timelineStart !== survivors[i].timelineStart).length;
  if (!count && !moved) return { project: p, count: 0 };
  return {
    project: { ...p, clips: p.clips.flatMap((c) => c.trackId !== track ? [c] : byId.get(c.id) ? [byId.get(c.id)!] : []) },
    count: count || moved,
  };
}

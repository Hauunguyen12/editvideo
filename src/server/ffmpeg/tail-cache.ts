import {
  ProjectState,
  TimelineClip,
  clipTimelineDuration,
  normalize,
} from "@/types/timeline";

const EPSILON = 1e-6;

export interface TailCacheCheck {
  eligible: boolean;
  reason?: string;
  splitTime?: number;
}

/**
 * Determine whether a batch render can safely render the shared tail (BODY -> CTA)
 * once and concat-copy each hook variant in front of it.
 */
export function canUseTailCache(
  project: ProjectState,
  batchCount = 2,
): TailCacheCheck {
  if (batchCount < 2) {
    return { eligible: false, reason: "Batch has fewer than 2 variants" };
  }
  if (project.magnetic === false) {
    return { eligible: false, reason: "Magnetic timeline is disabled" };
  }
  const v1 = project.clips
    .filter((c) => c.trackId === "V1")
    .sort((a, b) => a.order - b.order);
  if (v1.length < 2) {
    return { eligible: false, reason: "V1 needs at least 2 clips for tail caching" };
  }
  const first = v1[0];
  if (first.transitionOut.type !== "none" && first.transitionOut.duration > 0) {
    return {
      eligible: false,
      reason: "First V1 clip has an outgoing transition",
    };
  }
  const splitTime =
    first.timelineStart + clipTimelineDuration(first, project.fps);

  for (const c of project.clips) {
    if (c.trackId === "V1") continue;
    const start = c.timelineStart;
    const end = c.timelineStart + clipTimelineDuration(c, project.fps);
    if (start < splitTime - EPSILON && end > splitTime + EPSILON) {
      return {
        eligible: false,
        reason: `Clip on ${c.trackId} crosses the hook/body split boundary`,
      };
    }
  }

  for (const t of project.texts ?? []) {
    if (t.start < splitTime - EPSILON && t.end > splitTime + EPSILON) {
      return {
        eligible: false,
        reason: "Text overlay crosses the hook/body split boundary",
      };
    }
  }

  return { eligible: true, splitTime };
}

/** Build the shared tail sub-project starting at `splitTime` shifted to 0s. */
export function buildTailProject(
  project: ProjectState,
  splitTime: number,
): ProjectState {
  const v1Tail = project.clips
    .filter((c) => c.trackId === "V1")
    .sort((a, b) => a.order - b.order)
    .slice(1)
    .map((c, order) => ({
      ...c,
      order,
      timelineStart: Math.max(0, c.timelineStart - splitTime),
    }));

  const otherTail = project.clips
    .filter((c) => c.trackId !== "V1" && c.timelineStart >= splitTime - EPSILON)
    .map((c) => ({
      ...c,
      timelineStart: Math.max(0, c.timelineStart - splitTime),
    }));

  const texts = (project.texts ?? [])
    .filter((t) => t.start >= splitTime - EPSILON)
    .map((t) => ({
      ...t,
      start: Math.max(0, t.start - splitTime),
      end: Math.max(0.01, t.end - splitTime),
    }));

  return {
    ...project,
    clips: normalize([...v1Tail, ...otherTail], project.fps, true),
    texts,
  };
}

/** Build a standalone hook sub-project containing only the replacement hook and pre-split overlays. */
export function buildHookProject(
  project: ProjectState,
  hookAssetId: string,
  splitTime: number,
): ProjectState {
  const asset = project.assets.find((a) => a.id === hookAssetId);
  if (!asset) throw new Error("Invalid hook");

  const v1First = project.clips
    .filter((c) => c.trackId === "V1")
    .sort((a, b) => a.order - b.order)[0];
  if (!v1First) throw new Error("Add a video sequence");

  const hookClip: TimelineClip = {
    ...v1First,
    assetId: hookAssetId,
    order: 0,
    sourceStart: 0,
    sourceEnd: asset.duration,
    timelineStart: 0,
    transitionOut: { type: "none", duration: 0 },
  };

  const preSplitOther = project.clips.filter(
    (c) =>
      c.trackId !== "V1" &&
      c.timelineStart + clipTimelineDuration(c, project.fps) <=
        splitTime + EPSILON,
  );

  const texts = (project.texts ?? []).filter(
    (t) => t.end <= splitTime + EPSILON,
  );

  return {
    ...project,
    clips: normalize([hookClip, ...preSplitOther], project.fps, true),
    texts,
  };
}

import {
  MediaAsset,
  ProjectState,
  TimelineClip,
  TrackId,
  TransitionType,
  normalize,
} from "@/types/timeline";

export interface TransitionOption {
  id: TransitionType;
  label: string;
  short: string;
  badge: string;
}

export const TRANSITION_OPTIONS: readonly TransitionOption[] = [
  { id: "none", label: "Cắt thẳng", short: "Cắt thẳng", badge: "" },
  { id: "slideleft", label: "Trượt trái (Push)", short: "Trượt ←", badge: "←" },
  { id: "slideright", label: "Trượt phải (Push)", short: "Trượt →", badge: "→" },
  { id: "slideup", label: "Trượt lên (Push)", short: "Trượt ↑", badge: "↑" },
  { id: "slidedown", label: "Trượt xuống (Push)", short: "Trượt ↓", badge: "↓" },
  { id: "fade", label: "Hòa tan", short: "Hòa tan", badge: "✕" },
  { id: "fadeblack", label: "Mờ qua đen", short: "Qua đen", badge: "◐" },
  { id: "smoothzoom", label: "Phóng nhẹ", short: "Phóng nhẹ", badge: "⊕" },
] as const;

export const TRANSITION_DURATION_PRESETS = [0.2, 0.25, 0.3, 0.5, 0.8] as const;
export const DEFAULT_TRANSITION_DURATION = 0.25;
export const IMAGE_DURATION_PRESETS = [1.0, 1.5, 2.0, 3.0, 5.0] as const;

export const transitionMeta = (type: TransitionType): TransitionOption =>
  TRANSITION_OPTIONS.find((o) => o.id === type) ?? TRANSITION_OPTIONS[0];

/**
 * Sum outgoing and incoming slide displacement (%) so consecutive Push
 * transitions (e.g. Apply-to-all across carousel images) animate smoothly
 * on both ends of every clip.
 */
export function slideShiftPercent(
  outType: TransitionType,
  outProgress: number,
  inType: TransitionType,
  inProgress: number,
): { x: number; y: number } {
  let x = 0;
  let y = 0;

  if (outProgress > 0) {
    if (outType === "slideleft") x -= outProgress * 100;
    else if (outType === "slideright") x += outProgress * 100;
    else if (outType === "slideup") y -= outProgress * 100;
    else if (outType === "slidedown") y += outProgress * 100;
  }

  const remaining = Math.max(0, 1 - inProgress);
  if (remaining > 0) {
    if (inType === "slideleft") x += remaining * 100;
    else if (inType === "slideright") x -= remaining * 100;
    else if (inType === "slideup") y += remaining * 100;
    else if (inType === "slidedown") y -= remaining * 100;
  }

  return { x, y };
}

/**
 * Build an FFmpeg `overlay` axis expression summing incoming and outgoing
 * slide offsets on V1 magnetic clips. Wraps expressions containing `clip(...)`
 * in single quotes so FFmpeg filtergraph parsing keeps commas intact.
 */
export function buildFfmpegSlideExpr(
  axis: "x" | "y",
  base: number,
  span: number,
  start: number,
  dur: number,
  outType: TransitionType,
  outDur: number,
  inType: TransitionType,
  inDur: number,
): string {
  const parts: string[] = [String(base)];

  if (outDur > 0) {
    const outMatches =
      axis === "x"
        ? outType === "slideleft" || outType === "slideright"
        : outType === "slideup" || outType === "slidedown";
    if (outMatches) {
      const sign = outType === "slideleft" || outType === "slideup" ? "-" : "+";
      parts.push(`${sign}${span}*clip((t-${start + dur - outDur})/${outDur},0,1)`);
    }
  }

  if (inDur > 0) {
    const inMatches =
      axis === "x"
        ? inType === "slideleft" || inType === "slideright"
        : inType === "slideup" || inType === "slidedown";
    if (inMatches) {
      const sign = inType === "slideleft" || inType === "slideup" ? "+" : "-";
      parts.push(`${sign}${span}*(1-clip((t-${start})/${inDur},0,1))`);
    }
  }

  if (parts.length === 1) return parts[0];
  return `'${parts.join("")}'`;
}

const isLocked = (
  c: TimelineClip,
  lockedTracks?: TrackId[],
  lockedGroups?: string[],
) =>
  !!lockedTracks?.includes(c.trackId) ||
  (!!c.groupId && !!lockedGroups?.includes(c.groupId));

/**
 * Apply one transition setting across all consecutive V1 cut points and
 * normalize offsets in a single project patch.
 */
export function applyTransitionToAllV1(
  project: ProjectState,
  transition: TimelineClip["transitionOut"],
): TimelineClip[] {
  const v1 = project.clips
    .filter((c) => c.trackId === "V1")
    .sort((a, b) => a.order - b.order);
  const lastId = v1.length > 0 ? v1[v1.length - 1].id : null;
  const cleanDuration =
    transition.type === "none"
      ? 0
      : Math.max(0.05, Math.min(1, Number(transition.duration) || DEFAULT_TRANSITION_DURATION));

  const nextClips = project.clips.map((c) => {
    if (c.trackId !== "V1" || isLocked(c, project.lockedTracks, project.lockedGroups)) {
      return c;
    }
    if (c.id === lastId) {
      return { ...c, transitionOut: { type: "none" as const, duration: 0 } };
    }
    return {
      ...c,
      transitionOut: { type: transition.type, duration: cleanDuration },
    };
  });

  return normalize(nextClips, project.fps, project.magnetic !== false);
}

/**
 * Batch-set timeline duration for selected image clips (or single image clip).
 */
export function applyDurationToClips(
  project: ProjectState,
  assets: MediaAsset[],
  targetIds: string[],
  durationSeconds: number,
): TimelineClip[] {
  const ids = new Set(targetIds);
  const clamped = Math.max(0.2, Math.min(3600, durationSeconds));
  const next = project.clips.map((c) => {
    if (!ids.has(c.id) || isLocked(c, project.lockedTracks, project.lockedGroups)) {
      return c;
    }
    const asset = assets.find((a) => a.id === c.assetId);
    if (!asset) return c;
    const maxEnd =
      asset.type === "image" || c.freezeAt !== undefined ? 86400 : asset.duration;
    return {
      ...c,
      sourceEnd: Math.max(
        c.sourceStart + 0.05,
        Math.min(maxEnd, c.sourceStart + clamped * c.speed),
      ),
    };
  });
  return normalize(next, project.fps, project.magnetic !== false);
}

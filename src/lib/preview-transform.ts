import {
  ProjectState,
  TimelineClip,
  clipFrames,
  isVisual,
  projectDuration,
} from "@/types/timeline";

export const CLIP_CENTER_SNAP_THRESHOLD = 1.2;
export const PREVIEW_SNAP_THRESHOLD = 1.5;
export const PREVIEW_SNAP_X_TARGETS = [10, 50, 90] as const;
export const PREVIEW_SNAP_Y_TARGETS = [15, 50, 85] as const;

export function computePreviewSnap(
  xPercent: number,
  yPercent: number,
  freeSnap = false,
  threshold = PREVIEW_SNAP_THRESHOLD,
): { x: number; y: number; snapX: number | null; snapY: number | null } {
  let x = Math.max(0, Math.min(100, xPercent));
  let y = Math.max(0, Math.min(100, yPercent));
  let snapX: number | null = null;
  let snapY: number | null = null;

  if (!freeSnap) {
    let bestDx = threshold;
    for (const target of PREVIEW_SNAP_X_TARGETS) {
      const dist = Math.abs(x - target);
      if (dist <= bestDx) {
        bestDx = dist;
        snapX = target;
      }
    }
    if (snapX !== null) x = snapX;

    let bestDy = threshold;
    for (const target of PREVIEW_SNAP_Y_TARGETS) {
      const dist = Math.abs(y - target);
      if (dist <= bestDy) {
        bestDy = dist;
        snapY = target;
      }
    }
    if (snapY !== null) y = snapY;
  }

  return {
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    snapX,
    snapY,
  };
}

export function isClipVisibleAtFrame(
  project: ProjectState,
  clip: TimelineClip,
  frame: number,
): boolean {
  if (!isVisual(clip.trackId)) return false;
  const startFrame = Math.round(clip.timelineStart * project.fps);
  if (frame < startFrame) return false;
  const frames = clipFrames(clip, project.fps);
  const v1 = project.clips
    .filter((c) => c.trackId === "V1")
    .sort((a, b) => a.timelineStart - b.timelineStart || a.order - b.order);
  const isLastMagneticV1 =
    project.magnetic !== false &&
    clip.trackId === "V1" &&
    v1.length > 0 &&
    v1[v1.length - 1].id === clip.id;
  const effectiveFrames = isLastMagneticV1
    ? Math.max(
        frames,
        Math.round((projectDuration(project) - clip.timelineStart) * project.fps),
      )
    : frames;
  return frame < startFrame + effectiveFrames;
}

/**
 * Hit-test visible visual clips at `(xPercent, yPercent)` in reverse render order
 * (topmost visual track first, matching Remotion <Composition> stacking).
 */
export function hitTestVisualClip(
  project: ProjectState,
  frame: number,
  xPercent: number,
  yPercent: number,
): TimelineClip | null {
  const tracks = [
    ...new Set([
      ...(project.visualTracks ?? ["V1"]),
      ...project.clips.filter((c) => isVisual(c.trackId)).map((c) => c.trackId),
    ]),
  ];

  for (let ti = tracks.length - 1; ti >= 0; ti--) {
    const track = tracks[ti];
    const clips = project.clips
      .filter((c) => c.trackId === track)
      .sort((a, b) => b.timelineStart - a.timelineStart || b.order - a.order);
    for (const c of clips) {
      if (!isClipVisibleAtFrame(project, c, frame)) continue;
      const cx = c.x ?? 50;
      const cy = c.y ?? 50;
      const half = 50 * (c.scale ?? 1);
      if (
        xPercent >= cx - half &&
        xPercent <= cx + half &&
        yPercent >= cy - half &&
        yPercent <= cy + half
      ) {
        return c;
      }
    }
  }
  return null;
}

export function computeClipDragMove(
  startXPercent: number,
  startYPercent: number,
  deltaXPercent: number,
  deltaYPercent: number,
  freeSnap: boolean,
): { x: number; y: number; snapX: boolean; snapY: boolean } {
  let x = Math.max(0, Math.min(100, startXPercent + deltaXPercent));
  let y = Math.max(0, Math.min(100, startYPercent + deltaYPercent));
  let snapX = false;
  let snapY = false;

  if (!freeSnap) {
    if (Math.abs(x - 50) <= CLIP_CENTER_SNAP_THRESHOLD) {
      x = 50;
      snapX = true;
    }
    if (Math.abs(y - 50) <= CLIP_CENTER_SNAP_THRESHOLD) {
      y = 50;
      snapY = true;
    }
  }

  return {
    x: Number(x.toFixed(1)),
    y: Number(y.toFixed(1)),
    snapX,
    snapY,
  };
}

export function computeClipScaleResize(
  originalScale: number,
  startRadius: number,
  currentRadius: number,
): number {
  const next = (originalScale * currentRadius) / Math.max(1, startRadius);
  return Number(Math.max(0.1, Math.min(2, next)).toFixed(2));
}

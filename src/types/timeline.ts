export type FunnelTag = string;
export interface TagDefinition {
  id: string;
  label: string;
  color: string;
  system?: boolean;
}
export const TAG_COLOR_PALETTE: string[] = [
  "#f59e0b", // Amber (HOOK)
  "#3b82f6", // Blue (LEAD)
  "#94a3b8", // Slate (BODY)
  "#10b981", // Emerald (CTA)
  "#a855f7", // Purple (BROLL)
  "#06b6d4", // Cyan (VO)
  "#ec4899", // Pink (BGM)
  "#f43f5e", // Rose
  "#f97316", // Orange
  "#84cc16", // Lime
];
export const DEFAULT_TAGS: TagDefinition[] = [
  { id: "HOOK", label: "HOOK", color: "#f59e0b", system: true },
  { id: "LEAD", label: "LEAD", color: "#3b82f6" },
  { id: "BODY", label: "BODY", color: "#94a3b8" },
  { id: "CTA", label: "CTA", color: "#10b981" },
  { id: "BROLL", label: "BROLL", color: "#a855f7" },
  { id: "VO", label: "VO", color: "#06b6d4" },
  { id: "BGM", label: "BGM", color: "#ec4899" },
];
export function normalizeTagId(raw: string): string {
  return raw.trim().replace(/\s+/g, " ").toUpperCase().slice(0, 24);
}
export function resolveProjectTags(
  p?: Pick<ProjectState, "tags" | "assets"> | null,
): TagDefinition[] {
  const source = p?.tags && p.tags.length > 0 ? p.tags : DEFAULT_TAGS;
  const seen = new Set<string>();
  const result: TagDefinition[] = [];
  for (const t of source) {
    const id = normalizeTagId(t.id);
    if (!id || seen.has(id)) continue;
    seen.add(id);
    result.push({
      id,
      label: (t.label || id).trim().slice(0, 24) || id,
      color: /^#[0-9a-f]{6}$/i.test(t.color) ? t.color : "#94a3b8",
      ...(id === "HOOK" || t.system ? { system: true } : {}),
    });
  }
  if (!seen.has("HOOK")) {
    seen.add("HOOK");
    result.unshift({ ...DEFAULT_TAGS[0] });
  }
  for (const a of p?.assets ?? []) {
    const id = normalizeTagId(a.tag || "");
    if (!id || seen.has(id)) continue;
    seen.add(id);
    const preset = DEFAULT_TAGS.find((d) => d.id === id);
    result.push(
      preset ? { ...preset } : { id, label: id, color: "#94a3b8" },
    );
  }
  return result;
}
export function getTagColor(
  tagId: string,
  tags: TagDefinition[] = DEFAULT_TAGS,
): string {
  const id = normalizeTagId(tagId);
  return (
    tags.find((t) => t.id === id)?.color ??
    DEFAULT_TAGS.find((t) => t.id === id)?.color ??
    "#94a3b8"
  );
}
export type TransitionType =
  | "none"
  | "fade"
  | "fadeblack"
  | "slideleft"
  | "slideright"
  | "slideup"
  | "slidedown"
  | "smoothzoom";
export type TrackId = "V1" | "V2" | "V3" | "A1" | "A2";
export const allTracks: TrackId[] = ["V1", "V2", "V3", "A1", "A2"];
export const isVisual = (track: TrackId) => track.startsWith("V");
export interface MediaAsset {
  id: string;
  name: string;
  localPath: string;
  type: "video" | "audio" | "image";
  tag: FunnelTag;
  duration: number;
  width?: number;
  height?: number;
  fps?: number;
  audioChannels?: number;
  thumbnailUrl?: string;
}
export interface ClipColorAdjust {
  temperature?: number;
  tint?: number;
  brightness?: number;
  contrast?: number;
  saturation?: number;
}
export interface ClipChromaKey {
  enabled: boolean;
  color: string;
  similarity: number;
  blend: number;
  despill?: number;
}
export interface TimelineClip {
  id: string;
  assetId: string;
  trackId: TrackId;
  order: number;
  sourceStart: number;
  sourceEnd: number;
  timelineStart: number;
  speed: number;
  volume: number;
  muted?: boolean;
  x?: number;
  y?: number;
  scale?: number;
  color?: ClipColorAdjust;
  chromaKey?: ClipChromaKey;
  freezeAt?: number;
  groupId?: string;
  transitionOut: { type: TransitionType; duration: number };
}
export interface ProjectState {
  id: string;
  parentId?: string | null;
  title: string;
  aspectRatio: "9:16" | "16:9" | "4:5";
  fps: 30 | 60;
  autoDuckBGM: boolean;
  assets: MediaAsset[];
  clips: TimelineClip[];
  lockedTracks?: TrackId[];
  mutedTracks?: TrackId[];
  texts?: TextOverlay[];
  magnetic?: boolean;
  visualTracks?: TrackId[];
  lockedGroups?: string[];
  tags?: TagDefinition[];
}
export interface TextOverlay {
  id: string;
  groupId?: string;
  text: string;
  start: number;
  end: number;
  x: number;
  y: number;
  fontSize: number;
  color: string;
  background: boolean;
  backgroundColor?: "#000000" | "#ffffff";
  bold: boolean;
  font: "sans" | "serif" | "mono";
}
export const clipFrames = (c: TimelineClip, fps: number) =>
  Math.max(1, Math.round(clipDuration(c) * fps));
export const clipTimelineDuration = (c: TimelineClip, fps: number) =>
  clipFrames(c, fps) / fps;
export interface ProjectSummary {
  id: string;
  parentId: string | null;
  title: string;
  updatedAt: string;
  aspectRatio: ProjectState["aspectRatio"];
  assetCount: number;
  clipCount: number;
  thumbnailUrl?: string;
  duration: number;
}
export const dimensions = {
  "9:16": [1080, 1920],
  "4:5": [1080, 1350],
  "16:9": [1920, 1080],
} as const;
export const clipDuration = (c: TimelineClip) =>
  (c.sourceEnd - c.sourceStart) / c.speed;
export function normalize(
  clips: TimelineClip[],
  fps = 30,
  magnetic = true,
): TimelineClip[] {
  return allTracks.flatMap((track) => {
    const isMagneticTrack = magnetic && track === "V1";
    const trackClips = clips.filter((c) => c.trackId === track);
    const hasMissingStart = trackClips.some(
      (c) => !Number.isFinite(c.timelineStart),
    );
    const list = trackClips.sort((a, b) =>
      isMagneticTrack || hasMissingStart
        ? a.order - b.order
        : a.timelineStart - b.timelineStart || a.order - b.order,
    );
    let cursor = 0;
    return list.map((c, i) => {
      const next = list[i + 1];
      const duration =
        c.transitionOut.type === "none" || !isMagneticTrack
          ? 0
          : Math.max(
              0,
              Math.min(
                Math.round(c.transitionOut.duration * fps),
                Math.floor(clipFrames(c, fps) / 2),
                next ? Math.floor(clipFrames(next, fps) / 2) : Infinity,
              ),
            ) / fps;
      const result = {
        ...c,
        order: i,
        timelineStart: isMagneticTrack
          ? cursor
          : Math.max(
              cursor,
              Math.round(
                (Number.isFinite(c.timelineStart) ? c.timelineStart : cursor) *
                  fps,
              ) / fps,
            ),
        transitionOut: {
          ...c.transitionOut,
          duration:
            !magnetic && track === "V1" ? c.transitionOut.duration : duration,
        },
      };
      cursor =
        Math.round(
          (result.timelineStart +
            clipTimelineDuration(c, fps) -
            (next ? duration : 0)) *
            fps,
        ) / fps;
      return result;
    });
  });
}
export const projectDuration = (p: ProjectState) =>
  Math.max(
    1 / p.fps,
    ...p.clips.map((c) => c.timelineStart + clipTimelineDuration(c, p.fps)),
    ...(p.texts ?? []).map((t) => Math.ceil(t.end * p.fps) / p.fps),
  );
export const newProject = (): ProjectState => ({
  id: crypto.randomUUID(),
  title: "Video chưa đặt tên",
  aspectRatio: "9:16",
  fps: 30,
  autoDuckBGM: true,
  assets: [],
  clips: [],
});

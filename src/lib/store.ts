"use client";
import { create } from "zustand";
import { temporal } from "zundo";
import {
  ProjectState,
  MediaAsset,
  TimelineClip,
  TrackId,
  TagDefinition,
  normalize as normalizeTimeline,
  normalizeTagId,
  resolveProjectTags,
  clipDuration,
  clipTimelineDuration,
  newProject,
  TextOverlay,
  allTracks,
  isVisual,
} from "@/types/timeline";
import { keepRanges, selectedClips, TimeRange } from "./editing";
interface Store {
  project: ProjectState;
  selected: string | null;
  selectedIds: string[];
  clipboard: {
    clips: TimelineClip[];
    assets: MediaAsset[];
    texts?: TextOverlay[];
  } | null;
  setProject: (p: ProjectState) => void;
  patchProject: (p: Partial<ProjectState>) => void;
  addAssets: (a: MediaAsset[]) => void;
  updateAssetTag: (id: string, tag: MediaAsset["tag"]) => void;
  addTag: (label: string, color: string) => TagDefinition | null;
  updateTagColor: (id: string, color: string) => void;
  deleteTag: (id: string, fallbackTag?: string) => void;
  removeAsset: (id: string) => void;
  select: (id: string | null, multi?: boolean) => void;
  selectAll: () => void;
  copy: () => void;
  paste: () => void;
  duplicate: () => void;
  toggleMute: () => void;
  trimTo: (time: number, side: "start" | "end") => void;
  removeSilences: (id: string, cuts: TimeRange[]) => void;
  addClip: (
    id: string,
    track?: TrackId,
    beforeId?: string,
    time?: number,
  ) => void;
  setSelectedSpeed: (speed: number) => void;
  updateClip: (id: string, p: Partial<TimelineClip>) => void;
  remove: () => void;
  split: (time: number) => void;
  freeze: (time: number, freezeDuration?: number) => void;
  reorder: (active: string, over: string) => void;
  addText: (time: number, position?: { x: number; y: number }) => string;
  reorderText: (active: string, over: string) => void;
  updateText: (id: string, patch: Partial<TextOverlay>) => void;
  deleteText: (id: string) => void;
  duplicateText: (id: string) => string | null;
  splitText: (id: string, time: number) => string | null;
  moveSelectionTo: (time: number) => void;
  moveClipTo: (id: string, time: number, track: TrackId) => void;
  groupSelection: () => void;
  ungroupSelection: () => void;
  toggleGroupLock: () => void;
}
export function itemLocked(
  p: ProjectState,
  item: { groupId?: string; trackId?: TrackId },
) {
  return (
    !!(item.groupId && p.lockedGroups?.includes(item.groupId)) ||
    !!(item.trackId && p.lockedTracks?.includes(item.trackId))
  );
}
function normalize(clips: TimelineClip[], fps?: number): TimelineClip[] {
  return normalizeTimeline(
    clips,
    fps ?? useTimelineStore.getState().project.fps,
    useTimelineStore.getState().project.magnetic !== false,
  );
}
export const useTimelineStore = create<Store>()(
  temporal(
    (set, get) => ({
      project: newProject(),
      selected: null,
      selectedIds: [],
      clipboard: null,
      setProject: (project) =>
        set({
          project: {
            ...project,
            clips: normalizeTimeline(
              project.clips,
              project.fps,
              project.magnetic !== false,
            ),
          },
          selected: null,
          selectedIds: [],
        }),
      patchProject: (p) =>
        set((s) => ({
          project: {
            ...s.project,
            ...p,
            clips:
              p.clips || p.fps || p.magnetic !== undefined
                ? normalizeTimeline(
                    p.clips ?? s.project.clips,
                    p.fps ?? s.project.fps,
                    (p.magnetic ?? s.project.magnetic) !== false,
                  )
                : (p.clips ?? s.project.clips),
          },
        })),
      reorderText: (active, over) =>
        set((s) => {
          if (
            s.project.texts?.some(
              (t) =>
                (t.id === active || t.id === over) && itemLocked(s.project, t),
            )
          )
            return s;
          const texts = [...(s.project.texts ?? [])],
            from = texts.findIndex((t) => t.id === active),
            to = texts.findIndex((t) => t.id === over);
          if (from < 0 || to < 0 || from === to) return s;
          const [layer] = texts.splice(from, 1);
          texts.splice(to, 0, layer);
          return { project: { ...s.project, texts } };
        }),
      addText: (time, position) => {
        const id = crypto.randomUUID();
        set((s) => ({
          project: {
            ...s.project,
            texts: [
              ...(s.project.texts ?? []),
              {
                id,
                text: "Nội dung của bạn",
                start: Math.max(0, time),
                end: Math.max(0, time) + 3,
                x: Math.max(0, Math.min(100, position?.x ?? 50)),
                y: Math.max(0, Math.min(100, position?.y ?? 72)),
                fontSize: 64,
                color: "#ffffff",
                background: true,
                bold: true,
                font: "sans",
              },
            ],
          },
        }));
        return id;
      },
      updateText: (id, patch) =>
        set((s) => ({
          project: {
            ...s.project,
            texts: (s.project.texts ?? []).map((t) =>
              t.id === id && !itemLocked(s.project, t) ? { ...t, ...patch } : t,
            ),
          },
        })),
      duplicateText: (id) => {
        const original = get().project.texts?.find((t) => t.id === id);
        if (!original || itemLocked(get().project, original)) return null;
        const next = { ...original, id: crypto.randomUUID() };
        set((s) => ({
          project: { ...s.project, texts: [...(s.project.texts ?? []), next] },
        }));
        return next.id;
      },
      splitText: (id, time) => {
        const p = get().project,
          t = p.texts?.find((t) => t.id === id),
          at = Math.round(time * p.fps) / p.fps;
        if (!t || itemLocked(p, t) || at - t.start < 0.05 || t.end - at < 0.05)
          return null;
        const next = { ...t, id: crypto.randomUUID(), start: at };
        set((s) => ({
          project: {
            ...s.project,
            texts: s.project.texts!.flatMap((v) =>
              v.id === id ? [{ ...v, end: at }, next] : [v],
            ),
          },
        }));
        return next.id;
      },
      deleteText: (id) =>
        set((s) => ({
          project: {
            ...s.project,
            texts: (s.project.texts ?? []).filter(
              (t) => t.id !== id || itemLocked(s.project, t),
            ),
          },
        })),
      removeAsset: (id) =>
        set((s) => {
          if (
            s.project.clips.some(
              (c) => c.assetId === id && itemLocked(s.project, c),
            )
          )
            return s;
          const clips = normalize(
              s.project.clips.filter((c) => c.assetId !== id),
            ),
            ids = s.selectedIds.filter((id) => clips.some((c) => c.id === id));
          return {
            project: {
              ...s.project,
              assets: s.project.assets.filter((a) => a.id !== id),
              clips,
            },
            selectedIds: ids,
            selected: clips.some((c) => c.id === s.selected)
              ? s.selected
              : (ids.at(-1) ?? null),
          };
        }),
      addAssets: (assets) =>
        set((s) => ({
          project: { ...s.project, assets: [...s.project.assets, ...assets] },
        })),
      updateAssetTag: (id, tag) =>
        set((s) => ({
          project: {
            ...s.project,
            assets: s.project.assets.map((a) =>
              a.id === id ? { ...a, tag } : a,
            ),
          },
        })),
      addTag: (label, color) => {
        const id = normalizeTagId(label);
        if (!id || !/^#[0-9a-f]{6}$/i.test(color)) return null;
        const current = resolveProjectTags(get().project);
        if (current.some((t) => t.id === id) || current.length >= 50)
          return null;
        const next: TagDefinition = {
          id,
          label: label.trim().slice(0, 24) || id,
          color,
        };
        set((s) => ({
          project: {
            ...s.project,
            tags: [...resolveProjectTags(s.project), next],
          },
        }));
        return next;
      },
      updateTagColor: (id, color) => {
        const targetId = normalizeTagId(id);
        if (!targetId || !/^#[0-9a-f]{6}$/i.test(color)) return;
        set((s) => ({
          project: {
            ...s.project,
            tags: resolveProjectTags(s.project).map((t) =>
              t.id === targetId ? { ...t, color } : t,
            ),
          },
        }));
      },
      deleteTag: (id, fallbackTag) => {
        const targetId = normalizeTagId(id);
        if (!targetId || targetId === "HOOK") return;
        set((s) => {
          const current = resolveProjectTags(s.project);
          const existing = current.find((t) => t.id === targetId);
          if (!existing || existing.system) return s;
          const nextTags = current.filter((t) => t.id !== targetId);
          const fallback =
            fallbackTag && nextTags.some((t) => t.id === fallbackTag)
              ? fallbackTag
              : nextTags.some((t) => t.id === "BODY")
                ? "BODY"
                : (nextTags[0]?.id ?? "HOOK");
          return {
            project: {
              ...s.project,
              tags: nextTags,
              assets: s.project.assets.map((a) =>
                normalizeTagId(a.tag) === targetId
                  ? { ...a, tag: fallback }
                  : a,
              ),
            },
          };
        });
      },
      select: (id, multi = false) =>
        set((s) => {
          const item = [...s.project.clips, ...(s.project.texts ?? [])].find(
            (v) => v.id === id,
          );
          const members = item?.groupId
            ? [...s.project.clips, ...(s.project.texts ?? [])]
                .filter((v) => v.groupId === item.groupId)
                .map((v) => v.id)
            : id
              ? [id]
              : [];
          const ids = multi
            ? s.selectedIds.includes(id!)
              ? s.selectedIds.filter((x) => !members.includes(x))
              : [...new Set([...s.selectedIds, ...members])]
            : id
              ? members
              : [];
          return {
            selected: ids.includes(id!) ? id : (ids.at(-1) ?? null),
            selectedIds: ids,
          };
        }),
      selectAll: () =>
        set((s) => ({
          selectedIds: s.project.clips
            .filter((c) => !itemLocked(s.project, c))
            .map((c) => c.id)
            .concat(
              (s.project.texts ?? [])
                .filter((t) => !itemLocked(s.project, t))
                .map((t) => t.id),
            ),
          selected:
            s.project.clips.find((c) => !itemLocked(s.project, c))?.id ?? null,
        })),
      copy: () => {
        const s = get(),
          clips = selectedClips(s.project.clips, s.selectedIds, s.selected);
        const texts = (s.project.texts ?? []).filter(
          (t) => s.selectedIds.includes(t.id) || s.selected === t.id,
        );
        if (clips.length || texts.length)
          set({
            clipboard: {
              clips: structuredClone(clips),
              texts: structuredClone(texts),
              assets: s.project.assets.filter((a) =>
                clips.some((c) => c.assetId === a.id),
              ),
            },
          });
      },
      paste: () => {
        const s = get();
        if (!s.clipboard) return;
        let clips = [...s.project.clips];
        const ids: string[] = [];
        const groups = new Map<string, string>();
        const cloneGroup = (id?: string) =>
          id
            ? (groups.get(id) ??
              (groups.set(id, crypto.randomUUID()), groups.get(id)))
            : undefined;
        const freeShift =
          s.project.magnetic === false
            ? Math.max(
                0,
                ...s.project.clips
                  .filter((c) => s.selectedIds.includes(c.id))
                  .map((c) => c.timelineStart + clipDuration(c)),
                ...(s.project.texts ?? [])
                  .filter((t) => s.selectedIds.includes(t.id))
                  .map((t) => t.end),
              ) -
              Math.min(
                ...s.clipboard.clips.map((c) => c.timelineStart),
                ...(s.clipboard.texts ?? []).map((t) => t.start),
              )
            : 0;
        for (const track of allTracks) {
          if (s.project.lockedTracks?.includes(track)) continue;
          const incoming = s.clipboard.clips
            .filter((c) => c.trackId === track)
            .sort((a, b) => a.order - b.order);
          const after = Math.max(
            -1,
            ...selectedClips(clips, s.selectedIds, s.selected)
              .filter((c) => c.trackId === track)
              .map((c) => c.order),
          );
          const at =
            after < 0
              ? clips.filter((c) => c.trackId === track).length
              : after + 1;
          clips = clips.map((c) =>
            c.trackId === track && c.order >= at
              ? { ...c, order: c.order + incoming.length }
              : c,
          );
          incoming.forEach((c, i) => {
            const id = crypto.randomUUID();
            ids.push(id);
            clips.push({
              ...c,
              id,
              groupId: cloneGroup(c.groupId),
              order: at + i,
              timelineStart:
                s.project.magnetic === false
                  ? c.timelineStart + freeShift
                  : Math.max(
                      0,
                      ...clips
                        .filter((v) => v.trackId === track)
                        .map((v) => v.timelineStart + clipDuration(v)),
                    ),
            });
          });
        }
        const texts = (s.clipboard.texts ?? []).map((t) => ({
          ...t,
          groupId: cloneGroup(t.groupId),
          id: crypto.randomUUID(),
        }));
        ids.push(...texts.map((t) => t.id));
        if (!ids.length) return;
        const normalized = normalize(clips),
          newClip = normalized.find((c) => ids.includes(c.id)),
          oldClip = s.clipboard.clips.find(
            (c) => c.trackId === newClip?.trackId,
          );
        const textShift =
          s.project.magnetic === false
            ? freeShift
            : newClip && oldClip
              ? newClip.timelineStart - oldClip.timelineStart
              : 0;
        const assets = [
          ...s.project.assets,
          ...s.clipboard.assets.filter(
            (a) => !s.project.assets.some((x) => x.id === a.id),
          ),
        ];
        set({
          project: {
            ...s.project,
            assets,
            clips: normalized,
            texts: [
              ...(s.project.texts ?? []),
              ...texts.map((t) => ({
                ...t,
                start: t.start + textShift,
                end: t.end + textShift,
              })),
            ],
          },
          selected: ids[0],
          selectedIds: ids,
        });
      },
      duplicate: () => {
        const current = get();
        if (
          !selectedClips(
            current.project.clips,
            current.selectedIds,
            current.selected,
          ).length &&
          !(current.project.texts ?? []).some(
            (t) =>
              current.selectedIds.includes(t.id) || current.selected === t.id,
          )
        )
          return;
        const clipboard = get().clipboard;
        get().copy();
        get().paste();
        set({ clipboard });
      },
      toggleMute: () =>
        set((s) => {
          const selected = selectedClips(
              s.project.clips,
              s.selectedIds,
              s.selected,
            ),
            ids = new Set(selected.map((c) => c.id)),
            mute = selected.some((c) => !c.muted);
          if (!selected.some((c) => !itemLocked(s.project, c))) return {};
          return {
            project: {
              ...s.project,
              clips: s.project.clips.map((c) =>
                ids.has(c.id) && !itemLocked(s.project, c)
                  ? { ...c, muted: mute }
                  : c,
              ),
            },
          };
        }),
      trimTo: (time, side) => {
        const s = get(),
          c =
            s.project.clips.find((c) => c.id === s.selected) ??
            s.project.clips.find(
              (c) =>
                c.trackId === "V1" &&
                time >= c.timelineStart &&
                time <= c.timelineStart + clipTimelineDuration(c, s.project.fps),
            );
        if (!c || itemLocked(s.project, c)) return;
        const point = c.sourceStart + (time - c.timelineStart) * c.speed;
        if (point <= c.sourceStart + 0.05 || point >= c.sourceEnd - 0.05)
          return;
        s.updateClip(
          c.id,
          side === "start" ? { sourceStart: point } : { sourceEnd: point },
        );
      },
      removeSilences: (id, cuts) => {
        const s = get(),
          c = s.project.clips.find((c) => c.id === id);
        if (!c || itemLocked(s.project, c) || !cuts.length) return;
        const aligned = cuts.map((r) => ({
          start:
            c.sourceStart +
            (Math.round(((r.start - c.sourceStart) / c.speed) * s.project.fps) /
              s.project.fps) *
              c.speed,
          end:
            c.sourceStart +
            (Math.round(((r.end - c.sourceStart) / c.speed) * s.project.fps) /
              s.project.fps) *
              c.speed,
        }));
        const keep = keepRanges(c.sourceStart, c.sourceEnd, aligned);
        if (!keep.length) return;
        const parts = keep.map((r, i) => ({
          ...c,
          id: crypto.randomUUID(),
          sourceStart: r.start,
          sourceEnd: r.end,
          timelineStart:
            c.timelineStart +
            keep
              .slice(0, i)
              .reduce((n, v) => n + (v.end - v.start) / c.speed, 0),
          order: c.order + i,
          transitionOut:
            i === keep.length - 1
              ? c.transitionOut
              : { type: "none" as const, duration: 0 },
        }));
        set({
          project: {
            ...s.project,
            clips: normalize([
              ...s.project.clips
                .filter((x) => x.id !== id)
                .map((x) =>
                  x.trackId === c.trackId && x.order > c.order
                    ? { ...x, order: x.order + parts.length - 1 }
                    : x,
                ),
              ...parts,
            ]),
          },
          selected: parts[0].id,
          selectedIds: [parts[0].id],
        });
      },
      addClip: (assetId, track, beforeId, time) => {
        const s = get(),
          a = s.project.assets.find((a) => a.id === assetId);
        if (!a) return;
        const trackId =
          track ?? (a.type !== "audio" ? "V1" : a.tag === "BGM" ? "A2" : "A1");
        if (s.project.lockedTracks?.includes(trackId)) return;
        if (isVisual(trackId) && a.type === "audio") return;
        if (!isVisual(trackId) && a.type !== "audio" && !a.audioChannels)
          return;
        const before = s.project.clips.find(
            (c) => c.id === beforeId && c.trackId === trackId,
          ),
          at =
            before?.order ??
            s.project.clips.filter((c) => c.trackId === trackId).length;
        const c: TimelineClip = {
          id: crypto.randomUUID(),
          assetId,
          trackId,
          order: at,
          sourceStart: 0,
          sourceEnd: a.duration,
          timelineStart:
            time ??
            before?.timelineStart ??
            Math.max(
              0,
              ...s.project.clips
                .filter((v) => v.trackId === trackId)
                .map((v) => v.timelineStart + clipDuration(v)),
            ),
          speed: 1,
          volume: 1,
          transitionOut: { type: "none", duration: 0 },
        };
        set({
          project: {
            ...s.project,
            clips: normalize([
              ...s.project.clips.map((v) =>
                v.trackId === trackId && v.order >= at
                  ? { ...v, order: v.order + 1 }
                  : v,
              ),
              c,
            ]),
            visualTracks: isVisual(trackId)
              ? [...new Set([...(s.project.visualTracks ?? ["V1"]), trackId])]
              : s.project.visualTracks,
          },
          selected: c.id,
          selectedIds: [c.id],
        });
      },
      setSelectedSpeed: (speed) => {
        if (!Number.isFinite(speed)) return;
        set((s) => ({
          project: {
            ...s.project,
            clips: normalize(
              s.project.clips.map((c) =>
                (s.selectedIds.includes(c.id) || c.id === s.selected) &&
                !itemLocked(s.project, c)
                  ? { ...c, speed: Math.max(0.5, Math.min(2, speed)) }
                  : c,
              ),
            ),
          },
        }));
      },
      updateClip: (id, p) => {
        const item = get().project.clips.find((c) => c.id === id);
        if (!item || itemLocked(get().project, item)) return;
        set((s) => ({
          project: {
            ...s.project,
            visualTracks:
              p.trackId && isVisual(p.trackId)
                ? [
                    ...new Set([
                      ...(s.project.visualTracks ?? ["V1"]),
                      p.trackId,
                    ]),
                  ]
                : s.project.visualTracks,
            clips: normalize(
              s.project.clips.map((c) => {
                if (c.id !== id) return c;
                if (itemLocked(s.project, c)) return c;
                const a = s.project.assets.find((a) => a.id === c.assetId)!;
                const n = { ...c, ...p };
                if (s.project.lockedTracks?.includes(n.trackId)) return c;
                n.timelineStart = Math.max(
                  0,
                  Math.round(n.timelineStart * s.project.fps) / s.project.fps,
                );
                if (n.scale !== undefined)
                  n.scale = Math.max(0.1, Math.min(2, n.scale));
                if (n.x !== undefined) n.x = Math.max(0, Math.min(100, n.x));
                if (n.y !== undefined) n.y = Math.max(0, Math.min(100, n.y));
                n.speed = Math.max(0.5, Math.min(2, n.speed));
                n.volume = Math.max(0, Math.min(1.5, n.volume));
                n.sourceStart = Math.max(
                  0,
                  Math.min(
                    n.sourceStart,
                    (a.type === "image" || n.freezeAt !== undefined
                      ? 86400
                      : a.duration) - 0.05,
                  ),
                );
                n.sourceEnd = Math.max(
                  n.sourceStart + 0.05,
                  Math.min(
                    n.sourceEnd,
                    a.type === "image" || n.freezeAt !== undefined
                      ? 86400
                      : a.duration,
                  ),
                );
                return n;
              }),
            ),
          },
        }));
      },
      remove: () =>
        set((s) => ({
          project: {
            ...s.project,
            texts: (s.project.texts ?? []).filter(
              (t) =>
                itemLocked(s.project, t) ||
                (!s.selectedIds.includes(t.id) && t.id !== s.selected),
            ),
            clips: normalize(
              s.project.clips.filter(
                (c) =>
                  !(
                    (s.selectedIds.length
                      ? s.selectedIds.includes(c.id)
                      : c.id === s.selected) && !itemLocked(s.project, c)
                  ),
              ),
            ),
          },
          selected: null,
          selectedIds: [],
        })),
      split: (time) => {
        const s = get(),
          targets = selectedClips(s.project.clips, s.selectedIds, s.selected);
        time = Math.round(time * s.project.fps) / s.project.fps;
        const candidates =
          s.selectedIds.length || s.selected
            ? targets
            : s.project.clips.filter((c) => c.trackId === "V1");
        const rightIds: string[] = [];
        let clips = [...s.project.clips];
        for (const c of candidates) {
          if (itemLocked(s.project, c)) continue;
          const offset = time - c.timelineStart;
          if (offset < 0.05 || offset > clipDuration(c) - 0.05) continue;
          const point = c.sourceStart + offset * c.speed,
            id = crypto.randomUUID();
          rightIds.push(id);
          clips = clips.map((x) =>
            x.id === c.id
              ? {
                  ...x,
                  sourceEnd: point,
                  transitionOut: { type: "none" as const, duration: 0 },
                }
              : x,
          );
          clips.push({
            ...c,
            id,
            sourceStart: point,
            timelineStart: time,
            order: c.order + 0.5,
          });
        }
        const textIds: string[] = [];
        const texts = (s.project.texts ?? []).flatMap((t) => {
          if (
            itemLocked(s.project, t) ||
            !(s.selectedIds.includes(t.id) || s.selected === t.id) ||
            time - t.start < 0.05 ||
            t.end - time < 0.05
          )
            return [t];
          const right = { ...t, id: crypto.randomUUID(), start: time };
          textIds.push(right.id);
          return [{ ...t, end: time }, right];
        });
        if (rightIds.length || textIds.length)
          set({
            project: { ...s.project, clips: normalize(clips), texts },
            selected: [...rightIds, ...textIds][0],
            selectedIds: [...rightIds, ...textIds],
          });
      },
      freeze: (time, freezeDuration = 3) => {
        const s = get(),
          fps = s.project.fps,
          magnetic = s.project.magnetic !== false,
          dur = Math.max(0.2, Math.min(30, Math.round(freezeDuration * fps) / fps));
        time = Math.round(time * fps) / fps;
        const targets = selectedClips(s.project.clips, s.selectedIds, s.selected);
        const candidates = (
          s.selectedIds.length || s.selected
            ? targets
            : s.project.clips.filter((c) => c.trackId === "V1")
        ).filter((c) => isVisual(c.trackId) && !itemLocked(s.project, c));

        const freezeIds: string[] = [];
        let clips = [...s.project.clips];

        for (const c of candidates) {
          const a = s.project.assets.find((x) => x.id === c.assetId);
          if (!a || a.type === "audio") continue;
          const total = clipDuration(c);
          if (time < c.timelineStart - 0.001 || time > c.timelineStart + total + 0.001)
            continue;
          const offset = Math.max(0, Math.min(total, time - c.timelineStart));
          const atStart = offset < 0.05;
          const atEnd = total - offset < 0.05;
          const freezeAt =
            c.freezeAt !== undefined
              ? c.freezeAt
              : a.type === "image"
                ? 0
                : Number(
                    Math.max(
                      0,
                      Math.min(a.duration - 1 / fps, c.sourceStart + offset * c.speed),
                    ).toFixed(4),
                  );
          const freezeId = crypto.randomUUID();
          freezeIds.push(freezeId);
          const insertTime =
            atStart
              ? c.timelineStart
              : atEnd
                ? c.timelineStart + total
                : Math.round((c.timelineStart + offset) * fps) / fps;

          // Keep subsequent clips on free/overlay tracks cleanly shifted after inserted freeze
          if (!magnetic || c.trackId !== "V1") {
            clips = clips.map((x) =>
              x.trackId === c.trackId &&
              x.id !== c.id &&
              x.timelineStart >= insertTime - 0.001 &&
              !itemLocked(s.project, x)
                ? { ...x, timelineStart: x.timelineStart + dur }
                : x,
            );
          }

          const baseFrozen: TimelineClip = {
            ...c,
            id: freezeId,
            sourceStart: 0,
            sourceEnd: dur,
            speed: 1,
            volume: 0,
            muted: true,
            freezeAt,
            timelineStart: insertTime,
            transitionOut: { type: "none", duration: 0 },
          };

          if (atStart) {
            clips = clips.map((x) =>
              x.id === c.id
                ? { ...x, timelineStart: x.timelineStart + dur }
                : x,
            );
            clips.push({ ...baseFrozen, order: c.order - 0.5 });
          } else if (atEnd) {
            clips = clips.map((x) =>
              x.id === c.id
                ? { ...x, transitionOut: { type: "none" as const, duration: 0 } }
                : x,
            );
            clips.push({
              ...baseFrozen,
              order: c.order + 0.5,
              transitionOut: c.transitionOut,
            });
          } else {
            const point =
              c.freezeAt !== undefined
                ? c.sourceStart + offset * c.speed
                : freezeAt;
            const rightId = crypto.randomUUID();
            clips = clips.map((x) =>
              x.id === c.id
                ? {
                    ...x,
                    sourceEnd: point,
                    transitionOut: { type: "none" as const, duration: 0 },
                  }
                : x,
            );
            clips.push({ ...baseFrozen, order: c.order + 0.33 });
            clips.push({
              ...c,
              id: rightId,
              sourceStart: point,
              timelineStart: insertTime + dur,
              order: c.order + 0.66,
            });
          }
        }

        if (freezeIds.length) {
          set({
            project: { ...s.project, clips: normalize(clips) },
            selected: freezeIds[0],
            selectedIds: freezeIds,
          });
        }
      },
      moveSelectionTo: (time) =>
        set((s) => {
          const ids = new Set(
              s.selectedIds.length
                ? s.selectedIds
                : s.selected
                  ? [s.selected]
                  : [],
            ),
            chosen = s.project.clips.filter(
              (c) => ids.has(c.id) && !itemLocked(s.project, c),
            ),
            texts = (s.project.texts ?? []).filter(
              (t) => ids.has(t.id) && !itemLocked(s.project, t),
            );
          if (
            [...s.project.clips, ...(s.project.texts ?? [])].some(
              (v) => ids.has(v.id) && itemLocked(s.project, v),
            )
          )
            return s;
          if (!chosen.length && !texts.length) return s;
          const anchor = Math.min(
            ...chosen.map((c) => c.timelineStart),
            ...texts.map((t) => t.start),
          );
          if (
            s.project.magnetic === false ||
            chosen.every((c) => c.trackId !== "V1")
          ) {
            const delta = Math.max(
              -anchor,
              Math.round((time - anchor) * s.project.fps) / s.project.fps,
            );
            return {
              project: {
                ...s.project,
                clips: normalize(
                  s.project.clips.map((c) =>
                    chosen.some((v) => v.id === c.id)
                      ? { ...c, timelineStart: c.timelineStart + delta }
                      : c,
                  ),
                ),
                texts: (s.project.texts ?? []).map((t) =>
                  texts.some((v) => v.id === t.id)
                    ? { ...t, start: t.start + delta, end: t.end + delta }
                    : t,
                ),
              },
            };
          }
          let clips = [...s.project.clips];
          for (const track of allTracks) {
            if (s.project.lockedTracks?.includes(track)) continue;
            const incoming = chosen
              .filter((c) => c.trackId === track)
              .sort((a, b) => a.order - b.order);
            if (!incoming.length) continue;
            const rest = clips
              .filter((c) => c.trackId === track && !ids.has(c.id))
              .sort((a, b) => a.order - b.order);
            let at = rest.findIndex((c) => c.timelineStart >= time);
            if (at < 0) at = rest.length;
            rest.splice(at, 0, ...incoming);
            clips = [
              ...clips.filter((c) => c.trackId !== track),
              ...rest.map((c, order) => ({ ...c, order })),
            ];
          }
          clips = normalize(clips);
          let delta = Math.max(
            -anchor,
            Math.round((time - anchor) * s.project.fps) / s.project.fps,
          );
          if (chosen.length) {
            const a = chosen.find((c) => c.trackId === "V1") ?? chosen[0];
            delta =
              clips.find((c) => c.id === a.id)!.timelineStart - a.timelineStart;
          }
          if (texts.length)
            delta = Math.max(delta, -Math.min(...texts.map((t) => t.start)));
          return {
            project: {
              ...s.project,
              clips,
              texts: (s.project.texts ?? []).map((t) =>
                texts.some((v) => v.id === t.id)
                  ? { ...t, start: t.start + delta, end: t.end + delta }
                  : t,
              ),
            },
          };
        }),
      groupSelection: () =>
        set((s) => {
          if (
            s.selectedIds.length < 2 ||
            [...s.project.clips, ...(s.project.texts ?? [])].some(
              (v) => s.selectedIds.includes(v.id) && itemLocked(s.project, v),
            )
          )
            return s;
          const groupId = crypto.randomUUID();
          return {
            project: {
              ...s.project,
              magnetic: false,
              clips: s.project.clips.map((c) =>
                s.selectedIds.includes(c.id) ? { ...c, groupId } : c,
              ),
              texts: (s.project.texts ?? []).map((t) =>
                s.selectedIds.includes(t.id) ? { ...t, groupId } : t,
              ),
            },
          };
        }),
      ungroupSelection: () =>
        set((s) => {
          const groups = new Set(
            [...s.project.clips, ...(s.project.texts ?? [])]
              .filter((v) => s.selectedIds.includes(v.id))
              .map((v) => v.groupId)
              .filter(Boolean),
          );
          return {
            project: {
              ...s.project,
              lockedGroups: (s.project.lockedGroups ?? []).filter(
                (id) => !groups.has(id),
              ),
              clips: s.project.clips.map((c) =>
                groups.has(c.groupId) ? { ...c, groupId: undefined } : c,
              ),
              texts: (s.project.texts ?? []).map((t) =>
                groups.has(t.groupId) ? { ...t, groupId: undefined } : t,
              ),
            },
          };
        }),
      toggleGroupLock: () =>
        set((s) => {
          const groups = [
            ...new Set(
              [...s.project.clips, ...(s.project.texts ?? [])]
                .filter((v) => s.selectedIds.includes(v.id))
                .map((v) => v.groupId)
                .filter((v): v is string => !!v),
            ),
          ];
          const locked = s.project.lockedGroups ?? [],
            unlock = groups.every((id) => locked.includes(id));
          return {
            project: {
              ...s.project,
              lockedGroups: unlock
                ? locked.filter((id) => !groups.includes(id))
                : [...new Set([...locked, ...groups])],
            },
          };
        }),
      moveClipTo: (id, time, track) => {
        const s = get(),
          c = s.project.clips.find((v) => v.id === id);
        if (
          !c ||
          itemLocked(s.project, c) ||
          s.project.lockedTracks?.includes(track) ||
          isVisual(c.trackId) !== isVisual(track)
        )
          return;
        if (!s.selectedIds.includes(id)) s.select(id);
        const before = s.project;
        useTimelineStore.temporal.getState().pause();
        if (s.project.magnetic === false || track !== "V1") {
          const live = get();
          const anchor = Math.min(
            ...live.project.clips
              .filter((v) => live.selectedIds.includes(v.id))
              .map((v) => v.timelineStart),
            ...(live.project.texts ?? [])
              .filter((v) => live.selectedIds.includes(v.id))
              .map((v) => v.start),
          );
          s.moveSelectionTo(anchor + time - c.timelineStart);
          if (c.trackId !== track) get().updateClip(id, { trackId: track });
        } else if (c.trackId !== track) {
          const live = get();
          const rest = live.project.clips
            .filter((v) => v.trackId === track)
            .sort((a, b) => a.order - b.order);
          let at = rest.findIndex((v) => v.timelineStart >= time);
          if (at < 0) at = rest.length;
          rest.splice(at, 0, { ...c, trackId: track });
          set({
            project: {
              ...live.project,
              clips: normalize([
                ...live.project.clips.filter(
                  (v) => v.id !== id && v.trackId !== track,
                ),
                ...rest.map((v, order) => ({ ...v, order })),
              ]),
            },
          });
        } else s.moveSelectionTo(time);
        commitTrimGesture(before);
      },
      reorder: (active, over) => {
        const s = get(),
          a = s.project.clips.find((c) => c.id === active),
          b = s.project.clips.find((c) => c.id === over);
        if (
          !a ||
          !b ||
          a.trackId !== b.trackId ||
          active === over ||
          itemLocked(s.project, a)
        )
          return;
        if (!s.selectedIds.includes(active)) s.select(active);
        if (s.selectedIds.length > 1) {
          get().moveSelectionTo(b.timelineStart);
          return;
        }
        const list = s.project.clips
          .filter((c) => c.trackId === a.trackId)
          .sort((a, b) => a.order - b.order);
        list.splice(a.order, 1);
        list.splice(b.order, 0, a);
        set({
          project: {
            ...s.project,
            clips: normalize([
              ...s.project.clips.filter((c) => c.trackId !== a.trackId),
              ...list.map((c, order) => ({ ...c, order })),
            ]),
          },
        });
      },
    }),
    {
      partialize: (s) => ({ project: s.project }),
      equality: (a, b) => a.project === b.project,
      limit: 80,
    },
  ),
);
/** Commit a live trim as one exact project snapshot, including adjacent transitions. */
export function commitTrimGesture(before: ProjectState) {
  const after = useTimelineStore.getState().project;
  if (after.id !== before.id) {
    useTimelineStore.temporal.getState().resume();
    return;
  }
  useTimelineStore.setState({ project: before });
  useTimelineStore.temporal.getState().resume();
  if (after !== before) useTimelineStore.setState({ project: after });
}

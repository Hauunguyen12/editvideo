"use client";
import { useShallow } from "zustand/react/shallow";
import { createFrameClock } from "@/lib/frame-clock";
import { inTimelineViewport } from "@/lib/viewport";
import { adjacentEdit } from "@/lib/timeline-navigation";
import { blackFlashLimit, cleanupTrack } from "@/lib/timeline-cleanup";
import { transitionMeta } from "@/lib/transitions";
import FloatingControls from "./floating-controls";
import { createPortal } from "react-dom";
import { useLayoutEffect, useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  type DragMoveEvent,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import { SortableContext, useSortable } from "@dnd-kit/sortable";
import { useHotkeys } from "react-hotkeys-hook";
import { useStore as useBoundStore } from "zustand";
import * as Dialog from "@radix-ui/react-dialog";
import {
  Scissors,
  Trash2,
  Undo2,
  Redo2,
  Copy,
  Clipboard,
  Volume2,
  VolumeX,
  Lock,
  Unlock,
  Magnet,
  AudioLines,
  Layers,
  ScanLine,
  Maximize2,
  Minus,
  Plus,
  SlidersHorizontal,
  Keyboard,
  X,
  SkipBack,
  SkipForward,
  Snowflake,
} from "lucide-react";
import {
  useTimelineStore as useStore,
  commitTrimGesture,
  itemLocked,
} from "@/lib/store";
import {
  detectSilences,
  SoundData,
  TimeRange,
  keepRanges,
} from "@/lib/editing";
import {
  clipDuration,
  clipTimelineDuration,
  projectDuration,
  TimelineClip,
  TrackId,
  MediaAsset,
  isVisual,
  getTagColor,
  resolveProjectTags,
} from "@/types/timeline";
import "./timeline.css";
import { viError } from "@/lib/vi";
const cache = new Map<string, Promise<SoundData>>();
let running = 0;
const queued: (() => void)[] = [];
function getSound(path: string) {
  if (cache.has(path)) return cache.get(path)!;
  const result = new Promise<SoundData>((resolve, reject) => {
    const run = () => {
      running++;
      fetch("/api/media/waveform", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ path }),
      })
        .then(async (r) => {
          const d = await r.json();
          if (!r.ok) throw new Error(viError(d.error));
          resolve(d);
        })
        .catch((e) => {
          cache.delete(path);
          reject(e);
        })
        .finally(() => {
          running--;
          queued.shift()?.();
        });
    };
    if (running < 2) run();
    else queued.push(run);
  });
  cache.set(path, result);
  return result;
}
function useSound(path?: string) {
  const [state, setState] = useState<{
    data?: SoundData;
    error?: string;
    loading: boolean;
  }>({ loading: !!path });
  useEffect(() => {
    let active = true;
    if (!path) {
      setState({ loading: false });
      return;
    }
    setState({ loading: true });
    getSound(path)
      .then((data) => {
        if (active) setState({ data, loading: false });
      })
      .catch((e) => {
        if (active) setState({ error: e.message, loading: false });
      });
    return () => {
      active = false;
    };
  }, [path]);
  return state;
}
const tc = (t: number) =>
  `${String(Math.floor(Math.max(0, t) / 60)).padStart(2, "0")}:${(Math.max(0, t) % 60).toFixed(2).padStart(5, "0")}`;
function Wave({
  clip,
  data,
  scale,
  viewport,
  silences,
  projectFps,
}: {
  clip: TimelineClip;
  data: SoundData;
  scale: number;
  viewport: { left: number; width: number };
  silences: TimeRange[];
  projectFps: number;
}) {
  const width = clipTimelineDuration(clip, projectFps) * scale,
    offset = Math.max(0, viewport.left - clip.timelineStart * scale - 20),
    end = Math.min(
      width,
      viewport.left + viewport.width - clip.timelineStart * scale + 20,
    ),
    visible = Math.max(0, end - offset);
  const bars = useMemo(() => {
    if (visible <= 0) return "";
    const parts: string[] = [];
    for (let x = 0; x < visible; x += 2) {
      const start = clip.sourceStart + ((offset + x) / scale) * clip.speed,
        finish = Math.min(clip.sourceEnd, start + (2 / scale) * clip.speed);
      const a = Math.max(0, Math.floor(start / data.step)),
        b = Math.min(
          data.peaks.length,
          Math.max(a + 1, Math.ceil(finish / data.step)),
        );
      let peak = 0;
      for (let i = a; i < b; i++) peak = Math.max(peak, data.peaks[i]);
      const h = Math.max(0.25, Math.sqrt(peak) * 13);
      parts.push(`M${x} ${14 - h}V${14 + h}`);
    }
    return parts.join("");
  }, [
    data,
    clip.sourceStart,
    clip.sourceEnd,
    clip.speed,
    scale,
    offset,
    visible,
  ]);
  return (
    <>
      <div className="tl-silences" aria-hidden="true">
        {silences.map((r, i) => (
          <span
            key={i}
            style={{
              left: ((r.start - clip.sourceStart) / clip.speed) * scale,
              width: ((r.end - r.start) / clip.speed) * scale,
            }}
          />
        ))}
      </div>
      {visible > 0 && (
        <svg
          className="tl-wave"
          style={{ left: offset, width: visible }}
          viewBox={`0 0 ${visible} 28`}
          preserveAspectRatio="none"
          aria-label="Sóng âm"
        >
          <path d={bars} fill="none" stroke="currentColor" strokeWidth="1" />
        </svg>
      )}
    </>
  );
}
function Block({
  clip,
  scale,
  viewport,
  showWave,
  showSilence,
  db,
  minSilence,
  padding,
  magnetic,
  onInspect,
  onSeek,
  onMenu,
  snap,
  dragging,
  last,
}: {
  clip: TimelineClip;
  scale: number;
  viewport: { left: number; width: number };
  showWave: boolean;
  showSilence: boolean;
  db: number;
  minSilence: number;
  padding: number;
  magnetic: boolean;
  onInspect: () => void;
  onSeek: (x: number, free?: boolean) => void;
  onMenu: (e: React.MouseEvent, c: TimelineClip) => void;
  snap: (t: number, free?: boolean) => number;
  dragging: React.RefObject<boolean>;
  last: boolean;
}) {
  const asset = useStore((s) =>
    s.project.assets.find((a) => a.id === clip.assetId),
  )!;
  const projectTags = useStore((s) => s.project.tags);
  const tagColor = useMemo(
    () =>
      getTagColor(
        asset.tag,
        resolveProjectTags({ tags: projectTags, assets: [asset] }),
      ),
    [asset, projectTags],
  );
  const fps = useStore((s) => s.project.fps);
  const locked = useStore((s) => itemLocked(s.project, clip));
  const selected = useStore(
    (s) => s.selectedIds.includes(clip.id) || s.selected === clip.id,
  );
  const sound = useSound(
      asset.audioChannels && (showWave || showSilence)
        ? asset.localPath
        : undefined,
    ),
    { attributes, listeners, setNodeRef, transform, isDragging } = useSortable({
      id: clip.id,
      disabled: locked,
    });
  const silences = useMemo(
    () =>
      sound.data && showSilence
        ? detectSilences(
            sound.data,
            clip.sourceStart,
            clip.sourceEnd,
            db,
            minSilence,
            padding,
          )
        : [],
    [
      sound.data,
      showSilence,
      clip.sourceStart,
      clip.sourceEnd,
      db,
      minSilence,
      padding,
    ],
  );
  function trim(e: React.PointerEvent, edge: "sourceStart" | "sourceEnd") {
    if (locked) return;
    const s = useStore.getState();
    e.stopPropagation();
    e.preventDefault();
    s.select(clip.id);
    const x = e.clientX,
      initial = clip[edge];
    const before = useStore.getState().project;
    useStore.temporal.getState().pause();
    let changed = false,
      trimRaf = 0,
      lastMove: PointerEvent | null = null;
    const applyMove = (ev: PointerEvent) => {
      let delta = (ev.clientX - x) / scale;
      const timelineEdge =
        edge === "sourceStart"
          ? clip.timelineStart
          : clip.timelineStart + clipTimelineDuration(clip, s.project.fps);
      delta = snap(timelineEdge + delta, ev.shiftKey) - timelineEdge;
      const rawPoint =
        (Math.round(
          ((initial + delta * clip.speed) * s.project.fps) / clip.speed,
        ) *
          clip.speed) /
        s.project.fps;
      const point =
        edge === "sourceStart"
          ? Math.max(
              0,
              initial - clip.timelineStart * clip.speed,
              Math.min(clip.sourceEnd - 0.05, rawPoint),
            )
          : Math.max(
              clip.sourceStart + 0.05,
              Math.min(
                asset.type === "image" || clip.freezeAt !== undefined
                  ? 86400
                  : asset.duration,
                rawPoint,
              ),
            );
      s.updateClip(clip.id, {
        [edge]: point,
        ...(edge === "sourceStart" &&
        (s.project.magnetic === false || clip.trackId !== "V1")
          ? {
              timelineStart:
                clip.timelineStart + (point - initial) / clip.speed,
            }
          : {}),
      });
      changed = true;
    };
    const move = (ev: PointerEvent) => {
      lastMove = ev;
      if (!trimRaf)
        trimRaf = requestAnimationFrame(() => {
          trimRaf = 0;
          if (lastMove) applyMove(lastMove);
        });
    };
    const stop = () => {
      if (trimRaf) {
        cancelAnimationFrame(trimRaf);
        if (lastMove) applyMove(lastMove);
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      if (changed) commitTrimGesture(before);
      else useStore.temporal.getState().resume();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }
  return (
    <div
      ref={setNodeRef}
      data-clip-id={clip.id}
      data-item-id={clip.id}
      className={`tl-clip ${clip.trackId} ${clip.freezeAt !== undefined ? "frozen" : ""} ${selected ? "selected" : ""} ${locked ? "locked" : ""} ${clip.muted ? "muted" : ""}`}
      style={{
        width: Math.max(1, clipTimelineDuration(clip, fps) * scale),
        position: "absolute",
        left: clip.timelineStart * scale,
        marginRight: 0,
        transform: transform
          ? `translate(${transform.x}px,${transform.y}px)`
          : undefined,
        opacity: isDragging ? 0.5 : 1,
        pointerEvents: isDragging ? "none" : undefined,
      }}
      onClick={(e) => {
        e.stopPropagation();
        if (dragging.current) return;
        const s = useStore.getState();
        if (e.shiftKey && s.selected) {
          const anchor = s.project.clips.find((c) => c.id === s.selected);
          if (anchor?.trackId === clip.trackId) {
            const ids = s.project.clips
              .filter(
                (c) =>
                  c.trackId === clip.trackId &&
                  c.order >= Math.min(anchor.order, clip.order) &&
                  c.order <= Math.max(anchor.order, clip.order),
              )
              .map((c) => c.id);
            useStore.setState({ selected: clip.id, selectedIds: ids });
          } else s.select(clip.id, true);
        } else s.select(clip.id, e.ctrlKey || e.metaKey);
        if (!e.ctrlKey && !e.metaKey && !e.shiftKey) onSeek(e.clientX);
      }}
      onDoubleClick={(e) => {
        e.stopPropagation();
        useStore.getState().select(clip.id);
        onInspect();
      }}
      onContextMenu={(e) => onMenu(e, clip)}
      title={`${asset.name}\n${tc(clip.sourceStart)} → ${tc(clip.sourceEnd)} · ${clip.speed}×\nCtrl-click để chọn nhiều · nhấp đúp để chỉnh`}
    >
      <div className="tl-clip-drag" {...attributes} {...listeners}>
        <div className="tl-clip-title">
          {asset.thumbnailUrl && <img src={asset.thumbnailUrl} alt="" />}
          <b
            className="tl-funnel"
            style={{ "--tag-color": tagColor } as React.CSSProperties}
          >
            {asset.tag}
          </b>
          {clip.freezeAt !== undefined && (
            <span className="tl-freeze-tag" title={`Đóng băng tại ${clip.freezeAt.toFixed(2)}s`}>
              ❄
            </span>
          )}
          <span>{asset.name}</span>
          {clip.groupId && <span title="Thuộc nhóm">⛓</span>}
          {clip.muted && <VolumeX size={11} />}
        </div>
        {showWave &&
          (sound.data?.hasAudio ? (
            <Wave
              clip={clip}
              data={sound.data}
              scale={scale}
              viewport={viewport}
              silences={silences}
              projectFps={fps}
            />
          ) : (
            <span className="tl-wave-status">
              {sound.loading
                ? "Đang đọc âm thanh…"
                : sound.error
                  ? "Không tải được sóng âm"
                  : "Không có âm thanh"}
            </span>
          ))}
      </div>
      <span
        className="tl-trim left"
        onPointerDown={(e) => trim(e, "sourceStart")}
      />
      <span
        className="tl-trim right"
        onPointerDown={(e) => trim(e, "sourceEnd")}
      />
      {magnetic &&
        clip.trackId === "V1" &&
        !last &&
        clip.transitionOut.type !== "none" &&
        clip.transitionOut.duration > 0 && (
          <button
            type="button"
            className="tl-trans-badge"
            title={`Chuyển cảnh: ${transitionMeta(clip.transitionOut.type).label} (${Number(clip.transitionOut.duration.toFixed(2))}s)`}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              useStore.getState().select(clip.id);
              onInspect();
            }}
          >
            {transitionMeta(clip.transitionOut.type).badge}{" "}
            {Number(clip.transitionOut.duration.toFixed(2))}s
          </button>
        )}
    </div>
  );
}
export default function Timeline({
  clock,
  playing,
  onSeek,
  onScrubStart,
  onInspect,
  seekMode = "smooth",
  onTextSelect,
  activeTextId,
  children,
  workspaces,
}: {
  clock: ReturnType<typeof createFrameClock>;
  playing: boolean;
  onSeek: (time: number) => void;
  onScrubStart: () => void;
  onInspect: () => void;
  seekMode?: "smooth" | "precise" | "economy";
  onTextSelect?: (
    id: string | null,
    inspect?: boolean,
    multi?: boolean,
  ) => void;
  activeTextId?: string | null;
  children?: React.ReactNode;
  workspaces?: React.ReactNode;
}) {
  const s = useStore(
      useShallow(({ clipboard: _clipboard, ...state }) => state),
    ),
    p = s.project,
    duration = projectDuration(p),
    selected = p.clips.find((c) => c.id === s.selected),
    asset = p.assets.find((a) => a.id === selected?.assetId);
  const getTime = () => clock.get() / p.fps;
  const canUndo = useBoundStore(
      useStore.temporal,
      (t) => t.pastStates.length > 0,
    ),
    canRedo = useBoundStore(
      useStore.temporal,
      (t) => t.futureStates.length > 0,
    );
  const [scale, setScale] = useState(70),
    [wave, setWave] = useState(true),
    [silence, setSilence] = useState(true),
    [snapping, setSnapping] = useState(true),
    [emptyTracks, setEmptyTracks] = useState(true),
    [scan, setScan] = useState(false),
    [help, setHelp] = useState(false),
    [db, setDb] = useState(-35),
    [minSilence, setMinSilence] = useState(0.35),
    [padding, setPadding] = useState(0.08),
    [activeDrag, setActiveDrag] = useState<string | null>(null),
    [viewport, setViewport] = useState({ left: 0, width: 800 }),
    [menu, setMenu] = useState<{
      x: number;
      y: number;
      textId?: string;
    } | null>(null),
    [clipDrop, setClipDrop] = useState<{ time: number; track: TrackId } | null>(
      null,
    ),
    [snapTime, setSnapTime] = useState<number | null>(null);
  const [trackPrefsReady, setTrackPrefsReady] = useState(false);
  useEffect(() => {
    try {
      const saved = localStorage.getItem("vibe-empty-tracks");
      if (saved !== null) setEmptyTracks(saved !== "false");
      const prefs = JSON.parse(
        localStorage.getItem("vibe-timeline-display") ?? "{}",
      );
      if (typeof prefs.wave === "boolean") setWave(prefs.wave);
      if (typeof prefs.silence === "boolean") setSilence(prefs.silence);
      if (typeof prefs.snapping === "boolean") setSnapping(prefs.snapping);
    } catch {}
    setTrackPrefsReady(true);
  }, []);
  useEffect(() => {
    if (trackPrefsReady)
      try {
        localStorage.setItem("vibe-empty-tracks", String(emptyTracks));
        localStorage.setItem(
          "vibe-timeline-display",
          JSON.stringify({ wave, silence, snapping }),
        );
      } catch {}
  }, [emptyTracks, wave, silence, snapping, trackPrefsReady]);
  const scroll = useRef<HTMLDivElement>(null),
    inner = useRef<HTMLDivElement>(null),
    dragging = useRef(false),
    scrubbing = useRef(false),
    menuRef = useRef<HTMLDivElement>(null),
    labelScroll = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null),
    readoutRef = useRef<HTMLDivElement>(null),
    scrubTarget = useRef(getTime());
  const initiallyFit = useRef(false);
  const sensors = useSensors(
      useSensor(PointerSensor, { activationConstraint: { distance: 7 } }),
    ),
    sound = useSound(asset?.localPath),
    locked = !!selected && itemLocked(p, selected);
  const cuts = useMemo(
    () =>
      sound.data && selected
        ? detectSilences(
            sound.data,
            selected.sourceStart,
            selected.sourceEnd,
            db,
            minSilence,
            padding,
          )
        : [],
    [sound.data, selected, db, minSilence, padding],
  );
  const visualOrder = [
    ...new Set([
      ...(p.visualTracks ?? ["V1"]),
      ...p.clips.filter((c) => isVisual(c.trackId)).map((c) => c.trackId),
      "V1" as TrackId,
    ]),
  ].filter(isVisual);
  const visibleTracks = [...visualOrder]
    .reverse()
    .concat(
      (["A1", "A2"] as TrackId[]).filter(
        (t) => emptyTracks || p.clips.some((c) => c.trackId === t),
      ),
    );
  function addVisualTrack() {
    const next = (["V2", "V3"] as TrackId[]).find(
      (t) => !visualOrder.includes(t),
    );
    if (next) s.patchProject({ visualTracks: [...visualOrder, next] });
  }
  function moveTrack(track: TrackId, step: number) {
    const order = [...visualOrder],
      i = order.indexOf(track),
      to = i + step;
    if (i < 0 || to < 0 || to >= order.length) return;
    [order[i], order[to]] = [order[to], order[i]];
    s.patchProject({ visualTracks: order });
  }
  useEffect(() => {
    if (!scroll.current) return;
    const observer = new ResizeObserver(() => {
      if (scroll.current)
        setViewport((v) => ({ ...v, width: scroll.current!.clientWidth }));
    });
    observer.observe(scroll.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenu(null);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenu(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", key);
    menuRef.current?.querySelector("button")?.focus();
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", key);
    };
  }, [menu]);
  useLayoutEffect(() => {
    const update = () => {
      const time = scrubbing.current
        ? scrubTarget.current
        : clock.get() / p.fps;
      if (cursorRef.current) {
        cursorRef.current.style.left = time * scale + "px";
        const label = cursorRef.current.querySelector("span");
        if (label) label.textContent = tc(time);
      }
      if (readoutRef.current) readoutRef.current.textContent = tc(time);
      if (!playing || scrubbing.current || !scroll.current) return;
      const x = time * scale,
        el = scroll.current;
      if (x > el.scrollLeft + el.clientWidth - 40 || x < el.scrollLeft)
        el.scrollLeft = Math.max(0, x - el.clientWidth * 0.25);
    };
    update();
    return clock.subscribe(update);
  }, [clock, p.fps, playing, scale]);
  useEffect(() => {
    let active = false,
      last: PointerEvent | null = null,
      raf = 0,
      text = false;
    const down = (e: PointerEvent) => {
      const target = e.target as HTMLElement;
      if (e.button !== 0 || target.closest(".tl-clip")) return;
      active = !!target.closest(".asset-thumb,.tl-inner");
      text = !!target.closest(".tl-text-track");
      last = e;
      if (active && !raf) raf = requestAnimationFrame(tick);
    };
    const move = (e: PointerEvent) => {
      last = e;
    };
    const stop = () => {
      active = false;
      cancelAnimationFrame(raf);
      raf = 0;
      edgeMove.current = null;
    };
    const tick = () => {
      raf = 0;
      const el = scroll.current;
      if (active && last && el) {
        const r = el.getBoundingClientRect();
        if (
          last.clientX > r.left - 60 &&
          last.clientX < r.right + 90 &&
          last.clientY > r.top - 60 &&
          last.clientY < r.bottom + 60
        ) {
          const dx =
              last.clientX > r.right - 36
                ? Math.min(18, (last.clientX - r.right + 36) / 3)
                : last.clientX < r.left + 36
                  ? -Math.min(18, (r.left + 36 - last.clientX) / 3)
                  : 0,
            dy =
              last.clientY > r.bottom - 28
                ? 10
                : last.clientY < r.top + 28
                  ? -10
                  : 0;
          const x = el.scrollLeft,
            y = el.scrollTop;
          if (text && dx > 0 && inner.current)
            inner.current.style.width =
              Math.max(
                inner.current.offsetWidth,
                el.scrollLeft + el.clientWidth + 160,
              ) + "px";
          el.scrollLeft += dx;
          el.scrollTop += dy;
          if (x !== el.scrollLeft || y !== el.scrollTop)
            edgeMove.current?.(last);
        }
      }
      if (active) raf = requestAnimationFrame(tick);
    };
    document.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
  }, []);
  const boundaries = useMemo(
    () => [
      0,
      duration,
      ...p.clips.flatMap((c) => [
        c.timelineStart,
        c.timelineStart + clipTimelineDuration(c, p.fps),
      ]),
      ...(selected
        ? cuts.flatMap((r) => [
            selected.timelineStart +
              (r.start - selected.sourceStart) / selected.speed,
            selected.timelineStart +
              (r.end - selected.sourceStart) / selected.speed,
          ])
        : []),
    ],
    [p.clips, duration, cuts, selected],
  );
  const bypassSnap = useRef(false);
  useEffect(() => {
    const update = (e: KeyboardEvent | PointerEvent) => {
      bypassSnap.current = e.shiftKey;
    };
    const reset = () => {
      bypassSnap.current = false;
    };
    window.addEventListener("keydown", update);
    window.addEventListener("keyup", update);
    window.addEventListener("pointermove", update);
    window.addEventListener("blur", reset);
    return () => {
      window.removeEventListener("keydown", update);
      window.removeEventListener("keyup", update);
      window.removeEventListener("pointermove", update);
      window.removeEventListener("blur", reset);
    };
  }, []);
  function resolveClipDrop(e: DragMoveEvent) {
    const c = p.clips.find((c) => c.id === String(e.active.id));
    const rect = e.active.rect.current.translated;
    if (!c || !rect || !inner.current) return null;
    const row = Array.from(
      inner.current.querySelectorAll<HTMLElement>("[data-track-id]"),
    ).find((el) => {
      const r = el.getBoundingClientRect(),
        y = rect.top + rect.height / 2;
      return y >= r.top && y <= r.bottom;
    });
    const track = row?.dataset.trackId as TrackId | undefined;
    if (
      !track ||
      p.lockedTracks?.includes(track) ||
      isVisual(track) !== isVisual(c.trackId)
    )
      return null;
    const excluded = new Set(
      s.selectedIds.includes(c.id) ? s.selectedIds : [c.id],
    );
    const rest = p.clips
      .filter((v) => v.trackId === track && !excluded.has(v.id))
      .sort((a, b) => a.timelineStart - b.timelineStart);
    let time = Math.max(
      0,
      (rect.left - inner.current.getBoundingClientRect().left) / scale,
    );
    if (p.magnetic !== false && track === "V1") {
      const next = rest.find(
        (v) => time < v.timelineStart + clipTimelineDuration(v, p.fps) / 2,
      );
      time =
        next?.timelineStart ??
        (rest.length
          ? rest[rest.length - 1].timelineStart +
            clipTimelineDuration(rest[rest.length - 1], p.fps)
          : 0);
      setSnapTime(null);
    } else {
      const edges = [
        0,
        getTime(),
        ...p.clips
          .filter((v) => !excluded.has(v.id))
          .flatMap((v) => [
            v.timelineStart,
            v.timelineStart + clipTimelineDuration(v, p.fps),
          ]),
        ...(p.texts ?? [])
          .filter((v) => !excluded.has(v.id))
          .flatMap((v) => [v.start, v.end]),
      ];
      let distance = 10 / scale,
        hit: number | null = null,
        target = time;
      if (snapping && !bypassSnap.current)
        for (const edge of edges)
          for (const offset of [0, clipTimelineDuration(c, p.fps)]) {
            const candidate = edge - offset;
            if (candidate >= 0 && Math.abs(candidate - time) < distance) {
              distance = Math.abs(candidate - time);
              hit = edge;
              target = candidate;
            }
          }
      time = target;
      // Keep the drop guide at the same collision-free start used by normalization.
      for (const other of rest) {
        if (
          other.timelineStart < target ||
          (other.timelineStart === target && other.order < c.order)
        ) {
          time = Math.max(
            time,
            other.timelineStart + clipTimelineDuration(other, p.fps),
          );
        }
      }
      setSnapTime(time === target ? hit : null);
    }
    return { time: Math.round(time * p.fps) / p.fps, track };
  }
  function snap(time: number, free = false) {
    let t = Math.max(0, time),
      hit: number | null = null;
    if (snapping && !free) {
      let distance = 7 / scale;
      for (const edge of boundaries) {
        const delta = Math.abs(edge - time);
        if (delta < distance) {
          distance = delta;
          t = edge;
          hit = edge;
        }
      }
    }
    setSnapTime(hit);
    return Math.round(t * p.fps) / p.fps;
  }
  function seekX(x: number, free = false) {
    if (!inner.current) return;
    onSeek(
      Math.min(
        duration - 1 / p.fps,
        snap((x - inner.current.getBoundingClientRect().left) / scale, free),
      ),
    );
  }
  function scrub(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    onScrubStart();
    scrubbing.current = true;
    let latestX = e.clientX,
      free = e.shiftKey,
      raf = 0,
      lastSeek = -Infinity,
      lastFrame = -1;
    const target = () =>
      Math.max(
        0,
        Math.min(
          duration - 1 / p.fps,
          (latestX - (inner.current?.getBoundingClientRect().left ?? 0)) /
            scale,
        ),
      );
    const pump = (now: number) => {
      const el = scroll.current;
      if (el) {
        const rect = el.getBoundingClientRect();
        if (latestX < rect.left + 20) el.scrollLeft -= 12;
        if (latestX > rect.right - 20) el.scrollLeft += 12;
      }
      const raw = target(),
        time =
          seekMode === "precise"
            ? snap(raw, free)
            : Math.round(raw * p.fps) / p.fps;
      scrubTarget.current = time;
      if (cursorRef.current) cursorRef.current.style.left = time * scale + "px";
      if (readoutRef.current) readoutRef.current.textContent = tc(time);
      const frame = Math.round(time * p.fps),
        interval =
          seekMode === "economy" ? 66 : seekMode === "precise" ? 0 : 30;
      if (frame !== lastFrame && now - lastSeek >= interval) {
        lastSeek = now;
        lastFrame = frame;
        onSeek(time);
      }
      raf = requestAnimationFrame(pump);
    };
    const move = (ev: PointerEvent) => {
      latestX = ev.clientX;
      free = ev.shiftKey;
    };
    raf = requestAnimationFrame(pump);
    const stop = () => {
      cancelAnimationFrame(raf);
      onSeek(Math.min(duration - 1 / p.fps, snap(target(), free)));
      scrubbing.current = false;
      setSnapTime(null);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }
  function zoom(next: number, x?: number) {
    const el = scroll.current;
    if (!el) return;
    const playheadX = getTime() * scale - el.scrollLeft;
    const at =
        x ??
        (playheadX >= 0 && playheadX <= el.clientWidth
          ? playheadX
          : el.clientWidth / 2),
      time = (el.scrollLeft + at) / scale,
      value = Math.max(0.1, Math.min(400, next));
    setScale(value);
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, time * value - at);
    });
  }
  const selectionRanges = [
    ...p.clips
      .filter((c) => s.selectedIds.includes(c.id))
      .map((c) => ({
        start: c.timelineStart,
        end: c.timelineStart + clipTimelineDuration(c, p.fps),
      })),
    ...(p.texts ?? [])
      .filter((t) => s.selectedIds.includes(t.id))
      .map((t) => ({ start: t.start, end: t.end })),
  ];
  function revealPlayhead() {
    const el = scroll.current;
    if (el) el.scrollLeft = Math.max(0, getTime() * scale - el.clientWidth / 2);
  }
  function fitSelection() {
    const el = scroll.current;
    if (!el || !selectionRanges.length) return;
    const start = Math.min(...selectionRanges.map((r) => r.start));
    const end = Math.max(...selectionRanges.map((r) => r.end));
    const value = Math.max(
      0.1,
      Math.min(400, (el.clientWidth - 64) / Math.max(1 / p.fps, end - start)),
    );
    setScale(value);
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, start * value - 32);
    });
  }
  function jumpEdit(direction: -1 | 1) {
    const points = [
      0,
      ...p.clips.flatMap((c) => [
        c.timelineStart,
        c.timelineStart + clipTimelineDuration(c, p.fps),
      ]),
      ...(p.texts ?? []).flatMap((t) => [t.start, t.end]),
    ];
    const time = Math.min(
      duration - 1 / p.fps,
      adjacentEdit(points, getTime(), direction, p.fps),
    );
    onSeek(time);
    const el = scroll.current;
    if (el) el.scrollLeft = Math.max(0, time * scale - el.clientWidth / 2);
  }
  function fit() {
    const el = scroll.current;
    if (el) {
      setScale(Math.max(0.1, Math.min(400, (el.clientWidth - 35) / duration)));
      el.scrollLeft = 0;
    }
  }
  useEffect(() => {
    initiallyFit.current = false;
  }, [p.id]);
  useEffect(() => {
    if (!initiallyFit.current && p.clips.length && viewport.width > 0) {
      fit();
      initiallyFit.current = true;
    }
  }, [p.id, p.clips.length, viewport.width]);
  useEffect(() => {
    const el = scroll.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        zoom(
          scale * (e.deltaY < 0 ? 1.2 : 1 / 1.2),
          e.clientX - el.getBoundingClientRect().left,
        );
      } else if (e.altKey) {
        e.preventDefault();
        el.scrollTop += e.deltaY;
      } else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [scale]);
  const chosenText = p.texts?.find((t) => t.id === activeTextId);
  const [cleaning, setCleaning] = useState(false);
  const [cleanupMessage, setCleanupMessage] = useState("");
  const cleanupTrackId = selected?.trackId ?? "V1";
  const cleanupClips = p.clips.filter((c) => c.trackId === cleanupTrackId);
  const canClean = cleanupClips.length > 0 &&
    !p.lockedTracks?.includes(cleanupTrackId) && !cleanupClips.some((c) => c.groupId);
  function applyCleanup(action: "black" | "scraps", detected?: Map<string, TimeRange[]>) {
    const result = cleanupTrack(p, cleanupTrackId, action, detected);
    if (result.project !== p) {
      const live = useStore.getState();
      const ids = new Set([...result.project.clips, ...(result.project.texts ?? [])].map((c) => c.id));
      const selectedIds = live.selectedIds.filter((id) => ids.has(id));
      useStore.setState({
        project: result.project,
        selectedIds,
        selected: live.selected && ids.has(live.selected) ? live.selected : selectedIds.at(-1) ?? null,
      });
    }
    setCleanupMessage(result.count
      ? `Đã dọn ${cleanupTrackId} và ráp khít. Có thể hoàn tác bằng Ctrl+Z.`
      : `Không có thay đổi trên ${cleanupTrackId}.`);
  }
  async function cleanBlack() {
    setCleaning(true);
    setCleanupMessage(`Đang quét đầu và cuối clip trên ${cleanupTrackId}…`);
    const detected = new Map<string, TimeRange[]>();
    const cache = new Map<string, TimeRange[]>();
    try {
      for (const c of cleanupClips) {
        if (useStore.getState().project !== p) break;
        const asset = p.assets.find((a) => a.id === c.assetId);
        if (asset?.type !== "video") continue;
        const span = (blackFlashLimit + 0.15) * c.speed;
        const headEnd = Math.min(c.sourceEnd, c.sourceStart + span);
        const tailStart = Math.max(c.sourceStart, c.sourceEnd - span);
        const windows = tailStart <= headEnd
          ? [[c.sourceStart, c.sourceEnd]]
          : [[c.sourceStart, headEnd], [tailStart, c.sourceEnd]];
        const ranges: TimeRange[] = [];
        for (const [start, end] of windows) {
          const key = JSON.stringify([asset.localPath, start, end]);
          let found = cache.get(key);
          if (!found) {
            const res = await fetch("/api/media/black", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ file: asset.localPath, start, end }),
            });
            if (!res.ok) throw new Error(asset.name);
            found = await res.json() as TimeRange[];
            cache.set(key, found);
          }
          ranges.push(...found);
        }
        detected.set(c.id, ranges);
      }
      if (useStore.getState().project === p) applyCleanup("black", detected);
      else setCleanupMessage("Timeline đã thay đổi trong lúc quét. Bấm Dọn nháy đen để quét lại.");
    } catch (e) {
      setCleanupMessage(`Không quét được video ${e instanceof Error ? e.message : ""}. Timeline chưa thay đổi.`);
    } finally {
      setCleaning(false);
    }
  }

  const removeSelected = () => {
    s.remove();
    onTextSelect?.(null);
  };
  const duplicateSelected = () => {
    s.duplicate();
  };
  const splitSelected = () => s.split(getTime());
  const hot = { preventDefault: true };
  useHotkeys(
    "ctrl+g,meta+g",
    (e) => {
      e.preventDefault();
      s.groupSelection();
    },
    { enableOnFormTags: false },
  );
  useHotkeys(
    "ctrl+shift+g,meta+shift+g",
    (e) => {
      e.preventDefault();
      s.ungroupSelection();
    },
    { enableOnFormTags: false },
  );
  useHotkeys(
    "s,ctrl+b,meta+b",
    () => {
      splitSelected();
    },
    hot,
  );
  useHotkeys(
    "shift+f",
    () => {
      s.freeze(getTime());
    },
    hot,
  );
  useHotkeys(
    "delete,backspace",
    () => {
      removeSelected();
    },
    hot,
  );
  useHotkeys("ctrl+z,meta+z", () => useStore.temporal.getState().undo(), hot);
  useHotkeys(
    "ctrl+y,ctrl+shift+z,meta+shift+z",
    () => useStore.temporal.getState().redo(),
    hot,
  );
  useHotkeys("ctrl+a,meta+a", s.selectAll, hot);
  useHotkeys("ctrl+d,meta+d", duplicateSelected, hot);
  useHotkeys("ctrl+c,meta+c", s.copy, hot);
  useHotkeys("ctrl+v,meta+v", s.paste, hot);
  useHotkeys("q", () => s.trimTo(getTime(), "start"), hot);
  useHotkeys("w", () => s.trimTo(getTime(), "end"), hot);
  useHotkeys("m", s.toggleMute, hot);
  useHotkeys("n", () => setSnapping((v) => !v), hot);
  useHotkeys("left", () => onSeek(Math.max(0, getTime() - 1 / p.fps)), hot);
  useHotkeys(
    "right",
    () => onSeek(Math.min(duration - 1 / p.fps, getTime() + 1 / p.fps)),
    hot,
  );
  useHotkeys(
    "shift+left",
    () => onSeek(Math.max(0, getTime() - 10 / p.fps)),
    hot,
  );
  useHotkeys(
    "shift+right",
    () => onSeek(Math.min(duration - 1 / p.fps, getTime() + 10 / p.fps)),
    hot,
  );
  useHotkeys("f", fitSelection, hot);
  useHotkeys("period", revealPlayhead, hot);
  useHotkeys("up", () => jumpEdit(-1), hot);
  useHotkeys("down", () => jumpEdit(1), hot);
  useHotkeys("home", () => onSeek(0), hot);
  useHotkeys("end", () => onSeek(duration - 1 / p.fps), hot);
  useHotkeys("ctrl+0,meta+0", fit, hot);
  useHotkeys("equal,add", () => zoom(scale * 1.25), hot);
  useHotkeys("minus,subtract", () => zoom(scale / 1.25), hot);
  function toggleTrack(field: "mutedTracks" | "lockedTracks", track: TrackId) {
    const list = p[field] ?? [];
    s.patchProject({
      [field]: list.includes(track)
        ? list.filter((x) => x !== track)
        : [...list, track],
    });
  }
  const textMoved = useRef(false);
  const edgeMove = useRef<((e: PointerEvent) => void) | null>(null);
  const [sourceDrop, setSourceDrop] = useState<{
    track: TrackId;
    time: number;
  } | null>(null);
  const [layerDropId, setLayerDropId] = useState<string | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [extraTools, setExtraTools] = useState(false);
  const [tool, setTool] = useState<"select" | "seek">("select");
  const [marquee, setMarquee] = useState<{
    x: number;
    y: number;
    w: number;
    h: number;
  } | null>(null);
  useLayoutEffect(() => {
    if (!menu || !menuRef.current) return;
    const el = menuRef.current;
    el.style.left =
      Math.max(8, Math.min(menu.x, window.innerWidth - el.offsetWidth - 8)) +
      "px";
    el.style.top =
      Math.max(8, Math.min(menu.y, window.innerHeight - el.offsetHeight - 8)) +
      "px";
  }, [menu]);
  function boxSelect(e: React.PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    const x = e.clientX,
      y = e.clientY,
      base = e.ctrlKey || e.metaKey || e.shiftKey ? s.selectedIds : [];
    // Select from logical positions so clips outside the virtual DOM still participate.
    const rects = () => {
      const origin = inner.current?.getBoundingClientRect().left ?? 0;
      const rows = new Map(
        Array.from(
          inner.current?.querySelectorAll<HTMLElement>("[data-track-id]") ?? [],
        ).map((el) => [el.dataset.trackId!, el.getBoundingClientRect()]),
      );
      const clips = p.clips.flatMap((c) => {
        const row = rows.get(c.trackId);
        if (!row) return [];
        return [
          {
            id: c.id,
            trackId: c.trackId,
            left: origin + c.timelineStart * scale,
            right:
              origin +
              (c.timelineStart + clipTimelineDuration(c, p.fps)) * scale,
            top: row.top + 4,
            bottom: row.bottom - 4,
          },
        ];
      });
      const textTop =
        inner.current?.querySelector(".tl-text-track")?.getBoundingClientRect()
          .top ?? 0;
      return [
        ...clips,
        ...[...(p.texts ?? [])].reverse().map((text, i) => ({
          id: text.id,
          trackId: undefined,
          left: origin + text.start * scale,
          right: origin + text.end * scale,
          top: textTop + i * 40 + 5,
          bottom: textTop + i * 40 + 35,
        })),
      ];
    };
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - x, ev.clientY - y) < 4 && !moved) return;
      moved = true;
      const l = Math.min(x, ev.clientX),
        t = Math.min(y, ev.clientY),
        r = Math.max(x, ev.clientX),
        b = Math.max(y, ev.clientY);
      setMarquee({ x: l, y: t, w: r - l, h: b - t });
      const ids = [
        ...new Set([
          ...base,
          ...rects()
            .filter((rect) => {
              return (
                rect.right > l &&
                rect.left < r &&
                rect.bottom > t &&
                rect.top < b &&
                !p.lockedTracks?.includes(rect.trackId as TrackId)
              );
            })
            .map((v) => v.id),
        ]),
      ];
      const groups = new Set(
        [...p.clips, ...(p.texts ?? [])]
          .filter((v) => ids.includes(v.id))
          .map((v) => v.groupId)
          .filter(Boolean),
      );
      const expanded = [
        ...new Set([
          ...ids,
          ...[...p.clips, ...(p.texts ?? [])]
            .filter((v) => v.groupId && groups.has(v.groupId))
            .map((v) => v.id),
        ]),
      ];
      useStore.setState({
        selectedIds: expanded,
        selected: expanded.at(-1) ?? null,
      });
    };
    const stop = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      setMarquee(null);
      edgeMove.current = null;
      if (!moved && !base.length) s.select(null);
    };
    edgeMove.current = move;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }
  function context(e: React.MouseEvent, c: TimelineClip) {
    e.preventDefault();
    e.stopPropagation();
    if (!s.selectedIds.includes(c.id)) s.select(c.id);
    setMenu({
      x: Math.min(window.innerWidth - 210, e.clientX),
      y: Math.max(8, Math.min(window.innerHeight - 290, e.clientY)),
    });
  }
  const totalWidth = Math.max(
      viewport.width,
      (duration + Math.max(1, 30 / scale)) * scale,
    ),
    minor = scale < 5 ? 15 : scale < 20 ? 2 : scale < 100 ? 1 : 0.2,
    major = scale < 5 ? 60 : scale < 20 ? 10 : scale < 100 ? 5 : 1,
    ticks = Array.from(
      { length: Math.min(300, Math.ceil(viewport.width / scale / minor) + 3) },
      (_, i) => (Math.floor(viewport.left / scale / minor) + i) * minor,
    ),
    selectedCount = s.selectedIds.filter(
      (id) =>
        p.clips.some((c) => c.id === id) ||
        (p.texts ?? []).some((t) => t.id === id),
    ).length;
  return (
    <section
      className="timeline enhanced-timeline"
      style={
        {
          "--tl-count": visibleTracks.length,
          "--tl-text-height": (p.texts?.length ?? 0) * 40 + "px",
        } as React.CSSProperties
      }
    >
      {children}
      <div className="tl-toolbar">
        <strong>Timeline</strong>
        <button
          title="Thêm lớp hình ảnh (tối đa 3 lớp)"
          aria-label="Thêm lớp hình ảnh"
          disabled={visualOrder.length >= 3}
          onClick={addVisualTrack}
        >
          <Layers size={14} />
          <Plus size={10} />
        </button>
        <select
          aria-label="Tự ráp khít sau khi cắt xóa"
          title="Tự ráp khít V1 và các track tiếng sau khi cắt xóa. Chọn Tự do để giữ khoảng trống."
          value={p.magnetic === false ? "free" : "magnetic"}
          onChange={(e) =>
            s.patchProject({ magnetic: e.target.value === "magnetic" })
          }
        >
          <option value="magnetic">Tự ráp khít</option>
          <option value="free">Tự do</option>
        </select>
        <button
          className="tl-cleanup-button"
          disabled={!canClean || cleaning || !isVisual(cleanupTrackId)}
          title={`Dọn ${cleanupTrackId}: khép khoảng trống, bỏ chuyển cảnh qua đen và cắt đen ngắn ở mép clip (tối đa 0,25 giây). Bỏ qua track có nhóm hoặc bị khóa.`}
          onClick={() => void cleanBlack()}
        >
          {cleaning ? "Đang quét…" : "Dọn nháy đen"}
        </button>
        <span className="tl-cleanup-status" role="status">{cleanupMessage}</span>
        <button
          title="Hút cạnh · N · giữ Shift để bỏ qua"
          aria-label="Hút cạnh clip"
          aria-pressed={snapping}
          onClick={() => setSnapping((v) => !v)}
        >
          <Magnet size={14} /> Hút cạnh
        </button>
        {extraTools && (
          <>
            <button
              className="tl-cleanup-button"
              disabled={!canClean || cleaning}
              title={`Xóa clip dài tối đa 0,2 giây trên ${cleanupTrackId} rồi ráp khít. Bỏ qua track có nhóm hoặc bị khóa.`}
              onClick={() => applyCleanup("scraps")}
            >
              Dọn đoạn vụn
            </button>
            <button
              title="Xóa khoảng trống trên track đang chọn; giữ nguyên thứ tự clip"
              disabled={
                !selected ||
                p.clips.some(
                  (c) => c.trackId === selected.trackId && itemLocked(p, c),
                )
              }
              onClick={() => {
                if (!selected) return;
                let cursor = 0;
                const packed = p.clips
                  .filter((c) => c.trackId === selected.trackId)
                  .sort(
                    (a, b) =>
                      a.timelineStart - b.timelineStart || a.order - b.order,
                  )
                  .map((c, order) => {
                    const next = { ...c, order, timelineStart: cursor };
                    cursor =
                      Math.round(
                        (cursor + clipTimelineDuration(c, p.fps)) * p.fps,
                      ) / p.fps;
                    return next;
                  });
                s.patchProject({
                  clips: p.clips.map((c) => packed.find((v) => v.id === c.id) ?? c),
                });
              }}
            >
              Dồn track
            </button>
            <select
              aria-label="Công cụ chuột"
              value={tool}
              onChange={(e) => setTool(e.target.value as "select" | "seek")}
            >
              <option value="select">↖ Chọn vùng</option>
              <option value="seek">↔ Tua</option>
            </select>
          </>
        )}
        <div className="tl-tools">
          <button
            title="Hoàn tác · Ctrl Z"
            disabled={!canUndo}
            onClick={() => useStore.temporal.getState().undo()}
          >
            <Undo2 size={14} />
          </button>
          <button
            title="Làm lại · Ctrl Y"
            disabled={!canRedo}
            onClick={() => useStore.temporal.getState().redo()}
          >
            <Redo2 size={14} />
          </button>
          <i />
          <button
            title="Cắt tại con trỏ · S / Ctrl B"
            disabled={!p.clips.length && !chosenText}
            onClick={splitSelected}
          >
            <Scissors size={14} />
          </button>
          <button
            title="Đóng băng khung hình tại con trỏ (3s) · Shift F"
            aria-label="Đóng băng khung hình"
            disabled={!p.clips.some((c) => isVisual(c.trackId))}
            onClick={() => s.freeze(getTime())}
          >
            <Snowflake size={14} />
          </button>
          <button
            title="Xóa mục đã chọn · Delete"
            aria-label="Xóa mục đã chọn"
            disabled={
              ![...p.clips, ...(p.texts ?? [])].some(
                (v) => s.selectedIds.includes(v.id) && !itemLocked(p, v),
              )
            }
            onClick={removeSelected}
          >
            <Trash2 size={14} />
          </button>
          {selectedCount > 0 && (
            <button
              title="Nhân bản mục đã chọn · Ctrl D"
              aria-label="Nhân bản mục đã chọn"
              onClick={duplicateSelected}
            >
              <Copy size={14} />
            </button>
          )}
          <button
            title="Công cụ và hiển thị"
            aria-label="Công cụ và hiển thị"
            onClick={() => setToolsOpen(true)}
          >
            <SlidersHorizontal size={14} />
          </button>
        </div>
        {workspaces}
        <div className="tl-zoom">
          <button title="Thu nhỏ · −" onClick={() => zoom(scale / 1.25)}>
            <Minus size={13} />
          </button>
          <input
            aria-label="Độ phóng timeline"
            type="range"
            min="0"
            max="100"
            value={Math.round((Math.log(scale / 0.1) / Math.log(4000)) * 100)}
            onChange={(e) =>
              zoom(0.1 * Math.pow(4000, Number(e.target.value) / 100))
            }
          />
          <button title="Phóng to · +" onClick={() => zoom(scale * 1.25)}>
            <Plus size={13} />
          </button>
          <button
            title="Vừa timeline · Ctrl 0"
            aria-label="Vừa timeline"
            onClick={fit}
          >
            <Maximize2 size={13} />
          </button>
          {extraTools && (
            <>
              <button
                title="Phóng vừa mục chọn · F"
                aria-label="Phóng vừa mục chọn"
                disabled={!selectionRanges.length}
                onClick={fitSelection}
              >
                <ScanLine size={13} />
              </button>
              <button
                title="Tìm con trỏ · dấu chấm"
                aria-label="Tìm con trỏ"
                onClick={revealPlayhead}
              >
                <SkipForward size={13} />
              </button>
              <button title="Phím tắt" onClick={() => setHelp(true)}>
                <Keyboard size={14} />
              </button>
            </>
          )}
          <button
            className="tl-more-toggle"
            aria-pressed={extraTools}
            aria-label="Công cụ phụ"
            title="Hiện hoặc ẩn công cụ ít dùng (Dọn đoạn vụn, Dồn track, Chọn vùng, Tìm con trỏ, Phím tắt)"
            onClick={() => setExtraTools((v) => !v)}
          >
            {extraTools ? "Thu gọn" : "···"}
          </button>
        </div>
      </div>
      <div className="tl-body">
        <div className="tl-labels" ref={labelScroll}>
          <div className="tl-time" ref={readoutRef}>
            {tc(scrubbing.current ? scrubTarget.current : getTime())}
          </div>
          {[...(p.texts ?? [])].reverse().map((t, i) => (
            <div
              className="tl-track-label tl-layer-label"
              onClick={(e) => {
                scroll.current?.focus({ preventScroll: true });
                onTextSelect?.(t.id, false, e.ctrlKey || e.metaKey);
              }}
              onDoubleClick={() => onTextSelect?.(t.id, true)}
              onContextMenu={(e) => {
                e.preventDefault();
                onTextSelect?.(t.id);
                setMenu({ x: e.clientX, y: e.clientY, textId: t.id });
              }}
              key={t.id}
              style={{ height: 40 }}
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData("application/x-vibe-text-layer", t.id);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (
                  e.dataTransfer.types.includes("application/x-vibe-text-layer")
                ) {
                  e.preventDefault();
                  e.currentTarget.classList.add("layer-drop");
                }
              }}
              onDragLeave={(e) =>
                e.currentTarget.classList.remove("layer-drop")
              }
              onDrop={(e) => {
                e.currentTarget.classList.remove("layer-drop");
                const id = e.dataTransfer.getData(
                  "application/x-vibe-text-layer",
                );
                if (id) {
                  e.preventDefault();
                  s.reorderText(id, t.id);
                }
              }}
              title="Kéo lên/xuống để đổi thứ tự lớp"
            >
              <strong>T{(p.texts?.length ?? 0) - i}</strong>
              <span title={t.text}>{t.text || "Chữ"}</span>
              <span aria-hidden="true">⠿</span>
            </div>
          ))}
          {visibleTracks.map((track) => (
            <div
              className="tl-track-label"
              key={track}
              draggable={isVisual(track)}
              onDragStart={(e) => {
                e.dataTransfer.setData(
                  "application/x-vibe-visual-track",
                  track,
                );
              }}
              onDragOver={(e) => {
                if (
                  e.dataTransfer.types.includes(
                    "application/x-vibe-visual-track",
                  )
                )
                  e.preventDefault();
              }}
              onDrop={(e) => {
                const from = e.dataTransfer.getData(
                  "application/x-vibe-visual-track",
                ) as TrackId;
                if (!isVisual(track) || !visualOrder.includes(from)) return;
                e.preventDefault();
                const order = [...visualOrder],
                  i = order.indexOf(from),
                  j = order.indexOf(track);
                order.splice(i, 1);
                order.splice(j, 0, from);
                s.patchProject({ visualTracks: order });
              }}
            >
              <strong
                title={isVisual(track) ? "Kéo để đổi thứ tự lớp hình ảnh" : ""}
              >
                {track}
              </strong>
              {isVisual(track) && (
                <button
                  title="Đưa lớp lên trên"
                  disabled={
                    visualOrder.indexOf(track) === visualOrder.length - 1
                  }
                  onClick={() => moveTrack(track, 1)}
                >
                  ↑
                </button>
              )}
              <span>
                {isVisual(track)
                  ? "Hình ảnh"
                  : track === "A1"
                    ? "Lời đọc"
                    : "Nhạc"}
              </span>
              {isVisual(track) &&
                track !== "V1" &&
                !p.clips.some((c) => c.trackId === track) && (
                  <button
                    title={"Ẩn lớp trống " + track}
                    aria-label={"Ẩn lớp trống " + track}
                    onClick={() =>
                      s.patchProject({
                        visualTracks: visualOrder.filter((t) => t !== track),
                      })
                    }
                  >
                    <X size={10} />
                  </button>
                )}
              <button
                title={`${p.mutedTracks?.includes(track) ? "Bật tiếng" : "Tắt tiếng"} ${track}`}
                aria-label={`Tắt tiếng track ${track}`}
                aria-pressed={!!p.mutedTracks?.includes(track)}
                onClick={() => toggleTrack("mutedTracks", track)}
              >
                {p.mutedTracks?.includes(track) ? (
                  <VolumeX size={12} />
                ) : (
                  <Volume2 size={12} />
                )}
              </button>
              <button
                title={`${p.lockedTracks?.includes(track) ? "Mở khóa" : "Khóa"} ${track}`}
                aria-label={`Khóa track ${track}`}
                aria-pressed={!!p.lockedTracks?.includes(track)}
                onClick={() => toggleTrack("lockedTracks", track)}
              >
                {p.lockedTracks?.includes(track) ? (
                  <Lock size={11} />
                ) : (
                  <Unlock size={11} />
                )}
              </button>
            </div>
          ))}
        </div>
        <div
          className="tl-scroll"
          tabIndex={-1}
          ref={scroll}
          onScroll={(e) => {
            setViewport({
              left: e.currentTarget.scrollLeft,
              width: e.currentTarget.clientWidth,
            });
            if (labelScroll.current)
              labelScroll.current.scrollTop = e.currentTarget.scrollTop;
          }}
        >
          <div
            className="tl-inner"
            data-scale={scale}
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node))
                setSourceDrop(null);
            }}
            onDragOverCapture={(e) => {
              if (e.dataTransfer.types.includes("application/x-vibe-asset")) {
                e.preventDefault();
                e.stopPropagation();
                const track = ((e.target as HTMLElement).closest<HTMLElement>(
                  "[data-track-id]",
                )?.dataset.trackId ??
                  (e.dataTransfer.types.includes("application/x-vibe-audio")
                    ? "A1"
                    : "V1")) as TrackId;
                const bad =
                  p.lockedTracks?.includes(track) ||
                  (isVisual(track) &&
                    e.dataTransfer.types.includes("application/x-vibe-audio"));
                e.dataTransfer.dropEffect = bad ? "none" : "copy";
                setSourceDrop(
                  bad
                    ? null
                    : {
                        track,
                        time: Math.max(
                          0,
                          (e.clientX -
                            e.currentTarget.getBoundingClientRect().left) /
                            scale,
                        ),
                      },
                );
                return;
              }
              if (e.dataTransfer.types.includes("application/x-vibe-element")) {
                e.preventDefault();
                e.dataTransfer.dropEffect = "copy";
              }
            }}
            onDropCapture={(e) => {
              const assetId = e.dataTransfer.getData(
                "application/x-vibe-asset",
              );
              if (assetId) {
                e.preventDefault();
                e.stopPropagation();
                const asset = p.assets.find((a) => a.id === assetId),
                  track = ((e.target as HTMLElement).closest<HTMLElement>(
                    "[data-track-id]",
                  )?.dataset.trackId ??
                    (asset?.type !== "audio"
                      ? "V1"
                      : asset?.tag === "BGM"
                        ? "A2"
                        : "A1")) as TrackId,
                  time = Math.max(
                    0,
                    (e.clientX - e.currentTarget.getBoundingClientRect().left) /
                      scale,
                  ),
                  before = p.clips
                    .filter((c) => c.trackId === track)
                    .find(
                      (c) =>
                        time <
                        c.timelineStart + clipTimelineDuration(c, p.fps) / 2,
                    );
                s.addClip(assetId, track, before?.id, time);
                const selectedId = useStore.getState().selected;
                onTextSelect?.(null);
                s.select(selectedId);
                setSourceDrop(null);
                return;
              }
              if (
                e.dataTransfer.getData("application/x-vibe-element") !== "text"
              )
                return;
              e.preventDefault();
              e.stopPropagation();
              const r = e.currentTarget.getBoundingClientRect(),
                time = Math.max(
                  0,
                  Math.min(
                    duration,
                    Math.round(((e.clientX - r.left) / scale) * p.fps) / p.fps,
                  ),
                );
              const id = s.addText(time);
              onTextSelect?.(id);
              onSeek(time);
            }}
            ref={inner}
            style={{ width: totalWidth }}
            onPointerDown={(e) => {
              if (e.target === e.currentTarget && tool === "select")
                boxSelect(e);
            }}
          >
            <div className="tl-ruler" onPointerDown={scrub}>
              {ticks.map((t) => (
                <span
                  key={t}
                  className={
                    Math.abs(t / major - Math.round(t / major)) < 0.001
                      ? "major"
                      : ""
                  }
                  style={{ left: t * scale }}
                >
                  {Math.abs(t / major - Math.round(t / major)) < 0.001
                    ? tc(t)
                    : ""}
                </span>
              ))}
            </div>
            {!!p.texts?.length && (
              <div
                className="tl-text-track"
                onPointerDown={(e) => {
                  if (e.target === e.currentTarget) boxSelect(e);
                }}
                style={{ height: p.texts.length * 40 }}
              >
                {[...p.texts].reverse().map((t, i) => (
                  <button
                    key={t.id}
                    data-item-id={t.id}
                    style={{
                      top: i * 40 + 5,
                      left: t.start * scale,
                      width: Math.max(12, (t.end - t.start) * scale),
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      onTextSelect?.(t.id);
                      setMenu({ x: e.clientX, y: e.clientY, textId: t.id });
                    }}
                    onDoubleClick={() => onTextSelect?.(t.id, true)}
                    onClick={() => {
                      if (textMoved.current) return;
                      onSeek(t.start);
                    }}
                    className={
                      (s.selectedIds.includes(t.id) ? "active " : "") +
                      (layerDropId === t.id ? "layer-drop" : "")
                    }
                    title="Kéo ngang để đổi thời điểm · kéo dọc để xếp lớp · kéo mép để đổi thời lượng · nhấp đúp để chỉnh chữ"
                    onPointerDown={(e) => {
                      if (e.button !== 0) return;
                      e.preventDefault();
                      e.stopPropagation();
                      scroll.current?.focus({ preventScroll: true });
                      textMoved.current = false;
                      const edge = (
                        e.target as HTMLElement
                      ).closest<HTMLElement>("[data-text-edge]")?.dataset
                        .textEdge;
                      onTextSelect?.(t.id, false, e.ctrlKey || e.metaKey);
                      if (
                        !useStore.getState().selectedIds.includes(t.id) ||
                        itemLocked(p, t)
                      )
                        return;
                      const before = useStore.getState().project,
                        x = e.clientX,
                        y = e.clientY,
                        scrollX = scroll.current?.scrollLeft ?? 0,
                        scrollY = scroll.current?.scrollTop ?? 0,
                        groupAnchor = Math.min(
                          ...before.clips
                            .filter((c) =>
                              useStore.getState().selectedIds.includes(c.id),
                            )
                            .map((c) => c.timelineStart),
                          ...(before.texts ?? [])
                            .filter((t) =>
                              useStore.getState().selectedIds.includes(t.id),
                            )
                            .map((t) => t.start),
                        ),
                        rowTop =
                          e.currentTarget.parentElement!.getBoundingClientRect()
                            .top,
                        visual = [...p.texts!].reverse(),
                        span = t.end - t.start,
                        min = Math.max(0.05, 1 / p.fps);
                      let pending = 0,
                        next = { start: t.start, end: t.end },
                        axis: "time" | "layer" | null = null,
                        target = t.id;
                      useStore.temporal.getState().pause();
                      const apply = () => {
                        pending = 0;
                        if (
                          !edge &&
                          useStore.getState().selectedIds.length > 1
                        ) {
                          useStore.setState({ project: before });
                          useStore
                            .getState()
                            .moveSelectionTo(
                              groupAnchor + next.start - t.start,
                            );
                        } else s.updateText(t.id, next);
                      };
                      const move = (ev: PointerEvent) => {
                        const dx = ev.clientX - x,
                          dy = ev.clientY - y;
                        if (Math.hypot(dx, dy) > 5) {
                          textMoved.current = true;
                          if (!axis)
                            axis =
                              !edge && !t.groupId && Math.abs(dy) > Math.abs(dx)
                                ? "layer"
                                : "time";
                        }
                        if (!axis) return;
                        if (axis === "layer") {
                          target =
                            visual[
                              Math.max(
                                0,
                                Math.min(
                                  visual.length - 1,
                                  Math.floor(
                                    (ev.clientY -
                                      rowTop +
                                      (scroll.current?.scrollTop ?? 0) -
                                      scrollY) /
                                      40,
                                  ),
                                ),
                              )
                            ].id;
                          setLayerDropId(target);
                          return;
                        }
                        const delta =
                          (ev.clientX -
                            x +
                            (scroll.current?.scrollLeft ?? 0) -
                            scrollX) /
                          scale;
                        const frame = (v: number) => {
                          let point = v;
                          if (snapping && !ev.shiftKey) {
                            const edges = [
                              0,
                              ...before.clips.flatMap((c) => [
                                c.timelineStart,
                                c.timelineStart +
                                  clipTimelineDuration(c, p.fps),
                              ]),
                              ...(before.texts ?? [])
                                .filter(
                                  (v) =>
                                    !useStore
                                      .getState()
                                      .selectedIds.includes(v.id),
                                )
                                .flatMap((t) => [t.start, t.end]),
                            ];
                            const hit = edges.find(
                              (v) => Math.abs(v - point) < 7 / scale,
                            );
                            if (hit !== undefined) {
                              point = hit;
                              setSnapTime(hit);
                            } else setSnapTime(null);
                          }
                          return Math.round(point * p.fps) / p.fps;
                        };
                        if (edge === "start")
                          next = {
                            start: Math.max(
                              0,
                              Math.min(t.end - min, frame(t.start + delta)),
                            ),
                            end: t.end,
                          };
                        else if (edge === "end")
                          next = {
                            start: t.start,
                            end: Math.max(t.start + min, frame(t.end + delta)),
                          };
                        else {
                          const start = Math.max(0, frame(t.start + delta));
                          next = { start, end: start + span };
                        }
                        if (!pending) pending = requestAnimationFrame(apply);
                      };
                      const stop = () => {
                        if (pending) {
                          cancelAnimationFrame(pending);
                          apply();
                        }
                        window.removeEventListener("pointermove", move);
                        window.removeEventListener("pointerup", stop);
                        window.removeEventListener("pointercancel", stop);
                        if (axis === "layer") s.reorderText(t.id, target);
                        setLayerDropId(null);
                        edgeMove.current = null;
                        setSnapTime(null);
                        commitTrimGesture(before);
                      };
                      edgeMove.current = move;
                      window.addEventListener("pointermove", move);
                      window.addEventListener("pointerup", stop, {
                        once: true,
                      });
                      window.addEventListener("pointercancel", stop, {
                        once: true,
                      });
                    }}
                  >
                    <span
                      className="tl-text-edge start"
                      data-text-edge="start"
                      title="Kéo để đổi điểm bắt đầu chữ"
                      onClick={(e) => e.stopPropagation()}
                    />
                    <span className="tl-text-name">
                      {t.groupId ? (itemLocked(p, t) ? "🔒 " : "⛓ ") : ""}
                      {t.text || "Chữ"}
                    </span>
                    <span
                      className="tl-text-edge end"
                      data-text-edge="end"
                      title="Kéo để đổi điểm kết thúc chữ"
                      onClick={(e) => e.stopPropagation()}
                    />
                  </button>
                ))}
              </div>
            )}
            <DndContext
              sensors={sensors}
              onDragStart={(e) => {
                setActiveDrag(String(e.active.id));
                dragging.current = true;
              }}
              onDragMove={(e) => setClipDrop(resolveClipDrop(e))}
              onDragEnd={(e) => {
                const c = p.clips.find((c) => c.id === String(e.active.id));
                const drop = resolveClipDrop(e);
                if (c && drop) s.moveClipTo(c.id, drop.time, drop.track);
                setActiveDrag(null);
                setClipDrop(null);
                setSnapTime(null);
                setTimeout(() => (dragging.current = false), 0);
              }}
              onDragCancel={() => {
                setClipDrop(null);
                setSnapTime(null);
                setActiveDrag(null);
                dragging.current = false;
              }}
            >
              {visibleTracks.map((track) => {
                const clips = p.clips.filter((c) => c.trackId === track);
                return (
                  <div
                    key={track}
                    data-track-id={track}
                    className={`tl-track ${sourceDrop?.track === track ? "source-drop" : ""} ${p.lockedTracks?.includes(track) ? "locked" : ""} ${p.mutedTracks?.includes(track) ? "muted" : ""}`}
                    onPointerDown={(e) => {
                      if (e.target === e.currentTarget) {
                        if (tool === "select") boxSelect(e);
                        else {
                          s.select(null);
                          scrub(e);
                        }
                      }
                    }}
                    onDragOver={(e) => e.preventDefault()}
                    onDrop={(e) => {
                      e.preventDefault();
                      const id = e.dataTransfer.getData("asset");
                      if (id) s.addClip(id, track);
                    }}
                  >
                    <SortableContext
                      items={clips.map((c) => c.id)}
                      strategy={() => null}
                    >
                      {clips.map((c, i) =>
                        c.id === activeDrag ||
                        s.selectedIds.includes(c.id) ||
                        inTimelineViewport(
                          c.timelineStart,
                          clipTimelineDuration(c, p.fps),
                          scale,
                          viewport,
                        ) ? (
                          <Block
                            key={c.id}
                            clip={c}
                            scale={scale}
                            viewport={viewport}
                            showWave={wave}
                            showSilence={silence}
                            db={db}
                            minSilence={minSilence}
                            padding={padding}
                            magnetic={p.magnetic !== false}
                            onInspect={onInspect}
                            onSeek={seekX}
                            onMenu={context}
                            snap={snap}
                            dragging={dragging}
                            last={i === clips.length - 1}
                          />
                        ) : null,
                      )}
                    </SortableContext>
                    {!clips.length && (
                      <span className="tl-drop-hint">
                        {p.lockedTracks?.includes(track)
                          ? "Track đã khóa"
                          : isVisual(track)
                            ? "Thả video hoặc ảnh vào đây"
                            : track === "A1"
                              ? "Thả lời đọc vào đây"
                              : "Thả nhạc vào đây"}
                      </span>
                    )}
                  </div>
                );
              })}
            </DndContext>
            {clipDrop && (
              <div
                className="tl-source-insert"
                style={{ left: clipDrop.time * scale }}
              >
                <span>
                  {clipDrop.track} · {tc(clipDrop.time)} ·{" "}
                  {p.magnetic === false ? "Đặt clip" : "Chèn clip"}
                </span>
              </div>
            )}
            {sourceDrop && (
              <div
                className="tl-source-insert"
                style={{ left: sourceDrop.time * scale }}
              >
                <span>
                  Thả vào {sourceDrop.track} ·{" "}
                  {p.magnetic === false || sourceDrop.track !== "V1"
                    ? "đặt tại đây"
                    : "chèn giữa các đoạn"}
                </span>
              </div>
            )}
            <div
              className="tl-playhead"
              ref={cursorRef}
              style={{
                left:
                  (scrubbing.current ? scrubTarget.current : getTime()) * scale,
              }}
              onPointerDown={scrub}
              onContextMenu={(e) => {
                if (selected) context(e, selected);
              }}
            >
              <i />
              <span>{tc(getTime())}</span>
            </div>
            {snapTime !== null && (
              <div
                className="tl-snap-line"
                style={{ left: snapTime * scale }}
              />
            )}
          </div>
        </div>
      </div>
      <div className="tl-footer">
        <span>
          {selectedCount
            ? `${selectedCount} mục chọn · ${tc(Math.max(...selectionRanges.map((r) => r.end), 0) - (selectionRanges.length ? Math.min(...selectionRanges.map((r) => r.start)) : 0))} · F phóng vừa · Ctrl G nhóm`
            : "Kéo vùng trống để chọn nhiều · Kéo thước để tua"}
        </span>
        <span>
          {silence && (
            <>
              <i />
              Vùng âm lượng thấp
            </>
          )}
          <b>{tc(duration)}</b>
        </span>
      </div>
      {marquee &&
        createPortal(
          <div
            className="tl-marquee"
            style={{
              left: marquee.x,
              top: marquee.y,
              width: marquee.w,
              height: marquee.h,
            }}
          />,
          document.body,
        )}
      {menu &&
        createPortal(
          <div
            ref={menuRef}
            className="tl-context"
            role="menu"
            style={{ left: menu.x, top: menu.y }}
          >
            {selectedCount > 1 && (
              <button
                role="menuitem"
                onClick={() => {
                  s.groupSelection();
                  setMenu(null);
                }}
              >
                Nhóm layer <kbd>Ctrl G</kbd>
              </button>
            )}
            {[...p.clips, ...(p.texts ?? [])].some(
              (v) => v.groupId && s.selectedIds.includes(v.id),
            ) && (
              <>
                <button
                  role="menuitem"
                  onClick={() => {
                    s.ungroupSelection();
                    setMenu(null);
                  }}
                >
                  Tách nhóm <kbd>Ctrl Shift G</kbd>
                </button>
                <button
                  role="menuitem"
                  onClick={() => {
                    s.toggleGroupLock();
                    setMenu(null);
                  }}
                >
                  Khóa / mở khóa nhóm
                </button>
              </>
            )}
            {(menu.textId
              ? [
                  ["Chỉnh chữ…", "", () => onTextSelect?.(menu.textId!, true)],
                  [
                    "Nhân bản chữ",
                    "Ctrl D",
                    () => {
                      const id = s.duplicateText(menu.textId!);
                      if (id) onTextSelect?.(id);
                    },
                  ],
                  [
                    "Cắt chữ tại con trỏ",
                    "S",
                    () => {
                      const id = s.splitText(menu.textId!, getTime());
                      if (id) onTextSelect?.(id);
                    },
                  ],
                  [
                    "Đưa lên trước",
                    "",
                    () => {
                      const texts = p.texts ?? [],
                        i = texts.findIndex((t) => t.id === menu.textId);
                      if (texts[i + 1])
                        s.reorderText(menu.textId!, texts[i + 1].id);
                    },
                  ],
                  [
                    "Đưa ra sau",
                    "",
                    () => {
                      const texts = p.texts ?? [],
                        i = texts.findIndex((t) => t.id === menu.textId);
                      if (texts[i - 1])
                        s.reorderText(menu.textId!, texts[i - 1].id);
                    },
                  ],
                  [
                    "Xóa chữ",
                    "Del",
                    () => {
                      s.deleteText(menu.textId!);
                      onTextSelect?.(null);
                    },
                  ],
                ]
              : [
                  ["Cắt tại con trỏ", "S", () => s.split(getTime())],
                  [
                    "Đóng băng khung hình (3s)",
                    "Shift F",
                    () => s.freeze(getTime()),
                  ],
                  [
                    "Cắt đầu tới con trỏ",
                    "Q",
                    () => s.trimTo(getTime(), "start"),
                  ],
                  [
                    "Cắt cuối từ con trỏ",
                    "W",
                    () => s.trimTo(getTime(), "end"),
                  ],
                  ["Tốc độ 0.5×", "", () => s.setSelectedSpeed(0.5)],
                  ["Tốc độ 1×", "", () => s.setSelectedSpeed(1)],
                  ["Tốc độ 2×", "", () => s.setSelectedSpeed(2)],
                  ["Nhân bản", "Ctrl D", s.duplicate],
                  ["Sao chép", "Ctrl C", s.copy],
                  ["Dán", "Ctrl V", s.paste],
                  [
                    selected?.muted ? "Bật tiếng" : "Tắt tiếng",
                    "M",
                    s.toggleMute,
                  ],
                  ["Cắt khoảng lặng…", "", () => setScan(true)],
                  ["Thuộc tính đoạn…", "", onInspect],
                  ["Xóa", "Del", s.remove],
                ]
            ).map(([label, key, action]) => (
              <button
                role="menuitem"
                key={label as string}
                disabled={
                  !menu.textId &&
                  locked &&
                  label !== "Sao chép" &&
                  label !== "Thuộc tính đoạn…"
                }
                onClick={() => {
                  (action as () => void)();
                  setMenu(null);
                }}
              >
                {label as string}
                <kbd>{key as string}</kbd>
              </button>
            ))}
          </div>,
          document.body,
        )}
      <Dialog.Root modal={false} open={toolsOpen} onOpenChange={setToolsOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content
            onInteractOutside={(e) => e.preventDefault()}
            className="modal tl-tools-dialog"
          >
            <div className="section-heading">
              <FloatingControls />
              <Dialog.Title>Công cụ timeline</Dialog.Title>
              <button
                aria-label="Đóng công cụ"
                onClick={() => setToolsOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <Dialog.Description>
              Chỉnh sửa đoạn chọn và tùy chọn hiển thị. Các phím tắt vẫn hoạt
              động.
            </Dialog.Description>
            <div className="tl-tool-grid">
              {(selectedCount > 1 ||
                [...p.clips, ...(p.texts ?? [])].some(
                  (v) => v.groupId && s.selectedIds.includes(v.id),
                )) && (
                <select
                  aria-label="Thao tác nhóm layer"
                  value=""
                  onChange={(e) => {
                    if (e.target.value === "group") s.groupSelection();
                    if (e.target.value === "ungroup") s.ungroupSelection();
                    if (e.target.value === "lock") s.toggleGroupLock();
                  }}
                >
                  <option value="" disabled>
                    Nhóm layer
                  </option>
                  <option value="group" disabled={selectedCount < 2}>
                    Nhóm · Ctrl G
                  </option>
                  <option value="ungroup">Tách nhóm · Ctrl Shift G</option>
                  <option value="lock">
                    {[...p.clips, ...(p.texts ?? [])].some(
                      (v) =>
                        v.groupId &&
                        s.selectedIds.includes(v.id) &&
                        p.lockedGroups?.includes(v.groupId),
                    )
                      ? "Mở khóa nhóm"
                      : "Khóa nhóm"}
                  </option>
                </select>
              )}
              {p.clips.some((c) => s.selectedIds.includes(c.id)) && (
                <label className="tl-batch-speed">
                  {selectedCount} mục ·{" "}
                  <select
                    aria-label="Tốc độ các đoạn đã chọn"
                    value=""
                    onChange={(e) => s.setSelectedSpeed(Number(e.target.value))}
                  >
                    <option value="" disabled>
                      Tốc độ
                    </option>
                    {[0.5, 0.75, 1, 1.25, 1.5, 2].map((v) => (
                      <option key={v} value={v}>
                        {v}×
                      </option>
                    ))}
                  </select>
                </label>
              )}{" "}
              <button
                title="Nhân bản · Ctrl D"
                disabled={!selected || locked}
                onClick={s.duplicate}
              >
                <Copy size={14} />
              </button>
              <button
                title="Cắt bỏ đầu tới con trỏ · Q"
                disabled={!selected || locked}
                onClick={() => s.trimTo(getTime(), "start")}
              >
                <SkipBack size={14} />
              </button>
              <button
                title="Cắt bỏ cuối từ con trỏ · W"
                disabled={!selected || locked}
                onClick={() => s.trimTo(getTime(), "end")}
              >
                <SkipForward size={14} />
              </button>
              <button
                title="Tắt tiếng đoạn chọn · M"
                disabled={!selected || locked}
                onClick={s.toggleMute}
              >
                {selected?.muted ? (
                  <VolumeX size={14} />
                ) : (
                  <Volume2 size={14} />
                )}
              </button>
              <i />
              <button
                title="Bắt dính · N · giữ Shift để bỏ qua"
                aria-label="Bật/tắt bắt dính"
                aria-pressed={snapping}
                className={snapping ? "active" : ""}
                onClick={() => setSnapping((v) => !v)}
              >
                <Magnet size={14} />
              </button>
              <button
                title="Sóng âm"
                aria-label="Hiện/ẩn sóng âm"
                aria-pressed={wave}
                className={wave ? "active" : ""}
                onClick={() => setWave((v) => !v)}
              >
                <AudioLines size={14} />
              </button>
              <button
                title="Hiện track âm thanh trống"
                aria-label="Hiện track âm thanh trống"
                aria-pressed={emptyTracks}
                className={emptyTracks ? "active" : ""}
                onClick={() => setEmptyTracks((v) => !v)}
              >
                <Layers size={14} />
              </button>
              <button
                title="Đánh dấu vùng âm lượng thấp"
                aria-label="Hiện/ẩn vùng im lặng"
                aria-pressed={silence}
                className={silence ? "silence-active" : ""}
                onClick={() => setSilence((v) => !v)}
              >
                <ScanLine size={14} />
              </button>
              <button
                className="tl-scan-button"
                title="Xem lại và cắt khoảng lặng của đoạn đang chọn"
                disabled={!selected}
                onClick={() => setScan(true)}
              >
                Cắt khoảng lặng
              </button>
              {selected && (
                <button title="Thuộc tính đoạn" onClick={onInspect}>
                  <SlidersHorizontal size={14} />
                </button>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root modal={false} open={scan} onOpenChange={setScan}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content
            onInteractOutside={(e) => e.preventDefault()}
            className="modal tl-silence-dialog"
          >
            <div className="section-heading">
              <FloatingControls />
              <Dialog.Title>Xem lại khoảng lặng</Dialog.Title>
              <button
                aria-label="Đóng khoảng lặng"
                onClick={() => setScan(false)}
              >
                <X size={16} />
              </button>
            </div>
            <Dialog.Description>
              Âm lượng thấp là gợi ý, không chắc là phần cần bỏ. Xem lại vùng
              đánh dấu trước khi cắt.
            </Dialog.Description>
            <div className="tl-scan-settings">
              <label>
                Ngưỡng im lặng <b>{db} dB</b>
                <input
                  aria-label="Ngưỡng im lặng"
                  type="range"
                  min="-60"
                  max="-15"
                  value={db}
                  onChange={(e) => setDb(Number(e.target.value))}
                />
              </label>
              <label>
                Khoảng lặng tối thiểu
                <input
                  aria-label="Khoảng lặng tối thiểu"
                  type="number"
                  min=".1"
                  max="5"
                  step=".05"
                  value={minSilence}
                  onChange={(e) =>
                    setMinSilence(Math.max(0.1, Number(e.target.value)))
                  }
                />
                <small>giây</small>
              </label>
              <label>
                Giữ đệm lời nói
                <input
                  aria-label="Đệm lời nói"
                  type="number"
                  min="0"
                  max=".3"
                  step=".01"
                  value={padding}
                  onChange={(e) =>
                    setPadding(
                      Math.max(0, Math.min(0.3, Number(e.target.value))),
                    )
                  }
                />
                <small>giây mỗi bên</small>
              </label>
            </div>
            <div className="tl-pause-list">
              {sound.loading ? (
                <p>Đang đọc âm thanh gốc…</p>
              ) : sound.error ? (
                <p>{sound.error}</p>
              ) : !sound.data?.hasAudio ? (
                <p>Đoạn này không có âm thanh.</p>
              ) : !cuts.length ? (
                <p>Không tìm thấy khoảng lặng theo thiết lập này.</p>
              ) : (
                cuts.map((r, i) => (
                  <button
                    key={i}
                    onClick={() =>
                      selected &&
                      onSeek(
                        selected.timelineStart +
                          (r.start - selected.sourceStart) / selected.speed,
                      )
                    }
                  >
                    <span>
                      {i + 1}. {tc(r.start)} → {tc(r.end)}
                    </span>
                    <b>
                      {((r.end - r.start) / (selected?.speed ?? 1)).toFixed(2)}{" "}
                      s
                    </b>
                  </button>
                ))
              )}
            </div>
            <p className="tl-scan-note">
              Chỉ cắt đoạn đang chọn; các track khác giữ thời gian riêng. Ctrl+Z
              khôi phục toàn bộ lần cắt.
            </p>
            <div className="modal-footer">
              <span>
                {cuts.length} vùng ·{" "}
                {cuts
                  .reduce(
                    (n, r) => n + (r.end - r.start) / (selected?.speed ?? 1),
                    0,
                  )
                  .toFixed(2)}{" "}
                giây ngắn hơn
              </span>
              <button
                className="primary"
                disabled={
                  !selected ||
                  locked ||
                  !cuts.length ||
                  !keepRanges(selected.sourceStart, selected.sourceEnd, cuts)
                    .length
                }
                onClick={() => {
                  if (selected) s.removeSilences(selected.id, cuts);
                  setScan(false);
                }}
              >
                Áp dụng cắt
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root modal={false} open={help} onOpenChange={setHelp}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content
            onInteractOutside={(e) => e.preventDefault()}
            className="modal tl-help"
          >
            <div className="section-heading">
              <FloatingControls />
              <Dialog.Title>Phím tắt timeline</Dialog.Title>
              <button aria-label="Đóng phím tắt" onClick={() => setHelp(false)}>
                <X size={16} />
              </button>
            </div>
            <Dialog.Description>
              Phím tắt không kích hoạt khi đang nhập vào ô văn bản.
            </Dialog.Description>
            <dl>
              {[
                ["Space", "Phát / dừng"],
                ["S / Ctrl B", "Cắt tại con trỏ"],
                ["Shift F", "Đóng băng khung hình (3s)"],
                ["Q / W", "Cắt đầu / cuối tới con trỏ"],
                ["Delete", "Xóa mục (nam châm tự khép)"],
                ["Ctrl G / Ctrl Shift G", "Nhóm / tách nhóm layer"],
                ["Ctrl D", "Nhân bản đoạn chọn"],
                ["Ctrl C / V", "Sao chép / dán đoạn"],
                ["Ctrl A", "Chọn mọi đoạn chưa khóa"],
                ["Ctrl Z / Y", "Hoàn tác / làm lại"],
                ["← / →", "Di chuyển một frame"],
                ["Shift ← / →", "Di chuyển mười frame"],
                ["Home / End", "Về đầu / cuối"],
                ["M", "Tắt tiếng đoạn chọn"],
                ["N", "Bật/tắt bắt dính"],
                ["Ctrl wheel / + −", "Phóng theo vị trí chuột"],
                ["Ctrl 0", "Vừa timeline"],
                ["F", "Phóng vừa mục đang chọn"],
                [".", "Đưa con trỏ vào giữa màn hình"],
                ["↑ / ↓", "Điểm cắt trước / sau"],
                ["Alt + wheel", "Cuộn lên xuống giữa các layer"],
                ["Shift while dragging", "Tạm bỏ bắt dính"],
                ["Shift Z", "Chế độ tập trung"],
              ].map(([key, label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>
                    <kbd>{key}</kbd>
                  </dd>
                </div>
              ))}
            </dl>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  );
}

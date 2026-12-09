"use client";
import { useShallow } from "zustand/react/shallow";
import { isVisual, clipTimelineDuration } from "@/types/timeline";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Player, PlayerRef } from "@remotion/player";
import * as Dialog from "@radix-ui/react-dialog";
import { useHotkeys } from "react-hotkeys-hook";
import {
  Plus,
  Film,
  Music2,
  FolderOpen,
  ArrowUpRight,
  Play,
  Pause,
  Scissors,
  Undo2,
  Redo2,
  Trash2,
  Download,
  Layers,
  SlidersHorizontal,
  Volume2,
  X,
  PanelLeftClose,
  PanelLeftOpen,
  Maximize2,
  Minimize2,
  Expand,
  Type,
  Settings2,
  Tag,
  Lock,
} from "lucide-react";
import { useTimelineStore as useStore, commitTrimGesture, itemLocked } from "@/lib/store";
import FrameView from "./frame-view";
import AssetPreview from "./asset-preview";
import { usePreviewProxies } from "./use-preview-proxies";
import { createFrameClock } from "@/lib/frame-clock";
import { Composition } from "./composition";
import Timeline from "./timeline";
import TextPanel from "./text-panel";
import RecoveryPanel from "./recovery-panel";
import PerformancePanel from "./performance-panel";
import FloatingControls from "./floating-controls";
import ClipFxPanel, { applyFxToAllVisuals } from "./clip-fx-panel";
import {
  DEFAULT_TRANSITION_DURATION,
  IMAGE_DURATION_PRESETS,
  TRANSITION_DURATION_PRESETS,
  TRANSITION_OPTIONS,
  applyDurationToClips,
  applyTransitionToAllV1,
} from "@/lib/transitions";
import {
  computeClipScaleResize,
  computePreviewSnap,
  hitTestVisualClip,
  isClipVisibleAtFrame,
} from "@/lib/preview-transform";
import {
  PreviewChrome,
  PreviewOptions,
  MockupMode,
  GuideMode,
} from "./preview-tools";
import { wrapText, textFont } from "@/lib/text";
import "./preview.css";
import { viError } from "@/lib/vi";
import {
  ProjectState,
  TimelineClip,
  FunnelTag,
  TrackId,
  TAG_COLOR_PALETTE,
  dimensions,
  projectDuration,
  clipDuration,
  resolveProjectTags,
  getTagColor,
  normalizeTagId,
} from "@/types/timeline";
const tc = (s: number) =>
  `${String(Math.floor(s / 60)).padStart(2, "0")}:${(s % 60).toFixed(2).padStart(5, "0")}`;
async function api(url: string, init?: RequestInit) {
  const r = await fetch(url, init);
  let data: any = {};
  try {
    data = await r.json();
  } catch {
    if (!r.ok) throw new Error(viError("Yêu cầu máy chủ thất bại (" + r.status + ")"));
  }
  if (!r.ok) throw new Error(viError(data?.error ?? "Yêu cầu thất bại"));
  return data;
}
export default function Studio({ projectId }: { projectId: string }) {
  const router = useRouter();
  const s = useStore(
      useShallow(({ clipboard: _clipboard, ...state }) => state),
    ),
    p = s.project;
  const [sourceDrag, setSourceDrag] = useState<{
    name: string;
    x: number;
    y: number;
  } | null>(null);
  const sourceGhost = useRef<HTMLDivElement>(null);
  function dragSource(e: React.PointerEvent, assetId: string) {
    if (
      e.button !== 0 ||
      (e.target as HTMLElement).closest("button,input,select")
    )
      return;
    e.preventDefault();
    const asset = useStore
      .getState()
      .project.assets.find((a) => a.id === assetId);
    if (!asset) return;
    const x = e.clientX,
      y = e.clientY;
    let moved = false,
      marked: Element | null = null;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.hypot(ev.clientX - x, ev.clientY - y) < 6) return;
      if (!moved) {
        moved = true;
        setSourceDrag({ name: asset.name, x: ev.clientX, y: ev.clientY });
        document.body.dataset.vibeSourceDrag = "true";
      }
      if (sourceGhost.current) {
        sourceGhost.current.style.left = ev.clientX + 14 + "px";
        sourceGhost.current.style.top = ev.clientY + 14 + "px";
      }
      const hit = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest("[data-track-id],.preview,.tl-inner");
      if (marked !== hit) {
        marked?.classList.remove("source-pointer-drop");
        marked = hit ?? null;
        marked?.classList.add("source-pointer-drop");
      }
    };
    const stop = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key);
      marked?.classList.remove("source-pointer-drop");
      delete document.body.dataset.vibeSourceDrag;
      setSourceDrag(null);
      if (!moved) return;
      const hit = document
        .elementFromPoint(ev.clientX, ev.clientY)
        ?.closest<HTMLElement>("[data-track-id],.preview,.tl-inner");
      if (!hit) return;
      const track = (hit.dataset.trackId ??
        (asset.type !== "audio"
          ? "V1"
          : asset.tag === "BGM"
            ? "A2"
            : "A1")) as TrackId;
      if (useStore.getState().project.lockedTracks?.includes(track)) {
        setError(
          "Track " + track + " đang khóa. Mở khóa trước khi thả source.",
        );
        return;
      }
      if (isVisual(track) && asset.type === "audio") {
        setError("Nguồn âm thanh cần thả vào A1 hoặc A2.");
        return;
      }
      if (!isVisual(track) && asset.type !== "audio" && !asset.audioChannels) {
        setError("Video này không có âm thanh để đưa vào " + track + ".");
        return;
      }
      let before: string | undefined;
      if (!hit.classList.contains("preview")) {
        const row = hit.dataset.trackId
          ? hit
          : hit.querySelector<HTMLElement>('[data-track-id="' + track + '"]');
        const blocks = Array.from(
          row?.querySelectorAll<HTMLElement>("[data-clip-id]") ?? [],
        );
        before = blocks.find(
          (el) =>
            ev.clientX <
            el.getBoundingClientRect().left +
              el.getBoundingClientRect().width / 2,
        )?.dataset.clipId;
      }
      const inner = document.querySelector<HTMLElement>(".tl-inner"),
        scroll = document.querySelector<HTMLElement>(".tl-scroll");
      const row = hit.dataset.trackId
        ? hit
        : hit.querySelector<HTMLElement>('[data-track-id="' + track + '"]');
      const first = row?.querySelector<HTMLElement>("[data-clip-id]");
      const current = useStore.getState().project;
      const firstClip = current.clips.find(
        (c) => c.id === first?.dataset.clipId,
      );
      const pixelsPerSecond =
        first && firstClip
          ? first.getBoundingClientRect().width /
            clipTimelineDuration(firstClip, current.fps)
          : Number(inner?.dataset.scale ?? 70);
      const at = hit.classList.contains("preview")
        ? undefined
        : Math.max(
            0,
            (ev.clientX - (inner?.getBoundingClientRect().left ?? ev.clientX)) /
              pixelsPerSecond,
          );
      useStore.getState().addClip(assetId, track, before, at);
      setTextId(null);
      document
        .querySelector<HTMLElement>(".tl-scroll")
        ?.focus({ preventScroll: true });
    };
    const cancel = () => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", cancel);
      marked?.classList.remove("source-pointer-drop");
      delete document.body.dataset.vibeSourceDrag;
      setSourceDrag(null);
    };
    const key = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") cancel();
    };
    window.addEventListener("keydown", key);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", cancel, { once: true });
  }
  const [mediaToolsOpen, setMediaToolsOpen] = useState(false);
  const [mediaToolsReady, setMediaToolsReady] = useState(false);
  useEffect(() => {
    try {
      setMediaToolsOpen(localStorage.getItem("vibe-media-tools") === "true");
    } catch {}
    setMediaToolsReady(true);
  }, []);
  useEffect(() => {
    if (mediaToolsReady)
      try {
        localStorage.setItem("vibe-media-tools", String(mediaToolsOpen));
      } catch {}
  }, [mediaToolsOpen, mediaToolsReady]);
  const [removeAssetId, setRemoveAssetId] = useState<string | null>(null);
  const [previewAssetId, setPreviewAssetId] = useState<string | null>(null);
  const [spaces, setSpaces] = useState<
    { id: string; title: string; parentId?: string | null }[]
  >([]);
  const [spaceBusy, setSpaceBusy] = useState(false);
  const [copyOpen, setCopyOpen] = useState(false),
    [spaceName, setSpaceName] = useState("");
  const [exportFps, setExportFps] = useState<30 | 60>(30),
    [exportName, setExportName] = useState("");
  useEffect(() => {
    let active = true;
    api("/api/projects")
      .then((rows) => {
        if (active) {
          const root = p.parentId ?? p.id;
          setSpaces(
            rows.filter(
              (v: { id: string; parentId?: string | null }) =>
                v.id === root || v.parentId === root,
            ),
          );
        }
      })
      .catch((e) => setError(e.message));
    return () => {
      active = false;
    };
  }, [p.id, p.parentId]);
  async function saveCurrent() {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    await saveChain.current;
    await api("/api/projects", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(latest.current),
    });
  }
  async function openSpace(id: string) {
    if (id === p.id || spaceBusy || uploading.current) return;
    setSpaceBusy(true);
    player.current?.pause();
    try {
      await saveCurrent();
      router.push("/editor/" + id);
    } catch (e) {
      setError(String(e));
    } finally {
      setSpaceBusy(false);
    }
  }
  async function copySpace() {
    if (!spaceName.trim() || spaceBusy || uploading.current) return;
    setSpaceBusy(true);
    player.current?.pause();
    try {
      await saveCurrent();
      const next = await api("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: spaceName.trim(),
          sourceId: p.id,
          parentId: p.parentId ?? p.id,
        }),
      });
      setCopyOpen(false);
      router.push("/editor/" + next.id);
    } catch (e) {
      setError(String(e));
    } finally {
      setSpaceBusy(false);
    }
  }
  const [fileHover, setFileHover] = useState(false),
    [uploadStatus, setUploadStatus] = useState<{
      name: string;
      index: number;
      total: number;
      percent: number;
    } | null>(null);
  const fileDepth = useRef(0),
    uploadRequest = useRef<XMLHttpRequest | null>(null),
    uploading = useRef(false);
  useEffect(
    () => () => {
      uploadRequest.current?.abort();
    },
    [projectId],
  );
  async function importDroppedFiles(files: File[]) {
    if (uploading.current || busy || !ready) return;
    if (files.length > 100) {
      setError("Mỗi lần nhập tối đa 100 file.");
      return;
    }
    uploading.current = true;
    setBusy(true);
    setError("");
    setSidebarOpen(true);
    setFilter("ALL");
    setQuery("");
    const target = p.id,
      failures: string[] = [];
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      setUploadStatus({
        name: file.name,
        index: i + 1,
        total: files.length,
        percent: 0,
      });
      try {
        const asset = await new Promise<ProjectState["assets"][number]>(
          (resolve, reject) => {
            const xhr = new XMLHttpRequest();
            uploadRequest.current = xhr;
            xhr.open(
              "POST",
              "/api/media/upload?name=" + encodeURIComponent(file.name),
            );
            xhr.setRequestHeader("Content-Type", "application/octet-stream");
            xhr.upload.onprogress = (e) => {
              if (e.lengthComputable)
                setUploadStatus({
                  name: file.name,
                  index: i + 1,
                  total: files.length,
                  percent: Math.round((e.loaded / e.total) * 100),
                });
            };
            xhr.onload = () => {
              try {
                const data = JSON.parse(xhr.responseText);
                if (xhr.status < 200 || xhr.status >= 300)
                  throw Error(data.error ?? "Không nhập được file.");
                resolve(data.asset);
              } catch (e) {
                reject(e);
              }
            };
            xhr.onerror = () => reject(Error("Mất kết nối khi nhập file."));
            xhr.onabort = () => reject(Error("Đã hủy nhập file."));
            xhr.send(file);
          },
        );
        if (useStore.getState().project.id !== target) break;
        useStore.getState().addAssets([asset]);
      } catch (e) {
        failures.push(file.name + ": " + String(e));
        if (useStore.getState().project.id !== target) break;
      }
    }
    uploadRequest.current = null;
    uploading.current = false;
    setBusy(false);
    setUploadStatus(null);
    if (failures.length) setError(failures.join("\n"));
  }
  const [ready, setReady] = useState(false),
    [staleBuild, setStaleBuild] = useState(false),
    [sync, setSync] = useState("ĐANG TẢI"),
    [filter, setFilter] = useState("ALL"),
    [managingTags, setManagingTags] = useState(false),
    [newTagName, setNewTagName] = useState(""),
    [newTagColor, setNewTagColor] = useState(TAG_COLOR_PALETTE[7]),
    [tagError, setTagError] = useState(""),
    [query, setQuery] = useState(""),
    [importing, setImporting] = useState(false),
    [paths, setPaths] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setErrorRaw] = useState(""),
    clock = useMemo(createFrameClock, []),
    [playing, setPlaying] = useState(false),
    [hooks, setHooks] = useState<string[]>([]),
    [progress, setProgress] = useState<number | null>(null),
    [renderQueued, setRenderQueued] = useState(false),
    [exports, setExports] = useState<{ file: string; url: string }[]>([]),
    [encoder, setEncoder] = useState("auto");
  const [layout, setLayout] = useState<"right" | "center">("right");
  const projectTags = useMemo(
    () => resolveProjectTags(p),
    [p.tags, p.assets],
  );
  const tagColor = (tagId: string) => getTagColor(tagId, projectTags);
  const handleAddTag = () => {
    const id = normalizeTagId(newTagName);
    if (!id) {
      setTagError("Vui lòng nhập tên tag.");
      return;
    }
    if (projectTags.some((t) => t.id === id)) {
      setTagError(`Tag "${id}" đã tồn tại.`);
      return;
    }
    const created = s.addTag(newTagName, newTagColor);
    if (!created) {
      setTagError("Không thể thêm tag (tối đa 50 tag).");
      return;
    }
    setNewTagName("");
    setTagError("");
  };
  const [mockup, setMockup] = useState<MockupMode>("phone"),
    [guides, setGuides] = useState<GuideMode>("none"),
    [previewMode, setPreviewMode] = useState<"smooth" | "precise" | "economy">(
      "smooth",
    ),
    [textOpen, setTextOpen] = useState(false),
    [textId, setTextId] = useState<string | null>(null);
  const errorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const setError = (msg: string) => {
    setErrorRaw(msg);
    if (errorTimer.current) clearTimeout(errorTimer.current);
    if (msg) {
      errorTimer.current = setTimeout(() => setErrorRaw(""), 4500);
    }
  };
  useEffect(() => {
    try {
      const settings = JSON.parse(localStorage.getItem("vibe-preview") ?? "{}");
      if (["none", "phone", "instagram", "facebook"].includes(settings.mockup))
        setMockup(settings.mockup);
      if (["none", "safe", "thirds", "center"].includes(settings.guides))
        setGuides(settings.guides);
      if (["smooth", "precise", "economy"].includes(settings.quality))
        setPreviewMode(settings.quality);
    } catch {}
  }, []);
  const [sidebarOpen, setSidebarOpen] = useState(true),
    [inspectorOpen, setInspectorOpen] = useState(false),
    [zen, setZen] = useState(false),
    [exportOpen, setExportOpen] = useState(false),
    [uiScale, setUiScale] = useState<"compact" | "comfort" | "large">("comfort"),
    [cardDetails, setCardDetails] = useState(false),
    [previewOptsOpen, setPreviewOptsOpen] = useState(false),
    [pickingKeyColor, setPickingKeyColor] = useState(false);
  const sliderGesture = useRef<ProjectState | null>(null);
  const [timelineHeight, setTimelineHeight] = useState(212),
    [previewWidth, setPreviewWidth] = useState(380),
    [vaultWidth, setVaultWidth] = useState(248),
    [layoutReady, setLayoutReady] = useState(false);
  useEffect(() => {
    if (layoutReady)
      localStorage.setItem(
        "vibe-preview",
        JSON.stringify({ mockup, guides, quality: previewMode }),
      );
  }, [layoutReady, mockup, guides, previewMode]);
  const stage = useRef<HTMLDivElement>(null),
    [stageSize, setStageSize] = useState({ width: 1, height: 1 });
  useEffect(() => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("vibe-workspace") ?? "null",
      );
      if (saved) {
        if (["right", "center"].includes(saved.layout)) setLayout(saved.layout);
        setSidebarOpen(saved.sidebarOpen !== false);
        if (["compact", "comfort", "large"].includes(saved.uiScale))
          setUiScale(saved.uiScale);
        if (typeof saved.cardDetails === "boolean")
          setCardDetails(saved.cardDetails);
        if (["auto", "libx264", "h264_nvenc", "h264_videotoolbox"].includes(saved.encoder))
          setEncoder(saved.encoder);
        if (Number.isFinite(saved.timelineHeight))
          setTimelineHeight(Math.max(148, Math.min(400, saved.timelineHeight)));
        if (Number.isFinite(saved.previewWidth))
          setPreviewWidth(Math.max(260, Math.min(700, saved.previewWidth)));
        if (Number.isFinite(saved.vaultWidth))
          setVaultWidth(Math.max(180, Math.min(400, saved.vaultWidth)));
      }
    } catch {}
    setLayoutReady(true);
  }, []);
  useEffect(() => {
    if (layoutReady)
      localStorage.setItem(
        "vibe-workspace",
        JSON.stringify({
          layout,
          sidebarOpen,
          uiScale,
          cardDetails,
          encoder,
          timelineHeight,
          previewWidth,
          vaultWidth,
        }),
      );
  }, [
    layoutReady,
    layout,
    sidebarOpen,
    uiScale,
    cardDetails,
    encoder,
    timelineHeight,
    previewWidth,
    vaultWidth,
  ]);
  useEffect(() => {
    if (!stage.current) return;
    const observer = new ResizeObserver(([entry]) =>
      setStageSize({
        width: entry.contentRect.width,
        height: entry.contentRect.height,
      }),
    );
    observer.observe(stage.current);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setPickingKeyColor(false);
        setZen(false);
        setInspectorOpen(false);
        setTextOpen(false);
      }
    };
    window.addEventListener("keydown", onEscape);
    const onFullscreen = () => {
      if (!document.fullscreenElement) setZen(false);
    };
    document.addEventListener("fullscreenchange", onFullscreen);
    return () => {
      window.removeEventListener("keydown", onEscape);
      document.removeEventListener("fullscreenchange", onFullscreen);
    };
  }, []);
  function resize(e: React.PointerEvent, kind: "timeline" | "pane") {
    e.preventDefault();
    const startX = e.clientX,
      startY = e.clientY,
      initial =
        kind === "timeline"
          ? timelineHeight
          : layout === "right"
            ? previewWidth
            : vaultWidth;
    document.body.style.cursor =
      kind === "timeline" ? "row-resize" : "col-resize";
    document.body.style.userSelect = "none";
    const move = (ev: PointerEvent) => {
      if (kind === "timeline")
        setTimelineHeight(
          Math.max(
            148,
            Math.min(window.innerHeight - 280, initial + startY - ev.clientY),
          ),
        );
      else if (layout === "right")
        setPreviewWidth(
          Math.max(
            260,
            Math.min(window.innerWidth * 0.65, initial + startX - ev.clientX),
          ),
        );
      else
        setVaultWidth(
          Math.max(180, Math.min(400, initial + ev.clientX - startX)),
        );
    };
    const stop = () => {
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
  }
  async function fullscreen() {
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else await document.documentElement.requestFullscreen();
    } catch {
      setError("Trình duyệt chưa mở được toàn màn hình. Bạn có thể dùng F11.");
    }
  }
  function toggleZen() {
    if (zen) {
      setZen(false);
      if (document.fullscreenElement)
        void document.exitFullscreen().catch(() => {});
    } else {
      setZen(true);
      if (!document.fullscreenElement)
        void document.documentElement.requestFullscreen().catch(() => {});
    }
  }
  useHotkeys("shift+z", toggleZen);

  const player = useRef<PlayerRef>(null),
    abort = useRef<AbortController | null>(null),
    saveChain = useRef(Promise.resolve()),
    saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
    latest = useRef(p);
  latest.current = p;
  const proxies = usePreviewProxies(p);
  const activitySession = useRef(crypto.randomUUID());
  useEffect(() => {
    void fetch("/api/status")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => setStaleBuild(data?.stale === true))
      .catch(() => {});
  }, []);
  useEffect(() => {
    if (!playing) return;
    const notify = (active: boolean) => {
      void fetch("/api/media/activity", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session: activitySession.current,
          playing: active,
        }),
        keepalive: true,
      }).catch(() => {});
    };
    notify(true);
    const timer = setInterval(() => notify(true), 3000);
    return () => {
      clearInterval(timer);
      notify(false);
    };
  }, [playing]);
  const previewInput = useMemo(
    () => ({ project: p, previewMode, proxyUrls: proxies.urls }),
    [p, previewMode, proxies.urls],
  );
  const duration = projectDuration(p),
    selected = p.clips.find((c) => c.id === s.selected),
    asset = p.assets.find((a) => a.id === selected?.assetId),
    [w, h] = dimensions[p.aspectRatio];
  useEffect(() => {
    setPickingKeyColor(false);
  }, [s.selected]);
  function samplePreviewKeyColor(e: React.MouseEvent<HTMLDivElement>) {
    if (!pickingKeyColor || !selected) return;
    e.preventDefault();
    e.stopPropagation();
    const esc = CSS?.escape ? CSS.escape(selected.id) : selected.id;
    const scope = e.currentTarget.querySelector(`[data-clip-fx="${esc}"]`);
    const source = (scope ?? e.currentTarget).querySelector<
      HTMLVideoElement | HTMLImageElement
    >("video, img");
    if (!source) {
      setPickingKeyColor(false);
      setError("Không tìm thấy khung hình video để hút màu tại thời điểm này.");
      return;
    }
    const isVideo = source instanceof HTMLVideoElement;
    const sw = isVideo ? source.videoWidth : source.naturalWidth;
    const sh = isVideo ? source.videoHeight : source.naturalHeight;
    if (!sw || !sh) {
      setPickingKeyColor(false);
      return;
    }
    const rect = source.getBoundingClientRect();
    const cw = Math.max(1, rect.width);
    const ch = Math.max(1, rect.height);
    const rx = e.clientX - rect.left;
    const ry = e.clientY - rect.top;
    const mode = isVideo ? "cover" : "contain";
    const scale = mode === "contain" ? Math.min(cw / sw, ch / sh) : Math.max(cw / sw, ch / sh);
    const dw = sw * scale;
    const dh = sh * scale;
    const dx = (cw - dw) / 2;
    const dy = (ch - dh) / 2;
    const sx = Math.max(0, Math.min(sw - 1, Math.floor(((rx - dx) / dw) * sw)));
    const sy = Math.max(0, Math.min(sh - 1, Math.floor(((ry - dy) / dh) * sh)));
    const probeCanvas = document.createElement("canvas");
    probeCanvas.width = 1;
    probeCanvas.height = 1;
    const ctx = probeCanvas.getContext("2d");
    if (!ctx) return;
    try {
      ctx.drawImage(source, sx, sy, 1, 1, 0, 0, 1, 1);
      const px = ctx.getImageData(0, 0, 1, 1).data;
      const hex =
        "#" +
        [px[0], px[1], px[2]]
          .map((v) => v.toString(16).padStart(2, "0"))
          .join("");
      const prev = selected.chromaKey ?? {
        enabled: true,
        color: hex,
        similarity: 0.22,
        blend: 0.08,
        despill: 0.6,
      };
      s.updateClip(selected.id, {
        chromaKey: { ...prev, enabled: true, color: hex },
      });
    } catch {
      setError("Không thể đọc màu tại điểm vừa chọn.");
    } finally {
      setPickingKeyColor(false);
    }
  }
  const activeText = (p.texts ?? []).find((t) => t.id === s.selected),
    phone = mockup !== "none" && p.aspectRatio === "9:16";
  useEffect(() => {
    const last = Math.max(0, Math.ceil(duration * p.fps) - 1);
    if (clock.get() > last) {
      player.current?.seekTo(last);
      clock.set(last);
    }
  }, [duration, p.fps, clock]);
  const [draggingClipSnap, setDraggingClipSnap] = useState<{
    x: number | null;
    y: number | null;
  } | null>(null);
  function addAssetToTimeline(target: (typeof p.assets)[number]) {
    if (target.type !== "audio") {
      s.addClip(target.id);
      return;
    }
    const trackId: TrackId = target.tag === "BGM" ? "A2" : "A1";
    const playhead = clock.get() / p.fps;
    const overlaps = p.clips
      .filter((c) => c.trackId === trackId)
      .some(
        (c) =>
          playhead >= c.timelineStart &&
          playhead < c.timelineStart + clipTimelineDuration(c, p.fps),
      );
    s.addClip(target.id, undefined, undefined, overlaps ? undefined : playhead);
  }
  function startClipDrag(
    e: React.PointerEvent,
    targetClip: TimelineClip,
    resizing: boolean,
    previewEl: HTMLElement,
  ) {
    if (itemLocked(p, targetClip)) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = previewEl.getBoundingClientRect(),
      startX = e.clientX,
      startY = e.clientY,
      before = useStore.getState().project,
      origX = targetClip.x ?? 50,
      origY = targetClip.y ?? 50,
      origScale = targetClip.scale ?? 1;
    const cx = rect.left + (rect.width * origX) / 100,
      cy = rect.top + (rect.height * origY) / 100,
      startRadius = Math.max(1, Math.hypot(startX - cx, startY - cy));
    let raf = 0,
      dirty = false,
      latest = e;
    useStore.temporal.getState().pause();
    const apply = () => {
      raf = 0;
      const dist = Math.hypot(latest.clientX - startX, latest.clientY - startY);
      if (!dirty && dist < 3) return;
      dirty = true;
      if (resizing) {
        const curRadius = Math.hypot(latest.clientX - cx, latest.clientY - cy);
        s.updateClip(targetClip.id, {
          scale: computeClipScaleResize(origScale, startRadius, curRadius),
        });
        return;
      }
      const next = computePreviewSnap(
        origX + ((latest.clientX - startX) / Math.max(1, rect.width)) * 100,
        origY + ((latest.clientY - startY) / Math.max(1, rect.height)) * 100,
        latest.shiftKey || latest.altKey,
      );
      setDraggingClipSnap({ x: next.snapX, y: next.snapY });
      s.updateClip(targetClip.id, { x: next.x, y: next.y });
    };
    const move = (ev: PointerEvent) => {
      latest = ev as unknown as React.PointerEvent;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        apply();
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      setDraggingClipSnap(null);
      if (dirty) commitTrimGesture(before);
      else useStore.temporal.getState().resume();
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }
  function dragText(e: React.PointerEvent) {
    if (!activeText) return;
    e.stopPropagation();
    e.preventDefault();
    const rect = e.currentTarget.parentElement!.getBoundingClientRect(),
      startX = e.clientX,
      startY = e.clientY,
      before = useStore.getState().project,
      original = activeText;
    const resizing = (e.target as HTMLElement).tagName === "I",
      box = e.currentTarget.getBoundingClientRect(),
      cx = box.left + box.width / 2,
      cy = box.top + box.height / 2,
      radius = Math.max(1, Math.hypot(startX - cx, startY - cy));
    let raf = 0,
      latest = e;
    useStore.temporal.getState().pause();
    const apply = () => {
      raf = 0;
      if (resizing) {
        s.updateText(original.id, {
          fontSize: Math.max(
            12,
            Math.min(
              200,
              Math.round(
                (original.fontSize *
                  Math.hypot(latest.clientX - cx, latest.clientY - cy)) /
                  radius,
              ),
            ),
          ),
        });
        return;
      }
      const next = computePreviewSnap(
        original.x + ((latest.clientX - startX) / Math.max(1, rect.width)) * 100,
        original.y + ((latest.clientY - startY) / Math.max(1, rect.height)) * 100,
        latest.shiftKey || latest.altKey,
      );
      setDraggingClipSnap({ x: next.snapX, y: next.snapY });
      s.updateText(original.id, { x: next.x, y: next.y });
    };
    const move = (ev: PointerEvent) => {
      latest = ev as unknown as React.PointerEvent;
      if (!raf) raf = requestAnimationFrame(apply);
    };
    const stop = () => {
      if (raf) {
        cancelAnimationFrame(raf);
        apply();
      }
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      setDraggingClipSnap(null);
      commitTrimGesture(before);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop, { once: true });
    window.addEventListener("pointercancel", stop, { once: true });
  }
  useEffect(() => {
    let active = true;
    setReady(false);
    setExportName("");
    setTextOpen(false);
    setInspectorOpen(false);
    setHooks([]);
    api("/api/projects?id=" + encodeURIComponent(projectId))
      .then((project) => {
        if (!active) return;
        s.setProject(project);
        setExportFps(project.fps);
        useStore.temporal.getState().clear();
        clock.set(0);
        setReady(true);
      })
      .catch((e) => {
        if (active) setError(e.message);
      });
    return () => {
      active = false;
    };
  }, [projectId]);
  useEffect(() => {
    if (!ready) return;
    setSync("ĐANG LƯU");
    const timer = setTimeout(() => {
      saveChain.current = saveChain.current
        .then(async () => {
          await api("/api/projects", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(p),
          });
          if (latest.current === p) setSync("ĐÃ LƯU");
        })
        .catch((e) => {
          setSync("LỖI");
          setError(e.message);
        });
    }, 300);
    saveTimer.current = timer;
    return () => clearTimeout(timer);
  }, [p, ready]);
  useEffect(() => {
    const pl = player.current;
    if (!pl) return;
    const onFrame = (e: { detail: { frame: number } }) =>
      clock.set(e.detail.frame);
    const onPlay = () => setPlaying(true),
      onPause = () => setPlaying(false);
    pl.addEventListener("frameupdate", onFrame);
    pl.addEventListener("play", onPlay);
    pl.addEventListener("pause", onPause);
    return () => {
      pl.removeEventListener("frameupdate", onFrame);
      pl.removeEventListener("play", onPlay);
      pl.removeEventListener("pause", onPause);
    };
  }, [ready, p.clips.length, p.texts?.length]);
  useHotkeys(
    "space",
    (e) => {
      // Native selects and buttons can keep focus. Space belongs to
      // playback in the workspace, while text inputs and dialogs keep their keys.
      e.preventDefault();
      if (e.repeat) return;
      if (e.target instanceof HTMLSelectElement || e.target instanceof HTMLButtonElement) {
        e.target.blur();
      }
      player.current?.toggle();
    },
    {
      enableOnFormTags: ["SELECT"],
      ignoreEventWhen: (e) =>
        e.target instanceof Element &&
        !!e.target.closest('[role="dialog"], [role="alertdialog"], input, textarea'),
    },
  );
  async function goHome() {
    if (uploading.current) {
      setError("Đợi nhập file hoàn tất trước khi đổi trang.");
      return;
    }
    if (!ready) {
      router.push("/");
      return;
    }
    player.current?.pause();
    try {
      if (saveTimer.current) clearTimeout(saveTimer.current);
      await saveChain.current;
      await api("/api/projects", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(latest.current),
      });
      if (document.fullscreenElement)
        await document.exitFullscreen().catch(() => {});
      router.push("/");
    } catch (e) {
      setSync("LỖI");
      setError("Chưa lưu được trước khi rời trang: " + String(e));
    }
  }
  async function ingest(input = paths) {
    setBusy(true);
    setError("");
    try {
      const results = await api("/api/media/probe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          paths: input
            .split("\n")
            .map((x) => x.trim().replace(/^"|"$/g, ""))
            .filter(Boolean),
        }),
      });
      s.addAssets(
        results.flatMap((r: { asset?: unknown }) => (r.asset ? [r.asset] : [])),
      );
      const failures = results.filter((r: { error?: string }) => r.error);
      if (failures.length)
        setError(
          failures
            .map(
              (r: { path: string; error: string }) => `${r.path}: ${r.error}`,
            )
            .join("\n"),
        );
      else {
        setImporting(false);
        setPaths("");
      }
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function chooseFiles() {
    setBusy(true);
    setError("");
    try {
      const result = await api("/api/media/pick", { method: "POST" });
      if (result.paths.length) await ingest(result.paths.join("\n"));
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  async function render(batch = false) {
    player.current?.pause();
    setExportOpen(false);
    setProgress(0);
    setError("");
    setExports([]);
    abort.current = new AbortController();
    try {
      const response = await fetch("/api/render", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          project: { ...p, fps: exportFps },
          filename: exportName.trim() || p.title,
          batch: batch ? hooks : [],
          encoder,
        }),
        signal: abort.current.signal,
      });
      if (!response.ok) throw new Error((await response.json()).error);
      const reader = response.body!.getReader(),
        decoder = new TextDecoder();
      let pending = "";
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        pending += decoder.decode(value, { stream: true });
        const events = pending.split("\n\n");
        pending = events.pop() ?? "";
        for (const event of events) {
          if (!event.startsWith("data: ")) continue;
          const data = JSON.parse(event.slice(6));
          if (data.error) throw new Error(viError(data.error));
          if (data.progress !== undefined) setProgress(data.progress);
          if (data.queued !== undefined) setRenderQueued(data.queued);
          if (data.file) {
            setExports((x) => [...x, { file: data.file, url: data.url }]);
            const link = document.createElement("a");
            link.href = data.url;
            link.download = data.file;
            document.body.appendChild(link);
            link.click();
            link.remove();
          }
        }
      }
    } catch (e) {
      if ((e as Error).name !== "AbortError") setError(String(e));
    } finally {
      setProgress(null);
      setRenderQueued(false);
    }
  }
  const fit = Math.max(
    0.001,
    Math.min((stageSize.width - 24) / w, (stageSize.height - 24) / h),
  );
  return (
    <main
      onDragEnterCapture={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          fileDepth.current++;
          setFileHover(true);
        }
      }}
      onDragLeaveCapture={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          fileDepth.current = Math.max(0, fileDepth.current - 1);
          if (!fileDepth.current) setFileHover(false);
        }
      }}
      onDragOverCapture={(e) => {
        if (e.dataTransfer.types.includes("Files")) {
          e.preventDefault();
          e.dataTransfer.dropEffect = busy ? "none" : "copy";
        }
      }}
      onDropCapture={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        e.stopPropagation();
        fileDepth.current = 0;
        setFileHover(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) void importDroppedFiles(files);
        else setError("Hãy thả file video hoặc âm thanh, không phải thư mục.");
      }}
      className={
        "studio layout-" +
        layout +
        (sidebarOpen ? "" : " sidebar-collapsed") +
        (inspectorOpen ? " inspector-open" : "") +
        (zen ? " zen" : "")
      }
      data-ui-scale={uiScale}
      style={
        {
          "--timeline-height": timelineHeight + "px",
          "--preview-width": previewWidth + "px",
          "--vault-width": vaultWidth + "px",
          "--ui": uiScale === "large" ? 1.28 : uiScale === "comfort" ? 1.15 : 1,
        } as React.CSSProperties
      }
    >
      {staleBuild && (
        <div className="stale-build-notice" role="status">
          Refresh chỉ tải lại bản đang chạy. Lưu dự án rồi đóng server local và
          mở lại Vibe Studio để cập nhật bản chạy.
        </div>
      )}
      {sourceDrag && (
        <div
          ref={sourceGhost}
          className="source-drag-ghost"
          style={{ left: sourceDrag.x + 14, top: sourceDrag.y + 14 }}
        >
          <Film size={16} />
          <span>{sourceDrag.name}</span>
          <small>Thả vào timeline hoặc preview</small>
        </div>
      )}
      {fileHover && (
        <div className="file-drop-overlay">
          <div>
            <FolderOpen size={38} />
            <strong>
              {busy ? "Đang nhập tư liệu…" : "Thả video hoặc âm thanh vào đây"}
            </strong>
            <span>Nhập nhiều file cùng lúc · Lưu trên máy của bạn</span>
          </div>
        </div>
      )}
      {uploadStatus && (
        <div className="file-upload-status" role="status" aria-live="polite">
          <strong>
            Nhập file {uploadStatus.index}/{uploadStatus.total}
          </strong>
          <span>{uploadStatus.name}</span>
          <progress max={100} value={uploadStatus.percent} />
          <small>
            {uploadStatus.percent === 100
              ? "Đang đọc thông tin và tạo ảnh xem trước…"
              : uploadStatus.percent + "%"}
          </small>
        </div>
      )}
      <header className="topbar">
        <button
          aria-label={sidebarOpen ? "Thu gọn thanh bên" : "Mở thanh bên"}
          aria-expanded={sidebarOpen}
          onClick={() => setSidebarOpen((v) => !v)}
        >
          {sidebarOpen ? (
            <PanelLeftClose size={18} />
          ) : (
            <PanelLeftOpen size={18} />
          )}
        </button>
        <a
          className="brand"
          href="/"
          title="Về trang chủ dự án"
          aria-label="Trang chủ Vibe Studio"
          onClick={(e) => {
            e.preventDefault();
            void goHome();
          }}
        >
          vibe<span>studio</span>
        </a>
        <div
          className="project-identity"
          data-save-state={
            sync === "ĐÃ LƯU" ? "saved" : sync === "LỖI" ? "error" : "pending"
          }
          title={sync}
        >
          <input
            style={{
              width: Math.min(30, Math.max(10, p.title.length + 1)) + "ch",
            }}
            className="project-title header-title"
            aria-label="Tên dự án"
            value={p.title}
            onChange={(e) => s.patchProject({ title: e.target.value })}
          />
          <span role="status" className="sr-only">
            {sync}
          </span>
        </div>
        <div
          className={"header-media-tools " + (mediaToolsOpen ? "expanded" : "")}
        >
          <button
            aria-label="Tìm và nhập tư liệu"
            aria-expanded={mediaToolsOpen}
            title="Thu gọn / mở rộng công cụ tư liệu"
            onClick={() => setMediaToolsOpen((v) => !v)}
          >
            <FolderOpen size={15} />
            <span>
              Tư liệu <small>{p.assets.length}</small>
            </span>
            <span aria-hidden="true">{mediaToolsOpen ? "‹" : "›"}</span>
          </button>
          {mediaToolsOpen && (
            <>
              <input
                aria-label="Tìm tư liệu"
                placeholder="Tìm tư liệu…"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSidebarOpen(true);
                }}
              />
              <button
                aria-label="Nhập tư liệu"
                title="Nhập tư liệu · hoặc kéo thả file vào app"
                onClick={() => setImporting(true)}
              >
                <Plus size={15} />
              </button>
            </>
          )}
        </div>
        <div className="top-spacer" />
        <RecoveryPanel save={saveCurrent} />
        <PerformancePanel project={p} clock={clock} playing={playing} />
        <button
          draggable
          onDragStart={(e) => {
            e.dataTransfer.setData("application/x-vibe-element", "text");
            e.dataTransfer.effectAllowed = "copy";
          }}
          title="Kéo thả vào video hoặc timeline để thêm chữ · bấm để mở bảng chữ"
          aria-label="Chữ trên video"
          className={textOpen ? "tool-active" : ""}
          onClick={() => {
            setTextOpen((v) => !v);
            setInspectorOpen(false);
          }}
        >
          <Type size={16} />
          <span>Chữ</span>
        </button>
        <button
          className="ui-scale-toggle"
          title="Đổi cỡ giao diện cho khoảng cách nhìn (Gọn 100% · Vừa 115% · Lớn 128%)"
          aria-label="Cỡ giao diện"
          onClick={() =>
            setUiScale((v) =>
              v === "compact" ? "comfort" : v === "comfort" ? "large" : "compact",
            )
          }
        >
          <span>
            Aa ·{" "}
            {uiScale === "large"
              ? "Lớn"
              : uiScale === "comfort"
                ? "Vừa"
                : "Gọn"}
          </span>
        </button>
        <button
          className={inspectorOpen ? "tool-active" : ""}
          aria-label="Thuộc tính đoạn"
          aria-pressed={inspectorOpen}
          title="Thuộc tính · nhấp đúp vào đoạn"
          onClick={() => {
            setInspectorOpen((v) => !v);
            setTextOpen(false);
          }}
        >
          <SlidersHorizontal size={16} />
        </button>
        <button
          className={zen ? "tool-active" : ""}
          aria-label={zen ? "Thoát chế độ tập trung" : "Bật chế độ tập trung"}
          aria-pressed={zen}
          title="Tập trung · Shift Z"
          onClick={toggleZen}
        >
          {zen ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
          <span>Tập trung</span>
        </button>
        <button
          aria-label="Toàn màn hình"
          title="Toàn màn hình"
          onClick={fullscreen}
        >
          <Expand size={16} />
        </button>
        <button
          className="primary export"
          disabled={
            !p.clips.some((c) => isVisual(c.trackId)) || progress !== null
          }
          onClick={() => setExportOpen(true)}
        >
          <ArrowUpRight size={15} />
          Xuất
          {hooks.length > 0 && (
            <span className="hook-count">{hooks.length} HOOK</span>
          )}
        </button>
      </header>
      <section className="workarea">
        <aside className="vault">
          <div className="sidebar-rail">
            <button
              aria-label="Mở kho tư liệu"
              onClick={() => setSidebarOpen(true)}
            >
              <FolderOpen size={18} />
            </button>
            <button
              aria-label="Nhập tư liệu"
              onClick={() => setImporting(true)}
            >
              <Plus size={17} />
            </button>
          </div>
          <div className="tags">
            <button
              className={filter === "ALL" ? "active" : ""}
              onClick={() => setFilter("ALL")}
            >
              Tất cả
            </button>
            {projectTags.map((t) => (
              <button
                key={t.id}
                className={"tag-filter-chip" + (filter === t.id ? " active" : "")}
                style={{ "--tag-color": t.color } as React.CSSProperties}
                onClick={() => setFilter(t.id)}
              >
                <i className="tag-dot" style={{ backgroundColor: t.color }} />
                {t.label}
              </button>
            ))}
            <button
              className="vault-tags-manage"
              title="Thêm, xóa hoặc đổi màu thẻ tag"
              onClick={() => {
                setTagError("");
                setManagingTags(true);
              }}
            >
              <Tag size={11} />
              Tag
            </button>
            <button
              className={"vault-details-toggle" + (cardDetails ? " active" : "")}
              aria-pressed={cardDetails}
              title="Hiện hoặc ẩn tag dropdown & thông số kỹ thuật trên thẻ"
              onClick={() => setCardDetails((v) => !v)}
            >
              Chi tiết
            </button>
          </div>
          <div
            className="asset-list"
            onDragOver={(e) => e.preventDefault()}
            onDrop={(e) => {
              e.preventDefault();
              const text = e.dataTransfer.getData("text/plain");
              if (e.dataTransfer.types.includes("application/x-vibe-asset"))
                return;
              if (text && /^(?:[A-Za-z]:\\|\/)/.test(text)) ingest(text);
              else {
                setImporting(true);
                setError(
                  "Trình duyệt ẩn đường dẫn tệp. Hãy chọn tệp hoặc dán đường dẫn đầy đủ để dùng tệp gốc.",
                );
              }
            }}
          >
            {p.assets
              .filter(
                (a) =>
                  (filter === "ALL" || a.tag === filter) &&
                  a.name.toLowerCase().includes(query.toLowerCase()),
              )
              .map((a) => (
                <article key={a.id} className="asset-card">
                  <div
                    className="asset-thumb"
                    onPointerDown={(e) => dragSource(e, a.id)}
                    draggable={false}
                    onDragStart={(e) => {
                      e.dataTransfer.setData("application/x-vibe-asset", a.id);
                      e.dataTransfer.setData(
                        a.type !== "audio"
                          ? "application/x-vibe-video"
                          : "application/x-vibe-audio",
                        a.id,
                      );
                      e.dataTransfer.setData("asset", a.id);
                      e.dataTransfer.effectAllowed = "copy";
                    }}
                    onDoubleClick={() => addAssetToTimeline(a)}
                  >
                    {a.thumbnailUrl ? (
                      <img
                        draggable={false}
                        src={a.thumbnailUrl}
                        alt={a.name}
                      />
                    ) : (
                      <Music2 size={32} />
                    )}
                    <select
                      className="asset-tag"
                      style={{ "--tag-color": tagColor(a.tag) } as React.CSSProperties}
                      aria-label={`Đổi tag ${a.name}`}
                      value={a.tag}
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const tag = e.target.value as FunnelTag;
                        s.updateAssetTag(a.id, tag);
                        if (tag !== "HOOK")
                          setHooks((prev) => prev.filter((id) => id !== a.id));
                      }}
                    >
                      {projectTags.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.label}
                        </option>
                      ))}
                    </select>
                    <span className="asset-time">{tc(a.duration)}</span>
                    {a.tag === "HOOK" && (
                      <input
                        aria-label={`Chọn HOOK ${a.name}`}
                        className="hook-check"
                        type="checkbox"
                        checked={hooks.includes(a.id)}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => e.stopPropagation()}
                        onChange={(e) =>
                          setHooks(
                            e.target.checked
                              ? [...hooks, a.id]
                              : hooks.filter((id) => id !== a.id),
                          )
                        }
                      />
                    )}
                    <button
                      className="preview-overlay"
                      title="Xem tư liệu"
                      aria-label={"Xem tư liệu " + a.name}
                      onClick={(e) => {
                        e.stopPropagation();
                        player.current?.pause();
                        setPreviewAssetId(a.id);
                      }}
                    >
                      <Play size={14} fill="currentColor" />
                    </button>
                    <button
                      className="add-overlay"
                      title="Thêm vào timeline"
                      onClick={() => addAssetToTimeline(a)}
                    >
                      <Plus size={18} />
                    </button>
                  </div>
                  <button
                    className="asset-remove"
                    title="Xóa tư liệu khỏi dự án"
                    aria-label={"Xóa tư liệu " + a.name}
                    onClick={() => {
                      if (p.clips.some((c) => c.assetId === a.id))
                        setRemoveAssetId(a.id);
                      else s.removeAsset(a.id);
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                  <div className="asset-meta">
                    <strong title={a.name}>{a.name}</strong>
                    <small className="asset-usage">
                      {p.clips.some((c) => c.assetId === a.id)
                        ? "Đã dùng · " +
                          p.clips.filter((c) => c.assetId === a.id).length +
                          " đoạn"
                        : "Chưa dùng"}
                    </small>
                    {cardDetails && (
                      <div className="asset-extra">
                        <select
                          className="asset-extra-tag"
                          style={{ "--tag-color": tagColor(a.tag) } as React.CSSProperties}
                          aria-label={`Tag ${a.name}`}
                          value={a.tag}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          onChange={(e) => {
                            const tag = e.target.value as FunnelTag;
                            s.updateAssetTag(a.id, tag);
                            if (tag !== "HOOK")
                              setHooks((prev) =>
                                prev.filter((id) => id !== a.id),
                              );
                          }}
                        >
                          {projectTags.map((t) => (
                            <option key={t.id} value={t.id}>
                              {t.label}
                            </option>
                          ))}
                        </select>
                        <small>
                          {a.width
                            ? `${a.width} × ${a.height} · ${a.type === "image" ? "Ảnh" : `${a.fps?.toFixed(0)} fps`}`
                            : "Âm thanh · " + a.audioChannels + " kênh"}
                        </small>
                      </div>
                    )}
                  </div>
                </article>
              ))}
            {!p.assets.length && (
              <div className="empty-vault">
                <Layers size={32} />
                <h3>
                  Video tiếp theo của bạn
                  <br />
                  bắt đầu từ đây.
                </h3>
                <p>
                  Thêm HOOK, BODY và CTA.
                  <br />
                  Tệp gốc được giữ nguyên vị trí.
                </p>
                <button onClick={() => setImporting(true)}>
                  Nhập tư liệu đầu tiên <ArrowUpRight size={13} />
                </button>
              </div>
            )}
          </div>
        </aside>
        <div
          className="pane-resizer"
          role="separator"
          aria-label="Đổi độ rộng vùng xem"
          aria-orientation="vertical"
          tabIndex={0}
          onPointerDown={(e) => resize(e, "pane")}
          onKeyDown={(e) => {
            if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
              e.preventDefault();
              const delta = e.key === "ArrowLeft" ? -20 : 20;
              if (layout === "right")
                setPreviewWidth((v) =>
                  Math.max(260, Math.min(window.innerWidth * 0.65, v - delta)),
                );
              else
                setVaultWidth((v) => Math.max(180, Math.min(400, v + delta)));
            }
          }}
        >
          <i />
        </div>
        <section className="canvas-zone">
          <div className="canvas-toolbar">
            <span>Xem trước</span>
            <button
              className="preview-play-toggle"
              aria-label={playing ? "Dừng xem trước" : "Phát xem trước"}
              disabled={!ready || !p.clips.length || !proxies.ready}
              onClick={() => player.current?.toggle()}
            >
              {playing ? <Pause size={14} /> : <Play size={14} fill="currentColor" />}
              {playing ? "Dừng" : "Phát"}
            </button>
            <select
              aria-label="Tỷ lệ khung hình"
              value={p.aspectRatio}
              onChange={(e) =>
                s.patchProject({
                  aspectRatio: e.target.value as ProjectState["aspectRatio"],
                })
              }
            >
              {["9:16", "4:5", "16:9"].map((a) => (
                <option key={a}>{a}</option>
              ))}
            </select>
            <button
              aria-label="Tùy chọn xem trước"
              aria-pressed={previewOptsOpen}
              className={previewOptsOpen ? "tool-active" : ""}
              title="Hiện hoặc ẩn khung mẫu, tham chiếu, bố cục và chất lượng xem trước"
              onClick={() => setPreviewOptsOpen((v) => !v)}
            >
              <Settings2 size={14} />
            </button>
            <button
              aria-label={zen ? "Trở lại làm việc" : "Phóng lớn xem trước"}
              title="Phóng lớn xem trước · Shift Z"
              onClick={toggleZen}
            >
              {zen ? <Minimize2 size={14} /> : <Maximize2 size={14} />}
            </button>
          </div>
          <div className="preview-stage" ref={stage}>
            <div
              onDragOver={(e) => {
                if (e.dataTransfer.types.includes("application/x-vibe-asset")) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                  return;
                }
                if (
                  e.dataTransfer.types.includes("application/x-vibe-element")
                ) {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = "copy";
                }
              }}
              onDrop={(e) => {
                const asset = e.dataTransfer.getData(
                  "application/x-vibe-asset",
                );
                if (asset) {
                  e.preventDefault();
                  e.stopPropagation();
                  s.addClip(asset);
                  setTextId(null);
                  return;
                }
                if (
                  e.dataTransfer.getData("application/x-vibe-element") !==
                  "text"
                )
                  return;
                e.preventDefault();
                e.stopPropagation();
                const r = e.currentTarget.getBoundingClientRect();
                const id = s.addText(clock.get() / p.fps, {
                  x: ((e.clientX - r.left) / r.width) * 100,
                  y: ((e.clientY - r.top) / r.height) * 100,
                });
                s.select(id);
                setTextId(id);
              }}
              className={
                "preview " +
                (phone ? "phone-preview" : "") +
                (pickingKeyColor ? " picking-key" : "")
              }
              onPointerDown={(e) => {
                if (pickingKeyColor || playing) return;
                if (e.button !== 0) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const px = ((e.clientX - rect.left) / Math.max(1, rect.width)) * 100;
                const py = ((e.clientY - rect.top) / Math.max(1, rect.height)) * 100;
                const hit = hitTestVisualClip(p, clock.get(), px, py);
                if (!hit) return;
                s.select(hit.id);
                setTextId(null);
                startClipDrag(e, hit, false, e.currentTarget);
              }}
              onClick={pickingKeyColor ? samplePreviewKeyColor : undefined}
              style={{
                aspectRatio: `${w}/${h}`,
                height: h * fit,
                width: w * fit,
              }}
            >
              {pickingKeyColor && (
                <div className="picking-key-banner" role="status">
                  Nhấp vào màu nền trên video để tách · Esc để hủy
                </div>
              )}
              {ready && (p.clips.length > 0 || !!p.texts?.length) ? (
                <Player
                  ref={player}
                  component={Composition}
                  inputProps={previewInput}
                  durationInFrames={Math.max(1, Math.ceil(duration * p.fps))}
                  fps={p.fps}
                  compositionWidth={w}
                  compositionHeight={h}
                  style={{ width: "100%", height: "100%" }}
                  overflowVisible={false}
                  acknowledgeRemotionLicense
                />
              ) : (
                <div className="preview-empty">
                  <div className="viewfinder">
                    <Film size={28} />
                  </div>
                  <em>{p.clips.length > 0 ? (proxies.status || "Đang tải video xem trước…") : "Thêm video để xem trước"}</em>
                </div>
              )}
              <PreviewChrome mode={phone ? mockup : "none"} guides={guides} />
              {draggingClipSnap?.x !== null &&
                draggingClipSnap?.x !== undefined && (
                  <div
                    className="clip-snap-guide-x"
                    style={{ left: `${draggingClipSnap.x}%` }}
                    aria-hidden="true"
                  />
                )}
              {draggingClipSnap?.y !== null &&
                draggingClipSnap?.y !== undefined && (
                  <div
                    className="clip-snap-guide-y"
                    style={{ top: `${draggingClipSnap.y}%` }}
                    aria-hidden="true"
                  />
                )}
              <FrameView clock={clock}>
                {(frame) => (
                  <>
                    {!playing &&
                      !pickingKeyColor &&
                      !activeText &&
                      selected &&
                      isVisual(selected.trackId) &&
                      isClipVisibleAtFrame(p, selected, frame) && (
                        <div
                          className={
                            "clip-drag-box" +
                            (itemLocked(p, selected) ? " locked" : "")
                          }
                          style={{
                            left: (selected.x ?? 50) + "%",
                            top: (selected.y ?? 50) + "%",
                            width: (selected.scale ?? 1) * 100 + "%",
                            height: (selected.scale ?? 1) * 100 + "%",
                          }}
                          onPointerDown={(e) => {
                            const resizing =
                              (e.target as HTMLElement).tagName === "I";
                            const previewEl = e.currentTarget.parentElement;
                            if (!previewEl) return;
                            startClipDrag(e, selected, resizing, previewEl);
                          }}
                        >
                          <i title="Kéo góc để phóng to / thu nhỏ" />
                          <i title="Kéo góc để phóng to / thu nhỏ" />
                          <i title="Kéo góc để phóng to / thu nhỏ" />
                          <i title="Kéo góc để phóng to / thu nhỏ" />
                          <span className="clip-drag-pill">
                            {selected.trackId} · {Math.round(selected.x ?? 50)}%,{" "}
                            {Math.round(selected.y ?? 50)}% ·{" "}
                            {(selected.scale ?? 1).toFixed(2)}×
                            {(selected.x !== undefined && selected.x !== 50) ||
                            (selected.y !== undefined && selected.y !== 50) ||
                            (selected.scale !== undefined &&
                              selected.scale !== 1) ? (
                              <button
                                type="button"
                                title="Đưa về giữa khung (1.00×)"
                                onPointerDown={(e) => e.stopPropagation()}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  s.updateClip(selected.id, {
                                    x: undefined,
                                    y: undefined,
                                    scale: undefined,
                                  });
                                }}
                              >
                                Đặt lại
                              </button>
                            ) : null}
                          </span>
                        </div>
                      )}
                    {activeText &&
                      frame / p.fps >= activeText.start &&
                      frame / p.fps < activeText.end && (
                        <div
                          className="text-drag-box"
                          style={{
                            left: activeText.x + "%",
                            top: activeText.y + "%",
                            fontSize: activeText.fontSize * fit,
                            fontFamily: textFont(activeText),
                            fontWeight: activeText.bold ? 700 : 400,
                            padding: activeText.background
                              ? `${10 * fit}px ${14 * fit}px`
                              : 0,
                          }}
                          onPointerDown={dragText}
                        >
                          <i title="Kéo để đổi cỡ chữ" />
                          <i title="Kéo để đổi cỡ chữ" />
                          <i title="Kéo để đổi cỡ chữ" />
                          <i title="Kéo để đổi cỡ chữ" />
                          {wrapText(activeText.text, activeText.fontSize, w)}
                        </div>
                      )}
                  </>
                )}
              </FrameView>
            </div>
          </div>
          {previewOptsOpen && (
            <div className="preview-settings-drawer">
              <PreviewOptions
                phoneAvailable={p.aspectRatio === "9:16"}
                mode={mockup}
                guides={guides}
                quality={previewMode}
                onMode={setMockup}
                onGuides={setGuides}
                onQuality={setPreviewMode}
              />
              <div className="preview-layout-row">
                <select
                  aria-label="Bố cục làm việc"
                  className="layout-select"
                  value={layout}
                  onChange={(e) => setLayout(e.target.value as "right" | "center")}
                >
                  <option value="right">Xem trước bên phải</option>
                  <option value="center">Xem trước ở giữa</option>
                </select>
                <span>
                  {w} × {h} · {p.fps} FPS
                </span>
              </div>
            </div>
          )}
          {(previewOptsOpen || proxies.failed || !proxies.ready) && (
            <div className="preview-proxy-controls">
              <small role="status">{proxies.status}</small>
              {proxies.failed && <button onClick={proxies.retry}>Thử lại</button>}
            </div>
          )}
          <div className="transport">
            <span className="resolution">
              {w} × {h} <b>·</b> {p.fps} FPS
            </span>
            <div className="play-controls">
              <button title="Về đầu" onClick={() => player.current?.seekTo(0)}>
                ┃◀
              </button>
              <button
                className="play"
                disabled={!proxies.ready}
                aria-label={playing ? "Dừng" : "Phát"}
                onClick={() => player.current?.toggle()}
              >
                {playing ? (
                  <Pause size={17} />
                ) : (
                  <Play size={17} fill="currentColor" />
                )}
              </button>
              <FrameView clock={clock}>
                {(frame) => (
                  <span className="timecode">
                    {tc(frame / p.fps)} <i>/ {tc(duration)}</i>
                  </span>
                )}
              </FrameView>
            </div>
          </div>
        </section>
        {textOpen && (
          <FrameView clock={clock}>
            {(frame) => (
              <TextPanel
                selected={textId}
                onSelect={(id) => {
                  s.select(id);
                  setTextId(id);
                  const t = p.texts?.find((t) => t.id === id);
                  if (t) {
                    player.current?.seekTo(Math.round(t.start * p.fps));
                    clock.set(Math.round(t.start * p.fps));
                  }
                }}
                onClose={() => setTextOpen(false)}
                time={frame / p.fps}
              />
            )}
          </FrameView>
        )}
        {inspectorOpen && (
          <aside className="inspector" aria-label="Thuộc tính đoạn">
            <div className="section-heading">
              <FloatingControls />
              <span>
                <SlidersHorizontal size={15} /> Thuộc tính
              </span>
              <button
                aria-label="Đóng thuộc tính"
                onClick={() => setInspectorOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            {selected && asset ? (
              <>
                <div className="inspector-title">
                  <span className="eyebrow">
                    {selected.trackId} / {asset.tag}
                  </span>
                  <h3>{asset.name}</h3>
                </div>
                {isVisual(selected.trackId) && (
                  <ClipFxPanel
                    clip={selected}
                    visualClipCount={
                      p.clips.filter((c) => isVisual(c.trackId)).length
                    }
                    pickingKeyColor={pickingKeyColor}
                    onTogglePickColor={() => setPickingKeyColor((v) => !v)}
                    onApplyAllVisuals={(kind) =>
                      s.patchProject({
                        clips: applyFxToAllVisuals(p, selected, kind),
                      })
                    }
                    onMoveToV2={() => {
                      const tracks = p.visualTracks ?? ["V1"];
                      if (!tracks.includes("V2")) {
                        s.patchProject({
                          visualTracks: ["V1", "V2", ...tracks.filter((t) => t !== "V1")],
                        });
                      }
                      s.moveClipTo(selected.id, selected.timelineStart, "V2");
                    }}
                  />
                )}
                {selected.trackId === "V1" && (
                  <div className="inspector-section clip-fx-section">
                    <h4>
                      <span>Chuyển cảnh cuối đoạn</span>
                      <span>
                        {selected.transitionOut.type !== "none"
                          ? `${Number(selected.transitionOut.duration.toFixed(2))}s`
                          : "Cắt"}
                      </span>
                    </h4>
                    <div
                      className="fx-preset-grid trans-grid"
                      role="group"
                      aria-label="Chuyển cảnh"
                    >
                      {TRANSITION_OPTIONS.map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          aria-pressed={selected.transitionOut.type === opt.id}
                          className={
                            "fx-chip" +
                            (selected.transitionOut.type === opt.id
                              ? " active"
                              : "")
                          }
                          onClick={() =>
                            s.updateClip(selected.id, {
                              transitionOut: {
                                type: opt.id,
                                duration:
                                  opt.id === "none"
                                    ? 0
                                    : selected.transitionOut.type === "none"
                                      ? DEFAULT_TRANSITION_DURATION
                                      : Math.max(
                                          0.1,
                                          selected.transitionOut.duration ||
                                            DEFAULT_TRANSITION_DURATION,
                                        ),
                              },
                            })
                          }
                        >
                          {opt.short}
                        </button>
                      ))}
                    </div>
                    {selected.transitionOut.type !== "none" && (
                      <>
                        <div className="trans-dur-pills">
                          {TRANSITION_DURATION_PRESETS.map((preset) => {
                            const active =
                              Math.abs(
                                selected.transitionOut.duration - preset,
                              ) <= 0.025;
                            return (
                              <button
                                key={preset}
                                type="button"
                                className={
                                  "fx-chip" + (active ? " active" : "")
                                }
                                onClick={() =>
                                  s.updateClip(selected.id, {
                                    transitionOut: {
                                      ...selected.transitionOut,
                                      duration: preset,
                                    },
                                  })
                                }
                              >
                                {preset}s
                              </button>
                            );
                          })}
                        </div>
                        <div className="trans-dur-row">
                          <label className="slider-label">
                            Thời lượng
                            <b>
                              {Number(
                                selected.transitionOut.duration.toFixed(2),
                              )}
                              s
                            </b>
                          </label>
                          <input
                            aria-label="Thanh trượt thời lượng chuyển cảnh"
                            type="range"
                            min="0.1"
                            max="1"
                            step="0.05"
                            value={Number(
                              selected.transitionOut.duration.toFixed(2),
                            )}
                            onPointerDown={() => {
                              if (!sliderGesture.current) {
                                sliderGesture.current =
                                  useStore.getState().project;
                                useStore.temporal.getState().pause();
                              }
                            }}
                            onPointerUp={() => {
                              if (sliderGesture.current) {
                                commitTrimGesture(sliderGesture.current);
                                sliderGesture.current = null;
                              }
                            }}
                            onPointerCancel={() => {
                              if (sliderGesture.current) {
                                commitTrimGesture(sliderGesture.current);
                                sliderGesture.current = null;
                              }
                            }}
                            onChange={(e) =>
                              s.updateClip(selected.id, {
                                transitionOut: {
                                  ...selected.transitionOut,
                                  duration: Number(e.target.value),
                                },
                              })
                            }
                          />
                          <input
                            aria-label="Thời lượng chuyển cảnh"
                            className="trans-num"
                            type="number"
                            min="0.1"
                            max="1"
                            step="0.05"
                            value={Number(
                              selected.transitionOut.duration.toFixed(2),
                            )}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              s.updateClip(selected.id, {
                                transitionOut: {
                                  ...selected.transitionOut,
                                  duration: Math.max(0.1, Math.min(1, v)),
                                },
                              });
                            }}
                          />
                        </div>
                      </>
                    )}
                    {p.magnetic === false && (
                      <button
                        type="button"
                        className="fx-warn-pill"
                        onClick={() => s.patchProject({ magnetic: true })}
                      >
                        Đang tắt Tự ráp khít — bấm để bật chuyển cảnh V1
                      </button>
                    )}
                    {p.clips.filter((c) => c.trackId === "V1").length > 1 && (
                      <button
                        type="button"
                        className="fx-apply-all"
                        onClick={() =>
                          s.patchProject({
                            clips: applyTransitionToAllV1(
                              p,
                              selected.transitionOut,
                            ),
                          })
                        }
                      >
                        Áp dụng cho tất cả (
                        {p.clips.filter((c) => c.trackId === "V1").length - 1}{" "}
                        điểm nối V1)
                      </button>
                    )}
                  </div>
                )}
                <div className="inspector-section">
                  <label>
                    Thay nguồn đoạn
                    <select
                      aria-label="Thay nguồn đoạn"
                      value={selected.assetId}
                      onChange={(e) => {
                        const a = p.assets.find((a) => a.id === e.target.value);
                        if (a)
                          s.updateClip(selected.id, {
                            assetId: a.id,
                            sourceStart: 0,
                            sourceEnd: a.duration,
                            freezeAt: undefined,
                          });
                      }}
                    >
                      {p.assets
                        .filter((a) =>
                          isVisual(selected.trackId)
                            ? a.type !== "audio"
                            : true,
                        )
                        .map((a) => (
                          <option key={a.id} value={a.id}>
                            {a.tag} · {a.name}
                          </option>
                        ))}
                    </select>
                  </label>
                  <small>
                    Thay toàn bộ đoạn bằng nguồn mới; các đoạn khác được giữ
                    lại.
                  </small>
                </div>
                <div className="inspector-section">
                  <h4>
                    Thời gian <span>GIÂY</span>
                  </h4>
                  {(asset.type === "image" || selected.freezeAt !== undefined) && (
                    <div className="img-dur-row">
                      <span>
                        {selected.freezeAt !== undefined
                          ? `❄ Đóng băng tại ${selected.freezeAt.toFixed(2)}s · Thời lượng nhanh`
                          : "Thời lượng ảnh nhanh"}
                        {s.selectedIds.length > 1
                          ? ` (${s.selectedIds.length} đoạn chọn)`
                          : ""}
                        :
                      </span>
                      <div className="trans-dur-pills">
                        {IMAGE_DURATION_PRESETS.map((dur) => {
                          const currentDur =
                            (selected.sourceEnd - selected.sourceStart) /
                            selected.speed;
                          const active = Math.abs(currentDur - dur) < 0.04;
                          return (
                            <button
                              key={dur}
                              type="button"
                              className={"fx-chip" + (active ? " active" : "")}
                              onClick={() => {
                                const targets = s.selectedIds.length
                                  ? s.selectedIds
                                  : [selected.id];
                                s.patchProject({
                                  clips: applyDurationToClips(
                                    p,
                                    p.assets,
                                    targets,
                                    dur,
                                  ),
                                });
                              }}
                            >
                              {dur.toFixed(1)}s
                            </button>
                          );
                        })}
                      </div>
                      {selected.freezeAt !== undefined && asset.type === "video" && (
                        <label style={{ marginTop: 6 }}>
                          Khung hình gốc đóng băng (giây)
                          <input
                            aria-label="Khung hình gốc đóng băng"
                            type="number"
                            min={0}
                            max={Number(asset.duration.toFixed(2))}
                            step="0.05"
                            value={Number(selected.freezeAt.toFixed(2))}
                            onChange={(e) => {
                              const v = Number(e.target.value);
                              if (!Number.isFinite(v)) return;
                              s.updateClip(selected.id, {
                                freezeAt: Math.max(0, Math.min(asset.duration, v)),
                              });
                            }}
                          />
                        </label>
                      )}
                    </div>
                  )}
                  <div className="field-grid">
                    {(["sourceStart", "sourceEnd"] as const).map((key, i) => (
                      <label key={key}>
                        {i ? "Điểm ra" : "Điểm vào"}
                        <input
                          type="number"
                          step="0.05"
                          value={selected[key]}
                          onChange={(e) =>
                            s.updateClip(selected.id, {
                              [key]: Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                  <label className="slider-label">
                    Tốc độ phát <b>{selected.speed.toFixed(2)}×</b>
                  </label>
                  <input
                    aria-label="Tốc độ phát"
                    type="range"
                    min="0.5"
                    max="2"
                    step="0.05"
                    value={selected.speed}
                    onPointerDown={() => {
                      if (!sliderGesture.current) {
                        sliderGesture.current = useStore.getState().project;
                        useStore.temporal.getState().pause();
                      }
                    }}
                    onPointerUp={() => {
                      if (sliderGesture.current) {
                        commitTrimGesture(sliderGesture.current);
                        sliderGesture.current = null;
                      }
                    }}
                    onPointerCancel={() => {
                      if (sliderGesture.current) {
                        commitTrimGesture(sliderGesture.current);
                        sliderGesture.current = null;
                      }
                    }}
                    onChange={(e) =>
                      s.updateClip(selected.id, {
                        speed: Number(e.target.value),
                      })
                    }
                  />
                  <label className="slider-label">
                    Âm lượng <b>{Math.round(selected.volume * 100)}%</b>
                  </label>
                  <input
                    aria-label="Âm lượng"
                    type="range"
                    min="0"
                    max="1.5"
                    step="0.01"
                    value={selected.volume}
                    onPointerDown={() => {
                      if (!sliderGesture.current) {
                        sliderGesture.current = useStore.getState().project;
                        useStore.temporal.getState().pause();
                      }
                    }}
                    onPointerUp={() => {
                      if (sliderGesture.current) {
                        commitTrimGesture(sliderGesture.current);
                        sliderGesture.current = null;
                      }
                    }}
                    onPointerCancel={() => {
                      if (sliderGesture.current) {
                        commitTrimGesture(sliderGesture.current);
                        sliderGesture.current = null;
                      }
                    }}
                    onChange={(e) =>
                      s.updateClip(selected.id, {
                        volume: Number(e.target.value),
                      })
                    }
                  />
                </div>
                {isVisual(selected.trackId) && (
                  <div className="inspector-section">
                    <h4>Lớp hình ảnh</h4>
                    <label>
                      Lớp
                      <select
                        aria-label="Lớp hình ảnh"
                        value={selected.trackId}
                        onChange={(e) =>
                          s.updateClip(selected.id, {
                            trackId: e.target.value as TrackId,
                          })
                        }
                      >
                        {(["V1", "V2", "V3"] as TrackId[]).map((v) => (
                          <option key={v} value={v}>
                            {v}
                          </option>
                        ))}
                      </select>
                    </label>
                    {(["x", "y", "scale"] as const).map((key) => (
                      <label key={key}>
                        {key === "x"
                          ? "Vị trí ngang (%)"
                          : key === "y"
                            ? "Vị trí dọc (%)"
                            : "Kích thước"}
                        <input
                          type="number"
                          step={key === "scale" ? 0.05 : 1}
                          min={key === "scale" ? 0.1 : 0}
                          max={key === "scale" ? 2 : 100}
                          value={selected[key] ?? (key === "scale" ? 1 : 50)}
                          onChange={(e) =>
                            s.updateClip(selected.id, {
                              [key]: Number(e.target.value),
                            })
                          }
                        />
                      </label>
                    ))}
                  </div>
                )}
                <button className="delete-clip" onClick={s.remove}>
                  <Trash2 size={13} /> Xóa đoạn
                </button>
              </>
            ) : (
              <div className="inspector-empty">
                <SlidersHorizontal size={25} />
                <h3>Chưa chọn đoạn</h3>
                <p>
                  Chọn một đoạn trên timeline
                  <br />
                  hoặc nhấp đúp để chỉnh sửa.
                </p>
              </div>
            )}
          </aside>
        )}
      </section>
      <Timeline
        workspaces={
          <div
            className="workspace-tabs"
            role="tablist"
            aria-label="Các bản dựng"
          >
            {spaces.map((v) => (
              <button
                role="tab"
                aria-selected={v.id === p.id}
                title={v.title}
                key={v.id}
                disabled={spaceBusy}
                onClick={() => openSpace(v.id)}
              >
                {v.id === p.id ? p.title : v.title}
              </button>
            ))}
            <button
              title="Nhân bản workspace hiện tại"
              aria-label="Nhân bản workspace"
              disabled={spaceBusy}
              onClick={() => {
                setSpaceName(
                  (p.title + " · Variant " + (spaces.length + 1)).slice(0, 160),
                );
                setCopyOpen(true);
              }}
            >
              <Plus size={13} />
            </button>
          </div>
        }
        clock={clock}
        playing={playing}
        onInspect={() => {
          setInspectorOpen(true);
          setTextOpen(false);
        }}
        seekMode={previewMode}
        activeTextId={p.texts?.find((t) => t.id === s.selected)?.id ?? null}
        onTextSelect={(id, inspect, multi) => {
          if (!id) s.select(null);
          else if (multi || !s.selectedIds.includes(id)) s.select(id, multi);
          setTextId(id);
          if (inspect) {
            setTextOpen(true);
            setInspectorOpen(false);
          }
        }}
        onScrubStart={() => player.current?.pause()}
        onSeek={(time) => {
          const target = Math.max(
            0,
            Math.min(Math.ceil(duration * p.fps) - 1, Math.round(time * p.fps)),
          );
          player.current?.seekTo(target);
          clock.set(target);
        }}
      >
        <div
          className="timeline-resizer"
          role="separator"
          aria-label="Đổi chiều cao timeline"
          aria-orientation="horizontal"
          tabIndex={0}
          onPointerDown={(e) => resize(e, "timeline")}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              setTimelineHeight((v) =>
                Math.max(
                  148,
                  Math.min(
                    window.innerHeight - 280,
                    v + (e.key === "ArrowUp" ? 20 : -20),
                  ),
                ),
              );
            }
          }}
        >
          <i />
        </div>
      </Timeline>
      <Dialog.Root
        open={!!removeAssetId}
        onOpenChange={(open) => {
          if (!open) setRemoveAssetId(null);
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content className="modal">
            <div className="section-heading">
              <FloatingControls />
              <Dialog.Title>Xóa tư liệu khỏi dự án?</Dialog.Title>
              <button
                aria-label="Hủy xóa tư liệu"
                onClick={() => setRemoveAssetId(null)}
              >
                <X size={16} />
              </button>
            </div>
            <Dialog.Description>
              {p.assets.find((a) => a.id === removeAssetId)?.name} đang được
              dùng trong{" "}
              {p.clips.filter((c) => c.assetId === removeAssetId).length} đoạn.
              Xóa tư liệu sẽ xóa các đoạn này trong bản dựng hiện tại. File trên
              máy và các workspace khác được giữ lại. Ctrl Z để hoàn tác.
            </Dialog.Description>
            <div className="modal-footer">
              <button onClick={() => setRemoveAssetId(null)}>Hủy</button>
              <button
                className="primary"
                disabled={p.clips.some(
                  (c) =>
                    c.assetId === removeAssetId &&
                    p.lockedTracks?.includes(c.trackId),
                )}
                onClick={() => {
                  if (removeAssetId) s.removeAsset(removeAssetId);
                  setRemoveAssetId(null);
                }}
              >
                Xóa tư liệu và đoạn liên quan
              </button>
            </div>
            {p.clips.some(
              (c) =>
                c.assetId === removeAssetId &&
                p.lockedTracks?.includes(c.trackId),
            ) && <p>Hãy mở khóa track đang dùng tư liệu trước khi xóa.</p>}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root modal={false} open={copyOpen} onOpenChange={setCopyOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content className="modal">
            <div className="section-heading">
              <FloatingControls />
              <Dialog.Title>Nhân bản workspace</Dialog.Title>
              <button
                aria-label="Đóng nhân bản"
                onClick={() => setCopyOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <Dialog.Description>
              Tạo bản dựng độc lập từ toàn bộ timeline, chữ và tư liệu hiện tại.
              Đổi HOOK hoặc chỉnh sửa bản sao sẽ không ảnh hưởng bản gốc.
            </Dialog.Description>
            <div className="inspector-bottom">
              <label>
                Tên bản dựng
                <input
                  aria-label="Tên workspace mới"
                  value={spaceName}
                  maxLength={160}
                  onChange={(e) => setSpaceName(e.target.value)}
                />
              </label>
            </div>
            <div className="modal-footer">
              <button
                className="primary"
                disabled={spaceBusy || !spaceName.trim()}
                onClick={copySpace}
              >
                {spaceBusy ? "Đang tạo…" : "Tạo bản sao"}
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root modal={false} open={exportOpen} onOpenChange={setExportOpen}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content
            onInteractOutside={(e) => e.preventDefault()}
            className="modal export-modal"
          >
            <div className="section-heading">
              <FloatingControls />
              <Dialog.Title>Xuất video</Dialog.Title>
              <button
                aria-label="Đóng xuất video"
                onClick={() => setExportOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <Dialog.Description className="export-description">
              {p.title} · {w} × {h} · {tc(duration)}
              <br />Video sẽ tự tải về máy khi xuất xong. Có thể tải lại từ danh sách kết quả.
            </Dialog.Description>
            <div className="inspector-bottom">
              <h4>Thiết lập xuất · bản dựng hiện tại</h4>
              <label className="slider-label">
                Tên file
                <input
                  aria-label="Tên file xuất"
                  placeholder={p.title}
                  value={exportName}
                  maxLength={120}
                  onChange={(e) => setExportName(e.target.value)}
                />
              </label>
              <label className="slider-label">
                Độ phân giải
                <select aria-label="Độ phân giải xuất" defaultValue="1080">
                  <option value="1080">
                    1080p · {w} × {h}
                  </option>
                </select>
              </label>
              <p>
                Tỷ lệ {p.aspectRatio} · Thời lượng {tc(duration)} · Mỗi
                workspace xuất thành file riêng.
              </p>
              <label className="slider-label">
                Tốc độ khung hình
                <select
                  aria-label="Tốc độ khung hình"
                  value={exportFps}
                  onChange={(e) =>
                    setExportFps(Number(e.target.value) as 30 | 60)
                  }
                >
                  <option>30</option>
                  <option>60</option>
                </select>
              </label>
              <label className="slider-label">
                Bộ mã hóa
                <select
                  aria-label="Bộ mã hóa"
                  value={encoder}
                  onChange={(e) => setEncoder(e.target.value)}
                >
                  <option value="auto">Tự động · GPU / CPU</option>
                  <option value="libx264">CPU · H.264</option>
                  <option value="h264_nvenc">NVIDIA NVENC</option>
                  <option value="h264_videotoolbox">VideoToolbox</option>
                </select>
              </label>
              <p>MP4 / H.264 · AAC 192 kbps</p>
            </div>

            <div className="export-actions">
              <button
                className="primary"
                disabled={progress !== null}
                onClick={() => {
                  setExportOpen(false);
                  render();
                }}
              >
                <Download size={15} />
                Xuất video
              </button>
              <button
                className="batch-export-button"
                disabled={!hooks.length || progress !== null}
                onClick={() => {
                  setExportOpen(false);
                  render(true);
                }}
              >
                <Layers size={15} />
                Xuất hàng loạt
                {hooks.length ? " (" + hooks.length + " HOOK)" : ""}
              </button>
              <small>
                {hooks.length
                  ? "Mỗi HOOK được chọn sẽ thay đoạn hình đầu tiên."
                  : "Chọn tư liệu HOOK để xuất các biến thể."}
              </small>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      {error && (
        <div className="error-toast">
          <span>{error}</span>
          <button aria-label="Đóng thông báo" onClick={() => setError("")}>
            <X size={16} />
          </button>
        </div>
      )}
      {(progress !== null || exports.length > 0) && (
        <Dialog.Root open>
          <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop render-backdrop" />
          <Dialog.Content className="modal render-dialog" onEscapeKeyDown={(e) => e.preventDefault()} onPointerDownOutside={(e) => e.preventDefault()}>
          <div className="render-dialog-heading"><span className="render-emblem"><Film size={20} /></span><span className="render-eyebrow">VIBE STUDIO · XUẤT VIDEO</span></div>
          <Dialog.Title>
            {progress !== null
              ? renderQueued
                ? "Đang chờ lượt xuất…"
                : `Đang xuất · ${progress}%`
              : "Đã xuất xong · Đã yêu cầu tải về máy"}
          </Dialog.Title>
          <Dialog.Description>{progress !== null ? "Đang hoàn thiện bản dựng của bạn. Video sẽ tự tải về máy khi sẵn sàng." : "Video đã sẵn sàng. Nếu trình duyệt chưa tải về, chọn tệp bên dưới để tải lại."}</Dialog.Description>
          {progress !== null && (
            <div className="render-progress-section">
              <div className="render-progress-label"><span>{renderQueued ? "Đang chờ lượt" : "Đang xử lý video"}</span><b>{progress}%</b></div>
              <progress aria-label="Tiến trình xuất video" max="100" value={progress} />
              <button className="render-cancel" onClick={() => abort.current?.abort()}>Hủy xuất</button>
            </div>
          )}
          {exports.map((x) => (
            <a key={x.file} href={x.url} download={x.file} title="Tải lại video">
              <Download size={13} />
              {x.file}
            </a>
          ))}
          {progress === null && (
            <button onClick={() => setExports([])}>Đóng</button>
          )}
          </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {previewAssetId && p.assets.find((a) => a.id === previewAssetId) && (
        <AssetPreview key={previewAssetId} asset={p.assets.find((a) => a.id === previewAssetId)!} onClose={() => setPreviewAssetId(null)} />
      )}
      <Dialog.Root
        modal={false}
        open={managingTags}
        onOpenChange={setManagingTags}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content className="modal tag-manager-modal">
            <div className="section-heading">
              <FloatingControls />
              <span>
                <Tag size={17} /> Quản lý thẻ Tag
              </span>
              <button
                aria-label="Đóng quản lý tag"
                onClick={() => setManagingTags(false)}
              >
                <X size={18} />
              </button>
            </div>
            <Dialog.Title asChild>
              <h2>Tùy chỉnh thẻ phân loại tư liệu</h2>
            </Dialog.Title>
            <Dialog.Description asChild>
              <p>
                Thêm tag mới, đổi màu viền đồng bộ giữa Kho tư liệu và Timeline,
                hoặc xóa tag không dùng. Tag <strong>HOOK</strong> được khóa để
                bảo vệ tính năng Batch Render.
              </p>
            </Dialog.Description>
            <div className="tag-create-box">
              <div className="tag-create-row">
                <input
                  type="text"
                  maxLength={24}
                  value={newTagName}
                  onChange={(e) => {
                    setNewTagName(e.target.value);
                    if (tagError) setTagError("");
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleAddTag();
                    }
                  }}
                  placeholder="Tên tag mới (vd: TESTIMONIAL, DEMO…)"
                  aria-label="Tên tag mới"
                />
                <span
                  className="tag-preview-badge"
                  style={{ "--tag-color": newTagColor } as React.CSSProperties}
                >
                  {normalizeTagId(newTagName) || "XEM TRƯỚC"}
                </span>
                <button className="primary" onClick={handleAddTag}>
                  <Plus size={14} /> Thêm
                </button>
              </div>
              <div className="tag-swatches">
                {TAG_COLOR_PALETTE.map((hex) => (
                  <button
                    key={hex}
                    type="button"
                    className={
                      "tag-swatch" + (newTagColor === hex ? " selected" : "")
                    }
                    style={{ backgroundColor: hex }}
                    aria-label={`Chọn màu ${hex}`}
                    onClick={() => setNewTagColor(hex)}
                  />
                ))}
                <label className="tag-color-custom" title="Chọn màu tùy ý">
                  <input
                    type="color"
                    value={newTagColor}
                    onChange={(e) => setNewTagColor(e.target.value)}
                    aria-label="Màu tùy chọn cho tag mới"
                  />
                </label>
              </div>
              {tagError && <div className="tag-error">{tagError}</div>}
            </div>
            <div className="tag-manager-list">
              {projectTags.map((t) => {
                const count = p.assets.filter(
                  (a) => normalizeTagId(a.tag) === t.id,
                ).length;
                return (
                  <div key={t.id} className="tag-manager-item">
                    <div className="tag-manager-info">
                      <span
                        className="tag-preview-badge"
                        style={{ "--tag-color": t.color } as React.CSSProperties}
                      >
                        {t.label}
                      </span>
                      <small>{count} tệp</small>
                    </div>
                    <div className="tag-manager-controls">
                      <div className="tag-swatches compact">
                        {TAG_COLOR_PALETTE.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            className={
                              "tag-swatch" +
                              (t.color.toLowerCase() === hex.toLowerCase()
                                ? " selected"
                                : "")
                            }
                            style={{ backgroundColor: hex }}
                            aria-label={`Đổi màu ${t.label} sang ${hex}`}
                            onClick={() => s.updateTagColor(t.id, hex)}
                          />
                        ))}
                        <label
                          className="tag-color-custom"
                          title={`Đổi màu tùy ý cho ${t.label}`}
                        >
                          <input
                            type="color"
                            value={t.color}
                            onChange={(e) =>
                              s.updateTagColor(t.id, e.target.value)
                            }
                            aria-label={`Màu tùy chọn cho ${t.label}`}
                          />
                        </label>
                      </div>
                      {t.system ? (
                        <button
                          type="button"
                          className="tag-delete-btn locked"
                          disabled
                          title="Tag hệ thống (dùng cho Batch Render), không thể xóa"
                          aria-label={`${t.label} được khóa`}
                        >
                          <Lock size={13} />
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="tag-delete-btn"
                          title={
                            count > 0
                              ? `Xóa tag ${t.label} (${count} tệp sẽ chuyển về BODY)`
                              : `Xóa tag ${t.label}`
                          }
                          aria-label={`Xóa tag ${t.label}`}
                          onClick={() => {
                            s.deleteTag(t.id);
                            if (filter === t.id) setFilter("ALL");
                          }}
                        >
                          <Trash2 size={13} />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <Dialog.Root modal={false} open={importing} onOpenChange={setImporting}>
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content className="modal">
            <div className="section-heading">
              <FloatingControls />
              <span>
                <FolderOpen size={18} /> Nhập tư liệu trên máy
              </span>
              <button
                aria-label="Đóng nhập tư liệu"
                onClick={() => setImporting(false)}
              >
                <X size={18} />
              </button>
            </div>
            <Dialog.Title asChild>
              <h2>Dùng tệp gốc trên máy.</h2>
            </Dialog.Title>
            <Dialog.Description asChild>
              <p>
                Chọn tệp bằng hộp thoại Windows hoặc dán đường dẫn đầy đủ, mỗi
                dòng một tệp. Video được đọc trực tiếp từ ổ đĩa.
              </p>
            </Dialog.Description>
            <button
              className="import-button native-picker"
              disabled={busy}
              onClick={chooseFiles}
            >
              <FolderOpen size={15} />
              {busy ? "Đang đọc tư liệu…" : "Chọn tệp trên máy"}
            </button>
            <textarea
              autoFocus
              aria-label="Đường dẫn tư liệu"
              value={paths}
              onChange={(e) => setPaths(e.target.value)}
              placeholder={"C:\\Videos\\hook-01.mp4\nC:\\Audio\\voiceover.wav"}
            />
            <div className="modal-footer">
              <span>ĐỌC THÔNG TIN + ẢNH XEM · KHÔNG CHÉP TỆP GỐC</span>
              <button
                className="primary"
                disabled={busy || !paths.trim()}
                onClick={() => ingest()}
              >
                {busy ? "Đang đọc tư liệu…" : "Nhập tư liệu"}
                <ArrowUpRight size={15} />
              </button>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </main>
  );
}

import { allTracks, isVisual, type ProjectState } from "@/types/timeline";
export function validateProject(p: ProjectState) {
  const fail = () => {
    throw new Error("Invalid project data");
  };
  if (
    !p ||
    typeof p.id !== "string" ||
    !p.id ||
    (p.parentId !== undefined &&
      p.parentId !== null &&
      (typeof p.parentId !== "string" || !p.parentId.trim())) ||
    typeof p.title !== "string" ||
    p.title.length > 160 ||
    !["9:16", "4:5", "16:9"].includes(p.aspectRatio) ||
    ![30, 60].includes(p.fps) ||
    typeof p.autoDuckBGM !== "boolean" ||
    !Array.isArray(p.assets) ||
    !Array.isArray(p.clips)
  )
    fail();
  for (const tracks of [p.lockedTracks, p.mutedTracks])
    if (
      tracks !== undefined &&
      (!Array.isArray(tracks) || tracks.some((t) => !allTracks.includes(t)))
    )
      fail();
  if (p.magnetic !== undefined && typeof p.magnetic !== "boolean") fail();
  if (
    p.visualTracks !== undefined &&
    (!Array.isArray(p.visualTracks) ||
      p.visualTracks.some((t) => !allTracks.includes(t) || !isVisual(t)) ||
      new Set(p.visualTracks).size !== p.visualTracks.length)
  )
    fail();
  if (
    p.lockedGroups !== undefined &&
    (!Array.isArray(p.lockedGroups) ||
      p.lockedGroups.some((v) => typeof v !== "string"))
  )
    fail();
  if (p.tags !== undefined) {
    if (!Array.isArray(p.tags) || p.tags.length > 50) fail();
    const tagIds = new Set<string>();
    for (const t of p.tags) {
      if (
        !t ||
        typeof t.id !== "string" ||
        !t.id.trim() ||
        t.id.length > 32 ||
        tagIds.has(t.id) ||
        typeof t.label !== "string" ||
        !t.label.trim() ||
        t.label.length > 32 ||
        typeof t.color !== "string" ||
        !/^#[0-9a-f]{6}$/i.test(t.color) ||
        (t.system !== undefined && typeof t.system !== "boolean")
      )
        fail();
      tagIds.add(t.id);
    }
  }
  const ids = new Set<string>(),
    clipIds = new Set<string>();
  if (p.texts !== undefined) {
    if (!Array.isArray(p.texts) || p.texts.length > 100) fail();
    const textIds = new Set<string>();
    for (const t of p.texts) {
      if (
        !t ||
        typeof t.id !== "string" ||
        textIds.has(t.id) ||
        (t.groupId !== undefined && typeof t.groupId !== "string") ||
        typeof t.text !== "string" ||
        t.text.length > 2000 ||
        ![t.start, t.end, t.x, t.y, t.fontSize].every(Number.isFinite) ||
        t.start < 0 ||
        t.end <= t.start ||
        t.x < 0 ||
        t.x > 100 ||
        t.y < 0 ||
        t.y > 100 ||
        t.fontSize < 12 ||
        t.fontSize > 200 ||
        !/^#[0-9a-f]{6}$/i.test(t.color) ||
        typeof t.background !== "boolean" ||
        (t.backgroundColor !== undefined &&
          !["#000000", "#ffffff"].includes(t.backgroundColor)) ||
        typeof t.bold !== "boolean" ||
        !["sans", "serif", "mono"].includes(t.font)
      )
        fail();
      textIds.add(t.id);
    }
  }
  for (const a of p.assets) {
    if (
      !a ||
      typeof a.id !== "string" ||
      ids.has(a.id) ||
      typeof a.name !== "string" ||
      typeof a.localPath !== "string" ||
      !["video", "audio", "image"].includes(a.type) ||
      typeof a.tag !== "string" ||
      !a.tag.trim() ||
      a.tag.length > 32 ||
      !Number.isFinite(a.duration) ||
      a.duration <= 0
    )
      fail();
    ids.add(a.id);
  }
  for (const c of p.clips) {
    const a = p.assets.find((a) => a.id === c.assetId);
    if (
      !c ||
      (c.muted !== undefined && typeof c.muted !== "boolean") ||
      !a ||
      typeof c.id !== "string" ||
      clipIds.has(c.id) ||
      !allTracks.includes(c.trackId) ||
      [
        c.order,
        c.sourceStart,
        c.sourceEnd,
        c.timelineStart,
        c.speed,
        c.volume,
        c.transitionOut?.duration,
      ].some((x) => !Number.isFinite(x)) ||
      c.sourceStart < 0 ||
      c.sourceEnd <= c.sourceStart ||
      c.sourceEnd >
        (a!.type === "image" || c.freezeAt !== undefined
          ? 86400
          : a!.duration + 0.001) ||
      (c.freezeAt !== undefined &&
        (!isVisual(c.trackId) ||
          !Number.isFinite(c.freezeAt) ||
          c.freezeAt < 0 ||
          c.freezeAt > (a!.type === "image" ? 86400 : a!.duration + 0.001))) ||
      c.speed < 0.5 ||
      c.speed > 2 ||
      c.volume < 0 ||
      c.volume > 1.5 ||
      c.transitionOut.duration < 0 ||
      c.transitionOut.duration > 1 ||
      ![
        "none",
        "fade",
        "fadeblack",
        "slideleft",
        "slideright",
        "slideup",
        "slidedown",
        "smoothzoom",
      ].includes(
        c.transitionOut.type,
      ) ||
      (isVisual(c.trackId) && a!.type === "audio") ||
      (!isVisual(c.trackId) && a!.type === "image") ||
      c.timelineStart < 0 ||
      (c.groupId !== undefined && typeof c.groupId !== "string") ||
      (c.x !== undefined && (!Number.isFinite(c.x) || c.x < 0 || c.x > 100)) ||
      (c.y !== undefined && (!Number.isFinite(c.y) || c.y < 0 || c.y > 100)) ||
      (c.scale !== undefined &&
        (!Number.isFinite(c.scale) || c.scale < 0.1 || c.scale > 2)) ||
      (c.color !== undefined &&
        (!c.color ||
          typeof c.color !== "object" ||
          (c.color.temperature !== undefined &&
            (!Number.isFinite(c.color.temperature) ||
              c.color.temperature < -100 ||
              c.color.temperature > 100)) ||
          (c.color.tint !== undefined &&
            (!Number.isFinite(c.color.tint) ||
              c.color.tint < -100 ||
              c.color.tint > 100)) ||
          (c.color.brightness !== undefined &&
            (!Number.isFinite(c.color.brightness) ||
              c.color.brightness < -50 ||
              c.color.brightness > 50)) ||
          (c.color.contrast !== undefined &&
            (!Number.isFinite(c.color.contrast) ||
              c.color.contrast < -50 ||
              c.color.contrast > 50)) ||
          (c.color.saturation !== undefined &&
            (!Number.isFinite(c.color.saturation) ||
              c.color.saturation < -100 ||
              c.color.saturation > 100)))) ||
      (c.chromaKey !== undefined &&
        (!c.chromaKey ||
          typeof c.chromaKey !== "object" ||
          typeof c.chromaKey.enabled !== "boolean" ||
          typeof c.chromaKey.color !== "string" ||
          !/^#[0-9a-f]{6}$/i.test(c.chromaKey.color) ||
          !Number.isFinite(c.chromaKey.similarity) ||
          c.chromaKey.similarity < 0.01 ||
          c.chromaKey.similarity > 0.65 ||
          !Number.isFinite(c.chromaKey.blend) ||
          c.chromaKey.blend < 0 ||
          c.chromaKey.blend > 0.45 ||
          (c.chromaKey.despill !== undefined &&
            (!Number.isFinite(c.chromaKey.despill) ||
              c.chromaKey.despill < 0 ||
              c.chromaKey.despill > 1))))
    )
      fail();
    clipIds.add(c.id);
  }
  return p;
}

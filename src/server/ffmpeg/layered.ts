import { buildRender } from "./builder";
import {
  ProjectState,
  dimensions,
  projectDuration,
  clipFrames,
  clipTimelineDuration,
  isVisual,
  normalize,
} from "@/types/timeline";
import { textFilters } from "./text";
import { inputWindow, RenderOptions } from "./input";
import {
  buildFfmpegColorFilter,
  buildFfmpegKeyFilter,
  hasChromaKey,
} from "@/lib/color-filters";
import { buildFfmpegSlideExpr } from "@/lib/transitions";

/** Positioned clips: a finite canvas prevents EOF repeats across intentional gaps. */
export function buildLayeredRender(
  project: ProjectState,
  output: string,
  encoder: string,
  options: RenderOptions = {},
) {
  const p = {
    ...project,
    clips: normalize(project.clips, project.fps, project.magnetic !== false),
  };
  const [w, h] = dimensions[p.aspectRatio],
    duration = projectDuration(p),
    args = ["-y"],
    filters: string[] = [];
  const tracks = [
    ...new Set([
      ...(p.visualTracks ?? ["V1"]),
      ...p.clips.filter((c) => isVisual(c.trackId)).map((c) => c.trackId),
    ]),
  ];
  const clips = [...p.clips].sort(
    (a, b) =>
      tracks.indexOf(a.trackId) - tracks.indexOf(b.trackId) ||
      (p.magnetic !== false && a.trackId === "V1"
        ? b.timelineStart - a.timelineStart || b.order - a.order
        : a.timelineStart - b.timelineStart || a.order - b.order),
  );
  if (!clips.some((c) => isVisual(c.trackId)))
    throw Error("Cần có lớp hình ảnh trước khi xuất.");
  clips.forEach((c) => {
    const a = p.assets.find((a) => a.id === c.assetId)!;
    if (a.type === "image")
      args.push("-loop", "1", "-framerate", String(p.fps));
    args.push(
      ...inputWindow(c, a, options.seekInputs !== false, options.hwDecode === true)
        .args,
    );
  });
  filters.push(
    `color=c=black:s=${w}x${h}:r=${p.fps}:d=${duration},format=yuv420p,settb=AVTB[canvas]`,
  );
  let video = "canvas";
  const baseClips = clips
    .filter((c) => c.trackId === "V1")
    .sort((a, b) => a.order - b.order);
  const useBase =
    baseClips.every(
      (c) => p.assets.find((a) => a.id === c.assetId)?.type !== "image",
    ) &&
    p.magnetic !== false &&
    baseClips.length > 0 &&
    baseClips.every(
      (c) =>
        c.x === undefined &&
        c.y === undefined &&
        c.scale === undefined &&
        !hasChromaKey(c.chromaKey),
    );
  let baseAdded = false;
  const audio: Record<string, string[]> = { V: [], A1: [], A2: [] };
  clips.forEach((c, i) => {
    const asset = p.assets.find((a) => a.id === c.assetId)!,
      d = clipTimelineDuration(c, p.fps);
    const window = inputWindow(c, asset, options.seekInputs !== false);
    if (useBase && c.trackId === "V1") {
      if (baseAdded) return;
      baseAdded = true;
      const baseProject = {
        ...p,
        clips: baseClips,
        assets: p.assets.filter((a) =>
          baseClips.some((c) => c.assetId === a.id),
        ),
        texts: [],
      };
      const base = buildRender(baseProject, output, encoder, options);
      const graph = base.args[base.args.indexOf("-filter_complex") + 1].replace(
        /\[([^\]]+)\]/g,
        (_, label: string) => {
          if (/^\d+:/.test(label)) {
            const [index, kind] = label.split(":");
            return (
              "[" + clips.indexOf(baseClips[Number(index)]) + ":" + kind + "]"
            );
          }
          return "[base_" + label + "]";
        },
      );
      filters.push(graph);
      const videoLabel = base.args[base.args.indexOf("-map") + 1].slice(1, -1);
      filters.push(
        "[base_" +
          videoLabel +
          "]tpad=stop_mode=clone:stop_duration=" +
          Math.max(0, duration - base.duration).toFixed(9) +
          "[base_padded]",
      );
      filters.push(
        "[" +
          video +
          "][base_padded]overlay=eof_action=pass:repeatlast=0[base_layer]",
      );
      video = "base_layer";
      audio.V.push("[base_aout]");
      return;
    }
    if (isVisual(c.trackId)) {
      const track = clips
          .filter((v) => v.trackId === c.trackId)
          .sort((a, b) => a.order - b.order),
        index = track.findIndex((v) => v.id === c.id),
        previous = track[index - 1],
        nextClip = track[index + 1];
      const primary = p.magnetic !== false && c.trackId === "V1",
        out = primary && nextClip ? c.transitionOut.duration : 0;
      const heldDuration =
        primary && !nextClip ? Math.max(d, duration - c.timelineStart) : d;
      const fade =
        out && ["fade", "smoothzoom"].includes(c.transitionOut.type)
          ? `,fade=t=out:st=${d - out}:d=${out}:alpha=1`
          : out && c.transitionOut.type === "fadeblack"
            ? `,fade=t=out:st=${d - out / 2}:d=${1 / p.fps}:alpha=1`
            : "";
      const sw = Math.max(2, Math.round((w * (c.scale ?? 1)) / 2) * 2),
        sh = Math.max(2, Math.round((h * (c.scale ?? 1)) / 2) * 2);
      const fx = `${buildFfmpegColorFilter(c.color)}${buildFfmpegKeyFilter(c.chromaKey)}`;
      const zoom =
        primary && c.transitionOut.type === "smoothzoom"
          ? `,zoompan=z='1+0.04*on/${clipFrames(c, p.fps)}':d=1:s=${sw}x${sh}:fps=${p.fps}`
          : "";
      const frozenVideo = c.freezeAt !== undefined && asset.type !== "image";
      filters.push(
        frozenVideo
          ? `[${i}:v]trim=start=${window.start},setpts=PTS-STARTPTS,trim=end_frame=1,scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh},setsar=1,fps=${p.fps}${fx},format=yuva420p,tpad=stop_mode=clone:stop_duration=${0.2 + heldDuration},trim=end_frame=${Math.round(heldDuration * p.fps)}${zoom}${fade},setpts=N/(${p.fps}*TB)+${c.timelineStart}/TB,settb=AVTB[v${i}]`
          : `[${i}:v]trim=start=${window.start}:end=${window.end},setpts=(PTS-STARTPTS)/${c.speed},${asset.type === "image" ? `format=rgba,scale=${sw}:${sh}:force_original_aspect_ratio=decrease,pad=${sw}:${sh}:(ow-iw)/2:(oh-ih)/2:color=0x00000000` : `scale=${sw}:${sh}:force_original_aspect_ratio=increase,crop=${sw}:${sh}`},setsar=1,fps=${p.fps}${zoom}${fx},format=yuva420p,tpad=stop_mode=clone:stop_duration=${0.1 + heldDuration - d},trim=end_frame=${Math.round(heldDuration * p.fps)}${fade},setpts=N/(${p.fps}*TB)+${c.timelineStart}/TB,settb=AVTB[v${i}]`,
      );
      const next = `layer${i}`;
      const baseX = (w * (c.x ?? 50)) / 100 - sw / 2;
      const baseY = (h * (c.y ?? 50)) / 100 - sh / 2;
      const inDur =
        primary && previous && previous.transitionOut.duration > 0
          ? previous.transitionOut.duration
          : 0;
      const inType = primary && previous ? previous.transitionOut.type : "none";
      const xExpr = buildFfmpegSlideExpr(
        "x",
        baseX,
        w,
        c.timelineStart,
        d,
        c.transitionOut.type,
        out,
        inType,
        inDur,
      );
      const yExpr = buildFfmpegSlideExpr(
        "y",
        baseY,
        h,
        c.timelineStart,
        d,
        c.transitionOut.type,
        out,
        inType,
        inDur,
      );
      filters.push(
        `[${video}][v${i}]overlay=x=${xExpr}:y=${yExpr}:eof_action=pass:repeatlast=0:enable='gte(t,${c.timelineStart})*lt(t,${c.timelineStart + heldDuration})'[${next}]`,
      );
      video = next;
      // Fade through black belongs to V1; higher tracks remain visible.
      if (primary && c.id === track[0].id)
        for (const v of track
          .slice(0, -1)
          .filter(
            (v) =>
              v.transitionOut.type === "fadeblack" &&
              v.transitionOut.duration > 0,
          )) {
          const length = v.transitionOut.duration,
            at = v.timelineStart + clipTimelineDuration(v, p.fps) - length,
            label = `black_${i}_${v.order}`;
          filters.push(
            `color=c=black:s=${w}x${h}:r=${p.fps}:d=${length},format=yuva420p,fade=t=in:st=0:d=${length / 2}:alpha=1,fade=t=out:st=${length / 2}:d=${length / 2}:alpha=1,setpts=PTS+${at}/TB[${label}]`,
          );
          filters.push(
            `[${video}][${label}]overlay=eof_action=pass:repeatlast=0:enable='gte(t,${at})*lt(t,${at + length})'[${label}_out]`,
          );
          video = `${label}_out`;
        }
    }
    if (
      asset.audioChannels &&
      c.freezeAt === undefined &&
      !c.muted &&
      !p.mutedTracks?.includes(c.trackId) &&
      c.volume > 0
    ) {
      const delay = Math.round(c.timelineStart * 1000);
      const track = clips
          .filter((v) => v.trackId === c.trackId)
          .sort((a, b) => a.order - b.order),
        index = track.findIndex((v) => v.id === c.id),
        previous = track[index - 1],
        next = track[index + 1];
      const fadeIn =
        p.magnetic !== false && c.trackId === "V1"
          ? (previous?.transitionOut.duration ?? 0)
          : 0;
      const fadeOut =
        p.magnetic !== false && c.trackId === "V1" && next
          ? c.transitionOut.duration
          : 0;
      filters.push(
        `[${i}:a]atrim=start=${window.start}:end=${window.end},asetpts=PTS-STARTPTS,atempo=${c.speed},aresample=48000,aformat=channel_layouts=stereo,volume=${c.volume},apad,atrim=duration=${d}${fadeIn ? `,afade=t=in:st=0:d=${fadeIn}` : ""}${fadeOut ? `,afade=t=out:st=${d - fadeOut}:d=${fadeOut}` : ""},adelay=${delay}|${delay}[a${i}]`,
      );
      audio[isVisual(c.trackId) ? "V" : c.trackId].push(`[a${i}]`);
    }
  });
  const mixed: string[] = [];
  for (const track of ["V", "A1", "A2"])
    if (audio[track].length) {
      filters.push(
        `${audio[track].join("")}amix=inputs=${audio[track].length}:normalize=0,apad,atrim=duration=${duration}[${track}]`,
      );
      mixed.push(`[${track}]`);
    }
  if (p.autoDuckBGM && audio.A1.length && audio.A2.length) {
    filters.push(
      "[A1]asplit=2[voice][side]",
      String.raw`[side]aeval=if(gt(abs(val(0))\,0.001)\,1\,0)|if(gt(abs(val(1))\,0.001)\,1\,0)[key]`,
      "[A2][key]sidechaincompress=threshold=0.183:ratio=20:attack=10:release=250[ducked]",
    );
    mixed.splice(mixed.indexOf("[A1]"), 1, "[voice]");
    mixed.splice(mixed.indexOf("[A2]"), 1, "[ducked]");
  }
  if (mixed.length)
    filters.push(
      `${mixed.join("")}amix=inputs=${mixed.length}:normalize=0,alimiter=limit=0.95,apad[aout]`,
    );
  else if (options.concatCompatible)
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${duration}[aout]`);
  const final = textFilters(p, video, filters);
  args.push(
    "-filter_complex_threads",
    "1",
    "-filter_complex",
    filters.join(";"),
    "-map",
    `[${final}]`,
  );
  if (mixed.length || options.concatCompatible)
    args.push(
      "-map",
      "[aout]",
      "-c:a",
      "aac",
      "-b:a",
      "192k",
      "-ar",
      "48000",
      "-ac",
      "2",
    );
  args.push(
    "-c:v",
    encoder,
    ...(encoder === "libx264"
      ? ["-preset", "veryfast", "-crf", "20"]
      : encoder === "h264_nvenc"
        ? ["-preset", "p4", "-cq", "20"]
        : ["-b:v", "8M"]),
    ...(options.concatCompatible
      ? ["-r", String(p.fps), "-video_track_timescale", "90000"]
      : []),
    "-pix_fmt",
    "yuv420p",
    "-t",
    String(duration),
    "-movflags",
    "+faststart",
    "-progress",
    "pipe:1",
    "-nostats",
    output,
  );
  return { args, duration };
}

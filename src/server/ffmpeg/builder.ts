import { buildLayeredRender } from "./layered";
import {
  ProjectState,
  normalize,
  clipDuration,
  dimensions,
  projectDuration,
  clipFrames,
  clipTimelineDuration,
} from "@/types/timeline";
import { textFilters } from "./text";
import { inputWindow, RenderOptions } from "./input";
import { buildFfmpegColorFilter, hasChromaKey } from "@/lib/color-filters";
export function buildRender(
  project: ProjectState,
  output: string,
  encoder = "libx264",
  options: RenderOptions = {},
) {
  if (
    project.assets.some((a) => a.type === "image") ||
    project.magnetic === false ||
    project.clips.some(
      (c) =>
        c.trackId === "V2" ||
        c.trackId === "V3" ||
        c.x !== undefined ||
        c.y !== undefined ||
        c.scale !== undefined ||
        hasChromaKey(c.chromaKey),
    )
  )
    return buildLayeredRender(project, output, encoder, options);
  const p = { ...project, clips: normalize(project.clips, project.fps) },
    clips = p.clips,
    visual = clips.filter((c) => c.trackId === "V1");
  if (!visual.length) throw new Error("Add a video clip before exporting");
  const [w, h] = dimensions[p.aspectRatio],
    args: string[] = ["-y"],
    filters: string[] = [];
  clips.forEach((c) => {
    const a = p.assets.find((a) => a.id === c.assetId);
    if (!a) throw new Error("Missing asset");
    args.push(
      ...inputWindow(c, a, options.seekInputs !== false, options.hwDecode === true)
        .args,
    );
  });
  const audio: Record<string, string[]> = { V1: [], A1: [], A2: [] };
  clips.forEach((c, i) => {
    const a = p.assets.find((a) => a.id === c.assetId)!;
    const d = clipTimelineDuration(c, p.fps);
    const window = inputWindow(c, a, options.seekInputs !== false);
    if (c.trackId === "V1") {
      const frames = clipFrames(c, p.fps);
      const zoom =
        c.transitionOut.type === "smoothzoom"
          ? `,zoompan=z='1+0.04*on/${frames}':d=1:s=${w}x${h}:fps=${p.fps}`
          : "";
      filters.push(
        c.freezeAt !== undefined
          ? `[${i}:v]trim=start=${window.start},setpts=PTS-STARTPTS,trim=end_frame=1,scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${p.fps}${buildFfmpegColorFilter(c.color)},format=yuv420p,tpad=stop_mode=clone:stop_duration=${d + 0.2},trim=end_frame=${frames}${zoom},setpts=N/(${p.fps}*TB),settb=AVTB[v${i}]`
          : `[${i}:v]trim=start=${window.start}:end=${window.end},setpts=(PTS-STARTPTS)/${c.speed},scale=${w}:${h}:force_original_aspect_ratio=increase,crop=${w}:${h},setsar=1,fps=${p.fps}${buildFfmpegColorFilter(c.color)},format=yuv420p${zoom},tpad=stop_mode=clone:stop_duration=0.1,trim=end_frame=${frames},setpts=N/(${p.fps}*TB),settb=AVTB[v${i}]`,
      );
    }
    if (a.audioChannels && c.freezeAt === undefined) {
      const delay = c.trackId === "V1" ? 0 : Math.round(c.timelineStart * 1000);
      filters.push(
        `[${i}:a]atrim=start=${window.start}:end=${window.end},asetpts=PTS-STARTPTS,atempo=${c.speed},aresample=48000,aformat=channel_layouts=stereo,volume=${c.muted || p.mutedTracks?.includes(c.trackId) ? 0 : c.volume},apad,atrim=duration=${d},adelay=${delay}|${delay}[a${i}]`,
      );
      audio[c.trackId].push(`[a${i}]`);
    } else if (c.trackId === "V1") {
      filters.push(`anullsrc=r=48000:cl=stereo,atrim=duration=${d}[a${i}]`);
      audio.V1.push(`[a${i}]`);
    }
  });
  let video = `v${clips.indexOf(visual[0])}`,
    elapsed = clipTimelineDuration(visual[0], p.fps);
  visual.slice(1).forEach((c, n) => {
    const prev = visual[n],
      next = `v${clips.indexOf(c)}`,
      out = `joined${n}`,
      t = prev.transitionOut;
    if (t.type !== "none" && t.duration > 0) {
      const transition = t.type === "smoothzoom" ? "fade" : t.type;
      filters.push(
        `[${video}][${next}]xfade=transition=${transition}:duration=${t.duration}:offset=${elapsed - t.duration},fps=${p.fps},settb=AVTB[${out}]`,
      );
      elapsed += clipTimelineDuration(c, p.fps) - t.duration;
    } else {
      filters.push(
        `[${video}][${next}]concat=n=2:v=1:a=0,fps=${p.fps},settb=AVTB[${out}]`,
      );
      elapsed += clipTimelineDuration(c, p.fps);
    }
    video = out;
  });
  const mixed: string[] = [];
  let visualAudio = audio.V1[0];
  visual.slice(1).forEach((_, i) => {
    const t = visual[i].transitionOut,
      output = `va${i}`;
    filters.push(
      `${visualAudio}${audio.V1[i + 1]}${t.duration > 0 ? `acrossfade=d=${t.duration}:c1=tri:c2=tri` : "concat=n=2:v=0:a=1"}[${output}]`,
    );
    visualAudio = `[${output}]`;
  });
  filters.push(`${visualAudio}anull[V1]`);
  mixed.push("[V1]");
  const totalDuration = projectDuration(p);
  for (const track of ["A1", "A2"]) {
    if (audio[track].length) {
      filters.push(
        `${audio[track].join("")}amix=inputs=${audio[track].length}:normalize=0,apad,atrim=duration=${totalDuration}[${track}]`,
      );
      mixed.push(`[${track}]`);
    }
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
  filters.push(
    `[${video}]tpad=stop_mode=clone:stop_duration=${Math.max(0, projectDuration(p) - elapsed).toFixed(9)}[vout]`,
  );
  const finalVideo = textFilters(p, "vout", filters);
  args.push(
    "-filter_complex_threads",
    "1",
    "-filter_complex",
    filters.join(";"),
    "-map",
    `[${finalVideo}]`,
  );
  if (mixed.length)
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
    String(projectDuration(p)),
    "-movflags",
    "+faststart",
    "-progress",
    "pipe:1",
    "-nostats",
    output,
  );
  return { args, duration: projectDuration(p) };
}

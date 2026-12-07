import type { MediaAsset, TimelineClip } from "@/types/timeline";

/** Seek near deep trims, retaining two seconds of decoder/audio preroll. */
export interface RenderOptions {
  seekInputs?: boolean;
  hwDecode?: boolean;
  concatCompatible?: boolean;
}
export function inputWindow(
  clip: TimelineClip,
  asset: MediaAsset,
  seekInputs = true,
  hwDecode = false,
) {
  const anchor =
    clip.freezeAt !== undefined
      ? Math.min(clip.freezeAt, Math.max(0, asset.duration - 0.05))
      : clip.sourceStart;
  const seek =
    !seekInputs || asset.type === "image"
      ? 0
      : Math.max(0, Math.floor(anchor - 2));
  const hwArgs = hwDecode && asset.type === "video" ? ["-hwaccel", "auto"] : [];
  return {
    args: [
      ...hwArgs,
      ...(seek ? ["-ss", String(seek)] : []),
      "-i",
      asset.localPath,
    ],
    start: Number((anchor - seek).toFixed(9)),
    end: Number(
      (clip.freezeAt !== undefined
        ? anchor + 0.5 - seek
        : clip.sourceEnd - seek
      ).toFixed(9),
    ),
  };
}

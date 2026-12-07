"use client";
import { useMemo, useState } from "react";
import {
  AbsoluteFill,
  Sequence,
  OffthreadVideo,
  Audio,
  useCurrentFrame,
  interpolate,
  Img,
  Freeze,
} from "remotion";
import {
  ProjectState,
  TimelineClip,
  clipDuration,
  clipFrames,
  clipTimelineDuration,
  projectDuration,
  dimensions,
  isVisual,
} from "@/types/timeline";
import { wrapText, textFont } from "@/lib/text";
import {
  buildSvgColorMatrix,
  hasChromaKey,
  hasColorAdjust,
} from "@/lib/color-filters";
import { slideShiftPercent } from "@/lib/transitions";
import ChromaKeyMedia from "./chroma-key-media";
const url = (p: string) => `/api/media/stream?path=${encodeURIComponent(p)}`;
function Visual({
  clip,
  project,
  proxyUrls,
}: {
  clip: TimelineClip;
  project: ProjectState;
  proxyUrls?: Record<string, string>;
}) {
  const frame = useCurrentFrame(),
    asset = project.assets.find((a) => a.id === clip.assetId)!;
  const [failedProxy, setFailedProxy] = useState<string>();
  const proxySource = proxyUrls?.[asset.localPath];
  const visuals = useMemo(
      () =>
        project.clips
          .filter((c) => c.trackId === clip.trackId)
          .sort(
            (a, b) => a.timelineStart - b.timelineStart || a.order - b.order,
          ),
      [project.clips, clip.trackId],
    ),
    index = visuals.findIndex((c) => c.id === clip.id),
    previous = visuals[index - 1],
    hasNext = !!visuals[index + 1];
  const frames = clipFrames(clip, project.fps),
    out = Math.max(1, Math.round(clip.transitionOut.duration * project.fps)),
    t = interpolate(frame, [frames - out, frames], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
  const outgoing =
    project.magnetic !== false && clip.trackId === "V1" && hasNext ? t : 0;
  const inFrames = Math.max(
    1,
    Math.round((previous?.transitionOut.duration ?? 0) * project.fps),
  );
  const fadeIn =
    project.magnetic !== false &&
    clip.trackId === "V1" &&
    previous &&
    previous.transitionOut.type !== "none" &&
    previous.transitionOut.duration > 0
      ? Math.min(1, frame / inFrames)
      : 1;
  const slideShift = slideShiftPercent(
    project.magnetic !== false && clip.trackId === "V1" && hasNext
      ? clip.transitionOut.type
      : "none",
    outgoing,
    project.magnetic !== false && clip.trackId === "V1" && previous
      ? previous.transitionOut.type
      : "none",
    fadeIn,
  );
  const transforms: string[] = [];
  if (slideShift.x !== 0 || slideShift.y !== 0) {
    transforms.push(`translate(${slideShift.x}%, ${slideShift.y}%)`);
  }
  if (clip.transitionOut.type === "smoothzoom") {
    transforms.push(`scale(${1 + (frame / frames) * 0.04})`);
  }
  const hasColor = hasColorAdjust(clip.color);
  const hasKey = hasChromaKey(clip.chromaKey);
  const filterId = `vibe-color-${clip.id.replace(/[^a-zA-Z0-9_-]/g, "")}`;
  const svgMatrix = hasColor && !hasKey ? buildSvgColorMatrix(clip.color) : null;
  const isFrozen = clip.freezeAt !== undefined && asset.type === "video";
  const freezeFrame = isFrozen
    ? Math.max(
        0,
        Math.min(
          Math.max(0, Math.floor(asset.duration * project.fps) - 1),
          Math.round(clip.freezeAt! * project.fps),
        ),
      )
    : 0;
  const mediaNode =
    asset.type === "image" ? (
      <Img
        src={url(asset.localPath)}
        style={{
          width: "100%",
          height: "100%",
          objectFit: "contain",
          position: "absolute",
          zIndex: 1,
        }}
      />
    ) : (
      <Freeze frame={isFrozen ? 0 : frames - 1} active={isFrozen || frame >= frames}>
        <OffthreadVideo
          src={
            proxySource && proxySource !== failedProxy
              ? proxySource
              : url(asset.localPath)
          }
          onError={() => {
            if (proxySource) setFailedProxy(proxySource);
          }}
          trimBefore={
            isFrozen ? freezeFrame : Math.round(clip.sourceStart * project.fps)
          }
          durationInFrames={
            isFrozen
              ? 2
              : Math.max(
                  1,
                  Math.ceil((clip.sourceEnd - clip.sourceStart) * project.fps),
                )
          }
          pauseWhenBuffering
          acceptableTimeShiftInSeconds={0.25}
          playbackRate={isFrozen ? 1 : clip.speed}
          muted={isFrozen || undefined}
          volume={
            isFrozen || frame < 0 || frame >= frames
              ? 0
              : (clip.muted || project.mutedTracks?.includes(clip.trackId)
                  ? 0
                  : clip.volume) *
                fadeIn *
                (hasNext && clip.transitionOut.duration ? 1 - t : 1)
          }
          style={{
            position: "absolute",
            inset: 0,
            zIndex: 1,
            width: "100%",
            height: "100%",
            objectFit: "cover",
          }}
        />
      </Freeze>
    );
  return (
    <AbsoluteFill
      style={{
        overflow: "hidden",
        opacity: ["fade", "smoothzoom"].includes(clip.transitionOut.type)
          ? 1 - outgoing
          : clip.transitionOut.type === "fadeblack" && outgoing > 0.5
            ? 0
            : 1,
        transform: transforms.length ? transforms.join(" ") : undefined,
      }}
    >
      {svgMatrix && (
        <svg
          width="0"
          height="0"
          aria-hidden="true"
          style={{ position: "absolute", pointerEvents: "none" }}
        >
          <defs>
            <filter id={filterId} colorInterpolationFilters="sRGB">
              <feColorMatrix type="matrix" values={svgMatrix.matrix} />
              <feColorMatrix
                type="saturate"
                values={String(svgMatrix.saturation)}
              />
            </filter>
          </defs>
        </svg>
      )}
      <AbsoluteFill
        data-clip-fx={clip.id}
        style={{
          left: `${(clip.x ?? 50) - 50}%`,
          top: `${(clip.y ?? 50) - 50}%`,
          transform: `scale(${clip.scale ?? 1})`,
          filter: svgMatrix ? `url(#${filterId})` : undefined,
        }}
      >
        {hasKey && clip.chromaKey ? (
          <ChromaKeyMedia
            frame={frame}
            color={clip.color}
            chromaKey={clip.chromaKey}
            fit={asset.type === "image" ? "contain" : "cover"}
          >
            {mediaNode}
          </ChromaKeyMedia>
        ) : (
          mediaNode
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  );
}
export function Composition({
  project,
  previewMode = "smooth",
  proxyUrls,
}: {
  project: ProjectState;
  previewMode?: "smooth" | "precise" | "economy";
  proxyUrls?: Record<string, string>;
}) {
  const frame = useCurrentFrame(),
    voice = useMemo(
      () =>
        project.clips.filter(
          (c) =>
            c.trackId === "A1" &&
            !c.muted &&
            !project.mutedTracks?.includes("A1") &&
            c.volume > 0,
        ),
      [project.clips, project.mutedTracks],
    ),
    duck =
      project.autoDuckBGM &&
      voice.some(
        (c) =>
          frame >= c.timelineStart * project.fps &&
          frame <
            (c.timelineStart + clipTimelineDuration(c, project.fps)) *
              project.fps,
      );
  const fadeblack =
    project.magnetic === false
      ? undefined
      : project.clips.find(
          (c) =>
            c.trackId === "V1" &&
            c.transitionOut.type === "fadeblack" &&
            project.clips.some(
              (n) => n.trackId === "V1" && n.order === c.order + 1,
            ) &&
            frame >=
              (c.timelineStart +
                clipTimelineDuration(c, project.fps) -
                c.transitionOut.duration) *
                project.fps &&
            frame <
              (c.timelineStart + clipTimelineDuration(c, project.fps)) *
                project.fps,
        );
  const blackProgress = fadeblack
    ? (frame / project.fps -
        fadeblack.timelineStart -
        clipTimelineDuration(fadeblack, project.fps) +
        fadeblack.transitionOut.duration) /
      fadeblack.transitionOut.duration
    : 0;
  const visualTracks = useMemo(
    () => [
      ...new Set([
        ...(project.visualTracks ?? ["V1"]),
        ...project.clips
          .filter((c) => isVisual(c.trackId))
          .map((c) => c.trackId),
      ]),
    ],
    [project.visualTracks, project.clips],
  );
  const trackClips = useMemo(
    () =>
      new Map(
        visualTracks.map((track) => [
          track,
          project.clips
            .filter((c) => c.trackId === track)
            .sort(
              (a, b) => a.timelineStart - b.timelineStart || a.order - b.order,
            ),
        ]),
      ),
    [visualTracks, project.clips],
  );
  const duration = useMemo(() => projectDuration(project), [project]);
  const baseCount = trackClips.get("V1")?.length ?? 0;
  return (
    <AbsoluteFill style={{ background: "black" }}>
      {visualTracks.map((track, layerIndex) => (
        <AbsoluteFill key={track} style={{ zIndex: layerIndex }}>
          {track === "V1" && fadeblack && (
            <AbsoluteFill
              style={{
                background: "black",
                opacity: 1 - Math.abs(blackProgress * 2 - 1),
                zIndex: 200,
              }}
            />
          )}
          {trackClips.get(track)!.map((c) => {
            const isTransitioning =
              project.magnetic !== false &&
              track === "V1" &&
              c.transitionOut.type !== "none" &&
              c.transitionOut.type !== "fadeblack" &&
              c.transitionOut.duration > 0;
            const cFrames = clipFrames(c, project.fps);
            const cStartFrame = Math.round(c.timelineStart * project.fps);
            const transitionFrames = Math.round(
              c.transitionOut.duration * project.fps,
            );
            const inTransitionWindow =
              isTransitioning &&
              frame >= cStartFrame + cFrames - transitionFrames &&
              frame < cStartFrame + cFrames;

            return (
              <Sequence
                key={c.id}
                from={cStartFrame}
                durationInFrames={
                  project.magnetic !== false &&
                  c.trackId === "V1" &&
                  c.order === baseCount - 1
                    ? Math.max(
                        cFrames,
                        Math.round((duration - c.timelineStart) * project.fps),
                      )
                    : cFrames
                }
                premountFor={Math.round(
                  project.fps * (previewMode === "economy" ? 0.5 : 3),
                )}
                postmountFor={Math.round(project.fps * 0.3)}
                styleWhilePostmounted={{ opacity: 1 }}
                style={{
                  zIndex: inTransitionWindow ? 100 : c.order + 1,
                }}
              >
                <Visual clip={c} project={project} proxyUrls={proxyUrls} />
              </Sequence>
            );
          })}
        </AbsoluteFill>
      ))}
      {project.clips
        .filter((c) => !isVisual(c.trackId))
        .map((c) => {
          const a = project.assets.find((a) => a.id === c.assetId)!;
          return (
            <Sequence
              key={c.id}
              from={Math.round(c.timelineStart * project.fps)}
              durationInFrames={Math.max(
                1,
                Math.ceil(clipTimelineDuration(c, project.fps) * project.fps),
              )}
              premountFor={Math.round(
                project.fps * (previewMode === "economy" ? 0.5 : 3),
              )}
              postmountFor={Math.round(project.fps * 0.3)}
            >
              <Audio
                pauseWhenBuffering
                src={url(a.localPath)}
                startFrom={Math.round(c.sourceStart * project.fps)}
                endAt={Math.round(c.sourceEnd * project.fps)}
                playbackRate={c.speed}
                volume={
                  (c.muted || project.mutedTracks?.includes(c.trackId)
                    ? 0
                    : c.volume) * (c.trackId === "A2" && duck ? 0.2 : 1)
                }
              />
            </Sequence>
          );
        })}
      {(project.texts ?? [])
        .filter(
          (t) =>
            frame >= Math.round(t.start * project.fps) &&
            frame < Math.round(t.end * project.fps),
        )
        .map((t) => (
          <div
            key={t.id}
            style={{
              position: "absolute",
              left: t.x + "%",
              top: t.y + "%",
              transform: "translate(-50%,-50%)",
              fontFamily: textFont(t),
              fontSize: t.fontSize,
              fontWeight: t.bold ? 700 : 400,
              color: t.color,
              background: t.background
                ? (t.backgroundColor ?? "rgba(0,0,0,.55)")
                : undefined,
              padding: t.background ? "10px 14px" : 0,
              lineHeight: 1.15,
              whiteSpace: "pre",
              textAlign: "center",
              textShadow: "0 1px 2px #0009",
              zIndex: 1000,
            }}
          >
            {wrapText(t.text, t.fontSize, dimensions[project.aspectRatio][0])}
          </div>
        ))}
    </AbsoluteFill>
  );
}

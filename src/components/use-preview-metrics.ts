"use client";
import { useEffect, useState } from "react";
import { createFrameClock } from "@/lib/frame-clock";
import { percentile } from "@/lib/performance";
import type { PreviewMetrics } from "@/types/performance";

export function usePreviewMetrics(
  clock: ReturnType<typeof createFrameClock>,
  playing: boolean,
) {
  const [metrics, setMetrics] = useState<PreviewMetrics>({
    intervalSeconds: 0,
    clockFps: null,
    uiP95Ms: null,
    decodedFrames: null,
    droppedFrames: null,
    samples: 0,
    playing,
  });
  useEffect(() => {
    let raf = 0,
      last = performance.now(),
      sampledAt = last,
      updates = 0,
      samples = 0;
    const intervals: number[] = [];
    const previous = new WeakMap<
      HTMLVideoElement,
      { total: number; dropped: number }
    >();
    const videos = () =>
      Array.from(document.querySelectorAll<HTMLVideoElement>(".preview video"));
    for (const video of videos())
      if (video.getVideoPlaybackQuality) {
        const quality = video.getVideoPlaybackQuality();
        previous.set(video, {
          total: quality.totalVideoFrames,
          dropped: quality.droppedVideoFrames,
        });
      }
    const tick = (now: number) => {
      if (!document.hidden) intervals.push(now - last);
      if (intervals.length > 600) intervals.shift();
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    const visibility = () => {
      last = sampledAt = performance.now();
      updates = 0;
      intervals.length = 0;
      for (const video of videos())
        if (video.getVideoPlaybackQuality) {
          const quality = video.getVideoPlaybackQuality();
          previous.set(video, {
            total: quality.totalVideoFrames,
            dropped: quality.droppedVideoFrames,
          });
        }
    };
    document.addEventListener("visibilitychange", visibility);
    const stop = clock.subscribe(() => {
      if (playing && !document.hidden) updates++;
    });
    const timer = setInterval(() => {
      const now = performance.now(),
        elapsed = now - sampledAt;
      sampledAt = now;
      if (document.hidden) {
        updates = 0;
        intervals.length = 0;
        return;
      }
      let decoded = 0,
        dropped = 0,
        readable = false;
      for (const video of videos())
        if (video.getVideoPlaybackQuality) {
          const quality = video.getVideoPlaybackQuality(),
            before = previous.get(video);
          previous.set(video, {
            total: quality.totalVideoFrames,
            dropped: quality.droppedVideoFrames,
          });
          if (before && playing && !video.paused) {
            readable = true;
            const missed = Math.max(
              0,
              quality.droppedVideoFrames - before.dropped,
            );
            dropped += missed;
            decoded += Math.max(
              0,
              quality.totalVideoFrames - before.total - missed,
            );
          }
        }
      setMetrics({
        intervalSeconds: elapsed / 1000,
        clockFps: playing ? (updates * 1000) / elapsed : null,
        uiP95Ms: percentile(intervals, 0.95),
        decodedFrames: readable ? decoded : null,
        droppedFrames: readable ? dropped : null,
        samples: ++samples,
        playing,
      });
      updates = 0;
      intervals.length = 0;
    }, 1000);
    return () => {
      cancelAnimationFrame(raf);
      clearInterval(timer);
      stop();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [clock, playing]);
  return metrics;
}

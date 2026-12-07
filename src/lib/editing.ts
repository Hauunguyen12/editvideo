import type { TimelineClip } from "@/types/timeline";
export interface SoundData {
  step: number;
  duration: number;
  peaks: number[];
  rms: number[];
  hasAudio: boolean;
}
export interface TimeRange {
  start: number;
  end: number;
}
export function detectSilences(
  data: SoundData,
  start: number,
  end: number,
  db = -35,
  minDuration = 0.35,
  padding = 0.08,
): TimeRange[] {
  if (!data.hasAudio) return [];
  const threshold = Math.pow(10, db / 20),
    ranges: TimeRange[] = [];
  let began: number | null = null;
  const first = Math.max(0, Math.floor(start / data.step)),
    last = Math.min(data.rms.length, Math.ceil(end / data.step));
  const finish = (at: number) => {
    if (began === null) return;
    const a = Math.max(start, began),
      b = Math.min(end, at);
    if (b - a >= minDuration && b - a > padding * 2 + 0.02)
      ranges.push({
        start: Math.min(b, a + padding),
        end: Math.max(a, b - padding),
      });
    began = null;
  };
  for (let i = first; i < last; i++) {
    if (data.rms[i] < threshold) {
      if (began === null) began = i * data.step;
    } else finish(i * data.step);
  }
  finish(Math.min(end, last * data.step));
  return ranges;
}
export function keepRanges(
  start: number,
  end: number,
  cuts: TimeRange[],
): TimeRange[] {
  let cursor = start;
  const result: TimeRange[] = [];
  for (const c of [...cuts].sort((a, b) => a.start - b.start)) {
    const a = Math.max(start, Math.min(end, c.start)),
      b = Math.max(a, Math.min(end, c.end));
    if (b <= cursor) continue;
    if (a - cursor >= 0.05) result.push({ start: cursor, end: a });
    cursor = Math.max(cursor, b);
  }
  if (end - cursor >= 0.05) result.push({ start: cursor, end });
  return result;
}
export function selectedClips(
  clips: TimelineClip[],
  ids: string[],
  fallback: string | null,
) {
  const selected = new Set(ids.length ? ids : fallback ? [fallback] : []);
  return clips.filter((c) => selected.has(c.id));
}

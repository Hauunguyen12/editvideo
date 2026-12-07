export function inTimelineViewport(
  start: number,
  duration: number,
  scale: number,
  viewport: { left: number; width: number },
  overscan = 240,
) {
  return (
    start * scale <= viewport.left + viewport.width + overscan &&
    (start + duration) * scale >= viewport.left - overscan
  );
}

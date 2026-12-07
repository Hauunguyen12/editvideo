export function adjacentEdit(
  points: number[],
  time: number,
  direction: -1 | 1,
  fps: number,
) {
  const ordered = [
    ...new Set(points.map((t) => Math.round(t * fps) / fps)),
  ].sort((a, b) => a - b);
  const epsilon = 0.5 / fps;
  return direction === 1
    ? (ordered.find((t) => t > time + epsilon) ?? time)
    : (ordered.findLast((t) => t < time - epsilon) ?? time);
}

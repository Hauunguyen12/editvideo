export function median(values: number[]) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b),
    middle = Math.floor(sorted.length / 2);
  return sorted.length % 2
    ? sorted[middle]
    : (sorted[middle - 1] + sorted[middle]) / 2;
}
export function percentile(values: number[], fraction: number) {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[
    Math.max(
      0,
      Math.min(sorted.length - 1, Math.ceil(fraction * sorted.length) - 1),
    )
  ];
}
export function numericAverage(values: Array<number | null>) {
  const available = values.filter(
    (v): v is number => v !== null && Number.isFinite(v),
  );
  return available.length
    ? available.reduce((sum, value) => sum + value, 0) / available.length
    : null;
}
export function numericMax(values: Array<number | null>) {
  const available = values.filter(
    (v): v is number => v !== null && Number.isFinite(v),
  );
  return available.length ? Math.max(...available) : null;
}

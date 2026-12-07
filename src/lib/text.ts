import type { TextOverlay } from "@/types/timeline";
export function wrapText(text: string, size: number, width: number) {
  const limit = Math.max(6, Math.floor((width * 0.88) / (size * 0.57)));
  return text
    .split("\n")
    .flatMap((line) => {
      const words = line.split(/\s+/);
      const lines: string[] = [];
      let current = "";
      for (const word of words) {
        if ((current + " " + word).trim().length > limit && current) {
          lines.push(current);
          current = word;
        } else current = (current + " " + word).trim();
      }
      lines.push(current);
      return lines;
    })
    .join("\n");
}
export const textFont = (t: TextOverlay) =>
  t.font === "serif"
    ? "Georgia, serif"
    : t.font === "mono"
      ? "monospace"
      : "Arial, sans-serif";

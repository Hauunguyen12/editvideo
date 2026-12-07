import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync, copyFileSync } from "node:fs";
import path from "node:path";
import { storage } from "../db";
import { ProjectState, dimensions } from "@/types/timeline";
import { wrapText } from "@/lib/text";
export function textFilters(p: ProjectState, input: string, filters: string[]) {
  let label = input;
  const [width] = dimensions[p.aspectRatio];
  for (const [i, t] of (p.texts ?? []).entries()) {
    if (!t.text.trim()) continue;
    const dir = path.join(storage, "cache");
    mkdirSync(dir, { recursive: true });
    const content = wrapText(t.text, t.fontSize, width),
      hash = createHash("sha256").update(content).digest("hex"),
      file = path.join(dir, hash + ".txt");
    if (!existsSync(file)) writeFileSync(file, content, "utf8");
    const names =
      t.font === "serif"
        ? t.bold
          ? "georgiab.ttf"
          : "georgia.ttf"
        : t.font === "mono"
          ? t.bold
            ? "consolab.ttf"
            : "consola.ttf"
          : t.bold
            ? "arialbd.ttf"
            : "arial.ttf";
    const source =
      process.platform === "win32"
        ? path.join(process.env.WINDIR ?? "C:/Windows", "Fonts", names)
        : "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf";
    const font = path.join(dir, names);
    if (!existsSync(font)) copyFileSync(source, font);
    const escape = (value: string) =>
      path
        .relative(process.cwd(), value)
        .replaceAll("\\", "/")
        .replaceAll("'", "\\'");
    const out = `text${i}`;
    filters.push(
      `[${label}]drawtext=fontfile='${escape(font)}':textfile='${escape(file)}':expansion=none:fontsize=${t.fontSize}:fontcolor=${t.color.replace("#", "0x")}:x=w*${t.x / 100}-text_w/2:y=h*${t.y / 100}-text_h/2:line_spacing=${Math.round(t.fontSize * 0.15)}:borderw=1:bordercolor=black@0.6${t.background ? `:box=1:boxcolor=${t.backgroundColor ? t.backgroundColor.replace("#", "0x") : "black@0.55"}:boxborderw=14` : ""}:enable='gte(t,${t.start})*lt(t,${t.end})'[${out}]`,
    );
    label = out;
  }
  return label;
}

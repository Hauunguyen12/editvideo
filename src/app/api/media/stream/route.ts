import { NextRequest } from "next/server";
import { stat } from "node:fs/promises";
import { fileBody } from "@/server/file-stream";
import path from "node:path";
import { allowedMedia } from "@/server/db";
import { guard, error } from "@/server/local";
import { cachedProxy } from "@/server/proxy";
export const runtime = "nodejs";
export async function GET(r: NextRequest) {
  try {
    guard(r);
    let p = path.resolve(r.nextUrl.searchParams.get("path") ?? "");
    if (!allowedMedia(p))
      return new Response("Media not registered", { status: 403 });
    if (r.nextUrl.searchParams.get("proxy") === "1") p = await cachedProxy(p);
    const { size } = await stat(p);
    const range = r.headers.get("range");
    let start = 0,
      end = size - 1;
    if (range) {
      const m = /^bytes=(\d*)-(\d*)$/.exec(range);
      if (!m)
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${size}` },
        });
      if (!m[1]) {
        start = Math.max(0, size - Number(m[2]));
      } else {
        start = Number(m[1]);
        end = m[2] ? Math.min(Number(m[2]), size - 1) : end;
      }
      if (start > end || start >= size)
        return new Response(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${size}` },
        });
    }
    const ext = path.extname(p).toLowerCase();
    const mime: Record<string, string> = {
      ".png": "image/png",
      ".jpg": "image/jpeg",
      ".jpeg": "image/jpeg",
      ".webp": "image/webp",
      ".bmp": "image/bmp",
      ".mp4": "video/mp4",
      ".mov": "video/quicktime",
      ".webm": "video/webm",
      ".mp3": "audio/mpeg",
      ".wav": "audio/wav",
      ".m4a": "audio/mp4",
      ".ogg": "audio/ogg",
    };
    const headers: Record<string, string> = {
      "Content-Type": mime[ext] ?? "application/octet-stream",
      "Content-Length": String(end - start + 1),
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
    };
    if (range) headers["Content-Range"] = `bytes ${start}-${end}/${size}`;
    return new Response(fileBody(p, { start, end, signal: r.signal }), {
      status: range ? 206 : 200,
      headers,
    });
  } catch (e) {
    return error(e);
  }
}

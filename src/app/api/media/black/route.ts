import { NextRequest } from "next/server";
import path from "node:path";
import { guard, error } from "@/server/local";
import { allowedMedia } from "@/server/db";
import { command } from "@/server/media";

export const runtime = "nodejs";

export async function POST(req: NextRequest) {
  try {
    guard(req);
    const { file, start, end } = await req.json();
    if (typeof file !== "string" || !path.isAbsolute(file) ||
        typeof start !== "number" || typeof end !== "number" ||
        !Number.isFinite(start) || !Number.isFinite(end) ||
        start < 0 || end <= start || end - start > 2)
      throw new Error("Vùng quét không hợp lệ.");
    const input = path.resolve(file);
    if (!allowedMedia(input)) throw new Error("Video chưa được đăng ký.");
    const log = await command("ffmpeg", [
      "-nostdin", "-hide_banner", "-nostats", "-loglevel", "info",
      "-ss", String(start), "-t", String(end - start), "-i", input,
      "-map", "0:v:0", "-an", "-sn",
      "-vf", "scale=160:-2,tpad=stop=1:color=white,blackdetect=d=0:pic_th=0.99:pix_th=0.06",
      "-f", "null", "-",
    ], "interactive", true);
    return Response.json([...log.matchAll(/black_start:([\d.e+-]+)\s+black_end:([\d.e+-]+)/g)]
      .map((m) => ({ start: start + Number(m[1]), end: start + Number(m[2]) })));
  } catch (e) {
    return error(e);
  }
}

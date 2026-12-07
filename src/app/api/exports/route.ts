import { NextRequest } from "next/server";
import { stat } from "node:fs/promises";
import { fileBody } from "@/server/file-stream";
import { guard, error } from "@/server/local";
import path from "node:path";
import { storage } from "@/server/db";
export async function GET(r: NextRequest) {
  const file = r.nextUrl.searchParams.get("file");
  if (!file || path.basename(file) !== file || !file.endsWith(".mp4"))
    return new Response(null, { status: 400 });
  try {
    guard(r);
    const fullPath = path.join(storage, "exports", file),
      info = await stat(fullPath);
    return new Response(fileBody(fullPath, { signal: r.signal }), {
      headers: {
        "Content-Type": "video/mp4",
        "Content-Length": String(info.size),
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(file)}`,
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}

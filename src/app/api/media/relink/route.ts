import { isVisual } from "@/types/timeline";
import { NextRequest } from "next/server";
import { stat } from "node:fs/promises";
import { checkpointProject, getProject, saveProject } from "@/server/db";
import { probe } from "@/server/media";
import { guard, error } from "@/server/local";
export const runtime = "nodejs";
export async function GET(r: NextRequest) {
  try {
    guard(r);
    const p = getProject(r.nextUrl.searchParams.get("id") ?? "");
    if (!p) throw Error("Không tìm thấy dự án.");
    return Response.json(
      await Promise.all(
        p.assets.map(async (a) => {
          let available = false;
          try {
            available = (await stat(a.localPath)).isFile();
          } catch {}
          return { id: a.id, name: a.name, path: a.localPath, available };
        }),
      ),
    );
  } catch (e) {
    return error(e);
  }
}
export async function POST(r: NextRequest) {
  try {
    guard(r);
    const { projectId, assetId, path } = await r.json();
    const p = getProject(projectId),
      old = p?.assets.find((a) => a.id === assetId);
    if (!p || !old) throw Error("Không tìm thấy tư liệu.");
    if (typeof path !== "string") throw Error("Chọn đường dẫn file gốc.");
    const next = await probe(path);
    if (next.type !== old.type)
      throw Error("File thay thế phải cùng loại video/ảnh/âm thanh.");
    const clips = p.clips.filter((c) => c.assetId === assetId);
    if (
      next.type !== "image" &&
      clips.some((c) => c.sourceEnd > next.duration + 1 / p.fps)
    )
      throw Error(
        "File mới ngắn hơn đoạn nguồn đang được sử dụng. Hãy chọn đúng file gốc.",
      );
    if (clips.some((c) => !isVisual(c.trackId)) && !next.audioChannels)
      throw Error("File mới không có âm thanh cho track đang dùng.");
    checkpointProject(p, "Trước nối lại nguồn");
    const project = {
      ...p,
      assets: p.assets.map((a) =>
        a.id === assetId ? { ...next, id: a.id, tag: a.tag } : a,
      ),
    };
    saveProject(project);
    return Response.json({ project });
  } catch (e) {
    return error(e);
  }
}

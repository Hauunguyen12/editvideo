import { NextRequest } from "next/server";
import {
  checkpointProject,
  getProject,
  listHistory,
  restoreProject,
} from "@/server/db";
import { guard, error } from "@/server/local";
export const runtime = "nodejs";
export async function GET(r: NextRequest) {
  try {
    guard(r);
    const id = r.nextUrl.searchParams.get("id") ?? "";
    if (!getProject(id)) throw Error("Không tìm thấy dự án.");
    return Response.json(listHistory(id));
  } catch (e) {
    return error(e);
  }
}
export async function POST(r: NextRequest) {
  try {
    guard(r);
    const { projectId, versionId } = await r.json();
    const p = getProject(projectId);
    if (!p) throw Error("Không tìm thấy dự án.");
    return Response.json(
      versionId
        ? { project: restoreProject(projectId, versionId) }
        : { id: checkpointProject(p) },
    );
  } catch (e) {
    return error(e);
  }
}

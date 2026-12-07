import { NextRequest } from "next/server";
import {
  listProjects,
  getProject,
  saveProject,
  deleteProject,
} from "@/server/db";
import { guard, error } from "@/server/local";
import { validateProject } from "@/server/validate";
import { newProject } from "@/types/timeline";
export const runtime = "nodejs";
export async function GET(r: NextRequest) {
  try {
    guard(r);
    const id = r.nextUrl.searchParams.get("id");
    if (id) {
      const p = getProject(id);
      return p
        ? Response.json(p)
        : Response.json({ error: "Project not found" }, { status: 404 });
    }
    return Response.json(listProjects());
  } catch (e) {
    return error(e);
  }
}
export async function POST(r: NextRequest) {
  try {
    guard(r);
    const {
      title,
      parentId = null,
      sourceId,
      inherit = false,
    } = await r.json();
    if (typeof title !== "string" || !title.trim() || title.trim().length > 160)
      throw new Error("Enter a project name (up to 160 characters)");
    if (parentId !== null && typeof parentId !== "string")
      throw new Error("Invalid parent project");
    const source = sourceId
      ? getProject(sourceId)
      : inherit && parentId
        ? getProject(parentId)
        : null;
    if ((sourceId || (inherit && parentId)) && !source)
      throw new Error("Source project not found");
    const p = {
      ...(source ?? newProject()),
      id: crypto.randomUUID(),
      title: title.trim(),
      parentId,
    };
    saveProject(validateProject(p));
    return Response.json(p, { status: 201 });
  } catch (e) {
    return error(e);
  }
}
export async function PUT(r: NextRequest) {
  try {
    guard(r);
    const p = await r.json();
    if (!p.id || !Array.isArray(p.clips) || !Array.isArray(p.assets))
      throw new Error("Invalid project");
    saveProject(validateProject(p));
    return Response.json({ ok: true });
  } catch (e) {
    return error(e);
  }
}
export async function DELETE(r: NextRequest) {
  try {
    guard(r);
    deleteProject(r.nextUrl.searchParams.get("id")!);
    return Response.json({ ok: true });
  } catch (e) {
    return error(e);
  }
}

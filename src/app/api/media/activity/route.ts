import { NextRequest } from "next/server";
import { guard, error } from "@/server/local";
import { mediaScheduler } from "@/server/media-jobs";
export async function POST(request: NextRequest) {
  try {
    guard(request);
    const { session, playing } = await request.json();
    if (
      typeof session !== "string" ||
      !/^[a-zA-Z0-9-]{1,64}$/.test(session) ||
      typeof playing !== "boolean"
    )
      throw new Error("Invalid preview activity");
    mediaScheduler.preview(session, playing);
    return Response.json({ ok: true });
  } catch (e) {
    return error(e);
  }
}

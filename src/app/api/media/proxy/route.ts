import { NextRequest } from "next/server";
import { guard, error } from "@/server/local";
import { createProxy } from "@/server/proxy";
export const runtime = "nodejs";
export async function POST(request: NextRequest) {
  try {
    guard(request);
    const { path } = await request.json();
    if (typeof path !== "string") throw new Error("Invalid path");
    return Response.json({ url: await createProxy(path) });
  } catch (e) {
    return error(e);
  }
}

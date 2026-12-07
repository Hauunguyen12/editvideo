import { NextRequest } from "next/server";
import { guard, error } from "@/server/local";
import { waveform } from "@/server/waveform";
export const runtime = "nodejs";
export async function POST(r: NextRequest) {
  try {
    guard(r);
    const { path } = await r.json();
    if (typeof path !== "string") throw new Error("Missing media path");
    return Response.json(await waveform(path));
  } catch (e) {
    return error(e);
  }
}

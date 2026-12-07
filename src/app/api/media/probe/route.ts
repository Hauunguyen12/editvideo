import { NextRequest } from "next/server";
import { probe } from "@/server/media";
import { guard, error } from "@/server/local";
export const runtime = "nodejs";
export async function POST(r: NextRequest) {
  try {
    guard(r);
    const { paths } = await r.json();
    if (!Array.isArray(paths) || paths.length > 100)
      throw new Error("Provide up to 100 paths");
    const results = await Promise.all(
      paths.map(async (p) => {
        try {
          return { asset: await probe(p) };
        } catch (e) {
          return {
            path: p,
            error: e instanceof Error ? e.message : "Probe failed",
          };
        }
      }),
    );
    return Response.json(results);
  } catch (e) {
    return error(e);
  }
}

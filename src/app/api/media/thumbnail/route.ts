import { NextRequest } from "next/server";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { storage } from "@/server/db";
export async function GET(r: NextRequest) {
  const id = r.nextUrl.searchParams.get("id");
  if (!id || !/^[a-f0-9]{64}$/.test(id))
    return new Response(null, { status: 404 });
  try {
    return new Response(
      await readFile(path.join(storage, "cache", id + ".webp")),
      { headers: { "Content-Type": "image/webp" } },
    );
  } catch {
    return new Response(null, { status: 404 });
  }
}

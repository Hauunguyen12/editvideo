import { NextRequest } from "next/server";
import { createWriteStream } from "node:fs";
import { mkdir, rm } from "node:fs/promises";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { randomUUID } from "node:crypto";
import path from "node:path";
import { storage } from "@/server/db";
import { probe } from "@/server/media";
import { guard, error } from "@/server/local";
export const runtime = "nodejs";
const MAX_BYTES = 10 * 1024 ** 3;
export async function POST(req: NextRequest) {
  let destination: string | undefined;
  try {
    guard(req);
    const name = req.nextUrl.searchParams.get("name");
    if (!name || name.length > 255 || /[\\/\x00-\x1f]/.test(name))
      throw new Error("Tên file không hợp lệ.");
    if (!req.body) throw new Error("File trống.");
    if (Number(req.headers.get("content-length")) > MAX_BYTES)
      throw new Error("Mỗi file tối đa 10 GB.");
    const dir = path.join(storage, "imports");
    await mkdir(dir, { recursive: true });
    const ext = path.extname(name).replace(/[^.a-zA-Z0-9]/g, "").slice(0, 12);
    destination = path.join(dir, randomUUID() + ext);
    let size = 0;
    const limit = new Transform({
      transform(chunk, _encoding, done) {
        size += chunk.length;
        done(size > MAX_BYTES ? new Error("Mỗi file tối đa 10 GB.") : null, chunk);
      },
    });
    await pipeline(
      Readable.fromWeb(req.body as Parameters<typeof Readable.fromWeb>[0]),
      limit,
      createWriteStream(destination, { flags: "wx" }),
      { signal: req.signal },
    );
    if (!size) throw new Error("File trống.");
    const asset = await probe(destination);
    return Response.json({ asset: { ...asset, name } }, { status: 201 });
  } catch (e) {
    if (destination) await rm(destination, { force: true }).catch(() => {});
    return error(e);
  }
}

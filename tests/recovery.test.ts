import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { newProject } from "../src/types/timeline";
import { NextRequest } from "next/server";
process.env.VIBE_STORAGE_DIR = await mkdtemp(
  path.join(tmpdir(), "vibe-recovery-"),
);
const db = await import("../src/server/db");
const { command, probe } = await import("../src/server/media");
const { POST: relink, GET: health } =
  await import("../src/app/api/media/relink/route");
function req(body: unknown) {
  return new NextRequest("http://localhost:3000/api/media/relink", {
    method: "POST",
    headers: { host: "localhost:3000", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}
test("history persists snapshots, scopes versions to their workspace, and retains a recovery point before restore", () => {
  const p = newProject();
  db.saveProject(p);
  const version = db.checkpointProject(p);
  db.saveProject({ ...p, title: "Edited" });
  const other = newProject();
  db.saveProject(other);
  assert.throws(() => db.restoreProject(other.id, version));
  const restored = db.restoreProject(p.id, version);
  assert.equal(restored.title, p.title);
  assert.ok(
    (db.listHistory(p.id) as { reason: string }[]).some(
      (v) => v.reason === "Trước khôi phục",
    ),
  );
  assert.equal(db.getProject(p.id)?.title, p.title);
  for (let i = 0; i < 55; i++) db.checkpointProject({ ...p, title: String(i) });
  assert.equal(db.listHistory(p.id).length, 50);
});
test("relink preserves source IDs and trims, rejects shorter media, and creates a checkpoint", async () => {
  const dir = process.env.VIBE_STORAGE_DIR!,
    file = path.join(dir, "original.wav"),
    next = path.join(dir, "replacement.wav"),
    short = path.join(dir, "short.wav");
  for (const [name, duration] of [
    [file, 1],
    [next, 2],
    [short, 0.1],
  ] as const)
    await command("ffmpeg", [
      "-v",
      "error",
      "-y",
      "-f",
      "lavfi",
      "-i",
      "sine=duration=" + duration,
      name,
    ]);
  const a = await probe(file),
    p = newProject();
  p.assets = [a];
  p.clips = [
    {
      id: "a",
      assetId: a.id,
      trackId: "A1",
      order: 0,
      sourceStart: 0.2,
      sourceEnd: 0.9,
      timelineStart: 0,
      speed: 1,
      volume: 1,
      transitionOut: { type: "none", duration: 0 },
    },
  ];
  db.saveProject(p);
  assert.equal(
    (await relink(req({ projectId: p.id, assetId: a.id, path: short }))).status,
    400,
  );
  assert.equal(db.getProject(p.id)?.assets[0].localPath, file);
  const result = await relink(
    req({ projectId: p.id, assetId: a.id, path: next }),
  );
  assert.equal(result.status, 200);
  const saved = db.getProject(p.id)!;
  assert.equal(saved.assets[0].id, a.id);
  assert.equal(saved.assets[0].localPath, next);
  assert.equal(saved.clips[0].sourceStart, 0.2);
  assert.ok(db.listHistory(p.id).length > 0);
  const status = await health(
    new NextRequest("http://localhost:3000/api/media/relink?id=" + p.id, {
      headers: { host: "localhost:3000" },
    }),
  );
  assert.equal((await status.json())[0].available, true);
});

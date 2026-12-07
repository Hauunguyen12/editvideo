import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { newProject } from "../src/types/timeline";
process.env.VIBE_STORAGE_DIR = await mkdtemp(
  path.join(tmpdir(), "vibe-bundle-"),
);
const db = await import("../src/server/db");
const { backupProject, importBackup } = await import("../src/server/backup");
const { command } = await import("../src/server/media");
test("portable backup deduplicates media, preserves children, restores from copied files and detects corruption", async () => {
  const file = path.join(process.env.VIBE_STORAGE_DIR!, "source.mp4");
  await command("ffmpeg", [
    "-v",
    "error",
    "-y",
    "-f",
    "lavfi",
    "-i",
    "color=c=red:s=90x160:r=30:d=2",
    "-c:v",
    "libx264",
    file,
  ]);
  const original = await readFile(file);
  const p = newProject();
  p.assets = [
    {
      id: "source",
      name: "My source",
      type: "video",
      tag: "HOOK",
      localPath: file,
      duration: 2,
    },
  ];
  p.clips = [
    {
      id: "clip",
      assetId: "source",
      trackId: "V2",
      timelineStart: 1,
      order: 0,
      sourceStart: 0,
      sourceEnd: 2,
      speed: 1,
      volume: 1,
      groupId: "group",
      transitionOut: { type: "none", duration: 0 },
    },
  ];
  p.magnetic = false;
  db.saveProject(p);
  const child = {
    ...structuredClone(p),
    id: crypto.randomUUID(),
    parentId: p.id,
    title: "Variant",
  };
  db.saveProject(child);
  const backup = await backupProject(p.id);
  assert.equal(backup.files, 1);
  assert.equal(backup.projects, 2);
  await rm(file);
  const restored = await importBackup(backup.path),
    root = db.getProject(restored.projectId)!;
  assert.notEqual(root.id, p.id);
  assert.notEqual(root.assets[0].localPath, file);
  assert.deepEqual(await readFile(root.assets[0].localPath), original);
  assert.ok(root.assets[0].thumbnailUrl);
  assert.ok(db.allowedMedia(root.assets[0].localPath));
  assert.equal(root.clips[0].timelineStart, 1);
  assert.equal(root.clips[0].groupId, "group");
  assert.equal(
    db.listProjects().filter((v) => v.parentId === root.id).length,
    1,
  );
  const manifest = JSON.parse(
    await readFile(path.join(backup.path, "project.json"), "utf8"),
  );
  await writeFile(path.join(backup.path, manifest.files[0].path), "corrupted");
  const count = db.listProjects().length;
  await assert.rejects(importBackup(backup.path));
  assert.equal(db.listProjects().length, count);
  manifest.files[0].path = "../escape.mp4";
  await writeFile(
    path.join(backup.path, "project.json"),
    JSON.stringify(manifest),
  );
  await assert.rejects(importBackup(backup.path));
  assert.equal(db.listProjects().length, count);
});

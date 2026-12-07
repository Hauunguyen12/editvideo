import { test } from "node:test";
import assert from "node:assert/strict";
import path from "node:path";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { newProject } from "../src/types/timeline";
process.env.VIBE_STORAGE_DIR = mkdtempSync(
  path.join(tmpdir(), "vibe-project-tests-"),
);
const { saveProject, getProject, listProjects, deleteProject } =
  await import("../src/server/db");
test("legacy projects remain roots, nested hierarchy persists, cycles are rejected", () => {
  const root = { ...newProject(), title: "Campaign" };
  saveProject(root);
  assert.equal(getProject(root.id)?.parentId, null);
  const child = { ...newProject(), title: "Hook A", parentId: root.id };
  saveProject(child);
  const grandchild = {
    ...newProject(),
    title: "Hook A — short",
    parentId: child.id,
  };
  saveProject(grandchild);
  assert.equal(
    listProjects().find((p) => p.id === grandchild.id)?.parentId,
    child.id,
  );
  assert.throws(
    () => saveProject({ ...root, parentId: grandchild.id }),
    /descendant/,
  );
  assert.throws(
    () => saveProject({ ...child, parentId: "missing" }),
    /does not exist/,
  );
  assert.equal(getProject(root.id)?.parentId, null);
  deleteProject(child.id);
  assert.equal(getProject(child.id), null);
  assert.equal(getProject(grandchild.id)?.parentId, root.id);
  deleteProject(root.id);
  assert.equal(getProject(grandchild.id)?.parentId, null);
  assert.equal(getProject(grandchild.id)?.title, grandchild.title);
});
test("legacy save preserves a child relationship when parentId is omitted", () => {
  const root = newProject(),
    child = { ...newProject(), parentId: root.id };
  saveProject(root);
  saveProject(child);
  const { parentId, ...legacy } = child;
  saveProject({ ...legacy, title: "Renamed child" });
  assert.equal(getProject(child.id)?.parentId, parentId);
});
test("child timeline edits are isolated from parent source state", () => {
  const root = newProject();
  saveProject(root);
  const child = {
    ...root,
    id: crypto.randomUUID(),
    title: "Variation",
    parentId: root.id,
  };
  saveProject(child);
  child.aspectRatio = "4:5";
  saveProject(child);
  assert.equal(getProject(root.id)?.aspectRatio, "9:16");
  assert.equal(getProject(child.id)?.aspectRatio, "4:5");
});

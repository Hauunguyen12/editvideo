import Database from "better-sqlite3";
import { drizzle } from "drizzle-orm/better-sqlite3";
import { sqliteTable, text } from "drizzle-orm/sqlite-core";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { eq, desc } from "drizzle-orm";
import { projectDuration } from "@/types/timeline";
import type { ProjectState } from "@/types/timeline";
export const storage =
  process.env.VIBE_STORAGE_DIR ?? path.join(process.cwd(), "storage");
mkdirSync(storage, { recursive: true });
const sqlite = new Database(path.join(storage, "studio.db"));
sqlite.pragma("journal_mode = WAL");
sqlite.exec(
  "CREATE TABLE IF NOT EXISTS projects (id TEXT PRIMARY KEY, title TEXT NOT NULL, state TEXT NOT NULL, updated_at TEXT NOT NULL); CREATE TABLE IF NOT EXISTS media (path TEXT PRIMARY KEY);",
);
if (
  !(
    sqlite.prepare("PRAGMA table_info(projects)").all() as { name: string }[]
  ).some((c) => c.name === "parent_id")
)
  sqlite.exec("ALTER TABLE projects ADD COLUMN parent_id TEXT");
sqlite.exec(
  "CREATE INDEX IF NOT EXISTS projects_parent ON projects(parent_id)",
);
const projects = sqliteTable("projects", {
  id: text("id").primaryKey(),
  title: text("title").notNull(),
  state: text("state").notNull(),
  updatedAt: text("updated_at").notNull(),
  parentId: text("parent_id"),
});
const db = drizzle(sqlite);
sqlite.exec(
  "CREATE TABLE IF NOT EXISTS project_history(id TEXT PRIMARY KEY, project_id TEXT NOT NULL, state TEXT NOT NULL, created_at TEXT NOT NULL, reason TEXT NOT NULL); CREATE INDEX IF NOT EXISTS project_history_project ON project_history(project_id,created_at)",
);
export function checkpointProject(
  p: ProjectState,
  reason = "Mốc lưu thủ công",
) {
  const id = crypto.randomUUID();
  sqlite
    .prepare("INSERT INTO project_history VALUES (?,?,?,?,?)")
    .run(id, p.id, JSON.stringify(p), new Date().toISOString(), reason);
  sqlite
    .prepare(
      "DELETE FROM project_history WHERE project_id=? AND id NOT IN (SELECT id FROM project_history WHERE project_id=? ORDER BY created_at DESC,rowid DESC LIMIT 50)",
    )
    .run(p.id, p.id);
  return id;
}
export const listHistory = (id: string) =>
  sqlite
    .prepare(
      "SELECT id,created_at AS createdAt,reason FROM project_history WHERE project_id=? ORDER BY created_at DESC,rowid DESC",
    )
    .all(id);
export function restoreProject(id: string, version: string) {
  const current = getProject(id);
  if (!current) throw Error("Không tìm thấy dự án.");
  const row = sqlite
    .prepare("SELECT state FROM project_history WHERE id=? AND project_id=?")
    .get(version, id) as { state: string } | undefined;
  if (!row) throw Error("Không tìm thấy phiên bản.");
  const restored = { ...JSON.parse(row.state), id, parentId: current.parentId };
  sqlite.transaction(() => {
    checkpointProject(current, "Trước khôi phục");
    saveProject(restored);
  })();
  return restored as ProjectState;
}

export const listProjects = () =>
  db
    .select()
    .from(projects)
    .orderBy(desc(projects.updatedAt))
    .all()
    .map((r) => {
      const p = JSON.parse(r.state) as ProjectState;
      return {
        id: r.id,
        title: r.title,
        parentId: r.parentId,
        updatedAt: r.updatedAt,
        aspectRatio: p.aspectRatio,
        assetCount: p.assets.length,
        clipCount: p.clips.length,
        thumbnailUrl: p.assets.find((a) => a.type !== "audio" && a.thumbnailUrl)
          ?.thumbnailUrl,
        duration: p.clips.length ? projectDuration(p) : 0,
      };
    });
export const getProject = (id: string) => {
  const r = db.select().from(projects).where(eq(projects.id, id)).get();
  return r
    ? ({ ...JSON.parse(r.state), parentId: r.parentId } as ProjectState)
    : null;
};
export const saveProject = (p: ProjectState) => {
  const parentId =
    p.parentId === undefined
      ? (getProject(p.id)?.parentId ?? null)
      : p.parentId;
  const seen = new Set([p.id]);
  let ancestor = parentId;
  while (ancestor) {
    if (seen.has(ancestor))
      throw new Error("A project cannot be its own descendant");
    seen.add(ancestor);
    const parent = getProject(ancestor);
    if (!parent) throw new Error("Parent project does not exist");
    ancestor = parent.parentId ?? null;
  }
  const v = {
    id: p.id,
    title: p.title,
    state: JSON.stringify({ ...p, parentId }),
    parentId,
    updatedAt: new Date().toISOString(),
  };
  sqlite.transaction(() => {
    const previous = getProject(p.id),
      last = sqlite
        .prepare(
          "SELECT created_at FROM project_history WHERE project_id=? ORDER BY created_at DESC LIMIT 1",
        )
        .get(p.id) as { created_at: string } | undefined;
    if (
      previous &&
      JSON.stringify(previous) !== v.state &&
      (!last || Date.now() - Date.parse(last.created_at) >= 30000)
    )
      checkpointProject(previous, "Tự động trước thay đổi");
    db.insert(projects)
      .values(v)
      .onConflictDoUpdate({ target: projects.id, set: v })
      .run();
  })();
};
// Delete only this project. Its children move up one level; originals are kept.
export const deleteProject = (id: string) =>
  sqlite.transaction(() => {
    const p = getProject(id);
    if (!p) throw new Error("Project not found");
    const children = db
      .select()
      .from(projects)
      .where(eq(projects.parentId, id))
      .all();
    for (const c of children) {
      const state = { ...JSON.parse(c.state), parentId: p.parentId ?? null };
      db.update(projects)
        .set({ parentId: p.parentId ?? null, state: JSON.stringify(state) })
        .where(eq(projects.id, c.id))
        .run();
    }
    db.delete(projects).where(eq(projects.id, id)).run();
  })();
export const registerMedia = (p: string) =>
  sqlite.prepare("INSERT OR IGNORE INTO media(path) VALUES (?)").run(p);
export const allowedMedia = (p: string) =>
  !!sqlite.prepare("SELECT path FROM media WHERE path = ?").get(p);

export function saveProjectBundle(
  projectsToSave: ProjectState[],
  mediaPaths: string[] = [],
) {
  sqlite.transaction(() => {
    for (const p of projectsToSave) saveProject(p);
    for (const file of mediaPaths) registerMedia(file);
  })();
}

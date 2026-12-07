import path from "node:path";
import {
  mkdir,
  readFile,
  writeFile,
  copyFile,
  rm,
  realpath,
} from "node:fs/promises";
import { createReadStream } from "node:fs";
import { createHash } from "node:crypto";
import { storage, getProject, listProjects, saveProjectBundle } from "./db";
import { validateProject } from "./validate";
import { probe } from "./media";
import type { ProjectState } from "@/types/timeline";

async function digest(file: string) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
type Manifest = {
  format: "vibe-studio";
  version: 1;
  projects: ProjectState[];
  files: { path: string; sha256: string }[];
};
export async function backupProject(id: string) {
  const root = getProject(id);
  if (!root) throw Error("Không tìm thấy dự án.");
  const projects = [root],
    summaries = listProjects();
  for (let i = 0; i < projects.length; i++)
    for (const child of summaries.filter((v) => v.parentId === projects[i].id))
      projects.push(getProject(child.id)!);
  const folder = path.join(
    storage,
    "backups",
    `${new Date().toISOString().replace(/[:.]/g, "-")}_${crypto.randomUUID()}`,
  );
  const sources = new Map<string, string>(),
    files: Manifest["files"] = [];
  await mkdir(path.join(folder, "media"), { recursive: true });
  try {
    const copies = structuredClone(projects);
    for (const p of copies)
      for (const a of p.assets) {
        let relative = sources.get(a.localPath);
        if (!relative) {
          relative =
            "media/" +
            crypto.randomUUID() +
            path.extname(a.localPath).replace(/[^.a-zA-Z0-9]/g, "");
          const destination = path.join(folder, relative);
          await copyFile(a.localPath, destination);
          files.push({ path: relative, sha256: await digest(destination) });
          sources.set(a.localPath, relative);
        }
        a.localPath = relative;
        delete a.thumbnailUrl;
      }
    copies[0].parentId = null;
    const manifest: Manifest = {
      format: "vibe-studio",
      version: 1,
      projects: copies,
      files,
    };
    await writeFile(
      path.join(folder, "project.json"),
      JSON.stringify(manifest, null, 2),
    );
    return { path: folder, projects: copies.length, files: files.length };
  } catch (e) {
    await rm(folder, { recursive: true, force: true });
    throw e;
  }
}
export async function importBackup(folder: string) {
  const root = await realpath(folder),
    raw = await readFile(path.join(root, "project.json"), "utf8");
  if (raw.length > 20_000_000) throw Error("Bản sao lưu quá lớn.");
  const m = JSON.parse(raw) as Manifest;
  if (
    m.format !== "vibe-studio" ||
    m.version !== 1 ||
    !Array.isArray(m.projects) ||
    !m.projects.length ||
    m.projects.length > 1000 ||
    !Array.isArray(m.files) ||
    m.files.length > 10000
  )
    throw Error("Thư mục không phải bản sao lưu Vibe Studio hợp lệ.");
  const checked = new Map<string, string>();
  for (const f of m.files) {
    if (
      !/^media\/[a-zA-Z0-9._-]+$/.test(f.path) ||
      !/^[a-f0-9]{64}$/.test(f.sha256) ||
      checked.has(f.path)
    )
      throw Error("Danh sách file sao lưu không hợp lệ.");
    const file = await realpath(path.join(root, f.path));
    const rel = path.relative(root, file);
    if (
      rel.startsWith("..") ||
      path.isAbsolute(rel) ||
      (await digest(file)) !== f.sha256
    )
      throw Error("File sao lưu bị thiếu, thay đổi hoặc nằm ngoài thư mục.");
    checked.set(f.path, file);
  }
  const ids = new Map(m.projects.map((p) => [p.id, crypto.randomUUID()]));
  if (ids.size !== m.projects.length)
    throw Error("Dự án trùng ID trong bản sao lưu.");
  for (const p of m.projects) {
    validateProject(p);
    if (p.parentId && !ids.has(p.parentId))
      throw Error("Thiếu dự án cha trong bản sao lưu.");
    for (const a of p.assets)
      if (!checked.has(a.localPath))
        throw Error("Thiếu tư liệu trong bản sao lưu.");
  }
  const destination = path.join(
    storage,
    "imports",
    "backup_" + crypto.randomUUID(),
  );
  await mkdir(destination, { recursive: true });
  try {
    const copied = new Map<string, string>();
    const metadata = new Map<string, Awaited<ReturnType<typeof probe>>>();
    for (const [relative, source] of checked) {
      const target = path.join(destination, path.basename(relative));
      await copyFile(source, target);
      copied.set(relative, target);
      metadata.set(relative, await probe(target, false));
    }
    const projects = m.projects.map((p) => ({
      ...p,
      id: ids.get(p.id)!,
      parentId: p.parentId ? ids.get(p.parentId)! : null,
      assets: p.assets.map((a) => ({
        ...a,
        ...metadata.get(a.localPath),
        id: a.id,
        name: a.name,
        tag: a.tag,
        localPath: copied.get(a.localPath)!,
      })),
    }));
    // Parent-first persistence rejects cycles; the database operation is atomic.
    const ordered: ProjectState[] = [],
      pending = [...projects];
    while (pending.length) {
      const index = pending.findIndex(
        (p) => !p.parentId || ordered.some((v) => v.id === p.parentId),
      );
      if (index < 0) throw Error("Cấu trúc dự án bị vòng lặp.");
      ordered.push(...pending.splice(index, 1));
    }
    for (const p of ordered) validateProject(p);
    saveProjectBundle(ordered, [...copied.values()]);
    return {
      projectId: ids.get(m.projects[0].id)!,
      projects: projects.length,
      files: copied.size,
    };
  } catch (e) {
    await rm(destination, { recursive: true, force: true });
    throw e;
  }
}

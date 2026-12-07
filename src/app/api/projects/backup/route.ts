import { NextRequest } from "next/server";
import { guard, error } from "@/server/local";
import { backupProject, importBackup } from "@/server/backup";
import { command } from "@/server/media";
import { storage } from "@/server/db";
import path from "node:path";
import { realpath } from "node:fs/promises";
import { spawn } from "node:child_process";
export const runtime = "nodejs";
export async function POST(r: NextRequest) {
  try {
    guard(r);
    const body = await r.json();
    if (body.action === "pick") {
      if (process.platform !== "win32")
        throw Error("Dán đường dẫn thư mục sao lưu trên máy này.");
      const script = String.raw`
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$picker = New-Object System.Windows.Forms.OpenFileDialog
$picker.Title = 'Vibe Studio - Select project.json in your backup folder'
$picker.Filter = 'Vibe Studio backup|project.json'
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
try {
 if ($picker.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) { ConvertTo-Json -Compress -InputObject ([System.IO.Path]::GetDirectoryName($picker.FileName)) } else { 'null' }
} finally { $picker.Dispose(); $owner.Dispose() }
`;
      const out = await command("powershell.exe", [
        "-NoProfile",
        "-STA",
        "-EncodedCommand",
        Buffer.from(script, "utf16le").toString("base64"),
      ]);
      return Response.json({ path: JSON.parse(out.trim()) });
    }
    if (body.action === "reveal" && typeof body.path === "string") {
      const folder = await realpath(body.path),
        base = await realpath(path.join(storage, "backups")),
        relative = path.relative(base, folder);
      if (relative.startsWith("..") || path.isAbsolute(relative))
        throw Error("Thư mục sao lưu không hợp lệ.");
      if (process.platform !== "win32")
        throw Error("Sao chép đường dẫn để mở thư mục trên máy.");
      const child = spawn("explorer.exe", [folder], {
        windowsHide: true,
        stdio: "ignore",
        detached: true,
      });
      child.on("error", () => {});
      child.unref();
      return Response.json({ ok: true });
    }
    if (body.action === "create" && typeof body.projectId === "string")
      return Response.json(await backupProject(body.projectId));
    if (
      body.action === "import" &&
      typeof body.path === "string" &&
      body.path.trim()
    )
      return Response.json(
        await importBackup(body.path.trim().replace(/^"|"$/g, "")),
      );
    throw Error("Yêu cầu sao lưu không hợp lệ.");
  } catch (e) {
    return error(e);
  }
}

import { NextRequest } from "next/server";
import { command } from "@/server/media";
import { guard, error } from "@/server/local";
export const runtime = "nodejs";
export async function POST(req: NextRequest) {
  try {
    guard(req);
    if (process.platform !== "win32")
      throw new Error(
        "Native file selection is available on Windows. Paste absolute paths on this platform.",
      );
    const script = String.raw`
Add-Type -AssemblyName System.Windows.Forms
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)
$picker = New-Object System.Windows.Forms.OpenFileDialog
$picker.Title = 'Vibe Studio - Select original media files'
$picker.Multiselect = $true
$picker.Filter = 'Video, audio and images|*.png;*.jpg;*.jpeg;*.webp;*.bmp;*.mp4;*.mov;*.mkv;*.webm;*.avi;*.mp3;*.wav;*.m4a;*.aac;*.ogg;*.flac|All files|*.*'
$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
try {
 if ($picker.ShowDialog($owner) -eq [System.Windows.Forms.DialogResult]::OK) {
  ConvertTo-Json -InputObject @($picker.FileNames) -Compress
 } else { '[]' }
} finally { $picker.Dispose(); $owner.Dispose() }
`;
    const out = await command("powershell.exe", [
      "-NoProfile",
      "-STA",
      "-EncodedCommand",
      Buffer.from(script, "utf16le").toString("base64"),
    ]);
    return Response.json({ paths: JSON.parse(out.trim()) });
  } catch (e) {
    return error(e);
  }
}

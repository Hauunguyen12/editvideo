import { command } from "./media";
let supported: Promise<{ encoder: string | null; reason?: string }> | undefined;
export function probeHardwareEncoder() {
  return (supported ??= (async () => {
    const encoder =
      process.platform === "darwin" ? "h264_videotoolbox" : "h264_nvenc";
    try {
      // Tiny 64×64 frames are below the minimum dimensions on some NVENC devices.
      await command("ffmpeg", [
        "-v",
        "error",
        "-f",
        "lavfi",
        "-i",
        "color=s=320x180:d=0.1",
        "-frames:v",
        "1",
        "-c:v",
        encoder,
        "-f",
        "null",
        "-",
      ]);
      return { encoder };
    } catch (e) {
      return { encoder: null, reason: String(e).slice(-1000) };
    }
  })());
}

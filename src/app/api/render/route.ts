import { NextRequest } from "next/server";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { probeHardwareEncoder } from "@/server/encoder";
import path from "node:path";
import { buildRender } from "@/server/ffmpeg/builder";
import type { RenderOptions } from "@/server/ffmpeg/input";
import {
  buildHookProject,
  buildTailProject,
  canUseTailCache,
} from "@/server/ffmpeg/tail-cache";
import { allowedMedia, storage } from "@/server/db";
import { guard, error } from "@/server/local";
import { ProjectState, normalize } from "@/types/timeline";
import { validateProject } from "@/server/validate";
import { mediaScheduler } from "@/server/media-jobs";
export const runtime = "nodejs";
async function chooseEncoder() {
  return (await probeHardwareEncoder()).encoder ?? "libx264";
}
export async function POST(r: NextRequest) {
  try {
    guard(r);
    const {
      project,
      filename,
      batch,
      encoder = "libx264",
    } = (await r.json()) as {
      project: ProjectState;
      filename?: string;
      batch: string[];
      encoder: string;
    };
    if (
      !["auto", "libx264", "h264_nvenc", "h264_videotoolbox"].includes(encoder)
    )
      throw new Error("Invalid encoder");
    validateProject(project);
    if (
      filename !== undefined &&
      (typeof filename !== "string" || filename.length > 160)
    )
      throw new Error("Invalid filename");
    if (batch && (!Array.isArray(batch) || batch.length > 100))
      throw new Error("Invalid batch");
    if (project.assets.some((a) => !allowedMedia(a.localPath)))
      throw new Error("Unregistered media");
    const dir = path.join(storage, "exports");
    const selectedEncoder =
      encoder === "auto" ? await chooseEncoder() : encoder;
    await mkdir(dir, { recursive: true });
    const variants = batch?.length
      ? batch.map((id) => {
          const a = project.assets.find(
            (a) => a.id === id && a.tag === "HOOK" && a.type === "video",
          );
          if (!a) throw new Error("Invalid hook");
          const first = project.clips
            .filter((c) => c.trackId === "V1")
            .sort((a, b) => a.order - b.order)[0];
          if (!first) throw new Error("Add a video sequence");
          return {
            ...project,
            clips: normalize(
              project.clips.map((c) =>
                c.id === first.id
                  ? { ...c, assetId: id, sourceStart: 0, sourceEnd: a.duration }
                  : c,
              ),
              project.fps,
              project.magnetic !== false,
            ),
          };
        })
      : [project];
    const activeChildren = new Set<ReturnType<typeof spawn>>(),
      activeOutputs = new Set<string>();
    let cancelled = false;
    let tempDir: string | undefined;
    const cancellation = new AbortController();
    const abortRender = () => {
      cancellation.abort();
      for (const proc of activeChildren) proc.kill();
    };
    r.signal.addEventListener("abort", abortRender, { once: true });
    if (r.signal.aborted) abortRender();
    const stream = new ReadableStream({
      async start(controller) {
        const send = (data: object) => {
          if (cancelled) return;
          try {
            controller.enqueue(
              new TextEncoder().encode(`data: ${JSON.stringify(data)}\n\n`),
            );
          } catch {
            cancelled = true;
            abortRender();
          }
        };

        const spawnFfmpeg = (
          args: string[],
          onOutTimeUs?: (us: number) => void,
        ) =>
          new Promise<void>((resolve, reject) => {
            if (cancellation.signal.aborted) {
              reject(new Error("Render cancelled"));
              return;
            }
            const proc = spawn("ffmpeg", args, { windowsHide: true });
            activeChildren.add(proc);
            let err = "",
              pending = "";
            const onAbort = () => proc.kill();
            cancellation.signal.addEventListener("abort", onAbort, {
              once: true,
            });
            proc.stdout.on("data", (d) => {
              if (!onOutTimeUs) return;
              pending += d;
              const lines = pending.split("\n");
              pending = lines.pop() ?? "";
              for (const line of lines) {
                if (line.startsWith("out_time_us=")) {
                  const us = Number(line.split("=")[1]);
                  if (Number.isFinite(us)) onOutTimeUs(us);
                }
              }
            });
            proc.stderr.on("data", (d) => (err = (err + d).slice(-4000)));
            proc.on("error", (e) => {
              cancellation.signal.removeEventListener("abort", onAbort);
              activeChildren.delete(proc);
              reject(e);
            });
            proc.on("close", (code) => {
              cancellation.signal.removeEventListener("abort", onAbort);
              activeChildren.delete(proc);
              code === 0
                ? resolve()
                : reject(new Error(err || "Render cancelled"));
            });
          });

        const runRenderWithFallback = (
          renderProject: ProjectState,
          outputPath: string,
          options: RenderOptions,
          maxRenders: number,
          onProgress?: (ratio: number) => void,
        ) =>
          mediaScheduler.run(
            "render",
            async () => {
              send({ queued: false });
              const tryHwDecode = selectedEncoder === "h264_nvenc";
              const initial = buildRender(
                renderProject,
                outputPath,
                selectedEncoder,
                { ...options, hwDecode: tryHwDecode },
              );
              try {
                await spawnFfmpeg(initial.args, (us) =>
                  onProgress?.(
                    initial.duration > 0 ? us / 1e6 / initial.duration : 0,
                  ),
                );
              } catch (err) {
                if (!tryHwDecode || cancellation.signal.aborted) throw err;
                await rm(outputPath, { force: true });
                const cpuFallback = buildRender(
                  renderProject,
                  outputPath,
                  selectedEncoder,
                  { ...options, hwDecode: false },
                );
                await spawnFfmpeg(cpuFallback.args, (us) =>
                  onProgress?.(
                    cpuFallback.duration > 0
                      ? us / 1e6 / cpuFallback.duration
                      : 0,
                  ),
                );
              }
            },
            cancellation.signal,
            { maxRenders },
          );

        try {
          const isBatch = !!(batch && batch.length > 0);
          const isHardware =
            selectedEncoder === "h264_nvenc" ||
            selectedEncoder === "h264_videotoolbox";
          const concurrency = isBatch && isHardware ? 2 : 1;
          const tailCheck = isBatch
            ? canUseTailCache(project, batch.length)
            : { eligible: false };

          let tailPath: string | undefined;
          if (tailCheck.eligible && tailCheck.splitTime !== undefined) {
            tempDir = path.join(dir, `.batch-${randomUUID()}`);
            await mkdir(tempDir, { recursive: true });
            tailPath = path.join(tempDir, "tail.mp4");
            const tailProj = buildTailProject(project, tailCheck.splitTime);
            send({ queued: true });
            await runRenderWithFallback(
              tailProj,
              tailPath,
              { concatCompatible: true },
              1,
            );
          }

          const variantProgress = new Array<number>(variants.length).fill(0);
          let nextIndex = 0,
            completedCount = 0,
            maxSentProgress = 0;

          const reportVariantProgress = (
            index: number,
            ratio: number,
          ) => {
            variantProgress[index] = Math.max(
              variantProgress[index],
              Math.min(0.99, Math.max(0, ratio)),
            );
            const totalRatio =
              variantProgress.reduce((sum, v) => sum + v, 0) / variants.length;
            const pct = Math.min(99, Math.round(totalRatio * 100));
            if (pct > maxSentProgress) {
              maxSentProgress = pct;
              send({
                progress: pct,
                variant: index + 1,
                total: variants.length,
              });
            }
          };

          const runWorker = async () => {
            while (!r.signal.aborted && !cancelled && !cancellation.signal.aborted) {
              const i = nextIndex++;
              if (i >= variants.length) break;
              const name = `${(filename?.trim() || project.title).replace(/[^\p{L}\p{N}_-]/gu, "_")}_${batch?.length ? `Hook${String(i + 1).padStart(2, "0")}` : "Master"}_${Date.now()}_${randomUUID().slice(0, 8)}.mp4`;
              const outPath = path.join(dir, name);
              activeOutputs.add(outPath);
              send({ queued: true });

              if (tailPath && tempDir && tailCheck.splitTime !== undefined) {
                const hookPath = path.join(tempDir, `hook_${i}.mp4`);
                const listPath = path.join(tempDir, `list_${i}.txt`);
                try {
                  const hookProj = buildHookProject(
                    project,
                    batch[i],
                    tailCheck.splitTime,
                  );
                  await runRenderWithFallback(
                    hookProj,
                    hookPath,
                    { concatCompatible: true },
                    concurrency,
                    (ratio) => reportVariantProgress(i, ratio * 0.9),
                  );
                  const concatList =
                    `file '${hookPath.replace(/\\/g, "/").replace(/'/g, "'\\''")}'\n` +
                    `file '${tailPath.replace(/\\/g, "/").replace(/'/g, "'\\''")}'\n`;
                  await writeFile(listPath, concatList, "utf8");
                  await mediaScheduler.run(
                    "render",
                    async () => {
                      send({ queued: false });
                      await spawnFfmpeg([
                        "-y",
                        "-f",
                        "concat",
                        "-safe",
                        "0",
                        "-i",
                        listPath,
                        "-c",
                        "copy",
                        "-movflags",
                        "+faststart",
                        outPath,
                      ]);
                    },
                    cancellation.signal,
                    { maxRenders: concurrency },
                  );
                } catch (err) {
                  if (cancellation.signal.aborted) throw err;
                  await rm(outPath, { force: true });
                  await runRenderWithFallback(
                    variants[i],
                    outPath,
                    {},
                    concurrency,
                    (ratio) => reportVariantProgress(i, ratio),
                  );
                }
              } else {
                await runRenderWithFallback(
                  variants[i],
                  outPath,
                  {},
                  concurrency,
                  (ratio) => reportVariantProgress(i, ratio),
                );
              }

              activeOutputs.delete(outPath);
              variantProgress[i] = 1;
              completedCount++;
              const donePct = Math.round(
                (completedCount / variants.length) * 100,
              );
              maxSentProgress = Math.max(maxSentProgress, donePct);
              send({
                file: name,
                url: `/api/exports?file=${encodeURIComponent(name)}`,
                progress: maxSentProgress,
              });
            }
          };

          await Promise.all(
            Array.from(
              { length: Math.min(concurrency, variants.length) },
              () => runWorker(),
            ),
          );
          if (!cancellation.signal.aborted && !cancelled) {
            send({ done: true });
          }
        } catch (e) {
          for (const outPath of activeOutputs) {
            await rm(outPath, { force: true }).catch(() => {});
          }
          send({ error: e instanceof Error ? e.message : "Render failed" });
        } finally {
          if (tempDir) {
            await rm(tempDir, { recursive: true, force: true }).catch(() => {});
          }
          r.signal.removeEventListener("abort", abortRender);
          if (!cancelled) {
            try {
              controller.close();
            } catch {}
          }
        }
      },
      cancel() {
        cancelled = true;
        abortRender();
      },
    });
    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        "X-Accel-Buffering": "no",
      },
    });
  } catch (e) {
    return error(e);
  }
}

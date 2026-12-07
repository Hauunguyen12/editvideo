import os from "node:os";
import path from "node:path";
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import {
  ProjectState,
  dimensions,
  isVisual,
  normalize,
  projectDuration,
} from "@/types/timeline";
import { BenchmarkReport, RenderMeasurement } from "@/types/performance";
import { median, numericAverage, numericMax } from "@/lib/performance";
import { buildRender } from "./ffmpeg/builder";
import { command } from "./media";
import { storage } from "./db";
import { mediaScheduler } from "./media-jobs";
import { createCpuSampler, readGpu } from "./performance";
import { validateProject } from "./validate";
import { probeHardwareEncoder } from "./encoder";

export function stressProject(project: ProjectState): ProjectState | null {
  const source = project.assets.find(
    (a) =>
      a.type === "video" &&
      project.clips.some((c) => c.assetId === a.id && isVisual(c.trackId)),
  );
  if (!source) return null;
  const span = Math.min(2.5, source.duration);
  const clips = normalize(
    Array.from({ length: 12 }, (_, i) => {
      const start = Math.min(Math.max(0, source.duration - span), i * 1.1);
      return {
        id: `sample-${i}`,
        assetId: source.id,
        trackId: "V1" as const,
        order: i,
        sourceStart: start,
        sourceEnd: start + span,
        timelineStart: 0,
        speed: 1,
        volume: 0.5,
        transitionOut: {
          type: i < 11 ? ("fade" as const) : ("none" as const),
          duration: i < 11 ? Math.min(0.15, span / 4) : 0,
        },
      };
    }),
    project.fps,
  );
  return {
    ...structuredClone(project),
    id: project.id + "-benchmark-sample",
    assets: [structuredClone(source)],
    clips: [
      ...clips,
      {
        ...clips[0],
        id: "sample-overlay",
        trackId: "V2",
        timelineStart: 0.5,
        x: 70,
        y: 30,
        scale: 0.35,
        transitionOut: { type: "none", duration: 0 },
      },
    ],
    magnetic: true,
    visualTracks: ["V1", "V2"],
    lockedTracks: [],
    lockedGroups: [],
    mutedTracks: [],
    texts: [
      {
        id: "sample-text",
        text: "Kiểm tra nhiều lớp",
        start: 0,
        end: Math.min(5, span * 12),
        fontSize: 52,
        x: 50,
        y: 75,
        color: "#ffffff",
        background: true,
        bold: true,
        font: "sans",
      },
    ],
  };
}

async function measure(
  args: string[],
  signal?: AbortSignal,
  onTime?: (seconds: number) => void,
): Promise<
  Omit<
    RenderMeasurement,
    "queueMs" | "realtime" | "outputMiB" | "previewActive"
  >
> {
  signal?.throwIfAborted();
  const cpu = createCpuSampler();
  const samples: {
    cpu: number | null;
    ram: number;
    gpu: number | null;
    gpuRam: number | null;
  }[] = [];
  const rss: number[] = [];
  const start = performance.now();
  const child = spawn("ffmpeg", ["-benchmark", ...args], { windowsHide: true });
  let sampler: ReturnType<typeof spawn> | undefined;
  if (process.platform === "win32" && child.pid) {
    sampler = spawn(
      "powershell.exe",
      [
        "-NoProfile",
        "-NonInteractive",
        "-File",
        path.join(process.cwd(), "scripts", "sample-process.ps1"),
        "-TargetProcessId",
        String(child.pid),
      ],
      { windowsHide: true },
    );
    let pending = "";
    sampler.stdout?.on("data", (data) => {
      pending += data;
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() ?? "";
      for (const line of lines) {
        try {
          const value = JSON.parse(line).rssMiB;
          if (Number.isFinite(value)) rss.push(value);
        } catch {}
      }
    });
    sampler.on("error", () => {});
    sampler.stderr?.resume();
  }
  let sampling: Promise<void> | undefined,
    finished = false;
  const capture = () => {
    if (sampling) return;
    const currentCpu = cpu(),
      ram = (os.totalmem() - os.freemem()) / 1048576;
    sampling = readGpu()
      .then((gpu) => {
        samples.push({
          cpu: currentCpu,
          ram,
          gpu: finished ? null : (gpu?.utilizationPercent ?? null),
          gpuRam: finished ? null : (gpu?.usedMiB ?? null),
        });
      })
      .finally(() => {
        sampling = undefined;
      });
  };
  const timer = setInterval(capture, 500);
  let diagnostics = "",
    timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    child.kill();
  }, 10 * 60_000);
  const abort = () => child.kill();
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  let pendingProgress = "";
  child.stdout.on("data", (data) => {
    pendingProgress += data;
    const lines = pendingProgress.split("\n");
    pendingProgress = lines.pop() ?? "";
    for (const line of lines)
      if (line.startsWith("out_time_us=")) {
        const seconds = Number(line.slice(12)) / 1e6;
        if (Number.isFinite(seconds)) onTime?.(seconds);
      }
  });
  child.stderr.on("data", (data) => {
    diagnostics = (diagnostics + data).slice(-16000);
  });
  let elapsedMs: number;
  try {
    await new Promise<void>((resolve, reject) => {
      child.on("error", reject);
      child.on("close", (code) => {
        finished = true;
        if (signal?.aborted)
          reject(new DOMException("Cancelled", "AbortError"));
        else if (timedOut) reject(new Error("Benchmark render timed out"));
        else
          code === 0
            ? resolve()
            : reject(
                new Error(
                  diagnostics.slice(-4000) || "Benchmark render failed",
                ),
              );
      });
    });
    elapsedMs = performance.now() - start;
    if (!samples.length) capture();
    await sampling;
  } finally {
    clearInterval(timer);
    clearTimeout(timeout);
    signal?.removeEventListener("abort", abort);
    sampler?.kill();
  }
  const maxrss = /maxrss=(\d+)kiB/i.exec(diagnostics);
  return {
    elapsedMs,
    systemCpuPercent: numericAverage(samples.map((s) => s.cpu)),
    hostUsedRamMiB: numericMax(samples.map((s) => s.ram)),
    ffmpegPeakRssMiB: numericMax([
      ...rss,
      maxrss && Number(maxrss[1]) > 0 ? Number(maxrss[1]) / 1024 : null,
    ]),
    gpuPercent: numericAverage(samples.map((s) => s.gpu)),
    gpuUsedMiB: numericMax(samples.map((s) => s.gpuRam)),
    processSamples: rss.length,
    resourceSamples: samples.length,
  };
}

export async function runBenchmark(
  project: ProjectState,
  options: {
    runs?: number;
    stress?: boolean;
    signal?: AbortSignal;
    onProgress?: (message: string) => void;
  } = {},
) {
  validateProject(project);
  const runs = options.runs ?? 3;
  if (!Number.isInteger(runs) || runs < 1 || runs > 5)
    throw new Error("Choose 1–5 runs");
  if (!project.clips.some((c) => isVisual(c.trackId)))
    throw new Error("Add a visual clip before benchmarking");
  const id =
    new Date().toISOString().replace(/[:.]/g, "-") +
    "-" +
    randomUUID().slice(0, 8);
  const directory = path.join(storage, "benchmarks", id);
  await mkdir(directory, { recursive: true });
  const gpu = await readGpu();
  const report: BenchmarkReport = {
    version: 1,
    id,
    createdAt: new Date().toISOString(),
    projectId: project.id,
    projectTitle: project.title,
    machine: {
      cpu: os.cpus()[0]?.model ?? "Unknown",
      logicalCores: os.availableParallelism(),
      totalRamMiB: os.totalmem() / 1048576,
      platform: process.platform,
      gpu: gpu?.name ?? null,
    },
    sources: [],
    rows: [],
    skipped: [],
    notes: [
      "H.264, đầu ra 1080 theo tỷ lệ project; nguồn gốc và project không bị sửa.",
      "CPU và GPU là mức dùng toàn máy/GPU đầu tiên, có thể gồm ứng dụng khác. RAM FFmpeg là đỉnh lấy mẫu, không phải RAM riêng của GPU.",
      "Chỉ số GPU từ driver không phải phần trăm sử dụng riêng bộ mã hóa NVENC; có thể thấp dù NVENC đang xuất video.",
      "Mỗi encoder giữ preset/chất lượng hiện có của app; CPU và NVENC không được coi là hai bản có chất lượng tuyệt đối giống nhau.",
      "Thời gian chạy tách khỏi thời gian chờ hàng đợi; số liệu là trung vị các lần đo, gồm ảnh hưởng cache hệ điều hành.",
    ],
  };
  for (const asset of project.assets.filter((a) =>
    project.clips.some((c) => c.assetId === a.id),
  )) {
    options.signal?.throwIfAborted();
    const info = JSON.parse(
      await command("ffprobe", [
        "-v",
        "error",
        "-show_streams",
        "-of",
        "json",
        asset.localPath,
      ]),
    );
    const video = info.streams.find(
      (s: { codec_type: string }) => s.codec_type === "video",
    );
    report.sources.push({
      name: asset.name,
      codec: video?.codec_name ?? "audio",
      width: video?.width ?? null,
      height: video?.height ?? null,
      fps: video?.avg_frame_rate ?? null,
    });
  }
  const encoders = ["libx264"];
  options.signal?.throwIfAborted();
  const hardware = await probeHardwareEncoder();
  options.signal?.throwIfAborted();
  if (hardware.encoder) encoders.push(hardware.encoder);
  else report.skipped.push("Encoder phần cứng: " + hardware.reason);
  const scenarios = [
    { label: "Project hiện tại", project: structuredClone(project) },
  ];
  if (options.stress) {
    const sample = stressProject(project);
    if (sample)
      scenarios.push({
        label: "Mẫu 12 clip + lớp phụ từ nguồn thật",
        project: sample,
      });
    else report.skipped.push("Không có video phù hợp để tạo mẫu nhiều clip.");
  }
  for (const scenario of scenarios)
    for (const encoder of encoders) {
      const duration = projectDuration(scenario.project);
      const measurements: RenderMeasurement[] = [];
      const output = path.join(directory, "measuring.mp4");
      for (let index = 0; index < runs; index++) {
        options.signal?.throwIfAborted();
        const label = `${scenario.label} · ${encoder} · ${index + 1}/${runs}`;
        options.onProgress?.(label);
        let lastProgress = 0;
        const queuedAt = performance.now();
        try {
          const measurement = await mediaScheduler.run(
            "render",
            async () => {
              const queueMs = performance.now() - queuedAt;
              const previewActive = mediaScheduler.snapshot().previews > 0;
              const value = await measure(
                buildRender(scenario.project, output, encoder).args,
                options.signal,
                (seconds) => {
                  const progress = Math.min(
                    99,
                    Math.floor((seconds * 100) / duration),
                  );
                  if (progress >= lastProgress + 10) {
                    lastProgress = progress;
                    options.onProgress?.(`${label} · ${progress}%`);
                  }
                },
              );
              return {
                ...value,
                queueMs,
                previewActive,
                realtime: (duration * 1000) / value.elapsedMs,
                outputMiB: (await stat(output)).size / 1048576,
              };
            },
            options.signal,
          );
          const info = JSON.parse(
            await command("ffprobe", [
              "-v",
              "error",
              "-show_streams",
              "-show_format",
              "-of",
              "json",
              output,
            ]),
          );
          const video = info.streams.find(
            (s: { codec_type: string }) => s.codec_type === "video",
          );
          const [width, height] = dimensions[scenario.project.aspectRatio];
          const frames = Number(video?.nb_frames),
            seconds = Number(info.format.duration);
          if (
            video?.codec_name !== "h264" ||
            video.width !== width ||
            video.height !== height ||
            !Number.isFinite(frames) ||
            !Number.isFinite(seconds) ||
            Math.abs(frames - Math.round(duration * scenario.project.fps)) >
              1 ||
            Math.abs(seconds - duration) > 0.15
          )
            throw new Error("Benchmark output validation failed");
          measurements.push(measurement);
        } finally {
          await rm(output, { force: true });
        }
      }
      const medianMs = median(measurements.map((m) => m.elapsedMs))!;
      report.rows.push({
        scenario: scenario.label,
        encoder,
        duration,
        clips: scenario.project.clips.length,
        layers:
          (scenario.project.visualTracks?.length ?? 1) +
          (scenario.project.texts?.length ?? 0),
        medianMs,
        realtime: (duration * 1000) / medianMs,
        runs: measurements,
      });
    }
  options.signal?.throwIfAborted();
  if (!report.machine.gpu) report.machine.gpu = (await readGpu())?.name ?? null;
  const json = JSON.stringify(report, null, 2);
  await writeFile(path.join(directory, "report.json"), json);
  await writeFile(path.join(directory, "report.md"), benchmarkMarkdown(report));
  // Rename a unique temporary file so readers never see half a report.
  const { rename } = await import("node:fs/promises");
  const latest = path.join(storage, "benchmarks", ".latest-" + id + ".json");
  await writeFile(latest, json);
  await rename(latest, path.join(storage, "benchmarks", "latest.json"));
  return report;
}

export function benchmarkMarkdown(report: BenchmarkReport) {
  const clean = (value: string) => value.replace(/[|\r\n]/g, " ");
  return (
    `# Đo hiệu năng H.264 / 1080\n\nProject: ${clean(report.projectTitle)}\n\nMáy: ${clean(report.machine.cpu)} · ${(report.machine.totalRamMiB / 1024).toFixed(1)} GiB RAM · ${clean(report.machine.gpu ?? "GPU không đọc được")}\n\n| Mẫu | Encoder | Video (s) | Trung vị xuất (s) | Tốc độ so thời gian thực | CPU toàn máy TB | RAM FFmpeg đỉnh lấy mẫu |\n|---|---|---:|---:|---:|---:|---:|\n` +
    report.rows
      .map(
        (row) =>
          `| ${clean(row.scenario)} | ${row.encoder} | ${row.duration.toFixed(2)} | ${(row.medianMs / 1000).toFixed(2)} | ${row.realtime.toFixed(2)}× | ${numericAverage(row.runs.map((r) => r.systemCpuPercent))?.toFixed(1) ?? "—"}% | ${numericMax(row.runs.map((r) => r.ffmpegPeakRssMiB))?.toFixed(0) ?? "—"} MiB |`,
      )
      .join("\n") +
    "\n\n" +
    report.notes.map((note) => "- " + note).join("\n") +
    (report.skipped.length
      ? "\n\nBỏ qua: " + report.skipped.map(clean).join("; ")
      : "") +
    "\n"
  );
}

export async function latestBenchmark(): Promise<BenchmarkReport | null> {
  try {
    return JSON.parse(
      await readFile(path.join(storage, "benchmarks", "latest.json"), "utf8"),
    );
  } catch {
    return null;
  }
}

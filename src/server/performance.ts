import os from "node:os";
import { spawn } from "node:child_process";
import { mediaScheduler } from "./media-jobs";
import type { GpuSample } from "@/types/performance";

export function createCpuSampler() {
  const read = () =>
    os.cpus().reduce(
      (sum, cpu) => ({
        idle: sum.idle + cpu.times.idle,
        total: sum.total + Object.values(cpu.times).reduce((a, b) => a + b, 0),
      }),
      { idle: 0, total: 0 },
    );
  let previous = read();
  return () => {
    const current = read(),
      total = current.total - previous.total,
      idle = current.idle - previous.idle;
    previous = current;
    return total > 0
      ? Math.max(0, Math.min(100, 100 * (1 - idle / total)))
      : null;
  };
}
export function parseGpu(output: string): GpuSample | null {
  const line = output.trim().split(/\r?\n/)[0];
  if (!line) return null;
  const [name, usage, used, total] = line.split(",").map((s) => s.trim());
  if (!name || total === undefined) return null;
  const number = (value: string) =>
    value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
  return {
    name,
    utilizationPercent: number(usage),
    usedMiB: number(used),
    totalMiB: number(total),
  };
}
const shared = globalThis as typeof globalThis & {
  vibePerformance?: {
    cpu: ReturnType<typeof createCpuSampler>;
    gpu?: Promise<GpuSample | null>;
    gpuAt: number;
    gpuPending?: boolean;
  };
};
const state = (shared.vibePerformance ??= {
  cpu: createCpuSampler(),
  gpuAt: 0,
});
export function readGpu() {
  if (state.gpu && (state.gpuPending || Date.now() - state.gpuAt < 2000))
    return state.gpu;
  state.gpuAt = Date.now();
  state.gpuPending = true;
  return (state.gpu = new Promise<GpuSample | null>((resolve) => {
    const child = spawn(
      "nvidia-smi",
      [
        "--query-gpu=name,utilization.gpu,memory.used,memory.total",
        "--format=csv,noheader,nounits",
      ],
      { windowsHide: true },
    );
    let output = "";
    const timeout = setTimeout(() => {
      child.kill();
      resolve(null);
    }, 3000);
    child.stderr.resume();
    child.stdout.on("data", (data) => {
      output = (output + data).slice(-4000);
    });
    child.on("error", () => {
      clearTimeout(timeout);
      resolve(null);
    });
    child.on("close", (code) => {
      clearTimeout(timeout);
      resolve(code === 0 ? parseGpu(output) : null);
    });
  }).finally(() => {
    state.gpuPending = false;
  }));
}
export async function readPerformance() {
  const gpu = await readGpu();
  return {
    at: Date.now(),
    cpuPercent: state.cpu(),
    totalRamMiB: os.totalmem() / 1048576,
    usedRamMiB: (os.totalmem() - os.freemem()) / 1048576,
    serverRssMiB: process.memoryUsage().rss / 1048576,
    gpu,
    scheduler: mediaScheduler.snapshot(),
  };
}

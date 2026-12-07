export interface GpuSample {
  name: string;
  utilizationPercent: number | null;
  usedMiB: number | null;
  totalMiB: number | null;
}
export interface RenderMeasurement {
  previewActive: boolean;
  elapsedMs: number;
  queueMs: number;
  realtime: number;
  outputMiB: number;
  systemCpuPercent: number | null;
  hostUsedRamMiB: number | null;
  ffmpegPeakRssMiB: number | null;
  gpuPercent: number | null;
  gpuUsedMiB: number | null;
  processSamples: number;
  resourceSamples: number;
}
export interface BenchmarkRow {
  scenario: string;
  encoder: string;
  duration: number;
  clips: number;
  layers: number;
  medianMs: number;
  realtime: number;
  runs: RenderMeasurement[];
}
export interface BenchmarkReport {
  version: 1;
  id: string;
  createdAt: string;
  projectId: string;
  projectTitle: string;
  machine: {
    cpu: string;
    logicalCores: number;
    totalRamMiB: number;
    platform: string;
    gpu: string | null;
  };
  sources: {
    name: string;
    codec: string;
    width: number | null;
    height: number | null;
    fps: string | null;
  }[];
  rows: BenchmarkRow[];
  skipped: string[];
  notes: string[];
}
export interface PreviewMetrics {
  intervalSeconds: number;
  clockFps: number | null;
  uiP95Ms: number | null;
  decodedFrames: number | null;
  droppedFrames: number | null;
  samples: number;
  playing: boolean;
}

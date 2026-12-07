"use client";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { Activity, Download, X } from "lucide-react";
import { createFrameClock } from "@/lib/frame-clock";
import { numericAverage, numericMax } from "@/lib/performance";
import type { BenchmarkReport } from "@/types/performance";
import type { ProjectState } from "@/types/timeline";
import type { readPerformance } from "@/server/performance";
import { usePreviewMetrics } from "./use-preview-metrics";
import FloatingControls from "./floating-controls";
import "./performance.css";

type System = Awaited<ReturnType<typeof readPerformance>>;
type Job = {
  id: string;
  projectId: string;
  status: string;
  message: string;
  report?: BenchmarkReport;
};
const number = (value: number | null | undefined, digits = 1) =>
  value == null ? "—" : value.toFixed(digits);

function Content({
  project,
  clock,
  playing,
  close,
}: {
  project: ProjectState;
  clock: ReturnType<typeof createFrameClock>;
  playing: boolean;
  close: () => void;
}) {
  const preview = usePreviewMetrics(clock, playing);
  const [system, setSystem] = useState<System | null>(null);
  const [report, setReport] = useState<BenchmarkReport | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState("");
  const [stress, setStress] = useState(false);
  const [starting, setStarting] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let active = true,
      pending = false;
    const refresh = async () => {
      if (pending) return;
      pending = true;
      try {
        const [resource, running] = await Promise.all([
          fetch("/api/performance", { signal: abort.signal }),
          fetch("/api/performance/benchmark", { signal: abort.signal }),
        ]);
        if (!resource.ok || !running.ok)
          throw new Error("Không đọc được bảng hiệu năng.");
        const [data, jobs] = await Promise.all([
          resource.json(),
          running.json(),
        ]);
        if (active) {
          setSystem(data.system);
          setReport(data.report);
          setJob(jobs.job);
        }
      } catch (e) {
        if (active) setError(String(e));
      } finally {
        pending = false;
      }
    };
    void refresh();
    const timer = setInterval(() => void refresh(), 2000);
    return () => {
      active = false;
      clearInterval(timer);
      abort.abort();
    };
  }, []);
  const running = job?.status === "running";
  async function start() {
    setStarting(true);
    setError("");
    try {
      const response = await fetch("/api/performance/benchmark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ project, stress }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setJob(data.job);
    } catch (e) {
      setError(String(e));
    } finally {
      setStarting(false);
    }
  }
  async function cancel() {
    try {
      const response = await fetch(
        "/api/performance/benchmark?id=" + encodeURIComponent(job!.id),
        { method: "DELETE" },
      );
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setJob(data.job);
    } catch (e) {
      setError(String(e));
    }
  }
  function download() {
    if (!report) return;
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: "application/json" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "h264-1080-benchmark.json";
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <>
      <div className="section-heading">
        <FloatingControls />
        <Dialog.Title>Hiệu năng · H.264 / 1080</Dialog.Title>
        <button aria-label="Đóng bảng hiệu năng" onClick={close}>
          <X size={16} />
        </button>
      </div>
      <Dialog.Description>
        Đo preview ngay khi bảng mở. Chạy bài đo xuất bằng bản sao của trạng
        thái hiện tại; nguồn và project không bị sửa.
      </Dialog.Description>
      <div className="perf-live">
        <div>
          <small>Preview cập nhật</small>
          <strong>
            {number(preview.clockFps)} <em>FPS</em>
          </strong>
        </div>
        <div>
          <small>Nhịp UI p95</small>
          <strong>
            {number(preview.uiP95Ms)} <em>ms</em>
          </strong>
        </div>
        <div>
          <small>
            Khung hình giải mã / rơi · {number(preview.intervalSeconds)} s
          </small>
          <strong>
            {number(preview.decodedFrames, 0)} /{" "}
            {number(preview.droppedFrames, 0)}
          </strong>
        </div>
        <div>
          <small>CPU toàn máy</small>
          <strong>
            {number(system?.cpuPercent)}
            <em>%</em>
          </strong>
        </div>
        <div>
          <small>RAM toàn máy đang dùng</small>
          <strong>
            {number(system ? system.usedRamMiB / 1024 : null)} /{" "}
            {number(system ? system.totalRamMiB / 1024 : null)} <em>GiB</em>
          </strong>
        </div>
        <div>
          <small>GPU toàn máy</small>
          <strong>
            {number(system?.gpu?.utilizationPercent)}
            <em>%</em> · {number(system?.gpu?.usedMiB, 0)} <em>MiB</em>
          </strong>
        </div>
      </div>
      <p className="perf-help">
        FPS là nhịp cập nhật preview, không phải phép đếm frame giải mã. Frame
        giải mã/rơi là phần tăng trong khoảng một giây, cộng các lớp video đang
        phát. Dấu — nghĩa là chưa có mẫu hoặc thiết bị không cung cấp số liệu.
        Chỉ số GPU không đo riêng mức sử dụng bộ mã hóa NVENC.
      </p>
      <p className="perf-help">
        {system?.gpu?.name ?? "GPU: chưa có số liệu"} ·{" "}
        {system?.scheduler.active ?? "—"} tác vụ đang chạy ·{" "}
        {system?.scheduler.queued ?? "—"} đang chờ.
      </p>
      <div className="perf-actions">
        <button
          onClick={() => void start()}
          disabled={running || starting || !project.clips.length}
        >
          {starting ? "Đang bắt đầu…" : "Đo xuất project này · 3 lượt/encoder"}
        </button>
        <label>
          <input
            type="checkbox"
            checked={stress}
            disabled={running || starting}
            onChange={(event) => setStress(event.target.checked)}
          />
          Thêm mẫu nhiều clip/lớp
        </label>
        {running && <button onClick={() => void cancel()}>Hủy bài đo</button>}
      </div>
      {job && (
        <p
          role="status"
          className={job.status === "error" ? "perf-error" : "perf-help"}
        >
          {job.projectId !== project.id ? "Bài đo project khác: " : ""}
          {job.message}
        </p>
      )}
      {error && (
        <p role="alert" className="perf-error">
          {error}
        </p>
      )}
      {report ? (
        <>
          <div className="perf-report-title">
            <h3>Kết quả gần nhất · {report.projectTitle}</h3>
            <button onClick={download}>
              <Download size={14} /> JSON
            </button>
          </div>
          <p className="perf-help">
            {new Date(report.createdAt).toLocaleString("vi-VN", {
              timeZone: "Asia/Bangkok",
            })}{" "}
            · {report.machine.cpu} · {number(report.machine.totalRamMiB / 1024)}{" "}
            GiB RAM
          </p>
          <div className="perf-table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Mẫu / encoder</th>
                  <th>Video</th>
                  <th>Xuất trung vị</th>
                  <th>Tốc độ</th>
                  <th>CPU máy TB</th>
                  <th>RAM FFmpeg*</th>
                  <th>GPU TB</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((row) => (
                  <tr key={row.scenario + row.encoder}>
                    <td>
                      {row.scenario}
                      <small>
                        {row.encoder} · {row.clips} clip
                        {row.runs.some((run) => run.previewActive)
                          ? " · có phát preview"
                          : ""}
                      </small>
                    </td>
                    <td>{number(row.duration)} s</td>
                    <td>{number(row.medianMs / 1000, 2)} s</td>
                    <td>{number(row.realtime, 2)}×</td>
                    <td>
                      {number(
                        numericAverage(
                          row.runs.map((run) => run.systemCpuPercent),
                        ),
                      )}
                      %
                    </td>
                    <td>
                      {number(
                        numericMax(row.runs.map((run) => run.ffmpegPeakRssMiB)),
                        0,
                      )}{" "}
                      MiB
                    </td>
                    <td>
                      {number(
                        numericAverage(row.runs.map((run) => run.gpuPercent)),
                      )}
                      %
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="perf-help">
            Tốc độ 2× nghĩa là xuất video 20 giây mất khoảng 10 giây. *RAM
            FFmpeg là đỉnh lấy mẫu. Các mức CPU/GPU có thể gồm ứng dụng khác.
          </p>
          <details>
            <summary>Phạm vi và điều kiện đo</summary>
            <ul>
              {report.notes.map((note) => (
                <li key={note}>{note}</li>
              ))}
              {report.skipped.map((note) => (
                <li key={note}>{note}</li>
              ))}
            </ul>
          </details>
        </>
      ) : (
        <p className="perf-help">
          Chưa có kết quả xuất. Bấm “Đo xuất project này” để so sánh CPU và
          encoder phần cứng khả dụng.
        </p>
      )}
    </>
  );
}

export default function PerformancePanel({
  project,
  clock,
  playing,
}: {
  project: ProjectState;
  clock: ReturnType<typeof createFrameClock>;
  playing: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog.Root open={open} onOpenChange={setOpen} modal={false}>
      <Dialog.Trigger asChild>
        <button
          aria-label="Bảng hiệu năng"
          title="Đo preview, CPU, RAM, GPU và tốc độ xuất"
        >
          <Activity size={16} />
        </button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Content
          className="modal performance-panel"
          onInteractOutside={(event) => event.preventDefault()}
        >
          <Content
            project={project}
            clock={clock}
            playing={playing}
            close={() => setOpen(false)}
          />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

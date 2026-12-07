import { NextRequest } from "next/server";
import { randomUUID } from "node:crypto";
import { guard, error } from "@/server/local";
import { allowedMedia } from "@/server/db";
import { validateProject } from "@/server/validate";
import { runBenchmark } from "@/server/benchmark";
import type { BenchmarkReport } from "@/types/performance";

interface Job {
  id: string;
  projectId: string;
  status: "running" | "done" | "error" | "cancelled";
  message: string;
  report?: BenchmarkReport;
  controller: AbortController;
}
const shared = globalThis as typeof globalThis & { vibeBenchmarkJob?: Job };
export const runtime = "nodejs";
function publicJob(job: Job | undefined) {
  return job
    ? {
        id: job.id,
        projectId: job.projectId,
        status: job.status,
        message: job.message,
        report: job.report,
      }
    : null;
}
export async function GET(request: NextRequest) {
  try {
    guard(request);
    return Response.json(
      { job: publicJob(shared.vibeBenchmarkJob) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return error(e);
  }
}
export async function POST(request: NextRequest) {
  try {
    guard(request);
    const { project, stress = false } = await request.json();
    validateProject(project);
    if (
      typeof stress !== "boolean" ||
      project.assets.some(
        (a: { localPath: string }) => !allowedMedia(a.localPath),
      )
    )
      throw new Error("Invalid benchmark request");
    if (shared.vibeBenchmarkJob?.status === "running")
      return Response.json({ error: "Một bài đo đang chạy." }, { status: 409 });
    const job: Job = {
      id: randomUUID(),
      projectId: project.id,
      status: "running",
      message: "Đang kiểm tra nguồn và encoder…",
      controller: new AbortController(),
    };
    shared.vibeBenchmarkJob = job;
    void runBenchmark(project, {
      runs: 3,
      stress,
      signal: job.controller.signal,
      onProgress: (message) => {
        job.message = message;
      },
    })
      .then((report) => {
        job.report = report;
        job.status = "done";
        job.message = "Đã hoàn tất bài đo H.264 / 1080.";
      })
      .catch((e) => {
        job.status = job.controller.signal.aborted ? "cancelled" : "error";
        job.message = job.controller.signal.aborted
          ? "Đã hủy bài đo."
          : String(e);
      });
    return Response.json({ job: publicJob(job) }, { status: 202 });
  } catch (e) {
    return error(e);
  }
}
export async function DELETE(request: NextRequest) {
  try {
    guard(request);
    const job = shared.vibeBenchmarkJob;
    if (job && request.nextUrl.searchParams.get("id") !== job.id)
      return Response.json(
        { error: "Bài đo đã thay đổi. Tải lại trạng thái trước khi hủy." },
        { status: 409 },
      );
    if (job?.status === "running") {
      job.controller.abort();
      job.message = "Đang hủy bài đo…";
    }
    return Response.json({ job: publicJob(job) });
  } catch (e) {
    return error(e);
  }
}

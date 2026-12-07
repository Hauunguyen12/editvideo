import { NextRequest } from "next/server";
import { guard, error } from "@/server/local";
import { readPerformance } from "@/server/performance";
import { latestBenchmark } from "@/server/benchmark";
export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  try {
    guard(request);
    const [system, report] = await Promise.all([
      readPerformance(),
      latestBenchmark(),
    ]);
    return Response.json(
      { system, report },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (e) {
    return error(e);
  }
}

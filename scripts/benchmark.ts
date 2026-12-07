import Database from "better-sqlite3";
import path from "node:path";
import { runBenchmark } from "../src/server/benchmark";
import { storage } from "../src/server/db";
import type { ProjectState } from "../src/types/timeline";

const args = process.argv.slice(2);
if (args.includes("--help")) {
  console.log("npm run benchmark -- [--project ID] [--runs 1-5] [--stress]");
  process.exit(0);
}
for (let i = 0; i < args.length; i++) {
  if (args[i] === "--stress") continue;
  if (
    ["--project", "--runs"].includes(args[i]) &&
    args[i + 1] &&
    !args[i + 1].startsWith("--")
  ) {
    i++;
    continue;
  }
  throw new Error("Unknown or incomplete benchmark option: " + args[i]);
}
const projectIndex = args.indexOf("--project"),
  runsIndex = args.indexOf("--runs");
const database = new Database(path.join(storage, "studio.db"), {
  readonly: true,
});
const row = (
  projectIndex >= 0
    ? database
        .prepare("SELECT state FROM projects WHERE id=?")
        .get(args[projectIndex + 1])
    : database
        .prepare("SELECT state FROM projects ORDER BY updated_at DESC LIMIT 1")
        .get()
) as { state: string } | undefined;
database.close();
if (!row) throw new Error("Project not found");
const controller = new AbortController();
process.once("SIGINT", () => controller.abort());
const report = await runBenchmark(JSON.parse(row.state) as ProjectState, {
  runs: runsIndex >= 0 ? Number(args[runsIndex + 1]) : 3,
  stress: args.includes("--stress"),
  signal: controller.signal,
  onProgress: (message) => console.log(message),
});
console.log(
  JSON.stringify(
    {
      report: path.join(storage, "benchmarks", report.id, "report.md"),
      rows: report.rows.map((r) => ({
        scenario: r.scenario,
        encoder: r.encoder,
        seconds: r.medianMs / 1000,
        realtime: r.realtime,
      })),
    },
    null,
    2,
  ),
);

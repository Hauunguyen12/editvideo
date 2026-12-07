import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const base = process.env.VIBE_TEST_URL ?? "http://127.0.0.1:3101";
async function request(method: string, url: string, body?: unknown) {
  return fetch(base + url, {
    method,
    headers: { "Content-Type": "application/json", Origin: base },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const project = await (
  await request("GET", "/api/projects?id=benchmark-preview-check")
).json();
project.title = "API benchmark copy";
project.texts = [];
project.clips = [
  { ...project.clips[0], sourceStart: 0, sourceEnd: 0.6, timelineStart: 0 },
];
const blocked = await fetch(base + "/api/performance/benchmark", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    Origin: "https://outside.example",
  },
  body: JSON.stringify({ project }),
});
assert.equal(blocked.status, 400);
const first = await request("POST", "/api/performance/benchmark", { project });
assert.equal(first.status, 202);
const id = (await first.json()).job.id;
assert.equal(
  (await request("POST", "/api/performance/benchmark", { project })).status,
  409,
);
assert.equal(
  (await request("DELETE", "/api/performance/benchmark?id=stale-job")).status,
  409,
);
assert.equal(
  (await request("DELETE", "/api/performance/benchmark?id=" + id)).status,
  200,
);
async function wait() {
  for (let i = 0; i < 240; i++) {
    const job = (
      await (await request("GET", "/api/performance/benchmark")).json()
    ).job;
    if (job.status !== "running") return job;
    await delay(250);
  }
  throw new Error("Benchmark did not finish within test timeout");
}
assert.equal((await wait()).status, "cancelled");
assert.equal(
  (await request("POST", "/api/performance/benchmark", { project })).status,
  202,
);
const completed = await wait();
assert.equal(completed.status, "done", completed.message);
assert.ok(completed.report.rows.length >= 1);
assert.ok(
  completed.report.rows.every(
    (row: { runs: unknown[]; duration: number }) =>
      row.runs.length === 3 && Math.abs(row.duration - 0.6) < 0.01,
  ),
);
const performance = await (await request("GET", "/api/performance")).json();
assert.equal(performance.report.projectTitle, "API benchmark copy");
assert.ok(performance.system.totalRamMiB > 0);
const original = await (
  await request("GET", "/api/projects?id=benchmark-preview-check")
).json();
assert.notEqual(original.title, project.title);
console.log(
  "Benchmark API passed: origin guard, single job, stale cancel protection, cancellation, full result and original project unchanged.",
);

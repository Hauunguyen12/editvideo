import test from "node:test";
import assert from "node:assert/strict";
import {
  createTaskLimiter,
  createMediaScheduler,
} from "../src/server/media-jobs";

test("media jobs bound concurrency and release queued work after failure", async () => {
  const run = createTaskLimiter(2);
  let active = 0,
    peak = 0;
  const started: number[] = [];
  const results = await Promise.allSettled(
    Array.from({ length: 8 }, (_, i) =>
      run(async () => {
        started.push(i);
        peak = Math.max(peak, ++active);
        await new Promise((resolve) => setTimeout(resolve, 5));
        active--;
        if (i === 1) throw new Error("bad media");
        return i;
      }),
    ),
  );
  assert.equal(peak, 2);
  assert.equal(active, 0);
  assert.deepEqual(started, [0, 1, 2, 3, 4, 5, 6, 7]);
  assert.equal(results.filter((r) => r.status === "rejected").length, 1);
  assert.equal(await run(async () => "ready"), "ready");
});

test("scheduler serializes renders, defers background during playback, and cancels queued work", async () => {
  const scheduler = createMediaScheduler();
  const started: string[] = [];
  const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
  scheduler.preview("tab", true);
  const background = scheduler.run("background", async () => {
    started.push("background");
  });
  await scheduler.run("interactive", async () => {
    started.push("probe");
  });
  assert.deepEqual(started, ["probe"]);
  let release!: () => void;
  const render = scheduler.run("render", async () => {
    started.push("render");
    await new Promise<void>((resolve) => {
      release = resolve;
    });
  });
  await tick();
  const abort = new AbortController();
  const cancelled = scheduler.run(
    "render",
    async () => {
      started.push("cancelled");
    },
    abort.signal,
  );
  const rejected = assert.rejects(cancelled, { name: "AbortError" });
  abort.abort();
  await rejected;
  const next = scheduler.run("render", async () => {
    started.push("next");
    throw new Error("bad render");
  });
  const failed = assert.rejects(next, /bad render/);
  scheduler.preview("tab", false);
  assert.deepEqual(started, ["probe", "render"]);
  release();
  await render;
  await failed;
  await background;
  assert.deepEqual(started, ["probe", "render", "next", "background"]);
});

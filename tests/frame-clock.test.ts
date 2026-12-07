import test from "node:test";
import assert from "node:assert/strict";
import { createFrameClock } from "../src/lib/frame-clock";

test("frame clock notifies only changes and unsubscribes independently", () => {
  const clock = createFrameClock();
  let calls = 0;
  const stop = clock.subscribe(() => calls++);
  clock.set(10);
  clock.set(10);
  assert.equal(clock.get(), 10);
  assert.equal(calls, 1);
  stop();
  clock.set(11);
  assert.equal(calls, 1);
  assert.equal(createFrameClock().get(), 0);
});

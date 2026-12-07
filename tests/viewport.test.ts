import test from "node:test";
import assert from "node:assert/strict";
import { inTimelineViewport } from "../src/lib/viewport";
test("timeline viewport keeps crossing clips and overscan but excludes distant clips", () => {
  const viewport = { left: 1000, width: 500 };
  assert.equal(inTimelineViewport(0, 100, 70, viewport), true);
  assert.equal(inTimelineViewport(11, 1, 70, viewport), true);
  assert.equal(inTimelineViewport(0, 1, 70, viewport), false);
  assert.equal(inTimelineViewport(50, 1, 70, viewport), false);
  assert.equal(inTimelineViewport(20, 1, 70, viewport), true);
});

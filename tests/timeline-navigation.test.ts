import { test } from "node:test";
import assert from "node:assert/strict";
import { adjacentEdit } from "../src/lib/timeline-navigation";

test("edit navigation ignores current boundary and duplicate frame positions", () => {
  assert.equal(adjacentEdit([0, 2, 2.001, 5], 2, 1, 30), 5);
  assert.equal(adjacentEdit([0, 2, 2.001, 5], 2, -1, 30), 0);
  assert.equal(adjacentEdit([0, 2, 5], 3, -1, 30), 2);
  assert.equal(adjacentEdit([0, 2, 5], 5, 1, 30), 5);
  assert.equal(adjacentEdit([0, 2, 5], 0, -1, 30), 0);
});

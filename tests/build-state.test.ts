import test from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  statSync,
  utimesSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import buildState from "../scripts/build-state.cjs";
test("build stamp detects content changes even with preserved timestamps and ignores storage", () => {
  const root = mkdtempSync(path.join(tmpdir(), "vibe-build-"));
  mkdirSync(path.join(root, "src"));
  mkdirSync(path.join(root, ".next"));
  const source = path.join(root, "src", "test.ts");
  writeFileSync(source, "before");
  writeFileSync(path.join(root, ".next", "BUILD_ID"), "test");
  assert.equal(buildState.fresh(root), false);
  writeFileSync(
    path.join(root, ".next", "vibe-build.json"),
    JSON.stringify({
      fingerprint: buildState.fingerprint(root),
      buildId: "test",
    }),
  );
  assert.equal(buildState.fresh(root), true);
  mkdirSync(path.join(root, "storage"));
  writeFileSync(path.join(root, "storage", "data"), "media");
  assert.equal(buildState.fresh(root), true);
  const before = statSync(source);
  writeFileSync(source, "after");
  utimesSync(source, before.atime, before.mtime);
  assert.equal(buildState.fresh(root), false);
});

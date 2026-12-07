import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile, readFile, stat } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { createProxyCache } from "../src/server/proxy-cache";
test("proxy budget evicts unused generated files, keeps active proxies and unrelated files", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "vibe-cache-"));
  const old = path.join(dir, "a".repeat(64) + ".mp4");
  const active = path.join(dir, "b".repeat(64) + ".mp4");
  const next = path.join(dir, "c".repeat(64) + ".mp4");
  const temporary = path.join(dir, "temp.mp4");
  const original = path.join(dir, "original.mp4");
  await Promise.all(
    [old, active, temporary, original].map((file) =>
      writeFile(file, Buffer.alloc(6)),
    ),
  );
  const cache = createProxyCache(dir, 12);
  await cache.use(active);
  await cache.publish(temporary, next);
  await assert.rejects(stat(old));
  assert.equal((await stat(active)).size, 6);
  assert.equal((await stat(next)).size, 6);
  assert.equal((await readFile(original)).length, 6);
  await writeFile(temporary, Buffer.alloc(6));
  await assert.rejects(cache.publish(temporary, old), /cache is full/);
  assert.equal((await stat(temporary)).size, 6);
});

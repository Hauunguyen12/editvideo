import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import path from "node:path";
import { tmpdir } from "node:os";
import { fileBody } from "../src/server/file-stream";
test("file streaming preserves ranges and handles cancellation during pending reads", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "vibe-stream-"));
  const file = path.join(directory, "media.bin");
  await writeFile(file, Buffer.alloc(1024 * 1024, 42));
  const response = new Response(fileBody(file, { start: 10, end: 109 }));
  assert.deepEqual(
    Buffer.from(await response.arrayBuffer()),
    Buffer.alloc(100, 42),
  );
  for (let i = 0; i < 10; i++) {
    const reader = fileBody(file).getReader();
    const reading = reader.read();
    await reader.cancel();
    await reading;
  }
  const abort = new AbortController();
  const reader = fileBody(file, { signal: abort.signal }).getReader();
  const reading = reader.read();
  const rejected = assert.rejects(reading, { name: "AbortError" });
  abort.abort();
  await rejected;
});

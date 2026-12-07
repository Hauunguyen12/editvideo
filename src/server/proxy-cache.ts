import { readdir, stat, rm, rename, utimes, mkdir } from "node:fs/promises";
import path from "node:path";
import { createTaskLimiter } from "./media-jobs";

/** Only generated hash-named proxies belong to this budget, never original media. */
export function createProxyCache(directory: string, budget: number) {
  const run = createTaskLimiter(1);
  const pins = new Map<string, number>();
  async function prune(required = 0) {
    await mkdir(directory, { recursive: true });
    const files = [];
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      if (
        entry.isFile() &&
        /^[a-f0-9]{64}\.mp4\.[a-f0-9-]{36}\.mp4$/.test(entry.name)
      ) {
        const temporary = path.join(directory, entry.name);
        try {
          if ((await stat(temporary)).mtimeMs < Date.now() - 7 * 86400_000)
            await rm(temporary);
        } catch {}
      }
      if (!entry.isFile() || !/^[a-f0-9]{64}\.mp4$/.test(entry.name)) continue;
      const file = path.join(directory, entry.name);
      try {
        files.push({ file, ...(await stat(file)) });
      } catch {}
    }
    const now = Date.now();
    for (const [file, until] of pins) if (until <= now) pins.delete(file);
    let total = files.reduce((sum, file) => sum + file.size, 0);
    for (const file of files.sort((a, b) => a.atimeMs - b.atimeMs)) {
      if (total + required <= budget) break;
      if (pins.has(file.file)) continue;
      try {
        await rm(file.file);
        total -= file.size;
      } catch {}
    }
    if (total + required > budget)
      throw new Error(
        "Proxy cache is full; pause previews or increase VIBE_PROXY_CACHE_MB",
      );
    return total;
  }
  return {
    async use(file: string) {
      const info = await stat(file);
      if (!info.size) throw new Error("Proxy unavailable");
      const now = Date.now();
      const previous = pins.get(file) ?? 0;
      pins.set(file, now + 5 * 60_000);
      if (previous < now + 4 * 60_000)
        await utimes(file, new Date(now), info.mtime).catch(() => {});
      return file;
    },
    publish(temporary: string, output: string) {
      return run(async () => {
        const info = await stat(temporary);
        if (!info.size || info.size > budget)
          throw new Error("Proxy exceeds cache budget");
        await prune(info.size);
        await rename(temporary, output);
        pins.set(output, Date.now() + 5 * 60_000);
      });
    },
    prune: () => run(() => prune()),
  };
}

/** Share a small budget across import and waveform work in this server process. */
export function createTaskLimiter(limit: number) {
  if (!Number.isInteger(limit) || limit < 1)
    throw new Error("Invalid task limit");
  let active = 0;
  const waiting: Array<() => void> = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    await new Promise<void>((resolve) => {
      const start = () => {
        active++;
        resolve();
      };
      if (active < limit) start();
      else waiting.push(start);
    });
    try {
      return await task();
    } finally {
      active--;
      waiting.shift()?.();
    }
  };
}

export type MediaJobKind = "interactive" | "render" | "background";
export function createMediaScheduler() {
  let active = 0,
    renders = 0;
  const previews = new Map<string, number>();
  const waiting: Array<{
    kind: MediaJobKind;
    maxRenders: number;
    start: () => void;
    signal?: AbortSignal;
    reject: (reason: unknown) => void;
    abort: () => void;
  }> = [];
  let wake: ReturnType<typeof setTimeout> | undefined;
  const pump = () => {
    clearTimeout(wake);
    const now = Date.now();
    for (const [id, expires] of previews)
      if (expires <= now) previews.delete(id);
    while (active < 2) {
      const index = waiting.findIndex(
        (job) =>
          job.kind === "interactive" ||
          (job.kind === "render"
            ? renders < job.maxRenders
            : renders === 0 && previews.size === 0),
      );
      if (index < 0) break;
      const [job] = waiting.splice(index, 1);
      job.signal?.removeEventListener("abort", job.abort);
      job.start();
    }
    if (previews.size && waiting.length) {
      wake = setTimeout(
        pump,
        Math.max(1, Math.min(...previews.values()) - Date.now()),
      );
      wake.unref?.();
    }
  };
  return {
    snapshot() {
      const now = Date.now();
      return {
        active,
        renders,
        queued: waiting.length,
        previews: [...previews.values()].filter((until) => until > now).length,
      };
    },
    preview(id: string, playing: boolean) {
      if (playing) previews.set(id, Date.now() + 7000);
      else previews.delete(id);
      pump();
    },
    async run<T>(
      kind: MediaJobKind,
      task: () => Promise<T>,
      signal?: AbortSignal,
      options?: { maxRenders?: number },
    ): Promise<T> {
      await new Promise<void>((resolve, reject) => {
        if (signal?.aborted) {
          reject(new DOMException("Cancelled", "AbortError"));
          return;
        }
        const job = {
          kind,
          maxRenders: Math.max(1, options?.maxRenders ?? 1),
          signal,
          reject,
          start: () => {
            active++;
            if (kind === "render") renders++;
            resolve();
          },
          abort: () => {
            const index = waiting.indexOf(job);
            if (index >= 0) waiting.splice(index, 1);
            reject(new DOMException("Cancelled", "AbortError"));
            pump();
          },
        };
        signal?.addEventListener("abort", job.abort, { once: true });
        waiting.push(job);
        waiting.sort(
          (a, b) =>
            ({ interactive: 0, render: 1, background: 2 })[a.kind] -
            { interactive: 0, render: 1, background: 2 }[b.kind],
        );
        pump();
      });
      try {
        signal?.throwIfAborted();
        return await task();
      } finally {
        active--;
        if (kind === "render") renders--;
        pump();
      }
    },
  };
}
const shared = globalThis as typeof globalThis & {
  vibeMediaScheduler?: ReturnType<typeof createMediaScheduler>;
};
export const mediaScheduler = (shared.vibeMediaScheduler ??=
  createMediaScheduler());
export const runMediaTask = <T>(task: () => Promise<T>) =>
  mediaScheduler.run("background", task);

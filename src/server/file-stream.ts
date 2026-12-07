import { createReadStream } from "node:fs";

/** Pull one chunk at a time and stop disk reads when the HTTP consumer disappears. */
export function fileBody(
  file: string,
  options: { start?: number; end?: number; signal?: AbortSignal } = {},
) {
  const source = createReadStream(file, {
    start: options.start,
    end: options.end,
  });
  const iterator = source[Symbol.asyncIterator]();
  let ended = false;
  let control: ReadableStreamDefaultController<Uint8Array>;
  const cleanup = () => options.signal?.removeEventListener("abort", abort);
  const abort = () => {
    if (ended) return;
    ended = true;
    cleanup();
    source.destroy();
    try {
      control.error(new DOMException("Cancelled", "AbortError"));
    } catch {}
  };
  return new ReadableStream<Uint8Array>({
    start(controller) {
      control = controller;
      options.signal?.addEventListener("abort", abort, { once: true });
      if (options.signal?.aborted) abort();
    },
    async pull(controller) {
      if (ended) return;
      try {
        const { done, value } = await iterator.next();
        if (ended) return;
        if (done) {
          ended = true;
          cleanup();
          controller.close();
        } else controller.enqueue(value);
      } catch (e) {
        if (!ended) {
          ended = true;
          cleanup();
          source.destroy();
          try {
            controller.error(e);
          } catch {}
        }
      }
    },
    cancel() {
      ended = true;
      cleanup();
      source.destroy();
    },
  });
}

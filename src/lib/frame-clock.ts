export function createFrameClock() {
  let frame = 0;
  const listeners = new Set<() => void>();
  return {
    get: () => frame,
    set: (next: number) => {
      if (next === frame) return;
      frame = next;
      listeners.forEach((notify) => notify());
    },
    subscribe: (notify: () => void) => {
      listeners.add(notify);
      return () => {
        listeners.delete(notify);
      };
    },
  };
}

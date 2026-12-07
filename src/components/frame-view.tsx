"use client";
import { ReactNode, useSyncExternalStore } from "react";
import { createFrameClock } from "@/lib/frame-clock";

export default function FrameView({
  clock,
  children,
}: {
  clock: ReturnType<typeof createFrameClock>;
  children: (frame: number) => ReactNode;
}) {
  const frame = useSyncExternalStore(clock.subscribe, clock.get, () => 0);
  return children(frame);
}

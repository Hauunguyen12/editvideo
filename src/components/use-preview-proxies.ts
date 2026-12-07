"use client";
import { useEffect, useState } from "react";
import { ProjectState } from "@/types/timeline";

export function usePreviewProxies(project: ProjectState) {
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState({
    key: "",
    urls: {} as Record<string, string>,
    status: "",
    failed: false,
  });
  const sources = JSON.stringify(
    [
      ...new Set(
        project.assets
          .filter(
            (a) =>
              a.type === "video" &&
              project.clips.some((c) => c.assetId === a.id),
          )
          .map((a) => a.localPath),
      ),
    ].sort(),
  );
  const key = project.id + sources + attempt;
  useEffect(() => {
    const controller = new AbortController();
    const paths: string[] = JSON.parse(sources);
    void (async () => {
      const urls: Record<string, string> = {};
      let hadFailure = false;
      for (let i = 0; i < paths.length; i++) {
        if (controller.signal.aborted) return;
        setResult({
          key,
          urls: { ...urls },
          status: `Đang chuẩn bị xem trước ${i + 1}/${paths.length}…`,
          failed: false,
        });
        try {
          const response = await fetch("/api/media/proxy", {
            signal: controller.signal,
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: paths[i] }),
          });
          const data = await response.json();
          if (!response.ok || !data.url) throw new Error(data.error);
          urls[paths[i]] = data.url;
          if (!controller.signal.aborted) {
            setResult({
              key,
              urls: { ...urls },
              status: `Đang chuẩn bị xem trước ${i + 1}/${paths.length}…`,
              failed: false,
            });
          }
        } catch {
          hadFailure = true;
        }
      }
      if (!controller.signal.aborted)
        setResult({
          key,
          urls,
          status: paths.length
            ? hadFailure
              ? "Xem trước sẵn sàng · Dùng nguồn trực tiếp cho một số tệp"
              : "Xem trước tự động · Chất lượng cao"
            : "",
          failed: hadFailure && Object.keys(urls).length === 0,
        });
    })();
    return () => controller.abort();
  }, [key, sources]);
  const ready =
    sources === "[]" ||
    (result.key === key &&
      (Object.keys(result.urls).length === JSON.parse(sources).length ||
        result.status.startsWith("Xem trước sẵn sàng")));
  return {
    urls: result.key === key ? result.urls : {},
    ready,
    status: result.key === key ? result.status : "Đang chuẩn bị xem trước…",
    failed: result.key === key && result.failed,
    retry: () => setAttempt((n) => n + 1),
  };
}

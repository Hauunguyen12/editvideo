"use client";
import { useEffect, useState } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X } from "lucide-react";
import type { MediaAsset } from "@/types/timeline";

export default function AssetPreview({
  asset,
  onClose,
}: {
  asset: MediaAsset;
  onClose: () => void;
}) {
  const original = `/api/media/stream?path=${encodeURIComponent(asset.localPath)}`;
  const [source, setSource] = useState(asset.type === "video" ? "" : original);
  const [status, setStatus] = useState(asset.type === "video" ? "Đang chuẩn bị xem trước…" : "");
  const convert = asset.type === "video";
  useEffect(() => {
    if (!convert) return;
    const controller = new AbortController();
    setStatus("Đang chuẩn bị video tương thích trình duyệt…");
    void fetch("/api/media/proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ path: asset.localPath }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const data = await response.json();
        if (!response.ok) throw new Error(data.error);
        if (!controller.signal.aborted) {
          setSource(data.url);
          setStatus("");
        }
      })
      .catch(() => {
        if (!controller.signal.aborted)
          setStatus("Không mở được video. Hãy kiểm tra tệp gốc hoặc thử lại.");
      });
    return () => controller.abort();
  }, [convert, asset.localPath]);
  function failed() {
    setStatus("Không phát được tư liệu này. Hãy kiểm tra tệp gốc.");
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="modal-backdrop" />
        <Dialog.Content className="modal asset-preview-modal">
          <div className="section-heading">
            <Dialog.Title>Xem tư liệu</Dialog.Title>
            <Dialog.Close asChild>
              <button aria-label="Đóng xem tư liệu">
                <X size={18} />
              </button>
            </Dialog.Close>
          </div>
          <Dialog.Description>
            {asset.name}
            {asset.width
              ? ` · ${asset.width} × ${asset.height} · ${asset.type === "image" ? "Ảnh" : `${asset.fps?.toFixed(0)} fps`}`
              : ` · Âm thanh · ${asset.audioChannels} kênh`}
          </Dialog.Description>
          {asset.type === "image" ? (
            <img src={source} alt={asset.name} />
          ) : asset.type === "audio" ? (
            <audio src={source} controls autoPlay onError={failed} />
          ) : source ? (
            <video
              key={source}
              src={source}
              controls
              autoPlay
              playsInline
              preload="metadata"
              onError={failed}
            />
          ) : null}
          {status && <p role="status">{status}</p>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

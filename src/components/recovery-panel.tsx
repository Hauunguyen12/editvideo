"use client";
import { useRouter } from "next/navigation";
import { useState, useEffect } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { History, X } from "lucide-react";
import FloatingControls from "./floating-controls";
import { useTimelineStore as useStore } from "@/lib/store";
async function api(url: string, body?: unknown) {
  const r = await fetch(
    url,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  );
  const data = await r.json();
  if (!r.ok) throw Error(data.error ?? "Không thực hiện được.");
  return data;
}
export default function RecoveryPanel({ save }: { save: () => Promise<void> }) {
  const router = useRouter();
  const [backupPath, setBackupPath] = useState(""),
    [importPath, setImportPath] = useState("");
  const p = useStore((s) => s.project),
    [open, setOpen] = useState(false),
    [versions, setVersions] = useState<
      { id: string; createdAt: string; reason: string }[]
    >([]),
    [media, setMedia] = useState<
      { id: string; name: string; path: string; available: boolean }[]
    >([]),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [confirm, setConfirm] = useState<string | null>(null),
    [asset, setAsset] = useState(""),
    [path, setPath] = useState("");
  async function refresh() {
    const [v, m] = await Promise.all([
      api("/api/projects/history?id=" + p.id),
      api("/api/media/relink?id=" + p.id),
    ]);
    setVersions(v);
    setMedia(m);
  }
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await save();
      await action();
      await refresh();
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (open) void run(async () => {});
  }, [open, p.id]);
  return (
    <>
      <button
        aria-label="Lịch sử và nguồn"
        title="Lịch sử khôi phục và nối lại source"
        onClick={() => setOpen(true)}
      >
        <History size={16} />
      </button>
      <Dialog.Root
        open={open}
        onOpenChange={(v) => {
          if (!busy) {
            setOpen(v);
            setConfirm(null);
          }
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="modal-backdrop" />
          <Dialog.Content className="modal recovery-panel">
            <div className="section-heading">
              <FloatingControls />
              <Dialog.Title>Lịch sử và nguồn</Dialog.Title>
              <button
                aria-label="Đóng lịch sử"
                disabled={busy}
                onClick={() => setOpen(false)}
              >
                <X size={16} />
              </button>
            </div>
            <Dialog.Description>
              Mỗi workspace giữ tối đa 50 mốc. Mốc tự động lưu trạng thái trước
              thay đổi, cách nhau ít nhất 30 giây; mốc thủ công được lưu ngay.
            </Dialog.Description>
            <div className="recovery-body">
              <h3>Sao lưu độc lập</h3>
              <p>
                Sao lưu workspace này và các dự án con, kèm toàn bộ file nguồn.
                Chép cả thư mục sang ổ khác để giữ bản độc lập.
              </p>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = await api("/api/projects/backup", {
                      action: "create",
                      projectId: p.id,
                    });
                    setBackupPath(result.path);
                  })
                }
              >
                Tạo thư mục sao lưu kèm tư liệu
              </button>
              {backupPath && (
                <div className="restore-review">
                  <label>
                    Thư mục đã tạo
                    <input
                      readOnly
                      value={backupPath}
                      onFocus={(e) => e.target.select()}
                    />
                  </label>
                  <button
                    onClick={() => navigator.clipboard.writeText(backupPath)}
                  >
                    Sao chép đường dẫn
                  </button>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        await api("/api/projects/backup", {
                          action: "reveal",
                          path: backupPath,
                        });
                      })
                    }
                  >
                    Mở thư mục
                  </button>
                </div>
              )}
              <label>
                Nhập lại bản sao lưu
                <input
                  aria-label="Thư mục sao lưu"
                  placeholder="Đường dẫn thư mục chứa project.json và media"
                  value={importPath}
                  onChange={(e) => setImportPath(e.target.value)}
                />
              </label>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    const result = await api("/api/projects/backup", {
                      action: "pick",
                    });
                    if (result.path) setImportPath(result.path);
                  })
                }
              >
                Chọn bản sao lưu trên máy
              </button>
              <button
                disabled={busy || !importPath.trim()}
                onClick={() =>
                  run(async () => {
                    const result = await api("/api/projects/backup", {
                      action: "import",
                      path: importPath,
                    });
                    router.push("/editor/" + result.projectId);
                    setOpen(false);
                  })
                }
              >
                Nhập thành dự án mới
              </button>
              <p>
                App kiểm tra SHA-256 từng file trước khi nhập; giữ nguyên dự án
                đang có.
              </p>
              <h3>Phiên bản đã lưu</h3>
              <button
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api("/api/projects/history", { projectId: p.id });
                  })
                }
              >
                Tạo mốc lưu ngay
              </button>
              <div className="version-list">
                {versions.map((v) => (
                  <div key={v.id}>
                    <span>
                      {new Date(v.createdAt).toLocaleString("vi-VN")}
                      <small>{v.reason}</small>
                    </span>
                    <button disabled={busy} onClick={() => setConfirm(v.id)}>
                      Khôi phục
                    </button>
                  </div>
                ))}
                {!versions.length && (
                  <p>
                    Chưa có mốc lưu. Tạo mốc trước khi thử một hướng dựng mới.
                  </p>
                )}
              </div>
              {confirm && (
                <div className="restore-review">
                  <p>
                    Khôi phục mốc đã chọn vào workspace hiện tại? App sẽ lưu một
                    mốc “Trước khôi phục” để bạn có thể quay lại.
                  </p>
                  <button disabled={busy} onClick={() => setConfirm(null)}>
                    Hủy
                  </button>
                  <button
                    className="primary"
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const data = await api("/api/projects/history", {
                          projectId: p.id,
                          versionId: confirm,
                        });
                        useStore.getState().setProject(data.project);
                        setConfirm(null);
                      })
                    }
                  >
                    Xác nhận khôi phục
                  </button>
                </div>
              )}
              <h3>Kiểm tra và nối lại source</h3>
              {media.map((a) => (
                <div className="media-health" key={a.id}>
                  <span>
                    {a.available ? "●" : "⚠"} {a.name}
                    <small>
                      {a.available ? "File sẵn sàng" : "Không tìm thấy file"}
                    </small>
                  </span>
                  <button
                    disabled={busy}
                    onClick={() => {
                      setAsset(a.id);
                      setPath("");
                    }}
                  >
                    Nối lại
                  </button>
                </div>
              ))}
              {asset && (
                <div className="relink-form">
                  <label>
                    File thay thế cho {media.find((a) => a.id === asset)?.name}
                    <input
                      aria-label="Đường dẫn file thay thế"
                      value={path}
                      onChange={(e) => setPath(e.target.value)}
                      placeholder="Đường dẫn đầy đủ đến file gốc"
                    />
                  </label>
                  <button
                    disabled={busy}
                    onClick={() =>
                      run(async () => {
                        const data = await api("/api/media/pick", {});
                        if (data.paths[0]) setPath(data.paths[0]);
                      })
                    }
                  >
                    Chọn file trên máy
                  </button>
                  <button
                    className="primary"
                    disabled={busy || !path.trim()}
                    onClick={() =>
                      run(async () => {
                        const data = await api("/api/media/relink", {
                          projectId: p.id,
                          assetId: asset,
                          path: path.trim().replace(/^\"|\"$/g, ""),
                        });
                        useStore.getState().setProject(data.project);
                        setAsset("");
                        setPath("");
                      })
                    }
                  >
                    Nối lại source
                  </button>
                  <p>
                    Giữ ID, tag và các điểm cắt. Chỉ workspace này thay đổi;
                    file gốc không bị xóa.
                  </p>
                </div>
              )}
              {busy && <p role="status">Đang xử lý…</p>}
              {error && (
                <p role="alert" className="recovery-error">
                  {error}
                </p>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}

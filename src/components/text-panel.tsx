"use client";
import FloatingControls from "./floating-controls";
import { Plus, Trash2, X, Type } from "lucide-react";
import { useTimelineStore as useStore } from "@/lib/store";
import { TextOverlay, projectDuration } from "@/types/timeline";
export default function TextPanel({
  selected,
  onSelect,
  onClose,
  time,
}: {
  selected: string | null;
  onSelect: (id: string | null) => void;
  onClose: () => void;
  time: number;
}) {
  const s = useStore.getState(),
    texts = useStore((state) => state.project.texts) ?? [],
    active = texts.find((t) => t.id === selected);
  const update = (patch: Partial<TextOverlay>) => {
    if (active) s.updateText(active.id, patch);
  };
  return (
    <aside className="inspector text-panel" aria-label="Thuộc tính chữ">
      <div className="section-heading">
        <FloatingControls />
        <span>
          <Type size={15} />
          Chữ trên video
        </span>
        <button aria-label="Đóng bảng chữ" onClick={onClose}>
          <X size={16} />
        </button>
      </div>
      <div className="text-layer-list">
        <small className="layer-order-hint">
          Kéo để xếp lớp · trên cùng hiển thị phía trước
        </small>
        {[...texts].reverse().map((t, i) => (
          <button
            key={t.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData("application/x-vibe-text-layer", t.id);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragOver={(e) => {
              if (
                e.dataTransfer.types.includes("application/x-vibe-text-layer")
              )
                e.preventDefault();
            }}
            onDrop={(e) => {
              const id = e.dataTransfer.getData(
                "application/x-vibe-text-layer",
              );
              if (id) {
                e.preventDefault();
                e.stopPropagation();
                s.reorderText(id, t.id);
              }
            }}
            title="Kéo để đổi thứ tự lớp · lớp trên cùng được hiển thị phía trước"
            className={selected === t.id ? "active" : ""}
            onClick={() => onSelect(t.id)}
          >
            <span>
              {i + 1}. {t.text || "Chữ trống"}
            </span>
            <small>
              {t.start.toFixed(1)}–{t.end.toFixed(1)}s
            </small>
          </button>
        ))}
        <button
          className="add-text"
          onClick={() => {
            const id = s.addText(
              Math.min(
                time,
                projectDuration(useStore.getState().project) - 0.1,
              ),
            );
            onSelect(id);
          }}
        >
          <Plus size={14} />
          Thêm chữ
        </button>
      </div>
      {active ? (
        <div className="text-controls">
          <label>
            Nội dung
            <textarea
              aria-label="Nội dung chữ"
              value={active.text}
              maxLength={2000}
              onChange={(e) => update({ text: e.target.value })}
              rows={3}
            />
          </label>
          <div className="field-grid">
            <label>
              Bắt đầu (s)
              <input
                aria-label="Chữ bắt đầu"
                type="number"
                min="0"
                step="0.05"
                value={Number(active.start.toFixed(3))}
                onChange={(e) =>
                  update({
                    start: Math.max(
                      0,
                      Math.min(active.end - 0.05, Number(e.target.value)),
                    ),
                  })
                }
              />
            </label>
            <label>
              Kết thúc (s)
              <input
                aria-label="Chữ kết thúc"
                type="number"
                min={active.start + 0.05}
                step="0.05"
                value={Number(active.end.toFixed(3))}
                onChange={(e) =>
                  update({
                    end: Math.max(active.start + 0.05, Number(e.target.value)),
                  })
                }
              />
            </label>
          </div>
          <div className="field-grid">
            <label>
              Cỡ chữ
              <input
                aria-label="Cỡ chữ"
                type="number"
                min="12"
                max="200"
                value={active.fontSize}
                onChange={(e) =>
                  update({
                    fontSize: Math.max(
                      12,
                      Math.min(200, Number(e.target.value)),
                    ),
                  })
                }
              />
            </label>
            <label>
              Màu chữ
              <input
                aria-label="Màu chữ"
                type="color"
                value={active.color}
                onChange={(e) => update({ color: e.target.value })}
              />
            </label>
          </div>
          <label>
            Phông chữ
            <select
              aria-label="Phông chữ"
              value={active.font}
              onChange={(e) =>
                update({ font: e.target.value as TextOverlay["font"] })
              }
            >
              <option value="sans">Không chân</option>
              <option value="serif">Có chân</option>
              <option value="mono">Đơn cách</option>
            </select>
          </label>
          <div className="text-toggles">
            <label>
              <input
                type="checkbox"
                checked={active.bold}
                onChange={(e) => update({ bold: e.target.checked })}
              />
              In đậm
            </label>
            <label>
              <input
                type="checkbox"
                checked={active.background}
                onChange={(e) => update({ background: e.target.checked })}
              />
              Nền chữ
            </label>
          </div>
          <div className="text-presets">
            <button
              disabled={texts.at(-1)?.id === active.id}
              onClick={() => {
                const i = texts.findIndex((t) => t.id === active.id);
                if (texts[i + 1]) s.reorderText(active.id, texts[i + 1].id);
              }}
            >
              Đưa lên trước
            </button>
            <button
              disabled={texts[0]?.id === active.id}
              onClick={() => {
                const i = texts.findIndex((t) => t.id === active.id);
                if (texts[i - 1]) s.reorderText(active.id, texts[i - 1].id);
              }}
            >
              Đưa ra sau
            </button>
          </div>
          <div className="text-presets" aria-label="Màu nền chữ">
            <button
              aria-pressed={!active.background}
              onClick={() => update({ background: false })}
            >
              Không nền
            </button>
            <button
              aria-pressed={
                active.background && active.backgroundColor !== "#ffffff"
              }
              onClick={() =>
                update({
                  background: true,
                  backgroundColor: "#000000",
                  color: "#ffffff",
                })
              }
            >
              Nền đen
            </button>
            <button
              aria-pressed={
                active.background && active.backgroundColor === "#ffffff"
              }
              onClick={() =>
                update({
                  background: true,
                  backgroundColor: "#ffffff",
                  color: "#000000",
                })
              }
            >
              Nền trắng
            </button>
          </div>
          <label>
            Vị trí ngang{" "}
            <input
              aria-label="Vị trí chữ ngang"
              type="range"
              min="0"
              max="100"
              value={active.x}
              onChange={(e) => update({ x: Number(e.target.value) })}
            />
          </label>
          <label>
            Vị trí dọc{" "}
            <input
              aria-label="Vị trí chữ dọc"
              type="range"
              min="0"
              max="100"
              value={active.y}
              onChange={(e) => update({ y: Number(e.target.value) })}
            />
          </label>
          <div className="text-presets">
            {[
              ["Trên", 18],
              ["Giữa", 50],
              ["Dưới", 75],
            ].map(([label, y]) => (
              <button
                key={label}
                onClick={() => update({ x: 50, y: Number(y) })}
              >
                {label}
              </button>
            ))}
          </div>
          <p>
            Kéo trực tiếp khung chữ trên video để đặt vị trí. Khung điện thoại
            và tham chiếu không được xuất vào video.
          </p>
          <button
            className="delete-clip"
            onClick={() => {
              s.deleteText(active.id);
              onSelect(null);
            }}
          >
            <Trash2 size={13} />
            Xóa lớp chữ
          </button>
        </div>
      ) : (
        <p className="text-empty">
          Thêm một lớp chữ hoặc chọn lớp đang có để chỉnh sửa.
        </p>
      )}
    </aside>
  );
}

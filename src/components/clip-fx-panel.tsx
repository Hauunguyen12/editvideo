"use client";
import { useRef, useState } from "react";
import { Pipette, Sparkles, Eraser, RotateCcw, Layers } from "lucide-react";
import type {
  ClipChromaKey,
  ClipColorAdjust,
  ProjectState,
  TimelineClip,
  TrackId,
} from "@/types/timeline";
import { isVisual } from "@/types/timeline";
import {
  CHROMA_PRESETS,
  COLOR_PRESETS,
  hasChromaKey,
  hasColorAdjust,
  isNeutralKeyColor,
} from "@/lib/color-filters";
import { commitTrimGesture, useTimelineStore as useStore } from "@/lib/store";

export default function ClipFxPanel({
  clip,
  visualClipCount,
  pickingKeyColor,
  onTogglePickColor,
  onApplyAllVisuals,
  onMoveToV2,
}: {
  clip: TimelineClip;
  visualClipCount: number;
  pickingKeyColor: boolean;
  onTogglePickColor: () => void;
  onApplyAllVisuals: (kind: "color" | "chromaKey") => void;
  onMoveToV2: () => void;
}) {
  const s = useStore.getState();
  const [fineColorOpen, setFineColorOpen] = useState(false);
  const gestureBefore = useRef<ProjectState | null>(null);

  const beginSlider = () => {
    if (gestureBefore.current) return;
    gestureBefore.current = useStore.getState().project;
    useStore.temporal.getState().pause();
  };
  const endSlider = () => {
    if (!gestureBefore.current) return;
    const before = gestureBefore.current;
    gestureBefore.current = null;
    commitTrimGesture(before);
  };

  const color: ClipColorAdjust = clip.color ?? {};
  const setColorField = (patch: Partial<ClipColorAdjust>) => {
    const merged: ClipColorAdjust = { ...color, ...patch };
    const clean = hasColorAdjust(merged) ? merged : undefined;
    s.updateClip(clip.id, { color: clean });
  };

  const key: ClipChromaKey = clip.chromaKey ?? {
    enabled: false,
    color: "#00b140",
    similarity: 0.22,
    blend: 0.08,
    despill: 0.6,
  };
  const setKey = (patch: Partial<ClipChromaKey>) => {
    s.updateClip(clip.id, { chromaKey: { ...key, ...patch } });
  };

  const activeColorPreset =
    COLOR_PRESETS.find((preset) => {
      if (!preset.color) return !hasColorAdjust(clip.color);
      return (
        (color.temperature ?? 0) === (preset.color.temperature ?? 0) &&
        (color.tint ?? 0) === (preset.color.tint ?? 0) &&
        (color.brightness ?? 0) === (preset.color.brightness ?? 0) &&
        (color.contrast ?? 0) === (preset.color.contrast ?? 0) &&
        (color.saturation ?? 0) === (preset.color.saturation ?? 0)
      );
    })?.id ?? "";

  const neutral = isNeutralKeyColor(key.color);

  const fineSliders: ReadonlyArray<{
    field: keyof ClipColorAdjust;
    label: string;
    min: number;
    max: number;
  }> = [
    { field: "tint", label: "Ám xanh lá ↔ Hồng", min: -100, max: 100 },
    { field: "brightness", label: "Độ sáng", min: -50, max: 50 },
    { field: "contrast", label: "Tương phản", min: -50, max: 50 },
    { field: "saturation", label: "Độ rực màu", min: -100, max: 100 },
  ];

  return (
    <>
      <div className="inspector-section clip-fx-section">
        <h4>
          <span className="fx-heading-label">
            <Sparkles size={13} /> Khử ám vàng & Màu
          </span>
          {hasColorAdjust(clip.color) && (
            <button
              type="button"
              className="fx-reset-btn"
              title="Đưa màu về gốc"
              onClick={() => s.updateClip(clip.id, { color: undefined })}
            >
              <RotateCcw size={12} /> Gốc
            </button>
          )}
        </h4>
        <div className="fx-preset-grid" role="group" aria-label="Mẫu khử ám vàng nhanh">
          {COLOR_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              aria-pressed={activeColorPreset === preset.id}
              className={
                "fx-chip" + (activeColorPreset === preset.id ? " active" : "")
              }
              onClick={() =>
                s.updateClip(clip.id, {
                  color: preset.color ? { ...preset.color } : undefined,
                })
              }
            >
              {preset.label}
            </button>
          ))}
        </div>

        <label className="slider-label">
          Khử ám vàng / Nhiệt độ
          <b>
            {(color.temperature ?? 0) < 0
              ? `Mát ${Math.abs(color.temperature ?? 0)}`
              : (color.temperature ?? 0) > 0
                ? `Ấm +${color.temperature}`
                : "0"}
          </b>
        </label>
        <input
          aria-label="Khử ám vàng và nhiệt độ màu"
          className="temp-slider"
          type="range"
          min={-100}
          max={100}
          step={1}
          value={color.temperature ?? 0}
          onPointerDown={beginSlider}
          onPointerUp={endSlider}
          onPointerCancel={endSlider}
          onBlur={endSlider}
          onDoubleClick={() => setColorField({ temperature: 0 })}
          onChange={(e) =>
            setColorField({ temperature: Number(e.target.value) })
          }
        />

        <button
          type="button"
          className="fx-subtoggle"
          aria-expanded={fineColorOpen}
          onClick={() => setFineColorOpen((v) => !v)}
        >
          <span>Tinh chỉnh ánh sáng & sắc độ</span>
          <span>{fineColorOpen ? "Thu gọn ▴" : "Mở rộng ▾"}</span>
        </button>

        {fineColorOpen && (
          <div className="fx-fine-list">
            {fineSliders.map(({ field, label, min, max }) => {
              const val = color[field] ?? 0;
              return (
                <div key={field}>
                  <label className="slider-label">
                    {label}
                    <b>{val > 0 ? `+${val}` : val}</b>
                  </label>
                  <input
                    aria-label={label}
                    type="range"
                    min={min}
                    max={max}
                    step={1}
                    value={val}
                    onPointerDown={beginSlider}
                    onPointerUp={endSlider}
                    onPointerCancel={endSlider}
                    onBlur={endSlider}
                    onDoubleClick={() => setColorField({ [field]: 0 })}
                    onChange={(e) =>
                      setColorField({ [field]: Number(e.target.value) })
                    }
                  />
                </div>
              );
            })}
          </div>
        )}

        {visualClipCount > 1 && (
          <button
            type="button"
            className="fx-apply-all"
            title="Áp dụng thông số màu hiện tại lên tất cả đoạn hình"
            onClick={() => onApplyAllVisuals("color")}
          >
            Áp dụng màu cho {visualClipCount} đoạn hình
          </button>
        )}
      </div>

      <div className="inspector-section clip-fx-section">
        <h4>
          <span className="fx-heading-label">
            <Eraser size={13} /> Tách nền (Chroma Key)
          </span>
          <button
            type="button"
            className={"fx-enable-pill" + (key.enabled ? " active" : "")}
            aria-pressed={key.enabled}
            onClick={() => setKey({ enabled: !key.enabled })}
          >
            {key.enabled ? "Đang bật" : "Bật nhanh"}
          </button>
        </h4>

        <div className="chroma-preset-row">
          {CHROMA_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              title={`Tách ${preset.label}`}
              className={
                "chroma-swatch-btn" +
                (key.enabled &&
                key.color.toLowerCase() === preset.key.color.toLowerCase()
                  ? " active"
                  : "")
              }
              onClick={() => s.updateClip(clip.id, { chromaKey: { ...preset.key } })}
            >
              <i style={{ background: preset.key.color }} />
              <span>{preset.label}</span>
            </button>
          ))}
        </div>

        <div className="chroma-picker-row">
          <label className="chroma-color-input" title="Chọn màu nền cần tách">
            <span>Màu tách</span>
            <input
              aria-label="Màu nền cần tách"
              type="color"
              value={key.color}
              onChange={(e) => setKey({ enabled: true, color: e.target.value })}
            />
          </label>
          <button
            type="button"
            aria-pressed={pickingKeyColor}
            className={"fx-pick-btn" + (pickingKeyColor ? " active" : "")}
            title="Bấm rồi chọn trực tiếp màu nền trên khung Preview"
            onClick={onTogglePickColor}
          >
            <Pipette size={13} />
            {pickingKeyColor ? "Đang hút màu…" : "Hút trên video"}
          </button>
        </div>

        {key.enabled && (
          <>
            {clip.trackId === ("V1" as TrackId) && (
              <button
                type="button"
                className="fx-v2-tip"
                onClick={onMoveToV2}
                title="Đặt clip này ở V2 để nhìn thấy video/ảnh nền ở V1 bên dưới"
              >
                <Layers size={13} /> Đưa lên V2 để lộ nền V1
              </button>
            )}
            <label className="slider-label">
              Độ nhạy tách nền <b>{Math.round(key.similarity * 100)}%</b>
            </label>
            <input
              aria-label="Độ nhạy tách nền"
              type="range"
              min={1}
              max={65}
              step={1}
              value={Math.round(key.similarity * 100)}
              onPointerDown={beginSlider}
              onPointerUp={endSlider}
              onPointerCancel={endSlider}
              onBlur={endSlider}
              onChange={(e) =>
                setKey({ similarity: Number(e.target.value) / 100 })
              }
            />
            <label className="slider-label">
              Làm mịn viền <b>{Math.round(key.blend * 100)}%</b>
            </label>
            <input
              aria-label="Làm mịn viền tách nền"
              type="range"
              min={0}
              max={45}
              step={1}
              value={Math.round(key.blend * 100)}
              onPointerDown={beginSlider}
              onPointerUp={endSlider}
              onPointerCancel={endSlider}
              onBlur={endSlider}
              onChange={(e) => setKey({ blend: Number(e.target.value) / 100 })}
            />
            {!neutral && (
              <>
                <label className="slider-label">
                  Khử viền ám nền <b>{Math.round((key.despill ?? 0) * 100)}%</b>
                </label>
                <input
                  aria-label="Khử viền ám nền"
                  type="range"
                  min={0}
                  max={100}
                  step={5}
                  value={Math.round((key.despill ?? 0) * 100)}
                  onPointerDown={beginSlider}
                  onPointerUp={endSlider}
                  onPointerCancel={endSlider}
                  onBlur={endSlider}
                  onChange={(e) =>
                    setKey({ despill: Number(e.target.value) / 100 })
                  }
                />
              </>
            )}
            {visualClipCount > 1 && (
              <button
                type="button"
                className="fx-apply-all"
                title="Áp dụng tách nền hiện tại lên tất cả đoạn hình"
                onClick={() => onApplyAllVisuals("chromaKey")}
              >
                Áp dụng tách nền cho {visualClipCount} đoạn hình
              </button>
            )}
          </>
        )}
      </div>
    </>
  );
}

export function applyFxToAllVisuals(
  project: ProjectState,
  sourceClip: TimelineClip,
  kind: "color" | "chromaKey",
) {
  return project.clips.map((c) => {
    if (!isVisual(c.trackId)) return c;
    if (kind === "color") {
      return {
        ...c,
        color: sourceClip.color ? { ...sourceClip.color } : undefined,
      };
    }
    return {
      ...c,
      chromaKey: sourceClip.chromaKey ? { ...sourceClip.chromaKey } : undefined,
    };
  });
}

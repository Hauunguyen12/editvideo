"use client";
import {
  Heart,
  MessageCircle,
  Send,
  MoreHorizontal,
  ThumbsUp,
  Camera,
  ChevronLeft,
  Music2,
  Plus,
} from "lucide-react";
export type MockupMode = "none" | "phone" | "instagram" | "facebook";
export type GuideMode = "none" | "safe" | "thirds" | "center";
export function PreviewChrome({
  mode,
  guides,
}: {
  mode: MockupMode;
  guides: GuideMode;
}) {
  return (
    <div className="preview-chrome" aria-hidden="true">
      {guides === "safe" && (
        <div className="preview-safe">
          <span>VÙNG THAM KHẢO</span>
        </div>
      )}
      {guides === "thirds" && (
        <div className="preview-thirds">
          <i />
          <i />
          <b />
          <b />
        </div>
      )}
      {guides === "center" && (
        <div className="preview-center-guide">
          <i />
          <b />
        </div>
      )}
      {(mode === "instagram" || mode === "facebook") && (
        <>
          <div className="social-top">
            <span>
              {mode === "facebook" ? (
                <b className="facebook-mark">f</b>
              ) : (
                <ChevronLeft />
              )}{" "}
              Reels
            </span>
            <Camera />
          </div>
          <div className="social-actions">
            {mode === "facebook" ? (
              <>
                <span className="social-like">
                  <ThumbsUp />
                </span>
                <small>86K</small>
              </>
            ) : (
              <>
                <Heart />
                <small>142K</small>
              </>
            )}
            <MessageCircle />
            <small>1.8K</small>
            <Send />
            <small>32K</small>
            <MoreHorizontal />
          </div>
          <div className="social-caption">
            <div>
              <span className="social-avatar" />
              Tài khoản mẫu <b>Theo dõi</b>
            </div>
            <p>Vị trí chú thích để kiểm tra bố cục video…</p>
            <span>
              <Music2 /> Âm thanh gốc
            </span>
          </div>
        </>
      )}
    </div>
  );
}
export function PreviewOptions({
  mode,
  guides,
  quality,
  onMode,
  onGuides,
  onQuality,
  phoneAvailable = true,
}: {
  mode: MockupMode;
  guides: GuideMode;
  quality: "smooth" | "precise" | "economy";
  onMode: (v: MockupMode) => void;
  onGuides: (v: GuideMode) => void;
  onQuality: (v: "smooth" | "precise" | "economy") => void;
  phoneAvailable?: boolean;
}) {
  return (
    <div className="preview-options">
      <select
        aria-label="Mockup xem trước"
        value={phoneAvailable ? mode : "none"}
        title={
          phoneAvailable
            ? "Khung chỉ dùng để xem, không được xuất"
            : "Khung điện thoại dùng với tỷ lệ 9:16"
        }
        onChange={(e) => onMode(e.target.value as MockupMode)}
      >
        <option value="none">Không khung</option>
        <option value="phone" disabled={!phoneAvailable}>
          Điện thoại
        </option>
        <option value="instagram" disabled={!phoneAvailable}>
          Instagram
        </option>
        <option value="facebook" disabled={!phoneAvailable}>
          Facebook
        </option>
      </select>
      <select
        aria-label="Khung tham chiếu"
        value={guides}
        onChange={(e) => onGuides(e.target.value as GuideMode)}
      >
        <option value="none">Ẩn tham chiếu</option>
        <option value="safe">Vùng an toàn</option>
        <option value="thirds">Lưới 3×3</option>
        <option value="center">Tâm khung</option>
      </select>
      <select
        aria-label="Chế độ xem trước"
        value={quality}
        onChange={(e) =>
          onQuality(e.target.value as "smooth" | "precise" | "economy")
        }
        title="Mượt: gộp các lần seek để giảm giật. Chính xác: ưu tiên từng frame. Tiết kiệm: giảm tải máy."
      >
        <option value="smooth">Mượt</option>
        <option value="precise">Chính xác</option>
        <option value="economy">Tiết kiệm</option>
      </select>
    </div>
  );
}

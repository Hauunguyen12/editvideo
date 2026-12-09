# HookForge (`editvideo`) — Tài Liệu Tổng Quan Toàn Diện

> **Phiên bản:** `1.0.0` (trước đây là *Vibe Studio*)  
> **Loại ứng dụng:** Trình dựng video Direct-Response (DR) chạy local trên máy tính dành cho **Affiliate, Creator & Team chạy Ads (Faceless-first)** (Hook / Lead / Body / CTA creative assembly)  
> **Địa chỉ mặc định:** `http://127.0.0.1:3000` (chỉ lắng nghe loopback nội bộ)

---

## 1. Tổng Quan & Triết Lý Thiết Kế

**HookForge** là ứng dụng web dựng video cục bộ (*local-first*) chuyên biệt cho quy trình sản xuất video quảng cáo / direct-response theo cấu trúc **HOOK → LEAD → BODY → CTA**.

- **Không upload file gốc lên cloud:** Tư liệu (video, âm thanh, ảnh) giữ nguyên tại vị trí gốc trên ổ đĩa. Ứng dụng chỉ lưu metadata, lịch sử phiên bản trong SQLite và cache/thumbnail/proxy/file xuất trong thư mục `storage/`.
- **Hai engine phối hợp:**
  - **Xem trước (Preview):** Sử dụng **Remotion Player** (kết hợp SVG Color Matrix và WebGL shader cho Chroma Key).
  - **Xuất video (Export):** Sử dụng **FFmpeg** trực tiếp từ file gốc với filter graph đồng bộ thời lượng frame, chuyển cảnh, màu sắc, tách nền, auto-ducking và chữ tiếng Việt.
- **Bảo mật cục bộ:** Mọi API route đều đi qua `guard()` (`src/server/local.ts`), chỉ chấp nhận `host` thuộc `localhost`, `127.0.0.1`, `[::1]` và chặn mọi request cross-origin.

---

## 2. Stack Công Nghệ

| Thành phần | Công nghệ / Thư viện |
|---|---|
| **Framework & Runtime** | Next.js `15.5.x` (App Router, `runtime = "nodejs"`), React `19.3.x`, TypeScript `5.9.x`, Node.js 22+ |
| **Preview Engine** | `remotion` `4.0.x`, `@remotion/player` `4.0.x`, WebGL Shader (Chroma Key & Despill) |
| **Media & Render Engine** | `ffmpeg` & `ffprobe` (chạy qua `node:child_process`) |
| **State Management** | `zustand` `5.x` + `zundo` `2.3.x` (`temporal` Undo/Redo) |
| **Database** | SQLite (`better-sqlite3` chế độ WAL) + `drizzle-orm` |
| **UI & Tương tác** | `@radix-ui/react-dialog`, `@dnd-kit/core`, `@dnd-kit/sortable`, `lucide-react`, `react-hotkeys-hook`, Tailwind CSS `4.x` |
| **Fonts** | `@fontsource/plus-jakarta-sans`, `@fontsource/jetbrains-mono`, `@fontsource/newsreader` |
| **Testing** | `tsx --test` (`node:test`) + các script smoke test & benchmark |

---

## 3. Cấu Trúc Thư Mục Chính

```text
editvideo/
├── Launch Studio.bat              # Khởi chạy nhanh app trên Windows (không hiện cửa sổ console)
├── package.json                   # Scripts & dependencies
├── next.config.ts                 # Cấu hình Next.js & build fingerprint
├── scripts/
│   ├── launch-studio.cjs / .vbs   # Launcher: tự build nếu source đổi, mở Chrome/Edge chế độ --app
│   ├── build.cjs / build-state.cjs# Đóng gói & lưu fingerprint source vào .next/vibe-build.json
│   ├── benchmark.ts               # CLI đo hiệu năng render H.264 / 1080
│   └── sample-process.ps1         # Lấy mẫu RSS RAM của tiến trình FFmpeg trên Windows
├── src/
│   ├── types/
│   │   ├── timeline.ts            # Data model: ProjectState, TimelineClip, MediaAsset, TextOverlay, normalize()
│   │   └── performance.ts         # Kiểu dữ liệu BenchmarkReport, PreviewMetrics, GpuSample
│   ├── lib/
│   │   ├── store.ts               # Zustand + Zundo store quản lý toàn bộ thao tác chỉnh sửa & Undo/Redo
│   │   ├── editing.ts             # Phát hiện khoảng lặng (detectSilences), keepRanges
│   │   ├── color-filters.ts       # Preset màu, Chroma Key presets, SVG matrix & FFmpeg filter builder
│   │   ├── transitions.ts         # Định nghĩa chuyển cảnh, batch transition & slide expression
│   │   ├── text.ts                # Ngắt dòng văn bản & ánh xạ font
│   │   ├── frame-clock.ts         # Đồng hồ frame độc lập cho Playhead (tránh re-render Studio/Timeline)
│   │   ├── preview-transform.ts   # Hit-test, kéo/co giãn clip trực tiếp trên khung xem trước
│   │   ├── timeline-cleanup.ts    # Dọn đoạn vụn / kiểm tra khung hình đen
│   │   ├── timeline-navigation.ts # Nhảy giữa các điểm cắt (adjacentEdit)
│   │   ├── viewport.ts            # Virtualization tính vùng hiển thị timeline
│   │   ├── performance.ts         # Hàm thống kê median, average, max
│   │   └── vi.ts                  # Chuẩn hóa thông báo lỗi tiếng Việt
│   ├── server/
│   │   ├── db.ts                  # SQLite schema, CRUD project, cây cha-con, lịch sử 50 mốc, media registry
│   │   ├── validate.ts            # Kiểm tra toàn vẹn ProjectState trước khi lưu/render/benchmark
│   │   ├── local.ts               # Loopback & same-origin guard
│   │   ├── media.ts               # ffprobe metadata & tạo thumbnail 180×180 WebP
│   │   ├── media-jobs.ts          # Bộ lập lịch MediaScheduler (2 slot chung, max 1 render, preview lease)
│   │   ├── encoder.ts             # Dò encoder phần cứng (h264_nvenc / h264_videotoolbox)
│   │   ├── file-stream.ts         # ReadableStream có hỗ trợ Range & hủy đọc đĩa khi client ngắt kết nối
│   │   ├── proxy.ts / proxy-cache.ts # Tạo proxy H.264 nhẹ & quản lý cache LRU (mặc định 2048 MiB)
│   │   ├── waveform.ts            # Giải mã audio 8000 Hz s16le -> dữ liệu peak/RMS 50 Hz (step 0.02s)
│   │   ├── backup.ts              # Sao lưu di động (project.json + media + SHA-256) & khôi phục
│   │   ├── performance.ts         # Đọc CPU, RAM hệ thống, RSS server và GPU NVIDIA (nvidia-smi)
│   │   ├── benchmark.ts           # Chạy benchmark 1–5 lượt + mẫu stress 12 clip & xuất JSON/Markdown
│   │   └── ffmpeg/
│   │       ├── builder.ts         # FFmpeg filter_complex cho timeline 1 lớp V1 (nhanh)
│   │       ├── layered.ts         # FFmpeg filter_complex cho đa lớp (V1/V2/V3, ảnh, vị trí, chroma key, chế độ tự do)
│   │       ├── input.ts           # Input seeking cho đoạn cắt sâu (giữ 2 giây preroll)
│   │       └── text.ts            # Render lớp chữ bằng FFmpeg drawtext + file font cache
│   ├── app/
│   │   ├── page.tsx               # Trang chủ quản lý cây dự án
│   │   ├── editor/[id]/page.tsx   # Trang trình dựng video cho từng project
│   │   └── api/...                # Toàn bộ REST & SSE API routes (chi tiết ở mục 6)
│   └── components/
│       ├── home.tsx               # UI Trang chủ: thư mục cây dự án, tìm kiếm, nhân bản, di chuyển
│       ├── studio.tsx             # Shell trình dựng chính: Media Vault, Preview, Inspector, Export Modal
│       ├── composition.tsx        # Remotion Composition: Visual layers, Audio tracks, Text layers
│       ├── timeline.tsx           # Timeline ảo hóa, waveform 50Hz, trim, split, group, context menu
│       ├── clip-fx-panel.tsx      # Bảng chỉnh màu (Color Grading) & Tách nền (Chroma Key + Despill)
│       ├── text-panel.tsx         # Quản lý danh sách & thuộc tính lớp chữ (T1)
│       ├── preview-tools.tsx      # Khung tham khảo (Điện thoại 9:16, Instagram, Facebook) & lưới căn
│       ├── chroma-key-media.tsx   # WebGL Renderer thời gian thực cho Chroma Key + Color + Despill
│       ├── recovery-panel.tsx     # Bảng lịch sử 50 mốc, nối lại source (Relink) & Sao lưu/Nhập
│       ├── performance-panel.tsx  # Bảng theo dõi hiệu năng trực tiếp & chạy benchmark H.264
│       ├── asset-preview.tsx      # Xem nhanh tư liệu trong kho Media
│       ├── frame-view.tsx         # Hiển thị khung hình & chỉ báo thời gian
│       └── floating-controls.tsx  # Nút điều khiển cửa sổ nổi (kéo/thu gọn dialog)
├── docs/
│   ├── performance-check.md       # Ghi chú tối ưu hiệu năng & kết quả đo thực tế
│   └── ux-audit.md                # Trạng thái các tính năng UX đã triển khai & phạm vi hiện tại
└── tests/                         # Bộ unit test & smoke test
```

---

## 4. Kiến Trúc Dữ Liệu & Hệ Thống Track

### 4.1. Định dạng Project (`ProjectState`)
- **Tỷ lệ khung hình (`aspectRatio`):**
  - `"9:16"` → `1080 × 1920` (mặc định)
  - `"4:5"` → `1080 × 1350`
  - `"16:9"` → `1920 × 1080`
- **Tốc độ khung hình (`fps`):** `30` hoặc `60` FPS. Mọi clip được lượng tử hóa theo biên frame (`clipFrames`, `clipTimelineDuration`) để preview và FFmpeg khớp chính xác.
- **Nhãn phễu tư liệu (`FunnelTag`):** `"HOOK" | "LEAD" | "BODY" | "CTA" | "BROLL" | "VO" | "BGM"`.

### 4.2. Hệ thống Track & Lớp (Layers)
- **3 lớp hình ảnh:** `V1` (lớp nền chính), `V2`, `V3` (lớp phủ / B-roll / Picture-in-Picture). Hỗ trợ video và ảnh (`PNG` giữ nguyên kênh alpha trong suốt, `JPG`, `JPEG`, `WebP`, `BMP`; ảnh mặc định 5 giây và kéo giãn tự do).
- **2 lớp âm thanh:** `A1` (thường dùng cho `VO` / lời thoại), `A2` (thường dùng cho `BGM` / nhạc nền). Track âm thanh trống mặc định được ẩn và tự hiện khi có clip hoặc bật nút hiện track trống.
- **Lớp chữ (`T1` / `texts`):** Tối đa 100 lớp chữ mỗi project, nằm phía trên tất cả các lớp hình ảnh, hỗ trợ xếp thứ tự chồng lớp.

### 4.3. Hai chế độ sắp xếp Timeline
- **Chế độ Nam châm (`magnetic: true`, mặc định):**
  - Track `V1`, `A1`, `A2` tự động dồn khít theo `order`.
  - Hỗ trợ chuyển cảnh (`transitionOut`) giữa các clip liền kề trên `V1`.
  - Nếu âm thanh hoặc chữ dài hơn hình trên `V1`, FFmpeg giữ frame cuối (*clone*) để không bị hụt hình.
- **Chế độ Tự do (`magnetic: false`):**
  - Clip đặt tại `timelineStart` bất kỳ, giữ nguyên khoảng trống (xuất nền đen) và không tự dồn khi cắt/xóa/đổi tốc độ.
  - Khi tạo nhóm (*Group*), hệ thống tự giữ vị trí tương đối theo chế độ tự do.

---

## 5. Chi Tiết Toàn Bộ Tính Năng

### 5.1. Quản lý Cây Dự Án (`Home`)
- Tạo mới project gốc hoặc **project con** (tạo rỗng hoặc kế thừa toàn bộ media + timeline của project cha để làm biến thể A/B).
- Hỗ trợ cây lồng nhau nhiều cấp, thanh breadcrumb, tìm kiếm xuyên cấp.
- Thao tác trên thẻ project: Đổi tên, Nhân bản, Tạo bản con, Di chuyển nhánh (tự chặn vòng lặp cha-con), Xóa (xóa 1 project sẽ đẩy các project con lên 1 cấp, giữ nguyên file media gốc trên đĩa).

### 5.2. Nhập & Quản lý Tư Liệu (`Media Vault`)
- **Chọn tệp trên Windows (`/api/media/pick`):** Mở hộp thoại gốc Windows (`OpenFileDialog` qua PowerShell STA), chỉ đọc đường dẫn gốc, không copy file.
- **Dán đường dẫn (`/api/media/probe`):** Hỗ trợ nhập hàng loạt tối đa 100 đường dẫn tuyệt đối mỗi lần; tự probe video/audio/image bằng `ffprobe` và tạo thumbnail `180×180` `.webp`.
- **Upload file (`/api/media/upload`):** Hỗ trợ stream upload trực tiếp tối đa `10 GB/file` vào `storage/imports/` (phòng trường hợp kéo thả file trình duyệt ẩn path).
- **Gắn thẻ & Kéo thả:** Gắn tag `HOOK/LEAD/BODY/CTA/BROLL/VO/BGM`, double-click hoặc bấm `+` để thêm nhanh, kéo thả trực tiếp từ kho vào `V1/V2/V3/A1/A2` hoặc thẳng lên Preview.
- **Nối lại source (`Relink`):** Kiểm tra trạng thái tồn tại của từng file gốc; cho phép trỏ lại file mới khi đổi ổ/thư mục (kiểm tra khớp loại media, đủ độ dài cho các đoạn cắt hiện tại và đủ kênh âm thanh).

### 5.3. Dựng Video & Timeline Chuyên Sâu
- **Thao tác chỉnh sửa:** Cắt tại playhead (`S`/`Ctrl+B`), Cắt đầu/cuối tới playhead (`Q`/`W`), Xóa/Ripple delete (`Delete`), Kéo mép trim khớp biên frame (1 lần kéo = 1 bước Undo), Nhân bản (`Ctrl+D`), Sao chép/Dán (`Ctrl+C`/`V`), Điều chỉnh tốc độ (`0.5× – 2.0×`), Âm lượng (`0% – 150%`), Tắt tiếng clip/track.
- **Đóng băng khung hình (`Shift+F`):** Tạo đoạn đứng hình (mặc định `3s`, tùy chỉnh `0.2–30s`) tại vị trí playhead trên video/ảnh.
- **Nhóm bền vững (`Ctrl+G` / `Ctrl+Shift+G`):** Nhóm nhiều clip hình, audio và chữ lại với nhau; chọn/kéo/khóa/nhân bản đồng bộ cả nhóm.
- **Chuyển cảnh trên `V1` (`transitionOut`, `0–1s`):**
  - `none` (Cắt thẳng), `fade` (Hòa tan), `fadeblack` (Mờ qua đen), `slideleft` / `slideright` / `slideup` / `slidedown` (Push), `smoothzoom` (Phóng nhẹ 4%).
  - Có nút áp dụng chuyển cảnh hàng loạt cho toàn bộ điểm cắt `V1` và đặt thời lượng hàng loạt cho các clip ảnh.
- **Waveform & Xóa khoảng lặng (`Remove Pauses`):**
  - Giải mã âm thanh thực tế tần số lấy mẫu `8000 Hz`, tính **Peak & RMS 50 Hz** (`step = 0.02s`), cache tại `storage/cache/*.wave.json`.
  - Giao diện rà soát khoảng lặng với 3 thông số: Ngưỡng dB (mặc định `-35 dB`), Thời lượng lặng tối thiểu (`0.35s`), Khoảng đệm giọng (`0.08s`). Cho phép bấm từng khoảng lặng để nghe kiểm tra trước khi cắt hàng loạt (toàn bộ vết cắt gom thành 1 bước Undo).
- **Dò khung hình đen (`/api/media/black`) & Dọn đoạn vụn:** Dùng FFmpeg `blackdetect` để phát hiện khung hình đen vô ý và dọn các đoạn cắt quá ngắn.
- **Tối ưu Timeline lớn:** Chỉ mount DOM các clip nằm trong khung nhìn ngang + đệm `240 px` (luôn giữ clip đang chọn/kéo); Playhead dùng `frame-clock` tách biệt khỏi React tree của danh sách clip.

### 5.4. Xem Trước, Bố Cục, Chỉnh Màu, Chroma Key & Chữ
- **Không gian làm việc linh hoạt:** Chế độ **Preview bên phải** (tối ưu video dọc 9:16 full height) hoặc **Preview ở giữa**, kéo chia kích thước panel, thu gọn sidebar, **Zen Mode (`Shift+Z`)** ẩn toàn bộ thanh công cụ và bật toàn màn hình.
- **Khung tham khảo & Lưới:** Không khung / Điện thoại (9:16) / Instagram Reels / Facebook Reels; Lưới Vùng an toàn, Quy tắc 1/3, Tâm khung hình (chỉ hiển thị tham khảo, không xuất ra file).
- **3 chế độ tua (Scrubbing):** Mượt (gộp seek), Chính xác (từng frame), Tiết kiệm (giảm tải).
- **Chuyển đổi vị trí & kích thước trực tiếp:** Kéo/phóng to thu nhỏ clip trên `V1/V2/V3` ngay trong khung xem trước (`x/y: 0–100%`, `scale: 0.1–2.0`).
- **Chỉnh màu (`Color Grading`):**
  - Tham số: Nhiệt độ màu (`-100..100`), Ám xanh/hồng (`-100..100`), Độ sáng (`-50..50`), Tương phản (`-50..50`), Độ rực màu (`-100..100`).
  - Preset có sẵn: *Mặc định*, *Khử vàng nhẹ*, *Khử vàng mạnh*, *Da sáng trong*. Có nút áp dụng cho toàn bộ clip hình.
  - Xem trước khớp với FFmpeg (`colorchannelmixer` + `eq`) qua SVG Matrix hoặc WebGL shader.
- **Tách nền (`Chroma Key` + `Despill`):**
  - Chạy bằng **WebGL shader** thời gian thực khi xem trước và chuyển sang FFmpeg `chromakey` (+ `despill`) hoặc `colorkey` (cho màu trung tính trắng/đen/xám) khi xuất.
  - Có công cụ hút màu trực tiếp từ khung hình (Eyedropper), preset (*Xanh lá*, *Xanh dương*, *Nền trắng*, *Nền đen*), thanh chỉnh *Độ tương đồng* (`0.01–0.65`), *Độ hòa biên* (`0–0.45`) và *Khử ám viền/Despill* (`0–1`).
- **Lớp chữ (`T1`):**
  - Kéo khung chữ để di chuyển, kéo góc để đổi cỡ (`12–200 px`), đổi nội dung (tối đa 2000 ký tự), phông (`sans` Arial / `serif` Georgia / `mono` Consolas), in đậm, màu chữ, nền chữ (đen/trắng), thời gian bắt đầu/kết thúc, nhân bản và cắt đôi lớp chữ.
- **Proxy 720p/1080 nhẹ (`Proxy`):**
  - Tạo bản H.264 nhẹ (`max 1080×1920`, `libx264 -preset veryfast -crf 18 -g 12`, `-movflags +faststart`) cho các video đang nằm trên timeline, lưu tại `storage/cache/proxies/`.
  - Tự động chuyển vào preview khi đang tạm dừng; cache mặc định `2048 MiB` (`VIBE_PROXY_CACHE_MB`), tự dọn theo LRU và giữ pin trong 5 phút. **Export luôn đọc từ file gốc.**

### 5.5. Xuất Video & Xuất Hàng Loạt (Batch Hook Render)
- **Xuất đơn (`Master`):** Xuất MP4 H.264 + AAC `192 kbps` (`48 kHz` stereo, `+faststart`), độ phân giải 1080 theo tỷ lệ project (`1080×1920`, `1080×1350`, `1920×1080`), FPS `30` hoặc `60`.
- **Xuất hàng loạt (`Batch Render`):** Chọn nhiều video gắn tag `HOOK` trong Vault (tối đa 100 biến thể). Mỗi biến thể tự động thay thế clip hình đầu tiên trên `V1`, giữ nguyên toàn bộ `BODY`, `CTA`, `V2/V3`, `VO`, `BGM` và `Text`, đặt tên dạng `<Tên>_Hook01_...mp4`.
- **Chọn Encoder:**
  - `auto`: Tự probe `h264_nvenc` (Windows/Linux) hoặc `h264_videotoolbox` (macOS), fallback về `libx264` nếu không khả dụng.
  - `libx264` (`-preset veryfast -crf 20`), `h264_nvenc` (`-preset p4 -cq 20`), `h264_videotoolbox` (`-b:v 8M`).
- **Auto-Ducking BGM:** Khi bật `autoDuckBGM` và có đồng thời `A1` + `A2`, FFmpeg dùng `sidechaincompress` (`threshold=0.183:ratio=20:attack=10:release=250`) để tự hạ nhạc nền `A2` khi có giọng nói `A1`, kết hợp `alimiter=limit=0.95`.
- **Tối ưu Seek & Quản lý hàng đợi:**
  - Input seeking (`-ss`) cho đoạn trim sâu, giữ `2 giây` preroll rồi trim chính xác bằng filter.
  - Tối đa 1 tiến trình export chạy tại một thời điểm, báo tiến độ theo SSE (`text/event-stream`), hỗ trợ hủy giữa chừng (kill FFmpeg và xóa file xuất dở).

### 5.6. Lịch Sử Khôi Phục & Sao Lưu Độc Lập
- **Lịch sử phiên bản (`project_history`):** Lưu tự động trước các thay đổi cách nhau tối thiểu `30 giây` và cho phép tạo mốc lưu thủ công; giới hạn `50 mốc / project`. Khôi phục luôn tạo 1 mốc dự phòng trước khi ghi đè.
- **Sao lưu di động (`Backup` / `Import`):**
  - Đóng gói thư mục độc lập trong `storage/backups/<timestamp>_<uuid>/` gồm `project.json` và thư mục `media/` chứa toàn bộ tư liệu của cây dự án cha-con (file dùng chung chỉ copy 1 lần), kèm mã kiểm tra toàn vẹn **SHA-256** từng file.
  - Khi nhập bản sao lưu (`Import`), app kiểm tra SHA-256, chống path traversal, tạo UUID mới cho cả cây dự án để không đè dự án hiện có, copy media vào `storage/imports/backup_<uuid>/` và lưu nguyên tử vào SQLite.

### 5.7. Giám Sát Hiệu Năng & Benchmark (`Bảng hiệu năng`)
- **Theo dõi trực tiếp khi bảng mở:** FPS đồng hồ preview, UI p95 (ms), số frame video giải mã/rơi, % CPU toàn máy, RAM đã dùng / tổng RAM, RSS tiến trình server, thông tin GPU NVIDIA đầu tiên (qua `nvidia-smi`) và trạng thái hàng đợi `mediaScheduler`.
- **Benchmark H.264 / 1080:** Chạy 3 lượt (hoặc 1–5 lượt qua CLI) so sánh `libx264` với encoder phần cứng khả dụng trên chính project hiện tại, kèm tùy chọn **Stress test** (tự sinh mẫu 12 clip V1 + chuyển cảnh + lớp phủ V2 + chữ từ nguồn thật). Báo cáo lưu tại `storage/benchmarks/<id>/report.json` và `report.md`.

---

## 6. Danh Sách API Endpoints (`/api/...`)

Tất cả endpoint chỉ phục vụ localhost/loopback (`guard()`):

| Method & Endpoint | Chức năng |
|---|---|
| `GET /api/projects` | Lấy danh sách tóm tắt toàn bộ project (hoặc `?id=...` để lấy full `ProjectState`) |
| `POST /api/projects` | Tạo project mới, tạo bản con (`parentId`, `inherit`), hoặc nhân bản (`sourceId`) |
| `PUT /api/projects` | Lưu thay đổi `ProjectState` (tự động debounce `300 ms` từ client, kiểm tra vòng lặp cha-con) |
| `DELETE /api/projects?id=...` | Xóa project và đẩy các project con lên 1 cấp |
| `GET /api/projects/history?id=...` | Liệt kê tối đa 50 mốc lịch sử của project |
| `POST /api/projects/history` | Tạo mốc lưu thủ công hoặc khôi phục về `versionId` |
| `POST /api/projects/backup` | `action`: `create` (tạo backup), `import` (nhập backup), `pick` (mở hộp thoại chọn `project.json`), `reveal` (mở thư mục trong Explorer) |
| `POST /api/media/pick` | Mở Windows `OpenFileDialog` chọn nhiều file media gốc |
| `POST /api/media/probe` | Phân tích metadata (`ffprobe`) tối đa 100 path, tạo thumbnail & đăng ký vào bảng `media` |
| `POST /api/media/upload?name=...` | Upload stream file media tối đa 10 GB vào `storage/imports/` |
| `GET /api/media/stream?path=...` | Stream media đã đăng ký hỗ trợ `Range` (HTTP `206`), thêm `&proxy=1` để đọc bản proxy cache |
| `GET /api/media/thumbnail?id=...` | Trả về thumbnail `.webp` theo SHA-256 hash |
| `POST /api/media/waveform` | Tính/trả về dữ liệu waveform 50 Hz (`peaks`, `rms`, `step`, `duration`) |
| `POST /api/media/proxy` | Tạo hoặc lấy đường dẫn proxy H.264 cho một media path |
| `GET / POST /api/media/relink` | Kiểm tra tình trạng file trên đĩa (`GET`) hoặc nối lại source mới cho asset (`POST`) |
| `POST /api/media/black` | Quét phát hiện khung hình đen trong khoảng tối đa 2 giây bằng FFmpeg `blackdetect` |
| `POST /api/media/activity` | Cập nhật trạng thái đang phát preview (duy trì lease 7s để tạm hoãn job nền) |
| `POST /api/render` | Xuất video đơn hoặc hàng loạt (`batch`), trả tiến độ qua SSE (`text/event-stream`) |
| `GET /api/exports?file=...` | Tải file `.mp4` đã xuất từ `storage/exports/` |
| `GET /api/performance` | Lấy số liệu CPU/RAM/GPU/Scheduler hiện tại & báo cáo benchmark mới nhất |
| `GET / POST / DELETE /api/performance/benchmark` | Kiểm tra, khởi chạy hoặc hủy tác vụ benchmark H.264 / 1080 |
| `GET /api/status` | Kiểm tra build production hiện tại có bị cũ (`stale`) so với source hay không |

---

## 7. Phím Tắt Timeline & Editor

*(Không kích hoạt khi đang gõ trong ô nhập liệu)*

| Phím tắt | Chức năng |
|---|---|
| `Space` | Phát / Dừng |
| `S` / `Ctrl + B` | Cắt tại vị trí con trỏ (Playhead) |
| `Shift + F` | Đóng băng khung hình tại con trỏ (3 giây) |
| `Q` / `W` | Cắt phần đầu / phần cuối clip tới con trỏ |
| `Delete` | Xóa mục đang chọn (chế độ nam châm tự khép khoảng trống) |
| `Ctrl + G` / `Ctrl + Shift + G` | Nhóm / Tách nhóm các layer đã chọn |
| `Ctrl + D` | Nhân bản đoạn chọn |
| `Ctrl + C` / `Ctrl + V` | Sao chép / Dán đoạn chọn |
| `Ctrl + A` | Chọn tất cả đoạn chưa khóa |
| `Ctrl + Z` / `Ctrl + Y` | Hoàn tác / Làm lại (Undo / Redo) |
| `←` / `→` | Di chuyển con trỏ 1 frame |
| `Shift + ←` / `→` | Di chuyển con trỏ 10 frame |
| `↑` / `↓` | Nhảy tới điểm cắt trước / sau |
| `Home` / `End` | Về đầu / cuối timeline |
| `M` | Tắt / bật tiếng đoạn chọn |
| `N` | Bật / tắt chế độ bắt dính |
| `Shift + kéo chuột` | Tạm bỏ bắt dính trong lúc kéo |
| `Ctrl + cuộn chuột` / `+` `-` | Phóng to / thu nhỏ quanh con trỏ chuột |
| `Ctrl + 0` | Thu phóng vừa toàn bộ timeline |
| `F` | Phóng vừa mục đang chọn |
| `.` | Đưa playhead vào giữa màn hình |
| `Alt + cuộn chuột` | Cuộn lên xuống giữa các layer |
| `Shift + Z` | Bật / tắt Chế độ tập trung (Zen Mode) |

---

## 8. Biến Môi Trường, Cài Đặt & Lệnh Vận Hành

### 8.1. Yêu cầu hệ thống
- **Node.js:** v22 trở lên
- **FFmpeg & FFprobe:** Phải có sẵn trên `PATH` hệ thống
- **Hệ điều hành:** Hỗ trợ đa nền tảng (tối ưu sâu trên Windows với hộp thoại chọn file gốc, mở Explorer, NVENC và `Launch Studio.bat`)

### 8.2. Biến môi trường tùy chọn
- `VIBE_STORAGE_DIR`: Đường dẫn thư mục lưu `studio.db`, cache, exports, backups, benchmarks (mặc định: `<root>/storage`).
- `VIBE_PROXY_CACHE_MB`: Dung lượng tối đa cho cache proxy hoàn tất tính theo MiB (mặc định: `2048` MiB = 2 GiB).

### 8.3. Các lệnh CLI chính
```powershell
# Cài đặt thư viện
npm install

# Chạy chế độ phát triển (http://127.0.0.1:3000)
npm run dev

# Build bản production (kèm ghi fingerprint kiểm tra thay đổi source)
npm run build

# Chạy bản production
npm start

# Kiểm tra TypeScript
npm run typecheck

# Chạy toàn bộ unit tests (tests/*.test.ts)
npm test

# Chạy benchmark H.264 / 1080 từ terminal
npm run benchmark -- --project <id> --runs 3 --stress
```

### 8.4. Bộ kiểm thử nâng cao (Smoke & Benchmark Scripts)
- `npx tsx tests/render-smoke.ts`: Sinh media giả lập và kiểm tra render 6 clip `1080×1920` có chuyển cảnh, lời thoại và nhạc nền.
- `npx tsx tests/preview-render-smoke.ts`: Kiểm tra độ khớp frame hard-cut khi trộn FPS khác nhau, phát hiện frame đen ngoài ý muốn và kiểm tra thời điểm hiển thị chữ tiếng Việt.
- `npx tsx tests/layers-render-smoke.ts`: Kiểm tra render đa lớp, ảnh PNG alpha, vị trí, kích thước, chuyển cảnh kèm lớp phụ.
- `npx tsx tests/seek-render-smoke.ts`: Kiểm tra độ chính xác khi input-seeking trên nguồn 24/60 FPS, tốc độ khác 1×, khoảng lặng và chữ.
- `npx tsx tests/api-smoke.ts` (khi server đang chạy): Kiểm tra lưu DB, byte-range streaming, local guard, batch export và tải file.

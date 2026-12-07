# HookForge

> Trình dựng video tốc độ cao dành cho **Affiliate, Creator & Team chạy Ads (Faceless-first)** — gắn thẻ tư liệu theo phễu (`HOOK · LEAD · BODY · CTA · BROLL`), ghép lớp tự do, thêm chữ/hiệu ứng/lọc nền xanh, xem trước mượt bằng proxy 540p và **xuất hàng loạt hàng chục biến thể Hook chỉ với 1 click** ngay trên máy.

Local desktop web editor for hook/body/CTA creative assembly. Media stays in its original location; only SQLite metadata, thumbnails, and rendered exports live in `storage/`.

## Tính năng nổi bật

- **Tư duy Phễu (Funnel Vault):** Phân loại clip ngay trong kho tư liệu (`HOOK`, `LEAD`, `BODY`, `CTA`, `BROLL`, `VO`, `BGM`).
- **Batch Hook Export + Tail Caching:** Chỉ render phần `BODY → CTA` 1 lần, ghép từng `HOOK` cực nhanh — tối ưu cho dân Aff/Dropship test 10–50 biến thể/ngày.
- **Đa lớp & Hiệu ứng:** Chỉnh màu, tách nền xanh (Chroma Key), đóng băng khung hình (Freeze), chuyển cảnh đa hướng, Text Overlay căn tâm/vùng an toàn Reels/TikTok, tự động giảm nhạc nền khi có giọng đọc (`Auto-duck BGM`).
- **Local-first & GPU Accelerated:** Video gốc giữ nguyên tại máy, xử lý bằng FFmpeg + GPU (`NVENC` / `VideoToolbox`), không giới hạn lượt xuất.

## Run

Requires Node.js 22+ and `ffmpeg` / `ffprobe` on PATH.

```powershell
npm install
npm run dev
```

Open http://127.0.0.1:3000. The server binds to loopback only.

## Project Home

The app opens on Home. Create a project, click its card to edit, or click the Vibe Studio logo in the editor to save and return Home. Project management has moved out of the media sidebar.

Cards offer rename, duplicate, create child, move, and delete actions. Open a card's child-project row to browse nested variations; breadcrumbs and the project tree keep the hierarchy visible. Search finds projects across all levels.

Child projects may start empty or inherit the parent's media and timeline. Each child saves independently and keeps references to the original media files. Projects can be nested further. Moving a project also moves its subtree; cycles are rejected. Deleting one project moves its children up one level and keeps original media files.

## Workflow

1. Import with the native Windows file picker or paste absolute paths (Explorer → select files → Copy as path). Other platforms use path entry. Browsers hide paths on file drops; the importer does not upload or copy originals.
2. Tag assets, click + or double-click to append them. Drag vault assets onto V1/A1/A2. Drag timeline clips to reorder within a track.
3. Double-click a clip or use the settings icon to open its inspector. Drag clip edges to trim on output-frame boundaries; a complete trim gesture is one undo step. Drag the ruler/playhead to scrub, or click a clip to seek. Hold Shift while dragging to bypass snapping.
4. Space plays, S or Ctrl+B splits at the playhead, Q/W trim to the playhead, Delete ripple-deletes, Ctrl+Z / Ctrl+Y undo/redo. Ctrl/Shift-click selects multiple clips; Ctrl+D duplicates; Ctrl+C/V copies and pastes. Arrow keys move one frame; Shift+arrows move ten. Ctrl+wheel zooms around the cursor; Ctrl+0 fits the timeline. The keyboard icon lists shortcuts.
5. Select HOOK checkboxes, then open **Export → Batch render**. Frame rate and encoder settings are also inside Export. Each variation replaces the first V1 clip; remaining visuals and narration are retained.

## Workspace

- **Preview right** gives portrait video the full height of the workspace. **Preview center** is the traditional media/preview layout.
- Drag the vertical divider to size the preview or media sidebar. Drag the timeline's upper edge to change its height. Focus a divider and use arrow keys for keyboard resizing.
- The top-left button collapses the media/project sidebar. Layout and panel sizes are remembered on this browser.
- **Zen** / **Shift+Z** hides editing panels and requests fullscreen. **Esc** restores editing. The fullscreen button also works independently; if the browser declines fullscreen, Zen still hides panels.
- Inspector settings only appear on request; close them with **Esc** or the X button.
- Video and audio clips show real 50 Hz peak waveforms, decoded locally by FFmpeg and cached under `storage/cache`. Quiet intervals use RMS energy; they follow source trims and playback speed. Existing imported files are analyzed automatically.
- **Remove pauses** opens a review with threshold, minimum pause, and speech padding controls. Click a listed interval to inspect it before applying. Cuts affect only the selected clip; separate narration/music tracks keep their timing. All cuts undo together. Low energy does not necessarily mean unwanted content.
- Track controls mute or lock a track. Clip mute and track mute apply to preview and export. Empty audio tracks are hidden by default; they reappear when populated or through the empty-track toggle. Right-click a clip for quick editing actions.

SQLite saves project changes after a 300 ms debounce. Projects can be created, duplicated, renamed in the title field, and deleted. Deleting projects keeps original files.

Exports appear in `storage/exports/` and can be downloaded from the completed render panel. Auto encoder tests NVENC (Windows/Linux) or VideoToolbox (macOS), with a CPU fallback. Explicit hardware selections require supported hardware. Export errors are shown with FFmpeg diagnostics. Cancel terminates the active render; partial files are removed.

## Xem trước và chữ

- Giao diện dùng tiếng Việt, giữ các thuật ngữ HOOK/LEAD/BODY/CTA và phím tắt.
- Chọn Không khung, Điện thoại, Instagram hoặc Facebook dưới vùng xem trước. Khung điện thoại dùng tỷ lệ 9:16; mockup, lưới và vùng an toàn chỉ là lớp tham khảo, không được xuất.
- Có ba chế độ tua: Mượt (gộp seek), Chính xác (từng frame), Tiết kiệm (giảm tải). Khi kéo ở chế độ Mượt, bắt dính được áp dụng khi thả chuột.
- Nút Chữ mở bảng lớp chữ: nội dung, thời gian, phông, cỡ, màu, nền và vị trí. Kéo khung chữ để di chuyển, kéo góc để đổi cỡ. Lớp chữ xuất thật vào MP4 và có track T1 riêng.
- Thời lượng và biên hard cut dùng cùng lịch frame ở preview và FFmpeg; clip kế tiếp được nạp trước. Render giữ frame cuối nếu âm thanh còn dài hơn hình.
- Nút **Proxy 720p** dưới preview tạo bản H.264 nhẹ (cạnh dài tối đa 720 px, không phóng lớn nguồn nhỏ). Chỉ video đang dùng trên timeline được tạo proxy, lần lượt từng file. Có trạng thái tiến trình; file lỗi vẫn dùng nguồn gốc. Proxy được chuyển vào preview khi tạm dừng để tránh ngắt phát. Export luôn đọc file gốc.
- Proxy lưu trong `storage/cache/proxies/`, tái sử dụng theo đường dẫn, kích thước và thời gian sửa nguồn. Đổi nguồn sẽ dùng cache mới. Tắt proxy dừng gửi thêm tác vụ; file đang mã hóa trên server có thể tiếp tục hoàn tất để tái sử dụng.
- Cache proxy hoàn tất có ngân sách mặc định 2 GiB; đổi bằng biến môi trường `VIBE_PROXY_CACHE_MB` trước khi mở server. Khi tạo/lấy proxy, cache tự loại file ít dùng để giữ ngân sách; giữ lại các proxy vừa dùng trong 5 phút. Nếu các file đang dùng đã chiếm hết ngân sách, tạo proxy mới sẽ thất bại và preview dùng nguồn gốc. File nguồn, thumbnail và export không thuộc thao tác dọn này.
- Playhead và đồng hồ nhận frame riêng; Studio và danh sách clip trên timeline không render lại chỉ vì phát video sang frame mới.
- Timeline chỉ dựng clip trong vùng đang nhìn và khoảng đệm; clip đang chọn hoặc kéo vẫn được giữ. Chọn vùng dùng vị trí logic nên không phụ thuộc clip có nằm trong DOM hay không.
- Backend dùng chung tối đa hai vị trí xử lý media, tối đa một export cùng lúc. Export có trạng thái chờ lượt và có thể hủy khi đang chờ. Tác vụ proxy/waveform mới đợi khi preview đang phát hoặc export đang chạy; tác vụ đã chạy được hoàn tất bình thường. Trạng thái phát tự hết hạn sau 7 giây nếu tab mất kết nối.
- Export seek gần điểm cắt sâu, giữ 2 giây preroll rồi trim chính xác bằng filter. Các cài đặt chất lượng và encoder được giữ nguyên.
- `npm run build` lưu dấu nội dung source và BUILD_ID. Launcher tự build lại khi server chưa chạy và source đã đổi; nếu server đang mở thì ghi cảnh báo để bạn lưu và khởi động lại. Editor cũng kiểm tra source khi mở và báo bản chạy cũ. Không tự đóng một server đang có phiên làm việc.
- Hệ thống tag và ô chọn tag được giữ nguyên.

## Checks

### Hiệu năng H.264 / 1080

- Nút **Bảng hiệu năng** (biểu tượng nhịp sóng trên thanh đầu) mở bảng đo không chặn thao tác dựng. Có thể kéo/thu gọn bảng và tiếp tục phát/tua ở editor.
- Khi bảng mở, app lấy mẫu nhịp cập nhật preview, p95 nhịp UI, frame video giải mã/rơi, CPU/RAM toàn máy và GPU NVIDIA đầu tiên nếu đọc được. Không có mẫu thì hiển thị `—`; FPS cập nhật không đồng nghĩa với số frame video được giải mã.
- **Đo xuất project này · 3 lượt** so sánh H.264 CPU với NVENC/VideoToolbox khả dụng, xuất đúng kích thước 1080 theo tỷ lệ project. Bài đo dùng bản sao trạng thái hiện tại, đi qua hàng đợi render và có thể hủy. Tùy chọn nhiều clip/lớp tạo mẫu thử riêng từ nguồn thật, không sửa timeline.
- Video đo tạm được xóa; báo cáo JSON/Markdown giữ trong `storage/benchmarks/`. Bảng hiển thị lần đo gần nhất, có tên project để phân biệt và nút tải JSON. CPU/GPU là số liệu toàn máy; RAM FFmpeg là đỉnh lấy mẫu. Preset CPU và GPU giữ nguyên cấu hình của app, không coi là chất lượng tuyệt đối giống nhau.
- Chạy bài đo từ terminal: `npm run benchmark -- --project <id> --runs 3 --stress`. Bỏ `--stress` để chỉ đo project hiện tại; không truyền ID thì dùng project cập nhật gần nhất. Nên chạy CLI khi không có export khác vì CLI là tiến trình riêng.

```powershell
npm run typecheck
npm test
npm run build
```

`npx tsx tests/render-smoke.ts` generates synthetic media and verifies a six-clip 1080×1920 render with transitions, narration, and music. With the server running, `npx tsx tests/api-smoke.ts` checks persistence, byte ranges, access guards, two batch exports, and downloads. Test artifacts are kept under ignored `storage/`.

`npx tsx tests/preview-render-smoke.ts` verifies exact hard-cut frame counts with mixed source FPS, checks every decoded frame for accidental black frames, and verifies Vietnamese text appears only during its configured interval.

Remotion renders previews; FFmpeg renders exports. GPU transitions, browser codec availability, and audio ducking attack/release can produce small differences between preview and final export. This is a local, single-user tool, not a remotely hosted service. Remotion's applicable commercial license terms must be reviewed for your deployment.

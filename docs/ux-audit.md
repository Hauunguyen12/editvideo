# Vibe Studio: trạng thái nâng cấp UX

## Đã triển khai

- Chọn hỗn hợp chữ, video và audio bằng Ctrl-click, khoanh vùng hoặc Ctrl A. Sao chép, dán, nhân bản, xóa và cắt với undo.
- Lớp hình V1/V2/V3, thêm bằng biểu tượng lớp + ở timeline. Kéo clip giữa các lớp; kéo nhãn lớp hoặc bấm mũi tên để đổi thứ tự. Chữ nằm trên hình, audio ở dưới. Có thể ẩn lớp hình trống V2/V3.
- Nhập video, audio và ảnh PNG/JPG/JPEG/WebP/BMP. PNG giữ alpha. Ảnh mặc định 5 giây, có thể kéo dài bằng mép clip.
- Thuộc tính clip hình có lớp, vị trí ngang/dọc và kích thước; preview và FFmpeg cùng áp dụng.
- Nam châm bật: V1 và audio tự dồn theo thứ tự; V2/V3 có vị trí riêng. Tắt nam châm để đặt clip tự do, giữ khoảng trống và chồng clip. Cắt/xóa/tốc độ không tự dồn trong chế độ tự do. Khoảng trống thực sự xuất nền đen; điểm cắt liền nhau không chèn frame đen.
- Nhóm bền vững: chọn nhiều mục rồi menu Nhóm layer hoặc Ctrl G. Chọn một mục sẽ chọn cả nhóm; kéo giữ khoảng cách giữa các lớp. Nhóm chuyển sang chế độ tự do để giữ thời gian. Ctrl Shift G tách nhóm; menu khóa/mở khóa. Nhân bản tạo nhóm độc lập; trạng thái nhóm lưu cùng workspace.
- Tự cuộn timeline sát mép; bắt dính khi kéo/trim, giữ Shift để bỏ bắt dính tạm thời. Đổi vị trí giữa track có một bước undo.
- Lịch sử tối đa 50 mốc/workspace, lưu tự động trước thay đổi cách nhau 30 giây và mốc thủ công. Khôi phục có mốc trước thao tác.
- Nối lại source giữ ID/tag/điểm cắt, kiểm tra đúng loại và đủ thời lượng. Hỗ trợ lớp hình phụ và ảnh.
- Sao lưu độc lập trong Lịch sử và nguồn: tạo thư mục gồm project.json và media, kèm toàn bộ dự án con; tư liệu dùng chung chỉ sao chép một lần. SHA-256 từng file. Có nút mở thư mục và chọn bản sao lưu; nhập tạo ID mới cho cây dự án và chép media vào vùng quản lý của app, giữ nguyên dự án hiện có. Dữ liệu dự án được nhập trong một giao dịch SQLite.
- Thời lượng chữ được tính vào bản dựng. Ở chế độ nam châm, V1 giữ frame cuối nếu chữ/audio dài hơn hình; ở chế độ tự do, clip kết thúc đúng thời lượng đã đặt.

## Phạm vi hiện tại

- Tối đa ba lớp hình. Chữ vẫn là các lớp riêng phía trên hình.
- Chuyển cảnh dùng trên V1 ở chế độ nam châm; chế độ tự do và V2/V3 dùng cắt thẳng. Không tự tạo chuyển cảnh khi clip chồng nhau.
- Sao lưu là thư mục di động, chưa nén thành một file ZIP. Cần chép cả thư mục ra ổ khác để có bản độc lập với ổ làm việc. Không kèm cache, video xuất hay lịch sử phiên bản cũ.
- Chưa có keyframe chuyển động, mask hay compositing nâng cao.

## Kiểm chứng

TypeScript, unit test dữ liệu cũ/mới, chọn và thao tác nhóm, khóa, undo, chuyển lớp, nhân bản giữ khoảng cách, thời lượng ảnh và backup/restore cây dự án; phát hiện file sao lưu hỏng và đường dẫn không hợp lệ. Render smoke kiểm tra khoảng trống, vị trí clip, ảnh PNG alpha, kích thước, thứ tự lớp, chuyển cảnh V1 với lớp phụ và V1 thay đổi kích thước, cắt thẳng, chữ tiếng Việt và chữ kéo dài.

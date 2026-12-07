const messages: Record<string, string> = {
  "Project not found": "Không tìm thấy dự án.",
  "Parent project does not exist": "Dự án cha không còn tồn tại.",
  "Source project not found": "Không tìm thấy dự án gốc.",
  "A project cannot be its own descendant":
    "Không thể đưa dự án vào chính nó hoặc dự án con của nó.",
  "Invalid project data": "Dữ liệu dự án không hợp lệ.",
  "Invalid project": "Dự án không hợp lệ.",
  "Invalid parent project": "Dự án cha không hợp lệ.",
  "Enter a project name (up to 160 characters)":
    "Nhập tên dự án, tối đa 160 ký tự.",
  "Media not registered": "Tệp chưa được nhập vào ứng dụng.",
  "Unregistered media": "Có tệp chưa được nhập vào ứng dụng.",
  "Enter an absolute local file path":
    "Hãy nhập đường dẫn đầy đủ của tệp trên máy.",
  "Not a media file": "Đây không phải tệp tư liệu.",
  "Unsupported media": "Định dạng tư liệu chưa được hỗ trợ.",
  "Audio analysis failed": "Chưa phân tích được âm thanh.",
  "Add a video clip before exporting":
    "Hãy thêm một đoạn video trước khi xuất.",
  "Missing asset": "Không tìm thấy tư liệu của đoạn.",
  "Invalid encoder": "Bộ mã hóa không hợp lệ.",
  "Invalid hook": "HOOK không hợp lệ.",
  "Add a video sequence": "Hãy thêm video vào timeline.",
  "Render cancelled": "Đã hủy xuất video.",
  "Render failed": "Xuất video thất bại.",
  "Request failed": "Yêu cầu thất bại.",
  "Probe failed": "Chưa đọc được thông tin tư liệu.",
};
export const viError = (message: string) => messages[message] ?? message;

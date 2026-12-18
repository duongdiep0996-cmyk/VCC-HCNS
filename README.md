# VCCONS HCNS – Phần mềm Hành chính – Nhân sự nội bộ

Phần mềm web (máy tính và điện thoại) cho khối văn phòng Công ty CP VCCONS và các công ty liên quan. Tách riêng hoàn
toàn khỏi phần mềm hồ sơ nhân công công trường **VCCONS HR**: máy chủ, CSDL, tài khoản, tên miền riêng.

**Giai đoạn 1 – Quản lý chi phí hành chính**
- Danh mục mã chi phí, nhóm, phòng ban, nhân sự văn phòng, quỹ tiền mặt, kỳ quản lý, công ty; nhập / xuất Excel có xem trước.
- Phiếu **tạm ứng** nhiều dòng, trình → kiểm tra → duyệt → thanh toán (quỹ / chuyển khoản), sao chép sang kỳ khác.
- Phiếu **hoàn ứng** nhiều lần, 4 hình thức thanh toán, cảnh báo vượt / ngoài tạm ứng, **phân bổ phòng ban** theo tiền hoặc %.
- **Đối chiếu – cân đối** theo mã: điều chuyển giữa các mã, chi phí dự phòng, cân đối tự động, chốt quyết toán, thu hồi / chi bổ sung.
- Nhiều **quỹ tiền mặt**, sổ quỹ có số tồn, chuyển quỹ, cảnh báo quỹ âm; kỳ có duyệt / khoá / mở lại.
- Dashboard, 7 báo cáo, xuất Excel, in / PDF; 8 quyền + vai trò, nhật ký trước / sau, chứng từ đính kèm mã hoá, sao lưu tự động.

Tiền lưu số nguyên (đồng), không dùng số thực; số dư quỹ và đối chiếu luôn tính lại từ dữ liệu gốc.

Giai đoạn sau (dùng chung danh mục phòng ban, nhân sự văn phòng): hồ sơ nhân sự văn phòng, chấm công, tiền lương, tài sản.

## Chạy nhanh trên máy Windows

1. Nhấp đúp `start.bat` (cần Node.js ≥ 22.13: đặt sẵn ở `tools\node` hoặc cài từ https://nodejs.org). Phần mềm **chạy nền**
   (không có cửa sổ phải giữ), máy chủ dừng vì lỗi thì tự chạy lại; nhật ký ở `logs\may-chu.log`.
2. Trình duyệt mở `http://localhost:3200` → đăng nhập `admin` / `Admin@123` → đổi mật khẩu.
3. Khai báo danh mục (Danh mục → Mã chi phí, Phòng ban, Nhân sự văn phòng, Danh sách quỹ, Kỳ quản lý) rồi lập phiếu tạm ứng.

Dừng phần mềm: `dung-phan-mem.bat`. Tự chạy khi đăng nhập Windows: `tu-chay-khi-bat-may.bat` (gỡ: `bo-tu-chay-khi-bat-may.bat`).
Cổng mặc định 3200 để chạy chung một máy với VCCONS HR (cổng 3000).

## Tài liệu

| Tài liệu | Nội dung |
|---|---|
| [docs/01-CHI-PHI-HANH-CHINH.md](docs/01-CHI-PHI-HANH-CHINH.md) | Phân hệ chi phí: cấu trúc dữ liệu, quy tắc nghiệp vụ, phân quyền, API, hướng dẫn sử dụng, đã làm / còn lại, kiểm thử |
| [docs/02-CAI-DAT-VA-TRIEN-KHAI.md](docs/02-CAI-DAT-VA-TRIEN-KHAI.md) | Cài đặt, cấu hình, đưa lên Internet, sao lưu – khôi phục, nâng cấp |
| [CLAUDE.md](CLAUDE.md) | Tóm tắt cho AI / người mới: lệnh, bản đồ mã nguồn, quy ước, **quy tắc commit và push** (cài hook: `npm run hooks:install`) |

## Cấu trúc thư mục

```
vccons-hcns/
├─ start.bat                 Khởi động (chạy nền, tự chạy lại); dung-phan-mem.bat, tu-chay-khi-bat-may.bat
├─ .env.example              Mẫu cấu hình (sao chép thành .env)
├─ server/                   Máy chủ (Node.js + SQLite)
│  ├─ index.js               Khởi động, bảo mật HTTP, định tuyến
│  ├─ schema.sql             CSDL phần lõi: công ty, tài khoản, quyền, nhật ký, nhập Excel, cấu hình
│  ├─ schema-expense.sql     CSDL phân hệ chi phí hành chính
│  ├─ seed.js                Quyền, vai trò, công ty, danh mục nền
│  ├─ lib/                   auth, security, backup, dates, excel; expense/ (nghiệp vụ chi phí)
│  └─ routes/                API: auth, catalogs (công ty, meta), admin, expense
├─ frontend/                 Giao diện (React + antd + TypeScript, Vite); dist/ là bản build được commit
├─ scripts/                  Sao lưu, khôi phục, đặt lại mật khẩu admin, windows/ (chạy nền), kiểm tra commit + hooks
├─ test/                     Kiểm thử tự động (npm test)
├─ docs/                     Tài liệu
├─ logs/                     (tự tạo) nhật ký máy chủ – không commit
└─ data/                     (tự tạo) CSDL, chứng từ đã mã hoá, sao lưu, khoá mã hoá – không commit
```

# 02. Cài đặt, cấu hình và triển khai

> Phần mềm là một thư mục `vccons-hcns`. CSDL SQLite được **tự tạo** khi chạy lần đầu – không cần cài máy chủ CSDL.
> Chạy độc lập với VCCONS HR (hồ sơ nhân công): khác thư mục, khác `data`, khác cổng, khác tên miền.

## 1. Chạy trên máy tính Windows

1. Sao chép thư mục `vccons-hcns` vào máy (ví dụ `D:\vccons-hcns`). Cần Node.js ≥ 22.13: đặt bản Node.js di động vào
   `tools\node` (có thể chép từ thư mục `tools` của VCCONS HR) hoặc cài Node.js LTS từ https://nodejs.org.
2. Nhấp đúp **`start.bat`**. Lần đầu sẽ tạo `.env`, cài thư viện (`npm install --omit=dev`) và tạo thư mục `data`.
   Máy chủ **chạy nền** (ẩn, không có cửa sổ phải giữ mở), đóng cửa sổ `start.bat` không làm tắt phần mềm. Máy chủ dừng
   vì lỗi thì 5 giây sau tự chạy lại. Nhấp đúp `start.bat` khi phần mềm đang chạy chỉ mở trình duyệt.
3. Trình duyệt mở `http://localhost:3200`. Đăng nhập **admin / Admin@123** (hoặc `ADMIN_PASSWORD` trong `.env`) → bắt đổi mật khẩu.
4. Máy khác trong mạng LAN: `http://<IP-máy-chủ>:3200` (mở cổng 3200 trong Windows Firewall nếu cần).

| Tệp | Việc |
|---|---|
| `start.bat` | Khởi động chạy nền (hoặc chỉ mở trình duyệt nếu đang chạy) |
| `dung-phan-mem.bat` | Dừng hẳn phần mềm (cả vòng tự chạy lại) – dùng trước khi nâng cấp / khôi phục |
| `tu-chay-khi-bat-may.bat` | Đăng nhập Windows là phần mềm tự chạy (lối tắt trong thư mục Startup); gỡ: `bo-tu-chay-khi-bat-may.bat` |
| `logs\may-chu.log` | Nhật ký máy chủ có giờ: khởi động, lỗi, lý do dừng (đầy 5 MB thì đổi thành `.cu`) |

**Trình duyệt báo "localhost đã từ chối kết nối" / bị đưa về trang đăng nhập**: máy chủ không chạy. Nhấp đúp
`start.bat`; xem `logs\may-chu.log` để biết lý do dừng (dòng `[DỪNG]`, `[LỖI ...]`, "May chu dung (ma ...)"). Dữ liệu
và phiên đăng nhập không mất khi máy chủ dừng.

## 2. Cấu hình (`.env`)

Sửa `.env` bằng Notepad (mẫu đầy đủ trong `.env.example`), khởi động lại sau khi sửa.

| Biến | Ý nghĩa |
|---|---|
| `PORT` | Cổng web, mặc định 3200 |
| `HOST` | `0.0.0.0` = cho máy LAN truy cập; `127.0.0.1` khi đưa lên Internet qua Cloudflare Tunnel |
| `PUBLIC_URL` | Địa chỉ công khai (ví dụ `https://hcns.doanphuthai.com`) – chỉ để in khi khởi động và cảnh báo cấu hình |
| `DATA_DIR` | Thư mục dữ liệu (mặc định `data`) |
| `BACKUP_DIR`, `BACKUP_HOUR`, `BACKUP_KEEP_DAYS` | Thư mục sao lưu (**nên ở ổ khác**), giờ sao lưu hằng ngày, số ngày giữ |
| `BACKUP_MIRROR_DIR` | Bản sao thứ hai (ví dụ thư mục OneDrive), tuỳ chọn |
| `MASTER_KEY` | Khoá mã hoá chứng từ và bản sao lưu. Để trống: tự sinh ở `data\.secret-key` |
| `COOKIE_SECURE=1`, `TRUST_PROXY=loopback` | Bật khi chạy qua HTTPS / sau Cloudflare Tunnel cùng máy |
| `MAX_UPLOAD_MB` | Dung lượng tối đa mỗi chứng từ tải lên |

**⚠ Khoá mã hoá**: ngay sau lần chạy đầu, cất bản sao `data\.secret-key` (hoặc giá trị `MASTER_KEY`) ở nơi an toàn,
tách khỏi máy chủ. Mất khoá thì không mở được chứng từ đính kèm và bản sao lưu.

## 3. Đưa lên Internet

Bắt buộc **HTTPS**. Cách đang dùng cho VCCONS HR áp dụng được nguyên cho phần mềm này, chỉ khác cổng và tên miền:
máy Windows luôn bật chạy phần mềm ở `127.0.0.1:3200` (`HOST=127.0.0.1`, `COOKIE_SECURE=1`, `TRUST_PROXY=loopback`),
dịch vụ `cloudflared` nối ra Cloudflare, thêm một **public hostname** mới (ví dụ `hcns.doanphuthai.com` →
`http://localhost:3200`) – có thể dùng chung tunnel với VCCONS HR. Nên bật Cloudflare Access giới hạn email công ty.

Chạy khi bật máy: `tu-chay-khi-bat-may.bat` (chạy khi tài khoản đăng nhập). Muốn chạy cả khi chưa ai đăng nhập: tạo
tác vụ Task Scheduler "At startup" chạy `wscript.exe scripts\windows\chay-an.vbs` trong thư mục phần mềm, hoặc NSSM.

Trên VPS Linux: cài Node.js LTS, chép thư mục lên `/opt/vccons-hcns`, `npm install --omit=dev`, tạo dịch vụ systemd
chạy `node server/index.js`, đặt Caddy / Nginx làm HTTPS trước cổng 3200 (`TRUST_PROXY=1` nếu proxy ở máy khác).

## 4. Sao lưu và khôi phục

- **Tự động**: mỗi ngày một bản từ `BACKUP_HOUR` giờ (máy tắt lúc đó thì sao lưu bù khi mở lại), giữ `BACKUP_KEEP_DAYS`
  ngày. Mỗi bản gồm CSDL (mã hoá) và chứng từ đính kèm (đã mã hoá) – **không** kèm khoá mã hoá.
- **Thủ công**: Hệ thống → Sao lưu → "Sao lưu ngay", hoặc `npm run backup`.
- **Khôi phục**: dừng phần mềm (`dung-phan-mem.bat`) → `node scripts/restore.js` (xem danh sách) → `node scripts/restore.js <tên-bản>`
  (CSDL hiện tại được đổi tên `...before-restore-...`, không xoá) → đảm bảo đúng khoá mã hoá → khởi động lại.

## 5. Quên mật khẩu admin

```powershell
tools\node\node.exe scripts\reset-admin.js MatKhauMoi2026
```

## 6. Kiểm thử sau khi cài / nâng cấp

```powershell
npm test
```

Kết quả mong đợi: `fail 0` (28 kiểm thử, chạy trên CSDL tạm, không ảnh hưởng dữ liệu thật).

## 7. Nâng cấp phiên bản

1. Sao lưu (mục 4). 2. Dừng phần mềm (`dung-phan-mem.bat`). 3. `git pull --ff-only` (hoặc chép đè `server`, `frontend/dist`, `scripts`,
`test`, `package*.json`; **không** chép đè `data`, `.env`). 4. `npm install --omit=dev` nếu `package.json` đổi.
5. Khởi động lại – giao diện dùng ngay bản build trong `frontend/dist`; bảng / cột mới tự tạo, không ghi đè dữ liệu cũ.

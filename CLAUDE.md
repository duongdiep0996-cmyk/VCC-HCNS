# VCCONS HCNS – hướng dẫn nhanh cho AI

Phần mềm **Hành chính – Nhân sự nội bộ** (khối văn phòng, tiếng Việt). Phân hệ hiện có: **chi phí hành chính** (tạm ứng,
hoàn ứng, đối chiếu – cân đối, quỹ tiền mặt, phân bổ phòng ban, kỳ, báo cáo). Sau này: hồ sơ nhân sự văn phòng, chấm
công, lương, tài sản. **Tách riêng hoàn toàn** khỏi phần mềm hồ sơ nhân công công trường VCCONS HR (repo `vccons-hr`):
khác máy chủ, CSDL, tài khoản, tên miền – không thêm chức năng công nhân vào đây. Bộ khung (đăng nhập, quyền, nhật ký,
sao lưu, giao diện) chép từ VCCONS HR nên cách viết giống nhau. Đọc file này trước; tài liệu ở `docs/` (01 chi phí
hành chính: dữ liệu, quy tắc nghiệp vụ, quyền, API, hướng dẫn, kiểm thử; 02 cài đặt, triển khai, sao lưu, nâng cấp).

## Công nghệ và lệnh

- Máy chủ: Node ≥ 22.13 (CommonJS) + Express 5 + SQLite (`node:sqlite`), không ORM. Trên Windows có thể đặt Node di động
  ở `tools\node` (thêm `tools/node` vào PATH khi chạy `npm`).
- Giao diện: `frontend/` – React 19 + antd 6 + TypeScript + React Query + React Router 8, build bằng Vite.
  **Bản build `frontend/dist/` được commit**; Express phục vụ nó tại `/`.

```powershell
node server\index.js                         # chạy máy chủ :3200 (start.bat: chạy nền + tự chạy lại, logs\may-chu.log)
npm test                                     # toàn bộ kiểm thử (node --test test/), CSDL tạm, ~3 giây
cd frontend; npm run dev                     # :5180, proxy /api sang :3200
cd frontend; npm run typecheck               # tsc
cd frontend; npm run build                   # tạo dist/ – sửa FE xong PHẢI build và commit dist/
```

Chạy một bản thử riêng (không đụng dữ liệu thật `data/`): đặt biến môi trường `DATA_DIR=<thư mục tạm>`, `PORT=3100`,
`ADMIN_PASSWORD=<mật khẩu tạm>` (chỉ dùng khi CSDL mới), `BACKUP_HOUR=99` rồi chạy `server/index.js`. Tài khoản `admin`
bị bắt đổi mật khẩu lần đầu (`POST /api/auth/change-password`).

## Bản đồ mã nguồn

```
server/
  index.js        createApp(): helmet/CSP, phiên, /api, giao diện (dist/, /assets cache 30 ngày, còn lại trả index.html),
                  xử lý lỗi tập trung
  config.js       biến môi trường (PORT, HOST, PUBLIC_URL, COOKIE_SECURE, TRUST_PROXY=loopback|1, DATA_DIR, BACKUP_*,
                  MASTER_KEY, SESSION_HOURS, MAX_UPLOAD_MB)
  db.js           one / all / run / insert / update / tx / getSetting – SQL thuần; nạp schema.sql rồi schema của từng phân hệ
  schema.sql      phần lõi: companies, sequences, roles, users, user_permissions, sessions, audit_logs, import_batches/rows,
                  settings; schema-expense.sql: bảng phân hệ chi phí (cột mới thêm qua migrateColumns trong db.js)
  seed.js         PERMISSIONS (mã quyền → tên), vai trò mặc định (admin, hanhchinh, kiemtra, pheduyet, viewer), công ty,
                  danh mục nền chi phí (nhóm HC/TK/DP, mã DP001, phòng CHUNG)
  lib/            auth (phiên, quyền, audit), security (băm mật khẩu, mã hoá), backup, dates, excel (toWorkbook);
                  expense/ (common: tiền nguyên đồng, kỳ, mã tự tăng; catalogs, vouchers, reconcile, funds, reports, importer)
  routes/         auth, catalogs (/meta, /catalog/companies), admin (tài khoản, vai trò, nhật ký, sao lưu),
                  expense (/api/expense/*), util (h(), page(), pageMeta(), wantsPage(), paginate())
frontend/src/
  router.tsx      mọi route + quyền (RequirePerm); trang chủ chuyển tới mục menu đầu tiên được phép
  layout/         AppLayout (header, rail, menu con, ngăn kéo + thanh dưới trên điện thoại), navigation.tsx (MODULES: menu,
                  quyền – phân hệ mới thêm một mục)
  components/     TopProgress, AppLoader, Page.tsx (Page, HeadButton, HeadActions), list/ListParts.tsx (Toolbar,
                  QuickFilters, DataTable, ResponsiveTable, CardList, RowActions, StatusPill, empty), charts/Charts.tsx
  api/            client.ts (api.get/post/put/patch/del/form, download, ApiError), types.ts
  auth/           useAuth(): me, meta (công ty, quyền), can(), canAny(), reloadMeta()
  pages/          CatalogsPage (công ty), AdminPage + admin/, AccountPage, LoginPage; expense/ (mọi màn hình chi phí)
  styles/         shell.css (khung + danh sách + quy tắc điện thoại), app.css, confirm.css, global.css
  utils/format.ts fmtDate, fmtMonth, fmtMoney, TONES
scripts/          backup, restore, reset-admin; windows/ (chay-an.vbs + vong-may-chu.bat: chạy ẩn, tự chạy lại);
                  check-commit.js + git-hooks/ (pre-commit, pre-push)
start.bat, dung-phan-mem.bat, tu-chay-khi-bat-may.bat, bo-tu-chay-khi-bat-may.bat   (Windows, ở thư mục gốc)
test/             expense (10 tình huống chi phí + kiểm soát + phân quyền), pagination, ui-serving, proxy, check-commit
```

## Quy ước bắt buộc

**API / máy chủ**
- Mọi API dưới `/api`, cần đăng nhập; client phải gửi header `X-Requested-With: vhr` (chống CSRF).
- Quyền: `requirePerm('a', 'b')` (một trong). Quyền theo chức năng, chưa giới hạn theo công ty / phòng ban.
- Tiền: số nguyên đồng (`INTEGER`), không số thực; số dư / tổng hợp tính lại từ dữ liệu gốc, không lưu số cộng dồn.
  Dữ liệu gốc không ghi đè: huỷ = đổi trạng thái + lý do; mọi thay đổi ghi nhật ký trước / sau.
- Lỗi nghiệp vụ: `throw new BizError(message, status, extra)` (lib/expense/common.js); handler bọc bằng `h()`; error handler
  trả `{ error, code?, issues? }`. Ghi nhật ký thao tác bằng `audit(req, ACTION, entity, id, detail)`.
- Danh sách: `page()` + `pageMeta()` → `{ rows, total, page, size, totalPages }`. Một số API chỉ phân trang khi có
  `page`/`size` (không có thì trả mảng).

**Giao diện**
- Bố cục và kiểu danh sách theo app "Cam", màu xanh VCCONS (`#2f6fc0`). Chữ giao diện và chú thích code bằng tiếng Việt,
  giữ đúng cách gọi nghiệp vụ.
- Trang danh sách: `<Page ... toolbar fill>` + `DataTable`. Bảng phụ: `ResponsiveTable` – **không dùng `<Table>` của antd
  trực tiếp**. Trên điện thoại hai thành phần này tự thành thẻ, dựng từ tiêu đề cột: cột `Mã…` và `Họ và tên`/`Tên…`
  làm tiêu đề thẻ, cột không tiêu đề (⋮, ô chọn) ở góc. Vì vậy đặt tiêu đề cột rõ nghĩa, không ẩn cột theo `phone`.
- Nút đầu trang: `HeadActions` (điện thoại: nút chính + "⋮ Thao tác"). Không dùng tooltip trên màn cảm ứng.
- Dùng lớp CSS chung (`vhr-card-foot`, `vhr-empty-text`, `vhr-row-btns`, `vhr-form-actions`, `vhr-stack`, `vhr-bulk-bar`);
  trang chi phí dùng thêm `exp-*` trong pages/expense/expense.css. Không tạo lớp trùng việc, không `style={{…}}` cho thứ đã có lớp.
- Luôn có hiệu ứng khi đang tải: gọi máy chủ qua `api.*` (để `TopProgress` thấy), bảng dùng `DataTable` / `ResponsiveTable`,
  khối dữ liệu riêng dùng `Skeleton` / `AppLoader`, nút gửi có `loading`.
- **Responsive bắt buộc**: kiểm tra 1366 / 1024 / 375 px, không cuộn ngang cả trang; ô nhập 16px trên điện thoại.
- Quyền trên giao diện chỉ để ẩn/hiện; máy chủ luôn kiểm tra lại.

## Commit và push

Repo: `origin` = https://github.com/duongdiep0996-cmyk/VCC-HCNS (**công khai**), nhánh chính `master`. Thứ gì
đã push lên thì coi như ai cũng đọc được.

**Nguyên tắc cho AI**
- Chỉ commit khi người dùng yêu cầu; chỉ push khi người dùng yêu cầu push (đồng ý commit ≠ đồng ý push). Trước khi commit,
  liệt kê các file sẽ đưa vào; không gom thay đổi dang dở mà người dùng chưa xem.
- Không `--no-verify`, không `git push --force`, không sửa lịch sử đã push (amend / rebase / reset các commit đã lên origin).
  Hook báo lỗi thì sửa nguyên nhân rồi commit lại.

**Nhánh**
- `master` là bản chạy trên máy chủ thật (khi đã triển khai), luôn ở trạng thái chạy được: test đạt,
  `frontend/dist` khớp mã nguồn.
- Thay đổi nhỏ đã kiểm tra: commit thẳng `master`. Thay đổi lớn / thử nghiệm / làm nhiều ngày: nhánh `feat/<ten-ngan>` hoặc
  `fix/<ten-ngan>`, xong thì merge vào `master`.

**Trước khi commit (bắt buộc)**
1. `npm test` → `fail 0`.
2. Có sửa `frontend/` (src, public, cấu hình Vite/TS, package): trong `frontend/` chạy `npm run typecheck` và `npm run build`;
   commit mã nguồn **cùng một commit** với `frontend/dist`.
3. Sửa giao diện: kiểm tra 1366 / 1024 / 375 px.
4. Sửa API / cấu hình / cách triển khai: cập nhật tài liệu tương ứng (`.env.example`, docs/01 mục 5, docs/02, CLAUDE.md).
5. Thêm nghiệp vụ hoặc sửa lỗi: thêm test trong `test/` và một dòng trong bảng kiểm thử của docs/01 mục 8.
6. Hook pre-commit (`scripts/check-commit.js`) tự kiểm tra lần cuối; chạy tay: `npm run check:commit`.

**Không bao giờ commit**
- `.env`, `data/`, CSDL `*.db*`, `.secret-key`, giá trị `MASTER_KEY` / `FPTAI_API_KEY`, token Cloudflare Tunnel, chứng chỉ,
  mật khẩu thật.
- Dữ liệu thật: file Excel chi phí / nhân sự, chứng từ, bản sao lưu, ảnh chụp màn hình có dữ liệu thật. Test và tài liệu chỉ
  dùng dữ liệu giả (tên kiểu "Người Thử", "Trần Thị Mẫu").
- `tools/`, `node_modules/`, `*.log`, `*.tsbuildinfo`, file tạm (scratchpad, `__test*`), `.claude/settings.local.json`,
  `.claude/launch.json` khi có đường dẫn riêng của máy (thư mục tạm của AI).
- Lỡ đẩy bí mật lên: **đổi ngay** khoá / token / mật khẩu đó (coi như đã lộ), xoá khỏi commit sau chưa đủ.

**Nội dung commit**
- Mỗi commit là một thay đổi trọn vẹn và chạy được; không gộp các việc không liên quan. Thay đổi lớn tách thành nhiều
  commit theo phần (máy chủ, giao diện, tài liệu…), commit nào cũng qua test.
- Tiêu đề tiếng Việt, ≤ 72 ký tự, dạng `<loại>: <việc đã làm>`. Loại: `feat` (tính năng), `fix` (sửa lỗi), `ui` (giao diện),
  `docs`, `test`, `refactor`, `chore` (phụ thuộc, cấu hình, công cụ), `deploy` (triển khai).
  Ví dụ: `fix: không trừ quỹ hai lần khi duyệt lại hoàn ứng`, `ui: danh sách dạng thẻ trên điện thoại`.
- Thân commit (khi cần): vì sao; ảnh hưởng gì (quyền, dữ liệu, biến `.env` mới, lệnh phải chạy khi nâng cấp); đã kiểm tra gì.
- Commit có AI tham gia: giữ dòng `Co-Authored-By` theo hướng dẫn của công cụ.

**Push và cập nhật máy chủ**
- Trước khi push: `git fetch`; nếu `origin/master` có commit mới thì `git pull --rebase` (chỉ khi commit của mình chưa push)
  rồi chạy lại test.
- Hook pre-push chạy toàn bộ test (~3 giây); chưa đạt thì không push.
- Máy chủ chỉ lấy code đã push (`git pull --ff-only`, docs/02 mục 7). Không sửa code trực tiếp trên máy chủ.

**Cài hook** (một lần cho mỗi bản clone): `npm run hooks:install` (= `git config core.hooksPath scripts/git-hooks`);
gỡ: `git config --unset core.hooksPath`. Lần đầu commit các file hook: `git add --chmod=+x scripts/git-hooks/*` để chạy
được cả trên Linux/macOS.

## Bẫy đã gặp

- `frontend/package.json` có `"type": "module"`: Node coi mọi `.js` trong `frontend/` là ES module.
- Regex JS: `\b` không hoạt động sau chữ có dấu ("Mã", "tên") → dùng `(\s|$)`.
- SQL ghép `OR` trong mảng điều kiện `where` phải bọc ngoặc.
- `data/` là dữ liệu thật – không chạy thử trên đó, không commit (`.gitignore`).
- File trong repo dùng CRLF (`core.autocrlf`): sửa bằng chuỗi có `\n` phải chuẩn hoá xuống dòng trước.
- Production sau Cloudflare Tunnel: `COOKIE_SECURE=1` (cookie Secure → không đăng nhập được qua http bằng IP LAN),
  `TRUST_PROXY=loopback`, `HOST=127.0.0.1`.

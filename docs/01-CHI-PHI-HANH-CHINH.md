# 01. Phân hệ Quản lý chi phí hành chính (Giai đoạn 1)

Phân hệ đầu tiên của phần mềm **VCCONS HCNS – Hành chính, nhân sự nội bộ** (tách riêng khỏi phần mềm hồ sơ nhân công
công trường VCCONS HR: máy chủ, CSDL, tài khoản, tên miền riêng): danh mục mã chi phí, tạm ứng, hoàn ứng, đối chiếu – cân đối (bù trừ giữa
các mã, chi phí dự phòng), nhiều quỹ tiền mặt và sổ quỹ, phân bổ phòng ban, kỳ quản lý, báo cáo / dashboard, nhập –
xuất Excel, phân quyền, phê duyệt, nhật ký, chứng từ đính kèm.

Mục lục: 1 Nguyên tắc · 2 Cấu trúc dữ liệu · 3 Quy tắc nghiệp vụ · 4 Phân quyền · 5 API · 6 Hướng dẫn sử dụng ·
7 Chức năng đã làm / còn lại · 8 Kết quả kiểm thử · 9 Triển khai / cập nhật.

## 1. Nguyên tắc thiết kế

- **Tiền là số nguyên đồng** (`INTEGER`), không dùng số thực. Tỷ lệ phân bổ lưu theo phần vạn (`percent_bp`, 60% = 6000).
  Nhập "1.000.000" hay "1000000" đều được; số lẻ, số âm, 0 bị từ chối.
- **Một nguồn sự thật cho mỗi con số**: số dư quỹ luôn tính từ giao dịch (`cash_fund_txns`), không lưu cứng; tổng tạm
  ứng / chi thực tế tính từ dòng phiếu; đối chiếu tính lại mỗi lần xem, chỉ lưu ảnh chụp khi chốt quyết toán.
- **Không ghi trùng dòng tiền**: tiền tạm ứng ra khỏi quỹ đúng một lần khi "Thanh toán tạm ứng"; dòng hoàn ứng "chi
  từ tiền tạm ứng" không sinh giao dịch quỹ; chỉ dòng "quỹ chi trực tiếp" sinh phiếu chi khi duyệt. Hai chỉ mục duy
  nhất trong CSDL chặn ghi trùng (`ux_cft_line`, `ux_cft_adv_out`).
- **Không xoá cứng** dữ liệu nghiệp vụ: phiếu → "Đã huỷ" (có lý do), giao dịch quỹ → `cancelled`, chứng từ →
  `deleted` (file mã hoá vẫn giữ), danh mục → "Ngừng sử dụng".
- **Mở rộng được**: bảng `departments`, `staff` (nhân sự văn phòng – nền cho phân hệ hồ sơ nhân sự sau này), `staff_department_history`, `approval_history`, `attachments` dùng chung được cho các phân hệ sau
  (hồ sơ nhân sự văn phòng, chấm công, lương, tài sản).

## 2. Cấu trúc dữ liệu

File `server/schema-expense.sql` (tự chạy sau `schema.sql` mỗi lần khởi động, chỉ `CREATE ... IF NOT EXISTS` – an
toàn với CSDL đang có). Danh mục `companies`, `users`, `import_batches`, `audit_log`, `sequences` dùng lại của hệ thống.

| Bảng | Nội dung | Ràng buộc chính |
|---|---|---|
| `departments` | Phòng ban (mã, tên, công ty, người phụ trách, `is_common` = "Chi phí chung toàn công ty") | mã duy nhất |
| `staff` | Nhân sự văn phòng: mã, họ tên, công ty, phòng ban, chức danh, ngày vào / nghỉ, trạng thái | mã duy nhất, không đổi mã |
| `staff_department_history` | Lịch sử phòng ban / chức danh theo ngày hiệu lực | báo cáo kỳ cũ giữ phòng cũ |
| `cost_groups` | Nhóm chi phí (HC, TK, DP...) | |
| `cost_categories` | Mã chi phí: mã, tên, nhóm, ĐVT, mô tả, `is_reserve` (dự phòng), trạng thái | mã duy nhất; mã đã phát sinh không đổi được |
| `mgmt_periods` | Kỳ quản lý: năm, tháng, kỳ số, từ – đến ngày, trạng thái open / pending / approved / locked | không chồng ngày |
| `cash_funds` | Quỹ tiền mặt: mã, tên, công ty, người phụ trách, số dư ban đầu + ngày | số dư ban đầu khoá khi đã có giao dịch |
| `advance_vouchers`, `advance_lines` | Phiếu tạm ứng (TU-YYYYMM-###) và dòng theo mã chi phí (lưu kèm mã / tên tại thời điểm lập) | số tiền > 0 |
| `settlement_vouchers`, `settlement_lines` | Phiếu hoàn ứng (HU-YYYYMM-###) và dòng chi thực tế: mã, nội dung, số tiền, ngày, hình thức thanh toán, quỹ, số hoá đơn, nhân sự, liên kết dòng tạm ứng | cùng kỳ với phiếu tạm ứng |
| `expense_allocations` | Phân bổ một dòng chi cho nhiều phòng ban (số tiền và % nếu nhập theo %) | tổng = số tiền dòng |
| `reconciliation_transfers` | Điều chuyển / bù trừ giữa các mã trong một phiếu tạm ứng: từ mã, sang mã, số tiền, nguồn normal / reserve, lý do, tự động, trạng thái, người huỷ | không phải dòng tiền |
| `expense_reconciliations` | Các lần chốt quyết toán (ảnh chụp kết quả JSON, mở lại có lý do) | |
| `cash_fund_txns` | Sổ quỹ: mã PT-/PC-<quỹ>-<năm>-####, quỹ, ngày, loại, chiều ±1, số tiền, liên kết phiếu, cặp chuyển quỹ, trạng thái | 2 chỉ mục duy nhất chống ghi trùng |
| `approval_history` | Lịch sử trạng thái (tạo, trình, kiểm tra, duyệt, từ chối, mở khoá, huỷ, thanh toán, chốt, khoá kỳ...) | |
| `attachments` | Chứng từ: phiếu tạm ứng / hoàn ứng / dòng hoàn ứng / giao dịch quỹ; file mã hoá như tài liệu nhân sự | xoá mềm |

Loại giao dịch quỹ (`server/lib/expense/funds.js` – `KINDS`): nạp quỹ, thu khác, chi khác, điều chỉnh tăng / giảm (bắt
buộc lý do), xuất tạm ứng, thu hồi tạm ứng, chi bổ sung tạm ứng, hoàn tiền người thanh toán, chuyển quỹ ra / vào.
Chỉ nạp, thu, chi, điều chỉnh được nhập tay; các loại còn lại sinh từ phiếu.

Mã nguồn máy chủ: `server/lib/expense/` – `common.js` (tiền, ngày, mã tự tăng, kỳ, lịch sử), `catalogs.js`,
`vouchers.js` (tạm ứng, hoàn ứng, phân bổ), `reconcile.js`, `funds.js`, `reports.js`, `importer.js`;
API ở `server/routes/expense.js`. Giao diện: `frontend/src/pages/expense/`.

## 3. Quy tắc nghiệp vụ

### 3.1. Trạng thái

| Đối tượng | Luồng |
|---|---|
| Phiếu tạm ứng | Nháp → Chờ duyệt (→ "Đã kiểm tra") → Đã duyệt → Đã thanh toán → Đang hoàn ứng → Đã hoàn ứng; Từ chối (về Nháp, có lý do); Mở khoá (Đã duyệt → Nháp, có lý do, quyền `expense.unlock`); Huỷ (lý do); Huỷ ghi nhận đã chi (khi chưa có hoàn ứng) |
| Phiếu hoàn ứng | Nháp → Chờ duyệt → Đã duyệt; Từ chối; Mở khoá (huỷ các phiếu chi quỹ đã sinh, có lưu vết); Huỷ |
| Kỳ quản lý | Đang lập → Chờ duyệt → Đã duyệt → Đã khoá; Mở lại (lý do, `expense.unlock`). Kỳ đã duyệt / khoá: không tạo, sửa, duyệt phiếu, không ghi giao dịch quỹ trong kỳ |

Chỉ sửa được phiếu **Nháp**. Khoá kỳ khi còn phiếu chưa xử lý xong → hệ thống liệt kê; người có `expense.unlock` vẫn
khoá được nếu ghi lý do.

### 3.2. Tạm ứng → hoàn ứng

- Hoàn ứng gắn tạm ứng: cùng kỳ, cùng công ty; chỉ cho phiếu tạm ứng Đã thanh toán / Đang hoàn ứng. Một tạm ứng có
  thể hoàn ứng nhiều lần (nhiều phiếu).
- Hoàn ứng không qua tạm ứng (chi thẳng): hình thức quỹ / chuyển khoản / người thanh toán tự chi (sau duyệt dùng nút
  "Hoàn tiền người thanh toán" để chi từ quỹ).
- Hình thức của từng dòng: **Từ tiền tạm ứng** (không thêm dòng tiền), **Quỹ chi trực tiếp** (sinh phiếu chi khi duyệt),
  **Chuyển khoản / nguồn khác** (không qua quỹ tiền mặt), **Người thanh toán tự chi**.
- Cảnh báo khi lập: mã vượt phần còn lại, khoản chi ngoài danh sách tạm ứng, tổng vượt tạm ứng. Khoản ngoài tạm ứng
  **vẫn được ghi nhận** và được bù ở bước đối chiếu.

### 3.3. Đối chiếu – cân đối (theo từng phiếu tạm ứng)

Với mỗi mã: Tạm ứng A, Chi thực tế R (phiếu hoàn ứng chưa huỷ), Điều chuyển vào / ra, Ngân sách B = A + vào − ra,
Chênh lệch = R − A, **Chênh lệch cuối = R − B** (> 0 còn thiếu, < 0 còn thừa).

- **Thứ tự bù**: phần dư của mã thông thường trước (dư nhiều trước), sau đó mới tới mã dự phòng (`is_reserve`). Dùng
  dự phòng khi mã thường còn dư bị chặn (lỗi `PRIORITY`), trừ khi người dùng xác nhận "vẫn dùng dự phòng" – lý do
  được ghi kèm.
- Không điều chuyển vượt phần dư thực có hoặc vượt phần thiếu. Phần thiếu không còn nguồn bù = **"vượt chưa được cấp bù"**.
- Điều chuyển chỉ đổi cơ cấu, **không phải dòng tiền**, tổng tạm ứng và tổng chi không đổi; huỷ điều chuyển phải có lý do.
- **Chốt quyết toán**: mọi phiếu hoàn ứng đã duyệt (không còn nháp / chờ duyệt) → tạm ứng "Đã hoàn ứng", lưu ảnh chụp.
  Mở lại cần `expense.unlock` + lý do.
- **Dòng tiền với người nhận tạm ứng** (tách khỏi cân đối chi phí): Số dư = Đã xuất tạm ứng − Đã chi từ tiền tạm ứng −
  Đã thu hồi + Đã chi bổ sung. > 0: thu hồi về quỹ; < 0: chi bổ sung từ quỹ (chỉ sau khi chốt).

### 3.4. Quỹ

Số dư cuối kỳ = Đầu kỳ + Tạm ứng / nạp quỹ + Các khoản thu − Các khoản chi − Các khoản chuyển ra (+ chuyển vào).
Số dư đầu kỳ của một khoảng = số dư đến hết ngày trước đó, nên cuối kỳ này luôn bằng đầu kỳ sau. Chi làm quỹ âm:
hỏi xác nhận (`NEGATIVE_FUND`) và ghi cảnh báo. Chuyển quỹ tạo 2 vế cùng nhóm; huỷ một vế huỷ cả cặp.

### 3.5. Phân bổ phòng ban

Mỗi dòng hoàn ứng phải có ít nhất một phòng ban. Nhập theo số tiền: tổng phải bằng đúng số tiền dòng. Theo %: tổng
phải 100%, số lẻ dồn vào phòng cuối. Sai thì không cho lưu (`ALLOC_MISMATCH`). Phòng "Chi phí chung toàn công ty"
trong báo cáo theo phòng ban được: để riêng (mặc định) / chia theo số nhân sự đang làm / chia theo tỷ lệ chi phí trực
tiếp – chọn ngay trên báo cáo (cấu hình `expense_common_rule`).

## 4. Phân quyền

| Quyền | Ý nghĩa |
|---|---|
| `expense.view` | Xem phiếu, đối chiếu, quỹ |
| `expense.catalog` | Quản lý danh mục (mã, nhóm, phòng ban, nhân sự, quỹ, kỳ), nhập Excel |
| `expense.create` | Lập / sửa / trình / huỷ phiếu nháp, đính kèm chứng từ, sao chép |
| `expense.check` | Đánh dấu đã kiểm tra, từ chối, điều chuyển – cân đối, chốt quyết toán |
| `expense.approve` | Phê duyệt phiếu, duyệt / khoá kỳ |
| `expense.unlock` | Mở khoá phiếu đã duyệt, huỷ thanh toán, mở lại quyết toán / kỳ, khoá kỳ khi còn tồn |
| `fund.manage` | Thanh toán tạm ứng, phiếu thu / chi / chuyển quỹ, thu hồi / chi bổ sung, hoàn tiền |
| `expense.report` | Dashboard, báo cáo, xuất Excel |

Vai trò mặc định: **Nhân viên Hành chính** (`hanhchinh`), **Người kiểm tra chi phí** (`kiemtra`), **Người phê
duyệt chi phí** (`pheduyet`). Vai trò `admin` có tất cả; **Người xem báo cáo** (`viewer`)
chỉ có `expense.report`. Danh mục Công ty dùng `catalog.view` / `catalog.manage`. Gán / chỉnh ở Quản trị → Vai trò & quyền. Máy chủ luôn kiểm tra quyền ở mọi API.

## 5. API (`/api/expense/...`, đều cần đăng nhập + `X-Requested-With: vhr`)

| Nhóm | Đường dẫn |
|---|---|
| Dữ liệu dùng chung | `GET meta` (danh mục, số dư quỹ, kỳ), `PATCH settings` `{ common_rule }` |
| Danh mục | `GET/POST catalog/:kind`, `PATCH catalog/:kind/:id` (kind: `cost_groups`, `cost_categories`, `departments`, `staff`, `cash_funds`, `mgmt_periods`; `?q&active&page&size`), `GET catalog/staff/:id/history`, `GET staff/:id/department-at?date` |
| Kỳ | `GET periods/:id/outstanding`, `GET periods/:id/history`, `POST periods/:id/copy-advances`, `POST periods/:id/{submit\|reject\|approve\|lock\|reopen}` |
| Excel danh mục | `GET import/:kind/template`, `GET export/:kind`, `POST import/:kind/preview` (file), `POST import/:kind/:batch/commit`, `GET import/:kind/:batch/result.xlsx` |
| Tạm ứng | `GET advances` (lọc kỳ, năm, tháng, công ty, người, trạng thái, `q`; trả kèm `totals`, `byCategory`), `GET advances/export`, `GET/PUT advances/:id`, `POST advances`, `POST advances/:id/copy`, `GET advances/:id/progress`, `POST advances/:id/{submit\|check\|approve\|reject\|unlock\|cancel\|pay\|unpay}` |
| Hoàn ứng | `GET settlements`, `GET settlements/export`, `GET/PUT settlements/:id`, `POST settlements`, `POST settlements/:id/{submit\|check\|approve\|reject\|unlock\|cancel\|reimburse}` |
| Đối chiếu | `GET reconcile`, `GET reconcile/:advanceId`, `POST reconcile/:advanceId/{transfers\|auto\|close\|reopen\|cash}`, `POST reconcile/transfers/:id/cancel`, `GET reconcile/:advanceId/export` |
| Quỹ | `GET funds?period_id\|from&to`, `GET funds/:id/ledger`, `POST funds/txns`, `POST funds/transfer`, `POST funds/txns/:id/cancel` |
| Chứng từ | `POST attachments/:entity/:id` (nhiều file), `GET attachments/:id`, `DELETE attachments/:id` |
| Báo cáo | `GET reports`, `GET reports/:key`, `GET reports/:key/export` – key: `summary`, `by_category` (`pivot=month\|period\|year`), `by_department` (`department_id` = chi tiết), `by_period` (`group=month`), `fund_ledger` (`fund_id`), `fund_balances`, `expense_lines` |

Lỗi nghiệp vụ trả `{ error, code? }` với `code`: `NEGATIVE_FUND`, `PRIORITY`, `ALLOC_MISMATCH`, `PERIOD_OUTSTANDING`
(kèm `issues`). Mọi thay đổi ghi nhật ký (Quản trị → Nhật ký) với nội dung trước / sau.

## 6. Hướng dẫn sử dụng

Menu **Chi phí** (phiếu, đối chiếu, quỹ, báo cáo) và **Danh mục** ở cột trái (điện thoại: thanh dưới). Nút **Tạo mới** có thêm "Phiếu tạm ứng", "Phiếu hoàn ứng".

1. **Chuẩn bị danh mục** (một lần): Mã chi phí (có sẵn DP001 – CHI PHÍ DỰ PHÒNG), Nhóm chi phí, Phòng ban (có sẵn
   CHUNG – Chi phí chung toàn công ty), Nhân sự văn phòng, Danh sách quỹ (số dư ban đầu + ngày), Kỳ quản lý.
   Mã chi phí / phòng ban / nhân sự nhập được từ Excel: **Nhập Excel → Tải file mẫu → chọn file → xem trước** (mới /
   cập nhật / không đổi / trùng mã / lỗi; chưa ghi gì) → **Ghi** → tải file kết quả.
2. **Lập tạm ứng**: Tạm ứng → Tạo phiếu → chọn kỳ, người đề nghị, các dòng mã chi phí + số tiền → Lưu nháp →
   Trình duyệt. Người kiểm tra bấm "Đã kiểm tra" / "Từ chối"; người duyệt bấm "Phê duyệt". Thủ quỹ bấm **Thanh toán
   tạm ứng** (chọn quỹ hoặc chuyển khoản). Có nút In / PDF, Sao chép sang kỳ khác.
3. **Hoàn ứng**: từ phiếu tạm ứng bấm "Lập hoàn ứng" (tự điền mỗi mã một dòng với số còn lại) hoặc Hoàn ứng → Tạo
   phiếu. Mỗi dòng: số tiền thực tế, hình thức thanh toán, số hoá đơn, **phân bổ phòng ban** (số tiền hoặc %; nút
   "Gán toàn bộ" khi chỉ một phòng). Lưu → đính kèm hoá đơn (cả phiếu hoặc từng dòng) → Trình duyệt → Duyệt.
4. **Đối chiếu**: Đối chiếu & cân đối → chọn phiếu. Xem bảng theo mã; **Cân đối tự động** (theo thứ tự ưu tiên) hoặc
   **Điều chuyển thủ công** (bắt buộc lý do). Khi mọi phiếu hoàn ứng đã duyệt → **Chốt quyết toán** → **Thu hồi**
   tiền thừa hoặc **Chi bổ sung** (ghi sổ quỹ).
5. **Quỹ tiền mặt**: tổng hợp số dư theo kỳ / khoảng ngày; bấm quỹ để xem sổ quỹ (thu, chi, tồn luỹ kế), lập phiếu
   thu / chi / điều chỉnh, chuyển tiền giữa quỹ, huỷ giao dịch nhập tay (có lý do), in sổ quỹ.
6. **Kỳ**: Kỳ quản lý → ⋮ → Trình duyệt / Duyệt / Khoá / Mở lại / Sao chép tạm ứng sang kỳ khác / Lịch sử.
7. **Báo cáo**: Tổng quan chi phí (chỉ tiêu + biểu đồ) và 7 báo cáo; lọc công ty, kỳ, năm, tháng, khoảng ngày, nhóm, mã,
   phòng ban; xuất Excel (có tiêu đề, bộ lọc, người xuất, thời gian) hoặc In / PDF (hộp thoại in của trình duyệt →
   "Lưu dưới dạng PDF").

## 7. Chức năng đã làm / còn lại

**Đã làm (Giai đoạn 1)**: toàn bộ mục I–VI của yêu cầu ở mức máy chủ + giao diện: danh mục 6 loại có ngừng sử dụng,
lịch sử phòng ban nhân sự; tạm ứng nhiều dòng, duyệt nhiều bước, thanh toán, sao chép kỳ; hoàn ứng nhiều lần, 4 hình
thức thanh toán, cảnh báo vượt / ngoài tạm ứng, phân bổ phòng ban theo tiền / %; đối chiếu theo mã, đề xuất và cân đối
tự động theo thứ tự ưu tiên, điều chuyển thủ công, chốt / mở lại, thu hồi / chi bổ sung; nhiều quỹ, sổ quỹ, chuyển
quỹ, cảnh báo quỹ âm; kỳ quản lý có duyệt / khoá / mở lại và chặn ghi; 7 báo cáo + dashboard, xuất Excel, in / PDF;
nhập / xuất Excel danh mục có xem trước và file kết quả; 8 quyền + 3 vai trò; nhật ký trước / sau; chứng từ mã hoá.

**Còn lại / đề xuất giai đoạn sau**
- Nhập Excel **phiếu tạm ứng / hoàn ứng** hàng loạt (hiện chỉ nhập danh mục; phiếu lập trên giao diện hoặc sao chép kỳ).
- Mẫu in chứng từ theo mẫu kế toán chính thức (hiện in dạng bảng kê chung từ trình duyệt, chưa có mẫu Word riêng).
- Thông báo (email / Zalo) khi có phiếu chờ duyệt; phân quyền theo công ty / phòng ban (hiện quyền theo chức năng).
- Ngân sách kế hoạch theo năm / mã để so sánh với thực tế.
- Các phân hệ tiếp theo dùng chung `staff` / `departments`: hồ sơ nhân sự văn phòng, chấm công, tiền lương, tài sản.

## 8. Kết quả kiểm thử

`test/expense.test.js` – 14 kiểm thử, gồm đủ **10 tình huống bắt buộc** (mục VII của yêu cầu) và kiểm soát / Excel /
phân quyền. Toàn bộ `npm test`: **28 / 28 đạt** (thêm phân trang, phục vụ giao diện, chạy sau proxy, kiểm tra commit).

| # | Tình huống | Kiểm thử | Kết quả mong đợi |
|---|---|---|---|
| CP1 | Chi thực tế bằng tạm ứng | `1. Tạm ứng bằng chi phí thực tế` | Đã cân đối, chênh lệch 0, không phải thu hồi / chi bổ sung; chốt quyết toán → "Đã hoàn ứng" |
| CP2 | Chi thấp hơn tạm ứng | `2. Chi thực tế thấp hơn tạm ứng` | Còn thừa 1.000.000; sau chốt thu hồi về quỹ đúng số, không vượt mức |
| CP3 | Chi cao hơn tạm ứng | `3. Chi thực tế cao hơn tạm ứng` | Cảnh báo vượt theo mã và tổng; bù từ dự phòng; phần còn lại chi bổ sung qua quỹ |
| CP4 | Bù trừ giữa các mã | `4. Bù trừ giữa các mã chi phí` | Có lịch sử, lý do, người; tổng tạm ứng và tổng chi không đổi; huỷ điều chuyển có lý do |
| CP5 | Dùng chi phí dự phòng | `5. Sử dụng chi phí dự phòng` | Dùng dự phòng khi mã thường còn dư bị chặn (`PRIORITY`); cân đối tự động lấy mã thường trước |
| CP6 | Khoản chi ngoài tạm ứng | `6. Khoản chi ngoài tạm ứng` | Vẫn ghi nhận, cảnh báo "ngoài danh sách", bù được từ dự phòng |
| CP7 | Phân bổ nhiều phòng ban | `7. Phân bổ cho nhiều phòng ban` | Theo tiền và theo %; sai tổng không cho lưu (`ALLOC_MISMATCH`); báo cáo phòng ban khớp |
| CP8 | Quỹ qua nhiều kỳ | `8. Theo dõi quỹ qua nhiều kỳ` | Cuối kỳ trước = đầu kỳ sau; chuyển quỹ không đổi tổng; cảnh báo quỹ âm |
| CP9 | Không trùng dòng tiền | `9. Không ghi nhận trùng dòng tiền` | Thanh toán / duyệt lại không sinh thêm giao dịch; chi từ tiền tạm ứng không trừ quỹ lần nữa; mở khoá huỷ phiếu chi đã sinh |
| CP10 | Báo cáo khớp | `10. Báo cáo tổng hợp khớp` | Tổng theo mã = theo phòng ban = toàn công ty = chi tiết phát sinh; xuất Excel hợp lệ |
| + | Kiểm soát | `Kiểm soát: kỳ, phiếu đã duyệt…` | Kỳ khoá chặn ghi; khoá khi còn tồn cần quyền + lý do; mở lại kỳ; phiếu đã duyệt không sửa; mã trùng, số tiền sai bị từ chối; sao chép kỳ; mã đã dùng không đổi được; mã ngừng sử dụng không chọn được; nhật ký có trước / sau |
| + | Nhân sự văn phòng | `Nhân sự: lịch sử phòng ban` | Chuyển phòng có ngày hiệu lực; tra phòng ban theo ngày đúng giai đoạn |
| + | Nhập Excel danh mục | `Nhập Excel danh mục mã chi phí` | Xem trước 6 dòng: 1 mới, 1 cập nhật, 1 không đổi, 1 trùng, 2 lỗi; ghi: tạo 1, sửa 1, bỏ qua 4 |
| + | Phân quyền chi phí | `Phân quyền theo vai trò ở tầng máy chủ` | Hành chính lập / trình nhưng không duyệt; Kiểm tra không duyệt; Phê duyệt không chi quỹ; người chỉ xem báo cáo không mở được phiếu |

Chạy thử trên trình duyệt (bản build, CSDL tạm, dữ liệu giả "Người Thử", "Trần Thị Mẫu"): tạm ứng 11.000.000 (4 mã,
có dự phòng) → thanh toán từ quỹ 50.000.000 → hoàn ứng 9.800.000 (phân bổ theo tiền và 60/40%, một dòng chi thẳng
từ quỹ) → dashboard: quỹ còn 37.500.000, vượt chưa bù 800.000 → cân đối tự động lấy 500.000 (HC01) + 300.000 (HC03),
**không** đụng dự phòng → chốt quyết toán → phải thu hồi 2.700.000 (11.000.000 − 8.300.000 chi từ tiền tạm ứng; khoản
1.500.000 chi thẳng từ quỹ không tính). 21 màn hình mở được ở 1366, 1024 và 375 px, không cuộn ngang cả trang.
Sau khi tách thành phần mềm riêng: chạy lại luồng trên CSDL mới, đăng nhập, Chi phí, Danh mục công ty, Tài khoản, Vai
trò, Đối chiếu – không lỗi.

## 9. Triển khai / cập nhật

Cài đặt lần đầu: xem [02-CAI-DAT-VA-TRIEN-KHAI.md](02-CAI-DAT-VA-TRIEN-KHAI.md). Lần chạy đầu tự tạo CSDL, quyền, vai
trò, công ty, nhóm HC/TK/DP, mã DP001, phòng CHUNG và tài khoản `admin` (bắt buộc đổi mật khẩu).

Cập nhật phiên bản:
1. Sao lưu trước khi cập nhật (Hệ thống → Sao lưu, hoặc `npm run backup`).
2. Lấy mã mới (`git pull --ff-only`) – bản build giao diện có sẵn trong `frontend/dist`; `npm install --omit=dev` nếu
   `package.json` đổi.
3. Khởi động lại dịch vụ; bảng / cột mới tự tạo, không ghi đè dữ liệu cũ.
4. Kiểm tra nhanh: mở Chi phí → Tổng quan; tạo một phiếu tạm ứng nháp rồi huỷ.

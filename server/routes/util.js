// Tiện ích cho route
const h = fn => (req, res, next) => { try { const r = fn(req, res, next); if (r && r.catch) r.catch(next); } catch (e) { next(e); } };
function page(req, def = 50, max = 500) {
  const size = Math.min(Math.max(parseInt(req.query.size || def, 10) || def, 1), max);
  const p = Math.max(parseInt(req.query.page || '1', 10) || 1, 1);
  return { size, offset: (p - 1) * size, page: p };
}
// Thông tin phân trang trả kèm danh sách: { total, page, size, totalPages }
function pageMeta(total, pg) { return { total, page: pg.page, size: pg.size, totalPages: Math.max(1, Math.ceil(total / pg.size)) }; }
// Có tham số page/size trên URL -> trả về dạng phân trang; không có -> giữ dạng mảng cũ (giao diện cũ vẫn chạy)
const wantsPage = req => req.query.page !== undefined || req.query.size !== undefined;
// Phân trang một mảng đã lọc sẵn trong bộ nhớ: { rows, total, page, size, totalPages }
function paginate(req, list, def = 20, max = 500) {
  const pg = page(req, def, max);
  return { ...pageMeta(list.length, pg), rows: list.slice(pg.offset, pg.offset + pg.size) };
}
function maskAccount(s) { s = String(s || ''); return s.length > 4 ? '•'.repeat(Math.min(s.length - 4, 8)) + s.slice(-4) : s; }
module.exports = { h, page, pageMeta, wantsPage, paginate, maskAccount };

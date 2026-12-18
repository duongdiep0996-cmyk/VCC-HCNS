/*
 * In chứng từ / báo cáo: mở cửa sổ mới chỉ chứa bảng (không có menu, nút) rồi gọi hộp thoại in của trình duyệt
 * – chọn "Lưu dưới dạng PDF" để xuất PDF.
 */
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] as string);

export interface PrintColumn { key: string; header: string; type?: string; align?: 'right' | 'left' | 'center' }

export function printTable(opts: {
  title: string;
  company?: string;
  subtitle?: string;
  info?: [string, string][];
  columns: PrintColumn[];
  rows: Record<string, unknown>[];
  note?: string;
  signatures?: string[];
}) {
  const fmt = (v: unknown, t?: string) => {
    if (v === null || v === undefined || v === '') return '';
    if (t === 'money' || t === 'int') return Number(v).toLocaleString('vi-VN');
    if (t === 'date') { const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? `${m[3]}/${m[2]}/${m[1]}` : String(v); }
    return String(v);
  };
  const head = opts.columns.map((c) => `<th>${esc(c.header)}</th>`).join('');
  const body = opts.rows.map((r) => `<tr${r._bold ? ' class="b"' : ''}>${opts.columns.map((c) => `<td class="${c.type === 'money' || c.type === 'int' || c.align === 'right' ? 'r' : ''}">${esc(fmt(r[c.key], c.type))}</td>`).join('')}</tr>`).join('');
  const info = (opts.info ?? []).map(([k, v]) => `<div><span>${esc(k)}:</span> ${esc(v)}</div>`).join('');
  const sig = opts.signatures?.length ? `<table class="sig"><tr>${opts.signatures.map((s) => `<td><strong>${esc(s)}</strong><br><i>(Ký, ghi rõ họ tên)</i></td>`).join('')}</tr></table>` : '';
  const html = `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(opts.title)}</title><style>
    body{font-family:"Times New Roman",serif;font-size:13px;margin:16mm 12mm;color:#000}
    .co{font-weight:bold;text-transform:uppercase}.t{text-align:center;font-size:18px;font-weight:bold;margin:12px 0 2px;text-transform:uppercase}
    .s{text-align:center;font-style:italic;margin-bottom:10px}.info{display:grid;grid-template-columns:1fr 1fr;gap:2px 24px;margin-bottom:10px}.info span{color:#333}
    table.d{width:100%;border-collapse:collapse}table.d th,table.d td{border:1px solid #000;padding:4px 6px;vertical-align:top}table.d th{background:#eee}
    td.r{text-align:right;white-space:nowrap}tr.b td{font-weight:bold}.n{margin-top:8px;font-style:italic}
    table.sig{width:100%;margin-top:28px;text-align:center}table.sig td{width:${Math.floor(100 / (opts.signatures?.length || 1))}%;padding-bottom:70px}
    @page{size:A4 ${opts.columns.length > 7 ? 'landscape' : 'portrait'};margin:10mm}</style></head><body>
    ${opts.company ? `<div class="co">${esc(opts.company)}</div>` : ''}<div class="t">${esc(opts.title)}</div>${opts.subtitle ? `<div class="s">${esc(opts.subtitle)}</div>` : ''}
    <div class="info">${info}</div><table class="d"><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>
    ${opts.note ? `<div class="n">${esc(opts.note)}</div>` : ''}${sig}</body></html>`;
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.open();
  w.document.write(html);
  w.document.close();
  w.focus();
  setTimeout(() => w.print(), 300);
  return true;
}

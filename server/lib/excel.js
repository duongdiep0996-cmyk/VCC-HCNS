// Xuất bảng báo cáo ra Excel (dùng chung cho mọi phân hệ): tiêu đề, bộ lọc, cột có kiểu ngày / tháng / tiền
const ExcelJS = require('exceljs');

function toExcelDate(ymd) {
  if (!ymd) return null;
  const m = String(ymd).match(/^(\d{4})-(\d{2})(?:-(\d{2}))?/);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +(m[3] || 1))) : ymd;
}
async function toWorkbook(report, { title, filtersText, user }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'VCCONS HCNS'; wb.created = new Date();
  const ws = wb.addWorksheet('Bao cao', { views: [{ state: 'frozen', ySplit: 5 }] });
  const cols = report.columns;
  ws.columns = cols.map(c => ({ key: c.key, width: c.width || (c.type === 'date' || c.type === 'month' ? 12 : c.type === 'money' ? 14 : 14) }));
  ws.mergeCells(1, 1, 1, Math.max(cols.length, 4));
  ws.getCell(1, 1).value = title.toUpperCase();
  ws.getCell(1, 1).font = { bold: true, size: 14, color: { argb: 'FF1F3A68' } };
  ws.getCell(2, 1).value = [report.subtitle, filtersText].filter(Boolean).join(' | ');
  ws.getCell(3, 1).value = `Xuất lúc ${new Date().toLocaleString('vi-VN')} bởi ${user?.full_name || ''}. Tài liệu nội bộ.`;
  ws.getCell(3, 1).font = { italic: true, size: 9, color: { argb: 'FF888888' } };
  if (report.note) { ws.getCell(4, 1).value = report.note; ws.getCell(4, 1).font = { italic: true, size: 9 }; }
  const hr = ws.getRow(5);
  cols.forEach((c, i) => {
    const cell = hr.getCell(i + 1);
    cell.value = c.header;
    cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F5FAD' } };
    cell.alignment = { wrapText: true, vertical: 'middle', horizontal: 'center' };
    cell.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
  });
  hr.height = 32;
  for (const r of report.rows) {
    const row = ws.addRow(cols.map(c => {
      const v = r[c.key];
      if (v === null || v === undefined || v === '') return null;
      if (c.type === 'date' || c.type === 'month') return toExcelDate(v);
      if (c.type === 'money' || c.type === 'int') return Number(v);
      return String(v);
    }));
    cols.forEach((c, i) => {
      const cell = row.getCell(i + 1);
      if (c.type === 'date') cell.numFmt = 'dd/mm/yyyy';
      if (c.type === 'month') cell.numFmt = 'mm/yyyy';
      if (c.type === 'money') cell.numFmt = '#,##0';
      if (c.type === 'text') cell.numFmt = '@';
      cell.border = { top: { style: 'hair' }, bottom: { style: 'hair' }, left: { style: 'hair' }, right: { style: 'hair' } };
      if (r._bold) cell.font = { bold: true };
    });
  }
  ws.autoFilter = { from: { row: 5, column: 1 }, to: { row: 5, column: cols.length } };
  return wb.xlsx.writeBuffer();
}

module.exports = { toWorkbook, toExcelDate };

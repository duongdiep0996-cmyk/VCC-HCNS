// Khôi phục dữ liệu từ bản sao lưu. PHẢI DỪNG MÁY CHỦ TRƯỚC KHI CHẠY.
//   node scripts/restore.js            -> liệt kê các bản sao lưu
//   node scripts/restore.js <tên bản>  -> khôi phục (CSDL hiện tại được đổi tên, không bị xoá)
const B = require('../server/lib/backup');
const name = process.argv[2];
if (!name) {
  console.log('Các bản sao lưu:');
  for (const b of B.listBackups()) console.log(' ', b.name, '|', b.created, '|', b.files, 'file');
  console.log('\nKhôi phục: node scripts/restore.js <tên bản sao lưu>');
  process.exit(0);
}
B.restore(name);
console.log('Đã khôi phục từ', name, '- khởi động lại máy chủ để sử dụng.');

// Sao lưu thủ công bằng dòng lệnh (có thể đặt lịch bằng Task Scheduler / cron)
const db = require('../server/db');
const B = require('../server/lib/backup');
db.open();
const r = B.runBackup(process.argv[2] || 'manual');
console.log('Đã sao lưu vào:', r.dir, '| số file tài liệu:', r.files);

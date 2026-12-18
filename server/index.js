// MÁY CHỦ PHẦN MỀM HÀNH CHÍNH – NHÂN SỰ NỘI BỘ VCCONS
const path = require('node:path');
const express = require('express');
const helmet = require('helmet');
const config = require('./config');
const db = require('./db');
const { seed } = require('./seed');
const { sessionMiddleware, requireLogin, audit } = require('./lib/auth');
const backup = require('./lib/backup');

function createApp() {
  db.open();
  seed();
  const app = express();
  if (config.TRUST_PROXY) app.set('trust proxy', config.TRUST_PROXY);
  app.disable('x-powered-by');
  app.use(helmet({
    contentSecurityPolicy: {
      useDefaults: true,
      directives: {
        'script-src': ["'self'"],
        'img-src': ["'self'", 'data:', 'blob:'],
        'connect-src': ["'self'", 'blob:', 'data:'],
        'style-src': ["'self'", "'unsafe-inline'"],
        'upgrade-insecure-requests': config.COOKIE_SECURE ? [] : null,
      },
    },
    crossOriginEmbedderPolicy: false,
    hsts: config.COOKIE_SECURE,
  }));
  app.use(express.json({ limit: '2mb' }));
  app.use(sessionMiddleware);

  app.use('/api/auth', require('./routes/auth'));
  app.use('/api', requireLogin,
    require('./routes/catalogs'),
    require('./routes/expense'),
    require('./routes/admin'));
  app.use('/api', (req, res) => res.status(404).json({ error: 'Không tìm thấy API.' }));

  // Giao diện (React + antd, build sẵn ở frontend/dist). File trong assets/ có mã băm nên lưu cache lâu;
  // index.html luôn lấy bản mới để nhận bản build mới ngay. Mọi đường dẫn không phải /api trả index.html
  // để router React xử lý.
  const appDist = path.join(config.ROOT, 'frontend', 'dist');
  const sendIndex = (req, res) => {
    res.set('Cache-Control', 'no-cache');
    res.sendFile(path.join(appDist, 'index.html'), err => {
      if (err && !res.headersSent) res.status(404).send('Chưa có bản build giao diện (frontend/dist). Chạy: cd frontend && npm install && npm run build');
    });
  };
  app.use('/assets', express.static(path.join(appDist, 'assets'), { maxAge: '30d', immutable: true, fallthrough: false }));
  app.use(express.static(appDist, { index: false, maxAge: 0 }));
  app.get(/^\/(?!api(?:\/|$)).*/, sendIndex);

  // Xử lý lỗi tập trung
  app.use((err, req, res, next) => {
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: `File quá lớn (tối đa ${config.MAX_UPLOAD_MB}MB).` });
    const status = err.status || 500;
    if (status >= 500) { console.error(err); audit(req, 'ERROR', null, null, `${req.method} ${req.originalUrl}: ${err.message}`); }
    res.status(status).json({ error: status >= 500 ? 'Lỗi hệ thống: ' + err.message : err.message, issues: err.issues, code: status < 500 && typeof err.code === 'string' ? err.code : undefined });
  });
  return app;
}

// Chạy như một chương trình: ghi giờ vào mọi dòng nhật ký (start.bat chuyển nhật ký vào data/logs/may-chu.log), ghi lại
// lý do máy chủ dừng (đóng cửa sổ, tắt máy, lỗi) để biết vì sao phần mềm "tự tắt".
function setupProcessLog() {
  const stamp = () => new Date().toLocaleString('vi-VN', { hour12: false });
  for (const k of ['log', 'warn', 'error']) {
    const orig = console[k].bind(console);
    console[k] = (...args) => orig(`[${stamp()}]`, ...args);
  }
  process.on('unhandledRejection', e => console.error('[LỖI CHƯA XỬ LÝ – vẫn chạy tiếp]', e));
  process.on('uncaughtException', e => {
    console.error('[LỖI NGHIÊM TRỌNG – máy chủ dừng, start.bat sẽ tự chạy lại]', e);
    process.exit(1);
  });
  // SIGHUP: cửa sổ dòng lệnh bị đóng; SIGINT: Ctrl+C; SIGTERM / SIGBREAK: bị tắt từ bên ngoài (tắt máy, Task Manager)
  for (const sig of ['SIGHUP', 'SIGINT', 'SIGTERM', 'SIGBREAK']) {
    process.on(sig, () => { console.log(`[DỪNG] Máy chủ dừng do tín hiệu ${sig}.`); process.exit(0); });
  }
}

if (require.main === module) {
  setupProcessLog();
  const app = createApp();
  backup.scheduleDaily();
  app.listen(config.PORT, config.HOST, err => {
    if (err) {
      console.error(err.code === 'EADDRINUSE' ? `[LỖI] Cổng ${config.PORT} đang được dùng – phần mềm có thể đã chạy sẵn. Mở http://localhost:${config.PORT} hoặc đổi PORT trong file .env.` : '[LỖI] ' + err.message);
      // Mã 2: lỗi cấu hình / cổng bận – vòng chạy lại trong start.bat dừng hẳn thay vì thử lại mãi
      process.exit(2);
    }
    console.log('================================================');
    console.log(' PHẦN MỀM HÀNH CHÍNH – NHÂN SỰ NỘI BỘ VCCONS');
    console.log(` Đang chạy tại: http://localhost:${config.PORT}`);
    if (config.PUBLIC_URL) console.log(` Địa chỉ công khai: ${config.PUBLIC_URL}`);
    console.log(` Dữ liệu: ${config.DATA_DIR}`);
    console.log('================================================');
    if (/^https:/i.test(config.PUBLIC_URL) && !config.COOKIE_SECURE) {
      console.warn('[CẢNH BÁO] PUBLIC_URL dùng HTTPS nhưng COOKIE_SECURE chưa bật (=1): cookie đăng nhập không có cờ Secure.');
    }
    if (config.PUBLIC_URL && !config.TRUST_PROXY) {
      console.warn('[CẢNH BÁO] Chạy sau Cloudflare Tunnel / proxy mà TRUST_PROXY chưa bật: nhật ký và giới hạn đăng nhập sai sẽ thấy mọi người cùng IP 127.0.0.1.');
    }
  });
}

module.exports = { createApp };
